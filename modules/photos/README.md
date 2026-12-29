# The photos module

The life archive's Photos page (the console's `/life-archive/photos`): the owner's Photos library as a **cloud of particles, each one a photo**. The same particles are arranged three ways: **Rings** (a ring is a year, January at the top, a busy day stands tall), **Globe** (the world as a globe, its continents and countries outlined, a tower of photos on each part of it and a ring in orbit for the photos with no place) and **Colour** (hue goes round, black to white up the middle). From far a particle is a dot; close in it is its picture; a tap opens the photo's card, which fetches it at full size, live, from Photos.

It **links** to the library and copies nothing. Which of his events a photo shows (a meal, a workout, a plan, a hangout) is the day reconcile's (`modules/reconcile/`, its README): once his journal for a day is filed, two models on the archive's own machine (SigLIP2 and Gemma) look at the day's photos through this module's `PhotoPictures`, and it joins them to his events; no cloud model sees them. It runs inside a life archive, never on its own: the core loads `module.ts` (its server half) and `viewer.tsx` (its page half), and the module imports the core through the SDK alone (`life-archive/sdk/`). It is unfinished, so off in a new archive (`"modules": {"photos": true}` in `settings.json` switches it on, or `"pages": "all"`).

## Privacy: pictures are sensitive, facts are open

His photographs' pictures were sensitive from 16 November 2026 ("Agents cannot see the photos ... The only way agents can see photos is by explicit approval"), narrowed on 4 December 2026 to his camera roll, this module's library. From 5 to 7 December 2026 they were personal, but for the Hidden album and Recently Deleted, and every agent key saw them. On 7 December 2026 he moved them back: "Let's move photos back to sensitive tier. Just photos in my camera roll. Sensitive means at my explicit approval an external model can still access it." That is every picture and video of the library, screenshots and what a chat or social app saved there among them.

So the module holds three kinds of thing apart (`server/privacy.ts`, written into `docs/privacy.md`):

- **Every picture is sensitive**: every picture and video of the library, screenshots and chat or social saves among them, every smaller version of one, a photo fetched at full size, and every value worked out from a picture's pixels (each photo's colour among them), but what the models on his Mac work out of a photo (a meal's dish, a photo's kind), which the day reconcile keeps as the rest of its index. Models on his Mac look at them freely (the day reconcile's SigLIP2 and Gemma). An outside model or agent sees one only once he approves that exact photo (`photos_pictures_content`, below); nothing public holds one.
- **The Hidden album's and Recently Deleted's pictures keep a rule of their own**: the archive never loads Recently Deleted, loads a hidden photo only when `photos.show.hidden` says so (and then shows it on his own pages, which agents are kept off by their rules and the read trail: "What this cannot stop"), and no agent's tool answers one, approved or not.
- **Facts are open to public**, and every agent key reads them directly: when a photo was taken, where (as exactly as it records, but someone else's home's coordinates, which are personal for now), what kind it is, its camera, which app saved it, its original file's name and size. Nothing in the facts is made of a picture.

What holds the pictures to that:

- **Nothing is kept at rest.** A file of thumbnails in the archive's folder would be one any process of this Mac could open, so there is none: no cache, no index, and no database: the module keeps nothing in the archive's folder (which photos joined which events is the day reconcile's, kept by their ids in `reconcile.sqlite`). A load reads the small pictures Photos itself keeps on the Mac and hands them to the archive's server, which holds them **in memory** until it stops (`server/memory.ts`). After a restart the archive loads them again by itself (below).
- **No original is read or copied.** A photo at full size is fetched live for one look (below) and kept nowhere.
- **Pictures are seen on the archive's own pages** (below), with no approval of their own, and with `no-store`, so no browser keeps one. Each picture answered is kept in the trail of content reads first (`photos-small`, `photos-full`; `npm run archive -- content-log`). A photo looked at in full is kept there by its place in the load and when it was taken, never by its id in Photos.
- **Only the module's Mac app is let into Photos**, never the archive's server, which holds no Full Disk Access; the app opens only for the server (below): it takes a ticket the server made, and nothing else.
- **A load is no read of anyone's content.** Loading keeps nothing in the trail; the looks at pictures do (above).
- **What it offers the other modules.** Three services (`services.ts`). `PhotoLibraryNames` (`server/names.ts`) answers the library's items by their original files' names: when each was taken, its clock and its original's size, from the last load, for every item the library shows (what the page leaves out too: a photo the owner sent an agent himself is his to have timed); the attached photos module times a photo sent without its EXIF by it (its README's "When a photo was taken"). `PhotoPlaces` (`server/places.ts`) answers where his own photographs were taken over a window, facts alone, for the plans module's check. `PhotoPictures` (`server/pictures.ts`) answers a day's photos as facts, which of them are still in his library, a change at each load, and the small pictures of named photos to a reader that names itself, never one of the Hidden album, each read kept in the trail of content reads under that reader first: the day reconcile is its one asker, and hands the pictures to its models on the archive's own machine alone.
- **Nothing stale is handed on.** Memory keeps the last good load when a load fails, for his own page, but neither `PhotoPictures` nor `photos_pictures_content` hands out a picture of it once Photos keeps the archive out (he took its access away in System Settings, so every load fails for that) or once the last load that ended well is older than twice the schedule's 15 minutes, since memory may then show photos he has hidden or deleted since (`server/memory.ts`'s `picturesWithheld`). A load that ends well hands them on again.
- **Agents see them through one door, as his messages are read.** At the agents' MCP door, two reads: `photos_facts`, every key's, each photo's facts over some days (when, where, which camera, a favourite or not, whether hidden; which events it joined is the day reconcile's `reconcile_day`), from which an agent lists to him the fewest exact photos it needs and why; and `photos_pictures_content`, a content read like friend map's `friend_map_messages_content`, offered only to a key granted `content:photos` (`npm run archive -- mcp key grant <agent> content:photos`, or `content` for every module's), which shows exactly the photos he named or approved, by id, with his words as `why`: the small pictures the server holds in memory (at most 288 px), answered as MCP images with no file written, the call kept in the trail of content reads with the key's agent, the ids and his words before it answers. A call naming one of the Hidden album, or a photo the archive did not load, shows nothing. No key holds that grant until he gives one. The module offers no table, no calendar row and no export; `module.test.ts` holds it to that. An agent never reads the library's folder (`server/privacy/agentPaths.ts` refuses a path into it, since every original sits there). A test or a demo shows only painted stand-ins (`fixtures/madeUp.ts`), which are nobody's photographs: the module's part of the public demo (`server/demoRecord.ts`) keeps the made-up library alone, and refuses any folder without its marker.
- **Chat and social saves and screenshots are not loaded** unless `photos.show` says so (below), and the day reconcile never looks at them, nor attaches one: their place and time are not his.

### What this cannot stop

The archive can keep its own hands clean; it cannot fence the Mac. By the captain's choice (18 November 2026) it does not yet guard against a program on the Mac that means harm, for the photos as for the messages.

- **Photos' own files.** The library keeps its thumbnails as plain files in `~/Pictures/Photos Library.photoslibrary`. A program macOS already lets in there (a terminal with Full Disk Access, and so any agent run in it) can read them whatever the archive does. Only macOS's own privacy settings close that: taking Full Disk Access (and Photos) away from the apps agents run in, or running agents somewhere that has no such access. The archive itself no longer needs a terminal let in: its loads go through **Life Archive Photos**, which holds the Photos permission alone.
- **The memory of the archive's server.** The server holds the small pictures of every photo shown in its memory, all the time it runs, since it loads them by itself. A program that can attach to its process can read them there (the third point below).
- **A program that asks as the page does.** Whatever can reach the archive's server (a program of this Mac, a device the tailnet admits) can ask it for a picture as the Photos page does, as it can for a message's media on friend map's page. What keeps agents to their own door (`photos_pictures_content`, which shows only the photos he approved and never a hidden one) is the rule they are given (`AGENTS.md`), and the trail, which keeps every picture answered.
- **Whoever can change the archive's code or its files**, or attach to its server's memory: such a program could stop the server and answer the Mac app in its place on the server's port (and so order a load and take the small pictures it hands over), or run code of its own as the server. The archive's own doors are closed; the Mac's own user is not fenced from the Mac.

## Who may see them

The same as his messages (his word, 18 November 2026: "just make it the same as messages"): the Photos page shows the pictures in any browser that opens the archive, on this Mac or on a device the tailnet admits, with no approval of their own. The server answers them to the archive's own pages and refuses another site's (`fromOwnPage`), as it does for every page. Until then each new browser was approved once with a click on the Mac; that step is gone.

An agent, outside ones included, sees one only once he approves that exact photo, through `photos_pictures_content` alone (above), never one of the Hidden album, each call kept in the trail with the key's agent and his words. What it sees goes into its answer to him alone, and never out of the archive.

## Which photos are shown

Judged by what the library's own database says of an item, never by its picture (`server/rules.ts`). Each is one of the design report's calls:

| Rule | Now | Setting |
| --- | --- | --- |
| Pictures a chat app saved, or Messages shared (P2: sensitive, like the rest of the library) | left out | `show.savedByChat` |
| Pictures a social app saved (P2) | left out | `show.savedBySocial` |
| Screenshots (P3: sensitive, like the rest of the library) | left out | `show.screenshots` |
| What he hid in Photos (sensitive: shown on his own pages, which agents are kept off by their rules and the read trail; no agent's tool answers one) | left out | `show.hidden` |
| Videos, by their first frame | shown | `show.videos` |
| Each photo's colour, the mean of its small picture's pixels (P5: plain arithmetic, no model) | worked out | `colour` |

No faces are read, and no model looks at a picture to choose what is shown (P4, P5): the day reconcile's models on his Mac (SigLIP2 and Gemma) look only at his own photographs of a day it runs over, and no picture goes to the archive's AI. With `colour` off the page has no Colour arrangement and its dots are plain grey.

## Its settings

All optional, in `settings.json`'s `photos`:

```json
{ "photos": { "library": "~/Pictures/Photos Library.photoslibrary", "show": { "screenshots": false }, "colour": true } }
```

## Loading the photos

The archive reads the library's database facts and names as the server starts and every 15 minutes after (`server/autoload.ts`), so `PhotoLibraryNames`, `PhotoPlaces` and `PhotoPictures.missing` are ready at once without reading thumbnails. It reads the small pictures into memory only when something first asks (the Photos page, `photos_facts` / `photos_pictures_content`, or the day reconcile's `PhotoPictures`), and refreshes them every 15 minutes after, so the page never needs a step in a terminal. A load that fails for a while only (the app stopped answering, the launcher was slow) is tried again in 2 minutes; one that fails for a lasting cause, which only the owner puts right (Photos refused in System Settings or its question unanswered, the app not built or built from other code, a library setting it would refuse), waits the normal 15 minutes, so the app is not launched and macOS not asked every 2 minutes while it stands. The Photos page says how it is getting on while no photos are shown: loading (and how far), waiting for an answer on the Mac, or failed, why, what to do and when it tries again; once photos are shown, its note says when new ones are coming in or a load failed.

The archive's server is never let into the Photos library (that would take Full Disk Access, a door to everything). The module's own Mac app, **Life Archive Photos** (below), is: macOS lets it into Photos once its owner allows it, and it reads for the server. A load (`server/loader.ts`), on a ticket of the server's own:

1. the app asks macOS whether it may read Photos; the first time, macOS asks its owner, and the page says so meanwhile;
2. it puts a copy of the library's database (an instant clone, on the Mac's own disk) into a folder of the server's that only the owner can open; the server reads the facts from it (`server/library.ts`) and removes it at once, holding the items' names from then on for the other modules (`server/names.ts`). The library itself is never written to;
3. the server leaves out what the rules leave out, counted and untouched, and asks the app for the small pictures of the rest, a batch at a time, but for the photos it already holds that were neither added nor edited since: their pictures it keeps as they are. The app reads each through PhotoKit as Photos keeps it on the Mac (no bigger than 288 pixels, nothing asked of iCloud) and hands the batch to the server over the Mac's own loopback; the server makes a 32-pixel tile and a small picture of each (`server/thumbs.ts`), in memory;
4. once the last batch is in, the server shows what the load found, unless it is what was shown already, which keeps its photos, version and all.

What is shown stays shown while a load runs, so the page is never blank, and a load takes over what it still shows rather than reading it again, so the memory holds one library, not two. A library of about 15,000 photos takes under a minute the first time and about 160 MB of the server's memory; a load that finds nothing new reads no picture and takes seconds. The server's log has a line for each load that changed something or failed (counts, times and the reason, never a name or a place).

**After a restart of the server the photos are loaded again by itself**, the page saying so until they are in.

```sh
npm run module -- photos status           # what the server holds now, and how its load is getting on (counts, times, errors)
npm run module -- photos helper [test]    # builds the Mac app; `test` has the server try it with no library touched
```

## A photo at full size

A tap on a photo opens its card and asks for it at full size (`GET .../full/<slot>`). PhotoKit, Apple's own door to the library, is the only thing that can serve a photo whose original is in iCloud, so this too is the module's Mac app's work: **Life Archive Photos** (`helper/main.swift`), built at `~/Library/Application Support/LifeArchive/` (outside any checkout, so a pull leaves it and its permission alone). The server launches it for the one look; Photos serves the photo from the Mac when it has it and fetches it from iCloud when it has not; the app hands the picture straight back to the server in one POST, and the server streams it to the page. Nothing is written to disk and nothing is kept.

## The Mac app

Since the app may read every photo once he allows it, it opens only for the archive's server (`server/helper.ts`, `server/tickets.ts`):

- The server launches it with **a ticket and nothing else**. The app asks the server for the ticket's order (`POST .../deliver/<ticket>/claim`: a load, or which photo at full size and how big), which the server gives once, for a ticket it made and still waits on, and the app hands back on the same ticket what the order asked for. A ticket the server did not make, one already claimed, a missing one, anything more on its command line, or a load's order naming anything but a Photos library (by its whole path) and an empty folder only its owner can open, and the app ends before Photos is touched.
- The one file it writes is a load's copy of the library's database, into the folder the order names. It writes no picture anywhere.
- The only address it speaks to is **the archive's server on this Mac** (`http://127.0.0.1:<the port>/…/deliver`), written into its Info.plist as it is built and sealed there by its signature; it follows no redirect. A program that launches it cannot point it anywhere else.
- The server launches only an app built from the source it runs; an older build is refused, saying to rebuild it.

**The first load makes macOS ask once**: "Life Archive Photos" would like to access your Photos. The page says so while macOS waits, and the photos load straight after Allow. The app waits 8 minutes for the answer, and asks again at the next try. Refused, the page says where to allow it (System Settings, Privacy & Security, Photos). Its signature is ad hoc, so macOS knows the app by the hash of what was built: **each rebuild is a new app to macOS, which asks once more** (a change to `helper/main.swift`, its Info.plist, or the archive's port). The server launches only an app built from the source it runs, and until it is rebuilt the page says to run `npm run module -- photos helper`. `npm run module -- photos helper test` has the server launch it to hand over a picture it draws itself, touching no library, and says whether Photos lets it in. macOS only: elsewhere the page says there is no Photos to read.

## Its parts

- `module.ts`: its routes, its services (`services.ts`'s `PhotoLibraryNames`, `PhotoPlaces` and `PhotoPictures`), its two tools for agents (`server/agents.ts`'s `photos_facts` and `photos_pictures_content`), its loading by itself (its `work`), its made-up data for the testing data, its lines of the privacy policy, and that nothing of its folder goes to the NAS.
- `services.ts`: the services it offers; it asks for none.
- `viewer.tsx`: the Photos aspect and its view, the Cloud (`viewer/PhotosSection.tsx`; the drawing `viewer/cloud.ts`, plain WebGL; where each particle goes `viewer/layouts.ts`; the globe's dots `viewer/globe.ts`, from its land `viewer/land.ts` (a bit a square degree from Natural Earth's public-domain land) and its coasts and borders `viewer/outlines.ts` (Natural Earth's public-domain 1:110m countries, written by `tools/makeOutlines.ts`); its look `viewer/photos.css`). Which photos an event holds is the day reconcile's (modules/reconcile/).
- `wire.ts`: the routes' addresses and the shapes both halves share.
- `server/`: the rules (`rules.ts`), the library's reader (`library.ts`), its items by name, its places and its pictures for the other modules (`names.ts`, `places.ts`, `pictures.ts`), the pictures' arithmetic (`thumbs.ts`), the memory (`memory.ts`), the routes (`http.ts`), a load (`loader.ts`) and its schedule (`autoload.ts`), the Mac app's tickets (`tickets.ts`) and its build and launch (`helper.ts`), and the privacy lines (`privacy.ts`).
- `fixtures/madeUp.ts`: the made-up library, painted; `fixtures/madeUpDay.ts`: its made-up day (yesterday's), which the day reconcile's testing data runs over. `npm run testing-data` leaves a marker (`modules/photos/made-up.json` in the testing folder) and the server paints that many as it starts over that folder.
- `testing/library.ts`: a made-up Photos library on disk, for the tests of the reader and the loader; `testing/helper.ts`: a stand-in for the Mac app over it, which speaks to the server as the app does.

## What is not here yet

A Life arrangement (photos gathered round the archive's own records: hangouts, workouts, journal days) and a closer map with streets.
