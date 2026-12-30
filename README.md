# Life archive

A personal archive of a life, kept on your own computer, in SQLite databases in one folder, with the code that keeps
them and shows them. Clone it to log your life: it starts as a calendar you write in. When you want to track something
particular (your chats and the people in them, your workouts, your health results, a daily habit), ask your agent to add
the module for it.

It is one server and a page in the browser. **The base** is the Events page, the calendar every part writes into, and the
Logbook, for the one-off things you do; **modules** add the rest, and nothing else is on until you add it.
Your data never goes into this repository: it lives in a folder of its own, outside the code, which your checkout names
in its `.env.local` (`LIFE_ARCHIVE_DATA`); a copy of the code that names none never finds it.

![The console's Events page, a week of made-up calls, hangouts, workouts and rituals](docs/media/console-events.png)

*Everything in the picture is made up: the testing data the repository builds for itself, with every module on.*

**See it running:** https://life-archive.dascapytal.com, the console over that made-up data in your browser, read-only
(every module, each switched on and off in Settings). `npm run build:demo` builds it and `npm run serve:demo`
serves it on your own machine ([docs/demo.md](docs/demo.md)).

## The base and the modules

| Part | What it does |
| --- | --- |
| **Events** (core) | Every kind of event in one calendar (day, week, month, year) and one table each, and the status of every source. The home page. |
| **Logbook** (`modules/logbook/`, the base's) | One-off things you did or that happened to you that no module keeps (a flight, a dentist's appointment, a note on a day), written by hand with Add on Events or by your agents, in a table there and on the calendar. |

**[MODULES.md](MODULES.md) is the registry:** every module this repository makes, what it tracks, when to suggest it and
what it needs before it is any use. It is written from the modules' own manifests, and it is what your agent reads to
know what could be added. Friend Map, the social layer (messages, calls and hangouts from Messenger, Instagram,
WhatsApp, iMessage, Telegram, Signal, Discord, X, WeChat and the phone, and everyone in them as people you name, tag and
join), is the largest; AI usage, Fitness, Medical record, Sleep, Journal, Rituals, Inspirations, Location, Media, Photos,
Inventory and the folder history are there too, some still unfinished, as the registry says. Adding one is switching it on, `npm run modules -- on <id>`
(SETUP.md's "Add modules"); `npm run modules -- list` says which are on in your archive.

Every module is a folder under `modules/` with a README of its own. `docs/modules.md` says how one is built, and how
to keep a private one of your own beside them (git ignores any folder under `modules/` it does not name).

**Your agents connect to it as an MCP server** (`/life-archive/mcp`), each with a key of its own: one line in Claude
Code, Codex or Grok, and its first call, `start_here`, says what your archive holds today, which tools that agent
may use, and which modules could be added. Reads are open to every key; your messages with other people and writes only to the agents you grant them
([docs/agents.md](docs/agents.md)).

## Try it on made-up data

You need Node 24.24.0 (`.node-version`; any version manager that reads it, or the Vite+ shims), git and, to read the
made-up health reports, `swift` on macOS (`xcode-select --install`) or `pdftotext` on Linux (`poppler-utils`).

```sh
git clone <this repository> life-archive && cd life-archive
npm ci
npm run testing-data -- /tmp/life-archive-testing --crowd
LIFE_ARCHIVE_DATA=/tmp/life-archive-testing LIFE_ARCHIVE_URL=http://127.0.0.1:4651 npm start
```

Then open <http://127.0.0.1:4651/life-archive/>, and friend-map's page at <http://127.0.0.1:4651/life-archive/pages/friend-map/>.
The testing data is about 120 made-up people over two and a half years, with their chats, calls and hangouts, made-up
agent sessions, workouts, health results, a rituals store and inspirations, and its settings switch every module on.

## Make it yours

**[SETUP.md](SETUP.md)** walks you, or your coding agent, through setting up your own archive on macOS or Linux: the
folder, the settings, adding the modules you want, bringing your data in, and keeping the server running.

macOS is where it was built and is the most complete: the iMessage, phone-call and WhatsApp-for-Mac importers and the
scheduled jobs need it. On Linux the server, the page, the export-fed importers and the tests run; SETUP.md lists what
does not yet.

## Privacy

Your archive holds other people's words. The project's privacy policy (`server/privacy/policy.ts`, as text in
[docs/privacy.md](docs/privacy.md)) keeps it in three tiers: **sensitive**, your messages with other people (and their
media, and every copy of them but a copy in your Photos library), which only a model running on your own machines reads, only when you ask, every such
read logged with the reason you gave, unless you approve a specific read; the pictures of your Photos library's Hidden
album and Recently Deleted, which no agent sees (the photos module); and secrets; **personal**, what identifies or locates a person (real
names, other people's accounts and contact details, your email addresses, hosts, the rest of your photo library's
pictures, which agents see through the archive's own tool and it never copies, street addresses and someone else's
home's coordinates), which
agents may read and nothing public holds; and **open**, everything else (journals, notes, recordings, health, LLM
transcripts, email others send you, times, counts, other places), which any agent holding a key you made may read, and
which needs no privacy step to be public but for what is held back: your own writing (the email you write among it) and your medical records stay
out of anything public unless you pick a piece. A repository holds code and made-up data only. Open is the default:
only what you name goes in the sensitive tier. [AGENTS.md](AGENTS.md) holds the rules every coding agent working here follows.

## Documents

- [VISION.md](VISION.md): why the archive exists, what it aims to be, and the principles that follow from it
- [SETUP.md](SETUP.md): setting up your own archive, step by step
- [docs/running.md](docs/running.md): running the server, the tests, the testing data
- [docs/settings.md](docs/settings.md): `settings.json` and `.env.local`
- [docs/locked-volume.md](docs/locked-volume.md): the archive on an encrypted volume that its owner unlocks from a phone after a restart
- [docs/data.md](docs/data.md): the archive's folder, the platforms' exports, the scheduled jobs, the backups
- [docs/import-runbook.md](docs/import-runbook.md), each connector's steps in its module's own (Friend Map's [modules/friend-map/docs/import-runbook.md](modules/friend-map/docs/import-runbook.md)), and [modules/friend-map/docs/platforms.md](modules/friend-map/docs/platforms.md): bringing each platform in
- [modules/friend-map/docs/people.md](modules/friend-map/docs/people.md): how everyone is kept as a person, and changing people from a chat
- [modules/friend-map/docs/archive.md](modules/friend-map/docs/archive.md): the message archive and its commands
- [docs/events.md](docs/events.md): the event index, the calendar, folder history
- [docs/iphone.md](docs/iphone.md): acting on the owner's iPhone over its cable, for a job that needs the phone, and the cable trigger that runs such jobs
- [modules/friend-map/docs/queries.md](modules/friend-map/docs/queries.md): the query language, SQL and the AI service
- [docs/console.md](docs/console.md): the viewer and the console
- [docs/features.md](docs/features.md): each module and each of the core's pages
- [MODULES.md](MODULES.md): the registry of modules, what each tracks and when to add it
- [docs/writing-a-module.md](docs/writing-a-module.md): writing a new module, from `npm run modules -- new`
- [docs/modules.md](docs/modules.md): how a module is built, its mark and its registry entry
- [docs/publishing-each-night.md](docs/publishing-each-night.md): the night's one publish command, its privacy check and what a refusal leaves
- [docs/linux-run.md](docs/linux-run.md): the Linux run, Arch Linux in a throwaway container on made-up data
- [docs/demo.md](docs/demo.md): the public demo, how it is built and checked, and deploying it
- [docs/agents.md](docs/agents.md): the MCP door: connecting an agent, its key and grants, the tools
- [docs/privacy.md](docs/privacy.md): the privacy policy
- [docs/architecture.md](docs/architecture.md): how it is wired, part by part
- [docs/effect.md](docs/effect.md): how the server code is written, where Effect is used and where plain TypeScript is

**A word used throughout:** *the captain* is the person whose archive it is, its owner. The documents and the
commands' messages say "the captain" and "his"; read them as "you" and "yours".

## Licence

MIT ([LICENSE](LICENSE)).
