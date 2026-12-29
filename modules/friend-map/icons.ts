// Friend map's own mark, the Friend Map aspect's icon in the rail and the People table's in Tables (viewer.tsx): three
// people, one in front and two behind. A stroked path, plain data, drawn as the console's own icons are
// (sdk/viewer.ts's IconDrawing). The page's tab and home-screen icons (page/src/icon/) are the same drawing; change
// them together (viewer.test.ts holds the tab icon to it).

import type { IconDrawing } from "life-archive/sdk/viewer.ts";

export const FRIEND_MAP_ICON: IconDrawing = {
  path: "M12 11.6a2.6 2.6 0 1 0 0-5.2 2.6 2.6 0 0 0 0 5.2zM6.5 20a5.5 5.5 0 0 1 11 0M5.5 9.5a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM18.5 9.5a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM2 16.5a3.6 3.6 0 0 1 4.6-3.4M22 16.5a3.6 3.6 0 0 0-4.6-3.4",
};

/** The Tags table's icon in Tables: a tag, its hole at the corner it hangs by. */
export const TAGS_ICON: IconDrawing = {
  path: "M4 4h7.5l8.5 8.5a1.5 1.5 0 0 1 0 2.1l-5.4 5.4a1.5 1.5 0 0 1-2.1 0L4 11.5zM8 8h.01",
};
