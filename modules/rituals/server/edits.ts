// Rituals' editor (sdk/server.ts's `edits`; the core's server/edits/): a habit's day set done or not done, from a row of
// the Rituals table (habitsTab.ts: a habit done, its drawer opened from the Calendar's card too), and the same write for
// a tick on the Daily tab (ritualsTicker, its route in http.ts). The store is rituals' own and written by
// ritualctl alone, so every change is ritualctl's requests (agents.ts's ritualctl), with rituals' rules, revisions,
// backups and audit:
//
//   done      a day rituals has a record of: `correct` the habit true; a day it has none: `ritual_put` it true, with a
//             doing (of unknown time from the tables; at the tap's moment from the tab), as rituals asks of a tick
//             (HANDOFF.md's "Habit times")
//   not done  its doings that day removed first (`habit_event_remove`, as rituals refuses to un-tick under them), then
//             `correct` it false, or `ritual_put` it false on a day with no record
//
// A habit is written by its field (the key a day's record uses for it, from rituals' habit list). Each request's id is
// the edit's attempt's (life-archive-edit-<n>-<attempt>/<step>, or life-archive-tick-<attempt>/<step>), its source text
// says where the change was made, and an edit's receipt keeps what the habit was (true, false or not reported) and the
// doings removed, with their times, so an undo puts back both: refused when the habit, or its doings that day, have
// changed since. After either, the module's rows are pushed into the calendar at once, as the watch (watch.ts) would on
// its next look. A seconds habit is its time held, logged through rituals itself, so it is not changed here.

import { randomUUID } from "node:crypto";
import {
  Effect, InvalidInputError, NotFoundError, UnavailableError,
  type Applied, type EditMeta, type EditRow, type EditValue, type FieldState, type ModuleContext, type ModuleLive, type TableEditor,
} from "life-archive/sdk/server.ts";
import { habitRows, ritualsRows } from "./calendar.ts";
import { HABITS_TAB } from "./habitsTab.ts";
import { ritualctl } from "./agents.ts";
import { readRitualsNow } from "./view.ts";
import type { RitualsView } from "../wire.ts";

/** A habit as a day's record keeps it: true, false, or null for not reported. */
type Raw = boolean | null;

interface DayRecord {
  date: string;
  revision: number;
  [habit: string]: unknown;
}

interface HabitEvent {
  id: string;
  date: string;
  habit: string;
  done_at: string | null;
  basis: string;
  time_source?: string | null;
  revision: number;
}

/** What the receipt keeps of a change: the day and habit, what it was and became in the record, the doings it removed and those it left. */
interface Receipt {
  date: string;
  habit: string;
  raw: Raw;
  now: Raw;
  /** Each as first recorded; rituals keeps when each was told in its own audit, and puts that back with it. */
  removed: Array<{ done_at: string | null; basis: string; time_source?: string | null }>;
  /** The ids of the doings it left that day (absent from a receipt kept before undo checked them). */
  left?: string[];
  /** The revision of the day's change it made (absent from a receipt kept before it was kept, or when it changed nothing). */
  change?: number;
}

/** An edit's meta with the attempt's own id, for its requests' ids. */
type Attempt = EditMeta & { attempt: string };

const HELD_LOCKED = "a habit measured in seconds is its time held: log it through rituals";

/** A request's provenance, as rituals asks every write to carry it: its id and its words. */
type Said = (step: string) => { readonly request_id: string; readonly source_text: string };

/** The writes both the editor and the tab's ticks make, for the store of the archive kept at `folder`. */
function ritualsWriter({ folder, calendar }: Pick<ModuleContext & ModuleLive, "folder" | "calendar">) {
  /** ritualctl's answer, or its refusal as a route error. */
  const ask = (request: Record<string, unknown>) =>
    ritualctl(folder, request).pipe(Effect.mapError((refused) => new UnavailableError(refused.message))) as Effect.Effect<Record<string, unknown>, UnavailableError>;

  const recordOf = (date: string) =>
    Effect.map(ask({ op: "rituals", from: date, to: date }), (answer) => ((answer.records ?? []) as DayRecord[]).find((r) => r.date === date) ?? null);

  const eventsOf = (date: string, habit: string) =>
    Effect.map(ask({ op: "habit_events", from: date, to: date, habit }), (answer) => ((answer.records ?? []) as HabitEvent[]).filter((e) => e.date === date && e.habit === habit));

  /** The key a day's record uses for `habit`: its field on rituals' list (its id for one the list no longer has). */
  const fieldOf = (habit: string, view = readRitualsNow(folder)): string => view?.habits.find((h) => h.id === habit)?.field ?? habit;

  /** Whether `habit` is measured in seconds, so changed through rituals itself. */
  const heldTime = (habit: string, view = readRitualsNow(folder)): boolean => view?.habits.find((h) => h.id === habit)?.measure === "seconds";

  /**
   * Sets `habit` of `date` to `to` in the record (true, false or null), removing its doings first when it is taken off;
   * what was removed, and the revision of the day's change made (none when the day already had it). Set done, it comes with its doings (rituals asks a tick's time with it): `doings`, each as first
   * recorded, else one whose time is not known (the captain's click says it was done, not when). One that `restores`
   * the state before a change of the day (an undo) sends that change's revision, and rituals takes the doings it sends
   * as first recorded (none, for a tick that had none).
   */
  const setRaw = (date: string, habit: string, to: Raw, said: Said, reason: string, doings: Receipt["removed"] = [], restores?: number) =>
    Effect.gen(function* () {
      const field = fieldOf(habit);
      const events = (doings.length > 0 ? doings : [{ done_at: null, basis: "unknown" }]).map(({ done_at, basis, time_source }) => ({ habit, done_at, basis, ...(time_source ? { time_source } : {}) }));
      // A doing known from a message's receipt says that receipt's instant, as rituals asks of it.
      const receipts = doings.flatMap((doing) => (doing.basis === "message_received" && doing.done_at ? [` Received at ${doing.done_at}, as first recorded.`] : [])).join("");
      const timed = (step: string) => {
        const provenance = said(step);
        if (to !== true) return provenance;
        return { ...(restores !== undefined ? { restores } : {}), ...(doings.length > 0 || restores === undefined ? { events } : {}), ...provenance, source_text: `${provenance.source_text}${receipts}` };
      };
      const removed: Receipt["removed"] = [];
      let change: number | undefined;
      if (to !== true) {
        for (const event of yield* eventsOf(date, habit)) {
          yield* ask({ op: "habit_event_remove", id: event.id, expected_revision: event.revision, reason, ...said(`remove-${event.id}`) });
          removed.push({ done_at: event.done_at, basis: event.basis, ...(event.time_source ? { time_source: event.time_source } : {}) });
        }
      }
      const record = yield* recordOf(date);
      if (record) {
        if ((record[field] ?? null) !== to) {
          change = (yield* ask({ op: "correct", entity: "rituals", id: date, patch: { [field]: to }, expected_revision: record.revision, reason, ...timed("correct") })).revision as number;
        }
      } else if (to !== null) {
        change = (yield* ask({ op: "ritual_put", date, patch: { [field]: to }, ...timed("put") })).revision as number;
      }
      return { removed, change };
    });

  /** The calendar's rituals rows made the store's again, at once. */
  const push = () =>
    Effect.sync(() => {
      const view = readRitualsNow(folder);
      if (view) calendar.replace(ritualsRows(view));
    });

  /** How `habit` stood on `date` in rituals' view: done, not done, not reported (null), or not asked (locked). */
  const standing = (date: string, habit: string, view = readRitualsNow(folder)): FieldState => {
    if (heldTime(habit, view)) return { value: null, locked: HELD_LOCKED };
    const listed = view?.habits.find((h) => h.id === habit);
    const notAsked = { value: null, locked: `${listed?.name ?? habit} was not asked on ${date}` };
    const cell = view?.daily.rows.find((row) => row.date === date)?.cells[habit];
    // A day with no row yet (a new store's first, or one after the last report) is asked as the habit's own days say.
    if (!cell) return listed && (listed.since ?? "") <= date && (listed.until === null || date <= listed.until) ? { value: null } : notAsked;
    if (cell.status === "not_applicable") return notAsked;
    return { value: cell.status === "done" ? "done" : cell.status === "not_done" ? "not_done" : null };
  };

  return { ask, recordOf, eventsOf, fieldOf, heldTime, setRaw, push, standing };
}

/**
 * The Daily tab's ticks: `habit` of `date` set done (a doing at the tap's moment: the owner's own tap on his
 * own page says it was done then, so it is his stated time, and rituals keeps the tap as when it was told too), or the
 * tick taken back to not reported.
 */
export function ritualsTicker(context: Pick<ModuleContext & ModuleLive, "folder" | "calendar">) {
  const writer = ritualsWriter(context);
  return (date: string, habit: string, done: boolean, at: string) =>
    Effect.gen(function* () {
      if (writer.heldTime(habit)) return yield* new InvalidInputError(HELD_LOCKED);
      const standing = writer.standing(date, habit);
      if (standing.locked) return yield* new InvalidInputError(standing.locked);
      const attempt = randomUUID().slice(0, 8);
      const words = done ? `${habit} on ${date} done, ticked on the Daily tab` : `${habit} on ${date} not reported, its tick taken back on the Daily tab`;
      const said: Said = (step) => ({
        request_id: `life-archive-tick-${attempt}/${step}`,
        source_text: `Ticked by the owner on the life archive's Daily tab: ${words}.${done ? ` Received at ${at}; the tap is the report.` : ""}`,
      });
      yield* writer.setRaw(date, habit, done ? true : null, said, "The owner changed it on the Daily tab", done ? [{ done_at: at, basis: "user_stated" }] : []);
      yield* writer.push();
      return writer.standing(date, habit);
    });
}

/** The editor of the Rituals table, for the store of the archive kept at `folder`. */
export function ritualsEditors(context: ModuleContext & ModuleLive): TableEditor[] {
  const { folder } = context;
  const { ask, eventsOf, recordOf, fieldOf, setRaw, push, standing } = ritualsWriter(context);

  /**
   * The request's provenance, as rituals asks every write to carry it: an id of this attempt's own, a fresh one for
   * every apply and undo (two edits at once, or one tried again after a failure part way, never send one id with two
   * payloads), and words saying what it was, naming its edit by the number the record reserved for it.
   */
  const said = (meta: Attempt, words: string): Said => (step) => ({
    request_id: `life-archive-edit-${meta.edit}-${meta.attempt}/${step}`,
    source_text: `Changed by the owner in the life archive's tables (edit #${meta.edit}${meta.who ? `, by ${meta.who}` : ""}): ${words}.${meta.why ? ` Their words: ${meta.why}` : ""}`,
  });
  const REASON = "The owner changed it in the life archive's tables";

  /** An apply's or an undo's own attempt. */
  const attempt = (meta: EditMeta): Attempt => ({ ...meta, attempt: randomUUID().slice(0, 8) });

  /** The day and habit a row is of: a habit done's own. */
  const habitOf = (row: EditRow, _field: string): { date: string; habit: string } | null => {
    if (row.kind !== "ritual_habit") return null;
    const view = readRitualsNow(folder);
    const found = view && habitRows(view).find((habit) => habit.nativeId === row.nativeId);
    return found ? { date: String(found.facts.date), habit: String(found.facts.habit) } : null;
  };

  /**
   * The revision of the change an undo takes back: the one the receipt kept, else (a receipt kept before it was) the
   * day's latest change that turned the habit from what the receipt kept (`raw`) to what the edit made it (`now`), whose
   * before rituals puts back as it was.
   */
  const changeUndone = (receipt: Receipt) =>
    Effect.gen(function* () {
      if (receipt.change !== undefined) return receipt.change;
      const changes = (yield* ask({ op: "history", entity: "rituals", id: receipt.date })) as unknown as Array<{ id: number; before_json: string | null; after_json: string | null }>;
      const field = fieldOf(receipt.habit);
      const habitIn = (json: string | null) => (json === null ? undefined : ((JSON.parse(json) as Record<string, unknown>)[field] ?? null));
      const change = changes.findLast((c) => habitIn(c.before_json) === receipt.raw && habitIn(c.after_json) === receipt.now);
      if (!change) return yield* new UnavailableError(`rituals has no record of the change to ${receipt.habit} on ${receipt.date} to put back`);
      return change.id;
    });

  /** The ids of `habit`'s doings on `date` now, in order. */
  const doingsOf = (date: string, habit: string) => Effect.map(eventsOf(date, habit), (events) => events.map((e) => e.id).sort());

  const apply = (row: EditRow, field: string, value: EditValue, meta: EditMeta) =>
    Effect.gen(function* () {
      const of = habitOf(row, field);
      if (!of) return yield* new NotFoundError(`rituals has no day for ${row.nativeId}`);
      const state = standing(of.date, of.habit);
      if (state.locked) return yield* new InvalidInputError(state.locked);
      const before = state.value;
      const raw = ((yield* recordOf(of.date))?.[fieldOf(of.habit)] ?? null) as Raw;
      const to = value === "done";
      const { removed, change } = yield* setRaw(of.date, of.habit, to, said(attempt(meta), `${of.habit} on ${of.date} ${to ? "done" : "not done"}`), REASON);
      const left = yield* doingsOf(of.date, of.habit);
      yield* push();
      const receipt = { date: of.date, habit: of.habit, raw, now: to, removed, left, ...(change !== undefined ? { change } : {}) } satisfies Receipt;
      return { before, after: standing(of.date, of.habit).value, receipt, changed: raw !== to } satisfies Applied;
    });

  const undo = (row: EditRow, _field: string, given: Readonly<Record<string, unknown>>, meta: EditMeta) =>
    Effect.gen(function* () {
      const receipt = given as unknown as Receipt;
      const before = standing(receipt.date, receipt.habit).value;
      const raw = ((yield* recordOf(receipt.date))?.[fieldOf(receipt.habit)] ?? null) as Raw;
      const changed = `${receipt.habit} on ${receipt.date} has changed since, so it was left as it is`;
      if (raw !== receipt.now) return yield* new UnavailableError(changed);
      // A doing logged since (the bot's, say) leaves the tick as it was, but an undo would remove it: refused too.
      if (receipt.left && (yield* doingsOf(receipt.date, receipt.habit)).join("\n") !== [...receipt.left].sort().join("\n")) {
        return yield* new UnavailableError(`${receipt.habit} on ${receipt.date} has a doing logged or removed since, so it was left as it is`);
      }
      const words = `${receipt.habit} on ${receipt.date} put back as it was`;
      const own = attempt(meta);
      // The doings the change removed come back with the tick, in the same write, each as rituals first recorded it: its
      // time, how the time was known and when it was told. A tick that had none (one from before rituals kept them) comes
      // back with none.
      const doings = receipt.raw === true ? receipt.removed : [];
      const restores = receipt.raw === true ? yield* changeUndone(receipt) : undefined;
      const { removed, change } = yield* setRaw(receipt.date, receipt.habit, receipt.raw, said(own, words), REASON, doings, restores);
      const left = yield* doingsOf(receipt.date, receipt.habit);
      yield* push();
      // A habit done's own row comes back keyed on its doing put back, which rituals gives an id of its own.
      const back = row.kind === "ritual_habit" ? habitRows(readRitualsNow(folder)!).find((r) => r.facts.date === receipt.date && r.facts.habit === receipt.habit) : undefined;
      return {
        before, after: standing(receipt.date, receipt.habit).value,
        receipt: { date: receipt.date, habit: receipt.habit, raw, now: receipt.raw, removed, left, ...(change !== undefined ? { change } : {}) } satisfies Receipt,
        ...(back ? { row: { origin: back.origin, nativeId: back.nativeId } } : {}),
      } satisfies Applied;
    });

  /**
   * An editor over `fields` (a row's fields on rituals' view, read once for each ask): its state one row's, its locks a
   * page of the grid's on one read of the view, as reading it is the whole store's.
   */
  const editor = (table: string, fields: (row: EditRow, view: RitualsView | null) => Record<string, FieldState> | null): TableEditor => ({
    table,
    state: (row) => fields(row, readRitualsNow(folder)),
    locked: (rows) => {
      const view = readRitualsNow(folder);
      return rows.map((row) => {
        const state = fields(row, view);
        return state && Object.fromEntries(Object.entries(state).flatMap(([key, field]) => (field.locked ? [[key, field.locked]] : [])));
      });
    },
    apply,
    undo,
  });

  return [
    editor(HABITS_TAB.spec.kind, (row, view) => {
      const found = row.kind === "ritual_habit" && view ? habitRows(view).find((habit) => habit.nativeId === row.nativeId) : undefined;
      return found ? { done: standing(String(found.facts.date), String(found.facts.habit), view) } : null;
    }),
  ];
}
