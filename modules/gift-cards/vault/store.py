"""The gift card vault's store: one SQLite file and the attachments beside it, in files/.

Money is whole cents. Nothing is deleted: a card or an attachment taken off keeps its row. Card
numbers, PINs and claim links are secrets: a card reads back masked unless `reveal` is asked, which is
logged, and the trail says only that a secret changed.
"""
import contextlib
import datetime
import hashlib
import json
import os
import re
import sqlite3
import tempfile
import threading
import urllib.parse

KINDS = ('retail', 'multi-brand', 'prepaid', 'voucher')
REDEEM = ('in-store', 'online', 'both')
BARCODES = ('code128', 'ean13', 'qr', 'pdf417', 'none')
STATUSES = ('active', 'used', 'archived')
SECRETS = ('card_number', 'pin', 'claim_url')
SHARED = 'shared'
# What a balance check can end as (check_state). 'asked' is a check someone pressed Check now for, not yet answered.
CHECK_OUTCOMES = ('ok', 'rejected', 'needs-you', 'blocked', 'site-changed', 'error')
CHECK_STATES = ('asked', *CHECK_OUTCOMES)
PURPOSES = ('reveal', 'copy', 'check')
# A check older than this is due again.
CHECK_EVERY_HOURS = 24 * 7
RETRY_EVERY_HOURS = 24
MAX_WORDS = 200
MAX_CENTS = 100_000_000
MAX_FILE = 10 * 1024 * 1024
# A logo is a small PNG the balance checker's Mac made (jobs/balance-check/logos.ts), 128 px square. It comes inside
# a JSON body, in base64, which is a third longer and must fit MAX_JSON.
MAX_LOGO = 40 * 1024
MAX_LOGO_SIDE = 512
# A merchant no logo was found for is looked for again this long after.
LOGO_RETRY_DAYS = 30

# What a card may be given, with each text's longest length.
TEXTS = {'merchant': 80, 'card_number': 200, 'pin': 40, 'claim_url': 2000, 'source': 200, 'notes': 2000}
FIELDS = ('merchant', 'kind', 'currency', 'initial_cents', 'balance_cents', 'expires_at', 'redeem_where',
          'card_number', 'pin', 'barcode_format', 'claim_url', 'owner_scope', 'source', 'notes')

SCHEMA = """
CREATE TABLE IF NOT EXISTS cards (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  id TEXT UNIQUE,
  client_id TEXT UNIQUE,
  merchant TEXT NOT NULL,
  kind TEXT NOT NULL,
  currency TEXT NOT NULL,
  initial_cents INTEGER,
  balance_cents INTEGER CHECK (balance_cents IS NULL OR balance_cents >= 0),
  expires_at TEXT,
  status TEXT NOT NULL,
  redeem_where TEXT NOT NULL,
  card_number TEXT,
  card_last4 TEXT,
  pin TEXT,
  barcode_format TEXT NOT NULL,
  claim_url TEXT,
  owner_scope TEXT NOT NULL,
  source TEXT,
  notes TEXT,
  added_by TEXT NOT NULL,
  added_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  version INTEGER NOT NULL,
  removed_at TEXT,
  check_state TEXT,
  checked_at TEXT,
  check_asked_at TEXT,
  check_words TEXT
);
CREATE TABLE IF NOT EXISTS transactions (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  client_id TEXT NOT NULL UNIQUE,
  card_id TEXT NOT NULL,
  type TEXT NOT NULL,
  delta_cents INTEGER,
  after_cents INTEGER,
  note TEXT,
  by TEXT NOT NULL,
  via TEXT NOT NULL,
  at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS attachments (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  card_id TEXT NOT NULL,
  sha256 TEXT NOT NULL,
  name TEXT NOT NULL,
  type TEXT NOT NULL,
  size INTEGER NOT NULL,
  added_by TEXT NOT NULL,
  added_at TEXT NOT NULL,
  removed_at TEXT
);
CREATE TABLE IF NOT EXISTS trail (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL,
  by TEXT NOT NULL,
  via TEXT NOT NULL,
  subject TEXT NOT NULL,
  card_id TEXT NOT NULL,
  action TEXT NOT NULL,
  changes TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS logos (
  merchant TEXT PRIMARY KEY,
  sha256 TEXT,
  source TEXT,
  tried_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS access_log (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL,
  by TEXT NOT NULL,
  via TEXT NOT NULL,
  card_id TEXT NOT NULL,
  what TEXT NOT NULL
);
"""

# Columns a vault made before the balance checker gets on its next start.
CHECK_COLUMNS = ('check_state', 'checked_at', 'check_asked_at', 'check_words')
TRAILED = {'cards': 'id', 'attachments': 'card_id'}
# The ledger and the records of who did what are only ever added to.
APPEND_ONLY = ('transactions', 'trail', 'access_log')


class Invalid(Exception):
    """A request the store will not carry out, with words the caller may see. They never hold a secret."""


class Conflict(Invalid):
    """The card is not as the caller last saw it."""


class Missing(Invalid):
    pass


def now():
    return datetime.datetime.now().astimezone()


def stamp():
    return now().isoformat(timespec='milliseconds')


def today():
    return now().date().isoformat()


def whole_cents(value, name, least=0):
    # bool is an int to Python, and True is not a cent.
    if type(value) is not int or not least <= value <= MAX_CENTS:
        raise Invalid(f'{name} must be a whole number of cents from {least} to {MAX_CENTS}.')
    return value


def clean_client_id(value):
    if not isinstance(value, str) or not re.fullmatch(r'[A-Za-z0-9._:-]{8,100}', value):
        raise Invalid('client_id must be 8 to 100 letters, digits, dots, dashes, colons or underscores.')
    return value


def clean(fields, owners):
    """The given fields, checked, with blank words read as nothing. Only the fields given come back."""
    unknown = sorted(set(fields) - set(FIELDS))
    if unknown:
        raise Invalid(f"A card has no field called {', '.join(unknown)[:200]}.")
    out = {}
    for name, value in fields.items():
        if name in TEXTS:
            if value is not None and not isinstance(value, str):
                raise Invalid(f'{name} must be words.')
            value = (value or '').strip() or None
            if value is not None and len(value) > TEXTS[name]:
                raise Invalid(f'{name} is over {TEXTS[name]} characters.')
            if name == 'merchant' and value is None:
                raise Invalid('A card needs a merchant.')
            if name == 'claim_url' and value is not None:
                # The page links to it, so a javascript: address would run as the page.
                if urllib.parse.urlsplit(value).scheme not in ('http', 'https'):
                    raise Invalid('claim_url must be an http or https address.')
        elif name in ('initial_cents', 'balance_cents'):
            if value is not None:
                whole_cents(value, name)
        elif name == 'expires_at':
            if value in (None, ''):
                value = None
            else:
                if not isinstance(value, str) or not re.fullmatch(r'\d{4}-\d{2}-\d{2}', value):
                    raise Invalid('expires_at must be a day, YYYY-MM-DD.')
                try:
                    datetime.date.fromisoformat(value)
                except ValueError:
                    raise Invalid('expires_at is not a real day.') from None
        elif name == 'currency':
            if not isinstance(value, str) or not re.fullmatch(r'[A-Z]{3}', value):
                raise Invalid('currency must be three capital letters, such as AUD.')
        else:
            allowed = {'kind': KINDS, 'redeem_where': REDEEM, 'barcode_format': BARCODES,
                       'owner_scope': (SHARED, *owners)}[name]
            if value not in allowed:
                raise Invalid(f"{name} must be one of {', '.join(allowed)}.")
        out[name] = value
    return out


def last4(number):
    """The end of a card's number, short enough that the rest stays secret."""
    if not number:
        return None
    packed = re.sub(r'[\s-]', '', number)
    keep = 4 if len(packed) >= 8 else 2 if len(packed) >= 5 else 0
    return packed[-keep:] if keep else None


def file_type(data):
    """The type the bytes themselves say, among those a browser may show in the page. A name or a
    claimed type is not trusted: HTML sent as a picture would run with the vault's address."""
    if data.startswith(b'\x89PNG\r\n\x1a\n'):
        return 'image/png'
    if data.startswith(b'\xff\xd8\xff'):
        return 'image/jpeg'
    if data[:4] == b'RIFF' and data[8:12] == b'WEBP':
        return 'image/webp'
    if data.startswith(b'%PDF-'):
        return 'application/pdf'
    return 'application/octet-stream'


def png_size(data):
    """A PNG's width and height from its header, or None when the bytes are not a PNG."""
    if not data.startswith(b'\x89PNG\r\n\x1a\n') or len(data) < 24 or data[12:16] != b'IHDR':
        return None
    return int.from_bytes(data[16:20], 'big'), int.from_bytes(data[20:24], 'big')


def view(row):
    """A card as anyone allowed may see it: every secret replaced by whether it is there."""
    card = {key: row[key] for key in row.keys() if key not in (*SECRETS, 'seq', 'client_id', 'removed_at')}
    card.update({f'has_{name}': row[name] is not None for name in SECRETS})
    card['expired'] = row['expires_at'] is not None and row['expires_at'] < today()
    return card


class Store:
    def __init__(self, folder):
        self.folder = folder
        self.path = os.path.join(folder, 'vault.db')
        os.makedirs(os.path.join(folder, 'files'), exist_ok=True)
        os.makedirs(os.path.join(folder, 'incoming'), exist_ok=True)
        self._writer = threading.local()
        with self.connection() as db:
            db.execute('PRAGMA journal_mode=WAL')
            db.executescript(SCHEMA)
            have = {row['name'] for row in db.execute('PRAGMA table_info(cards)')}
            for name in CHECK_COLUMNS:
                if name not in have:
                    db.execute(f'ALTER TABLE cards ADD COLUMN {name} TEXT')
            self._triggers(db)

    @contextlib.contextmanager
    def connection(self):
        db = sqlite3.connect(self.path, timeout=30, isolation_level=None)
        db.row_factory = sqlite3.Row
        # Triggers ask these who is writing. A connection that does not say cannot write.
        db.create_function('writer_name', 0, lambda: self._writer.who[0])
        db.create_function('writer_via', 0, lambda: self._writer.who[1])
        db.create_function('writer_stamp', 0, stamp)
        try:
            yield db
        finally:
            db.close()

    @contextlib.contextmanager
    def writing(self, by, via):
        """One transaction, under the name of who is writing and how they came."""
        self._writer.who = (by, via)
        try:
            with self.connection() as db:
                db.execute('BEGIN IMMEDIATE')
                try:
                    yield db
                except BaseException:
                    db.execute('ROLLBACK')
                    raise
                db.execute('COMMIT')
        finally:
            del self._writer.who

    def _triggers(self, db):
        for table, key in TRAILED.items():
            columns = [row['name'] for row in db.execute(f'PRAGMA table_info({table})') if row['name'] != 'seq']
            subject = 'NEW.id' if table == 'cards' else "'file-' || NEW.seq"

            def shown(side, name):
                if name not in SECRETS:
                    return f'{side}.{name}'
                return f"CASE WHEN {side}.{name} IS NULL THEN NULL ELSE '<set>' END"

            added = ', '.join(f"'{name}', {shown('NEW', name)}" for name in columns)
            # A secret replaced by another reads <set> on both sides, so it is told apart here.
            changed = ' UNION ALL '.join(
                f"SELECT '{name}' AS name, {shown('OLD', name)} AS before, "
                + (f"CASE WHEN NEW.{name} IS NULL THEN NULL ELSE '<changed>' END" if name in SECRETS else f'NEW.{name}')
                + f' AS after WHERE OLD.{name} IS NOT NEW.{name}'
                for name in columns)
            for name in ('insert', 'update', 'delete'):
                db.execute(f'DROP TRIGGER IF EXISTS {table}_{name}')
            # An insert's row has its id only once the update after it gives it one.
            when = 'WHEN NEW.id IS NOT NULL' if table == 'cards' else ''
            inserted = 'UPDATE OF id' if table == 'cards' else 'INSERT'
            db.execute(f"""CREATE TRIGGER {table}_insert AFTER {inserted} ON {table} {when} BEGIN
                INSERT INTO trail (at, by, via, subject, card_id, action, changes) VALUES
                (writer_stamp(), writer_name(), writer_via(), {subject}, NEW.{key}, 'added', json_object({added}));
                END""")
            only = 'WHEN OLD.id IS NOT NULL' if table == 'cards' else ''
            db.execute(f"""CREATE TRIGGER {table}_update AFTER UPDATE ON {table} {only} BEGIN
                INSERT INTO trail (at, by, via, subject, card_id, action, changes) SELECT
                writer_stamp(), writer_name(), writer_via(), {subject}, NEW.{key}, 'changed',
                json_group_object(name, json_array(before, after)) FROM ({changed});
                END""")
            db.execute(f"""CREATE TRIGGER {table}_delete BEFORE DELETE ON {table} BEGIN
                SELECT RAISE(ABORT, 'nothing is deleted'); END""")
        for table in APPEND_ONLY:
            for verb in ('UPDATE', 'DELETE'):
                db.execute(f'DROP TRIGGER IF EXISTS {table}_{verb.lower()}')
                db.execute(f"""CREATE TRIGGER {table}_{verb.lower()} BEFORE {verb} ON {table} BEGIN
                    SELECT RAISE(ABORT, '{table} is only added to'); END""")

    # Reading

    def _row(self, db, card_id):
        row = db.execute('SELECT * FROM cards WHERE id = ? AND removed_at IS NULL', (card_id,)).fetchone()
        if row is None:
            raise Missing('There is no such card.')
        return row

    def cards(self):
        with self.connection() as db:
            rows = db.execute('SELECT * FROM cards WHERE removed_at IS NULL '
                              'ORDER BY expires_at IS NULL, expires_at, merchant COLLATE NOCASE, seq').fetchall()
        return [view(row) for row in rows]

    def card(self, card_id):
        """One card with its ledger and attachments."""
        with self.connection() as db:
            card = view(self._row(db, card_id))
            card['transactions'] = [dict(row) for row in db.execute(
                'SELECT type, delta_cents, after_cents, note, by, via, at FROM transactions '
                'WHERE card_id = ? ORDER BY seq DESC', (card_id,))]
            card['attachments'] = [dict(row) for row in db.execute(
                'SELECT seq AS id, sha256, name, type, size, added_by, added_at FROM attachments '
                'WHERE card_id = ? AND removed_at IS NULL ORDER BY seq', (card_id,))]
        return card

    def reveal(self, card_id, by, via, purpose, fields=SECRETS):
        """The named secrets, logged before they are given. A balance check is given the number and PIN alone."""
        if purpose not in PURPOSES:
            raise Invalid(f"purpose must be {', '.join(PURPOSES)}.")
        if purpose == 'check':
            fields = ('card_number', 'pin')
        with self.writing(by, via) as db:
            row = self._row(db, card_id)
            db.execute('INSERT INTO access_log (at, by, via, card_id, what) VALUES (?, ?, ?, ?, ?)',
                       (stamp(), by, via, card_id, purpose))
            return {name: row[name] for name in fields}

    def activity(self, limit=100):
        """What happened, newest first: cards added, edited and removed, the ledger, and reveals."""
        events = []
        with self.connection() as db:
            cards = {row['id']: row for row in db.execute('SELECT id, merchant, currency FROM cards')}
            # A balance's own change is told by the ledger, so an edit that only the ledger made is left out.
            quiet = {'version', 'updated_at', 'balance_cents', 'status', *CHECK_COLUMNS}
            for row in db.execute('SELECT * FROM trail ORDER BY seq DESC LIMIT ?', (limit * 2,)):
                changes = json.loads(row['changes'])
                if row['subject'].startswith('file-'):
                    what = 'attached a file' if row['action'] == 'added' else 'removed a file'
                elif row['action'] == 'added':
                    what = 'added'
                elif changes.get('removed_at'):
                    what = 'removed'
                elif 'status' in changes and 'archived' in changes['status']:
                    what = 'archived' if changes['status'][1] == 'archived' else 'unarchived'
                else:
                    edited = sorted(set(changes) - quiet - {'card_last4'})
                    if not edited:
                        continue
                    what = 'edited ' + ', '.join(name.replace('_', ' ') for name in edited)
                events.append({'at': row['at'], 'by': row['by'], 'via': row['via'], 'card_id': row['card_id'],
                               'what': what, 'delta_cents': None, 'note': None})
            words = {'spend': 'spent', 'adjustment': 'set the balance', 'mark_used': 'marked used',
                     'reopen': 'reopened', 'check': 'checked the balance'}
            for row in db.execute('SELECT * FROM transactions ORDER BY seq DESC LIMIT ?', (limit,)):
                events.append({'at': row['at'], 'by': row['by'], 'via': row['via'], 'card_id': row['card_id'],
                               'what': words[row['type']], 'delta_cents': row['delta_cents'], 'note': row['note']})
            for row in db.execute('SELECT * FROM access_log ORDER BY seq DESC LIMIT ?', (limit,)):
                events.append({'at': row['at'], 'by': row['by'], 'via': row['via'], 'card_id': row['card_id'],
                               'what': {'copy': 'copied the code', 'reveal': 'revealed the code',
                                        'check': 'gave the code to a balance check'}[row['what']],
                               'delta_cents': None, 'note': None})
        events.sort(key=lambda event: event['at'], reverse=True)
        for event in events:
            event.update(merchant=cards[event['card_id']]['merchant'], currency=cards[event['card_id']]['currency'])
        return events[:limit]

    def ping(self):
        """Raises sqlite3.Error when the cards cannot be read."""
        with self.connection() as db:
            db.execute('SELECT 1 FROM cards LIMIT 1').fetchall()

    # Writing

    def add(self, fields, client_id, by, via, owners):
        """A new card. A client_id seen before gives the card it made and adds nothing."""
        clean_client_id(client_id)
        fields = clean(fields, owners)
        if 'merchant' not in fields:
            raise Invalid('A card needs a merchant.')
        card = {'kind': 'retail', 'currency': 'AUD', 'redeem_where': 'both',
                # A number can then be scanned at a till even when whoever added it, often an agent, named no format.
                'barcode_format': 'code128' if fields.get('card_number') else 'none',
                'owner_scope': SHARED, **{name: None for name in FIELDS if name in TEXTS}, **fields}
        card.setdefault('expires_at', None)
        card.setdefault('initial_cents', card.get('balance_cents'))
        card.setdefault('balance_cents', card['initial_cents'])
        card.update(client_id=client_id, card_last4=last4(card['card_number']), status='active', added_by=by,
                    added_at=stamp(), updated_at=stamp(), version=1)
        with self.writing(by, via) as db:
            seen = db.execute('SELECT * FROM cards WHERE client_id = ?', (client_id,)).fetchone()
            if seen is not None:
                if seen['removed_at'] is not None:
                    raise Conflict('The card this client_id added has since been removed.')
                return view(seen)
            names = ', '.join(card)
            seq = db.execute(f"INSERT INTO cards ({names}) VALUES ({', '.join('?' * len(card))})",
                             list(card.values())).lastrowid
            card_id = f'gc-{seq:04d}'
            db.execute('UPDATE cards SET id = ? WHERE seq = ?', (card_id, seq))
            return view(self._row(db, card_id))

    def _change(self, db, card_id, changes):
        changes = {**changes, 'updated_at': stamp()}
        sets = ', '.join(f'{name} = ?' for name in changes)
        db.execute(f'UPDATE cards SET {sets}, version = version + 1 WHERE id = ?', (*changes.values(), card_id))

    def _expect(self, row, expected_version):
        if type(expected_version) is not int:
            raise Invalid('expected_version is needed: the version the card had when you read it.')
        if row['version'] != expected_version:
            raise Conflict('The card has changed since you read it. Read it again.')

    def edit(self, card_id, fields, expected_version, by, via, owners, archived=None):
        """Changes a card's words, or archives it or brings it back. Its balance moves only by the ledger."""
        fields = clean(fields, owners)
        if 'balance_cents' in fields:
            raise Invalid('A balance changes by a transaction, not an edit.')
        with self.writing(by, via) as db:
            row = self._row(db, card_id)
            self._expect(row, expected_version)
            if 'card_number' in fields:
                fields['card_last4'] = last4(fields['card_number'])
            if archived is True:
                fields['status'] = 'archived'
            elif archived is False and row['status'] == 'archived':
                fields['status'] = 'used' if row['balance_cents'] == 0 else 'active'
            changes = {name: value for name, value in fields.items() if row[name] != value}
            if row['check_state'] == 'rejected' and ({'card_number', 'pin'} & set(fields)):
                # A rejected number or PIN is tried again only once someone has typed them: the page may lock a card,
                # and a refusal the site got wrong is answered by typing the same ones again.
                changes.update(check_state=None, check_words=None)
            if changes:
                self._change(db, card_id, changes)
            return view(self._row(db, card_id))

    def remove(self, card_id, expected_version, by, via):
        with self.writing(by, via) as db:
            self._expect(self._row(db, card_id), expected_version)
            self._change(db, card_id, {'removed_at': stamp()})

    # Balance checks

    def ask_check(self, card_id, by, via):
        """Check now: the card is due at the checker's next pass. Asking twice keeps the first asking."""
        with self.writing(by, via) as db:
            row = self._row(db, card_id)
            if row['status'] != 'active':
                raise Conflict(f"The card is {row['status']}.")
            if row['card_number'] is None or row['pin'] is None:
                raise Invalid('A check needs the card number and PIN.')
            if row['check_state'] == 'rejected':
                raise Conflict('The number or PIN was refused. Edit them before checking again.')
            if row['check_state'] != 'asked':
                self._change(db, card_id, {'check_state': 'asked', 'check_asked_at': stamp(), 'check_words': None})
            return view(self._row(db, card_id))

    def check_candidates(self):
        """Every active card with a number and PIN, for the server to sort by merchant: what a check needs, and no secret."""
        with self.connection() as db:
            return [dict(row) for row in db.execute(
                'SELECT id, merchant, check_state, checked_at, check_asked_at, card_last4 FROM cards '
                "WHERE removed_at IS NULL AND status = 'active' AND card_number IS NOT NULL AND pin IS NOT NULL "
                'ORDER BY seq')]

    def record_check(self, card_id, client_id, outcome, by, via, balance_cents=None, expires_at=None, words=None):
        """What a balance check ended as, one ledger line. The same client_id again changes nothing."""
        clean_client_id(client_id)
        if outcome not in CHECK_OUTCOMES:
            raise Invalid(f"outcome must be one of {', '.join(CHECK_OUTCOMES)}.")
        if words is not None and (not isinstance(words, str) or len(words) > MAX_WORDS):
            raise Invalid(f'words must be up to {MAX_WORDS} characters.')
        words = (words or '').strip() or None
        if outcome == 'ok':
            whole_cents(balance_cents, 'balance_cents')
            expires_at = clean({'expires_at': expires_at}, ())['expires_at'] if expires_at is not None else None
        elif balance_cents is not None or expires_at is not None:
            raise Invalid('Only an ok outcome carries a balance or an expiry.')
        with self.writing(by, via) as db:
            row = self._row(db, card_id)
            seen = db.execute('SELECT card_id, type FROM transactions WHERE client_id = ?', (client_id,)).fetchone()
            if seen is not None:
                if (seen['card_id'], seen['type']) != (card_id, 'check'):
                    raise Conflict('That client_id was used for something else.')
                return view(row)
            if words is not None:
                # What the checker read off a page must never carry a secret into the ledger.
                packed = re.sub(r'[\s-]', '', words)
                secrets = [re.sub(r'[\s-]', '', row[name]) for name in ('card_number', 'pin') if row[name]]
                if re.search(r'\d{6}', packed) or any(secret and secret in packed for secret in secrets):
                    raise Invalid('words must not hold a card number or PIN.')
            before = row['balance_cents']
            changes = {'check_state': outcome, 'checked_at': stamp(), 'check_words': words}
            after = delta = None
            if outcome == 'ok':
                after = balance_cents
                delta = None if before is None else after - before
                changes['balance_cents'] = after
                if expires_at is not None:
                    changes['expires_at'] = expires_at
                if after == 0 and row['status'] == 'active':
                    changes['status'] = 'used'
            db.execute('INSERT INTO transactions (client_id, card_id, type, delta_cents, after_cents, note, by, via, at) '
                       "VALUES (?, ?, 'check', ?, ?, ?, ?, ?, ?)",
                       (client_id, card_id, delta, after, outcome if words is None else f'{outcome}: {words}', by, via,
                        stamp()))
            self._change(db, card_id, changes)
            return view(self._row(db, card_id))

    def transact(self, card_id, kind, client_id, by, via, amount_cents=None, balance_cents=None, note=None):
        """One ledger line and the balance it leaves. The same client_id again changes nothing."""
        clean_client_id(client_id)
        if kind not in ('spend', 'adjustment', 'mark_used', 'reopen'):
            raise Invalid('type must be spend, adjustment, mark_used or reopen.')
        if note is not None and (not isinstance(note, str) or len(note) > 200):
            raise Invalid('note must be up to 200 characters.')
        with self.writing(by, via) as db:
            row = self._row(db, card_id)
            seen = db.execute('SELECT card_id, type FROM transactions WHERE client_id = ?', (client_id,)).fetchone()
            if seen is not None:
                if (seen['card_id'], seen['type']) != (card_id, kind):
                    raise Conflict('That client_id was used for something else.')
                return view(row)
            before, status = row['balance_cents'], row['status']
            after = before
            if kind in ('spend', 'mark_used') and status != 'active':
                raise Conflict(f'The card is {status}.')
            if kind == 'spend':
                whole_cents(amount_cents, 'amount_cents', least=1)
                if before is None:
                    raise Invalid('This card has no balance recorded. Set its balance first.')
                if amount_cents > before:
                    raise Conflict('That is more than the card holds.')
                after = before - amount_cents
                status = 'used' if after == 0 else status
            elif kind == 'adjustment':
                after = whole_cents(balance_cents, 'balance_cents')
                if status == 'archived':
                    raise Conflict('The card is archived.')
                status = 'used' if after == 0 else 'active'
            elif kind == 'mark_used':
                after = None if before is None else 0
                status = 'used'
            else:
                if status == 'active':
                    raise Conflict('The card is already active.')
                if balance_cents is not None:
                    after = whole_cents(balance_cents, 'balance_cents', least=1)
                elif before == 0:
                    # Undoing "mark used" gives back what it took.
                    last = db.execute('SELECT type, delta_cents FROM transactions WHERE card_id = ? '
                                      'ORDER BY seq DESC LIMIT 1', (card_id,)).fetchone()
                    if last is None or last['type'] != 'mark_used' or not last['delta_cents']:
                        raise Invalid('Say what balance the card has now.')
                    after = -last['delta_cents']
                status = 'active'
            delta = None if after is None or before is None else after - before
            db.execute('INSERT INTO transactions (client_id, card_id, type, delta_cents, after_cents, note, by, via, at) '
                       'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
                       (client_id, card_id, kind, delta, after, (note or '').strip() or None, by, via, stamp()))
            self._change(db, card_id, {'balance_cents': after, 'status': status})
            return view(self._row(db, card_id))

    def attach(self, card_id, name, data, by, via):
        """Keeps a file's bytes under their SHA-256 and records it on the card."""
        if not isinstance(name, str) or not name.strip() or len(name) > 120 or any(c in name for c in '/\\\r\n'):
            raise Invalid('A file needs a name of up to 120 characters, with no slash.')
        if not data or len(data) > MAX_FILE:
            raise Invalid(f'A file must be 1 byte to {MAX_FILE} bytes.')
        # Looked up first, so a file for no card never lands among those kept and backed up.
        with self.connection() as db:
            self._row(db, card_id)
        digest = self._keep(data)
        with self.writing(by, via) as db:
            self._row(db, card_id)
            seen = db.execute('SELECT seq FROM attachments WHERE card_id = ? AND sha256 = ? AND removed_at IS NULL',
                              (card_id, digest)).fetchone()
            if seen is None:
                db.execute('INSERT INTO attachments (card_id, sha256, name, type, size, added_by, added_at) '
                           'VALUES (?, ?, ?, ?, ?, ?, ?)',
                           (card_id, digest, name.strip(), file_type(data), len(data), by, stamp()))
        return self.card(card_id)

    def detach(self, card_id, attachment_id, by, via):
        with self.writing(by, via) as db:
            self._row(db, card_id)
            done = db.execute('UPDATE attachments SET removed_at = ? WHERE seq = ? AND card_id = ? AND removed_at IS NULL',
                              (stamp(), attachment_id, card_id)).rowcount
            if not done:
                raise Missing('There is no such file on this card.')
        return self.card(card_id)

    def _keep(self, data):
        """Writes bytes to files/ under their SHA-256, where the nightly backup copies them, and gives the digest."""
        digest = hashlib.sha256(data).hexdigest()
        target = self.file_path(digest)
        if not os.path.exists(target):
            handle, part = tempfile.mkstemp(dir=os.path.join(self.folder, 'incoming'))
            try:
                with os.fdopen(handle, 'wb') as out:
                    out.write(data)
                    out.flush()
                    os.fsync(out.fileno())
                os.replace(part, target)
            finally:
                with contextlib.suppress(FileNotFoundError):
                    os.remove(part)
        return digest

    # Logos: one per merchant, by the merchant's key (the registry's id, or the plain name of one it lacks).

    def merchants(self):
        """Each merchant name, as typed, that a card not removed carries."""
        with self.connection() as db:
            return [row[0] for row in db.execute('SELECT DISTINCT merchant FROM cards WHERE removed_at IS NULL')]

    def logos(self):
        """Each merchant key a logo was looked for: its PNG's SHA-256, None when none was found, and when."""
        with self.connection() as db:
            return {row['merchant']: dict(row) for row in db.execute('SELECT merchant, sha256, source, tried_at FROM logos')}

    def keep_logo(self, key, data, source, by, via):
        """Keeps a merchant's logo, or with no data that none was found; a logo already kept stays."""
        if not isinstance(key, str) or not re.fullmatch(r'[a-z0-9-]{1,80}', key):
            raise Invalid('A logo needs a merchant key of up to 80 lowercase letters, digits or dashes.')
        if source is not None and (not isinstance(source, str) or len(source) > 200):
            raise Invalid('source must be words of up to 200 characters.')
        digest = None
        if data is not None:
            # Only a PNG: the page shows it at the vault's address, where HTML or SVG would run as the page.
            size = png_size(data)
            if size is None or len(data) > MAX_LOGO or not all(0 < side <= MAX_LOGO_SIDE for side in size):
                raise Invalid(f'A logo must be a PNG of at most {MAX_LOGO} bytes and {MAX_LOGO_SIDE} px a side.')
            digest = self._keep(data)
        with self.writing(by, via) as db:
            db.execute('INSERT INTO logos (merchant, sha256, source, tried_at) VALUES (?, ?, ?, ?) '
                       'ON CONFLICT (merchant) DO UPDATE SET sha256 = COALESCE(excluded.sha256, logos.sha256), '
                       'source = CASE WHEN excluded.sha256 IS NULL THEN logos.source ELSE excluded.source END, '
                       'tried_at = excluded.tried_at',
                       (key, digest, source, stamp()))
            return dict(db.execute('SELECT merchant, sha256, source, tried_at FROM logos WHERE merchant = ?',
                                   (key,)).fetchone())

    def is_logo(self, digest):
        with self.connection() as db:
            return db.execute('SELECT 1 FROM logos WHERE sha256 = ?', (digest,)).fetchone() is not None

    def file_path(self, digest):
        return os.path.join(self.folder, 'files', digest)

    def file(self, digest):
        """The record of a file some card still shows, or None."""
        with self.connection() as db:
            return db.execute(
                'SELECT a.name, a.type, a.size FROM attachments a JOIN cards c ON c.id = a.card_id '
                'WHERE a.sha256 = ? AND a.removed_at IS NULL AND c.removed_at IS NULL ORDER BY a.seq', (digest,)).fetchone()
