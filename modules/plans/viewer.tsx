// The plans module's page half (sdk/viewer.ts's defineViewer), which the console loads by its place while the module
// is on: its kind on the Events calendar (calendarKind.ts, which module.ts declares too), drawn as plans
// (viewer/calendar.css), and the two buttons in a plan's drawer he says whether he went with (viewer/Went.tsx). It has no
// page or tab of its own: its table is the server half's, on Events' Tables.

import { defineViewer } from "life-archive/sdk/viewer.ts";
import { PLANS_KIND } from "./calendarKind.ts";
import { PlanWent } from "./viewer/Went.tsx";
import "./viewer/calendar.css";

export default defineViewer({
  aspects: [],
  views: [],
  calendar: [PLANS_KIND],
  alongside: { entry: (at) => <PlanWent {...at} /> },
});
