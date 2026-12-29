"""Who may reach the vault and what comes back, over a real socket. Intent: the approved design:
members only for every read and write, /health alone open, Origin on changes, no-store, a strict CSP."""
import datetime
import os
import unittest

import server

from vaultcase import ALEX, ORIGIN, SAM, UnixConnection, VaultCase

# Every route that reads or changes something, one of each kind.
ROUTES = (('GET', '/'), ('GET', '/active'), ('GET', '/assets/app.js'), ('GET', '/api/cards'),
          ('GET', '/api/cards/gc-0001'), ('GET', '/api/activity'), ('GET', '/api/whoami'), ('GET', '/api/merchants'),
          ('GET', '/api/files/' + 'a' * 64), ('POST', '/api/cards'), ('POST', '/api/cards/gc-0001/reveal'),
          ('PATCH', '/api/cards/gc-0001'), ('DELETE', '/api/cards/gc-0001'),
          ('POST', '/api/cards/gc-0001/transactions'), ('POST', '/mcp'), ('OPTIONS', '/api/cards'),
          ('GET', '/api/logos'), ('GET', '/api/logos/wanted'), ('GET', '/api/logos/' + 'a' * 64),
          ('POST', '/api/logos/harbourgrocers'))


class Who(VaultCase):
    def test_health_answers_anyone_and_says_nothing_else(self):
        status, _, body = self.send('GET', '/health', login=None)
        self.assertEqual((status, body), (200, {'ok': True}))

    def test_health_fails_when_the_cards_cannot_be_read(self):
        # Intent: the design's tailnet watch reads /health to say the vault works, not only that it runs.
        for name in os.listdir(self.vault.folder):
            if name.startswith('vault.db'):
                os.remove(os.path.join(self.vault.folder, name))
        self.assertEqual(self.send('GET', '/health', login=None)[0], 503)

    def test_a_device_with_no_login_or_an_unlisted_one_reaches_nothing(self):
        self.add()
        for login in (None, 'riley@example.com'):
            for method, path in ROUTES:
                with self.subTest(login=login, method=method, path=path):
                    status, _, body = self.send(method, path, b'{}', login=login,
                                                headers={'Content-Type': 'application/json'})
                    self.assertEqual((status, body), (403, {'error': 'This vault is for its members.'}))

    def test_both_members_read_what_the_other_added(self):
        self.add()
        for login in (ALEX, SAM):
            self.assertEqual(self.ok('GET', '/api/cards', login=login)['cards'][0]['added_by'], 'Alex')

    def test_the_member_list_is_read_for_each_request(self):
        with open(self.config, 'w') as config:
            config.write(f'MEMBERS="{SAM}=Sam"\n')
        self.assertEqual(self.send('GET', '/api/cards', login=ALEX)[0], 403)

    def test_a_change_from_another_origin_or_with_none_is_refused_and_changes_nothing(self):
        for origin in ('https://elsewhere.example', 'https://other.example.ts.net', None):
            status, _, _ = self.send('POST', '/api/cards', {'client_id': 'card-0001', 'merchant': 'X'}, origin=origin)
            self.assertEqual(status, 403)
        self.assertEqual(self.ok('GET', '/api/cards')['cards'], [])

    def test_a_form_post_is_refused(self):
        status, _, _ = self.send('POST', '/api/cards', b'merchant=X',
                                 headers={'Content-Type': 'application/x-www-form-urlencoded'})
        self.assertEqual(status, 415)


class Answers(VaultCase):
    def test_nothing_may_be_cached_and_only_known_pages_may_frame(self):
        self.add()
        for method, path, login in (('GET', '/health', None), ('GET', '/', ALEX), ('GET', '/api/cards', ALEX),
                                    ('GET', '/api/cards', None)):
            _, headers, _ = self.send(method, path, login=login)
            self.assertEqual(headers['Cache-Control'], 'no-store', path)
            self.assertIn("default-src 'self'", headers['Content-Security-Policy'])
            # The page reads a card's barcode from its files with WebAssembly it serves itself.
            self.assertIn("script-src 'self' 'wasm-unsafe-eval'", headers['Content-Security-Policy'])
            self.assertIn("frame-ancestors 'self' http://127.0.0.1:* http://localhost:* https://*.example.ts.net",
                          headers['Content-Security-Policy'])

    def test_the_app_answers_at_its_own_addresses_and_no_file_outside_it(self):
        for path in ('/', '/active', '/archive', '/activity', '/add', '/cards/gc-0001'):
            status, headers, body = self.send('GET', path)
            self.assertEqual((status, body), (200, b'<title>Gift cards</title>'), path)
        self.assertEqual(self.send('GET', '/assets/app.js')[2], b'app()')
        for path in ('/../config', '/%2e%2e/config', '/assets/../../config', '/nothing'):
            self.assertEqual(self.send('GET', path)[0], 404, path)

    def test_a_card_reads_back_masked_and_reveal_alone_gives_its_secrets(self):
        card = self.add(claim_url='https://cards.example/claim/abc123')
        self.assertEqual(card['card_last4'], '4821')
        for reply in (card, self.ok('GET', '/api/cards'), self.ok('GET', '/api/cards/gc-0001'),
                      self.ok('GET', '/api/activity')):
            for secret in ('6006', '7319', 'abc123'):
                self.assertNotIn(secret, str(reply))
        self.assertEqual(self.ok('POST', '/api/cards/gc-0001/reveal', {'purpose': 'copy'}),
                         {'card_number': '6006 4912 3456 4821', 'pin': '7319',
                          'claim_url': 'https://cards.example/claim/abc123'})
        latest = self.ok('GET', '/api/activity')['activity'][0]
        self.assertEqual((latest['by'], latest['what']), ('Alex', 'copied the code'))

    def test_a_claim_link_that_would_run_as_the_page_is_refused(self):
        status, _, _ = self.send('POST', '/api/cards', {'client_id': 'card-0001', 'merchant': 'X',
                                                        'claim_url': 'javascript:alert(1)'})
        self.assertEqual(status, 400)


class Connections(VaultCase):
    def test_a_delete_that_carries_a_body_leaves_the_connection_fit_for_the_next_request(self):
        # Intent: Tailscale Serve reuses connections, and the page reloads after a delete.
        self.add()
        self.ok('POST', '/api/cards/gc-0001/attachments?name=v.pdf', b'%PDF-1.7 voucher',
                headers={'Content-Type': 'application/octet-stream'})
        connection = UnixConnection(self.socket)
        self.addCleanup(connection.close)
        member = {'Tailscale-User-Login': ALEX, 'Origin': ORIGIN}
        connection.request('DELETE', '/api/cards/gc-0001/attachments/1', body=b'{}', headers=member)
        first = connection.getresponse()
        first.read()
        connection.request('GET', '/api/cards', headers=member)
        second = connection.getresponse()
        second.read()
        self.assertEqual((first.status, second.status), (200, 200))


class Files(VaultCase):
    def upload(self, name, data):
        card = self.ok('POST', f'/api/cards/gc-0001/attachments?name={name}', data,
                       headers={'Content-Type': 'application/octet-stream'})['card']
        return card['attachments'][-1]

    def test_only_what_the_bytes_say_is_a_picture_or_pdf_shows_in_the_page(self):
        self.add()
        cases = (('v.png', b'\x89PNG\r\n\x1a\n...', 'image/png', 'inline'),
                 ('v.jpg', b'\xff\xd8\xff\xe0...', 'image/jpeg', 'inline'),
                 ('v.webp', b'RIFF\x00\x00\x00\x00WEBPVP8 ', 'image/webp', 'inline'),
                 ('v.pdf', b'%PDF-1.7 ...', 'application/pdf', 'inline'),
                 ('page.png', b'<script>alert(1)</script>', 'application/octet-stream', 'attachment'),
                 ('art.svg', b'<svg onload="alert(1)"/>', 'application/octet-stream', 'attachment'))
        for name, data, kind, disposition in cases:
            with self.subTest(name):
                digest = self.upload(name, data)['sha256']
                status, headers, body = self.send('GET', f'/api/files/{digest}')
                self.assertEqual((status, headers['Content-Type'], body), (200, kind, data))
                self.assertTrue(headers['Content-Disposition'].startswith(disposition))
                self.assertEqual(headers['Cache-Control'], 'no-store')

    def test_a_removed_file_is_no_longer_served(self):
        self.add()
        item = self.upload('v.pdf', b'%PDF-1.7 voucher')
        self.ok('DELETE', f"/api/cards/gc-0001/attachments/{item['id']}")
        self.assertEqual(self.send('GET', f"/api/files/{item['sha256']}")[0], 404)


class Merchants(VaultCase):
    def test_the_registry_lists_forty_three_merchants_and_says_which_can_be_checked(self):
        # Intent: the approved plan's registry of 43 brands, seven of them (Coles' group) checked automatically.
        merchants = self.ok('GET', '/api/merchants')['merchants']
        self.assertEqual(len(merchants), 43)
        names = [name.replace(' ', '').lower() for row in merchants for name in row['names']]
        self.assertEqual(len(names), len(set(names)))
        self.assertEqual({row['id'] for row in merchants if row['check'] == 'auto'},
                         {'coles', 'coles-group-myer', 'kmart', 'target', 'liquorland', 'first-choice', 'vintage-cellars'})
        self.assertEqual({row['check'] for row in merchants}, {'auto', 'possible', 'by-hand'})
        coles = next(row for row in merchants if row['id'] == 'coles')
        self.assertEqual((coles['page'], coles['number'], coles['pin']),
                         ('https://www.giftcards.com.au/CheckBalance', {'digits': [17, 17], 'take': 'last'}, {'digits': [4, 4]}))


class Checker(VaultCase):
    """Intent: the balance checker on a member's Mac: it sends no Origin, and may make only the two writes
    (reveal for a check, and an outcome), only as JSON, only for a merchant the registry says is automatic."""

    def coles(self, client_id='card-0001', **fields):
        return self.add(client_id, merchant='Coles', card_number='6273 3500 0911 0003 2', pin='1234', **fields)

    def checker(self, method, path, body=None, **how):
        return self.send(method, path, body, origin=None, **how)

    def test_check_now_makes_the_card_due_and_the_checker_reads_it_with_no_secret(self):
        self.coles()
        self.add('card-0002', merchant='Myer', card_number='1' * 16, pin='1234')
        self.add('card-0003', merchant='Corner Shop Co', card_number='2' * 16, pin='4321')
        self.ok('POST', '/api/cards/gc-0001/check', {})
        reply = self.ok('GET', '/api/checks')
        self.assertEqual([(row['id'], row['merchant_id'], row['asked']) for row in reply['checks']],
                         [('gc-0001', 'coles', True)])
        self.assertEqual([(row['id'], row['merchant_check']) for row in reply['others']],
                         [('gc-0002', 'possible'), ('gc-0003', 'unknown')])
        for secret in ('6273', '1234', '4321'):
            self.assertNotIn(secret, str(reply))

    def test_a_card_never_checked_is_due_and_one_checked_today_or_refused_is_not(self):
        self.coles()
        self.assertEqual(len(self.ok('GET', '/api/checks')['checks']), 1)
        self.checker('POST', '/api/cards/gc-0001/checked', {'client_id': 'check-0001', 'outcome': 'ok', 'balance_cents': 2500})
        self.assertEqual(self.ok('GET', '/api/checks')['checks'], [])
        self.ok('POST', '/api/cards/gc-0001/check', {})
        self.assertEqual(len(self.ok('GET', '/api/checks')['checks']), 1)
        self.checker('POST', '/api/cards/gc-0001/checked', {'client_id': 'check-0002', 'outcome': 'rejected'})
        self.assertEqual(self.ok('GET', '/api/checks')['checks'], [])

    def test_adding_a_card_of_an_automatic_merchant_asks_for_its_first_check_and_a_hand_one_does_not(self):
        self.assertEqual(self.coles()['check_state'], 'asked')
        self.assertIsNone(self.add('card-0002', merchant='Apple', card_number='6280 0001 2345 9104', pin='4321')['check_state'])

    def test_a_card_is_due_a_week_after_a_balance_was_read_and_a_day_after_a_check_that_stopped(self):
        def due(state, days):
            checked = (datetime.datetime.now().astimezone() - datetime.timedelta(days=days)).isoformat()
            return server.is_due({'checked_at': checked, 'check_state': state})
        self.assertEqual([due('ok', 6), due('ok', 8), due('needs-you', 0.5), due('needs-you', 2)],
                         [False, True, False, True])

    def test_check_now_on_a_card_of_a_hand_merchant_or_an_unknown_one_is_refused(self):
        self.add('card-0001', merchant='Apple')
        self.add('card-0002', merchant='Corner Shop Co')
        for card in ('gc-0001', 'gc-0002'):
            self.assertEqual(self.send('POST', f'/api/cards/{card}/check', {})[0], 409)

    def test_the_checker_may_reveal_for_a_check_and_report_an_outcome_with_no_origin(self):
        self.coles()
        status, _, secrets = self.checker('POST', '/api/cards/gc-0001/reveal', {'purpose': 'check'})
        self.assertEqual((status, secrets), (200, {'card_number': '6273 3500 0911 0003 2', 'pin': '1234'}))
        status, _, body = self.checker('POST', '/api/cards/gc-0001/checked',
                                       {'client_id': 'check-0001', 'outcome': 'ok', 'balance_cents': 2500})
        self.assertEqual((status, body['card']['balance_cents']), (200, 2500))
        newest = self.ok('GET', '/api/activity')['activity'][:2]
        self.assertEqual({(event['what'], event['via']) for event in newest},
                         {('checked the balance', 'checker'), ('gave the code to a balance check', 'checker')})

    def test_the_same_outcome_sent_again_changes_nothing(self):
        self.coles()
        body = {'client_id': 'check-0001', 'outcome': 'ok', 'balance_cents': 2500}
        self.checker('POST', '/api/cards/gc-0001/checked', body)
        self.checker('POST', '/api/cards/gc-0001/checked', body)
        self.assertEqual(len(self.ok('GET', '/api/cards/gc-0001')['card']['transactions']), 1)

    def test_with_no_origin_nothing_but_those_two_writes_as_json_goes_through(self):
        self.coles()
        for method, path, body in (('POST', '/api/cards', {'client_id': 'card-0009', 'merchant': 'X'}),
                                   ('POST', '/api/cards/gc-0001/check', {}),
                                   ('PATCH', '/api/cards/gc-0001', {'expected_version': 1}),
                                   ('POST', '/api/cards/gc-0001/reveal', {'purpose': 'reveal'}),
                                   ('POST', '/api/cards/gc-0001/reveal', {'purpose': 'copy'}),
                                   ('POST', '/api/cards/gc-0001/transactions', {})):
            with self.subTest(path=path, body=body):
                self.assertEqual(self.checker(method, path, body)[0], 403)
        for path, body in (('/api/cards/gc-0001/reveal', b'purpose=check'), ('/api/cards/gc-0001/checked', b'outcome=ok')):
            status, _, _ = self.checker('POST', path, body, headers={'Content-Type': 'application/x-www-form-urlencoded'})
            self.assertEqual(status, 415, path)
        self.assertEqual(self.ok('GET', '/api/cards/gc-0001')['card']['transactions'], [])

    def test_another_origin_is_still_refused_the_checkers_writes(self):
        self.coles()
        for path in ('/api/cards/gc-0001/reveal', '/api/cards/gc-0001/checked'):
            status, _, _ = self.send('POST', path, {'purpose': 'check'}, origin='https://elsewhere.example')
            self.assertEqual(status, 403, path)

    def test_a_check_reveal_for_a_card_that_is_not_automatic_gives_nothing(self):
        self.add('card-0001', merchant='Myer', card_number='1' * 16, pin='1234')
        status, _, body = self.checker('POST', '/api/cards/gc-0001/reveal', {'purpose': 'check'})
        self.assertEqual(status, 409)
        self.assertNotIn('1234', str(body))
        self.assertEqual(self.ok('GET', '/api/activity')['activity'][-1]['what'], 'added')


if __name__ == '__main__':
    unittest.main()
