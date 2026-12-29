# The location history's import runbook

The steps of its connector, headed by its id, under the way a fresh copy is had.
What every import shares, and the rules for whoever runs one, are in the core's import runbook (`docs/import-runbook.md`).
To take one of its imports back, as that runbook says: the module's database, `data/modules/location-history/location-history.sqlite`, from `data/backups/<date>T<time>-before-import-google-timeline-export.location-history.sqlite`.

## From the platform

### `google-timeline-export`

Google Maps' Timeline as the iPhone keeps it: the visits, trips and path points Google inferred, for the Location page. Google keeps the Timeline on the phone alone, so the phone's own export is the only way to it.

- **Where** **[captain]**: the iPhone's Google Maps > profile picture > Settings > Location & Privacy > Export Timeline data > Save to Files (some versions: Settings > Personal content). Then bring the file to the Mac privately (AirDrop, or Files).
- **Wait**: none; the file is written at once.
- **Arrives as**: one JSON file (Google names it `location-history.json`; any name is read, by its structure). File it in `data/platform-exports/google-timeline/<date>/`.
- **Import**: `npm run archive -- enable google-timeline-export` once, then `npm run archive -- backup before-import-google-timeline-export` and `npm run archive -- import google-timeline-export ~/life-archive-data/platform-exports/google-timeline/<date>/`. The same file imported again adds nothing (its SHA-256 is kept); a newer export that overlaps or stops short of an older one is kept beside it, each day read from one of them (README.md's "Exports and precedence").
- **Check**: the import's counts (`export`, `visit`, `trip` and `path` added; a file kept before, `export` unchanged); the Location page's Path coverage, its exports and days. A tally `timeline-entries-not-read` counts entries of a kind it does not read.
- **How often**: monthly is safe: Google's shortest auto-delete is three months.
