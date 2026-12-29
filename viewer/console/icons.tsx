// The console's icons: one stroked path each, drawn with the text's colour. They are the console's own vocabulary: what
// the core's pages and the seam draw (the Events page's mark, the gear and its looks and sounds, search, the arrows and
// marks the Calendar's bar and panel draw, the rail's grip, a tab that opens a page elsewhere, Tables' Edits, a sheet,
// a link and the web), and plain pictures any module may name that name no module (a message, a call, a hangout, a
// group, a workout of each sport, a film and a book). An icon the console does not know gets a ring.
// A module's own mark is the module's (a page's, a calendar kind's, a table's, the logos of the platforms an inspiration
// comes from): it brings it as a drawing (IconDrawing) in place of a name, either a stroked path drawn exactly as a named
// icon's is (plain data, so the file a kind is declared in, which both of a module's halves import, holds it without
// React), or a box and what is drawn in it, for a picture that is not one stroked path (a mark of filled shapes).
import type { ReactNode } from "react";

export type IconName =
  | "events" | "module" | "sun" | "moon" | "auto" | "settings" | "search" | "arrow" | "close"
  | "prev" | "next" | "chevron" | "check" | "grip" | "out" | "edit" | "file" | "link" | "web"
  | "mute" | "quiet" | "sound" | "loud"
  | "message" | "call" | "hangout" | "group" | "workout" | "ride" | "walk" | "swim" | "film" | "book";

const PATHS: Record<IconName, string> = {
  events: "M4 6h16M4 12h16M4 18h10M18 16v4M16 18h4",
  // A piece of a jigsaw, a knob on its top and its right: a part that fits into the whole (the Modules page).
  module: "M4 7h5a2 2 0 1 1 3 0h5v5a2 2 0 1 1 0 3v5H4z",
  sun: "M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4",
  moon: "M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z",
  // A speaker, for the gear's Sound: crossed out, then with one, two and three waves coming off it.
  mute: "M4 9.5h3l4-3.5v12l-4-3.5H4zM15.5 9.5l5 5M20.5 9.5l-5 5",
  quiet: "M4 9.5h3l4-3.5v12l-4-3.5H4zM14.5 10a3 3 0 0 1 0 4",
  sound: "M4 9.5h3l4-3.5v12l-4-3.5H4zM14.5 10a3 3 0 0 1 0 4M16.8 7.6a6.4 6.4 0 0 1 0 8.8",
  loud: "M4 9.5h3l4-3.5v12l-4-3.5H4zM14.5 10a3 3 0 0 1 0 4M16.8 7.6a6.4 6.4 0 0 1 0 8.8M19.1 5.2a9.8 9.8 0 0 1 0 13.6",
  auto: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 3v18M12 7a5 5 0 0 1 0 10",
  // A gear of eight teeth round a hole: the rail's settings.
  settings:
    "M10.57 5.35L10.8 3.08A9 9 0 0 1 13.2 3.08L13.43 5.35A6.8 6.8 0 0 1 15.69 6.29L17.46 4.85A9 9 0 0 1 19.15 6.54L17.71 8.31A6.8 6.8 0 0 1 18.65 10.57L20.92 10.8A9 9 0 0 1 20.92 13.2L18.65 13.43A6.8 6.8 0 0 1 17.71 15.69L19.15 17.46A9 9 0 0 1 17.46 19.15L15.69 17.71A6.8 6.8 0 0 1 13.43 18.65L13.2 20.92A9 9 0 0 1 10.8 20.92L10.57 18.65A6.8 6.8 0 0 1 8.31 17.71L6.54 19.15A9 9 0 0 1 4.85 17.46L6.29 15.69A6.8 6.8 0 0 1 5.35 13.43L3.08 13.2A9 9 0 0 1 3.08 10.8L5.35 10.57A6.8 6.8 0 0 1 6.29 8.31L4.85 6.54A9 9 0 0 1 6.54 4.85L8.31 6.29A6.8 6.8 0 0 1 10.57 5.35zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z",
  search: "M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-3.5-3.5",
  arrow: "M5 12h14M13 6l6 6-6 6",
  close: "M6 6l12 12M18 6L6 18",
  message: "M4 6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H9l-5 4z",
  call: "M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z",
  hangout: "M5 8h11v6a5 5 0 0 1-5 5h-1a5 5 0 0 1-5-5zM16 10h2a2 2 0 0 1 0 4h-2M7 4v2M10 3v3M13 4v2",
  workout: "M14 4a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3zM6 12l5-3 3 2 3-1M11 9l-1 5 3 2v5M10 14l-3 2-2 4",
  ride: "M6 18a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM18 18a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM6 14.5l4-6.5h5l3 6.5M10 8l2.5 6.5H6M14 5h2.5",
  walk: "M13 3.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3zM12.5 9l-2 5 2.5 2 1 5M12.5 9l2.5 3 2.5 1M12.5 9l-3 1.5-1 3M10.5 14l-2 7",
  swim: "M3 17c2 0 2-1.5 4.5-1.5S10 17 12 17s2.5-1.5 4.5-1.5S19 17 21 17M3 21c2 0 2-1.5 4.5-1.5S10 21 12 21s2.5-1.5 4.5-1.5S19 21 21 21M16 6.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3zM6 13l4-4 3 3",
  prev: "M15 6l-6 6 6 6",
  next: "M9 6l6 6-6 6",
  chevron: "M6 9l6 6 6-6",
  check: "M5 12l4 4 10-10",
  grip: "M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01",
  web: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM3 12h18M12 3c2.4 2.6 3.7 5.6 3.7 9s-1.3 6.4-3.7 9M12 3C9.6 5.6 8.3 8.6 8.3 12s1.3 6.4 3.7 9",
  file: "M6 4h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM4 16l4.5-4.5 3.5 3.5 2.5-2.5L20 18M15.5 9h.01",
  link: "M10 14a4 4 0 0 0 5.7 0l3-3A4 4 0 0 0 13 5.3l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1",
  out: "M8 16L16 8M10 8h6v6",
  edit: "M4 20h4L19 9l-4-4L4 16zM14 6l4 4",
  // A strip of film: a film watched.
  film: "M5 4h14v16H5zM5 9h14M5 15h14M8 4v16M16 4v16",
  // An open book: a book read or listened to.
  book: "M12 6c-2-1.5-5-2-8-1.5V19c3-.5 6 0 8 1.5 2-1.5 5-2 8-1.5V4.5c-3-.5-6 0-8 1.5zM12 6v14.5",
  group: "M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM3 20a6 6 0 0 1 12 0M16 11a2.5 2.5 0 1 0 0-5M17.5 20H21a5 5 0 0 0-4.5-5",
};

/** What an icon the console does not know is drawn as: a ring. */
const RING = "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z";

/**
 * An icon drawn rather than named, as a module brings its own mark: a stroked path, drawn exactly as a named icon's
 * (its box, its stroke, its class), plain data a file without React may hold (a calendar kind's); or a box and what is
 * drawn in it, for a picture that is not one stroked path (a mark of filled shapes).
 */
export type IconDrawing = { readonly path: string } | { readonly viewBox: string; readonly body: ReactNode };

/** The icon `name` names, or the drawing it is. */
export function Icon({ name, className = "" }: { name: IconName | IconDrawing; className?: string }) {
  const drawing = typeof name === "object" && name !== null ? name : undefined;
  const drawn = drawing && "body" in drawing ? drawing : undefined;
  const path = typeof name === "string" ? PATHS[name] : drawing && "path" in drawing ? drawing.path : undefined;
  return (
    <svg className={`icon ${className}`.trim()} viewBox={drawn?.viewBox ?? "0 0 24 24"} aria-hidden="true" focusable="false">
      {drawn?.body ?? <path d={path ?? RING} />}
    </svg>
  );
}
