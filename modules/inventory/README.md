# Inventory

The things the owner owns, wants or once had, how the things they own work together, and their taste, in their own
words: their car, their kitchen pans, their rice cooker, the knife they are after, their desk (the laptop on its dock,
the screen and speakers on the dock, the keyboard, mouse and microphone), and how they like to buy ("splurge on things
I touch every day"). Their agent files what they tell it through the archive's MCP door, and reads it all back before
recommending them anything, so a recommendation fits what they already have and how they buy. The one thing they set
by hand is where a thing stands on its setup's desk, by dragging it there on the Inventory page (Arrange). Nothing here
recommends or looks anything up: the inventory is only what they told.

The Inventory page has two tabs, Setups first. Setups shows each setup in the order they gave: one they asked to be
arranged (their desk) as its desk seen from their chair, each thing where it stands, nearer ones lower and larger; any
other as a list of tiles, in the order they gave its things; then Miscellaneous, everything they have that is in no
setup; and last, under a line that sets it apart, the Wish list, everything they want. Things shows each thing as a
tile: its picture, whole on a light ground, its name under it; a thing with no picture yet has a tile waiting for one. What plugs into what is kept but not shown on the desk for now (see "The Inventory page"). The Events page's Tables lists the same items as the Inventory table, read-only.

It is unfinished, so off in a new archive (`"modules": {"inventory": true}` in `settings.json` switches it on, or
`"pages": "all"`). It runs inside a life archive, never on its own. It was called Gear until 30 November 2026, and Kit
before 26 November ("Its name before", below).

## What it keeps

- **An item**: what it is in a few plain words (`what`: "rice cooker", "frying pan", "car"), its `brand` and `model` when
  they say them, the `domain` it belongs to (a short free word, lower-case: kitchen, car, tech, outdoors, home,
  apparel; no fixed list, and agents reuse the domains already kept), whether they still have it (`status`: `owned`,
  `wanted` or `gone`), when they first told it and when they told its status as it is now.
- **Whose it is**, when they say it is one person's alone (`owner`): someone else's by their name (a partner's car), or
  `me` for the owner's own. Most items name nobody, and nothing requires it: one that names nobody is theirs, or owned
  together. Someone else's item is never counted among theirs: `inventory_profile` answers it apart (`others`), and the
  Inventory page lists it under "Someone else's".
- **What they said of it**, verbatim, each saying with when they told it. More words later are another saying beside the
  earlier ones ("sold it, too thirsty"); nothing they said is ever rewritten.
- **Their taste notes**: how they buy or what they like, each verbatim with when told, a small list of its own beside
  the items.
- **A setup**: things they own that work together, under a short lower-case name (`desk`), kept on each of its items:
  the setup it is in (`setup`), the item it plugs into there (`into`; the one at the top, their laptop, plugs into
  nothing) and by what cable or link (`via`: "Thunderbolt 4", "USB", "Bluetooth"), and where it stands on the desk
  (`at`: a place for each of it, a pair of speakers two, at most four). A place is shares of the desk seen from their
  chair: `across` from its left edge to the middle of the thing's foot and `back` from its back edge to that foot (0 to
  1 each), the thing's width (`wide`), how high a raised thing stands (`up`, a screen on its stand) and, for a thing with
  no picture yet, its shape (`tall`, its height against its width). A setup is the items that name it, and their words
  of a setup as a whole are a saying of their own (`said.setup`). Each thing keeps its place among its setup's things
  (`item.setup_rank`, from 1) as `inventory_setup` was given them, the order a list draws them in; a thing filed into a
  setup another way has none and comes after, by number. How it is drawn is a row of `setup_look`, kept only
  for a setup drawn otherwise than plain: its `view`, `arranged` (as a desk, with places) or `list` (tiles, every setup's
  unless they say otherwise); its place in the Setups tab's order (`order`, 1 first; setups with none come after, by
  name); and how big its surface is drawn when arranged (`size`, a share of a desk's width, 0.25 to 1), when smaller
  than a desk (a coffee counter). The store holds the
  links true on every write: a thing plugs only into a thing kept in the same setup, never round into itself, and has a
  place only in a setup.
- **An item's picture**, which its tile shows: the image as it came (a JPEG, PNG, WebP, GIF or AVIF), kept in
  `modules/inventory/pictures/` of the archive's folder under its SHA-256 (so the same picture is kept once, and its
  address never answers other bytes), with where it came from: the web address it was downloaded from, the message of
  their email and the image in it, or the photo they sent an agent (its number, and its file's name). Shown on its tile's title.

Every time follows the archive's one rule for anything logged (`start_here`'s "Times on anything you log"): when they
told it is their message's arrival (`told`, an instant with its offset), else the moment of the call.

## Filing it (agents)

An agent whose key is granted `write:inventory` (`npm run archive -- mcp key grant <agent> write:inventory`) files what
one message told with `inventory_add`:

```json
{ "told": "2026-11-20T17:12:00+11:00",
  "items": [
    { "what": "car", "brand": "Fictimotors", "model": "2015 sport hatchback", "domain": "car", "words": "I drive a 2015 sport hatchback" },
    { "what": "rice cooker", "brand": "Examplecraft", "domain": "kitchen" },
    { "what": "chef's knife", "domain": "kitchen", "status": "wanted" }
  ],
  "taste": ["splurge on things I touch every day"] }
```

All or nothing. An item already kept (the same what, brand and model, whatever their case, and not gone), or listed twice
in the one message (the later against each earlier one not gone), is refused, naming its number (or the two places in the
message), so a retried call never files it twice: the agent adds the owner's further words with
`inventory_update`, or gives `anyway` for a second one (they have two).

- `inventory_update` corrects an item in place, keeping its number: only what is given (`what`, `brand`, `model`,
  `domain`, `status`, `owner`, and its place in a setup: `setup`, `into`, `via` and `at`; an empty `brand`, `model`, `owner`, `setup`
  or `via` clears it, as null clears `into` or `at`), and `words`, their further words about it, added beside the earlier
  ones. An item they no longer have is marked `gone`, never removed, so the inventory keeps its history.
  Each change is kept with the item as it was and as it became (`item_edit`), and the answer gives the call that puts it
  back.
- `inventory_remove` erases an item (with every word said of it, its corrections and its picture, whose file goes too
  unless another item shows it) or one saying (a taste note, a setup's, or a saying filed against the wrong item), for
  good, by number: only on the owner's word. What plugged into an erased item plugs into nothing after, each kept as a
  correction, and the answer names them.

## Filing a setup (agents)

`inventory_setup` sets one setup from one message, all or nothing, with the same grant:

```json
{ "setup": "desk",
  "things": [
    { "item": 21 },
    { "item": 22, "into": 21, "via": "Thunderbolt 4" },
    { "item": 23, "into": 22, "via": "DisplayPort", "at": [{ "across": 0.5, "back": 0.1, "wide": 0.38, "up": 0.18 }] },
    { "item": 24, "into": 22, "via": "3.5 mm audio" }
  ],
  "words": "my laptop sits on the dock, and the screen and speakers go into the dock" }
```

How it is drawn on the Setups tab rides on the same call, each part left out kept:

- `view`: `"arranged"` draws it as its desk, each thing at its place, with Arrange; `"list"` draws its things as tiles
  side by side. A setup is a list until they say otherwise; a list keeps its things' places, so it can be arranged again
  with one call.
- `order`: its place on the tab, a whole number from 1 (drawn first); null takes it away. Setups with none come after
  those with one, by name, then Miscellaneous, and the Wish list is always last.
- `size`: for one smaller than a desk, the share of a desk's width an arranged surface is drawn at (`"size": 0.5` for a
  counter half as wide); 1 draws it as wide as a desk again.

`things` is also the order a list draws its things in: give them in the order they name ("the NitroPress, the grinder,
then the machine"). The answer says `reordered` when only the order changed, and its undo puts the old order back.

`things` is every thing in it, each an item already filed (`inventory_add` first, in the same turn, for one that is
not): a thing it held that is not listed leaves it, so the agent lists them all. A field left out of a thing already in
the setup is kept (a place they dragged it to among them); a thing moved from another setup, or out of one, takes no
link or place with it. A place comes from their words of where a thing stands, or is left out until they say, or drag
it there. `inventory_add` and `inventory_update` set one thing's place in a setup the same way. Each thing changed is
kept as a correction, and the answer gives the calls that put back each setup it touched, with whatever it changed of
how the setup is drawn (`drawn`, before and after).

## Reading it

Every key reads it (open):

- `inventory_profile`: everything to read before recommending: the items grouped by domain, what they own, want and once
  had in each, and apart from those the things someone else owns (`others`, each with its `owner`), with brands, models and their words; every setup, its things with what each plugs into by what and
  where it stands, their words of it, and how it is drawn (`view`, `order`, `size`); and their taste notes, whole. `domain` narrows the items to one.
- `inventory_list`: the items of one domain or all, of one status or all, each with its words and its place in a setup,
  and the domains kept with how many items each holds.

## Giving a thing its picture

An agent whose key is granted `write:inventory` gives an item its picture with `inventory_picture`:

```json
{ "item": 12, "url": "https://example.com/products/r5-induction/front.jpg" }
{ "item": 7, "mail": 4410, "image": 3 }
{ "item": 4, "attached_photo": 18 }
```

One source each call, of three:

- `url` is the image's own web address, best the maker's own product photo from its official site. The archive
  downloads it once (within a minute, at most 40 MB) and keeps its own copy: the page never asks the maker's site.
- `mail` and `image` take a photo someone sent them: the message's number (`mail_search`) and the image's number in it
  (`mail_images`, which lists a message's pictures with a small preview of each). Both are tools of mail-axi, the mail
  service that keeps a copy of their email; the archive keeps none. It asks that service for the one image, through its
  command `mail-axi` and with the key `MAIL_AXI_KEY_FILE` names in `.env.local`, and the service's log keeps the read.
  With no key named it is refused, saying so.
- `attached_photo` takes a photo they sent the calling agent, by its number (`entry_photos_attach` and
  `entry_photos_list`, the attached photos module's, give it): their own photo of their own thing, the colour-accurate
  picture when no maker's photo shows its colour. Its original is kept as it was attached, byte for byte, read through
  that module's `AttachedPhotoFiles` service, its read kept in the trail of content reads as the agent's. Only the agent
  they sent it to may give it: a picture they send an agent is shown back to that agent alone, so a photo they sent
  another agent is refused, saying so. With that module off it is refused, saying so. A HEIC (an iPhone's own photo
  sent as it was taken) is refused as below: send a JPEG of it.

No picture is taken from their Photos library itself: its pictures are sensitive. Neither source needs a grant beyond
`write:inventory`: the module the picture comes from hands it to the inventory, never to the agent.

What comes is checked by its own first bytes, never its name or what a server says: a JPEG, PNG, WebP, GIF or AVIF is
kept as it came, its colours untouched; anything else is refused, saying why (an SVG, which can carry a script; a HEIC,
which no browser but Safari draws; a web page given in place of its
image). A picture given in place of another has the
other's file removed once no item shows it, and the answer gives the call that puts the other back.
`inventory_picture_remove` takes an item's picture away, its file with it, answering the call that gives it back.

## The Inventory page

`viewer.tsx` and `viewer/`: one page in the rail (a box seen from a corner, made of particles), with two views, Setups
first, at the page's own address (`/life-archive/inventory`, and `/life-archive/inventory/setups` as before), then Things
(`/life-archive/inventory/things`).

Setups (`SetupsView.tsx`) draws the setups in their order (`order`, then by name). A list one (`SetupTiles.tsx`) is its
heading and its things as the Things tab's tiles, side by side, as many across as fit at 240 px or more, and two across
on a phone, where Things has one, in the order they gave its things; beside each name its domain, with whose it is
("Ada's, car"). After the setups comes Miscellaneous, the same tiles for everything they own that is in no setup, then,
under a line that sets it apart, the Wish list, for everything they want, in a setup or not; what is gone is on Things
alone. Only what they own is drawn in a setup: a thing wanted or gone keeps its setup as history.

Things is the tiles, under the headings Owned, Wanted, Once had and Someone else's (each of those saying whose).

An arranged setup is its desk (`Desk.tsx`, its geometry in `desk.ts` and its cables in `deskCables.ts`): the desk is drawn in perspective from their chair, each thing they own
stands at its place as a card, its picture or a ring waiting for one with its name under it, farther ones drawn first;
a thing not placed yet waits in a row in front of the desk. What plugs into what is not shown for now, at the owner's
word: `SetupsView`'s `links`, off by default, turns it all on again (the cables, their words, and the links in what a card tells a
screen reader and in the phone's list), and the links are filed and kept as before. With it on, each cable runs from a
thing to what it plugs into under the cards, a plug at each end, its words beside it; a pair's cable splits to its two;
a wireless link (Bluetooth, Wi-Fi) is an arc with no plugs. The surface is drawn only as big as its placed things need, a little room round them, each
thing the size the whole desk draws it, so a coffee counter is a small surface and a full desk a whole one; while they
Arrange, the whole desk is drawn, so a thing can go anywhere on it. A setup with a `size` is drawn at that share of the
width, its cards with it. A press lights a thing and its cable. On a phone the desk is drawn without names, and under
it is the list of its things (with the links shown, in the order of what plugs into what, each saying what it plugs
into), a tap lighting a row.

Arrange (`arrange.ts`, on a wide screen, not in the static demo) is the page's one write: they drag a thing to where it
stands, or its corner to its width, or move the focused one with the arrow keys (Shift for further) and set its width
with + and −; each move is kept as it lands (`PUT /life-archive/api/m/inventory/items/<id>/at` with the thing's places,
from the page itself alone, kept as a correction by `inventory-page`), Undo puts back the moves of this Arrange one by
one, and Done ends it. It sets places alone: what a thing is, its setup and its links are filed by an agent.

It reads the items once (`GET /life-archive/api/m/inventory/items`: each item's facts, its setup's and its picture's
address and source, never their words, and how each setup is drawn: its view, order and size); each picture
(`GET /life-archive/api/m/inventory/pictures/<sha256>.<ext>`, its own type, kept by the browser for good) is loaded by
the browser as its tile nears the screen, fitted whole on a white ground in both looks (`viewer/inventory.tokens.css`), as a
maker's photo is shot, never cropped, dimmed or blended. A picture that cannot be loaded leaves the tile as one with none.

## What it was before

Until 7 December 2026 each thing had a 3D model in place of a picture, given by the archive's command
(`inventory-model`) and drawn with three.js. That went at the owner's word ("abandon the 3d model path for now"): the
command, the page's 3D view, three.js and the `model3d` table are gone (its migration drops the table; the models'
files in `modules/inventory/models/` of the archive's folder are removed by hand as it lands).

## Its name before

The module was called Gear (id `gear`) from 26 November 2026, and Kit before that. Its database was
`modules/gear/gear.sqlite`; the first open of this module's database moves it to `modules/inventory/inventory.sqlite`,
the same file under its new name, its write-ahead log folded in first, and says so in the server's log
(`server/gearMove.ts`). It refuses while a process still has the old file open (a server running the old code), so it
runs after that server stops. Its tools were `gear_add`, `gear_update`, `gear_remove`, `gear_list` and `gear_profile`,
and its grant `write:gear`: none of them answers now.

## Privacy

Open but for the photos they sent (`server/privacy.ts`, written into `docs/privacy.md`): their words (what they said
of each item and of a setup as a whole, their taste notes, the words asking for a correction) are their own writing,
held back, which agents read whole, no commit holds and nothing public shows; what each item is, its brand, model,
domain and status, whether it is theirs alone, when it was told, the setup it is in, what it plugs into there by what and where it stands, a
picture from the web or their email, and where every picture came from, are open. A picture that is a photo
they sent an agent is shown back to that agent alone: only that agent can give it to an item, no tool answers it to
any agent, and their own Inventory page shows it. The name of
someone else who owns an item is personal, and handed to the privacy check (`guardNames.ts`). The Inventory page and table show an item's facts and its picture,
never their words; the page's one write is a thing's places (Arrange), from their own page alone; the call log keeps a write by its op, the numbers and the fields changed (a picture's by its address,
its message's and image's numbers, or its sent photo's number), never their words; the inventory pushes nothing into the calendar.

## Its files

- `module.ts`: what it declares to the core.
- `wire.ts`: what the page and the server half say to each other: the addresses, an item as the page has it, its name,
  a place on a desk and its bounds.
- `services.ts`: its copy of the service it asks for a picture, the attached photos module's `AttachedPhotoFiles`.
- `guardNames.ts`: the names its items' owners have, for the privacy check.
- `server/store.ts`: its database (`inventory.sqlite` in `modules/inventory/` of the archive's folder: `item`; `said`,
  their words, an item's, a setup's or, with neither, a taste note; `item_edit`, each correction; `picture`, an item's
  picture; `setup_look`, how a setup is drawn) and its reads and writes; `server/setupRules.ts`, the rules a setup's places and links keep;
  `server/gearMove.ts`, the one-time move of the database it had as Gear.
- `server/agents.ts`: its five tools at the door for the items and the taste, `server/setupTools.ts`, its one for the
  setups, and `server/pictureTools.ts`, its two for the pictures; `server/door.ts`, what they share (their fields, how
  a setup's facts carry over, their answers).
- `server/http.ts`: the Inventory page's routes, its read and Arrange's write; `server/pictures.ts`, the pictures'
  files, their check and download.
- `server/tab.ts`: the Inventory table on the Events page's Tables, one SELECT over its own database.
- `server/privacy.ts`: its lines of the privacy policy.
- `viewer.tsx`, `icons.tsx` and `viewer/`: the Inventory page: Setups (`SetupsView.tsx`, `SetupTiles.tsx`, `Desk.tsx`,
  `desk.ts`, `deskCables.ts`, `arrange.ts`, `SetupList.tsx`, `setupWords.ts`) and Things (`InventoryView.tsx`, `Tile.tsx`), and its
  three stylesheets.
- `fixtures/inventory.ts`: made-up inventory (made-up brands, words nobody said, a car that is someone else's, and a made-up desk of seven things,
  what plugs into what and where each stands, drawn arranged) for the testing data and the tests, and
  `fixtures/pictures/`, the made-up rice cooker's and frying pan's pictures, drawn as SVG and made PNGs once by sharp.
- `demo.ts`: its half of the static demo (docs/demo.md): its Inventory table over the made-up inventory; the page's
  items and pictures are recorded as the demo is built (`module.ts`'s `demo`).
