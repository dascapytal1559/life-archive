"""The nightly copy. Intent: the approved design: a checked copy at 03:10, unchanged files hard-linked
so no night rewrites them, 30 nights kept."""
import datetime
import errno
import os
import shutil
import sqlite3
import tempfile
import unittest
from unittest import mock

import backup
import before_deploy
import store as stores


class Backups(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.vault = stores.Store(os.path.join(folder.name, 'store'))
        self.folder = os.path.join(folder.name, 'backups')
        os.makedirs(self.folder)
        self.vault.add({'merchant': 'Harbour Grocers', 'balance_cents': 5000}, 'card-0001', 'Alex', 'web', ('Alex',))
        self.vault.attach('gc-0001', 'v.pdf', b'%PDF-1.7 voucher', 'Alex', 'web')

    def night(self, day, hour, minute):
        moment = datetime.datetime(2027, 1, day, hour, minute)
        backup.Nightly(self.vault, self.folder, clock=lambda: moment).tick()

    def test_deploy_protects_new_spends_without_replacing_an_earlier_copy(self):
        # A redeploy needs a fresh recovery point even if the nightly job already ran.
        self.night(1, 3, 10)
        self.vault.transact('gc-0001', 'spend', 'spend-0001', 'Alex', 'web', amount_cents=1250)
        before_deploy.snapshot(self.vault.folder, self.folder)
        self.vault.transact('gc-0001', 'spend', 'spend-0002', 'Alex', 'web', amount_cents=250)
        with self.assertRaises(SystemExit):
            before_deploy.snapshot(self.vault.folder, self.folder)
        for name, cents in [('2027-01-01', 5000), ('before-deploy', 3750)]:
            db = sqlite3.connect(os.path.join(self.folder, name, 'vault.db'))
            self.addCleanup(db.close)
            self.assertEqual(db.execute('SELECT balance_cents FROM cards').fetchall(), [(cents,)])

    def test_deploy_stops_on_a_damaged_voucher_even_when_its_size_matches(self):
        # A good database alone cannot recover the card when the voucher holds its code.
        self.night(1, 3, 10)
        files = os.path.join(self.folder, '2027-01-01', 'files')
        with open(os.path.join(files, os.listdir(files)[0]), 'r+b') as copy:
            copy.write(b'!')
        with self.assertRaisesRegex(SystemExit, 'attachment verification failed'):
            before_deploy.snapshot(self.vault.folder, self.folder)

    def test_a_copy_opens_alone_and_an_unchanged_file_is_linked_not_copied(self):
        self.night(1, 3, 10)
        self.night(2, 3, 10)
        first, second = (os.path.join(self.folder, day, 'files') for day in ('2027-01-01', '2027-01-02'))
        name = os.listdir(first)[0]
        self.assertTrue(os.path.samefile(os.path.join(first, name), os.path.join(second, name)))
        db = sqlite3.connect(os.path.join(self.folder, '2027-01-02', 'vault.db'))
        self.addCleanup(db.close)
        self.assertEqual(db.execute('SELECT balance_cents FROM cards').fetchall(), [(5000,)])
        self.assertEqual(sorted(os.listdir(os.path.join(self.folder, '2027-01-02'))), ['files', 'vault.db'])

    def test_a_night_the_file_system_refuses_a_link_is_still_a_whole_copy(self):
        # Intent: a refused hard link must not lose the night's backup.
        self.night(1, 3, 10)
        with mock.patch.object(os, 'link', side_effect=OSError(errno.EPERM, 'Operation not permitted')):
            self.night(2, 3, 10)
        first, second = (os.path.join(self.folder, day, 'files') for day in ('2027-01-01', '2027-01-02'))
        name = os.listdir(first)[0]
        with open(os.path.join(second, name), 'rb') as copy:
            self.assertEqual(copy.read(), b'%PDF-1.7 voucher')

    def test_a_nights_copy_put_back_still_holds_the_cards_picture_and_pdf(self):
        # Intent: the owner's ask that each card can store a picture or a PDF, and that the backup keeps them.
        files = {'photo.png': b'\x89PNG\r\n\x1a\nphoto', 'voucher.pdf': b'%PDF-1.7 the voucher'}
        for name, data in files.items():
            self.vault.attach('gc-0001', name, data, 'Alex', 'web')
        self.night(1, 3, 10)
        restored = tempfile.TemporaryDirectory()
        self.addCleanup(restored.cleanup)
        # What restore.sh does: the day's vault.db and files/ become the store.
        shutil.copytree(os.path.join(self.folder, '2027-01-01'), restored.name, dirs_exist_ok=True)
        vault = stores.Store(restored.name)
        kept = {}
        for item in vault.card('gc-0001')['attachments']:
            with open(vault.file_path(item['sha256']), 'rb') as file:
                kept[item['name']] = file.read()
        self.assertEqual({name: kept[name] for name in files}, files)

    def test_it_waits_for_ten_past_three_except_for_the_first_copy(self):
        self.night(1, 1, 0)
        self.night(2, 3, 9)
        self.assertEqual(backup.days_kept(self.folder), ['2027-01-01'])
        self.night(2, 3, 10)
        self.assertEqual(backup.days_kept(self.folder), ['2027-01-01', '2027-01-02'])

    def test_thirty_nights_are_kept_and_a_pruned_night_takes_no_shared_file(self):
        for day in range(1, 32):
            self.night(day, 4, 0)
        kept = backup.days_kept(self.folder)
        self.assertEqual((len(kept), kept[0]), (30, '2027-01-02'))
        self.assertEqual(len(os.listdir(os.path.join(self.folder, kept[0], 'files'))), 1)


if __name__ == '__main__':
    unittest.main()
