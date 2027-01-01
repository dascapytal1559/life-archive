# Modules

Written from each module's own manifest (its `package.json`'s `lifeArchive`) by `npm run docs`; change the manifest, never this file.

A life archive is the base alone until its owner adds to it: nothing else is on by default. People clone it to log their life, and when they want to track something particular they ask their agent to add the module for it. This is every module this repository makes: what each tracks, when to suggest it and what it needs.

**For agents.** When the person wants to keep something the base does not, find the module whose "suggest it when" fits, offer it, and say what it needs. Modules are trusted code that runs on their machine, so first show the person its README (what it holds, what it needs), and add it only when they agree: `npm run modules -- on <id>` in the archive's checkout, which switches it on (it writes its switch into the archive's `settings.json`); then restart the archive's server and set it up as its README says. The agents' door (`start_here`) suggests modules and never adds one. A module of another repository is kept in a folder of its own and named in `LIFE_ARCHIVE_MODULES_BESIDE` (docs/writing-a-module.md). `npm run modules -- list` lists which are on in this archive, and `npm run modules -- check` says whether each would run on it. An unfinished module works for its maker's own setup but is not ready for anyone: offer it only when asked for that exactly, and say it is unfinished.

## The base

On in every archive:

- **Events** (the core): the calendar every part writes into, by day, week, month and year, one table for each kind of event, and the status of every source.
- **Logbook** (`logbook`): One-off things they did or that happened to them that no module keeps (a flight, a dentist's appointment, a note on a day), added on the Events page or by their agents, each on the Events calendar.

## Ready to add

### Friend Map (`friend-map`)

- **Tracks:** Their messages, calls and hangouts from their chat apps (Messenger, Instagram, WhatsApp, iMessage, Telegram, Signal, Discord, X, WeChat and the phone), everyone in them as people they name, tag and join, and a map of who they are close to.
- **Suggest it when they want to:** track their messages and social life; see who they are close to and who they have lost touch with; keep their chats from every app in one place; log a hangout or a call with someone
- **Needs:** an export of their data from each chat app they want in; a Mac, for iMessage, the phone's calls and WhatsApp's calls (the exports work anywhere)
- **Code:** this repository, [`modules/friend-map/`](modules/friend-map/) (its README says how to set it up)

### Rituals (`rituals`)

- **Tracks:** Daily habits you choose and weekly targets, ticked each day on its own page and shown there as rows of dots.
- **Suggest it when they want to:** keep a habit; track a daily routine; meet weekly targets
- **Needs:** nothing: you add the habits you want to keep, and tick them on the page or ask your agent to
- **Code:** this repository, [`modules/rituals/`](modules/rituals/) (its README says how to set it up)

## Unfinished

Off, and not ready for anyone yet.

### AI usage (`ai-usage`)

- **Tracks:** Their conversations with AI agents on this computer (Claude Code, Codex, Grok and Pi), as an index of sessions, prompts and replies, never their words, with how much they use: tokens and cost by day, provider, kind of work, device and process, and how close each account came to its limits.
- **Suggest it when they want to:** see how much they use AI; keep their conversations with AI agents; see what their agents did each day
- **Needs:** Claude Code, Codex, Grok or Pi on this computer; T3 Code, for the usage records and the limits (it works without)
- **Code:** this repository, [`modules/ai-usage/`](modules/ai-usage/) (its README says how to set it up)

### Attached links (`entry-links`)

- **Tracks:** Links attached to their days and to anything on their calendar (the video they watched, the article they read, a place's page), each with their own words for it, sent through their agents.
- **Suggest it when they want to:** attach a link to a day or to something logged; keep the link of a video watched or an article read with the entry
- **Needs:** an agent with a key that may write to it (write:entry-links)
- **Code:** this repository, [`modules/entry-links/`](modules/entry-links/) (its README says how to set it up)

### Attached photos (`entry-photos`)

- **Tracks:** Photos attached to their days and to anything on their calendar (a meal on the journal's day, a run, a hangout), each the original file at full quality, sent through their agents.
- **Suggest it when they want to:** attach photos to a day or a journal entry; keep the photos of a run, a meal or a day out with what they logged
- **Needs:** an agent with a key that may write to it (write:entry-photos)
- **Code:** this repository, [`modules/entry-photos/`](modules/entry-photos/) (its README says how to set it up)

### Fitness (`exercise`)

- **Tracks:** Every workout from Polar and Garmin, one activity each, as a training log with heart-rate zones, splits and routes on a map.
- **Suggest it when they want to:** track their workouts; see their runs and rides on a map; follow their training and heart-rate zones
- **Needs:** a Polar or Garmin account, or Polar's account export
- **Code:** this repository, [`modules/exercise/`](modules/exercise/) (its README says how to set it up)

### Folder history (`folder-history`)

- **Tracks:** A private git history of folders the archive does not own, such as a shared Google Drive folder, recorded as each one changes.
- **Suggest it when they want to:** keep every version of a shared folder; see what changed in a Google Drive folder, and when
- **Needs:** a folder on this computer to follow (a synced Drive folder, say), named in its settings
- **Code:** this repository, [`modules/folder-history/`](modules/folder-history/) (its README says how to set it up)

### Gift Cards (`gift-cards`)

- **Tracks:** Gift cards and vouchers kept in a vault you serve on your own network, shown in the console: the active ones, the used and expired ones and every spend. The archive keeps none of them.
- **Suggest it when they want to:** see their household's gift cards and balances inside the life archive
- **Needs:** the included vault running on your network, its address in GIFT_CARDS_URL (.env.local)
- **Code:** this repository, [`modules/gift-cards/`](modules/gift-cards/) (its README says how to set it up)

### Medical record (`health`)

- **Tracks:** Blood tests, screens, scans and physical assessments, each result judged against one stated reference range, with immunisations and medicines.
- **Suggest it when they want to:** keep their blood test results; see which health results are out of range; keep a medical record
- **Needs:** their lab reports as PDFs (it reads Everlab's and QML's); swift on a Mac, or pdftotext on Linux, to read them
- **Code:** this repository, [`modules/health/`](modules/health/) (its README says how to set it up)

### Inspirations (`inspirations`)

- **Tracks:** Links, posts, videos and pictures they save for the ideas in them, each with its caption and tags, saved from a phone's share sheet, an agent or the terminal.
- **Suggest it when they want to:** save things that inspire them; keep links and posts for later, tagged by what they are about
- **Needs:** nothing more
- **Code:** this repository, [`modules/inspirations/`](modules/inspirations/) (its README says how to set it up)

### Inventory (`inventory`)

- **Tracks:** The things they own, want or once had (their car, their pans, their rice cooker), with brand, model and their own words about each, and their taste in how they buy, for their agents to read before recommending anything; on its page, each thing a tile with its picture.
- **Suggest it when they want to:** keep a shopping profile, or what they already own, so recommendations fit; tell their agent what they own or how they like to buy things; see the things they own, their car first, each with its picture
- **Needs:** an agent with a key that may write to it (write:inventory)
- **Code:** this repository, [`modules/inventory/`](modules/inventory/) (its README says how to set it up)

### Journal (`journal`)

- **Tracks:** Their journals, notes and drafts in an Obsidian vault, and their voice memos transcribed into it overnight.
- **Suggest it when they want to:** keep a journal; turn voice memos into journal entries
- **Needs:** an Obsidian vault; a Mac with Voice Memos, for the transcriptions
- **Code:** this repository, [`modules/journal/`](modules/journal/) (its README says how to set it up)

### Location (`location-history`)

- **Tracks:** Where they were, as Google Maps' Timeline inferred it from their iPhone: the places they visited and the trips between, with Google's path points, a day at a time on a map; and, as a layer of its own, what their own iPhone recorder sends all day.
- **Suggest it when they want to:** see where they were on a given day; keep their Google Maps Timeline; check their trips and visits on a map
- **Needs:** Google Maps' Timeline on their iPhone, exported from the app now and then; for the recorder's layer, the recorder app on their iPhone, reaching the archive over their tailnet (docs/recorder-contract.md); the Fitness module, for the map under the days (without it they are drawn on a plain ground) and for the modes of the recorder's trips its workouts cover
- **Code:** this repository, [`modules/location-history/`](modules/location-history/) (its README says how to set it up)

### Media (`media`)

- **Tracks:** Films they watched and books they read or listened to, each looked up with its poster or cover, with a Letterboxd diary, Audible's listening and what an Audiobookshelf server played as copies.
- **Suggest it when they want to:** log the films they watch; keep track of the books they read or listen to; bring in their Letterboxd diary or Audible history; record what they listen to on their Audiobookshelf server
- **Needs:** nothing more
- **Code:** this repository, [`modules/media/`](modules/media/) (its README says how to set it up)

### Photos (`photos`)

- **Tracks:** Their Photos library as a cloud of particles, one a photo, laid out by year, on a globe or by colour; it links to the library and copies nothing. The day reconcile's two models on their Mac join a day's photos to the meals they described.
- **Suggest it when they want to:** see their photos by year or on a globe; browse their whole photo library at once
- **Needs:** a Mac with a Photos library
- **Code:** this repository, [`modules/photos/`](modules/photos/) (its README says how to set it up)

### Places (`places`)

- **Tracks:** Where each thing on their calendar happened, from one place book of theirs: a meal, a coffee, a hangout, each with its place's name, suburb, pin and an Open in Google Maps link, set only when they say.
- **Suggest it when they want to:** say where something happened, or keep the place of a meal, a coffee or a hangout; open a place of something logged in Google Maps
- **Needs:** an agent with a key that may write to it (write:places), or a desk to set places on the page; a region in settings.json's places.regions, and `npm run module -- places overture` to keep Overture's open places list on the machine
- **Code:** this repository, [`modules/places/`](modules/places/) (its README says how to set it up)

### Plans (`plans`)

- **Tracks:** The events on their Google calendars, kept as plans, and which of them their location history and photographs say likely happened; their agents add events to their calendars.
- **Suggest it when they want to:** see their calendar beside what they did; know which plans they actually went to
- **Needs:** a Google account, and a Google Cloud OAuth client of their own with the Calendar API on (free; its README says how); a Mac, for the sign-in kept in the Keychain; the location history module, for a plan to be checked against where they were
- **Code:** this repository, [`modules/plans/`](modules/plans/) (its README says how to set it up)

### Purchases (`purchases`)

- **Tracks:** What their agent bought for them with their approval on Link: the shop, what, the total, the order and its delivery, each placed order on their calendar.
- **Suggest it when they want to:** let an agent buy things for them, each with their approval; keep a record of what their agent ordered, from where and for how much
- **Needs:** a Link account (link.com) whose wallet can pay for agents, connected with `npm run module -- purchases connect`; a ceiling a purchase in settings.json's purchases; the export browser (Chrome Beta, the archive's own), where their agent fills checkouts; an agent with a key that may write to it (write:purchases)
- **Code:** this repository, [`modules/purchases/`](modules/purchases/) (its README says how to set it up)

### Rankings (`rankings`)

- **Tracks:** Tier lists, a board each (fish, films): their ranking of each item from S to E beside the rankings of the people they asked, side by side.
- **Suggest it when they want to:** make a tier list of something and compare it with a friend's; keep their rankings of foods, films or anything else
- **Needs:** nothing: a board is made and ranked with `npm run archive -- rankings`, and ranked on the Rankings page on a desk
- **Code:** this repository, [`modules/rankings/`](modules/rankings/) (its README says how to set it up)

### Reconcile (`reconcile`)

- **Tracks:** Each day's events worked out from their photos, journal, logged entries, workouts, plans, location and sleep, with the evidence behind each, and what disagrees asked of them.
- **Suggest it when they want to:** have their photos joined to the meals and events they show; have their journal's meals and plans filed by themselves
- **Needs:** an AI model named for the archive (LIFE_ARCHIVE_MODEL), which reads their journal; it never sees a photo; SigLIP2 and Gemma 4 12B with llama.cpp on the machine itself (PHOTO_LOOK_PYTHON, PHOTO_LOOK_SIGLIP, PHOTO_LOOK_MODEL, LLAMA_CPP_HOME), which look at their photos; without them a day runs and leaves its photos unjoined; the journal, logbook and photos modules, for the most of it; each other module it reads (exercise, plans, sleep) adds to a day
- **Code:** this repository, [`modules/reconcile/`](modules/reconcile/) (its README says how to set it up)

### Sleep (`sleep`)

- **Tracks:** Every night a sleep tracker recorded: when they went to bed, fell asleep, woke and got up, the stages, heart rate, HRV and breathing, night by night and over weeks and months.
- **Suggest it when they want to:** keep their sleep tracker's nights; see when they went to bed and woke; see how their sleep has changed over the months
- **Needs:** Eight Sleep's connector added in ChatGPT, with the Codex CLI signed in to the same account, for last night's sleep each morning; Eight Sleep's data export, asked for in the Eight Sleep app now and then, for every reading of heart rate and HRV, the temperatures and the older nights
- **Code:** this repository, [`modules/sleep/`](modules/sleep/) (its README says how to set it up)
