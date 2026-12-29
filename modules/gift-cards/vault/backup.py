"""The vault's nightly backup: a dated folder holding vault.db and files/.

SQLite's own backup makes vault.db whole while the server writes; it is checked before it counts, and
the folder takes its day's name only once complete. A file's bytes are named by their SHA-256 and never
change, so a file the last copy holds is hard-linked to it, not copied: rewriting every file each night
is what the NAS's ransomware guard takes for ransomware. Pruning an old day removes only its names.
"""
import contextlib
import datetime
import os
import re
import shutil
import sqlite3
import time

from store import now

HOUR, MINUTE = 3, 10
KEEP = 30
RETRY_SECONDS = 3600
DAY = re.compile(r'\d{4}-\d{2}-\d{2}')


def days_kept(folder):
    return sorted(name for name in os.listdir(folder) if DAY.fullmatch(name))


def copy_store(vault, folder, day):
    """Makes `folder`/`day`, a complete copy of the store, and gives how many files were copied and linked."""
    target = os.path.join(folder, day)
    part = target + '.part'
    shutil.rmtree(part, ignore_errors=True)
    os.makedirs(os.path.join(part, 'files'))
    with vault.connection() as db:
        written = sqlite3.connect(os.path.join(part, 'vault.db'))
        try:
            db.backup(written)
            # The copy of a WAL database is one too; a single file needs no -wal beside it to restore.
            written.execute('PRAGMA journal_mode=DELETE')
            verdict = written.execute('PRAGMA integrity_check').fetchone()[0]
        finally:
            written.close()
    # SQLite leaves the -shm it made while the copy was still in WAL mode.
    with contextlib.suppress(FileNotFoundError):
        os.remove(os.path.join(part, 'vault.db-shm'))
    if verdict != 'ok':
        raise sqlite3.DatabaseError('the copy failed its integrity check')
    earlier = [name for name in days_kept(folder) if name < day]
    previous = os.path.join(folder, earlier[-1], 'files') if earlier else None
    copied = linked = 0
    # The database is copied first, so every file it names is already here to be copied.
    for entry in os.scandir(os.path.join(vault.folder, 'files')):
        there = os.path.join(part, 'files', entry.name)
        before = os.path.join(previous, entry.name) if previous else None
        if before and os.path.isfile(before) and os.path.getsize(before) == entry.stat().st_size:
            # A file system may refuse a link; the night's copy is then made whole all the same.
            with contextlib.suppress(OSError):
                os.link(before, there)
                linked += 1
                continue
        shutil.copy2(entry.path, there)
        copied += 1
    shutil.rmtree(target, ignore_errors=True)
    os.rename(part, target)
    # The folder's time is what the NAS's backup watch reads as when the copy was made.
    os.utime(target)
    return copied, linked


def prune(folder, keep=KEEP):
    for day in days_kept(folder)[:-keep]:
        shutil.rmtree(os.path.join(folder, day))


class Nightly:
    """Backs up once a day at 03:10 or the first chance after, and at once when there is no copy yet."""

    def __init__(self, vault, folder, clock=now):
        self.vault = vault
        self.folder = folder
        self.clock = clock
        self.tried = None

    def tick(self):
        moment = self.clock()
        day = moment.date().isoformat()
        try:
            kept = days_kept(self.folder)
            if day in kept or (kept and moment.time() < datetime.time(HOUR, MINUTE)):
                return
            if self.tried is not None and time.monotonic() - self.tried < RETRY_SECONDS:
                return
            self.tried = time.monotonic()
            copied, linked = copy_store(self.vault, self.folder, day)
            self.tried = None
            prune(self.folder)
        except (OSError, sqlite3.Error) as error:
            print(f'BACKUP FAILED for {day}: {type(error).__name__}', flush=True)
            return
        print(f'backup {day} done: {copied} files copied, {linked} linked', flush=True)
