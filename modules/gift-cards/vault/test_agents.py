"""The vault's agent access policy: members' agents may add a card whole, PIN included, reveal its code and PIN, each
reveal logged, and read its files; nothing but the logged reveal gives a PIN back."""
import base64
import unittest

from vaultcase import ALEX, VaultCase

PNG = b'\x89PNG\r\n\x1a\nvoucher'


class Agents(VaultCase):
    def rpc(self, method, params=None, login=ALEX):
        message = {'jsonrpc': '2.0', 'id': 1, 'method': method, 'params': params or {}}
        return self.send('POST', '/mcp', message, login=login, origin=None)

    def tool(self, name, /, **arguments):
        status, _, reply = self.rpc('tools/call', {'name': name, 'arguments': arguments})
        self.assertEqual(status, 200, reply)
        return reply['result']

    def both_cards(self):
        for client_id, fields in (('with-pin-1', {}), ('without-pin-1', {'pin': None, 'merchant': 'Bright Books'})):
            card = self.add(client_id, **fields)
            self.ok('POST', f"/api/cards/{card['id']}/attachments?name=v.png", PNG,
                    headers={'Content-Type': 'application/octet-stream'})

    def test_reveal_gives_the_code_and_the_pin_and_is_logged(self):
        # Intent: the owner's ask that agents read a card's PIN from the vault as well as its code.
        self.both_cards()
        given = self.tool('reveal_card', card_id='gc-0001')['structuredContent']
        self.assertEqual(given, {'card_id': 'gc-0001', 'card_number': '6006 4912 3456 4821', 'pin': '7319',
                                 'claim_url': None})
        latest = self.ok('GET', '/api/activity')['activity'][0]
        self.assertEqual((latest['by'], latest['via'], latest['what']), ('Alex', 'agent', 'revealed the code'))

    def test_only_the_logged_reveal_gives_the_pin(self):
        self.both_cards()
        calls = [('list_cards', {}), ('get_card', {'card_id': 'gc-0001'}), ('expiring_soon', {}), ('activity', {}),
                 ('record_spend', {'card_id': 'gc-0001', 'client_id': 'spend-0001', 'amount_cents': 100}),
                 ('update_card', {'card_id': 'gc-0001', 'expected_version': 2, 'notes': 'n'})]
        for name, arguments in calls:
            with self.subTest(name):
                result = self.tool(name, **arguments)
                self.assertFalse(result['isError'], result)
                self.assertNotIn('7319', str(result))

    def test_an_agent_adds_a_card_with_its_pin(self):
        # Intent: the owner's ask that his agent can add any gift card it is handed, PIN included.
        added = self.tool('add_card', client_id='agent-0001', merchant='Harbour Grocers', balance_cents=50000,
                          card_number='6006 4912 3456 4821', pin='7319')
        self.assertFalse(added['isError'], added)
        self.assertTrue(added['structuredContent']['card']['has_pin'])
        self.assertNotIn('7319', str(added) + str(self.tool('activity')))
        self.assertEqual(self.tool('reveal_card', card_id='gc-0001')['structuredContent']['pin'], '7319')

    def test_an_agent_sets_the_pin_of_a_card_added_without_one(self):
        # Intent: as above, for a card whose PIN is handed over after the card was added.
        self.tool('add_card', client_id='agent-0001', merchant='Harbour Grocers', card_number='6006 4912 3456 4821')
        changed = self.tool('update_card', card_id='gc-0001', expected_version=1, pin='7319')
        self.assertFalse(changed['isError'], changed)
        activity = self.tool('activity')['structuredContent']['activity']
        self.assertEqual((activity[0]['via'], activity[0]['what']), ('agent', 'edited pin'))
        self.assertNotIn('7319', str(changed) + str(activity))
        self.assertEqual(self.tool('reveal_card', card_id='gc-0001')['structuredContent']['pin'], '7319')

    def test_get_card_gives_the_path_of_a_file_on_a_card_with_a_pin(self):
        # Intent: the owner's ask that agents read a card's PIN; its files were held back only because they may show it.
        self.both_cards()
        with_pin = self.tool('get_card', card_id='gc-0001')['structuredContent']['card']['attachments']
        self.assertEqual(self.send('GET', '/' + with_pin[0]['path'])[2], PNG)

    def test_an_agent_keeps_a_picture_and_a_pdf_on_a_card_and_reads_them_back(self):
        # Intent: the owner's ask that each card can store a picture or a PDF, through the agents' endpoint too.
        self.tool('add_card', client_id='agent-0001', merchant='Harbour Grocers')
        photo = PNG + bytes(200_000)
        voucher = b'%PDF-1.7 voucher'
        for name, data in (('photo.png', photo), ('voucher.pdf', voucher)):
            result = self.tool('add_attachment', card_id='gc-0001', name=name,
                               data=base64.b64encode(data).decode())
            self.assertFalse(result['isError'], result)
        card = self.tool('get_card', card_id='gc-0001')['structuredContent']['card']
        ids = [item['id'] for item in card['attachments']]
        picture = self.tool('get_attachment', card_id='gc-0001', attachment_id=ids[0])['content'][0]
        self.assertEqual((picture['type'], picture['mimeType'], base64.b64decode(picture['data'])),
                         ('image', 'image/png', photo))
        document = self.tool('get_attachment', card_id='gc-0001', attachment_id=ids[1])['content'][0]['resource']
        self.assertEqual((document['mimeType'], base64.b64decode(document['blob'])), ('application/pdf', voucher))
        left = self.tool('remove_attachment', card_id='gc-0001', attachment_id=ids[0])['structuredContent']['card']
        self.assertEqual([item['name'] for item in left['attachments']], ['voucher.pdf'])

    def test_an_agent_attaches_only_a_picture_or_a_pdf(self):
        self.tool('add_card', client_id='agent-0001', merchant='Harbour Grocers')
        for data in (base64.b64encode(b'<script>alert(1)</script>').decode(), 'not base64!'):
            self.assertTrue(self.tool('add_attachment', card_id='gc-0001', name='v.png', data=data)['isError'])
        self.assertEqual(self.ok('GET', '/api/cards/gc-0001')['card']['attachments'], [])

    def test_an_agent_is_given_the_file_of_a_card_with_a_pin(self):
        # Intent: as above, the owner's ask that agents read a card's PIN, which its files may show.
        self.both_cards()
        result = self.tool('get_attachment', card_id='gc-0001', attachment_id=1)
        self.assertFalse(result['isError'], result)
        self.assertEqual(base64.b64decode(result['content'][0]['data']), PNG)

    def test_an_agent_adds_and_spends_under_the_members_name(self):
        self.tool('add_card', client_id='agent-0001', merchant='Harbour Grocers', balance_cents=5000,
                  card_number='1111 2222 3333 4444')
        card = self.tool('record_spend', card_id='gc-0001', client_id='spend-0001',
                         amount_cents=1250)['structuredContent']['card']
        self.assertEqual((card['added_by'], card['balance_cents']), ('Alex', 3750))

    def test_a_notification_is_accepted_with_no_body_and_a_get_is_told_to_post(self):
        # Intent: the MCP transport: a notification is answered 202 with nothing, another method 405 with Allow.
        status, headers, body = self.send('POST', '/mcp', {'jsonrpc': '2.0', 'method': 'notifications/initialized'},
                                          origin=None)
        self.assertEqual((status, headers['Content-Type'], body), (202, None, b''))
        status, headers, _ = self.send('GET', '/mcp')
        self.assertEqual((status, headers['Allow']), (405, 'POST'))

    def test_both_protocol_eras_list_the_tools(self):
        legacy = self.rpc('initialize', {'protocolVersion': '2025-06-18'})[2]['result']
        self.assertEqual(legacy['protocolVersion'], '2025-06-18')
        self.assertIn('reveal_card', [tool['name'] for tool in self.rpc('tools/list')[2]['result']['tools']])
        version = '2026-07-28'
        meta = {'io.modelcontextprotocol/protocolVersion': version,
                'io.modelcontextprotocol/clientCapabilities': {}}
        status, _, reply = self.send('POST', '/mcp', {'jsonrpc': '2.0', 'id': 1, 'method': 'tools/list',
                                                      'params': {'_meta': meta}}, origin=None,
                                     headers={'MCP-Protocol-Version': version, 'Mcp-Method': 'tools/list',
                                              'Content-Type': 'application/json'})
        self.assertEqual(status, 200, reply)
        # The 2026-07-28 revision marks each result's type, which the older answer does not.
        self.assertEqual(reply['result']['resultType'], 'complete')
        self.assertIn('reveal_card', [tool['name'] for tool in reply['result']['tools']])


if __name__ == '__main__':
    unittest.main()
