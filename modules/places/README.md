# Places

Where each thing on the owner's calendar happened: its **Where**. A meal, a coffee, a hangout, a plan, a logbook entry
or a workout can each have one place, from one place book of his: the place's name, its suburb, its pin, and an
"Open in Google Maps" link to that exact place.

The captain, when he asked for it (12 December 2026): "build a [Where] field. But, Default to empty. Only places with
explicit locations only". And of Google's paid place search: "No".

It is unfinished, so off in a new archive (`"modules": {"places": true}` in `settings.json` switches it on, or
`"pages": "all"`).

## Empty until he says

Nothing fills a Where by itself: not his location history, not his Timeline's stops, not a guess from where he was.
A place is set only when it is explicit:

- **he names it**, by hand in an entry's drawer at a desk, or by telling an agent ("we ate at Lantern Noodle Bar");
- **the entry's own record states it**, as a calendar event's location does (an agent sets it with `said_by: record`).

A lookup only turns a name he gave into a place (`server/find.ts`). His place book is asked first, then the open
places list kept on his Mac. Exactly one place of that name is a match; several of that name are told back for him to
choose between, never picked between (there are nine places within 60 metres of one restaurant); none is none. Words
after a comma say where it is ("Lantern Noodle Bar, Sample Street", "Corner Cafe, Otherville"), and only places whose
suburb, street address or postcode hold them are named then. Places whose names merely hold his words are listed
apart, to ask him about.

## What is at a spot

The module also tells another module what the open list has at a spot: the location history asks it to name the stops of
his walks (`PlacesAround`, `services.ts`; the rule is `server/around.ts`). It gives two answers:

- **The one place there**, for a name with nobody asked, or nothing:
  - A market, mall or other building shared by many, when at least three of the places around write its name in their
    own address and more than half of those at the spot are in it. So a stop among a market's stalls is the market.
  - Otherwise the only place within 25 m, if it is one a person stops at (a cafe, a shop, a museum). Two or more are none.
- **What is around**, for him to pick from: up to a dozen places within 100 m, such a building first, then the nearest.

A name found this way is the stop's alone. It sets no Where and adds nothing to his place book.

## What words name near a spot

The plans module asks it which place some words of a plan name near where he was (`PlacesByName`, `services.ts`; the rule
is `server/byName.ts`). A street holds a shop or service for nearly any word, so words name a place only when:

- they are its whole name, accents, apostrophes and case aside ("Rileys Mill Bar" is "Riley's Mill Bar"); or
- its name holds them in order, and they are no street ("Mill Street" is not "Mill Street Dental") and no word for what
  the place is ("dentist" names none). A word by itself names only a place whose name begins with it ("Lampworks" is
  "Lampworks Studio", not "The Old Lampworks").

A suburb's or town's name is no place here. Nothing leaves the Mac, and nothing is kept.

## Google: the link, never the data

Google's terms let its id for a place be kept for good, and the id opens the exact place in Google Maps; they forbid
keeping its coordinates past 30 days and showing its place data on a map that is not Google's. So:

- a place keeps **Google's id** alone, from his own data (his Timeline's visits carry one) or from a Google Maps address
  he pastes that holds one (`query_place_id=`, `place_id:`; `server/google.ts`), and its link opens that exact place;
  without one, the link searches Google Maps for its name and suburb;
- its **name, address and pin** come from his own words, his own records, or the open places list; never from Google;
- the archive asks Google nothing: no key, no card, no API call of any kind.

## The open places list

[Overture Maps](https://overturemaps.org/)' places (put together by Meta, Microsoft, Amazon and others; CDLA
Permissive 2.0), for his regions, kept in `modules/places/overture.sqlite` of the archive's folder and looked up there
alone, so nothing of where he goes leaves the Mac. `npm run module -- places overture` downloads it (`server/download.ts`):
it lists Overture's latest release in its public bucket on Amazon's S3 (no account or key), and fetches only the parts
of its files whose box crosses one of his regions, by byte range (all of greater Melbourne, about 235,000 places, took
23 seconds, and is kept in some 80 MB with its word index). Run it again for a newer release; the copy is replaced in one step, and a download that
fails leaves the one before. It is the world's list, not his, so the NAS backup leaves it out.

When a place of the list is first used, it is copied into his place book, which keeps it for good whatever later
releases say.

## Its settings

`settings.json`'s `places` (docs/settings.md's "A module's own settings"):

| Key | What | Default |
|---|---|---|
| `regions` | The regions whose places the open list holds, by id: `{"name", "bbox"}`, the box `[west, south, east, north]` in degrees, as the exercise module's maps' regions are written. | none |

```json
{ "places": { "regions": { "home": { "name": "Sampletown", "bbox": [10.3, 50.3, 10.7, 50.7] } } } }
```

## Its command

- `npm run module -- places overture [<region> ...] [--release <release>]`: downloads the open list for his regions
  (those named, else all), Overture's latest release unless one is named.
- `npm run module -- places status`: the list kept (its release, regions, places, when), and how many places his book
  holds and how many entries have a Where.

## Setting places (agents)

An agent whose key is granted `write:places` (`npm run archive -- mcp key grant <agent> write:places`):

- `places_find` with his words: `one`, `several` (ask him which) or `none`, and `like`;
- `places_set` on an entry (`entry`, as `calendar_day` gives it): the place from his book (`book`), the open list
  (`overture`), or a `new` one he names (its pin only from his own words or records, saying where it came from), with
  `said_by` (him, or the record), his `words` verbatim, and `google` (Google's id, or a Google Maps address holding it);
- `places_remove`: the undo; the place stays in his book;
- `places_list` (a day's or an entry's) and `places_book` (every place) to read them.

`calendar_day` says each row's `where` once it has one.

## How the owner sees it

In an entry's drawer, under its fields: the place's name, suburb and street, who said so (with his words), and "Open in
Google Maps", which opens in the browser outside the archive, with no referrer. At a desk, **Set where** (or **Change**)
opens a field: he types the place and picks it from what his words find, or keeps his words as a new place (its name
before the first comma, its suburb after it, as the button says); **Clear** takes it off. On a phone, and in the demo, it is read only.

## Where it is kept

`modules/places/places.sqlite` of the archive's folder: his place book (`place`: name, suburb, street address, pin and
where the pin came from, what it is, Google's id, Overture's id) and each entry's place (`entry_place`: the entry's key
in the calendar, its place, who said so, his words, its day, when and by whom). An entry is kept by its key in the
calendar, as the attached photos and links are, so a rebuild of the calendar keeps it.

An entry erased for good takes its place with it, by the captain's rule of 18 November 2026 that an erased entry leaves
only a trace that it was (the logbook's README, "Erasing"): as any module erases one (the calendar's `forget`), its row
of `entry_place`, his words among it, is deleted with SQLite's `secure_delete` on and the WAL checkpointed (the SDK's
`rowsErased`, `server/store.ts`'s `forget`), and the core takes its copy out of the calendar. So a later entry given the
same key, a film logged under the number an erased one freed, starts with no place. The place itself stays in his book.
An entry erased while the module is off or broken keeps its row, as nothing tells the module of it.

Each place set is copied into the calendar (`calendar.sqlite`'s `event_where`, through the SDK's `ModuleCalendar`
`setWhere`), and the whole copy is made again from the book as the server starts, so every reader of the calendar
(today `calendar_day`) says an entry's Where alike. A place at someone else's home keeps its pin out of that copy.

## Privacy

Open, as the policy says of places short of a street address (`server/privacy.ts`, written into `docs/privacy.md`): a
place's name, suburb and pin, and which entry happened there. A street address is personal, and so is a place at
someone else's home. His words for where something was are his own writing, held back from anything public.

## Not yet

- A Where column in the Events tables, and a Map view of events (the proposal's third step).
- The plans' places: the plans module still keeps its own taught places; moving them into this book is the proposal's
  "Worth fixing along the way".
- A small map in the drawer.

## Its files

- `module.ts`: what it declares to the core.
- `wire.ts`: its routes, the shapes both halves share, and the Google Maps link.
- `settings.ts`, `cli.ts`: its settings and command.
- `server/store.ts`: its database: the place book and each entry's place.
- `server/where.ts`: setting and clearing an entry's Where, and its copy into the calendar.
- `server/find.ts`, `server/names.ts`: what his words find.
- `services.ts`, `server/around.ts`, `server/byName.ts`: what the open list has at a spot, and what words name near one,
  the services other modules ask.
- `server/overture.ts`, `server/download.ts`: the open list kept on the Mac, and its download.
- `server/google.ts`: Google's id for a place, from itself or a Google Maps address.
- `server/agents.ts`, `server/http.ts`: its tools at the door, and its routes for the archive's pages.
- `server/privacy.ts`: its lines of the privacy policy.
- `server/demoRecord.ts`, `demo.ts`: its part of the static demo.
- `fixtures/places.ts`: made-up places in the made-up town of Sampletown.
- `viewer.tsx`, `viewer/Where.tsx`, `viewer/where.css`: its page half, in an entry's drawer.
