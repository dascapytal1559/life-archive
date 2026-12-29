# The rituals module's import runbook

Rituals has no connector, and nothing to import by hand; this says how to see it is keeping up. What every import shares is in the core's import runbook (`docs/import-runbook.md`).

## Live: nothing to import

### Rituals

No connector: rituals is a module (`modules/rituals/`; `docs/features.md`, "Rituals"), reading its own store in the archive's folder (`modules/rituals/data/ritual.sqlite3`, which `bin/ritualctl` writes) and pushing its habits and days into the calendar itself, a watch looking at the store every 20 seconds while the server runs. Nothing to import by hand; `data/connectors/rituals.json` is no longer read.

- **Healthy**: its page's Daily and Weekly (Habits in the rail) show today; the Events week shows the day's rituals at their times; `npm run module -- rituals status` says where the store is and what it holds; the server's log says `[rituals] the calendar's rituals rows: …` after a write; `npm run archive -- calendar check` finds nothing to change (but the open day's summary, which moves with the clock, when it is run minutes after the last push).
- **Not set up**: the page says rituals is not set up, and `status` says where ritualctl would make the store: its `config/root` (or `RITUAL_ROOT`) must name `modules/rituals/` of the archive's folder. **Cannot be read**: the page says rituals answered with an error, in rituals' own words, and the log says so once; the calendar's rows are left as they were.
