# The media module's import runbook

The steps of each of its connectors, headed by its id, under the way a fresh copy is had.
What every import shares, and the rules for whoever runs one, are in the core's import runbook (`docs/import-runbook.md`).
To take one of its imports back, as that runbook says: the module's database, `data/modules/media/media.sqlite`, from `data/backups/<date>T<time>-before-import-<connector>.media.sqlite`.

## Live: nothing to import

### `letterboxd-rss`

The owner's Letterboxd diary, read back from his public profile's feed (`letterboxd.com/<username>/rss/`, the latest 50 entries) for the media module: the archive's server reads it when it starts and every 3 hours, and writes a `film-watch` copy of each diary entry (its film's title, year and TMDB id, the day, rating, rewatch and like, and how long its review is, never its words). A viewing he logged in the archive with a copy back from Letterboxd is no longer pending for Letterboxd's import file (modules/media/README.md).

- **Once, to connect** **[captain]**: his profile must be public; then `npm run module -- media letterboxd <username>`, which names the profile in `data/connectors/letterboxd-rss.json` and switches the connector on. The server reads it at its next start.
- **Healthy**: `connectors` says `live: connected (N diary entries in the feed)`; `npm run module -- media status` counts the copies from Letterboxd.
- **Not set up**: `live: logged-out (no Letterboxd username yet ...)`: run the command above. An `error` saying Letterboxd has no public profile of that username means the name is misspelt or the profile private.
- `npm run archive -- import letterboxd-rss` runs the same read by hand. The feed holds only the latest 50 entries: the history before them comes from `letterboxd-export` (below).

### `jellyfin`

The films the owner played on his Jellyfin server, read from its activity log (every play's start and stop since the server was set up) through its API, for the media module: the archive's server reads it when it starts and every 15 minutes, and writes a `film-watch` copy of each viewing it finds (the film's title, year and TMDB id, the day and the time it began; a play too short to be a viewing, and another Jellyfin user's, are counted and left). A film he logged by hand or on Letterboxd on the same day, or a day apart, is then shown at Jellyfin's time, unless he stated one; one he never logged is a viewing of Jellyfin's alone (modules/media/README.md's "Jellyfin").

- **Once, to connect** **[captain]**: in Jellyfin's dashboard, signed in as an administrator, Dashboard > API Keys > +, app name `Life Archive`; put the key in the archive's `.env.local` as `JELLYFIN_API_KEY=<key>`. Then `npm run module -- media jellyfin http://<server>:8096 <his Jellyfin user>`, which names the server and the user in `data/connectors/jellyfin.json` and switches the connector on. The server reads it at its next start.
- **Healthy**: `connectors` says `live: connected (last read <day> <time>, N viewings of films)`; `npm run module -- media status` counts the copies from Jellyfin.
- **Not set up**: `live: logged-out (no Jellyfin API key yet ...)` or `(no Jellyfin server or user yet ...)`: do the step above. `logged-out (Jellyfin refused the archive's API key ...)`: the key was revoked or mistyped; make another. An `error` saying Jellyfin did not answer means the server is down or out of reach (it is asked over the network: the tailnet's address reaches it from away).
- `npm run archive -- import jellyfin` runs the same read by hand, `--dry-run` first to see what it would add: its lines say how many viewings join a film already logged, how many are new, and whose time each is shown at. Its tallies: `jellyfin-plays-of-others` (another user's plays, left), `jellyfin-sittings-too-short` (a film sampled or dropped), `jellyfin-items-not-films` (items played that Jellyfin knows neither by id nor among its films by title: episodes, and films removed since).

### `audiobookshelf`

The audiobooks the owner listened to on his Audiobookshelf server, read through its API as its socket says he listens, for the media module: each listen of a minute or more a `book-sitting` at the time it began, each book a `book-read` copy (begun on its first listen's day, finished when Audiobookshelf says so, its minutes summed), and the audiobooks the server holds (`book-shelf`), which the Listen links open (modules/media/README.md's "Audiobookshelf"). Nothing is asked on a clock but one read an hour, for a listen synced late.

- **Once, to connect** **[captain]**: in Audiobookshelf, signed in as an administrator, Settings > API Keys > Add, name `Life Archive`, acting as his own user; put the key in the archive's `.env.local` as `AUDIOBOOKSHELF_API_KEY=<key>`. Then `npm run module -- media audiobookshelf https://<server>:13378 <his Audiobookshelf user>`, which names the server and the user in `settings.json` (`media.audiobookshelf`; `/audiobookshelf` is added to an address with no path) and switches the connector on. The server connects at its next start.
- **Healthy**: `connectors` says `live: connected (last read <day> <time>, N books in M sittings)`; `npm run module -- media status` counts the copies, the sittings and the shelf. A listen shows in the Listening table within a minute or so of playing.
- **Not set up**: `live: logged-out (no Audiobookshelf API key yet ...)` or `(no Audiobookshelf server or user yet ...)`: do the step above. `logged-out` saying Audiobookshelf refused the key: it was revoked, switched off or mistyped; make another, which is taken up within ten minutes of a restart. An `error` ending `connecting again` means the server is down or out of reach: it is tried again, at most five minutes apart, and the record read whole once it answers. An `error` saying the key is another user's: make one for the user named.
- `npm run archive -- import audiobookshelf` runs the same read by hand, `--dry-run` first to see what it would add. Its tallies: `audiobookshelf-listens-too-short` (under a minute), `audiobookshelf-listens-not-of-books` (podcasts).

## From the platform

### `letterboxd-export`

Letterboxd's account export: the owner's whole film diary, the history `letterboxd-rss` cannot reach (it sees the latest 50 entries), for the media module.

- **Where** **[captain]**: letterboxd.com, signed in > Settings > Data > Export your data.
- **Wait**: none; it downloads at once.
- **Arrives as**: one zip of CSV files. File it in `data/platform-exports/letterboxd/<date>/`, as the zip or unpacked; `diary.csv` (each diary entry: its date, film, year, Letterboxd URI, rating, rewatch and watched date) and `reviews.csv` (each review's length is read, never its words) are read, and what it keeps of deleted entries (`deleted/`, `orphaned/`) is left out. The export names no TMDB id, so its copies join his own entries by title, year and day. A real export (November 2026) had exactly these columns; it also holds `profile.csv`, whose `Username` is the profile `letterboxd-rss` reads.
- **No round** fetches it: Letterboxd's sign-in, tried in a driven Chrome, met Cloudflare's "Verify you are human" check, which such a browser does not pass, so it is downloaded by hand from the owner's own browser.
- **Import**: `npm run archive -- enable letterboxd-export` once, then `npm run archive -- import letterboxd-export ~/life-archive-data/platform-exports/letterboxd/<date>/`. An export imported again changes nothing.
- **Check**: the import's counts (`film_watch` added); `npm run module -- media status`; the Events page's Films table, each viewing's Kept in. A tally `letterboxd-rows-not-read` counts rows with no URI, film or watched date, left, never guessed at.

### `audible-export`

The Audible part of Amazon's "Request your data": the owner's Audible listening, each audiobook a `book-read` copy for the media module (begun on its first day listened, with the minutes listened).

- **Where** **[captain]**: amazon.com > Account > Request your data > Audible; confirm the email Amazon sends.
- **Wait**: days to weeks; Amazon emails when it is ready.
- **Arrives as**: a zip of folders of CSV files. File it in `data/platform-exports/audible/<date>/`, as the zip or unpacked. **Not seen yet**: the connector assumes a listening CSV (a `.csv` whose path names listening) with columns `ASIN`, `Start Date` and optionally `Event Duration Milliseconds` and `Product Name` (modules/media/connectors/audible-export/read.ts). Open the first export, and fit that file to its real columns before importing; with no listening CSV the import stops, saying so.
- **Import**: `npm run archive -- enable audible-export` once, then `npm run archive -- import audible-export ~/life-archive-data/platform-exports/audible/<date>/`.
- **Check**: the import's counts (`book_read` added); the Events page's Books table. A tally `audible-rows-not-read` counts rows with no ASIN or start day.
