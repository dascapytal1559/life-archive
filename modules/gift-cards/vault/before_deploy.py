"""Run inside the current container, before the first code replacement, with its own backup code.

The deployment copy has its own name: it cannot overwrite tonight's snapshot or reset the watch.
An interrupted update leaves a recovery point that another deploy must not overwrite.
"""
import contextlib
import hashlib
import os
from pathlib import Path
import sqlite3
import sys

import backup
import server


class CurrentStore:
    # Store's constructor creates tables. A missing database must stop a deployment instead.
    def __init__(self, folder):
        self.folder = folder

    def connection(self):
        return contextlib.closing(sqlite3.connect(f'file:{self.folder}/vault.db?mode=ro', uri=True))


def snapshot(store, backups):
    target = Path(backups, 'before-deploy')
    if target.exists():
        sys.exit('a previous deployment backup needs review')
    backup.copy_store(CurrentStore(store), backups, target.name)
    with contextlib.closing(sqlite3.connect(f'file:{target}/vault.db?immutable=1', uri=True)) as db:
        db.execute('SELECT 1 FROM cards LIMIT 1')
        for digest, size in db.execute('SELECT DISTINCT sha256, size FROM attachments'):
            with (target / 'files' / digest).open('rb') as file:
                if os.fstat(file.fileno()).st_size != size or hashlib.file_digest(file, 'sha256').hexdigest() != digest:
                    sys.exit('backup attachment verification failed')


if __name__ == '__main__':
    try:
        # The first update reads the origin from the running server; subsequent ones have a file.
        origin = getattr(server, 'ORIGIN', None) or Path('/app/origin').read_text().strip()
        if origin != Path('/app/.deploy/origin').read_text().strip() or not server.members(server.CONFIG):
            sys.exit('refusing a change of origin or a missing member list')
        os.umask(0o077)
        snapshot(server.STORE, server.BACKUPS)
    except (OSError, sqlite3.Error, ValueError):
        # No attachment name, database content or configuration value belongs in a deploy log.
        sys.exit('could not verify the current vault and its backup')
    print('Existing origin and members confirmed; database and attachment backup verified.')
