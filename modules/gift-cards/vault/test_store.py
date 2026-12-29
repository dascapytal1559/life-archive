"""Money, the ledger and the trail. Intent: the approved design: whole cents, idempotent
spends, versions, soft delete, and a trail that holds every write with the secrets masked."""
import errno
import json
import os
import sqlite3
import tempfile
import unittest
from unittest import mock

import store as stores

OWNERS = ('Alex', 'Sam')


class StoreCase(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.vault = stores.Store(folder.name)
        self.card = self.vault.add({'merchant': 'Timber & Nail', 'balance_cents': 10000,
                                    'card_number': '6280 0001 2345 9104', 'pin': '5501'}, 'card-0001', 'Alex', 'web', OWNERS)

    def spend(self, cents, client_id='spend-0001', by='Sam'):
        return self.vault.transact('gc-0001', 'spend', client_id, by, 'web', amount_cents=cents)

    def rows(self, query):
        with self.vault.connection() as db:
            return [tuple(row) for row in db.execute(query)]


class Scanning(StoreCase):
    """Intent: the approved design: a card's code is drawn as a barcode to be scanned in a shop."""

    def test_a_card_added_with_a_number_and_no_format_gets_a_barcode(self):
        self.assertEqual(self.card['barcode_format'], 'code128')
        link_only = self.vault.add({'merchant': 'Online Voucher', 'claim_url': 'https://example.com/claim/1'},
                                   'card-0002', 'Alex', 'web', OWNERS)
        self.assertEqual(link_only['barcode_format'], 'none')


class Money(StoreCase):
    def test_a_spend_sent_twice_takes_the_money_once(self):
        self.spend(4250)
        card = self.spend(4250)
        self.assertEqual(card['balance_cents'], 5750)
        self.assertEqual(len(self.vault.card('gc-0001')['transactions']), 1)

    def test_a_spend_over_the_balance_or_not_in_whole_cents_is_refused(self):
        for amount in (10001, 0, -5, 42.5, '42', True):
            with self.assertRaises(stores.Invalid, msg=repr(amount)):
                self.spend(amount)
        self.assertEqual(self.vault.card('gc-0001')['balance_cents'], 10000)

    def test_spending_it_all_marks_it_used_and_a_refund_reopens_it(self):
        self.assertEqual(self.spend(10000)['status'], 'used')
        with self.assertRaises(stores.Conflict):
            self.spend(1, 'spend-0002')
        card = self.vault.transact('gc-0001', 'reopen', 'back-0001', 'Sam', 'web', balance_cents=2000)
        self.assertEqual((card['status'], card['balance_cents']), ('active', 2000))

    def test_undoing_mark_used_gives_the_balance_back(self):
        self.vault.transact('gc-0001', 'mark_used', 'used-0001', 'Alex', 'web')
        card = self.vault.transact('gc-0001', 'reopen', 'back-0001', 'Alex', 'web')
        self.assertEqual((card['status'], card['balance_cents']), ('active', 10000))

    def test_an_edit_from_an_old_reading_is_refused(self):
        self.spend(100)
        with self.assertRaises(stores.Conflict):
            self.vault.edit('gc-0001', {'notes': 'late'}, self.card['version'], 'Alex', 'web', OWNERS)

    def test_the_same_add_sent_twice_makes_one_card(self):
        self.vault.add({'merchant': 'Timber & Nail'}, 'card-0001', 'Alex', 'web', OWNERS)
        self.assertEqual(len(self.vault.cards()), 1)


class Files(StoreCase):
    """Intent: a file that is on no card must not stay on disk or in the backups."""

    def left(self):
        return [name for folder in ('files', 'incoming') for name in os.listdir(os.path.join(self.vault.folder, folder))]

    def test_a_file_for_a_card_that_does_not_exist_is_not_kept(self):
        with self.assertRaises(stores.Missing):
            self.vault.attach('gc-0099', 'v.pdf', b'%PDF-1.7 voucher', 'Alex', 'web')
        self.assertEqual(self.left(), [])

    def test_a_write_that_fails_leaves_no_part_of_the_file(self):
        # The disk filling up, at the point the finished file takes its name.
        full = OSError(errno.ENOSPC, 'No space left on device')
        with mock.patch.object(os, 'replace', side_effect=full), self.assertRaises(OSError):
            self.vault.attach('gc-0001', 'v.pdf', b'%PDF-1.7 voucher', 'Alex', 'web')
        self.assertEqual(self.left(), [])


class Activity(StoreCase):
    def test_each_event_names_its_cards_currency(self):
        # Intent: a spend on a card in another currency must show in that currency.
        self.vault.add({'merchant': 'Kiwi Books', 'balance_cents': 5000, 'currency': 'NZD'}, 'card-0002', 'Alex',
                       'web', OWNERS)
        self.vault.transact('gc-0002', 'spend', 'spend-0009', 'Alex', 'web', amount_cents=100)
        spent = next(event for event in self.vault.activity() if event['what'] == 'spent')
        self.assertEqual(spent['currency'], 'NZD')


class Kept(StoreCase):
    def test_a_removed_card_leaves_the_list_and_keeps_its_row(self):
        self.vault.remove('gc-0001', 1, 'Alex', 'web')
        self.assertEqual(self.vault.cards(), [])
        with self.assertRaises(stores.Missing):
            self.vault.card('gc-0001')
        self.assertEqual(self.rows('SELECT id FROM cards'), [('gc-0001',)])

    def test_the_trail_holds_each_write_and_no_secret(self):
        self.vault.edit('gc-0001', {'pin': '8842', 'card_number': '6280 0009 9999 7777'}, 1, 'Sam', 'web', OWNERS)
        trail = self.rows('SELECT by, action, changes FROM trail ORDER BY seq')
        self.assertEqual([row[:2] for row in trail], [('Alex', 'added'), ('Sam', 'changed')])
        changes = json.loads(trail[1][2])
        self.assertEqual(changes['pin'], ['<set>', '<changed>'])
        self.assertEqual(changes['card_number'], ['<set>', '<changed>'])
        for secret in ('5501', '8842', '6280 0001', '6280 0009'):
            self.assertNotIn(secret, str(trail))

    def test_a_write_that_names_no_writer_and_any_change_to_the_record_are_refused(self):
        self.spend(100)
        for statement in ("UPDATE cards SET balance_cents = 1", 'DELETE FROM cards', 'DELETE FROM transactions',
                          "UPDATE trail SET by = 'Riley'", 'DELETE FROM trail'):
            with self.subTest(statement), self.assertRaises(sqlite3.Error):
                with self.vault.connection() as db:
                    db.execute(statement)
        self.assertEqual(self.vault.card('gc-0001')['balance_cents'], 9900)


if __name__ == '__main__':
    unittest.main()


class Checking(StoreCase):
    """Intent: the balance checker: an outcome is one ledger line, sent twice it counts once, and a refused
    number or PIN stops checks until someone edits it."""

    def check(self, outcome='ok', client_id='check-0001', **more):
        return self.vault.record_check('gc-0001', client_id, outcome, 'Alex', 'checker', **more)

    def test_a_balance_read_sets_the_balance_and_expiry_with_one_ledger_line_even_if_sent_twice(self):
        self.check(balance_cents=4250, expires_at='2030-01-31')
        card = self.check(balance_cents=4250, expires_at='2030-01-31')
        self.assertEqual((card['balance_cents'], card['expires_at'], card['check_state']), (4250, '2030-01-31', 'ok'))
        ledger = self.vault.card('gc-0001')['transactions']
        self.assertEqual([(line['type'], line['delta_cents'], line['after_cents'], line['via']) for line in ledger],
                         [('check', -5750, 4250, 'checker')])

    def test_an_empty_card_is_marked_used_and_an_archived_one_stays_archived(self):
        self.assertEqual(self.check(balance_cents=0)['status'], 'used')
        self.vault.add({'merchant': 'Timber & Nail', 'balance_cents': 5, 'card_number': '6280 0001 2345 0000',
                        'pin': '1111'}, 'card-0002', 'Alex', 'web', OWNERS)
        self.vault.edit('gc-0002', {}, 1, 'Alex', 'web', OWNERS, archived=True)
        self.assertEqual(self.vault.record_check('gc-0002', 'check-0002', 'ok', 'Alex', 'checker', balance_cents=0)['status'],
                         'archived')

    def test_a_refusal_keeps_the_balance_and_is_cleared_only_by_editing_the_number_or_pin(self):
        card = self.check('rejected', words='The page did not accept the number or PIN.')
        self.assertEqual((card['balance_cents'], card['check_state']), (10000, 'rejected'))
        with self.assertRaises(stores.Conflict):
            self.vault.ask_check('gc-0001', 'Alex', 'web')
        self.assertEqual(self.vault.edit('gc-0001', {'notes': 'x'}, 2, 'Alex', 'web', OWNERS)['check_state'], 'rejected')
        edited = self.vault.edit('gc-0001', {'pin': '5502'}, 3, 'Alex', 'web', OWNERS)
        self.assertEqual((edited['check_state'], edited['check_words']), (None, None))

    def test_typing_the_same_pin_again_also_clears_a_refusal_the_site_got_wrong(self):
        self.check('rejected')
        pin = self.vault.reveal('gc-0001', 'Alex', 'web', 'copy')['pin']
        self.assertIsNone(self.vault.edit('gc-0001', {'pin': pin}, 2, 'Alex', 'web', OWNERS)['check_state'])

    def test_words_that_hold_the_number_the_pin_or_a_long_run_of_digits_are_refused(self):
        for words in ('card 6280000123459104', 'PIN 5501 refused', 'ref 123456'):
            with self.assertRaises(stores.Invalid, msg=words):
                self.check('error', words=words)
        self.assertEqual(self.vault.card('gc-0001')['transactions'], [])

    def test_only_an_ok_outcome_carries_a_balance_and_it_must_be_whole_cents(self):
        with self.assertRaises(stores.Invalid):
            self.check('error', balance_cents=100)
        for cents in (None, -1, 12.5, True):
            with self.assertRaises(stores.Invalid, msg=repr(cents)):
                self.check(balance_cents=cents)

    def test_asking_twice_keeps_the_first_asking_and_needs_a_number_and_pin(self):
        first = self.vault.ask_check('gc-0001', 'Alex', 'web')
        again = self.vault.ask_check('gc-0001', 'Sam', 'web')
        self.assertEqual((first['check_state'], again['check_asked_at']), ('asked', first['check_asked_at']))
        self.vault.add({'merchant': 'Online Voucher', 'claim_url': 'https://example.com/claim/1'}, 'card-0002', 'Alex', 'web', OWNERS)
        with self.assertRaises(stores.Invalid):
            self.vault.ask_check('gc-0002', 'Alex', 'web')

    def test_a_check_reveal_gives_the_number_and_pin_alone_and_is_logged(self):
        self.vault.add({'merchant': 'Timber & Nail', 'claim_url': 'https://example.com/claim/9', 'card_number': '1',
                        'pin': '2'}, 'card-0002', 'Alex', 'web', OWNERS)
        secrets = self.vault.reveal('gc-0002', 'Alex', 'checker', 'check')
        self.assertEqual(set(secrets), {'card_number', 'pin'})
        self.assertEqual(self.rows("SELECT via, what FROM access_log"), [('checker', 'check')])
        with self.assertRaises(stores.Invalid):
            self.vault.reveal('gc-0002', 'Alex', 'checker', 'peek')

    def test_a_vault_made_before_the_checker_gains_its_columns_and_keeps_its_cards(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        old = stores.Store(folder.name)
        old.add({'merchant': 'Timber & Nail', 'balance_cents': 5}, 'card-0001', 'Alex', 'web', OWNERS)
        with old.connection() as db:
            # The way a vault of before looked: no check columns, and triggers that do not name them.
            for trigger in ('cards_insert', 'cards_update', 'cards_delete'):
                db.execute(f'DROP TRIGGER {trigger}')
            for name in stores.CHECK_COLUMNS:
                db.execute(f'ALTER TABLE cards DROP COLUMN {name}')
        card = stores.Store(folder.name).card('gc-0001')
        self.assertEqual((card['merchant'], card['check_state']), ('Timber & Nail', None))
