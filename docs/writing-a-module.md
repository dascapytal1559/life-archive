# Writing a module

A module is how the life archive keeps one more kind of thing: workouts, blood tests, films watched, anything with a day on it. This page takes you from nothing to a module that runs, in about an hour. `docs/modules.md` is the exact account of everything a module can declare; this page points into it rather than repeat it.

## What a module is

A folder `modules/<id>/` with two entry files the core loads: `module.ts`, its server half, and `viewer.tsx`, its page half. It imports the core through the SDK alone (`sdk/`), and the core knows it only by what it declares (`docs/modules.md`'s "The shape").

## Decide first

- **What it tracks**, in a sentence. That sentence goes in its `package.json` and is what the Modules page and the agents' door say of it.
- **Its id**: lower-case words joined by dashes, a letter first (`bird-log`). It is its folder's name, the start of its table's and rows' names, and the word in its addresses, so choose it once. It cannot be one of the core's settings keys or one of the module manager's own words. If it may one day ship in this repository, avoid the ids the core's tests use as made-up ones (`garden`, `pond`, `orchard`, `moss`, `meadow`).
- **Private or shared.** It starts private: git ignores it, and it is yours alone. Sharing it comes last, below.

## Make it

```sh
npm run modules -- new bird-log --name "Bird watching"
```

This copies the template (`templates/module/`) into `modules/bird-log/` with every name made from your id. It prints each file it made and what to run next. It is private and on at the next start of the server. Nothing else is written: no setting, nothing in the archive's folder.

As made, it is small and whole: it keeps a few made-up entries (what, its day, its time, how many), and shows them as cards on the Events calendar, rows in Events' Tables, and a tab of its own on Events.

## What each file is for

Its own `README.md` lists them. The ones to know:

- `package.json`: its `demo` script ("Its demo" below), and its manifest (`lifeArchive`): its name, what it tracks, the range of the SDK it runs on (`new` writes `"sdk": ">=<version>"`, from this life archive's SDK version on, `src/sdkVersion.ts`'s `SDK_VERSION`: a module names no major, and one written for another major is refused; written as npm writes a range; a pre-release such as `1.2.3-beta.1`, a leading `v` and an empty range are not read: `docs/modules.md`'s "The SDK's version"), and its pages in the menu.
- `module.ts`: everything it declares to the core. Start reading here.
- `server/entries.ts`: its database (a table and its migrations), each entry as a row on the calendar, and its table in Tables.
- `calendarKind.ts`: its kind on the Events calendar. **Both halves declare it** (`module.ts` and `viewer.tsx`): the server's alone feeds the agents' `calendar_day`, and the console shows nothing without the page's.
- `fixtures/entries.ts`: made-up data, written by `npm run testing-data`. Made-up people and places only.
- `viewer.tsx` and `viewer/…View.tsx`: its tab.
- `demo.ts`: its part of a demo. A module with a table needs one.
- `module.test.ts`: its test.
- `tsconfig.json`, `vitest.config.ts`: its compiler and test settings, a few lines each that take the SDK's (`life-archive/sdk/module.tsconfig.json`, `life-archive/sdk/testConfig.ts`). They matter once it is kept in a folder of its own; under `modules/` the checkout's own settings check and test it.
- `.gitignore`: what git leaves out of its folder once it is a repository of its own: what an install leaves there (`node_modules/`). Add what is yours alone to leave out.
- `.node-version`: the Node it is written on, which `new` copies from the checkout's.
- `testing-data/` (not in the template: add it when you need it): `settings.json`, your module's section of the made-up settings the tests and the testing data run on, and `env.json`, the variables your tests and made-up data run with, an object of names to words (`{ "BIRD_LOG_ZONE": "Australia/Hobart" }`). It may not set a variable the core's own test environment sets, nor one another module sets to another value (`docs/modules.md`'s "Tests, fixtures and documents").

It has no `LICENSE`: a new module is its maker's own, and the licence is yours to choose.

## Try it

Never on your real archive. Make a folder of made-up data and run a server of your own on it, on a spare port:

```sh
npm run modules -- check bird-log     # it says it runs here, and it compiles
npx vitest run modules/bird-log       # its test
npm run testing-data -- /tmp/life-archive-bird-log
LIFE_ARCHIVE_DATA=/tmp/life-archive-bird-log LIFE_ARCHIVE_URL=http://127.0.0.1:4651 npm start
```

Its tab is at `http://127.0.0.1:4651/life-archive/events/bird-log`, its chip and cards on the Events calendar, its table in Tables, and the Modules page lists it. Both variables are needed on every command: without `LIFE_ARCHIVE_DATA` a command reaches the real archive. That server starts the AI service as any does. `docs/running.md`'s "Running" has more.

If it fails as it starts, the server still starts: the Modules page lists it as broken, with what happened and what to do, and the technical reason behind Detail.

## Make it yours

Its README's "What to change first" has the order: what an entry is (the table, what reaches the calendar, the columns, the card, the made-up data), its words, a way in for real entries, and its tab.

Three rules that are easy to break:

- **Every name another module could meet starts with your id**: a table's kind, a kind of calendar row, a database's file, a tool's name. Of two modules that claim the same table, calendar kind or tool name, the later one is refused, so it would not load. The template's test holds this; keep it.
- **Until real data is in it, change the first migration freely** and make the testing data again. After that, add a migration at the end and never change one. Every pending migration runs in one transaction: one that fails leaves the database as it was.
- **A table's `kind` is its calendar kind's key.** That is how a card opens its row.

## Add a way in when you need it

The template leaves these out. Each is one field of `defineModule`; `docs/modules.md`'s "What a module declares" has the table, and the module named is the clearest example to read.

| You want | Declare | Read |
|---|---|---|
| to import an export or an app's own database | `connectors` | `modules/media/connectors/letterboxd-export/` |
| the page to write, or a page of your own to ask | `routes` | `modules/logbook/server/http.ts` |
| agents to read or write it at the door | `agents`, each tool named `<id>_…` | `modules/logbook/server/agents.ts` |
| a command line | `commands` (words of `npm run archive`), or a `cli.ts` at its root, run with `npm run module -- <id> [its arguments]` | `modules/folder-history/module.ts`, `modules/rituals/cli.ts` |
| settings of its own | `moduleSettings(id, schema)` | `modules/journal/settings.ts`, `docs/settings.md` |
| a page of its own in the menu | an aspect in `viewer.tsx`, and `"pages"` in the manifest | `modules/health/viewer.tsx` |
| rows the owner adds and edits by hand | `edits` | `modules/logbook/server/tableEditor.ts` |
| work while the server runs | `work` | `modules/rituals/module.ts` |
| packages the core does not have | its own `package.json` | `docs/modules.md`'s "Packages" |

Say what of it is private in `privacy` (`docs/privacy.md`): what only local models may read, if anything.

## What checks it

- `npm run modules -- check <id>`: it says it runs on this life archive's SDK, and it compiles.
- Its own test, and `npm test` for everything.
- `npm run module-alone -- <id>`: its tests beside the core alone, with no other module present. It shows whether it leans on another module without saying so.
- The server itself: a module that claims what the life archive or another module already holds (an address, a command, a table, a page, a tool) is refused, in a sentence that says what and who (`docs/modules.md`'s "Claims").

While it is private, the repository's own rules do not judge it: the 1,000-line cap and the style tokens' check see only what git tracks, and the first-party modules. They will when it ships.

## A module in a folder of its own

A module need not sit in a checkout's `modules/`. Kept in a folder of its own beside a checkout (a clone of its own repository, say), it is joined to that checkout, checked and tested from its own folder by one command, run there. The life archive it joins is the one whose file is run:

```sh
node ../life-archive/tools/module/cli.ts link     # join it: its packages, the links, its two settings files
npx life-archive-module check                     # would it run on this life archive?
npx life-archive-module test                      # its tests (vitest's arguments after a --)
npm run demo                                      # its own demo: its script, life-archive-module demo --open <its place>
```

The command has a name, `life-archive-module` (the checkout's `package.json`'s `bin`, `tools/module/cli.ts`). The join links it into the module's own `node_modules/.bin`, so after the first `link`, which is run by the file, `npx` and the module's own scripts find it there; under a checkout's `modules/`, `npm run` finds it in the checkout's `node_modules/.bin`. So a script names the command, and never a path to the core.

- **`link`** installs the module's own packages (every install script off, the core's packages left to the core), then makes links in the module's own `node_modules`: `life-archive` to the checkout, each package the core provides to the checkout's copy, `tsc` and `vitest`, and `life-archive-module`. It writes a `tsconfig.json` and a `vitest.config.ts` when the folder has none, a few lines each, which take the SDK's two settings (`life-archive/sdk/module.tsconfig.json`, `life-archive/sdk/testConfig.ts`); one that is there is left alone. Nothing is written outside the module's folder, and running it again changes nothing. `--offline` keeps npm to its cache. After it, `npx tsc --noEmit` and `npx vitest run` work in the folder too.
- **`check`** says three things first: the module says it runs on this SDK, it compiles against this core, and its packages are sound (`npm run packages -- --folder`, which also says whether it is joined). Then seven rules every module keeps, on the folder's own files (as git would list them: what its `.gitignore` leaves out is not read) and by the lists in the folder, with paths from it: its files' size (`oversized-files.json`), its style tokens (`token-bypasses.json`), its touch sizes (`touch-sizes.json`: no stylesheet sizes a box by the pointer, skins.md's "Touch"), the seam (`widget-roles.json`), its rewards (`feel-rewards.json`) and the machine (`machine-exceptions.json`: it runs no macOS program without asking the platform, none of launchd, the Keychain or the Mac's notifications itself, and no test of it starts a program a machine may not have); a list that is not there is an empty one; and what it carries: a `tsconfig.json` that extends `life-archive/sdk/module.tsconfig.json` and a `vitest.config.ts` that imports `life-archive/sdk/testConfig.ts` (it may add to either), a `.node-version`, when it has one, that is this life archive's, and a `LICENSE` with the licence its `package.json` says, when it has either. One of this project's own modules (named in `.gitignore`) must have the licence and the pin (modules.md's "What a module carries"). A module that fails only among these would still run, and the check says so and fails.
- **`test`** runs its tests from its own folder, on what they run on in the checkout: the same made-up settings and addresses, with the module named to every process a test starts.
- **`demo`** builds its own demo, as it does for a module under `modules/` ("Its demo" below). The one build cannot take a page's files from outside its root, so it is built in a checkout of its own in a temporary folder, holding the core, the base's modules and this one, copied from its folder (what its `.gitignore` leaves out is not copied), as a private module's is; it says before it builds and when done that the build holds the module's code and made-up data. A folder that is not joined is refused.
- **To run it**, name its folder to the server in the environment: `LIFE_ARCHIVE_MODULES_BESIDE=<its folder> npm start`, on testing data (`docs/modules.md`'s "How the core finds and loads a module"). To keep running it on your own archive, write the same line into the checkout's `.env.local`, which the server, every command and the night's check read. A folder is joined to one life archive: one named to a checkout whose link (`node_modules/life-archive`) leads to another checkout is listed as broken, at its `package.json`, in a sentence that says where the link leads and the command that joins it here, since its code would otherwise run on the other checkout's SDK and packages.

**Install its packages with `link`, never a plain `npm install`.** A plain install in the module's folder takes the links away, and can bring a second copy of a package the core provides (Effect, as a peer of a package the module lists): Vite would hide it by resolving every such package to one copy, while Node, which runs the server, loads the copy beside the file. So the module's tests refuse to run on such a folder, and `check` and the packages check fail on it, each saying to join again.

A module under `modules/` needs none of this: it finds the core in the folders above it.

## What the SDK promises it

A module that runs on one version of the SDK is meant to run on every later version of the same major: a change that can break a module raises the major, by hand (`docs/modules.md`'s "The SDK's version"), and a module written for another major is refused with a plain message that says to update it. No record holds the core to that; what catches a break nobody announced is the type check.

After the life archive is updated under a module that is not in its repository, `npm run modules -- check <id>` says whether it still compiles.

## Its demo

```sh
npm run demo                               # in its folder: its script, life-archive-module demo --open events/bird-log
npm run demo -- --out /tmp/bird-log-demo   # into a folder you name (the checkout's dist-demo/ otherwise)
```

It is `npm run build:demo -- --modules bird-log --open events/bird-log --no-network` at the checkout's root, run from wherever the module's folder is: under `modules/`, or in a folder of its own joined to the checkout (above). It builds a demo of the base and your module on made-up data, as plain files. Because a private module is not one of the first-party modules a demo may hold, the build is made in a checkout of its own that holds the core and your module and nothing else of yours. **Publishing that build publishes your module's code**; the build says so. `docs/demo.md`'s "One module's demo" has the rest.

## Share it

Two ways, and you may never need either.

- **From a repository of its own.** Put the module's folder (its files and nothing else beside them) in a repository. Anyone clones it beside their checkout, runs `link` in it and names it to their server ("A module in a folder of its own", above); they read it first, since a module is trusted code. Its `package.json` should state a `version` and `lifeArchive.sdk`, which `check` reads.
- **In this repository.** Add `!/modules/<id>/` to `.gitignore`, kept sorted (the list of first-party modules: what makes it one a demo holds, the documents describe and the checks read), and commit its files; give it a mark and the registry's lines (`suggestWhen`, `needs`: `docs/modules.md`'s "Marks" and "The registry"); run `npm run docs`; list it as a workspace if it has packages of its own. Give its folder what a first-party module carries (`docs/modules.md`'s "What a module carries"): the root's `LICENSE` and `.node-version`, copied, `"license": "MIT"` after its version, and, if it has packages, its own lockfile (`npm run packages -- --write-locks`, after `npm install` at the root); `shipped/modules/carries.test.ts` says what is missing. Some of the repository's tests hold exact lists (Events' tabs, the calendar's kinds) and change with it.
