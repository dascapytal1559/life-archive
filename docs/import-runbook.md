# Import runbook

How to bring the archive up to date from every platform, at any time: an **import session**.
The captain runs one, or asks firstmate to.
Each connector has a section in its module's import runbook (`modules/<id>/docs/import-runbook.md`), headed by its id, with where a fresh copy comes from, how long it takes, where it goes, the commands, how to check it worked, and the steps a computer-use agent can take for him.
This file holds what every import shares.

Nothing here is about one person.

Rules for whoever runs a session, person or agent:

- Never open a message's text, a photo, a video or any other media.
  Exports are moved, unpacked and imported by their names, sizes and dates only.
- Put every export under `data/platform-exports/`, nowhere else, and never copy one out of `data/`.
  `data/` here is the archive's folder for short: the one `LIFE_ARCHIVE_DATA` names (`~/life-archive-data` by custom), which the commands below then take in its place.
- Take a backup before every import (`npm run archive -- backup before-import-<connector>`): a checked copy of the archive, and of each module's database beside it.
  The prune always keeps the two newest `before-import-` backups, and an older one until a NAS backup taken after it is seen to hold its databases (with no NAS backup set, for 48 hours), so each import in a session has its own restore point (data.md's "Backups"); of other backups it keeps only the newest of each day, for 48 hours.
- Never write a real name, number, username, account id or file name that holds one into this repository (see AGENTS.md, "What the repository holds").

## Every import, the same way

```sh
day=2026-10-09                                   # the day the export was made (YYYY-MM-DD; a second one that day: 2026-10-09-2)
mkdir -p ~/life-archive-data/platform-exports/<folder>/$day/    # <folder>: the platform's (its connector's section says)
mv ~/Downloads/<the export's files> ~/life-archive-data/platform-exports/<folder>/$day/
npm run archive -- backup before-import-<connector>
npm run archive -- import <connector> ~/life-archive-data/platform-exports/<folder>/$day/
npm run check-data                               # fix every problem it names before going on
```

- The import prints what it added, updated and skipped, by count.
- Importing the same export twice adds nothing, and an export that overlaps the last adds only what is new, so a "from" day earlier than needed is harmless.
  Each export keeps its own dated folder.
- An import that fails or is stopped leaves the archive as it was; run it again.
- To take an import back: stop the server, move the database the import wrote and its `-wal` and `-shm` files aside, and copy the backup of it taken before that import there: a module's database, `data/modules/<id>/<name>.sqlite`, from `data/backups/<date>T<time>-before-import-<connector>.<name>.sqlite` (its module's import runbook names it, and any file to move aside with it). Then, before starting the server, run `npm run archive -- calendar rebuild`, so the calendar forgets what that import pushed into it.
