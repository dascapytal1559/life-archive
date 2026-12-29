// The places' page half (sdk/viewer.ts's defineViewer), which the console loads by its place while the module is on. It
// has no page or view of its own: it draws an entry's Where under its fields in its drawer (`alongside`,
// viewer/Where.tsx), where he sets it at a desk.

import { defineViewer } from "life-archive/sdk/viewer.ts";
import { EntryWhere } from "./viewer/Where.tsx";
import { entryUrl } from "./wire.ts";

export default defineViewer({
  aspects: [],
  views: [],
  alongside: {
    entry: ({ entry }) => <EntryWhere key={entryUrl(entry)} entry={entry} />,
  },
});
