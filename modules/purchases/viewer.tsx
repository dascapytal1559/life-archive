// The purchases' page half (sdk/viewer.ts's defineViewer): no page of its own and no tab, one thing on the core's Events
// page, the Purchases kind on its calendar (calendarKind.ts, which module.ts declares too): its chip and each placed
// purchase's card. The Purchases table is the server half's (server/calendar.ts), on Events' Tables. The core's page
// finds this file by its place (viewer/modules.ts) and loads it while the module is on.

import { defineViewer } from "life-archive/sdk/viewer.ts";
import { PURCHASES_KIND } from "./calendarKind.ts";

export default defineViewer({
  aspects: [],
  views: [],
  calendar: [PURCHASES_KIND],
});
