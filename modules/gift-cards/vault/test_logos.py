"""Merchant logos, over a real socket. Intent: the owner's ask for company logos on the gift cards' pages, kept in the
vault so a page is drawn with no outside request, found for any card whoever added it, and looked for by the
merchant's name alone, never with a card's number or PIN."""
import base64
import datetime
import os
import unittest
from unittest import mock

import store as stores

from vaultcase import VaultCase

# A real PNG: the vault's own home-screen icon, 192 px square.
with open(os.path.join(os.path.dirname(__file__), 'web', 'public', 'icon-192.png'), 'rb') as icon:
    PNG = icon.read()


class Logos(VaultCase):
    def checker(self, method, path, body=None):
        return self.send(method, path, body, origin=None)

    def test_a_logo_sent_for_a_merchant_shows_on_every_card_of_it_and_the_browser_keeps_it(self):
        self.add('card-0001', merchant='JB Hi-Fi')
        self.add('card-0002', merchant='jb hifi')
        status, _, body = self.checker('POST', '/api/logos/jb-hi-fi',
                                       {'png': base64.b64encode(PNG).decode(), 'source': 'jbhifi.com.au'})
        self.assertEqual(status, 200, body)
        digest = body['logo']['sha256']
        self.assertEqual(self.ok('GET', '/api/logos')['logos'], {'jbhifi': digest})
        status, headers, data = self.send('GET', f'/api/logos/{digest}')
        self.assertEqual((status, headers['Content-Type'], data), (200, 'image/png', PNG))
        self.assertEqual(headers['Cache-Control'], 'private, max-age=31536000, immutable')
        self.assertEqual(self.ok('GET', '/api/logos/wanted')['wanted'], [])

    def test_the_wanted_list_names_each_merchant_once_with_its_site_and_no_card_secret(self):
        self.add('card-0001', merchant='Bunnings', card_number='6280 0098 7654 3210', pin='1188')
        self.add('card-0002', merchant='Bunnings Warehouse', card_number='6280 0098 7654 3211', pin='1189')
        self.add('card-0003', merchant='Harbour Grocers', card_number='6280 0077 7788 8899', pin='2020')
        wanted = self.ok('GET', '/api/logos/wanted')['wanted']
        self.assertEqual(sorted(wanted, key=lambda row: row['key']), [
            {'key': 'bunnings', 'name': 'Bunnings', 'registered': True, 'site': 'bunnings.com.au'},
            {'key': 'harbourgrocers', 'name': 'Harbour Grocers', 'registered': False, 'site': None}])

    def test_only_a_small_png_is_kept_and_only_for_a_merchant_a_card_has(self):
        self.add('card-0001', merchant='Bunnings')
        for data in (b'<script>alert(1)</script>', b'<svg onload="alert(1)"/>', PNG + b'\0' * stores.MAX_LOGO):
            with self.subTest(data=data[:12]):
                status, _, _ = self.checker('POST', '/api/logos/bunnings', {'png': base64.b64encode(data).decode()})
                self.assertEqual(status, 400)
        self.assertEqual(self.checker('POST', '/api/logos/myer', {'png': base64.b64encode(PNG).decode()})[0], 404)
        self.assertEqual(self.ok('GET', '/api/logos')['logos'], {})
        self.assertEqual(len(self.ok('GET', '/api/logos/wanted')['wanted']), 1)

    def test_a_merchant_with_none_found_is_looked_for_again_a_month_on_and_a_found_logo_stays(self):
        self.add('card-0001', merchant='Harbour Grocers')
        self.add('card-0002', merchant='Bunnings')
        self.checker('POST', '/api/logos/bunnings', {'png': base64.b64encode(PNG).decode()})
        for key in ('harbourgrocers', 'bunnings'):
            self.assertEqual(self.checker('POST', f'/api/logos/{key}', {})[0], 200)
        self.assertEqual(self.ok('GET', '/api/logos/wanted')['wanted'], [])
        later = stores.now() + datetime.timedelta(days=stores.LOGO_RETRY_DAYS, hours=1)
        with mock.patch.object(stores, 'now', return_value=later):
            self.assertEqual([row['key'] for row in self.ok('GET', '/api/logos/wanted')['wanted']], ['harbourgrocers'])
        self.assertEqual(list(self.ok('GET', '/api/logos')['logos']), ['bunnings'])


if __name__ == '__main__':
    unittest.main()
