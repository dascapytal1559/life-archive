"""The gift card vault's server: the web page, its API and the agents' MCP endpoint, for `tailscale
serve` to publish at /gift-cards.

Runs in the gift-cards-vault container (python:3.12-slim, standard library only) with no network: the
one way in is a Unix socket that only its own user and root may open. So the identity headers
`tailscale serve` sets, having dropped any a client sent, can be trusted. Every route but GET /health
needs a member's login: MEMBERS in the config, read afresh for each request.

The log names who and which route, never a body, a query or a card's secret.
"""
import base64
import collections
import datetime
import email.header
import http.server
import json
import os
import re
import shutil
import socketserver
import sqlite3
import sys
import threading
import time
import urllib.parse

import agents
import backup
import store as stores

# Bind writes to the configured host, never to a request's Host or forwarded headers.
TAILNET = re.compile(r'https://[a-z0-9-]+\.([a-z0-9-]+\.ts\.net)')
# 'wasm-unsafe-eval' lets the page compile the vault's own WebAssembly (the barcode reader it reads card files with);
# it allows no eval of script text.
CSP = ("default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; img-src 'self' data: blob:; "
       "style-src 'self' 'unsafe-inline'; object-src 'none'; "
       "base-uri 'none'; form-action 'self'; "
       "frame-ancestors 'self' http://127.0.0.1:* http://localhost:* https://*.{}")
CONFIG = '/app/config'
WEB = '/app/web'
MERCHANTS = '/app/merchants.json'
STORE = '/store'
BACKUPS = '/backups'
SOCKET = '/run/vault/vault.sock'
MAX_JSON = 64 * 1024
# An agent sends a file inside its message, in base64, which is a third longer than the file.
MAX_MCP = stores.MAX_FILE * 4 // 3 + MAX_JSON
PAGE_PATHS = re.compile(r'/(active|archive|activity|add|cards/gc-\d+)?/?')
CARD_PATH = re.compile(r'/api/cards/(gc-\d+)(?:/(reveal|transactions|attachments|check|checked)(?:/(\d+))?)?')
# The balance checker on a member's Mac sends no Origin: these two writes, and a logo (LOGO_PATH), only as JSON, are
# the ones it may make.
CHECKER_WRITES = ('reveal', 'checked')
FILE_PATH = re.compile(r'/api/files/([0-9a-f]{64})')
LOGO_FILE = re.compile(r'/api/logos/([0-9a-f]{64})')
# The checker sends a merchant's logo here, by the merchant's key (logo_key), with no Origin as it does its outcomes.
LOGO_PATH = re.compile(r'/api/logos/([a-z0-9-]{1,80})')
# A logo never changes at its address, which is its PNG's SHA-256, so the browser keeps it.
KEEP_FOR_GOOD = 'private, max-age=31536000, immutable'
TYPES = {'.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
         '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml',
         '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.wasm': 'application/wasm'}

Member = collections.namedtuple('Member', 'login name members')


def members(path):
    """MEMBERS in the config: each login and the name it writes under. No file means no one."""
    try:
        with open(path, encoding='utf-8-sig') as config:
            for line in config:
                key, equals, value = line.strip().partition('=')
                if key == 'MEMBERS' and equals:
                    pairs = (entry.split('=', 1) for entry in value.strip('"\'').split() if '=' in entry)
                    return {login: name for login, name in pairs if login and name}
    except OSError:
        pass
    return {}


def plain(name):
    return re.sub(r'[^a-z0-9]', '', name.lower())


def registered(registry, name):
    """The registry's row for a card's merchant name, ignoring case, spaces and punctuation; 'unknown' when none has it."""
    wanted = plain(name)
    for row in registry:
        if wanted and any(plain(known) == wanted for known in row['names']):
            return row
    return {'id': None, 'check': 'unknown'}


def logo_key(registry, name):
    """The key a merchant's logo is kept under: the registry's id, so names it knows as one share a logo, or the
    plain name."""
    return registered(registry, name)['id'] or plain(name)


def is_due(card):
    """A card never checked; one whose last check read a balance, a week on; one whose last check stopped, a day on."""
    if card['checked_at'] is None:
        return True
    hours = stores.CHECK_EVERY_HOURS if card['check_state'] == 'ok' else stores.RETRY_EVERY_HOURS
    return stores.now() - datetime.datetime.fromisoformat(card['checked_at']) >= datetime.timedelta(hours=hours)


class Refused(Exception):
    def __init__(self, status, why):
        super().__init__(why)
        self.status = status


class Handler(http.server.BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'
    timeout = 30
    store = None
    config = CONFIG
    web = WEB
    merchants = MERCHANTS

    def headers_for(self, status, kind, length, extra=(), cache='no-store'):
        # On a kept-alive connection a body no route read would be taken for the next request. It is read past,
        # so a sender still sending hears the answer rather than a broken pipe, and the connection closed.
        if self.unread:
            self.discard()
        self.send_response_only(status)
        if kind:
            self.send_header('Content-Type', kind)
        self.send_header('Content-Length', str(length))
        self.send_header('Cache-Control', cache)
        self.send_header('Content-Security-Policy', self.csp)
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.send_header('Referrer-Policy', 'no-referrer')
        for name, value in extra:
            self.send_header(name, value)
        if self.close_connection:
            self.send_header('Connection', 'close')
        self.end_headers()
        self.status = status

    def discard(self):
        self.unread = False
        length = self.headers.get('Content-Length', '')
        if length in ('', '0') and not self.headers.get('Transfer-Encoding'):
            return
        self.close_connection = True
        if length.isdigit():
            left = min(int(length), MAX_MCP)
            while left and (chunk := self.rfile.read1(min(left, 65536))):
                left -= len(chunk)

    def reply(self, status, body=None, extra=()):
        data = b'' if body is None else json.dumps(body, ensure_ascii=False).encode()
        self.headers_for(status, None if body is None else 'application/json', len(data), extra)
        if self.command != 'HEAD':
            self.wfile.write(data)

    def member(self):
        value = self.headers.get_all('Tailscale-User-Login') or []
        if len(value) != 1:
            raise Refused(403, 'This vault is for its members.')
        # A login outside ASCII comes RFC 2047 encoded.
        login = str(email.header.make_header(email.header.decode_header(value[0])))
        allowed = members(self.config)
        if login not in allowed:
            raise Refused(403, 'This vault is for its members.')
        self.login = login
        return Member(login, allowed[login], sorted(set(allowed.values())))

    def body(self, most):
        length = self.headers.get('Content-Length', '')
        if not length.isdigit() or self.headers.get('Transfer-Encoding'):
            raise Refused(411, 'A Content-Length is needed.')
        if int(length) > most:
            raise Refused(413, 'The request is too large.')
        data = self.rfile.read(int(length))
        if len(data) != int(length):
            raise Refused(400, 'The body did not arrive whole.')
        self.unread = False
        return data

    def json_body(self):
        # Only a script of this origin can send this type: a form on another site cannot.
        if self.headers.get_content_type() != 'application/json':
            raise Refused(415, 'Send application/json.')
        try:
            asked = json.loads(self.body(MAX_JSON))
        except ValueError:
            raise Refused(400, 'The body is not JSON.') from None
        if not isinstance(asked, dict):
            raise Refused(400, 'The body must be an object.')
        return asked

    def handle_one(self):
        self.status = 0
        self.login = None
        self.checker = False
        self.unread = True
        path, _, query = self.path.partition('?')
        try:
            if path == '/health' and self.command in ('GET', 'HEAD'):
                # Reads the store: the watch on this address is what says the vault works, not just that it runs.
                self.store.ping()
                self.reply(200, {'ok': True})
                return
            member = self.member()
            origin = self.headers.get('Origin')
            if self.command not in ('GET', 'HEAD'):
                # An agent's client sends no Origin to /mcp. The page's changes must carry this one.
                card = CARD_PATH.fullmatch(path)
                checker = origin is None and self.command == 'POST' and (
                    (card is not None and card[2] in CHECKER_WRITES) or LOGO_PATH.fullmatch(path) is not None)
                if (origin is not None and origin != self.origin) or (origin is None and path != '/mcp' and not checker):
                    raise Refused(403, 'This origin may not change the vault.')
                self.checker = checker
            self.route(path, dict(urllib.parse.parse_qsl(query)), member)
        except Refused as refused:
            self.refuse(refused.status, str(refused))
        except stores.Missing as refused:
            self.refuse(404, str(refused))
        except stores.Conflict as refused:
            self.refuse(409, str(refused))
        except stores.Invalid as refused:
            self.refuse(400, str(refused))
        except (sqlite3.Error, OSError) as error:
            # The kind alone: an error's words may quote what was being written.
            print(f'store error: {type(error).__name__}', file=sys.stderr, flush=True)
            self.refuse(503, 'The vault cannot be reached right now.')
        finally:
            if path != '/health':
                shown = (CARD_PATH.fullmatch(path) or PAGE_PATHS.fullmatch(path) or LOGO_PATH.fullmatch(path)
                         or path in ('/api/cards', '/api/activity', '/api/whoami', '/api/merchants', '/api/checks',
                                     '/api/logos', '/mcp'))
                print(f"{stores.stamp()} {self.login or '-'} {self.command} {path if shown else '(other)'} {self.status}",
                      file=sys.stderr, flush=True)

    def refuse(self, status, why):
        self.reply(status, {'error': why})

    do_GET = do_HEAD = do_POST = do_PATCH = do_DELETE = do_PUT = do_OPTIONS = handle_one

    def route(self, path, query, member):
        command = 'GET' if self.command == 'HEAD' else self.command
        card = CARD_PATH.fullmatch(path)
        found = FILE_PATH.fullmatch(path)
        if path == '/mcp':
            self.mcp(member)
        elif path == '/api/whoami' and command == 'GET':
            self.reply(200, {'name': member.name, 'members': member.members})
        elif path == '/api/activity' and command == 'GET':
            self.reply(200, {'activity': self.store.activity()})
        elif path == '/api/merchants' and command == 'GET':
            with open(self.merchants, encoding='utf-8') as registry:
                self.reply(200, {'merchants': json.load(registry)})
        elif path == '/api/checks' and command == 'GET':
            self.reply(200, self.checks(query.get('card')))
        elif path == '/api/cards' and command == 'GET':
            self.reply(200, {'cards': self.store.cards()})
        elif path == '/api/cards' and command == 'POST':
            asked = self.json_body()
            client_id = asked.pop('client_id', None)
            added = self.store.add(asked, client_id, member.name, 'web', member.members)
            # Adding a card is asking for its first check: a person is at the page, so a puzzle can be shown to them.
            if (added['check_state'] is None and added['has_card_number'] and added['has_pin']
                    and registered(self.registry(), added['merchant'])['check'] == 'auto'):
                added = self.store.ask_check(added['id'], member.name, 'web')
            self.reply(200, {'card': added})
        elif path == '/api/logos' and command == 'GET':
            self.reply(200, {'logos': self.logos()})
        elif path == '/api/logos/wanted' and command == 'GET':
            self.reply(200, {'wanted': self.wanted_logos()})
        elif LOGO_FILE.fullmatch(path) and command == 'GET':
            self.send_logo(LOGO_FILE.fullmatch(path)[1])
        elif LOGO_PATH.fullmatch(path) and command == 'POST':
            self.reply(200, {'logo': self.keep_logo(LOGO_PATH.fullmatch(path)[1], self.json_body(), member)})
        elif card:
            self.card_route(command, card[1], card[2], card[3], query, member)
        elif found and command == 'GET':
            self.send_kept(found[1])
        elif command == 'GET' and not path.startswith('/api/'):
            self.send_page(path)
        else:
            raise Refused(404, 'Not found.')

    def card_route(self, command, card_id, part, number, query, member):
        if part is None and command == 'GET':
            self.reply(200, {'card': self.store.card(card_id)})
        elif part is None and command == 'PATCH':
            asked = self.json_body()
            expected, archived = asked.pop('expected_version', None), asked.pop('archived', None)
            self.reply(200, {'card': self.store.edit(card_id, asked, expected, member.name, 'web', member.members,
                                                     archived=archived)})
        elif part is None and command == 'DELETE':
            self.store.remove(card_id, self.json_body().get('expected_version'), member.name, 'web')
            self.reply(200, {'removed': card_id})
        elif part == 'reveal' and number is None and command == 'POST':
            purpose = self.json_body().get('purpose', 'reveal')
            if purpose not in stores.PURPOSES:
                raise Refused(400, f"purpose must be {', '.join(stores.PURPOSES)}.")
            if self.checker and purpose != 'check':
                raise Refused(403, 'This origin may not change the vault.')
            if purpose == 'check' and self.merchant_of(card_id)['check'] != 'auto':
                raise Refused(409, "This merchant's balance is not checked automatically.")
            self.reply(200, self.store.reveal(card_id, member.name, 'checker' if self.checker else 'web', purpose))
        elif part == 'check' and number is None and command == 'POST':
            self.json_body()
            if self.merchant_of(card_id)['check'] != 'auto':
                raise Refused(409, "This merchant's balance is checked by hand.")
            self.reply(200, {'card': self.store.ask_check(card_id, member.name, 'web')})
        elif part == 'checked' and number is None and command == 'POST':
            asked = self.json_body()
            self.reply(200, {'card': self.store.record_check(
                card_id, asked.get('client_id'), asked.get('outcome'), member.name, 'checker',
                balance_cents=asked.get('balance_cents'), expires_at=asked.get('expires_at'),
                words=asked.get('words'))})
        elif part == 'transactions' and number is None and command == 'POST':
            asked = self.json_body()
            self.reply(200, {'card': self.store.transact(
                card_id, asked.get('type'), asked.get('client_id'), member.name, 'web',
                amount_cents=asked.get('amount_cents'), balance_cents=asked.get('balance_cents'),
                note=asked.get('note'))})
        elif part == 'attachments' and number is None and command == 'POST':
            data = self.body(stores.MAX_FILE)
            self.reply(200, {'card': self.store.attach(card_id, query.get('name'), data, member.name, 'web')})
        elif part == 'attachments' and number is not None and command == 'DELETE':
            self.reply(200, {'card': self.store.detach(card_id, int(number), member.name, 'web')})
        else:
            raise Refused(404, 'Not found.')

    def registry(self):
        with open(self.merchants, encoding='utf-8') as registry:
            return json.load(registry)

    def merchant_of(self, card_id):
        """The registry's row for a card's merchant, or a stand-in row that says it is not in the registry."""
        return registered(self.registry(), self.store.card(card_id)['merchant'])

    def checks(self, only=None):
        """What the balance checker needs: the cards of automatic merchants that are due, and those it cannot check.
        With `only`, that card alone, due or not: a check someone runs by hand."""
        registry = self.registry()
        due, others = [], []
        for card in self.store.check_candidates():
            merchant = registered(registry, card['merchant'])
            if only is not None and card['id'] != only:
                continue
            if merchant['check'] != 'auto':
                others.append({'id': card['id'], 'merchant': card['merchant'], 'merchant_check': merchant['check']})
            elif card['check_state'] != 'rejected' and (only is not None or card['check_state'] == 'asked'
                                                       or is_due(card)):
                due.append({'id': card['id'], 'merchant': card['merchant'], 'merchant_id': merchant['id'],
                            'asked': card['check_state'] == 'asked', 'check_asked_at': card['check_asked_at'],
                            'checked_at': card['checked_at'], 'last4': card['card_last4']})
        return {'checks': due, 'others': others}

    def logos(self):
        """Each card's merchant name, made plain, with its logo's SHA-256: what the page needs to draw them."""
        registry, kept = self.registry(), self.store.logos()
        shown = {}
        for name in self.store.merchants():
            found = kept.get(logo_key(registry, name))
            if found and found['sha256']:
                shown[plain(name)] = found['sha256']
        return shown

    def wanted_logos(self):
        """The merchants the checker should look for a logo for: those never looked for, and those none was found for
        LOGO_RETRY_DAYS ago. A merchant's name and the site the registry gives it, and nothing of any card."""
        registry, kept = self.registry(), self.store.logos()
        wanted = {}
        for name in sorted(self.store.merchants()):
            key = logo_key(registry, name)
            found = kept.get(key)
            # A name with no letter or digit in a-z or 0-9 has no key to keep a logo under: it keeps its initial.
            if not key or key in wanted or (found and (found['sha256'] or stores.now() - datetime.datetime.fromisoformat(
                    found['tried_at']) < datetime.timedelta(days=stores.LOGO_RETRY_DAYS))):
                continue
            row = registered(registry, name)
            wanted[key] = {'key': key, 'name': name, 'registered': row['id'] is not None, 'site': row.get('site')}
        return list(wanted.values())

    def keep_logo(self, key, asked, member):
        registry = self.registry()
        if key not in {logo_key(registry, name) for name in self.store.merchants()}:
            raise Refused(404, 'No card has this merchant.')
        data = asked.get('png')
        if data is not None:
            try:
                data = base64.b64decode(data, validate=True)
            except (TypeError, ValueError):
                raise Refused(400, 'png must be base64.') from None
        return self.store.keep_logo(key, data, asked.get('source'), member.name, 'checker' if self.checker else 'web')

    def send_logo(self, digest):
        if not self.store.is_logo(digest):
            raise Refused(404, 'Not found.')
        with open(self.store.file_path(digest), 'rb') as file:
            data = file.read()
        self.headers_for(200, 'image/png', len(data), cache=KEEP_FOR_GOOD)
        if self.command != 'HEAD':
            self.wfile.write(data)

    def mcp(self, member):
        if self.command != 'POST':
            self.reply(405, {'error': 'POST only.'}, [('Allow', 'POST')])
            return
        try:
            message = json.loads(self.body(MAX_MCP))
        except ValueError:
            raise Refused(400, 'The body is not JSON.') from None
        try:
            status, reply = agents.answer(message, self.headers, self.store, member)
        except agents.RpcError as refused:
            status, reply = refused.status, {'jsonrpc': '2.0', 'error': refused.error}
            if isinstance(message, dict) and type(message.get('id')) in (int, str):
                reply['id'] = message['id']
        self.reply(status, reply)

    def send_kept(self, digest):
        found = self.store.file(digest)
        if found is None:
            raise Refused(404, 'Not found.')
        shown = found['type'] != 'application/octet-stream'
        name = urllib.parse.quote(found['name'], safe='')
        with open(self.store.file_path(digest), 'rb') as file:
            self.headers_for(200, found['type'], found['size'],
                             [('Content-Disposition', f"{'inline' if shown else 'attachment'}; filename*=UTF-8''{name}")])
            if self.command != 'HEAD':
                shutil.copyfileobj(file, self.wfile)

    def send_page(self, path):
        """A built file, or the app itself at each of its own addresses."""
        root = os.path.realpath(self.web)
        wanted = os.path.realpath(os.path.join(root, urllib.parse.unquote(path).lstrip('/')))
        if PAGE_PATHS.fullmatch(path):
            wanted = os.path.join(root, 'index.html')
        elif not wanted.startswith(root + os.sep) or not os.path.isfile(wanted):
            raise Refused(404, 'Not found.')
        kind = TYPES.get(os.path.splitext(wanted)[1], 'application/octet-stream')
        with open(wanted, 'rb') as file:
            data = file.read()
        self.headers_for(200, kind, len(data))
        if self.command != 'HEAD':
            self.wfile.write(data)

    def log_message(self, format, *args):
        pass


class Server(socketserver.ThreadingMixIn, socketserver.UnixStreamServer):
    daemon_threads = True

    def handle_error(self, request, client_address):
        # The default prints a traceback, whose lines can hold what was being handled.
        print(f'request failed: {sys.exc_info()[0].__name__}', file=sys.stderr, flush=True)


def serve(path, vault, *, origin, config=CONFIG, web=WEB, merchants=MERCHANTS):
    """The server on a Unix socket that only its own user may open."""
    match = TAILNET.fullmatch(origin)
    if not match:
        raise ValueError('expected an HTTPS origin for one Tailscale Serve host')
    handler = type('VaultHandler', (Handler,), {'store': vault, 'config': config, 'web': web, 'merchants': merchants,
                                              'origin': origin, 'csp': CSP.format(match[1])})
    if os.path.exists(path):
        os.unlink(path)
    umask = os.umask(0o177)
    try:
        return Server(path, handler)
    finally:
        os.umask(umask)


def main():
    # The store's files are the container user's alone.
    os.umask(0o077)
    with open('/app/origin', encoding='ascii') as source:
        origin = source.read().strip()
    vault = stores.Store(STORE)
    server = serve(SOCKET, vault, origin=origin)
    nightly = backup.Nightly(vault, BACKUPS)

    def rounds():
        while True:
            nightly.tick()
            time.sleep(60)

    threading.Thread(target=rounds, daemon=True).start()
    server.serve_forever()


if __name__ == '__main__':
    main()
