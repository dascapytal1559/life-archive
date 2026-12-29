// The inspirations module's own marks, each a stroked path drawn as the console's named icons are (sdk/viewer.ts's
// IconDrawing): a star, the Inspirations aspect's icon in the rail (viewer.tsx), and the logos of the platforms an
// inspiration comes from, each its logo's outline in the same stroke, for Platforms' bars (viewer/InspirationsPlatforms.tsx).

import type { IconDrawing } from "life-archive/sdk/viewer.ts";

export const INSPIRATIONS_ICON: IconDrawing = { path: "M12 3l2.6 5.6L20 9.5l-4 4.1 1 5.9-5-2.8-5 2.8 1-5.9-4-4.1 5.4-.9z" };

/** Each platform with a logo of its own, by its key (the server's `platform`). */
export const PLATFORM_LOGOS = {
  instagram: { path: "M7.5 3h9A4.5 4.5 0 0 1 21 7.5v9a4.5 4.5 0 0 1-4.5 4.5h-9A4.5 4.5 0 0 1 3 16.5v-9A4.5 4.5 0 0 1 7.5 3zM12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM17.2 6.8h.01" },
  x: { path: "M4 4h4.5L20 20h-4.5zM19.5 4l-6.6 7.3M4.5 20l6.6-7.3" },
  youtube: { path: "M7 5h10a4 4 0 0 1 4 4v6a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V9a4 4 0 0 1 4-4zM10 9v6l5-3z" },
  tiktok: { path: "M13.5 3v12a3.5 3.5 0 1 1-3.5-3.5M13.5 3c.3 2.6 2.2 4.5 5 4.8" },
  pinterest: { path: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12.3 9.5L9.8 21M10.6 14.5c3.8 1.3 6.4-.8 6.4-3.6C17 8.3 14.8 6.5 12 6.5c-3.2 0-5 2.1-5 4.6 0 1.1.4 2.1 1.1 2.6" },
  reddit: { path: "M12 20c4.4 0 8-2.4 8-5.5S16.4 9 12 9s-8 2.4-8 5.5S7.6 20 12 20zM12 9l1.3-5 4.2 1M18.5 6h.01M9 14h.01M15 14h.01M9.5 16.8c1.6.8 3.4.8 5 0M4.6 11.6a2 2 0 1 1 2.3-2.4M19.4 11.6a2 2 0 1 0-2.3-2.4" },
  vimeo: { path: "M3 8.8L4.6 7.5c1.4-1 2.4-.6 2.9 1.2l1.6 6.6c.6 2.4 1.4 2.6 2.7 1C15.2 12.1 18.6 8 19 6.1c.4-2.1-2.4-2.5-4.5-.4" },
  threads: { path: "M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0zM16 8.5v5a2.5 2.5 0 0 0 5 0V12a9 9 0 1 0-3.6 7.2" },
  facebook: { path: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM15.5 7.5H14a2.5 2.5 0 0 0-2.5 2.5v11M8.5 12.5h6.5" },
  spotify: { path: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM7 9.5c3.4-1 7.4-.6 10 1.1M7.6 12.8c2.8-.8 5.8-.4 8 .9M8.2 16c2.2-.6 4.3-.3 6 .7" },
  soundcloud: { path: "M14 17V7.5a5 5 0 0 1 5 4.6 2.5 2.5 0 0 1 0 4.9zM11 17V8.5M8 17v-6M5 17v-4M2 17v-2" },
  behance: { path: "M3 6h5a3 3 0 0 1 0 6H3zM3 12h5.5a3 3 0 0 1 0 6H3zM15 7h5M14 14h7a3.5 3.5 0 1 0-1 2.6" },
  dribbble: { path: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM6.4 5c3.6 3.9 6.4 9.4 7.6 15.7M3.1 10.3c5.3.8 11.4-.6 14.9-5.2M8.7 20.4c1.7-4.1 6.2-7 12.2-6" },
} as const satisfies Record<string, IconDrawing>;
