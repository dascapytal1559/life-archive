# life-archive

A life archive: every message, call, hangout and LLM session from its owner's apps (the captain, in these documents), kept in SQLite databases in one folder, with the code that imports them, keeps them in sync and answers for them.
The core keeps the calendar and the trail of content reads; the modules under `modules/` keep the rest. The friend map module (`modules/friend-map/`) is the social layer, with friend-map's page served under `/life-archive/pages/friend-map/`.
README.md says what it is, SETUP.md how to set one up, and `docs/` how it works; read `modules/friend-map/docs/people.md`'s "People" before changing anyone's name, aliases, tags or links.
`docs/agent-rules.md` holds the full text of every rule summarised below; read the section a summary names before acting on it.

If an `AGENTS.local.md` exists beside this file, read it first: it holds this installation's owner's own orders, and it wins where the two differ. It is never committed, so a git worktree starts without it: in one that has none, run `npm run -s local-orders` before anything else, which links the main checkout's (else this computer's, `~/.config/life-archive/AGENTS.local.md`) and says whether there is one to read.

## Running

- `npm start` runs the archive's server, the only process that opens the archive. Never start a second copy on the real archive; if it is down, read how this installation runs it (AGENTS.local.md, else SETUP.md's "Keep it running") and its log.
- After changing a file the server runs (anything under `server/`, `sdk/` or `src/` but tests, a module's `module.ts`, `wire.ts`, `src/`, `server/` and `connectors/`, and the viewer's wire files), restart the server the way this installation runs it; agent-rules "Running the server" lists them all, so read it before deciding a change needs none. friend-map's page shows "archive unavailable" for those seconds.
- To try a change, run a server of your own on testing data and a spare port (`docs/running.md`'s "Running"), never on the archive's folder; stop it by its pid, never by name with `pkill` or `killall`.
- A site's password or PIN comes only through the vault (docs/site-host.md's "The vault"). Never put one, or a sealed login, in a file, an argument, an environment variable, a log or a prompt, and never read `vault/bridge.key` on the site host.

## Friend data

- The real data lives in the folder `LIFE_ARCHIVE_DATA` names, outside every checkout; a checkout's own `data/` is never the real one. Every entry point finds it in the serving checkout's `.env.local`; never pass a path to the real data by hand. It is private: never commit it or copy it outside that folder (agent-rules "Where the real data lives").
- Read agent-rules "Privacy defaults and the three tiers" before deciding what may leave the machine or go public. Privacy has three tiers (`server/privacy/policy.ts`, `docs/privacy.md`): sensitive (his messages with other people, his camera roll and Photos library, secrets), personal (what identifies or locates a person; never in a public repository, blurred on a public page), open (everything else, the default). Messages with other people never reach a cloud model or agent unless he approves a specific read; nothing personal goes public.
- Read the sensitive tier in one of two ways only, each logged, with `LIFE_ARCHIVE_READER` set to your name and his words as `--why`: through `npm run archive -- timeline` or `search` when he asks, only for that request and only with a model the privacy rules allow (under the defaults, a local model); or through `read-messages` for exactly the messages he approved from a request showing him only their metadata. Read agent-rules "Reading the sensitive tier" before any read of his chats. Never open `modules/friend-map/archive.sqlite`, an export, a media file, a backup or the rig's data, and never open imported photos or videos.
- Camera roll pictures: an outside agent sees one only once he approves that exact photo, through `photos_pictures_content`; never write one, a thumbnail or a colour from one into the repository, tests, testing data or a public page; never open his Photos library's folder, Hidden album or Recently Deleted (agent-rules "Camera roll pictures"; `modules/photos/` README).
- When you build, import or organize, learn a format without content: `--redacted`, `--json`, `--testing` (agent-rules "Learning a format without content").
- Change people only through friend-map's page, the Events page's People and Tags tables, or `npm run archive -- person ...` (and `edit`, `merge`, `detach`, `tags`), never by editing `archive.sqlite` directly.
- After every data edit, run `npm run check-data` and fix every problem it names. Imports follow `docs/import-runbook.md`.

## Changing friend data from a chat

Use only `npm run archive` commands, never SQL. Dry-run `edit` first and show the captain who will change; apply only once they agree, with the dry run's `--expect`. Ask when an instruction is ambiguous. One changeset per instruction, with their words as `--why` (`--into <changeset>` for a second edit); tell them the changeset number and offer `npm run archive -- changes undo <changeset>`; run `npm run check-data` after. Full text: agent-rules "Changing people from a chat"; detail in `modules/friend-map/docs/people.md`'s "Changing data from a chat".

## What the repository holds

Code and made-up data, nothing else: the archive's folder, `.env.local`, `AGENTS.local.md` and `CLAUDE.local.md` are never committed, and tests, fixtures and the testing data use only made-up people:

- Use only names from the made-up pools in `server/fixtures/madeUpNames.ts` (its test holds them to it), and numbers set aside for fiction (such as +61 491 570 006). Never copy a real case from the archive; make up one with the same shape.
- No one's own values in code: what is one person's goes in `settings.json` or `.env.local` (`docs/settings.md`), with a default that suits anyone.
- A module of the owner's own goes in `modules/<id>/`, which git ignores unless `.gitignore` names it, and one git ignores is private (`docs/modules.md`'s "Private modules").

## What came from friend-map

friend-map-frontend is retired; friend-map's page, its contract and `server/fixtures/madeUpNames.ts` are this project's own, changed here like any other code. The page's copies of `isPlaceholderName` and the query language change together with the archive's (`pageCopies.test.ts`); a change to a connector's manifest or the privacy policy needs `npm run docs` and both documents committed. Full text: agent-rules "What came from friend-map".

## Code changes

- Server orchestration, resources, background work, cancellation, retries, timeouts and request composition use Effect; pure logic and synchronous node:sqlite rules stay plain (`docs/effect.md`).
- For each change, run `npm run test:change` on the pinned Node (`.node-version`): it runs the change's tests and then the type check in one turn, and reports both. Keep both passing; name any other test file you know covers the change. Do not run whole suites (`npm test`, `npm run test:all`): the night's review does (docs/running.md's "Tests"). Update tests a behaviour change makes wrong.
- A new test is committed only when it clears the keep bar (a realistic regression the existing checks miss, in an area the owner would hit or a high-consequence one); zero is a valid outcome, and no test waits on a clock. Proof goes in your report. Full bar: agent-rules "Tests".
- In a worktree, install packages with `npm run install-packages`, never plain `npm ci` (agent-rules "Worktrees").
- Every code file (tests too) is at most 1000 lines; longer ones are on the ratchet in `oversized-files.json`. Split by responsibility. `npm run file-size` holds it.
- UI changes follow `docs/skins.md` (tokens, the control seam, the skin's colour reader; `npm run token-lint`).
- Tests and experiments never touch the real archive's folder.
- Keep `modules/friend-map/docs/people.md`'s "People" accurate when you change how people are kept.
- Keep it working on Linux as well as macOS (SETUP.md's "Linux: what works and what does not yet").
- A door is added to the module contract only when it is written for any module.
- Tests assume nothing of the machine; a macOS program is called only after a check that says what to do off macOS; a module never calls launchd, the Keychain or `osascript` itself (`npm run machine-lint` holds all three).
