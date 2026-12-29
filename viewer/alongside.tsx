// What a module draws beside what another part of the archive shows (sdk/viewer.ts's `alongside`): under a row's fields in
// its drawer, for a row of the calendar, by its key there (`entry`: RowDrawer.tsx); and under a day where a page shows
// one (`day`: the Events calendar's day, DayView.tsx, and a module's own page through the SDK's DayAlongside, the
// Journal's day among them), each page naming itself (`on`). The core draws none of its own, and names no module: each
// loaded module's, in the modules' order, each drawing nothing where it has nothing to show (photos attached to an
// entry or a day are one module's). A module's drawing that throws is its own: the part of it is left out, said on the
// console's error log, and the rest of the drawer or the day stands.

import { Component, type ReactNode } from "react";
import { moduleViewers, type ModuleViewer } from "./modules.ts";
import type { EntryKey } from "./wire.ts";

/** What a module's drawing beside a row is given: the row's key in the calendar, and its table's kind. */
export interface AlongsideEntryAt {
  entry: EntryKey;
  /** The row's table, by its kind (the server's tab kind). */
  table: string;
  /** Tells the drawer that what was done here changed what the row says, so it and what opened it read the row again (a walk's stop named: 5.46.0). */
  reread?: () => void;
}

/** What a module's drawing beside a day is given: the day (a calendar day, 06:00 to 06:00 until its night settles it), and the page showing it. */
export interface AlongsideDayAt {
  day: string;
  /** The page that shows the day, in its own word: "events" (the Events calendar's day), "journal" (the Journal's), or another module's. */
  on: string;
}

/** What a module draws beside an entry or a day; each part left out where it draws nothing. */
export interface Alongside {
  entry?: (at: AlongsideEntryAt) => ReactNode;
  day?: (at: AlongsideDayAt) => ReactNode;
}

/** Every loaded module's `alongside` that draws `part`, in the modules' order, by module id. */
export function alongsideOf(modules: readonly ModuleViewer[], part: keyof Alongside): Array<{ id: string; alongside: Alongside }> {
  return modules.flatMap(({ id, viewer }) => (viewer?.alongside?.[part] ? [{ id, alongside: viewer.alongside }] : []));
}

/** One module's drawing, kept to itself: should it throw, it is left out and said on the console's error log. */
class Kept extends Component<{ id: string; children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }
  override componentDidCatch(error: unknown): void {
    console.error(`The ${this.props.id} module's drawing beside an entry or a day failed, so it is left out:`, error);
  }
  override render(): ReactNode {
    return this.state.failed ? null : this.props.children;
  }
}

/** What every loaded module draws beside the row `entry` of table `table`, under its fields in the drawer. */
export function EntryAlongside({ entry, table, reread }: AlongsideEntryAt) {
  const parts = alongsideOf(moduleViewers(), "entry");
  if (parts.length === 0) return null;
  return (
    <>
      {parts.map(({ id, alongside }) => (
        <Kept key={id} id={id}>
          {alongside.entry!({ entry, table, reread })}
        </Kept>
      ))}
    </>
  );
}

/** What every loaded module draws beside `day` on the page `on`, under the day. */
export function DayAlongside({ day, on }: AlongsideDayAt) {
  const parts = alongsideOf(moduleViewers(), "day");
  if (parts.length === 0) return null;
  return (
    <>
      {parts.map(({ id, alongside }) => (
        <Kept key={id} id={id}>
          {alongside.day!({ day, on })}
        </Kept>
      ))}
    </>
  );
}
