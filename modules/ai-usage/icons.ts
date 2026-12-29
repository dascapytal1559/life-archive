// The AI usage module's own mark: a robot's head (antenna, two eyes, a mouth, its ears), its page's icon in the rail
// (viewer.tsx) and the AI usage kind's on the Events calendar (its chip, its row over the week, its table's icon in Tables; calendarKind.ts). A
// stroked path, plain data, so the kind's file, which both of the module's halves import, holds it without React
// (sdk/calendar.ts's IconDrawing).

import type { IconDrawing } from "life-archive/sdk/calendar.ts";

export const AI_USAGE_ICON: IconDrawing = {
  path: "M6 8h12a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2zM12 8V4M12 3h.01M9.5 13h.01M14.5 13h.01M9.5 16.5h5M2 13v3M22 13v3",
};

// Its tables' icons in Tables, for the three no kind on the calendar gives one (viewer.tsx's `tableIcons`).

/** Prompts: the sign a prompt is typed after, and the line being typed. */
export const PROMPTS_ICON: IconDrawing = { path: "M5 7l5 5-5 5M13 17h6" };

/** Agent sessions: a window with that sign in it, a session being what holds the prompts. */
export const AGENT_SESSIONS_ICON: IconDrawing = {
  path: "M5 5h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zM7 10l3 2.5L7 15M12.5 15H16",
};

/** LLM tags: a tag, its hole at the corner it hangs by. */
export const LLM_TAGS_ICON: IconDrawing = {
  path: "M4 4h7.5l8.5 8.5a1.5 1.5 0 0 1 0 2.1l-5.4 5.4a1.5 1.5 0 0 1-2.1 0L4 11.5zM8 8h.01",
};
