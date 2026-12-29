// The attached photos' page half (sdk/viewer.ts's defineViewer), which the console loads by its place while the module
// is on. It has no page or view of its own: it draws beside what the rest of the archive shows (`alongside`): an entry's
// photos under its fields in its drawer, and a day's under the day on the Events calendar and the Journal page
// (viewer/AttachedPhotos.tsx).

import { defineViewer } from "life-archive/sdk/viewer.ts";
import { DayPhotos, EntryPhotos } from "./viewer/AttachedPhotos.tsx";

export default defineViewer({
  aspects: [],
  views: [],
  alongside: {
    entry: ({ entry }) => <EntryPhotos entry={entry} />,
    day: ({ day }) => <DayPhotos day={day} />,
  },
});
