// The purchases module's server half (sdk/server.ts's defineModule; the README): what the owner's agent buys for him
// with his approval on his Link wallet. Its database (server/store.ts), its trail (server/trail.ts), its tools at the
// archive's MCP door (server/agents.ts, the rules held in server/purchases.ts), its placed purchases on the core's
// calendar (server/calendar.ts) with their table on the Events page's Tables and their kind on the Events calendar
// (calendarKind.ts), its made-up purchases for the testing data, and its lines of the privacy policy.

import { defineModule } from "life-archive/sdk/server.ts";
import { PURCHASES_KIND } from "./calendarKind.ts";
import { writeMadeUpPurchases } from "./fixtures/purchases.ts";
import { purchasesAgents } from "./server/agents.ts";
import { PURCHASES_TAB, purchasesEvents } from "./server/calendar.ts";
import { PURCHASES_DATABASE } from "./server/store.ts";
import { PURCHASES } from "./wire.ts";

export default defineModule({
  id: PURCHASES,
  database: PURCHASES_DATABASE,
  events: ({ db }) => purchasesEvents(db),
  tabs: [PURCHASES_TAB],
  calendar: [PURCHASES_KIND],
  agents: (context) => purchasesAgents(context),
  fixtures: {
    what: "made-up purchases, two placed and one denied",
    write: async (_dataDir, { db }) => writeMadeUpPurchases(db),
  },
  privacy: {
    open: [
      `The purchases his agent asked of Link (the ${PURCHASES} module: \`modules/${PURCHASES}/${PURCHASES_DATABASE.file}\`): the shop, what was bought, its prices and total, Link's status, the checkout's address, the order's number, delivery and return-by day, and his words asking for it`,
      `The purchases' trail (\`modules/${PURCHASES}/trail.log\`): each step of each purchase, hash-chained`,
    ],
    guards: [
      "A purchase's one-time card (its number, expiry and code) is read from Link into the server's memory only to type it into the checkout tab of the browser his agent filled it in, and is never kept, logged, answered to an agent or written in the trail: only its last four digits are kept",
      "The Link connection's tokens are kept outside the archive's folder, in a file only he can read (the README's \"The Link connection\"), and are never printed; the connection is granted his cards for spending alone, never his transactions, balances or accounts",
      "A card is typed only into a tab on the origin of the checkout he approved, or a payment provider's frame his rules allow, and every box is cleared again when the page moved while it was typed",
    ],
  },
});
