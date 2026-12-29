// The logbook's own marks, the icons of its kinds on the Events calendar (their chips, their tables' icons in Tables;
// calendarKind.ts): a bookmark, an entry the captain logged by hand, the Logbook kind's; a takeaway cup, its lid and
// its sleeve, a coffee he had, the Coffee kind's (the console's own cup, steaming, is a hangout's); and a plate between a
// fork and a knife, a meal he had, the Meal kind's, the plate a plain ring and the fork three tines so it reads at a
// chip's size. Stroked paths, plain
// data, so the kinds' file, which both of the module's halves import, holds them without React (sdk/calendar.ts's
// IconDrawing).

import type { IconDrawing } from "life-archive/sdk/calendar.ts";

export const LOGBOOK_ICON: IconDrawing = { path: "M7 3h10a1 1 0 0 1 1 1v17l-6-4-6 4V4a1 1 0 0 1 1-1zM9.5 8h5" };

export const COFFEE_ICON: IconDrawing = { path: "M7.5 3h9l1.5 3H6zM7 6l1.2 15h7.6L17 6M7.4 11h9.2M7.76 15.5h8.48" };

export const MEAL_ICON: IconDrawing = { path: "M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0zM2.5 4v4a1.5 1.5 0 0 0 3 0V4M4 4v16M21 20V4c-1.4.6-2.5 2.6-2.5 6v3H21" };
