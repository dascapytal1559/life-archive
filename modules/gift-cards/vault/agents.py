"""What AI agents may do with the vault: an MCP server at /mcp, for members alone.

The owner's rule: an agent may have a card in full, its code, claim link and PIN, and its files; each reveal
is logged under the member it acts for. An agent may also add a card whole, PIN included, so any card handed to it
goes in without a person typing the PIN on the page; the trail records that a PIN was set, never the PIN.
"""
import base64
import datetime
import json

import store as stores

SUPPORTED_LEGACY = ('2025-11-25', '2025-06-18', '2025-03-26')
MODERN = '2026-07-28'
SUPPORTED = (MODERN, *SUPPORTED_LEGACY)
VERSION_KEY = 'io.modelcontextprotocol/protocolVersion'
CAPABILITIES_KEY = 'io.modelcontextprotocol/clientCapabilities'
SERVER_KEY = 'io.modelcontextprotocol/serverInfo'
SERVER_INFO = {'name': 'gift-cards', 'version': '1.0.0'}
CACHE = {'ttlMs': 0, 'cacheScope': 'private'}
INVALID_REQUEST, METHOD_NOT_FOUND, INVALID_PARAMS = -32600, -32601, -32602
UNSUPPORTED_VERSION, HEADER_MISMATCH = -32022, -32020

GUIDE = """The household's gift card vault. A card code is as good as cash.
- Find cards with list_cards, get_card and expiring_soon. They give codes masked.
- reveal_card gives a card's number, claim link and PIN, and the reveal is logged under the person you act for. \
Ask only when you are about to use the code, and do not copy the code or PIN anywhere it is not needed.
- A card's PIN goes only in the pin field of add_card or update_card, never in notes or any other field.
- Money is whole cents. Log each spend with record_spend and a new client_id; send the same client_id \
again if you are unsure it arrived.
- add_card takes the code, PIN and claim link you were given, as they are printed. Then keep \
its voucher (the PDF or a picture) on it with add_attachment.
- add_attachment keeps a picture or PDF of a card (the voucher, a photo of the plastic card); get_attachment \
gives it back."""


class RpcError(Exception):
    def __init__(self, status, code, message, data=None):
        super().__init__(message)
        self.status = status
        self.error = {'code': code, 'message': message, **({'data': data} if data is not None else {})}


def schema(required=(), **properties):
    return {'type': 'object', 'properties': properties, 'required': list(required), 'additionalProperties': False}


WORDS = {'type': 'string'}
CENTS = {'type': 'integer', 'minimum': 0, 'description': 'Whole cents: $12.50 is 1250.'}
CARD_ID = {'type': 'string', 'description': 'A card id, such as gc-0001.'}
CLIENT_ID = {'type': 'string', 'description': 'A new random id for this change, 8 to 100 characters; the same one on a retry.'}
CARD_FIELDS = {
    'merchant': WORDS,
    'kind': {'type': 'string', 'enum': list(stores.KINDS)},
    'currency': {'type': 'string', 'description': 'Three capital letters; AUD unless said.'},
    'expires_at': {'type': ['string', 'null'], 'description': 'YYYY-MM-DD, or null for none.'},
    'redeem_where': {'type': 'string', 'enum': list(stores.REDEEM)},
    'card_number': {'type': ['string', 'null'], 'description': 'The code on the card. Never a PIN.'},
    'pin': {'type': ['string', 'null'], 'description': "The card's PIN, or null for none."},
    'barcode_format': {'type': 'string', 'enum': list(stores.BARCODES)},
    'claim_url': {'type': ['string', 'null']},
    'owner_scope': {'type': 'string', 'description': "shared, or a member's name from whoami."},
    'source': {'type': ['string', 'null'], 'description': 'Where the card came from.'},
    'notes': {'type': ['string', 'null'], 'description': 'Never a PIN.'},
}

TOOLS = []
RUN = {}


def tool(name, description, inputs, read_only):
    def keep(run):
        TOOLS.append({'name': name, 'description': description, 'inputSchema': inputs,
                      'annotations': {'readOnlyHint': read_only}})
        RUN[name] = run
        return run
    return keep


def agent_view(card):
    """A card with its attachments as an agent may have them."""
    if 'attachments' not in card:
        return card
    files = [{'id': item['id'], 'name': item['name'], 'type': item['type'], 'size': item['size'],
              'path': f"api/files/{item['sha256']}"}
             for item in card['attachments']]
    return {**card, 'attachments': files}


@tool('start_here', 'The rules for working with the vault. Call once before anything else.', schema(), True)
def start_here(vault, arguments, member):
    return {'guide': GUIDE}


@tool('whoami', 'The name this call writes under, and every member.', schema(), True)
def whoami(vault, arguments, member):
    return {'name': member.name, 'members': member.members}


@tool('list_cards', 'Cards with their balances and expiry, codes masked. Active ones unless include_done.',
      schema(include_done={'type': 'boolean'}), True)
def list_cards(vault, arguments, member):
    cards = vault.cards()
    if not arguments.get('include_done'):
        cards = [card for card in cards if card['status'] == 'active' and not card['expired']]
    return {'cards': cards}


@tool('get_card', 'One card with its ledger and attachments, codes masked.', schema(['card_id'], card_id=CARD_ID), True)
def get_card(vault, arguments, member):
    return {'card': agent_view(vault.card(arguments.get('card_id')))}


@tool('expiring_soon', 'Active cards that expire within a number of days (90 unless said), soonest first.',
      schema(days={'type': 'integer', 'minimum': 0, 'maximum': 3650}), True)
def expiring_soon(vault, arguments, member):
    days = arguments.get('days', 90)
    if type(days) is not int or not 0 <= days <= 3650:
        raise stores.Invalid('days must be a whole number from 0 to 3650.')
    start = stores.today()
    end = (stores.now().date() + datetime.timedelta(days=days)).isoformat()
    return {'cards': [card for card in vault.cards()
                      if card['status'] == 'active' and card['expires_at'] and start <= card['expires_at'] <= end]}


@tool('reveal_card', "A card's number, PIN and claim link, each null when the card has none. The reveal is logged.",
      schema(['card_id'], card_id=CARD_ID), True)
def reveal_card(vault, arguments, member):
    card_id = arguments.get('card_id')
    return {'card_id': card_id, **vault.reveal(card_id, member.name, 'agent', 'reveal')}


@tool('add_card', 'Adds a card, with its PIN when it has one.',
      schema(['client_id', 'merchant'], client_id=CLIENT_ID, balance_cents=CENTS, **CARD_FIELDS), False)
def add_card(vault, arguments, member):
    fields = {key: value for key, value in arguments.items() if key != 'client_id'}
    return {'card': vault.add(fields, arguments.get('client_id'), member.name, 'agent', member.members)}


@tool('update_card', "Changes a card's details. Its balance moves by record_spend or set_balance.",
      schema(['card_id', 'expected_version'], card_id=CARD_ID, expected_version={'type': 'integer'}, **CARD_FIELDS), False)
def update_card(vault, arguments, member):
    fields = {key: value for key, value in arguments.items() if key not in ('card_id', 'expected_version')}
    return {'card': vault.edit(arguments.get('card_id'), fields, arguments.get('expected_version'),
                               member.name, 'agent', member.members)}


def transaction(vault, arguments, member, kind):
    return {'card': vault.transact(arguments.get('card_id'), kind, arguments.get('client_id'), member.name, 'agent',
                                   amount_cents=arguments.get('amount_cents'),
                                   balance_cents=arguments.get('balance_cents'), note=arguments.get('note'))}


@tool('record_spend', 'Takes an amount off a card. At nothing left the card is used.',
      schema(['card_id', 'client_id', 'amount_cents'], card_id=CARD_ID, client_id=CLIENT_ID,
             amount_cents={'type': 'integer', 'minimum': 1, 'description': 'Whole cents spent.'}, note=WORDS), False)
def record_spend(vault, arguments, member):
    return transaction(vault, arguments, member, 'spend')


@tool('set_balance', "Puts a card's balance right, such as after checking it with the store.",
      schema(['card_id', 'client_id', 'balance_cents'], card_id=CARD_ID, client_id=CLIENT_ID, balance_cents=CENTS,
             note=WORDS), False)
def set_balance(vault, arguments, member):
    return transaction(vault, arguments, member, 'adjustment')


@tool('mark_used', 'Marks a card used up.', schema(['card_id', 'client_id'], card_id=CARD_ID, client_id=CLIENT_ID,
                                                 note=WORDS), False)
def mark_used(vault, arguments, member):
    return transaction(vault, arguments, member, 'mark_used')


@tool('reopen_card', 'Brings back a used card, such as after a refund, with its balance if it is now different.',
      schema(['card_id', 'client_id'], card_id=CARD_ID, client_id=CLIENT_ID, balance_cents=CENTS, note=WORDS), False)
def reopen_card(vault, arguments, member):
    return transaction(vault, arguments, member, 'reopen')


@tool('archive_card', 'Puts a card away without saying it is used, or with archived false brings it back.',
      schema(['card_id', 'expected_version'], card_id=CARD_ID, expected_version={'type': 'integer'},
             archived={'type': 'boolean'}), False)
def archive_card(vault, arguments, member):
    archived = arguments.get('archived', True)
    if type(archived) is not bool:
        raise stores.Invalid('archived must be true or false.')
    return {'card': vault.edit(arguments.get('card_id'), {}, arguments.get('expected_version'), member.name, 'agent',
                               member.members, archived=archived)}


FILE_ID = {'type': 'integer', 'description': "A file's id, from get_card."}


@tool('add_attachment', 'Keeps a picture (PNG, JPEG or WebP) or a PDF on a card, such as its voucher. Up to 10 MB.',
      schema(['card_id', 'name', 'data'], card_id=CARD_ID, name={'type': 'string', 'description': 'A file name.'},
             data={'type': 'string', 'description': "The file's bytes in base64."}), False)
def add_attachment(vault, arguments, member):
    try:
        data = base64.b64decode(arguments.get('data'), validate=True)
    except (TypeError, ValueError):
        raise stores.Invalid('data must be the file in base64.') from None
    if stores.file_type(data) == 'application/octet-stream':
        raise stores.Invalid('A file must be a PNG, JPEG or WebP picture, or a PDF.')
    card = vault.attach(arguments.get('card_id'), arguments.get('name'), data, member.name, 'agent')
    return {'card': agent_view(card)}


@tool('get_attachment', "A card's picture or PDF itself.",
      schema(['card_id', 'attachment_id'], card_id=CARD_ID, attachment_id=FILE_ID), True)
def get_attachment(vault, arguments, member):
    card = vault.card(arguments.get('card_id'))
    item = next((item for item in card['attachments'] if item['id'] == arguments.get('attachment_id')), None)
    if item is None:
        raise stores.Missing('There is no such file on this card.')
    with open(vault.file_path(item['sha256']), 'rb') as file:
        data = base64.b64encode(file.read()).decode()
    if item['type'].startswith('image/'):
        return Content({'type': 'image', 'data': data, 'mimeType': item['type']})
    return Content({'type': 'resource', 'resource': {'uri': f"gift-cards://files/{item['sha256']}",
                                                     'mimeType': item['type'], 'blob': data}})


@tool('remove_attachment', 'Takes a file off a card.',
      schema(['card_id', 'attachment_id'], card_id=CARD_ID, attachment_id=FILE_ID), False)
def remove_attachment(vault, arguments, member):
    return {'card': agent_view(vault.detach(arguments.get('card_id'), arguments.get('attachment_id'),
                                            member.name, 'agent'))}


@tool('activity', 'What happened lately, newest first: cards added and changed, spends and reveals.',
      schema(limit={'type': 'integer', 'minimum': 1, 'maximum': 200}), True)
def activity(vault, arguments, member):
    limit = arguments.get('limit', 50)
    if type(limit) is not int or not 1 <= limit <= 200:
        raise stores.Invalid('limit must be a whole number from 1 to 200.')
    return {'activity': vault.activity(limit)}


class Content:
    """A tool's answer that is a file rather than words."""

    def __init__(self, block):
        self.block = block


def call_tool(params, vault, member):
    name = params.get('name')
    if name not in RUN:
        raise RpcError(200, INVALID_PARAMS, 'Unknown tool')
    arguments = params.get('arguments') or {}
    if not isinstance(arguments, dict):
        raise RpcError(200, INVALID_PARAMS, 'arguments must be an object')
    listed = next(entry for entry in TOOLS if entry['name'] == name)
    try:
        # An argument the schema does not name is refused here, so a tool never writes a field it does not list.
        extra = set(arguments) - set(listed['inputSchema']['properties'])
        if extra:
            raise stores.Invalid(f'{name} takes no argument of that name.')
        data = RUN[name](vault, arguments, member)
    except stores.Invalid as refused:
        return {'content': [{'type': 'text', 'text': str(refused)}], 'isError': True}
    if isinstance(data, Content):
        return {'content': [data.block], 'isError': False}
    return {'content': [{'type': 'text', 'text': json.dumps(data, ensure_ascii=False, indent=2)}],
            'structuredContent': data, 'isError': False}


def answer(message, headers, vault, member):
    """One JSON-RPC message in; the HTTP status and the reply (None for no body)."""
    if not isinstance(message, dict) or not isinstance(message.get('method'), str):
        raise RpcError(400, INVALID_REQUEST, 'The body must be one JSON-RPC request or notification')
    method = message['method']
    if 'id' not in message:
        return 202, None
    request_id = message['id']
    if type(request_id) not in (int, str):
        raise RpcError(400, INVALID_REQUEST, 'The id must be a string or a whole number')
    params = message.get('params') if isinstance(message.get('params'), dict) else {}
    meta = params.get('_meta') if isinstance(params.get('_meta'), dict) else {}
    header_version = headers.get('MCP-Protocol-Version')
    if header_version is not None and header_version not in SUPPORTED:
        raise RpcError(400, UNSUPPORTED_VERSION, 'Unsupported protocol version',
                       {'supported': list(SUPPORTED), 'requested': header_version})
    if MODERN in (header_version, meta.get(VERSION_KEY)):
        # The 2026-07-28 revision has no handshake; its headers mirror the body and must agree with it.
        if VERSION_KEY not in meta or CAPABILITIES_KEY not in meta:
            raise RpcError(400, INVALID_PARAMS, f'_meta must carry {VERSION_KEY} and {CAPABILITIES_KEY}')
        if header_version != meta[VERSION_KEY]:
            raise RpcError(400, HEADER_MISMATCH, 'MCP-Protocol-Version does not match _meta')
        if headers.get('Mcp-Method') != method:
            raise RpcError(400, HEADER_MISMATCH, 'Mcp-Method does not match the body')
        if method == 'tools/call' and headers.get('Mcp-Name') != params.get('name'):
            raise RpcError(400, HEADER_MISMATCH, 'Mcp-Name does not match the body')
        if method == 'server/discover':
            result = {'supportedVersions': list(SUPPORTED), 'capabilities': {'tools': {}}, 'instructions': GUIDE, **CACHE}
        elif method == 'tools/list':
            result = {'tools': TOOLS, **CACHE}
        elif method == 'tools/call':
            result = call_tool(params, vault, member)
        else:
            raise RpcError(404, METHOD_NOT_FOUND, 'Method not found')
        result = {'resultType': 'complete', '_meta': {SERVER_KEY: SERVER_INFO}, **result}
    elif method == 'initialize':
        asked = params.get('protocolVersion')
        result = {'protocolVersion': asked if asked in SUPPORTED_LEGACY else SUPPORTED_LEGACY[0],
                  'capabilities': {'tools': {}}, 'serverInfo': SERVER_INFO, 'instructions': GUIDE}
    elif method == 'ping':
        result = {}
    elif method == 'tools/list':
        result = {'tools': TOOLS}
    elif method == 'tools/call':
        result = call_tool(params, vault, member)
    else:
        # An older client reads a 404 as its session gone.
        raise RpcError(200, METHOD_NOT_FOUND, 'Method not found')
    return 200, {'jsonrpc': '2.0', 'id': request_id, 'result': result}
