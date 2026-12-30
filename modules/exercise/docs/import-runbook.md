# The exercise module's import runbook

The steps of each of its connectors, headed by its id, under the way a fresh copy is had.
What every import shares, and the rules for whoever runs one, are in the core's import runbook (`docs/import-runbook.md`).
To take one of its imports back, as that runbook says: the module's database, `data/modules/exercise/exercise.sqlite`, from `data/backups/<date>T<time>-before-import-<connector>.exercise.sqlite`.

## Live: nothing to import

### `polar`

The captain's workouts from Polar Flow (runs recorded through the Flow app), for the exercise module's index, live: the archive's server asks Polar's AccessLink API when it starts and every 3 hours, keeps each new exercise as Polar gave it (`data/platform-exports/polar/accesslink/<id>.json` and `.fit`) and writes one `workout` event of each (`docs/events.md`, "Workouts from Polar").
AccessLink gives only what was uploaded to Flow in the last 30 days, after the login, so the Mac being off for a few weeks loses nothing; anything older comes from `polar-export` (below).

- **Once, to connect** **[captain]**: at https://admin.polaraccesslink.com, signed in with his Polar Flow account, create a client (any name, "Life archive, personal"; accept the API agreement) with the redirect URL `http://localhost:4655/polar/callback`; then `npm run module -- exercise polar login`, typing the client's ID and secret when asked (kept in the Keychain, or in a locked volume's sign-ins file), and signing in and accepting on Polar's page in the browser. Then add `"trustedHeartRate": [{"device": "Polar Flow app", "sensor": "Polar H10"}]` to `data/connectors/polar.json` when the Flow app's heart rate is a chest strap's (name the strap the owner uses).
- **Healthy**: `connectors` says `live: connected (last fetch <day> <time>, N workouts kept)`; `npm run module -- exercise status` counts a workout copy from Polar for each run uploaded, and Events > Workouts lists it (the exercise module's; nothing of it is in `events`).
- **Reconnect needed**: `live: logged-out (reconnect needed: Polar refused the archive's token (401); ...)`: run `npm run module -- exercise polar login` again **[captain]**; the server takes the new token within a minute, without a restart. `logged-out (not connected yet ...)` means the login never ran.
- **Consents**: an `error` naming a 403 means his Polar account has mandatory consents to accept at https://account.polar.com **[captain]**.
- `npm run archive -- import polar` runs the same pass by hand.

### `garmin`

The owner's activities from Garmin Connect (a Garmin watch's runs and rides), for the exercise module's index, live: the archive's server asks Garmin's Personal API, with the owner's own key, when it starts and every hour, keeps each new activity as Garmin gave it (`data/platform-exports/garmin/<day>/<id>.json` and its original `.fit`) and writes one `workout` event of each (`docs/events.md`, "Workouts from Garmin").

- **Once, to connect** **[captain]**: `npm run module -- exercise garmin setup`, which says how to make a Personal API key on Garmin Connect (Profile & Account, Account Settings, Personal API Key, Create Key), opens that page, and asks for the key, unseen; it checks the key with Garmin, keeps it in the Keychain, or in a locked volume's sign-ins file, and switches the connector on. Then add `"trustedHeartRate": [{"device": "Forerunner 965", "sensor": "Polar H10"}]` to `data/connectors/garmin.json` when the strap paired with the watch is that one (name the watch as `npm run module -- exercise status` and the Fitness page call it); its readings are then trusted whatever their sensor, a paired strap's and the wrist's alike, and a Polar copy of the same activity is still shown over it.
- **Healthy**: `connectors` says `live: connected (last fetch <day> <time>, N activities kept)`; `npm run module -- exercise status` counts a workout copy from garmin for each activity synced to Garmin Connect; an activity Polar also recorded shows both on its Fitness page, with the two compared (or `npm run module -- exercise compare`).
- **Reconnect needed**: `live: logged-out (reconnect needed: Garmin refused the Personal API key (401) ...)`: the key expired (Garmin emails a week before) or was deleted; make another and run `npm run module -- exercise garmin setup --replace` **[captain]**; the server takes the new key within a minute, without a restart. `logged-out (not connected yet ...)` means the setup never ran.
- **Rate limit**: an `error` naming a 429 is Garmin's limit, its numbers not published; the server tries again within 15 minutes.
- `npm run archive -- import garmin` runs the same pass by hand.

## From the platform

### `polar-export`

Polar's account data export: every training session the captain's Polar account holds, the history the live `polar` connector cannot reach (it sees only the last 30 days, after its login).

- **Where** **[captain]**: https://account.polar.com > Download your data > Download.
- **Wait**: Polar emails when it is ready; the link lasts two weeks.
- **Arrives as**: one zip, `polar-user-data-export_<id>.zip`. File it in `data/platform-exports/polar/<date>/` and `exports unpack` it there: a `training-session_<start>_<id>.json` for each session, beside small account, device, calendar and target files, which are not read.
- **Import**: `npm run archive -- enable polar-export` once, then `npm run archive -- import polar-export ~/life-archive-data/platform-exports/polar/<date>/`. A run the API also brought becomes a second copy of it, which the Fitness page's Activities joins to the first, as one activity; an export imported again changes nothing.
- **Check**: the import's counts (`workout` added); `npm run module -- exercise status` (the copies by source, in the module's own database); the Fitness page's activities, each saying where it came from. A tally `polar-sessions-not-read` names how many files it could not read (a format it does not know), which are left, never guessed at.
