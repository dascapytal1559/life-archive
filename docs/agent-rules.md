# Rules for agents working in this repository

AGENTS.md keeps the rules every task needs and points here for the long ones. Nothing here is optional: each section is the full text of a rule AGENTS.md summarises.

## Where the real data lives

- The real data lives in the archive's folder: wherever `LIFE_ARCHIVE_DATA` (environment, then `.env.local`) names, outside every checkout; there is no default, and with none named what needs it refuses (`server/dataHome.ts`). `data/` means that folder for short; a checkout's own `data/` is never the real one. It holds the core's own database in `core.sqlite`, the calendar and the trail of content reads in `calendar.sqlite`, each module's database under `modules/<id>/`, among them friend map's archive in `modules/friend-map/archive.sqlite`, whose person table holds every person's name, aliases and tags and which chat accounts are whom; its chat media in the media warehouse, `modules/friend-map/media/` (one file per content, named by its SHA-256); the platforms' exports as they came, under `platform-exports/` until they leave for the NAS; the connectors' settings; and its backups.
  Every entry point (the server, `npm run archive`, `check-data`, the connectors' scripts) finds it in the `.env.local` of the checkout that serves the archive; never pass a path to the real data by hand.
  It is private: never commit it, and never copy it anywhere outside that folder.

## Privacy defaults and the three tiers

- Privacy defaults, which the owner's AGENTS.local.md may change (its privacy rules win over these): messages with other people on social media and messaging platforms never reach a cloud model or cloud agent, only local models on the owner's machines, unless the owner approves a specific read; email and other personal information may go to model providers, with training opt-outs on where offered; nothing personal goes public.
- The privacy policy is kept in `server/privacy/policy.ts` (`PRIVACY`, and `REPO_PRIVACY` and `FORK_PRIVACY` for what a repository may hold); read it there or in `docs/privacy.md`. It has three tiers: sensitive, his messages with other people (message text, what anyone reacted with, their media, the search index and every copy that holds them but a copy in his Photos library), which no outside model or agent reads unless he approves (by default only local models read them, only when he asks), every read logged, the pictures and videos of his camera roll, his whole Photos library (every picture, every smaller version of one and every value worked out from its pixels, but what his Mac's own models work out of a photo, such as a meal's dish), which local models read freely and no outside model or agent sees but by his explicit approval of the exact photo, and secrets, used and never shown; personal, what identifies or locates a person (real names, other people's accounts, handles, phone numbers and email addresses, his own email addresses, IP addresses, hosts and machine names, home folder paths, street addresses and, for now, the coordinates of someone else's home), which agents may read, cloud models included, and which never goes into a public repository and is removed or blurred on a public page or demo; and open, everything else and the default (his journals, notes, hangout notes and drafts, recordings, health, rituals, inspirations, LLM transcripts, email others send him, places short of a street address but someone else's home's coordinates, and all the index), which any agent holding a key he made may read, cloud models included, and which needs no privacy step to be public, but for what is held back: his own writing (the email he writes among it) and his medical records and results stay out of anything public unless he picks a piece. Open is the default: the sensitive tier holds only what he names in it, never anything by inference, and the personal tier only what a stranger could use to identify or find him or someone in his life.

## Reading the sensitive tier

- Read the sensitive tier in one of two ways only, each keeping the read in the trail before it shows anything (`npm run archive -- content-log`), with `LIFE_ARCHIVE_READER` set to your name (`claude-code`, `codex`) and his words as `--why`:
  - When the captain asks for something from his chats (a sentiment summary, a search): only with a model those privacy rules allow (under the defaults, a local model), only for that request, through `npm run archive -- timeline` (a person's messages) and `search` (words across his chats).
  - When he approves particular messages, from a request showing him only their metadata (ids, chat, sender, time, type, length): any agent he approved, a cloud one included, reads exactly those through `npm run archive -- read-messages <message id ...> [--reaction <message>:<account> ...] --why "<his approval>"`, which reads nothing more and nothing at all when an id names nothing.

  Never read it by opening `modules/friend-map/archive.sqlite`, an export, a media file, a backup or the rig's data, and never open imported photos or videos: move and organize them by metadata only. A reaction's emoji is chat content like message text; SQL queries cannot read any of it. The personal and open-to-public tiers need no such terms: `event-content` (the text behind the event index's LLM sessions) still keeps each read in the trail, and `catch-ups`, `person show` and `people --reach-out` print hangout notes and drafts.

## Camera roll pictures

- His camera roll's pictures are sensitive (the photos module, `modules/photos/`, its README): an outside agent sees one only once he approves that exact photo, from a request showing him only its facts (`photos_facts`), through the archive's `photos_pictures_content` with his words as `why` (a key granted `content:photos`), and never writes one, a thumbnail or a colour worked out from one into the repository, a test, a fixture, the testing data or a public page or demo. Never open, view or screenshot one any other way, never one of his Hidden album or Recently Deleted, and never open his Photos library's folder, where its originals sit. Build and test the page with the made-up library (`npm run testing-data`), and check a load on his library by its counts (`npm run module -- photos status`). Facts about a photograph (when, where, which camera) are open.

## Learning a format without content

- When you build, import or organize, learn a format without content: `timeline`, `search` and `event-content` take `--redacted` (every text as its length; a search is still logged) and `--json` for the app's own shape, and `timeline` and `search` take `--testing` (the testing data, never the archive).

## Changing people from a chat

The captain may open you here (Claude Code or Codex) to change people: hide them (tag `archive`), tag them, set their location, and the like. `modules/friend-map/docs/people.md`'s "Changing data from a chat" has the detail.

- Use only `npm run archive` commands: `edit` for one change to many people, chosen by a query or by number, and `person`, `merge`, `detach` and the rest otherwise. Never write SQL.
- Run the dry run first (`edit` without `--apply`) and show the captain who will change; apply only once they agree, with the dry run's `--expect`.
- When an instruction is ambiguous (for example "who I have not tagged myself": nobody with any tag, or everyone without this one?), ask instead of guessing.
- One changeset per instruction, with the captain's words as `--why`; a second edit for the same instruction goes in with `--into <changeset>`.
- Tell the captain the changeset number, and offer `npm run archive -- changes undo <changeset>` (or Undo in friend-map's Changes).
- Run `npm run check-data` after.

## What came from friend-map

friend-map-frontend is retired: the captain is folding it into this project. What this project took of it is its own now.

- friend-map's page (`modules/friend-map/page/`: its `index.html` and every file it reaches), the contract (`modules/friend-map/contract.ts`: the shapes the page renders and writes back; the page imports it through its own `page/src/archive.ts`, one copy) and `server/fixtures/madeUpNames.ts` are this project's: change them here, as any other code. Nothing is pinned or synced from friend-map-frontend any more.
- The page keeps its own copies of two of the archive's pieces, the name check `isPlaceholderName` (`page/src/names.ts`) and the query language (`page/src/demo/query.ts`); `modules/friend-map/server/pageCopies.test.ts` fails when they disagree with the archive's (`names.ts`, `query.ts`). Change them together.
- The page's Demo entry opens friend-map's public demo (friend-map.dascapytal.com): the page alone on the made-up crowd, built and deployed from this repository by the night command (`npm run -s night`, docs/demo.md's "Friend Map's own site").
- A change to a connector's manifest or to the privacy policy changes the documents written from them (`modules/friend-map/docs/platforms.md`, `docs/privacy.md`): run `npm run docs` and commit both; `shipped/tools/docs/docs.test.ts` fails until you do.
- The helpers copied once are this project's own: the core's (`src/time.ts`, and `server/errors.ts`, `files.ts`, `jsonApi.ts`, `allowedHosts.ts`, `nodeVersion.ts`, `onPinnedNode.ts`, `dataHome.ts`) and friend map's (`modules/friend-map/calls.ts`, `catchUps.ts`, `eventWords.ts`, `groupName.ts`, and `identicon.ts`, one file its server and its page share). The page has older copies of some of them (its `src/time.ts`, `calls.ts`, `catchUps.ts` and the rest), which have drifted apart from these.

## Running the server

- `npm start` runs the archive's server (`server/main.ts`): the only process that opens the archive, on 127.0.0.1 at the port `LIFE_ARCHIVE_URL` names (4650 unless set), serving the archive's viewer at `/life-archive/`, and through the friend map module friend-map's contract at `/api/archive/` and friend-map's page at `/life-archive/pages/friend-map/`.
  Never start a second copy on the real archive; it cannot bind the port. If it is down, read how this installation runs it (AGENTS.local.md, else SETUP.md's "Keep it running") and its log rather than starting one by hand.
- After changing a file the server runs (anything under `server/`, `sdk/` or `src/` but tests, a module's `module.ts`, `wire.ts` and its other files at its root that its server half imports (its `calendarKind.ts`, `icons.ts`, friend map's `contract.ts` and rules), `src/`, `server/` and `connectors/` (`modules/<id>/`), and `viewer/wire.ts`, `viewer/editWire.ts`, `viewer/sourcesWire.ts` and `viewer/format.ts`; the rest of `viewer/` and a module's `viewer/` reload by themselves), restart the server the way this installation runs it. friend-map's page shows "archive unavailable" for those seconds and reconnects by itself.
- To try a change, run a server of your own on testing data and a spare port (`docs/running.md`'s "Running"): never on the archive's folder.
- Stop a test server you started by its pid (the process you spawned), never by name with `pkill` or `killall`: a name matches the live services too.
- Any agent or job that needs a site's password or PIN gets it only through the vault (docs/site-host.md's "The vault"): the owner saves it with `npm run site-host -- save-login <site>` in his own terminal, a job's rule hands it over sealed, and the site host's bridge types it. Never put a password, a PIN or a sealed login in a file, an argument, an environment variable, a log or a prompt, and never read `vault/bridge.key` on the site host.

## Tests

- For each change, run `npm run test:change` on the pinned Node (`.node-version`): it runs the rule tests, the tests of what the branch changed and then the type check, in one turn, and reports each. Keep them passing; `npm run typecheck` alone is for a rerun after an edit. Name after it any other test file you know covers the change. Do not run whole suites (`npm test`, `npm run test:all`): the night's review runs the whole suite (docs/running.md's "Tests"). Update tests a behaviour change makes wrong.
- A new test is committed only when it clears the keep bar; zero new tests is a valid outcome for a narrow change. Proof that a change works (a command run, a temporary test, a trial on testing data, screenshots) goes in your report, and a temporary test is deleted before you commit unless it clears the bar. Commit a new test (or a row in an existing table of cases) only when both are true:
  1. It catches a realistic regression that TypeScript, the rule tests and the existing tests miss.
  2. The owner would hit it and we would drop other work to fix it, or it guards a high-consequence area: privacy (what may leave the Mac, who reads the sensitive tier), secrets, data loss or corruption (imports, migrations, merges of people, backups), stuck or lost jobs, the module contract, or git and worktree safety.

  Leave out what types or schemas already guarantee, trivial logic, smoke runs, tests that mirror calls to a stand-in, markup or wording pinned for its own sake, exotic edges with harmless outcomes, cosmetic, ordering or threshold tweaks, and a case that takes the same path as one kept. Extend before you add: a case goes into an existing test or table where one covers the behaviour, at the lowest layer that fails without the change. A test waits on events, counts and what was written, never on a clock: no `Date.now()` or `performance.now()` deltas and no sat-out sleeps (`TestClock`, or a short setting the test passes; docs/running.md's "Tests").

## Worktrees

- A worktree holds only what is committed, so the owner's `AGENTS.local.md` is not in a new one. `npm run -s local-orders` links it, and `CLAUDE.local.md`, to the main checkout's (`tools/localOrders.ts`), else to `~/.config/life-archive/AGENTS.local.md`, the place for them on a computer whose worktrees have no main checkout that holds them (a bare clone's), and never writes over a file that is there. Run it before anything else in a worktree without `AGENTS.local.md`, then read the file. It needs no packages installed.
- In a worktree, install the root's packages with `npm run install-packages`, never plain `npm ci`: it clones the main checkout's when they match this lockfile, taking next to no disk space, and runs `npm ci` otherwise.

## Code rules

- Use Effect for server orchestration, cross-operation resource ownership, background work, cancellation, retries, timeouts, bounded concurrency, shared effectful services and HTTP/MCP request composition; keep pure logic, synchronous node:sqlite domain rules and self-contained native helpers with complete tested cleanup/error contracts plain, lift them once at their boundary, and require a named policy, testability or complexity benefit for conversion (`docs/effect.md`).
- Every code file (tests too) is at most 1000 lines; the files already longer are on a ratchet in `oversized-files.json` (the core's at the root, a first-party module's in its own folder; they may not grow, and their ceilings come down as they shrink). Split a file by responsibility, not by line count. `npm test` holds this (`npm run file-size` alone).
- UI changes follow `docs/skins.md`: a value a stylesheet draws with is a token (`npm run token-lint` holds the ratchet); a control comes from the seam (`viewer/ui/`; a module through `sdk/viewer.ts`, friend-map's page through `sdk/page.ts`), and nothing else imports `@ui-sdk/*` or writes a widget role by hand; a view that paints in code reads its colours through the skin's reader.
- Keep it working on Linux as well as macOS: a macOS-only part (launchd, Swift, the Mac's own databases) either has a Linux path or is optional and says so (SETUP.md's "Linux: what works and what does not yet").
- A door is added to the module contract only when it is written for any module; what one module alone needs stays in that module, or behind the contract's advanced doors.
- A test assumes nothing of the machine it runs on: no program a system might or might not have at a path (`/usr/bin/node`, `shasum`, `clang`), and nothing in npm's cache beyond what `npm ci` puts there. (Programs held by `npm run machine-lint`.)
- A macOS program (`launchctl`, `security`, `plutil`, `sips`, `osascript`, `clang`, `codesign`) is called only after a check that says, off macOS, what to do instead. (Held by `npm run machine-lint`.)
- A module does not call launchd, the Keychain or the Mac's notifications (`osascript`) itself. Until the core's `jobs`, `secrets` and `notify` exist, a new need for one is written once in the core and handed on. (Held by `npm run machine-lint`.)
