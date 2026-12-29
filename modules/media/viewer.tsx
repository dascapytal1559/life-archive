// The media module's page half (sdk/viewer.ts's defineViewer): no page of its own and no tab, two things on the core's
// Events page, the Films and Books kinds on its calendar (calendarKinds.ts, which module.ts declares too): their chips,
// eighth and ninth among the kinds, their cards, and their look (viewer/calendar.css). The Films and Books tables are
// the server half's (server/tabs.ts), on Events' Tables. The core's page finds this file by its place
// (viewer/modules.ts) and loads it only while the module is on: off, the calendar has neither kind.

import { defineViewer } from "life-archive/sdk/viewer.ts";
import { BOOKS, FILMS } from "./calendarKinds.ts";
import "./viewer/calendar.css";

export default defineViewer({
  aspects: [],
  views: [],
  calendar: [FILMS, BOOKS],
});
