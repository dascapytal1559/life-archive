// The calendar's rebuild, which proves the pushes right, and what a module's pushes go through (sink.ts):
//
//   rebuild       a module's rows again, from its store through its `rows` (sdk/server.ts's ModuleEvents: friend
//                 map's calls, hangouts and day summaries, exercise's workouts, rituals' habits, the conversations
//                 with agents and their day rows): what the calendar would hold had every push been made, made so
//                 (replace), and the module's built mark (`built:<module id>`) kept in meta, for the modules named or
//                 every one it asks. The archive rebuilds each module on that has no mark as it opens
//                 (server/archive/index.ts): one new to the calendar, one off or broken when a migration took every
//                 mark away (the calendar's db.ts). One write transaction
//                 a module, from before its read of the store to its last write, so what another process pushes
//                 meanwhile waits and lands on top rather than being undone, if that module's rebuild ends within the
//                 ten seconds a write waits (openCalendar's timeout; the waiting process's one thread is held till
//                 then); past them the push fails, as below
//   drift         what a rebuild would add, change or forget: none when the pushes have kept the calendar right, which
//                 calendar.test.ts holds, and `npm run archive -- calendar check` reads on the real one. A module
//                 switched off or broken (`off`) is left out of both: its rows stay as they were, out of sight without
//                 its tabs, until it is on again
//   absent        the rows of modules this checkout does not have at all (no folder under modules/), counted by
//                 module: told what is installed, drift leaves them out and says them here, and a rebuild never
//                 touches them, as the calendar is the archive's and every checkout's, and a checkout that merely
//                 lacks a module (a worktree without the owner's private one) must never wipe its rows
//
// Each module pushes its own rows as its store changes, through the calendar the core lends it (sdk/server.ts's
// ModuleCalendar): what its imports' `apply` answers, which the host pushes once the module's database has committed;
// friend map's after the people rules or an edit (modules/friend-map/server/calendarPush.ts); rituals' as its store
// does. A push that fails (a bug, or a write held past its ten seconds) is said in the log and never stops an import;
// a row lost that way comes back with the module's next push of it, and otherwise stays lost until a rebuild
// (`calendar check` shows it).

import { transaction } from "../archive/db.ts";
import { getCalendarMeta, setCalendarMeta, type CalendarDb } from "./db.ts";
import { keyOf, rowText, type CalendarRow } from "./rows.ts";
import { EventSink, type PushCounts } from "./sink.ts";

/** What the calendar keeps of its pushers, in meta: a module's built mark, when its rows were last built from its store. */
const BUILT = "built:";
const builtKey = (id: string): string => `${BUILT}${id}`;

/**
 * A module's rows that could not be read (`unread`: its `rows` threw) or kept (the calendar refused them, or was held
 * past its wait), told to the caller of a rebuild.
 */
export type RowsFailed = (module: string, error: Error, unread: boolean) => void;

/** Whether `error` is SQLite's busy or locked: the calendar held by another write past its wait, no fault of the rows. */
export const heldPastWait = (error: Error): boolean => {
  const code = (error as { errcode?: unknown }).errcode;
  return typeof code === "number" && [5, 6].includes(code & 0xff);
};

/** How many rows the calendar holds of a module this checkout does not have: left as they are. */
export interface AbsentRows {
  module: string;
  rows: number;
}

/** A row a rebuild would add (missing from the calendar), change (differs) or forget (extra): the calendar's drift from the modules. */
export interface Drift {
  module: string;
  origin: string;
  nativeId: string;
  kind: string;
  change: "missing" | "differs" | "extra";
}

export class CalendarPush {
  readonly sink: EventSink;
  private readonly calendar: CalendarDb;
  /** What each module with a store of its own would push now, by module id (server/modules/loader.ts's moduleRows). */
  private readonly modules: Map<string, () => CalendarRow[]>;
  /**
   * The modules switched off (settings.json's `modules`) or broken (server/modules/loader.ts), whose store nothing can
   * ask: their rows stay in the calendar as they were, out of sight (no tab shows them, and the day rows, viewer/calendarDays.ts, leave them out), neither drift nor a rebuild's to
   * change, and their pushes go on from there when they are on again (rebuilt first, as they load, if they have no
   * built mark by then: one a migration took away while they were off). A module this checkout does not have (its folder
   * gone) is drift, as any row is, unless drift is told what is installed: then its rows are absent, said apart.
   */
  private readonly off: Set<string>;

  /** `sink`: the one the modules push through too (the archive's), so every push is one sink's. */
  constructor(calendar: CalendarDb, modules: ReadonlyMap<string, () => CalendarRow[]> = new Map(), off: ReadonlySet<string> = new Set(), sink = new EventSink(calendar)) {
    this.calendar = calendar;
    this.modules = new Map(modules);
    this.off = new Set(off);
    this.sink = sink;
  }

  /**
   * Leaves the module `id` off from now on, as one switched off or broken is: its rows stay as they are, and the rebuild
   * and the drift leave them alone. For a module that broke after the archive was opened with it (the server's, as its
   * services are built: server/archive/index.ts's withdraw).
   */
  withdraw(id: string): void {
    this.modules.delete(id);
    this.off.add(id);
  }

  /** Whether module `id`'s rows have been built from its store: not for one new to the calendar, nor since a migration took every mark away. */
  isBuilt(id: string): boolean {
    return this.builtAt(id) !== null;
  }

  /** When module `id`'s rows were last built from its store, or null. */
  builtAt(id: string): string | null {
    return getCalendarMeta(this.calendar, builtKey(id));
  }

  /** Every module's built mark the calendar keeps, on, off or not installed, by module id, A to Z. */
  built(): Map<string, string> {
    const marks = this.calendar.prepare("SELECT substr(key, ?) AS module, value FROM meta WHERE key LIKE ? ORDER BY key").all(BUILT.length + 1, `${BUILT}%`) as Array<{ module: string; value: string }>;
    return new Map(marks.map(({ module, value }) => [module, value]));
  }

  /** The modules it asks (those on) whose rows have no built mark, in its order: those the archive rebuilds as it opens. */
  unbuilt(): string[] {
    return [...this.modules.keys()].filter((id) => !this.isBuilt(id));
  }

  /**
   * What the calendar would hold had every push been made: each module's rows from its store now, of the `modules`
   * named (every one it asks when none are; one it does not ask is passed over). Given `failed`, a module whose rows
   * cannot be read (its `rows` throws) is told to it and left out; without it, that throws.
   */
  expected(failed?: RowsFailed, modules?: Iterable<string>): Map<string, CalendarRow[]> {
    const expected = new Map<string, CalendarRow[]>();
    for (const module of modules ?? this.modules.keys()) {
      const of = this.modules.get(module);
      if (!of) continue;
      try {
        expected.set(module, of());
      } catch (error) {
        if (!failed) throw error;
        failed(module, error instanceof Error ? error : new Error(String(error)), true);
      }
    }
    return expected;
  }

  /**
   * The `modules` named (every one it asks when none are; one it does not ask, off or broken, is passed over) again,
   * each from its store in a transaction of its own: its rows made so, and its built mark kept. What each push did, by
   * module. Given `failed`, a module whose rows cannot be read (its `rows` throws) or kept (the sink refuses them, or
   * the calendar is held past its wait) is told to it and left as it is, its rows and its mark or lack of one, and the
   * others are rebuilt; without it, that stops the rebuild there, the modules before it rebuilt and marked, it and
   * those after it as they were.
   */
  rebuild({ modules, failed }: { modules?: Iterable<string>; failed?: RowsFailed } = {}): Record<string, PushCounts> {
    const counts: Record<string, PushCounts> = {};
    for (const module of modules ?? this.modules.keys()) {
      let unread = false;
      try {
        const made = transaction(this.calendar, () => {
          unread = true;
          const rows = this.expected(undefined, [module]).get(module);
          unread = false;
          if (!rows) return null;
          const pushed = this.sink.replace(module, rows);
          setCalendarMeta(this.calendar, builtKey(module), new Date().toISOString());
          return pushed;
        });
        if (made) counts[module] = made;
      } catch (error) {
        if (!failed) throw error;
        failed(module, error instanceof Error ? error : new Error(String(error)), unread);
      }
    }
    return counts;
  }

  /**
   * What a rebuild would change: none when the pushes have kept the calendar what the stores hold. A module switched off
   * or broken is left out, and, given the modules `installed` in this checkout (on, off or broken), so is one that is
   * none of them, whose rows are `absent`'s.
   */
  drift(installed?: ReadonlySet<string>): Drift[] {
    const drift: Drift[] = [];
    const expected = this.expected();
    const here = installed && this.here(installed);
    for (const module of new Set([...expected.keys(), ...this.sink.modules()])) {
      if (this.off.has(module) || (here && !here.has(module))) continue;
      const stored = new Map(this.sink.rowsOf(module).map((row) => [keyOf(row), row]));
      const wanted = new Map((expected.get(module) ?? []).map((row) => [keyOf(row), row]));
      for (const [key, row] of wanted) {
        const have = stored.get(key);
        if (!have) drift.push({ module, origin: row.origin, nativeId: row.nativeId, kind: row.kind, change: "missing" });
        else if (rowText(have) !== rowText(row)) drift.push({ module, origin: row.origin, nativeId: row.nativeId, kind: row.kind, change: "differs" });
      }
      for (const [key, row] of stored) if (!wanted.has(key)) drift.push({ module, origin: row.origin, nativeId: row.nativeId, kind: row.kind, change: "extra" });
    }
    return drift;
  }

  /** The rows of each module the calendar holds that is not among `installed` (the modules of this checkout, on, off or broken), A to Z: left as they are by drift and by a rebuild. */
  absent(installed: ReadonlySet<string>): AbsentRows[] {
    const here = this.here(installed);
    return this.sink.modules().filter((module) => !here.has(module)).map((module) => ({ module, rows: this.sink.count(module) }));
  }

  /** `installed`, with every module this push asks or knows switched off: what is here, whoever named it. */
  private here(installed: ReadonlySet<string>): ReadonlySet<string> {
    return new Set([...installed, ...this.modules.keys(), ...this.off]);
  }
}
