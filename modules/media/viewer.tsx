// The media module's page half (sdk/viewer.ts's defineViewer): no page of its own and no tab, three things on the core's
// Events page, the Films, Books and Listening kinds on its calendar (calendarKinds.ts, which module.ts declares too): their chips,
// their cards, and their look (viewer/calendar.css). The Films, Books and Listening tables are
// the server half's (server/tabs.ts), on Events' Tables. The core's page finds this file by its place
// (viewer/modules.ts) and loads it only while the module is on: off, the calendar has none of them.

import { defineViewer } from "life-archive/sdk/viewer.ts";
import { BOOKS, FILMS, LISTENING } from "./calendarKinds.ts";
import "./viewer/calendar.css";

export default defineViewer({
  aspects: [],
  views: [],
  calendar: [FILMS, BOOKS, LISTENING],
});
