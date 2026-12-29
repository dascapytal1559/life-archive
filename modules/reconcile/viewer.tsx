// The day reconcile's page half (sdk/viewer.ts's defineViewer): a tab on the core's Events page, Reconcile
// (viewer/ReconcileView.tsx), after Sources (Events' tabs are ordered by View.order: the Calendar 1, Tables 3, Sources
// 4), what the reconcile did each day and what waits for his answer; and beside an event's fields in its drawer, its
// sources (`alongside`). The core's page finds this file by its place (viewer/modules.ts) and loads it only while the
// module is on.

import { defineViewer } from "life-archive/sdk/viewer.ts";
import { EntrySourcesShown, ReconcileView } from "./viewer/ReconcileView.tsx";

/** The core's Events page, by its key: a module's tab sits on it by naming it. */
const EVENTS = "events";

export default defineViewer({
  aspects: [],
  views: [
    {
      key: "reconcile-days",
      label: "Reconcile",
      aspects: [EVENTS],
      section: "reconcile",
      order: 5,
      blurb: "What the day reconcile did each day: photos joined to the events they show, meals filed from your journal, events timed by their photos, plans settled; and what waits for your answer.",
      component: () => <ReconcileView />,
    },
  ],
  alongside: {
    entry: ({ entry }) => <EntrySourcesShown entry={entry} />,
  },
});
