// The gift cards module's server half (sdk/server.ts's defineModule; README.md says what the module is). The Gift Cards
// page is a vault's own web app in one frame (viewer.tsx), so there is no database, route, table or work here: all the
// page needs from the server is the vault's address.

import { defineModule, envSetting } from "life-archive/sdk/server.ts";
import { LAUNCHD_LABEL } from "./jobs/balance-check/state.ts";
import { GIFT_CARDS_PRIVACY } from "./server/privacy.ts";
import { GIFT_CARDS, type GiftCardsViewerSettings } from "./wire.ts";

export default defineModule({
  id: GIFT_CARDS,
  viewerSettings: (): GiftCardsViewerSettings => ({ url: envSetting("GIFT_CARDS_URL") ?? "" }),
  privacy: GIFT_CARDS_PRIVACY,
  // No data of its own to write: the demo's made-up cards are drawn by the page itself (fixtures/cards.ts, viewer/DemoPreview.tsx).
  fixtures: { what: "no data: its demo preview's made-up cards are drawn in the page", write: async () => {} },
  // The balance checker's launchd agent (jobs/balance-check/, `npm run module -- gift-cards install`).
  outside: [{ kind: "launchd", label: LAUNCHD_LABEL }],
});
