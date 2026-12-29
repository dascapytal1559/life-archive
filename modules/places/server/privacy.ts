// The places' lines of the privacy policy (sdk/server.ts's ModulePrivacy; the core's policy is
// server/privacy/policy.ts, and docs/privacy.md is them all). Where he went is open to public, as the policy says of
// every place short of a street address: a place's name, suburb and pin, and which entry happened there. A street
// address is personal, and so is a place at someone else's home (its name may be theirs, and its pin finds them). His
// words for where something was are his own writing, held back from anything public. The open places list kept on his
// Mac is the world's, Overture's, not his.

import type { ModulePrivacy } from "life-archive/sdk/server.ts";

export const PLACES_PRIVACY: ModulePrivacy = {
  personal: [
    "his place book's street addresses (`modules/places/places.sqlite`'s `place.address`)",
    "a place of his place book marked someone else's home (`place.kind` someones_home): its name, its address and its pin, the coordinates of someone else's home; the calendar's copy of its place keeps no pin",
  ],
  heldBack: ["his words for where an entry happened (`modules/places/places.sqlite`'s `entry_place.words`), as he gave them, or a record's"],
  open: [
    "his place book (`modules/places/places.sqlite`'s `place`) but its street addresses and the places at someone else's home: each place's name, suburb or town, pin and where the pin came from, what it is, Google's own id for it and Overture's",
    "where each entry of the calendar happened (`entry_place`, and the calendar's copy, `calendar.sqlite`'s `event_where`): the entry's key, its place, who said so (he did, or the entry's own record), when and by whom it was set",
    "the open places list kept on his Mac (`modules/places/overture.sqlite`): Overture Maps' places inside his regions, the world's and not his, downloaded again at will and left out of the NAS backup",
  ],
  guards: [
    "a place is set only by his word or an entry's own record, never from where his phone or Timeline had him; a lookup runs on the Mac alone, against his book and the open list kept there, and asks no service; the location history names the stops of his walks from the same list (`server/around.ts`), on the Mac alone, which sets no entry's place; nothing of Google's is kept but a place's own id (from his own Timeline or a Google Maps address he gave), and no name, address or coordinate is read off Google",
    "the places are answered to the archive's own pages (`GET /life-archive/api/m/places/entry` and `/find`) and to every key at the agents' door (`places_find`, `places_list`, `places_book`); a write's call is kept in the call log by its op, the entry's module and how the place was given, never a place's name, an address or his words",
  ],
};
