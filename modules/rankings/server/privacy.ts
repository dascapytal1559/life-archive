// The rankings module's lines of the privacy policy (sdk/server.ts's ModulePrivacy; the core's policy is
// server/privacy/policy.ts, and docs/privacy.md is them all). A tier list is his taste, open as his films and books are;
// the names of the people he records rankings for are personal, as any real name is; a note on a place is a few words of
// his own writing (or what he wrote down of someone else's), held back from anything public.

import type { ModulePrivacy } from "life-archive/sdk/server.ts";

export const RANKINGS_PRIVACY: ModulePrivacy = {
  open: [
    "the tier lists (the rankings module: `modules/rankings/rankings.sqlite`'s `board`, `item`, `ranking` and `place`): each board's name and tiers, what it ranks (fish, say), and each ranking's places, every item's tier and the tier it was torn with, in the order told, and the day it was ranked; on the Rankings page (`/life-archive/rankings`, its routes under `/life-archive/api/m/rankings`) and in `npm run archive -- rankings`",
  ],
  personal: [
    "the names of the people whose rankings he records (`modules/rankings/rankings.sqlite`'s `ranker`; his own has none): a real name each, handed to the privacy check (the module's `guardNames.ts`)",
  ],
  heldBack: [
    "a ranking's notes on its items (`modules/rankings/rankings.sqlite`'s `place.note`: \"about $70/kg\"): a few words of his own, or what he wrote down of the person whose ranking it is, shown beside the item on the Rankings page",
  ],
  guards: [
    "the Rankings page's routes refuse another site's page, and the door's Host guard and the tailnet's ACL decide who may ask, as for the viewer's other routes; a write must be the page's own besides (a JSON body and an Origin naming this server, as Inspirations' writes); its writes are offered on a desk alone, and the static demo refuses every write and holds only the made-up board",
    "nothing of a ranking reaches the calendar, a model or another module; the people's names are handed to the privacy check so no commit holds one",
  ],
};
