// The logbook's page half (sdk/viewer.ts's defineViewer): no page of its own and no tab, one thing on the core's Events
// page, the Logbook, Coffee and Meal kinds on its calendar (calendarKind.ts, which module.ts declares too): their chips,
// seventh among the kinds and right after, their entries' cards, and their look (viewer/calendar.css, the Logbook's teal
// and food and drink's brown, Coffee's and Meals', from viewer/logbook.tokens.css). The Logbook, Coffee and Meals tables, their Add and their editors are the server half's (server/tab.ts, server/tableEditor.ts), on Events' Tables. The core's page finds this file by its place
// (viewer/modules.ts) and loads it while the module is on, as it is in every archive unless switched off by name (the
// logbook is the base's): off, the calendar has none of its kinds.

import { defineViewer } from "life-archive/sdk/viewer.ts";
import { COFFEE, LOGBOOK, MEAL } from "./calendarKind.ts";
import "./viewer/logbook.tokens.css";
import "./viewer/calendar.css";

export default defineViewer({
  aspects: [],
  views: [],
  calendar: [LOGBOOK, COFFEE, MEAL],
});
