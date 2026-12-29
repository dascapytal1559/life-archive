# The plans module's import runbook

The steps of its connector, headed by its id, under the way a fresh copy is had.
What every import shares, and the rules for whoever runs one, are in the core's import runbook (`docs/import-runbook.md`).
To take one of its imports back, as that runbook says: the module's database, `data/modules/plans/plans.sqlite`, from `data/backups/<date>T<time>-before-import-google-calendar.plans.sqlite`. Google's calendars are the originals: a calendar read again brings every plan back.

## Live: nothing to import

### `google-calendar`

The plans on the owner's Google calendars, live and read-only, from every account he signed in to: the archive's server reads each calendar the account owns whole the first time, then asks Google every 15 minutes what changed, and keeps each event as a plan (never as something that happened) in the module's database.

- **Once, to connect** **[captain]**: the README's "Setting it up": the Calendar API on in his Google Cloud project, an OAuth client of his own, then `npm run module -- plans connect <address> --client <file>` for the first account and `npm run module -- plans connect <address>` for each other, allowing it on Google's page in the browser; then `npm run modules -- on plans`, a restart, and `npm run archive -- enable google-calendar`.
- **Before reading**: to rehearse, with the server running the module, write `data/connectors/google-calendar.json` as `{"enabled": true, "healthUrl": "http://127.0.0.1:9/"}` first, an address nothing answers, which holds the live read; then `npm run archive -- import google-calendar --dry-run`, which reads every calendar whole into a folder removed after and keeps nothing; then take `healthUrl` out, and the live read begins.
- **Healthy**: `connectors` says `live: connected (N accounts, last look <day> <time>)`; `npm run module -- plans status` counts the plans kept of each account.
- **Reconnect needed**: `live: logged-out (reconnect needed for <address> ...)`: run `npm run module -- plans connect <address>` again **[captain]**; the server takes the new sign-in within a minute, without a restart, and the other accounts carry on meanwhile.
- **Tallies**: `plans-not-read`, events whose times could not be read, which are left.
- `npm run archive -- import google-calendar` reads every calendar whole by hand, a plan kept already brought up to date.
