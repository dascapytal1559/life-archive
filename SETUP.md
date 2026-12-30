# Setting up your own life archive

This is for a person setting up a life archive of their own from scratch, and for the coding agent doing it for them
(Claude Code, Codex and the like): read it top to bottom, do each step, and stop to ask the person wherever it says so.
It works on macOS and Linux; where a step differs, both are given.

If you are an agent: read [AGENTS.md](AGENTS.md) first. Its rules apply from the moment the archive holds anyone's
data, and they decide how you may read it.

## 1. What you need

| | macOS | Linux |
| --- | --- | --- |
| Node | 24.24.0 exactly (`.node-version`; `package.json`'s `devEngines` pins the same). Any version manager that reads `.node-version` (nvm, fnm, mise), or the Vite+ shims (`export PATH="$HOME/.vite-plus/bin:$PATH"`). Every command stops on another version and says so. | the same |
| git | yes | yes |
| Reading PDFs | `swift` (`xcode-select --install`), for the health module's imports and the made-up data (step 2) | `pdftotext` (`poppler-utils`), for the same |
| Small system programs | built in | `ps` and `pgrep` (`procps`), `lsof` and `curl`: most installs have them, a bare container has not |
| Backups to a NAS | `restic` (`brew install restic`), only for `npm run nas-backup` | not yet (below) |

Nothing else: the databases are Node's own SQLite, and the page is served by the server itself.

## 2. Get the code and try it on made-up data

```sh
git clone <this repository> life-archive
cd life-archive
npm ci
npm test                 # the day run: every test but the few heavy ones and the night's groups, on made-up data; a few minutes on a Mac of eight cores or more, half an hour or more on four (docs/running.md's "Tests")
npm run typecheck
npm run testing-data -- /tmp/life-archive-testing --crowd
LIFE_ARCHIVE_DATA=/tmp/life-archive-testing LIFE_ARCHIVE_URL=http://127.0.0.1:4651 npm start
```

Open <http://127.0.0.1:4651/life-archive/> and look around with the person: Events, Friend Map, Fitness, Medical
record, Inspirations. The testing data switches every module on, so this is how every part looks with data in it, and
they can see what they might add. Their own archive starts as the base alone. Stop the server
(Ctrl-C) when done; the testing folder can be deleted.

Then read, in this order: [README.md](README.md), [docs/running.md](docs/running.md),
[docs/settings.md](docs/settings.md), [modules/friend-map/docs/people.md](modules/friend-map/docs/people.md) and
[docs/import-runbook.md](docs/import-runbook.md).

## 3. Make the archive's folder

The archive lives in one folder, outside the code, which `LIFE_ARCHIVE_DATA` names in `.env.local` in the repository
(gitignored): there is no default, so until that line is written, everything that needs the archive refuses, saying
so. Make the folder and name it, on macOS and Linux alike, and the server makes the databases in it on its first start:

```sh
mkdir ~/life-archive-data
echo 'LIFE_ARCHIVE_DATA=~/life-archive-data' >> .env.local
```

Only this checkout names it. Any other copy of the code (a worktree, a second clone) names none, and runs on a testing
folder named in the environment, as in step 2.

It is private. It never goes into git (it is outside the repository, and `/data` is ignored too), and it should be on
a disk that is backed up.

## 4. Settings

Two files, neither kept by git; [docs/settings.md](docs/settings.md) has every key.

**`settings.json`** in the archive's folder. Ask the person for their time zone, their locale and their country's
calling code, then write at least:

```json
{
  "timeZone": "Europe/Berlin",
  "locale": "de-DE",
  "phoneCountry": "49"
}
```

The time zone matters most: the archive reckons its days in it and keeps the zone of its first start, refusing any
other later, so set it before the first `npm start`. Name the locale too: under launchd a Mac's locale can be `en-US`
whatever its region says.

**`.env.local`** in the repository, for addresses and paths on this machine: copy what is needed from `.env.example`,
which lists every key with its default. Most people need nothing beyond the archive's folder (step 3) at first. `LIFE_ARCHIVE_MODEL` names the model the
AI service uses (writing queries, tagging inspirations); without it those features say so and the rest works.

## 5. Add modules

A new archive is the base alone: Events, the home page, a calendar every part writes into, and the Logbook, for the
one-off things the person does (its table and Add are on Events). Nothing else is on until it is added, and that is enough to start logging their life.

Everything else is a module to add. **[MODULES.md](MODULES.md) is the registry**: every module this repository makes,
what it tracks, when to suggest it (in the person's words: "track their messages and social life", "keep a habit") and
what it needs before it is any use. Ask the person what they want to keep, or wait until they say, and offer the module
whose entry fits, with what it needs. Offer the ready ones; an unfinished one only when they ask for exactly that,
saying it is unfinished.

To add one: first show them its README (what it holds and what it needs; modules are code that runs on their
machine), and only when they agree, switch it on, restart the server, and set it up as its README says. A module this
checkout has is switched on with one command:

```sh
npm run modules -- on friend-map     # writes "modules": {"friend-map": true} into the archive's settings.json
```

The agents' door (`start_here`) suggests modules and never switches one on: that runs new code, so it is done by an
agent working in this checkout, with the person. `npm run modules -- list` lists the base and every module with whether
it is on in this archive, and `npm run modules -- check` says whether each would run on this life archive (it says it
runs on this SDK, and it compiles against this core). `npm run modules -- off friend-map` switches one off again, and
`{ "pages": "all" }` in the settings switches every one on, the unfinished too
([docs/modules.md](docs/modules.md)'s "Marks").

**What a module costs to install.** Each module lists the packages only it uses. `npm ci` installs the core's
packages and those of the workspaces in the checkout, even the ones switched off. For example, Gift Cards adds
about 100 MB for reading and drawing barcodes and for merchants' logos. `npm run packages -- --sizes` prints the
figures for this checkout.

**A module from elsewhere** (a repository of its own) is cloned beside the checkout, since a module is trusted code:
show the person what it holds first. Only when they agree, run the checkout's
`node <the checkout>/tools/module/cli.ts link` in its folder, name that folder in `LIFE_ARCHIVE_MODULES_BESIDE` in the
checkout's `.env.local`, and restart the server ([docs/writing-a-module.md](docs/writing-a-module.md)'s "A module in a
folder of its own"). It changes as that folder does.

**A private module of their own** goes in `modules/<id>/`: git ignores any folder there that the repository does not
name, so it is never committed by accident, and it is on as soon as it is there. [docs/modules.md](docs/modules.md)
says how a module is built.

## 6. Start it

```sh
npm start
```

It says which modules are on (`Modules on: ...`) and where it answers: <http://127.0.0.1:4650/life-archive/>. It listens on 127.0.0.1
alone. Run one server per archive: it is the only process that opens the archive, and a second cannot bind the port.

## 7. Bring the data in

Each module that brings data in says how in its README. Below, the chat platforms' connectors are Friend Map's (add it
first, step 5), `polar-export` is Fitness's, and `llm-sessions` and `grok-bot` AI usage's. Each chat platform has one or more connectors; [modules/friend-map/docs/platforms.md](modules/friend-map/docs/platforms.md) says what each brings, and
each connector's module's import runbook (`modules/<id>/docs/import-runbook.md`, after the core's [docs/import-runbook.md](docs/import-runbook.md)) how to run each, step by step. A connector is on when
`connectors/<id>.json` in the archive's folder says `{"enabled": true}`; a missing file means off.

| Way in | Connectors | macOS | Linux |
| --- | --- | --- | --- |
| An export the person requests from the platform | `facebook-dyi`, `messenger-export`, `instagram-dyi`, `x-archive`, `signal-export`, `discord-package`, `polar-export` | yes | yes |
| Coding agents' session files | `llm-sessions` (Claude Code's `~/.claude/projects`), `grok-bot` (the Grok Bot app's cache) | yes | `llm-sessions` yes; `grok-bot` reads a Mac app's cache |
| An iPhone backup made by the Mac's Finder, or topped up over the cable by `npm run module -- friend-map iphone-topup` (libimobiledevice) | `whatsapp-db`, `wechat-ios`, the address book | yes | not yet: written for a Finder backup's place and layout, and read with macOS's `plutil` |
| The Mac's own databases | `imessage-db`, `call-history`, WhatsApp for Mac's calls | yes, with Full Disk Access | no |
| Live, through a Matrix bridge the person runs | `matrix-bridge` (Telegram), `matrix-whatsapp` | advanced: the bridge rig is set up by hand | the same |

Start with one export, import it, and look at it together: `npm run archive -- import-status` says what each
connector has and what to do next. After every import, and after any change to people, run `npm run check-data` and
fix what it names.

People: everyone in the chats becomes a person, joined across platforms by the rules in
[modules/friend-map/docs/people.md](modules/friend-map/docs/people.md). Change people only through friend-map's page, the Events page's People and Tags tables, or `npm run archive -- person ...`
and the commands beside it, never by editing a database.

## 8. Keep it running

The service, like every job the modules install, runs in the checkout (its working folder), and finds the archive's
folder in that checkout's `.env.local` (step 3); it names nothing itself.

**macOS**: a per-user launchd agent, `local.life-archive`. From the checkout that serves the archive:

```sh
npm run keep-running -- install      # --dry-run prints the agent; uninstall stops the server and removes it
```

It builds the agent's launcher, `~/Library/Application Support/LifeArchive/life-archive` (with the Xcode Command Line
Tools' `clang`, as every job's install does, below), writes the agent and loads it, which starts the server; it logs to
`~/Library/Logs/LifeArchive/server.log`. The launcher is what macOS shows for the server, in Login Items and its "can run
in the background" notice, as "life-archive" rather than "node". Install it while you are at the Mac: the first time the
server reads a cloud folder (one the folder history keeps, in Google Drive, say, or the vault in iCloud Drive), macOS asks
whether "life-archive" may, and the server waits for the answer before it serves.

After changing code the server runs, `launchctl kickstart -k gui/$(id -u)/local.life-archive` restarts it.

If a module stops the server from starting at all, the service keeps restarting it. Start it without modules instead:
`npm run modules -- core-only on`, then restart it. Once the module at fault is switched off
(`npm run modules -- off <id>`), `npm run modules -- core-only off` and restart again (docs/running.md).

**Linux**: a systemd user service. Save as `~/.config/systemd/user/life-archive.service`, then
`systemctl --user enable --now life-archive` (and `loginctl enable-linger $USER` to keep it running when logged out):

```ini
[Unit]
Description=The life archive's server

[Service]
WorkingDirectory=/path/to/life-archive
ExecStart=/path/to/node-24.24.0 server/main.ts
Restart=always

[Install]
WantedBy=default.target
```

`systemctl --user restart life-archive` restarts it.

**From a phone**, through Tailscale: `tailscale serve` in front of the port, and the machine's tailnet name in
`LIFE_ARCHIVE_ALLOWED_HOSTS` (`.env.local`), with its port when Tailscale serves it on another than 443
(`your-mac.tail1234.ts.net:8443`); the server refuses any other host name.

**On a locked volume** (a Mac only, and never the default): the archive's folder can sit on an encrypted volume that stays
locked after a restart until you unlock it from your phone, everything that needs the archive waiting meanwhile
([docs/locked-volume.md](docs/locked-volume.md)).

## 9. Connect your agents

The archive is an MCP server too, at `/life-archive/mcp`, so an agent reads it, and logs to it where you let it, with
no path to the code. Give each agent a key of its own (printed once; keep it out of any file you commit):

```sh
npm run archive -- mcp key add claude-code                      # reads everything but your messages with other people
npm run archive -- mcp key add my-assistant --grant write:logbook
```

Then one line in the agent (the key below is made up):

```sh
claude mcp add --transport http life-archive http://127.0.0.1:4650/life-archive/mcp --header "Authorization: Bearer la_mcp_EXAMPLEexampleEXAMPLEexampleEXAMPLE00000"
grok mcp add --transport http life-archive http://127.0.0.1:4650/life-archive/mcp --header "Authorization: Bearer la_mcp_EXAMPLEexampleEXAMPLEexampleEXAMPLE00000"
codex mcp add life-archive --url http://127.0.0.1:4650/life-archive/mcp --bearer-token-env-var LIFE_ARCHIVE_MCP_KEY
```

Its first call is `start_here`, which says what your archive holds, which tools its key may call, the rules, and which
modules could be added (from the registry, `MODULES.md`); it suggests them and never adds one itself. From
another device use the tailnet address (`https://<machine>.<tailnet>.ts.net/life-archive/mcp`). [docs/agents.md](docs/agents.md)
has the grants, every tool, other agents (Grok Bot, plain `curl`) and how a module adds tools of its own.

## Scheduled jobs

Every job is optional and off until installed. On macOS each installs its own launchd agent; on Linux the install
refuses and says so, and the job's plain command can run from cron or a systemd timer instead, where the job itself
runs there.

On macOS each agent starts a launcher of its own, named after its job (`life-archive-mac-exports` for
`local.life-archive-mac-exports`, in `~/Library/Application Support/LifeArchive/`), which runs the job's command: macOS
shows a background job by the name of the program its agent starts, so each shows in Login Items and in the "can run in
the background" notice by its name rather than as "node". A job that reads another app's data needs Full Disk Access
given to its launcher, and only to it (its install says so). Installing builds the launcher with `clang`, from the Xcode
Command Line Tools (`xcode-select --install`).

macOS ties a permission to the launcher's exact bytes, and an updated compiler makes other bytes of the same source, so
installing a job again keeps the launcher it has, by the record beside it of what it was built from
(`life-archive-mac-exports.built-from.json`). Where the launcher's source has changed, or there is no record and no
compiler on the Mac makes the same bytes, the install stops before it changes anything and says so. To replace the
launcher, be at the Mac: delete it, install again, and give the new one its permissions. Uninstalling a job deletes its
launcher too, so installing it afterwards can need them given again.

| Job | Command | What it needs |
| --- | --- | --- |
| The Mac's calls and Messages, every 15 minutes | `npm run module -- friend-map mac-imports install` (a run: `npm run module -- friend-map mac-imports`) | macOS, Full Disk Access |
| WhatsApp for Mac's calls | `npm run module -- friend-map whatsapp-mac-calls install` | macOS, WhatsApp for Mac, Full Disk Access |
| Voice journals, as they arrive at night and each morning | `npm run module -- journal install` | macOS, OpenSuperWhisper |
| Instagram, Facebook, Messenger and Discord exports, asked for and imported each day | `npm run module -- friend-map mac-exports install`, then `npm run module -- friend-map mac-exports setup --enable` ([docs/data.md](docs/data.md)'s "Exports on this Mac") | macOS, Chrome Beta, Claude Code signed in |
| Gift card balances, every 15 minutes | `npm run module -- gift-cards install` (a run: `npm run module -- gift-cards check`; on Linux, run `check` from cron) | macOS, the export browser, the gift card vault on the tailnet ([modules/gift-cards/jobs/balance-check](modules/gift-cards/jobs/balance-check/README.md)) |
| The checkout that serves kept on main, where changes merge on another computer | `npm run follow-main -- install --from <remote or address>` ([docs/running.md](docs/running.md)'s "When changes merge on another computer") | macOS, main readable from here without a prompt |
| The night's publish, started by whoever reviews the night | `npm run -s night -- install` ([docs/publishing-each-night.md](docs/publishing-each-night.md)'s "The night's job") | macOS, a signed-in `wrangler`, a remote named `public` for the public commit |
| Encrypted backup to a NAS, after each module's nightly work (AI usage's transcripts, LLM warehouse and T3 usage) | `npm run nas-backup -- install` (a run: `npm run nas-backup`) | macOS (it keeps restic's password in the Keychain, or on a locked volume beside the archive), restic, a NAS over ssh |

Without a NAS, back the archive's folder up with whatever backs up the rest of the disk. The archive's own backups,
kept inside it (taken before a schema changes, and by `npm run archive -- backup <name>` before a change by hand;
[docs/data.md](docs/data.md)'s "Backups"), are for undoing a change, not for losing the disk.

## Privacy, and the agent's own notes

The archive holds other people's words. [AGENTS.md](AGENTS.md) is the agents' rulebook: read content only when the
person asks (or, for `read-messages`, exactly the messages they approved), only through the commands that log each
read (`npm run archive -- timeline`, `search`, `read-messages`, `event-content`, with `LIFE_ARCHIVE_READER` set to the
agent's name and the person's words as `--why`), and never by opening a database or an export. Ask the person which AI providers may read their data at all, and write their answer down
where their agents will see it:

- **`AGENTS.local.md`**, beside `AGENTS.md`: the person's own orders for their agents (their choices about providers,
  their machines, their habits). Git ignores it. `AGENTS.md` tells every agent to read it first, and it wins where the
  two differ.
- **`CLAUDE.local.md`**: Claude Code reads it by itself; make it a link to `AGENTS.local.md`
  (`ln -s AGENTS.local.md CLAUDE.local.md`) so both agents read the same orders.

Both stay in this checkout. In a git worktree of it, `AGENTS.md` has the agent run `npm run -s local-orders` first, which
links the two there. On a computer where the worktrees' main checkout has no such file, or that has only a bare clone,
keep it at `~/.config/life-archive/AGENTS.local.md`: the same command links that one.

## Linux: what works and what does not yet

Works: the server and both pages, the tests and the typecheck, the testing data, every importer fed by an export, the
coding-agent sessions, Polar's export, and the health module's PDFs (through `pdftotext`). The Linux run
([docs/linux-run.md](docs/linux-run.md), by hand) last ran on 2 December 2026, on Arch Linux (x86-64, in a
container) with Node 24.24.0, from a clone of this repository: `npm ci`, the typecheck, a
new archive from steps 3 to 6 with two modules added, imports from each of Friend Map's export connectors, the server
started as "Keep it running"'s systemd unit starts it with every page in Chromium, the agents' door, and each job's
install refusing as "Scheduled jobs" says, all worked. `npm test` last passed whole on 30 December 2026, on Debian 12
(arm64, in a container holding what step 1 names, certificates and time zone data), once in UTC and once in Los Angeles's time zone. A
container cannot show systemd running the service, the keyring or the desktop's notifications. A job run from cron or a systemd timer says its lines on its output, for that to keep; what the archive itself keeps of one (the mark
that a refusal was said today) is in `~/.local/state/life-archive/logs/` (under `$XDG_STATE_HOME` when it names one),
where macOS's jobs log to
`~/Library/Logs/LifeArchive/`.

Not yet: the iPhone-backup importers and the iPhone's top-up over the cable (written for a Finder backup, and read with macOS's `plutil`), the jobs that act on the iPhone and its cable trigger (Xcode's XCTest and `devicectl`, docs/iphone.md: macOS only by nature), the Mac's own databases (iMessage, call history,
WhatsApp for Mac: macOS only by nature), the voice journals (OpenSuperWhisper is a Mac app), the archive on a locked volume (docs/locked-volume.md: APFS and `diskutil`; use the disk's own encryption), Polar's and Garmin's live
connections, the plans module's Google Calendar sign-ins and so its google-calendar connector (`npm run module -- plans
connect`, kept in the Keychain through the core's door, `server/keychain.ts`: off macOS the sign-in says it needs a Mac;
the plans already kept, their table and their check against where you were, work anywhere) and the NAS backup (all keep
their secrets in the Keychain, or on a Mac's locked volume), a HEIC photo as
your own photo on friend map's page (turned into a JPEG by macOS's `sips`; a JPEG, PNG or WebP works anywhere), the photos
module over a real library, and so the day reconcile's look at a day's photos (it reads a Mac's Photos library, and fetches a photo at full size through a Mac app of its own; its page
and its made-up library, made-up day and all, work anywhere), and launchd itself
(use the plain commands, above), and the Safari half of `npm run check-browsers` (Chrome's half runs; docs/browsers.md's "On Linux"). The Sources tab reads launchd's agents, and on Linux shows each job as a launchd agent, which Linux has not, to run from cron or a systemd timer instead.

## When something is wrong

- `npm run check-data`: names each person or account with a problem.
- `npm run archive -- import-status`: each connector, what it has, and what to do next.
- The server's own log, where `npm start` writes (the terminal, or the log file the service names).
