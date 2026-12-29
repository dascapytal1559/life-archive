# The demo

The life archive's public demo, at https://life-archive.dascapytal.com on Cloudflare Pages (as "The deployed demos"
below says): the console as the archive's server serves it, over the testing data's made-up crowd (`npm run
testing-data -- --crowd`), as plain files on a site with no server behind it. It holds every module this repository
ships, each over its own made-up data ("Every module in it", below): the Events page (its Calendar, Tables and
Sources) and every module's page, Friend Map's own page among them (framed as the console frames it). A module not
marked ready (docs/modules.md's "Marks") is in it all the same, and nothing in it is labelled ready or not ("Ready or
not", below). Its visitor first finds every module on, switches each on and off in Settings, and the console follows
("Switching modules", below). Nothing in it can be changed: every change is refused, politely.

Every address of it is at its site's root, and none names the archive: the archive's server's with `/life-archive`
taken off (`tools/demo/address.ts`'s `demoAddress`). The root is the console, which opens its Events (`/events`); its pages are
at `/events`, `/friend-map`, `/rituals` and the rest; a module's page of its own at `/pages/<its step>` (Friend Map's at
`/pages/friend-map/`); the routes at `/api/`; the built files at `/assets/`. The pages learn so as they are built
(`import.meta.env.LIFE_ARCHIVE_BASE`, which sets `viewer/wire.ts`'s `VIEWER_BASE` to `DEMO_BASE`, the root; the server
and its own Vite keep `ARCHIVE_BASE`, `/life-archive`). The addresses under `/life-archive/` the demo had until 1
December 2026 answer nothing, the root's 404.

## Building it

```sh
npm run build:demo            # into dist-demo/ (git ignores it), about a minute
npm run serve:demo            # dist-demo/ as Cloudflare Pages serves it: http://127.0.0.1:4680/
npm run check-demo            # the check again, on its own
```

`--out <dir>` builds elsewhere, `--no-network` fetches nothing from the web (no map), `--keep` keeps the made-up folder
it built from (never for a build with real data, whose folder is made in the
archive's folder's `demo-builds/` and always removed), `--pages ready` shows the base and the modules marked ready
alone rather than every module this repository ships (the default, the public demo's: below), `--modules <id,...>` exactly the modules it names and
`--open <place>` the place the site opens on, `--no-console` that page alone with no console ("One module's demo", below), `--real-<id> <day>` builds one for this Mac alone
with a module's real data (`--real-rituals`, below), and `--no-override` builds the made-up demo even where this Mac's override is (below).
Made-up data is the default: the repository's, and the only data a deployed demo holds. `tools/demo/build.ts` does it all:

1. **The made-up folder**: the testing data's crowd, in a temporary folder.
2. **The server's answers** (`tools/demo/record.ts`): the archive's own server is started over that folder on a spare
   port, with a bare environment, an empty `HOME` of its own and no `.env.local` (`LIFE_ARCHIVE_NO_ENV_FILE=1`,
   `server/dataHome.ts`), so nothing of the machine it is built on (a key, a host, its jobs' schedules) can reach an
   answer. It is asked every question the shown pages can ask of a route whose questions can all be asked beforehand,
   as the archive's own page asks it (`Sec-Fetch-Site: same-origin`, which a picture's route asks for): the settings, the Events tables' list, the Sources, and each module's part (its `module.ts`'s `demo.record`,
   `sdk/server.ts`'s `DemoRecorder`): friend map's is every read of its contract its page asks, for every made-up
   person and group chat; the AI usage module's every page of every LLM session (`modules/ai-usage/server/demoRecord.ts`).
   Each answer is kept as the server gave it, status and JSON, in `demo-data/answers/`, a file named by a hash of its
   question (`sdk/demo.ts`'s `answerKey` and `answerFile`); a file the server answers (a map tile) at its own path. Each
   question and file is kept at its address on the demo's site (`demoAddress`: `/api/settings` for the server's
   `/life-archive/api/settings`), and so is every string of an answer that is an address of the server's, whole (an
   inventory model's file, `record.ts`'s `withDemoAddresses`); a module's recorder is handed the server's own answer.
3. **The databases**: the made-up `calendar.sqlite` and each module's database, gzipped, in `demo-data/db/` (not
   `core.sqlite`, which holds nothing the pages read).
4. **The pages** (`tools/demo/vite.ts`): the console (`viewer/demo/`) at the site's root and each module page that
   has a demo entry (friend-map's `modules/friend-map/page/demo/`) at its address on the demo's site, built as the
   server serves them with the demo's backend underneath (below), each told the routes the backend answers. They are
   entries of one Vite build (`demoConfig`), its base the root, so what they share (React, the UI library, the seam,
   sql.js and its WebAssembly, the server's code the backend runs) is built once, into `/assets/`, and a page the console
   frames loads it from the browser's cache. Each html is put where the site serves it (the console's at `index.html`,
   a page's at `pages/<its step>/index.html`), so a module page is one step under `/pages/` (`demoPage`, which stops the
   build, before the recording, for a page the server would not serve one step under `/life-archive/pages/`). Each stays a
   document of its own, with its own skin, and a page's html gets what the server writes into the page it serves
   (where it is served, and its head tags, read from the made-up folder; `server/modulePages.ts`'s `pageHeadTags`).
5. **The site's files** (`tools/demo/site.ts`): `_redirects` (each page of the console's in the build, its address
   and every address under it, its page as a rewrite to the root, `/`, one rule a page, since Pages follows a rule even
   where a file is and the root holds the built assets; the folder, never its `index.html`, which Pages redirects to the
   folder, and a rewrite to a redirect fails; the root itself has no rule, as the console there opens its home, unless
   `--open` names another place, which the root then redirects to, a rewrite answering it with its page where it is one
   view of a page of its own),
   `_headers` (a Content-Security-Policy allowing nothing from another site but Cloudflare's Web Analytics beacon,
   which Pages writes into each page it serves, and its report, no referrer, no devices, `tools/demo/demoSite.ts`; and one long-cache rule, a year for `/assets/*`, where the one build puts every
   page's files, named by their hash, everything else asked again each time), the 404 pages, and, for a site at a
   domain of its own (both deployed ones), `_worker.js`, which keeps it at its domain ("The deployed demos" below).
6. **The check** (below), which fails the build.

A module the demo was to hold that does not load fails the build, before anything is recorded: one named by
`--modules`, one of the base's, or one `--pages` takes in by its mark. Each is named with the step it stopped at and the
loader's own reason, and no demo is written (`build.ts`'s `brokenRefusal`, held by `tools/demo/broken.test.ts`). A demo
without a module it was to hold would say it shows what it does not, so it is never "ready".

## Switching modules

The captain's words: "lets show all demos under one life-archive demo address for now. should simplify things. user
to tick and untick modules in the settings". So there is one demo, and it
holds every module the build takes (every module this repository ships, or the base and the ready modules with
`--pages ready`); its visitor ticks and unticks them, and a module's own demo is no longer a site of its own.

- **Where.** The gear at the rail's foot (Settings, `viewer/console/Settings.tsx`) has, in the demo alone, a fourth
  row under Look, Sound and Event spacing: Modules, each module the demo holds by name, ticked
  while on, and above them All modules (the captain: "gimme a button on life archive demo to turn on/off all
  modules"), ticked while every one is on: its tick turns every module on, from some or none, and its untick every one
  off, the Logbook too, as each switch can; after it each module is switched alone again. A tick keeps the choice
  and opens the page again with it (once, for All modules), as a switch in an archive waits for its server's restart: the console reads which
  modules are on once, as it opens. The Modules page lists the modules the demo holds, each on or off as switched, and
  says at its foot where to switch them.
- **How the console follows.** By the archive's own switches (docs/modules.md's "Switches"), never a second mechanism:
  the build records the server with every module the demo holds on, and the demo's backend
  (`viewer/demo/backend.ts`, over `viewer/demo/switches.ts`) answers the settings, the tables' list, the sources and
  the Modules page as a server with exactly the modules on now would (a module switched off is `false` in the
  settings' `modules`, its tables and its connectors are left out, by the module each names), and leaves its rows out of
  the calendar's days as the server does. So the rail, the pages, the calendar and Events' Tables leave out a module
  switched off as any archive's console does. The address of a page switched off opens the console's home.
- **Kept in this browser alone.** The visitor's ticks are kept in its `localStorage` (`life-archive:demo-modules`): only the
  modules switched off, so one that joins the demo later is on for them too. Nothing is sent anywhere, the demo stays
  plain files, and a browser that keeps nothing finds every module on each time.
- **What a visitor first finds on**: every module the build holds, whatever its mark (the captain's choice of 28
  December 2026; from 2 December until then a list in the repository, `demo.json`, named the three that started on).
  There is no list to keep: a module that joins the demo starts on in it.

## The opening week

The calendar opens on the Sunday of the newest whole week, Monday to Sunday, that had ended when the demo was built
(`tools/demo/openingDay.ts`, told the pages as `import.meta.env.LIFE_ARCHIVE_DEMO_OPENS_ON`). The made-up data is made as
the demo is built, so it runs to the day of the build: until 28 December 2026 the calendar opened on the visitor's own
today, whose week held one day on a Monday, and none once a week had begun with no build since. Today still goes to
the visitor's own today, and an address that names a day opens it. An archive's own calendar opens on today.

## How the pages run with no server

`sdk/demo.ts`: each page's demo entry replaces the browser's `fetch` before the page's own code loads, so not one view
knows it is in the demo. A request under the archive's routes, `/api/`, or a module page's own, `api/`
under the page's path (friend-map's `/pages/friend-map/api/`), is answered. The build works those out from the
module pages it holds (their `module.ts`'s `page`) and tells each page the routes under each, with the id of the module
whose page it is, wherever its path puts it (`import.meta.env.LIFE_ARCHIVE_DEMO_API`, `sdk/demo.ts`'s
`demoPageRoutes`); the check finds them in the built site by the same rule (`demoApiPaths`):

- **live**, in the page, by the server's own code over the made-up databases, through SQLite compiled to WebAssembly
  (sql.js, behind `DemoDatabase`, which is what the server's code calls of `node:sqlite`), where the questions are
  open: the Events tables' rows, charts, filters and drawers and the calendar's days (`server/viewer/http.ts`'s
  `viewerAnswers`, with every module's tables and owners from its `demo.ts`), the chat a Messages row opens and
  friend-map's person's messages, a chat's pages and a day of them (`modules/friend-map/server/contentReads.ts`), an
  LLM session's page from wherever it is opened (the AI usage module's `demo.ts`: its `server/sessionPage.ts`'s `sessionPageAt`
  over the recorded pages);
  `viewer/demo/backend.ts` and each module's `demo.ts` list them;
- else **recorded**: the server's answer kept for that question;
- else a file at its own path, else 404, "not in the demo".

Anything but a GET is refused with 403, "This is the demo: it is read-only". friend-map's page is
also told so by its handshake: the demo serves the contract's reads alone (`modules/friend-map/demo.ts`'s
`DEMO_CAPABILITIES`), so the page is read-only and runs the Query bar's language itself (over the people and the map
the server listed, asking a group chat's title of its header where a query names one).

friend-map's page is told by its demo entry that it is in a demo (`sdk/demo.ts`'s `IN_DEMO`, which the entry hands to
the page's `src/demoMode.ts` before the page loads), and is simpler for it: two views alone, Orbits
and the Spider web (`src/views.ts`'s `DEMO_VIEWS`), the captain's "So there's just two views, orbits and spiderweb" of
8 December 2026, opening on the Spider web as the app does (`DEFAULT_VIEW`; any other view's address opens it too), his
"default this to spider web as well" of 29 December 2026; "Friend Map" alone at the top left, with no switcher, and a
gear at the bottom left whose menu holds the view choice and the view's settings (`src/SettingsMenu.tsx`), saying
nothing of which view is shown; examples of what to say in the Query bar's box, each with the query it becomes, in
place of the model the demo has not (`src/demo/examples.ts`, each held to the made-up crowd by `examples.test.ts`);
nothing recorded of use; and the look chosen for its public demo (`src/demo/defaults.ts`) unless the build took the
owner's own. Served by the archive's server, the page shows none of it: every view is there, and the switcher.

The server's code in a page: the server's own files are bundled once for every page of the one build (what two
pages both run, they load from the same files), taking their loading to do nothing but define what they export, so a page that calls one function of a file does not bring the server with it; the few `node:` modules
they name as they load are the page's own small stand-ins (`viewer/demo/node*.ts`). A page has no process: of Node's
`process` it has only `process.env` and `process.argv`, empty stand-ins the build writes in (`tools/demo/vite.ts`'s
`define`) for what the server's files ask as they load, and nothing else. So a module's `demo.ts` hands the server's code
what it would otherwise read of the process, never letting it read the process's own: a module's settings (the plans
module's demo reckons its rows by the made-up archive's settings, every key at its default, never by `planRowsOf`, which
reads settings.json from the archive's folder), its environment, its folders. Code that reads them fails in the page
alone, where Node's tests cannot see it: on 7 December 2026 the plans demo's rows read the process's settings, and the
public demo's calendar and every table of its Events said "The archive is unavailable: process is not defined" ("The
walk", below, is what finds it now).

`viewer/demo/backend.test.ts` holds the live routes to the server: over the testing crowd's last three months, every table's rows (each
sort, a page down, each filter's first value, a time range), facets, charts (each grain, measure and split) and
drawers, the calendar's days, the chats and the Inspirations reads, answered by the page's SQLite as by
`node:sqlite`. A module's tables in its `demo.ts` must be its `module.ts`'s.

## The check

`tools/demo/check.ts`, run by every build and by `npm run check-demo`, fails on:

1. **A file a demo is not made of**: anything but the pages and their assets, the site's files, the recorded answers,
   the gzipped databases and the files the server answered; any raw database, log, record or `.env`; a file over
   Cloudflare Pages' 25 MiB, or more than its 20,000 files.
2. **Anything the privacy scan stops** (`server/privacyScan/scan.ts`): in every file's text and every text
   value of every copied database, with the archive's private names and terms where the machine has an archive (the
   captain's Mac; from a linked worktree, whose own `data/` is empty, the main checkout's archive), else the patterns
   alone (emails, phone numbers, hosts, addresses, this machine's names) where the folder named holds no names (an
   empty one), and then the build and the check say so in a `WARNING` line. With no archive's folder named at
   all (no `LIFE_ARCHIVE_DATA`, as in a worktree of a bare repository), the check refuses the demo rather than pass it
   unchecked: name the archive's folder, or an empty folder for a demo of made-up data alone (its `WARNING` line says
   no names were looked for). A testing folder that
   `npm run testing-data` made carries its mark (`testing-data.json`, `server/dataHome.ts`'s `TESTING_MARK`): its names
   are made up, the very ones the repository's tests and fixtures write everywhere, so they are not looked for, and the
   check says so in a line naming it. The pages' compiled code is not read for the shapes of digits alone (a minifier writes a hash's
   constants as digits). A made-up word that is also the name of the computer's account or host (a session of kind
   `headless`, checked on an account called that) passes only where it is the whole value of a database column its module
   names for it, in its `not-names.json`'s `columns` (modules.md); anywhere else in the demo, a home path or another
   column, it is still stopped as this machine's name. Each finding says where and by which rule, never what.
3. **A file the archive's folder holds byte for byte**, whatever it is called (a testing folder's too, which holds the same made-up pictures, models and recordings as a demo of every module, so the default build is refused beside one: name an empty folder instead), but the demo's own there: the build being checked, and the builds with real data in `demo-builds/` (below) but what their marks name as real: in a build with a module's real data, the databases and answers it reaches (`tools/demo/realData.ts`'s `reachOf`, from what the modules declare, "What real data reaches" below; for the real rituals: rituals' own answers, its tables, the calendar's database and day summaries, and exercise's database, activities, pillars and Workouts, and the pages and playbacks of the activities logged in Rituals, which its activities answer lists with their log; the other activities' are the made-up runs', the same in any build), compared as the archive's, but those the same bytes as a file of that build they do not reach (the made-up data's, as the answer every playback gives alike when no map is downloaded); the rest of such a build is the made-up data's, as in any build, and a build with the owner's settings alone holds nothing compared; a build whose mark names a module that declares no real data here (since gone), or that does not read, is compared whole. A working folder of a build with real data in `demo-builds/` (`.scratch-<pid>-*`, named by the building process, holding the real store) stops the check: while that build runs ("process <pid> looks like it is still building with real data", naming the folder to remove if that number has since gone to another process, as after a restart), or, once its process is gone, until it is removed; the next build with real data removes such a left-behind folder as it starts, never one whose process still runs (it says so in the same words).
4. **A picture carrying more than its pixels**, by the privacy scan's own rules (`server/privacyScan/pictures.ts`): a PNG, JPEG or
   WebP with text, EXIF, XMP, a profile or credentials, or one that cannot be walked to its end, and a file named as a
   picture that is none; a picture embedded in a text file (compiled code too) as a base64 `data:` address is decoded
   and judged the same, at its line and column. A plain picture's pixels cannot be read, so it is named for a person to
   look at (the check's last line, `N pictures not read, for a person to look at: …`, an embedded one as
   `<file>@<line>:<column>`, a folder of more than twenty, as the Photos page's small pictures, once as `<folder>/* (N)`),
   never a problem.
5. **Real data**: a build made with `--real-<id>` or this Mac's override carries a mark (`demo-data/real-data.json`, `tools/demo/realData.ts`: each module's snapshot's day under `"real"`, and the owner's settings under `"workspace"`; a mark written before modules declared their real data names its module at its top, `"rituals": "<day>"`, and reads the same), and the check refuses it whatever else it holds, as the deploy builds do.

Nothing of a private module (one `.gitignore` does not name, `docs/modules.md`'s "Private modules") goes in: the
build sets `LIFE_ARCHIVE_FIRST_PARTY_ONLY` for the made-up folder, the server it records and its own loading, so such a
module is not installed for any of it, and the pages' list of modules (`server/moduleList.ts`) is made of the
first-party modules in the checkout's `modules/` alone, tracked by its git or not, none kept beside it
(`tools/demo/vite.ts`'s `demoConfig`), any other import of a file of a module it may not hold stopping the build
(`firstPartyOnly`). With no list, or one that does not read, the build stops and holds none. A first-party module that
is not in the checkout is left out without a word here. This rule is never loosened: a private
module's own demo is built outside this checkout ("One module's demo"), and a build here never holds one.

`tools/demo/check.test.ts` builds the demo and shows the check passes it and stops a name from the private
dictionary in an answer and in a database, an email, a stray database or log, a copy of an archive's file and a
picture carrying text, names a plain picture for a person, and reads a testing folder's names as made up.

## The walk

`tools/demo/walk.ts` walks a built demo in a browser, as its visitor opens it: served as Cloudflare Pages serves it
(`serve.ts`), in Chrome's headless engine, with the modules it is told switched on, it opens the console's Events, every
page the rail holds and every tab of each, and each module's page of its own the build holds (`pages/<its step>/`),
full screen; a site with no console (one module's own) is its root, where it opens, and its pages of their own alone. It says, a line each and naming
the module whose page or route it is, of each page that throws, each question the demo has no answer for (the page's
console line `viewer/demo/consoleLines.ts`'s `NO_ANSWER`), each live answer that fails (`LIVE_FAILED`, the line the demo's backend
writes before the page shows the failure in its own words; where the module whose demo made the reads failed is not the
route's, `viewer/demo/backend.ts` names it in the why), each page that says its data is "not in the demo" or "The
archive is unavailable", each address it went to that names the archive, each page that lands on the site's root
`404.html` (an address the build has no page for), and each thing the site's Content-Security-Policy blocked (the
console's own error saying so). A page catches a failed fetch and says so
in its own words, so neither an uncaught error nor the console alone is enough, and the check of the files ("The check"
above) sees none of it.

The demo's own test walks the public demo's build (`shipped/tools/demo/everyModule.test.ts`, "Every module in it"
below), and every deployed site's run walks the very build it is about to upload, failing its check step on anything
found ("The deployed demos" below). It needs the engine Playwright downloads once: `npx playwright-core install
chromium-headless-shell`.

## Every module in it

The captain's words, of 1 December 2026: "do we have a life archive demo like a publicly deployed demo with all the
demo data ... that includes each of our daily modules. I envision as we develop these modules we also keep a copy of
demo data for testing purposes that can then be used to deploy as a demo version for the public to play with." And to
"every module ships its own made-up data", "the public demo shows every module that has made-up data, with unfinished
ones labelled in progress" and "the public demo redeploys every night": "Yes on all three." The label went the next
day ("Ready or not", below).

So every module this repository ships ships its own made-up data, covering each of its pages: its `module.ts`'s
`fixtures`, which the testing data, every test's made-up archive and the demo are all written from, and, for a page that
asks its own routes, its `demo.record` (or a `demo.ts` answering them in the page) keeping their answers. A module
without it is not finished. `shipped/tools/demo/everyModule.test.ts` holds every first-party module to it, naming the
one that fails: it declares its `fixtures`; a module with a page half and routes keeps their answers in the demo; and,
built as the public demo is and walked in headless Chrome with every module switched on ("The walk" above), its rail
holds every module's page, its build every module's page of its own, and the walk finds nothing wrong on any page or tab. It builds and drives a browser, so it runs in the night's run (`heavy-tests.json`). A private
module is none of its business: it is never in the demo (above).

The demo holds them all: the build writes `"pages": "all"` into the made-up folder's settings (`tools/demo/record.ts`'s
`asFreshInstall`; `--pages ready` writes `"ready"`, the base and the ready modules alone), so the server it records
switches every module this repository ships on, as an archive with `"pages": "all"` does. Each page shows its module's
made-up data, for instance:

- the Journal page six weeks of days written by hand and the made-up voice journal (`modules/journal/fixtures/`), every
  answer of it kept by its `demo.record` (`modules/journal/server/demoRecord.ts`: the days, each day, its transcripts
  and edit lists, and its recording as a file at its own path);
- the Location page the made-up town's ten days of Google Timeline exports and the iPhone recorder's events
  (`modules/location-history/fixtures/`), the timeline and each of its days kept (`server/demoRecord.ts`), drawn with
  no map under them: a map is the Fitness page's to keep, and the made-up town has none;
- the attached photos two drawn plates on the made-up journal's day, under the day on the calendar and the Journal page
  (`modules/entry-photos/fixtures/photos.ts`): the photos of each day and entry that has any and their smaller versions
  kept (`server/demoRecord.ts`), every other day and entry answered with none in the page (`demo.ts`), and a photo
  opened at its smaller version (an original carries its camera's EXIF, which the check refuses in a picture);
- the Photos page the made-up library's painted stand-ins, nobody's photographs (`modules/photos/fixtures/madeUp.ts`):
  its index, colours, atlas pages and each small picture kept (`server/demoRecord.ts`, which refuses any folder
  without the made-up library's marker, so no build can carry a picture of a Photos library), a photo opened at its
  small picture;
- the Events page's Reconcile the made-up day as the server runs it when it starts over the testing data, with stand-ins
  for the AI (`modules/reconcile/fixtures/madeUpDay.ts`): the days it ran, each day and the sources of each event a day
  lists kept once that run is (`modules/reconcile/server/demoRecord.ts`, which refuses any folder without the testing
  data's marker), each photo's small picture the photos module's;
- the folder history, which has no page: its made-up data (a made-up shared folder of a garden club's notes and its
  history) is the testing data's, for its commands and agents' tools, and the demo shows it in Settings' Modules, the
  Modules page and Sources.

It is refused, before anything is built, in a checkout that lacks a first-party module (a copy of the core alone, or
one whose folder was deleted): every module is in it, and the build would go without that one and not say so.
The refusal names each absent module. A build of the ready pages (`--pages ready`) goes
on without one; a build of modules named (`--modules`) refuses only a named one that is absent.

Built with the network, the Fitness page's map makes the check fail as things stand: a sample tile holds a street name
on the private name list, and its map fonts are byte for byte the copies cached in the archive's folder. Built with
`--no-network`, it has no map, and passes; the public demo is built so.

## Ready or not

The captain's words, of 2 December 2026: "remove the 'in progress' status. we dont need that anymore." So no module is
labelled in the demo, whatever its mark, and since 28 December 2026 every one starts on ("Switching modules" above), so
the demo no longer says which are ready. Until 2 December 2026 a module not marked ready was labelled "In progress" in the rail, across the top of its
page, in the gear's Modules and on the Modules page.

## One module's demo

Every demo is this one build on made-up data; two things tell one from another: which modules are in it, and
which page the site opens on. So the archive's demo and a module's are two builds of the same kind:

```sh
npm run build:demo -- --pages all --no-network                                       # the archive's: every module, opening on Events
npm run build:demo -- --modules friend-map --open /pages/friend-map/spider    # Friend Map's: the base and Friend Map, full screen
```

- **`--modules <id,...>`**: the base and exactly these modules on, whatever their marks, every other module off (each
  named in the made-up folder's settings, `tools/demo/record.ts`'s `exactSwitches`; the base's modules, the Logbook, are
  left to their mark, on, as in every archive); `none` is the base alone, the one way to build it (`--pages` takes
  `ready` or `all`, and refuses `added`, pointing here). Repeat it or give a list with commas; one naming nothing
  stops the build. A name that is no installed module (a misspelling) stops the build before it starts, saying which
  it can hold. A module installed here that is not first-party (a private one, or one `npm run modules -- new` just
  made) is built in a checkout of its own (`tools/demo/privateModule.ts`): a temporary git repository holding the core,
  the base's modules and exactly the modules named, all committed there and named in its own `.gitignore` (the private one taken from its folder: what
  its own `.gitignore` leaves out, its `node_modules`, any `.git`, and a file that by its name holds secrets or data
  left out), so the build there is an ordinary build of the first-party modules, and nothing else private is present. It is of
  made-up data alone (this Mac's override is not read, and `--real-<id>` is refused), its settings the
  made-up ones, and it says before it builds and again when done that it holds the module's code and made-up data, so
  publishing it publishes them. The demo is then checked again in this checkout, whose modules know the archive's
  private names (that checkout may not have the modules that keep them), and only then called ready; so does `--pages` beside it, which it replaces. The console's rail, the
  Events Tables and the recorded answers are those of the modules on, and a module page (friend-map's) is built only
  when its module is on. Every module's made-up database is still copied, on or off, as the console's demo backend
  opens each module's tables (`viewer/demo/backend.ts`).
- **`--open <place>`**: where the site's root (`/`) and its 404 page lead (`tools/demo/site.ts`'s `openingAddress`):
  the console's Events unless named. A place in the console is `<page>` or `<page>/<view>` (`events`, `fitness`,
  `rituals/weekly`, the slugs of its address; the view is the console's to know, and one it does not know opens its
  page); a page of its own opens full screen by its address on the demo's site (`/pages/friend-map`), or on one view of it
  (`/pages/friend-map/spider`; the view is the page's to know). A place whose module is not in the build stops it, saying what it has.
- **`--no-console`**: the page of its own `--open` names alone, with nothing of the console's: the console is no entry
  of the build (`tools/demo/vite.ts`'s `demoConfig`), so none of its code or styles is built, the site has no console
  page, no 404 of the console's and no rewrite of the console's pages (`site.ts`'s `writeSite`: the root's redirect to
  the page alone), of the made-up databases only the page's own module's is copied (the calendar and the others are
  the console's backend's), and of the core's answers only its settings are kept, which the page's demo backend reads
  (the Events tables' list, the Sources and the Modules page's answer are the console's). The page keeps its address and its files their places (`/pages/<id>/`, and
  `/assets/`). It is refused before anything is built unless `--open` names a page of its own.

The default build (no `--modules`, no `--open`): the base and every module, opening on Events (`--pages ready` leaves out those not marked ready). A module's demo
opens on its own page: Friend Map's full screen (`--open /pages/friend-map/spider`), Rituals' in the console
(`--modules rituals --open rituals`, its Daily), and AI usage's in the console (`--modules ai-usage --open
ai-usage`, its Usage). The one demo holds them all, each a tick away ("Switching modules" above), and a module's own
build is for looking at it here and for the check; Friend Map's alone also has a site of its own, built
with no console ("Friend Map's own site", below).

Each module that has something a demo could show, ready or not (AI usage is marked unfinished), says how its own is built: `npm run demo` in its folder, a
`demo` script in its `package.json` as the template's (`life-archive-module demo --open <its place>`), and a "demo"
part in its README. `life-archive-module` is the life archive's command for a module's folder (the root's `bin`,
`tools/module/cli.ts`; its `demo`, `tools/module/demo.ts`), found from a module's folder wherever it is: for a module
in the checkout's `modules/` it is `npm run build:demo -- --modules <id> --open <its place> --no-network` (so a
private one is built in a checkout of its own, above), and for one kept in a folder of its own beside the checkout,
joined to it, the build is told the folder (`--folder <its folder>`) and takes the module's files from there into a
checkout of its own, as a private module's, first-party or not, saying the same two lines: the one build cannot take a
page's files from outside its root. It builds into `dist-demo/` at the checkout's root unless `--out` names another
folder, and `--keep` keeps the made-up folder. AI usage opens on its page's Usage, Friend Map on its page's Spider web,
Rituals on its page's Daily; the folder history has no page a demo could open on, and so no script.

## Real data, for this Mac only

The captain's words: "let me explicitly allow my actual data to be snapshotted today and use for daily rituals tab".
Nothing real goes into a demo unless its owner asks: for one build, twice (once for the snapshot, once for the build,
below), or for every local build at once, by writing this Mac's override ("This Mac's override" below). Only a module
that declares its real data may be taken (its `module.ts`'s `demo.real`, "What real data reaches" below): Rituals,
today.

```sh
npm run snapshot:rituals                                   # today's copy of the rituals store
npm run build:demo -- --pages all --real-rituals 2026-11-11  # a build with it, in the archive's folder
npm run serve:demo -- --out ~/life-archive-data/demo-builds/real-rituals-2026-11-11
```

The general spelling, for any module `<id>` that declares real data: `node tools/demo/snapshot.ts <id>` takes its
snapshot (`npm run snapshot:rituals` is `tools/demo/realRituals.ts`, which takes the module its script's name names,
`snapshot:<id>`), and `--real-<id> <day>` builds with it (several may be given); the build goes to
`demo-builds/real-<id>-<day>`.

- **The snapshot** (`tools/demo/snapshot.ts`): SQLite's own backup of the store the module declares (`demo.real.store`:
  Rituals' `modules/rituals/data/ritual.sqlite3`), read through a read-only connection (the store is never opened for
  writing, its journal mode never touched), into the archive's folder as `demo-snapshots/<id>-<day>.sqlite3`. It stays
  there, outside every checkout; remove it when done.
- **The build**: the snapshot is put in the made-up folder in place of the module's made-up store, and the module
  switched on by name, before the server is run over it, so, for Rituals, its page's two tabs, the Rituals and Ritual
  days tables, the calendar's ritual rows and the Fitness page's ritual workouts are the real ones; everything else
  stays made up.
- **Never publishable**: the build carries the mark the check refuses (above), and says `NOT PUBLISHABLE` as it ends;
  `serve:demo` says so as it starts. Its pages carry no band: they look as the captain's own archive does ("This top
  bar on the dev demo build can go. We don't really need this disclaimer"). It goes to the archive's folder's
  `demo-builds/` unless `--out` names another place, and is refused anywhere inside a git checkout (so never in
  `dist-demo/` or the deploy builds' folders below).

### This Mac's override

The captain's words: "when we are on our computer, Dev shows this ... When I push to origin. My local dev data
override is not there. So it shows The generic demo". So the demo built on this Mac can take the real rituals by
itself, and the demos deployed never can.

`demo-override.json` in the archive's folder (`tools/demo/override.ts`), never in git, names what a local build takes
from the real data instead of the made-up data: under `"real"`, a module's data, by its id (one that declares it:
only rituals, today), and under
`"workspace"`, the owner's own settings, so the build feels like his own archive ("it should feel like my workspace"):

```json
{ "real": { "rituals": "today" }, "workspace": ["rail", "friend-map"] }
```

- **`"rituals"`** (any module's id under `"real"`): `"today"` takes a fresh snapshot of its store at each build (as
  `npm run snapshot:rituals` does); `"2026-11-11"` uses that day's snapshot, taken before.
- **`"rail"`**: the rail's order, as the archive keeps its copy of it (`rail-order.json` in its folder; docs/console.md's
  "The rail's order": the console sends it as it changes, and as it opens with an order of its own, so open the live
  console once after this lands). It becomes the build's own order (`viewer/workspace.ts`), a visitor's drag still
  kept in the browser over it. Only the places of the core's pages and of the modules this repository holds are kept
  (`tools/demo/override.ts`'s `repositoryAspects`: Events and the pages each first-party module here names in its manifest): a private module's place is left out, installed in this checkout or not. With no copy kept
  yet the build says so and keeps the rail's own order.
- **A module's id**: that module's own settings, which its `module.ts`'s `demo.workspace` (`sdk/server.ts`) copies
  from his archive's folder into the made-up folder before the demo is recorded and built. **`"friend-map"`** is
  Friend Map's look (`modules/friend-map/server/demoWorkspace.ts`): his saved view settings
  (`modules/friend-map/page/view-settings.json`: the Spider web's colour, curve, spokes and the rest, the names choice,
  the name fade), which friend-map's page is built with as the live server serves them; the demo's own defaults
  (`page/src/demo/defaults.ts`) step aside, so his settings stand alone.

More of his settings can follow, each by a name of its own in `"workspace"`: the core's beside `"rail"`
(`tools/demo/override.ts`'s `CORE_WORKSPACE`), a module's by its `demo.workspace`. The pages are told what the build took in
`import.meta.env.LIFE_ARCHIVE_WORKSPACE` (`tools/demo/vite.ts`); a build without the override tells them nothing, and
they keep the default order and look.

When the file is there, `npm run build:demo` uses it by itself (`"real"` as if given `--real-<id>` for each, which,
given, takes those alone): the build is marked, saying what it holds, goes to `demo-builds/` (`real-rituals-<day>`, or
`workspace` with no module's data), and is for this Mac alone, everything above. `--no-override` builds the made-up demo all
the same. Neither deploy build (below) ever reads it. Without the
file, a local build is the repository's made-up data. A file that is there and wrong (not JSON, a module that declares
no real data, a day that is not one, a setting it does not know) stops the build, saying what.

### What real data reaches

What of a build with a module's real data is real, which the check compares with the archive's files (above), is
what the modules declare (`sdk/server.ts`'s `DemoRealData` and `DemoDependence`), with no list in the build:

- **The module's own** (`demo.real.reaches`): its routes' answers (`questions`, each and every one under it), its
  tables (`tables`), its own database (`database`) and its rows in the calendar (`calendar`: the calendar's database
  and days). Rituals': its route, its Rituals and Ritual days tables and the calendar (`modules/rituals/realDemo.ts`).
- **What it hands on**: the services it offers that carry its real data to another module (`demo.real.services`, each
  its tag): Rituals' `RitualWorkouts` and `RitualHabits`.
- **What each module that asks for one says of its own** (`demo.dependsOn`, by the service's tag, which carries its
  key): the Fitness page's database, Workouts table, calendar rows and activities through `RitualWorkouts`, and of the
  activities' pages and playbacks only those its activities answer lists with their log (`listed`); its pillars through
  `RitualHabits` (`modules/exercise/realDemo.ts`). A module that names a service no module's real data is handed on
  through fails `tools/demo/realData.test.ts`; Rituals' test holds its services to those its Layer offers.

Real data in a local build is private and local by design, never a leak to fix: the privacy policy says so
(docs/privacy.md, the repository layer's demos line).

## The deployed demos

Two demo sites are deployed, both of the repository's made-up data alone, each from a Cloudflare Pages project made by
Direct Upload, each by one refusing command run from a checkout (`tools/demo/siteDeploy.ts`, the steps below):

| Site | Shows | Deployed by | Built into | Address |
| --- | --- | --- | --- | --- |
| the public demo | every module this repository ships, each on | `npm run -s deploy:demo` | `dist-life-archive-demo/` | https://life-archive.dascapytal.com (project `life-archive-demo`, its production branch `main`, at its custom domain) |
| Friend Map's own site | Friend Map's page alone, full screen | `npm run -s deploy:friend-map-demo` | `dist-friend-map-demo/` | https://friend-map.dascapytal.com (project `friend-map-demo`, its production branch `main`, at its custom domain; "Friend Map's own site", below) |

The night's publish (`docs/publishing-each-night.md`) deploys both by the same
steps, after the night's review and the privacy check pass, from the owner's copy at the commit reviewed (the captain's
"Yes" of 1 December 2026 to "the public demo redeploys every night with the nightly review"): it takes both through every
step but the last before either is deployed. A site's own command, below, takes that site alone, and builds the code it is run in.

```sh
npm run -s deploy:demo              # build, check and deploy the public demo
npm run -s deploy:demo -- --dry-run # build and check; deploy nothing
```

`tools/demo/deploy.ts` builds the public demo as `npm run build:demo` does ("Every module in it" above): every module,
each on, without the network (the Fitness page's map
fails the check with it, as things stand), into `dist-life-archive-demo/` (git ignores it; `--out <dir>` builds
elsewhere). Never with real data: it never reads this Mac's override nor takes a snapshot, its server runs as a fresh
clone's would (an empty `HOME`, no `.env.local`), and a build that carries the real-data mark is refused. It refuses,
before building, a checkout that lacks a first-party module (a demo to be deployed is meant to be whole: its
`absentRefusal`, which names each absent one). Then it checks the build, walks it ("The walk" above), and deploys it with `npx wrangler@<its pinned version> pages deploy
dist-life-archive-demo --project-name life-archive-demo --branch main` (the pin, `WRANGLER_PIN` in `tools/demo/siteDeploy.ts`, is at least seven days old, as this Mac's `min-release-age` npm rule requires, or npx refuses it; a test holds the publish date written beside its version to that), naming the commit it was built from. Each step
must pass before the next; the first that fails ends the run with nothing deployed, so the site keeps its last good
build:

| Step | Refuses when | Exit |
| --- | --- | --- |
| checkout | a file of the checkout is changed or new and not committed (the site is built from commits), git cannot read it, or any of it changed while the site was built (read again after) | 3 |
| build | the checkout lacks a first-party module, or the build fails, as it does on an answer that is the made-up server's own failure (a 5xx) and on a made-up picture or recording it has no answer for | 4 |
| check | the demo's check finds anything ("The check" above), or it could read no real archive's private names, before the build or as it ran: no archive's folder named, one that gives no names, or testing folders alone; or the walk of the build in a browser finds anything ("The walk" above: the public demo with every module it holds switched on, a module's own site its page alone), or cannot be made (no headless engine) | 5 |
| deploy | wrangler (or npx, before it) fails, the line carrying the last five lines of its stderr with anything like a credential cut, or it takes over ten minutes (the line then says it may have deployed) | 6 |

It exits 0 when it deployed (with `--dry-run`, when it built and checked), and 2 for arguments it does not take, a flag
written without the `--` before it among them (npm keeps that flag to itself), the line saying how to write it. The
check runs in the command's own process, with its own `HOME` and environment, over the archives this checkout names
(`archivesOf`: in a worktree, the main checkout's too), so run it as the archive's owner; wrangler runs with that
environment too, signed in as the owner. Everything the steps say goes to standard error, and one line to standard
output, for a scheduled step to report: `life-archive demo: deployed <commit> to https://life-archive.dascapytal.com
(<the deployment's own address>)`, or `life-archive demo: nothing deployed, the <step> step failed at <commit>: <why>;
https://life-archive.dascapytal.com keeps its last good site`. The deployment's own address is Pages'
(`https://<id>.life-archive-demo.pages.dev`), which names the deployment and, as below, sends to the domain. A site
whose `*.pages.dev` addresses are switched off (Friend Map's own) names none, as they answer nothing.

A push does not rebuild either site; the next night's deploy does. The made-up data is made as the demo is built, so
its weeks run to the day of the build ("The opening week" above). `tools/demo/deploy.test.ts` holds the public demo's steps before the build, and
`shipped/tools/demo/deploy.test.ts` builds it from the modules this repository ships: every module in it, none
labelled and each on, its `_worker.js` keeping it at its domain, the check passed and no real data though this Mac's override asks
for it.

### At its domain alone

The captain's words, of 2 December 2026: "we dont need this url anymore. host it at life-archive.dascapytal.com for
now". The project's custom domain, life-archive.dascapytal.com, is set on the project in Cloudflare's dashboard (Custom
domains), not by the deploy. The public demo's build writes a `_worker.js` at the site's root (`tools/demo/oneAddress.ts`,
through `site.ts`'s `writeSite`, as `deploy.ts` gives the build the site's address), which Pages runs before every
request ("advanced mode"): a request to any `*.pages.dev` address of the project, https://life-archive-demo.pages.dev,
a deployment's own (`https://<id>.life-archive-demo.pages.dev`) or a branch's, is sent to the same path and query at
https://life-archive.dascapytal.com with a 301; every other request is handed to the site's files (`env.ASSETS`),
`_redirects`, `_headers` and 404s as before. `tools/demo/oneAddress.test.ts` runs the very file the build writes.

It is a `_worker.js` in the build rather than a Pages Function (`functions/_middleware.js`) because wrangler reads
`functions/` from the folder it runs in, the checkout's root, which Friend Map's own site's deploy shares, so a
Function there would answer for that site too, which switches its `*.pages.dev` addresses off instead ("Friend Map's own
site" below: the same worker, its other answer). Cloudflare's own suggestion, a Bulk Redirect on the account, would work
without code, but lives in its dashboard and no test holds it. The old address is not kept: whoever had it is sent to
the domain.

The worker runs only in the deployments that hold it: the project's own address and every deployment from the first
with it on. A deployment made before it, and the `dev` branch's address (https://dev.life-archive-demo.pages.dev, its
last deployment one of those), still answers with its own old site until it is deleted (the project's Deployments in
the dashboard, or `npx wrangler pages deployment delete <id> --project-name life-archive-demo`).

The dev demo deployed before 1 December 2026 (https://dev.life-archive-demo.pages.dev, the project's branch `dev`, every
page while the public demo held the ready ones alone) is no longer built: the public demo holds every page now.

A project connected to Git cannot deploy this demo: its build has no archive whose private names the check could read,
and the check refuses a demo it could not hold to them. Deploy from a checkout of an archive's owner, as above.

### Friend Map's own site

The captain's words: "I would like a situation where that demo site is always up to date with whatever the latest on
main of of the friend map module is", and "on its own would be good tbh". So the standalone Friend Map demo
friend-map-frontend once deployed (the Cloudflare Pages project `friend-map-demo`) is now Friend Map's demo from this
repository: its page full screen, as any demo has it (its title, its two views and its settings menu, above), opening on
the Spider web (the captain's "friend map demo should default to the spider view" of 28 December 2026), on the made-up crowd, read-only, with nothing
of the console's, rebuilt and deployed by the night's publish, from the commit reviewed.

It is at https://friend-map.dascapytal.com, the captain's "move this to friend-map.dascapytal.com" of 7 December 2026:
the project's custom domain, set on the project (Custom domains) with a proxied CNAME record to
`friend-map-demo.pages.dev`, as the public demo's is, not by the deploy. Its old address is switched off: asked the same
day whether https://friend-map-demo.pages.dev should send on to the domain, keep serving, or "Switch it off so it no
longer answers.", the captain chose the last. So its build writes a `_worker.js`, as the public demo's does ("At its
domain alone" above), whose answer to a request for any `*.pages.dev` address of the project (its own, a deployment's,
a branch's) is a bare 404, `Not found`, with nothing of the site in it and no link on to the domain; every other request,
the domain's among them, is the site's files as before. What a module's site answers there is its `demo-site.json`'s
`pagesDev` (below); the public demo's is "send". As there, the worker runs only in the deployments that hold it: each
deployment made before it still answers at its own address (`https://<id>.friend-map-demo.pages.dev`) with its own old
site until it is deleted (the project's Deployments in the dashboard, or `npx wrangler pages deployment delete <id>
--project-name friend-map-demo`).

```sh
npm run deploy:friend-map-demo              # build, check and deploy
npm run deploy:friend-map-demo -- --dry-run # build and check; deploy nothing
```

`tools/demo/moduleSite.ts --module friend-map` (what that command runs) is the core's command for any module's own site,
and names none: what makes the site Friend Map's, the page it opens on, its Pages project, its address and its production
branch, is in the module's own `modules/friend-map/demo-site.json` (`{ "open", "project", "address", "pagesDev",
"branch" }`, read strictly, `branch` left out for `main`; its `open` is the place its own `demo` script opens; `pagesDev`,
said for a site at a custom domain and only for one, is what the project's `*.pages.dev` addresses answer, `"send"` on
to the domain or `"off"`, `tools/demo/oneAddress.ts`). It builds `npm run build:demo --
--modules friend-map --open /pages/friend-map/spider --no-console --no-network` into `dist-friend-map-demo/` (`dist-<id>-demo/`
for any module's; git ignores it; `--out <dir>` builds elsewhere), never with
real data or this Mac's override, and deploys it with `npx wrangler@<its pinned version> pages deploy` to the Cloudflare
Pages project `friend-map-demo` (made by Direct Upload), branch `main`, its production, naming the commit it was built
from, by the same refusing steps as the public demo's (above; a build step that fails is the build's own), with the
same exit codes, its line on standard output beginning with the module's id: `friend-map demo: deployed <commit> to https://friend-map.dascapytal.com`
(its `*.pages.dev` addresses are off, so no deployment's own address follows), or `friend-map demo: nothing deployed, the <step> step failed at <commit>: <why>;
https://friend-map.dascapytal.com keeps its last good site`.

The site's root opens the page, `/pages/friend-map/`, and its views are the page's own addresses under it
(`/pages/friend-map/spider`), each answered by the page's folder's `404.html`, the page itself; the older addresses
(`/spider`, and `/life-archive/pages/friend-map/...` until 1 December 2026) are not forwarded. `shipped/tools/demo/moduleSite.test.ts` builds it and holds that it
has nothing of the console's, that its `_worker.js` switches its `*.pages.dev` addresses off, that its people are made up, that the check refuses a name the archive holds and that
nothing is deployed then; `tools/demo/moduleSite.test.ts` holds the steps before the build, on a made-up module's site.

## Adding a page to it

A module's page is in the demo from the start: the build runs the archive's server with `"pages": "all"`
(`tools/demo/record.ts`), and its visitor first finds it on ("Switching modules" above).
Its made-up data (`fixtures`) must cover it, and its module's `demo.record` keep what the page asks (it is
run only when the module is on); a question with open answers needs a live route in its `demo.ts`.
`shipped/tools/demo/everyModule.test.ts` names the module whose page asks what the demo has no answer for ("Every
module in it" above). The exercise module's record already cuts the made-up runs' area's open map and
terrain from Protomaps' and Mapterhorn's builds (`modules/exercise/server/demoRecord.ts`) for the Fitness page and
the playback, when they are shown.
