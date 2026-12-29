// The Events calendar's kinds as one list, the half both sides read (kind.ts): the core declares none, so the calendar's
// kinds are the loaded modules' (sdk/viewer.ts's and sdk/server.ts's `calendar`), put in their `order` (each kind that
// was once the core's keeps the place it held: friend map's Messages 1st, exercise's Workouts 5th). Here, what is the
// core's of them: their order, a kind declared twice kept the first time and said, a kind whose menu the address
// could not keep left out, and each kind handed only its own module's day rows (a row's kind is a name of its module's,
// as the calendar's key keeps it: another module's rows of the same kind are not this one's to count). Pure, with no
// drawing, so the agents' door's day tool (server/mcp/door.ts) builds its list with it as the page does (kindViews.ts).

import type { DayRow } from "../../wire.ts";
import type { CalendarKind } from "./kind.ts";
import type { CalendarKindView } from "./kindView.ts";
import { ADDRESS_WORDS } from "./state.ts";

/** A loaded module's kinds, as it declared them, with its id. */
export interface DeclaredKinds<K extends CalendarKind> {
  module: string;
  kinds: readonly K[];
}

/**
 * `kind`, each of whose readers of the day's rows (its total's `of` and `note`, its `say`, its view's week row's cell
 * and day panel's content) is handed only the rows `module` pushed; the same kind when it reads none. A module's kind
 * is declared with no word of its module, so this is where the core holds it to its own: no module writes anything
 * for it, and a second module pushing rows of the same kind (a copy of one under a new id) adds nothing to it.
 */
function ownRows<K extends CalendarKind>(module: string, kind: K): K {
  const view: CalendarKindView = kind;
  const { total, say } = kind;
  const { weekRow, dayPanel } = view;
  if (!total && !say && !weekRow && !dayPanel) return kind;
  const own = (rows: readonly DayRow[]): DayRow[] => rows.filter((row) => row.module === module);
  const { note } = total ?? {};
  return {
    ...kind,
    ...(total ? { total: { ...total, of: (rows: readonly DayRow[]) => total.of(own(rows)), ...(note ? { note: (days: ReadonlyArray<readonly DayRow[]>) => note(days.map(own)) } : {}) } } : {}),
    ...(say ? { say: (rows: readonly DayRow[], names: Parameters<typeof say>[1]) => say(own(rows), names) } : {}),
    ...(weekRow ? { weekRow: { ...weekRow, cell: (at: Parameters<typeof weekRow.cell>[0]) => weekRow.cell({ ...at, rows: own(at.rows) }) } } : {}),
    ...(dayPanel ? { dayPanel: { ...dayPanel, content: (at: Parameters<typeof dayPanel.content>[0]) => dayPanel.content({ ...at, rows: own(at.rows) }) } } : {}),
  } as K;
}

/** What was said of a list's mistakes already, so a list read again says each once. */
const said = new Set<string>();

/** A kind's place for sorting: its `order`, a kind with none after every kind that has one. */
const place = (kind: CalendarKind): number => kind.order ?? Number.POSITIVE_INFINITY;

/**
 * The calendar's kinds: each loaded module's list (`declared`, in the modules' order), put in their `order` (the
 * smaller first, a kind with none after every kind that has one, ties as they were declared), each reading only its
 * own module's day rows (ownRows). A kind declared twice keeps the first declared, and a kind whose chip's menu would
 * be kept in the address under a word the address uses itself (view=, day=) is left out; each is said once on the
 * error log (`log`).
 */
export function calendarKinds<K extends CalendarKind>(declared: ReadonlyArray<DeclaredKinds<K>>, log: (line: string) => void = console.error): K[] {
  const kinds: K[] = [];
  const say = (line: string) => {
    if (said.has(line)) return;
    said.add(line);
    log(line);
  };
  for (const { module, kinds: declaredKinds } of declared) {
    for (const kind of declaredKinds) {
      if (kinds.some((k) => k.kind === kind.kind)) say(`[calendar] the kind ${kind.kind} is declared twice: the first is kept`);
      else if (kind.options && ADDRESS_WORDS.includes(kind.kind)) say(`[calendar] the kind ${kind.kind} has a menu, whose ticks the address would keep under ${kind.kind}=, a word of its own: it is left out`);
      else kinds.push(ownRows(module, kind));
    }
  }
  // Array.prototype.sort is stable, so kinds of the same order (or none) keep the order they were declared in.
  return kinds.sort((a, b) => (place(a) < place(b) ? -1 : place(a) > place(b) ? 1 : 0));
}
