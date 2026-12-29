// Sample's page half (sdk/viewer.ts's defineViewer), which the console loads by its place while the module is on: a tab
// on the core's Events page (viewer/SampleView.tsx), and its kind on the Events calendar (calendarKind.ts, which
// module.ts declares too). It has no page of its own in the menu (its package.json says `"pages": []`), and draws no
// table: its table is the server half's, on Events' Tables.

import { defineViewer } from "life-archive/sdk/viewer.ts";
import { SAMPLE_KIND } from "./calendarKind.ts";
import { SampleView } from "./viewer/SampleView.tsx";
import { SAMPLE, SAMPLE_NAME } from "./wire.ts";

export default defineViewer({
  aspects: [],
  views: [{ key: SAMPLE, label: SAMPLE_NAME, aspects: ["events"], section: SAMPLE, blurb: `${SAMPLE_NAME}'s entries.`, component: () => <SampleView /> }],
  calendar: [SAMPLE_KIND],
});
