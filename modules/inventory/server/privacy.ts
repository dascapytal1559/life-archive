// The inventory's lines of the privacy policy (sdk/server.ts's ModulePrivacy; the core's policy is
// server/privacy/policy.ts, and docs/privacy.md is them all). What the owner said of his things, of his setups and his
// taste notes are his own writing, held back from anything public and in no commit; what each item is, its brand,
// model, domain and status, when he told it, the setup it is in, what it plugs into there by what cable and where it
// stands, how big a setup is drawn, a picture from the web or his email, and where every picture came from, are open, as a calendar's titles
// are. A picture that is a photo he sent an agent is personal, as the attached photos' own pictures are, and shown back
// to that agent alone (the privacy policy's sens-photo-sent-to-agent, his word of 4 December 2026): that agent alone
// gives it to an item (the attached photos module refuses any other), no tool answers its picture to any agent, and his
// own Inventory page shows it.

import type { ModulePrivacy } from "life-archive/sdk/server.ts";

export const INVENTORY_PRIVACY: ModulePrivacy = {
  heldBack: [
    "what the owner said of the things he owns, wants or once had, of his setups as a whole (his desk), and his taste notes, how he buys (the inventory module: `modules/inventory/inventory.sqlite`'s `said`, each saying verbatim, and the words he gave asking for a correction, `item_edit.why`): his own words, which his agents read whole (`inventory_list`, `inventory_profile`) to recommend him things",
  ],
  open: [
    "the inventory's items (`modules/inventory/inventory.sqlite`'s `item`): what each is in a few words, its brand and model, its domain (kitchen, car...), whether it is his alone, whether he has it, wants it or once had it, when he told it and its status, and which agent filed it when; each correction of an item as it was and became (`item_edit`), its facts alone; on the Inventory page and the Events page's Inventory table",
    "the setups his things make (`modules/inventory/inventory.sqlite`'s `item`: `setup`, `plugs_into`, `via`, `at_json` and `setup_rank`): the setup a thing is in (his desk), the item it plugs into there and by what cable or link, where it stands on the desk and its place in the setup's order, given by an agent from his words or by him dragging it there on the Inventory page, each change kept as a correction (`item_edit`), and how a setup is drawn, its view (a desk or a list), its place in the order and its surface's size (`setup_look`), and which agent set it when; on the Inventory page's Setups tab and the Events page's Inventory table",
    "each item's picture from the web or his email (`modules/inventory/pictures/`, the image as it came, named by its SHA-256, and `inventory.sqlite`'s `picture`): a picture of a thing he has, wants or had, a maker's product photo or a photo from his email; and every picture's source (its web address, the message and image of his email, or the number of a photo he sent an agent and its file's name), who gave it when; shown on the Inventory page",
  ],
  personal: [
    "the name of someone else who owns an item (`modules/inventory/inventory.sqlite`'s `item.owner`, and `item_edit`'s facts; his own is kept as `me`): a real name, handed to the privacy check (the module's `guardNames.ts`)",
    "an item's picture that is a photo he sent an agent (`modules/inventory/pictures/`, kept as the attached photos module handed it over, byte for byte), as the attached photos' own pictures are, since it may show him or someone in his life; shown back to the agent he sent it to alone (the privacy policy's sens-photo-sent-to-agent)",
  ],
  guards: [
    "only the agent he sent a photo to can give it to an item: `inventory_picture`'s `attached_photo` reads it through the attached photos module's `AttachedPhotoFiles`, which hands it over for that agent alone and refuses any other, saying so, its read kept in the trail of content reads as that agent's with the item it is for; no tool answers an item's picture to any agent (`inventory_list` and the call log name only where it came from); his own Inventory page shows it; it is never committed or put in a demo",
    "the Inventory page and the Events page's Inventory table show each item's facts (and the page its picture), never his words; the page's one write sets a thing's places on its setup's desk (Arrange), from his own page alone (a JSON body with an Origin naming the archive), kept as a correction by `inventory-page`, and the static demo refuses it; a write's call is kept in the call log by its op, the items' number and domains or the item's number and the fields changed (a picture's by its address, its message's and image's numbers, or its sent photo's number), never his words; the inventory pushes nothing into the calendar; `inventory_remove`, only on his word, erases an item with its words, corrections and picture, or one saying, their bytes overwritten",
    "a picture is downloaded once and kept in the archive, with where it came from, so the page never asks a maker's site; a picture of one of his own things is never committed to a repository or put in a demo, which show only the made-up things and their pictures, the module's own; a picture from his email is asked of his mail service, with the archive's own key to it, and that service's log keeps the read; one he sent an agent is read through the attached photos module, the read kept in the trail of content reads as the agent's, with the item it is for; no picture of his camera roll is taken from his Photos library, whose pictures are sensitive",
  ],
};
