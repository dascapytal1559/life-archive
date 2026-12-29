# Attached photos

Photos attached to the owner's days and to anything on their calendar: a breakfast and a dinner on the journal's day, the
photos of a run, a hangout, a habit done, a logbook entry. The owner sends them to an agent (on their phone, in a chat
with it), and the agent attaches them through the archive's MCP door. Each is kept whole, at its full quality: the file
as it came, byte for byte, with its name, the owner's words for it (its caption: "breakfast"), its type, its size, when
it was taken (below) and when it was attached. The owner sees them, each with its caption, under the day on the Journal page and on the Events calendar's day, and in an entry's drawer.

It is unfinished, so off in a new archive (`"modules": {"entry-photos": true}` in `settings.json` switches it on, or
`"pages": "all"`).

## Attaching photos (agents)

An agent whose key is granted `write:entry-photos` (`npm run archive -- mcp key grant <agent> write:entry-photos`)
calls `entry_photos_attach` with:

- **what they are attached to**, one of two: `day`, a day of the owner's (his journal's day, 06:00 to 06:00), or `entry`,
  one entry of the calendar by its key, exactly as `calendar_day` gives it for each row (`{ "module": "logbook",
  "origin": "logbook", "native_id": "entry/7" }`);
- **the photos**, each `path`, the file on the archive's computer (an agent on this Mac holding the file the owner sent
  it), or `data`, its bytes in base64 with its `name` (an agent anywhere else). The door takes a call of up to 64 MiB.
  Each may carry its `caption`, the owner's own words for that photo, kept verbatim (only the whitespace around them
  taken off, at most 2000 characters), and its `name`, the file name the owner sent it under, which takes the place of
  the path's own when the file the agent holds goes by another (a chat app's own name for it).

```json
{ "day": "2026-11-20", "photos": [
  { "path": "~/agent/inbox/71e6…jpg", "name": "IMG_0412.jpg", "caption": "breakfast" },
  { "path": "~/agent/inbox/0350…jpg", "name": "IMG_0418.jpg", "caption": "dinner" }
] }
```

The same photo attached again to the same day or entry is the same one (`replayed`), and takes the caption given with
it, unless it has one and another agent sent it too: then its caption stays. A photo he sent to more than one agent,
each attaching it, is one photo, shown back to each of them (every agent that attached it is kept). `entry_photos_caption` sets or changes the caption of photos already attached, by number
(`{ "photos": [{ "photo": 1, "caption": "breakfast" }] }`; a caption is never empty), and `entry_photos_caption_remove`
takes their captions away (`{ "photos": [1] }`); each answers the captions they had as its undo.

Something not logged yet is logged first (`journal_save`, `logbook_add`, `rituals_write`...), then its photos attached
to its day or its entry. The answer is each photo's number and facts; `entry_photos_list` lists a day's or an entry's;
`entry_photos_remove` takes photos out for good, on the owner's word (the undo of an attach made in error).

## When a photo was taken

As the file says, from its EXIF; and for a file that says nothing, as his Photos library's own record of it says. A
chat app's upload strips a photo's EXIF, so the dinner photo he sends an agent from his phone comes with no time of its
own, but keeps its name (IMG_0412.jpg; Photos keeps it as IMG_0412.HEIC). The photos module offers the library's items
by their original files' names, facts alone (`PhotoLibraryNames`, `services.ts`; the photos module's `server/names.ts`),
and a photo with no time of its own takes the time of the one item of its name (any extension, any case) that is either
exactly its size or, failing that and when its name carries a camera's counter or a timestamp (four digits or more in
a row; never an app's `image.jpg`), was taken in the week before it was attached (up to five minutes after, for the
phone's clock and the Mac's): an iPhone names its photos IMG_0001 to IMG_9999 and comes round again, so the name alone
is no match, and an IMG_0412 of years before is never taken for this week's. When what is left disagrees on the time
(another device's IMG_0412 of the same week), or nothing is left, it keeps no time (`server/libraryTime.ts`). The time
is written at the photo's own clock when the library kept one (`2026-03-17T19:20:05+09:00`), and every photo says where
its time came from (`taken_from`: `exif` or `photos`), its page too ("from Photos").

A photo is looked for as it is attached, and again each time a load of the library changes its names (every 15 minutes
while the server runs, and as it starts): so one attached before his phone's photo reached the Mac's library is timed
once it does, and those attached before this rule were timed by the same pass. A time once given is never changed.
With the photos module off there is no library to ask, and such a photo keeps no time. Nothing of a picture is read
for it, and nothing is copied from the library.

What it refuses, attaching nothing: a file that is no picture (read by its first bytes: JPEG, PNG, GIF, WebP, HEIC,
HEIF, AVIF, TIFF), one over 48 MB, more than 20 in a call or more than 192 MB in a call together (refused before any
file is read), a path into a place of the sensitive tier (the archive's own folder, a Photos library, his camera roll, the Mac's messages, the iPhone
backup or the bridge rig's data, with the same words whether a file is there or not), an entry the calendar does not
hold, a day's summary in place of an entry, and a day still to come.

## Where they are kept

`modules/entry-photos/` of the archive's folder: the originals under `photos/<day>/`, each named by its bytes' SHA-256
(`photos/2026-11-20/<sha256>.jpg`, mode 0600, written once and never replaced), a folder a day as the journal keeps its
recordings under its vault's `Journals/assets/<day>/`; and their records in `entry-photos.sqlite`. Not in the vault: the
vault may live in iCloud Drive, which keeps some of its files only in the cloud, and here the NAS backup takes the
module's folder whole, every photo with its record, the database as a checked copy. A photo attached to an entry is kept by the entry's key in the calendar, which stays the row's however the
calendar is built again; where the entry is now (its day) is read from the calendar each time, so an entry moved to
another day takes its photos with it, and the photos of an entry no longer on the calendar stay on the day it was on when
they were attached, so they can still be found and removed. The module pushes nothing into the calendar.

An entry erased for good takes its photos with it (`module.ts`'s `rowsErased`, `server/store.ts`'s `entriesErased`), by
the owner's answer of 22 December 2026 and his rule that an erased entry leaves only a trace: each record goes, his
caption among it, overwritten and the WAL checkpointed, and each file no other photo holds (the same photo attached to
its day as well keeps the file). What goes is the archive's copy alone: the photo on his phone and in his Photos library,
the inventory's copy of one given to an item, and the NAS backup's older copies stay. A source may give the key to a
later entry (media gives an erased film's number to the next one logged), which so starts with none. An entry erased
while the module is off or broken is not told to it, so its photos stay under its key. A photo marked with when its
entry was erased (`entry_erased_at`), as erases kept it for some hours on 22 December 2026 in place of the delete, goes by that key no longer.

## Privacy: the pictures are personal

They are the photos the owner sent his agents: by his word of 4 December 2026 a photo that reaches the archive any other
way than his camera roll is not sensitive ("we can reword the photos part of the privacy to just be my camera role"),
and his camera roll's pictures are (his word of 7 December 2026; the photos module's README). These are not his camera
roll's: a photo he sent an agent may be shown back to it, and to no other agent (he sent it for that use, and his
privacy policy takes an approval for one use as none for any other: his answer of 8 December 2026). A picture may show
him or someone in his life, so it is personal, and nothing public holds one (`server/privacy.ts`, written into
`docs/privacy.md`). Until his word of 4 December 2026 they were sensitive, as the choice made as they came (21 November 2026).

- **Agents attach them, read their facts and see them again.** `entry_photos_read` answers the agent he sent them to a smaller
  version of each photo asked for by number (a photo another agent attached is refused, and nothing is shown) (640 px on its longer side, or 1600 px to read words in it; a JPEG made for the answer and
  kept nowhere), as an image beside its facts, each look kept in the trail of content reads (`entry-photos-read`) as a
  record; the call log keeps a write by its op, never a file's name or a caption.
- **The archive's own pages show them**: to the archive's own pages alone (another site's page is refused, and so is a
  request that does not say, by its `Sec-Fetch-Site`, that it comes from the archive's own page), each picture kept in
  the trail of content reads as it is answered (`entry-photos-small`, `entry-photos-full`), with `no-store` so no
  browser keeps one. The smaller version the page shows in a row is made in memory for that one answer (sharp) and kept
  nowhere.
- **The inventory keeps one when the agent he sent it to gives it to an item as its picture** (`inventory_picture`
  with `attached_photo`, a key granted `write:inventory`): the module hands the original over byte for byte through its
  service (`AttachedPhotoFiles`, `services.ts`, `server/originals.ts`), to that agent alone, since a picture he sends an
  agent himself is shown back to that agent and to no other (another agent's ask is refused, saying so); its read is
  kept in the trail of content reads as the agent's first (`entry-photos-full`, with the item it is for).
- **Facts are open to public**: the name, the caption (the owner's words), type, size, when taken and where that came from, when and by whom attached, and what it is attached to.

### What this cannot stop

As for the photos module: the archive keeps its own doors closed, not the Mac's. A program the Mac lets read the
archive's folder can read the originals there; one that can reach the server can ask for a picture as the page does
(and say it is the page: `Sec-Fetch-Site` is a browser's word, which a program can forge), and the trail keeps it when
it does.

## A HEIC

sharp's own build has no HEVC decoder, so a HEIC (an iPhone's own format) has no smaller version: the page shows its
original, which Safari draws; a browser that cannot shows its name, and the viewer offers the original to save. The
original is kept as it came either way.

## Its files

- `module.ts`: what it declares to the core, its work (timing the photos with no time as the library's names change) among it.
- `wire.ts`: its routes and the shapes both halves share.
- `server/store.ts`: its database and the originals: attach, caption, list, remove, delete an erased entry's; where an entry is now.
- `server/intake.ts`: a photo as an agent hands it over (a path or base64, its name and caption), and what is refused.
- `server/picture.ts`: a file's kind by its first bytes, and when its EXIF says it was taken.
- `server/libraryTime.ts`: when a photo whose file says nothing was taken, from Photos' record of it; `services.ts`:
  its copy of the photos module's service it asks for that, and the service it offers (`AttachedPhotoFiles`,
  `server/originals.ts`: a photo's original by its number, which the inventory keeps as an item's picture).
- `server/agents.ts`: its four tools at the door.
- `server/http.ts`: its routes for the archive's pages.
- `server/privacy.ts`: its lines of the privacy policy.
- `fixtures/photos.ts`: made-up pictures (a plate on a table, drawn) for the testing data and the tests.
- `viewer.tsx`, `viewer/AttachedPhotos.tsx`, `viewer/photos.css`: its page half, drawn beside an entry and a day
  (`sdk/viewer.ts`'s `alongside`).
