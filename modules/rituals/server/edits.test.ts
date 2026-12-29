// Editing a habit's day (edits.ts) through the core's one edit registry (server/edits/), and the Daily tab's
// ticks, on a made-up store only, each change ritualctl's own requests: a habit done set not done from its row in the
// Rituals table (its doings removed, as rituals asks, so the row leaves the table) and the undo that puts both back,
// times and all; its undo refused once the habit has changed again; lights-out ticked done on its first day asked, and
// refused on a day before it joined the ritual; a wall sit left to rituals; an undo refused once a doing is logged
// since, and allowed again once its undo is undone; two edits at once, each its own number; and the calendar the
// store's rows after each. The edits' requests are answered in this process (tests/helpers/ritualctlHere.ts), but the
// two at once, which are ritualctl's own processes.

import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { answering, Effect, ForbiddenError, InvalidInputError, NotFoundError, UnavailableError, wallClock } from "life-archive/sdk/server.ts";
import { testingLifeArchive, type TableEdits, type TestingLifeArchive } from "life-archive/sdk/testing.ts";
import { addDays } from "life-archive/sdk/wire.ts";
import { writeMadeUpRituals } from "../fixtures/rituals.ts";
import rituals from "../module.ts";
import { ritualctl } from "./agents.ts";
import { habitRows, ritualsRows, tickId } from "./calendar.ts";
import { ritualsTicker } from "./edits.ts";
import { HABITS_TAB } from "./habitsTab.ts";
import { readRitualsNow, ritualsRoot, STORE_FILE } from "./view.ts";

/** Whether a request starts ritualctl's own process, as the server's does, rather than being answered in this one. */
const own = vi.hoisted(() => ({ processes: false }));
vi.mock("./agents.ts", async (original) => {
  const agents = await original<typeof import("./agents.ts")>();
  const { ritualctlHere } = await import("../tests/helpers/ritualctlHere.ts");
  return { ...agents, ritualctl: ((folder, request) => (own.processes ? agents.ritualctl(folder, request) : ritualctlHere(folder, request))) satisfies typeof agents.ritualctl };
});

const SOURCE = { surface: "app", who: null, why: null } as const;
const HABITS = HABITS_TAB.spec.kind;
// 03:00 UTC is 14:00 in Melbourne on 9 November 2026: the made-up store's four weeks end on it, and lights-out joined
// the ritual ten days before (the fixture's since), so the store's oldest days come before it, and every day of it is
// closed by the time the edits are made.
const NOW = Date.parse("2026-11-09T03:00:00Z");
const LIGHTS_OUT_SINCE = addDays("2026-11-09", -10);
const refusal = <A, E>(effect: Effect.Effect<A, E>) =>
  Effect.runPromise(effect.pipe(answering(NotFoundError, InvalidInputError, UnavailableError, ForbiddenError), Effect.flip)) as Promise<Error>;

let root: string;
let folder: string;
let life: TestingLifeArchive;
let edits: TableEdits;
let tick: ReturnType<typeof ritualsTicker>;

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "life-archive-ritual-edits-"));
  folder = join(root, "data");
  await mkdir(folder, { recursive: true });
  await writeMadeUpRituals(ritualsRoot(folder), NOW);
  life = await testingLifeArchive(folder, rituals);
  edits = life.edits();
  tick = ritualsTicker(life.module.context);
}, 60_000);

afterAll(async () => {
  life.close();
  await rm(root, { recursive: true, force: true });
});

const view = () => readRitualsNow(folder)!;
const statusOf = (date: string, habit: string) => view().daily.rows.find((row) => row.date === date)?.cells[habit]?.status;
const rowId = (nativeId: string) => String((life.archive.calendarDb.prepare("SELECT id FROM event WHERE native_id = ?").get(nativeId) as { id: number }).id);
const dayRow = (date: string) => rowId(`day/${date}`);
/** The Rituals table's row of a habit done on `date`: its first doing's, or its tick's when the day has none. */
const habitRow = (date: string, habit: string) => rowId(habitRows(view()).find((row) => row.facts.date === date && row.facts.habit === habit)!.nativeId);
const drift = () => life.archive.calendar.drift().map((d) => `${d.nativeId}: ${d.change}`);
const doings = (date: string, habit: string) => view().events.filter((e) => e.date === date && e.habit === habit).map((e) => [e.done_at, e.basis]);
/** The habits ticked done or not, which the table and the tab change (a seconds habit is rituals' own). */
const ticks = () => view().habits.filter((habit) => habit.measure === "tick").map((habit) => habit.id);
/** The closed days' habits of `status`, oldest last, as rituals lists them. */
const closedWith = (status: string) =>
  view().daily.rows.filter((row) => row.period === "closed").flatMap((row) => ticks().filter((h) => row.cells[h]?.status === status).map((habit) => ({ date: row.date, habit })));
/** An instant within the ritual day `date`, as the tab sends a tap's. */
const tapOn = (date: string, time = "21:30") => new Date(wallClock(date, time)).toISOString().replace(".000Z", "Z");

/** A closed day with a habit done and a doing of it on record. */
const doneWithDoings = (index = 0) => closedWith("done").filter(({ date, habit }) => doings(date, habit).length > 0)[index]!;

describe("editing a habit's day", () => {
  it("sets a habit done not done, its doings taken off as rituals asks, and its undo puts both back", async () => {
    const done = doneWithDoings();
    const before = doings(done.date, done.habit);
    const row = habitRow(done.date, done.habit);
    expect(edits.state(HABITS, row).fields.done).toEqual({ value: "done" });
    const changed = await Effect.runPromise(edits.edit(HABITS, row, "done", "not_done", SOURCE));
    expect(changed.gone).toBe(true);
    expect(statusOf(done.date, done.habit)).toBe("not_done");
    expect(doings(done.date, done.habit)).toEqual([]);
    // The calendar is the store's at once: the day's summary says so, and the doings' rows are gone.
    const summary = JSON.parse((life.archive.calendarDb.prepare("SELECT summary FROM event WHERE id = ?").get(Number(dayRow(done.date))) as { summary: string }).summary) as { notDone: string[] };
    expect(summary.notDone).toContain(done.habit);
    expect(drift()).toEqual([]);

    const undone = await Effect.runPromise(edits.undo(changed.edit!, SOURCE));
    expect(undone.state!.fields.done).toEqual({ value: "done" });
    expect(doings(done.date, done.habit)).toEqual(before);
    expect(drift()).toEqual([]);
    expect(await refusal(edits.undo(changed.edit!, SOURCE))).toBeInstanceOf(UnavailableError);
  }, 60_000);

  it("sets a habit done not done, and refuses its undo once the habit has changed again", async () => {
    const done = doneWithDoings(1);
    const changed = await Effect.runPromise(edits.edit(HABITS, habitRow(done.date, done.habit), "done", "not_done", SOURCE));
    expect(statusOf(done.date, done.habit)).toBe("not_done");
    expect(edits.list({ kind: HABITS })[0]).toMatchObject({ label: expect.any(String), before: "Done", after: "Not done" });
    // Ticked done again on the Daily tab: the edit no longer stands as it left the habit.
    await Effect.runPromise(tick(done.date, done.habit, true, tapOn(done.date)));
    expect(statusOf(done.date, done.habit)).toBe("done");
    expect(await refusal(edits.undo(changed.edit!, SOURCE))).toBeInstanceOf(UnavailableError);
    expect(drift()).toEqual([]);
  }, 60_000);

  it("sets a habit done's own row not done, from its drawer as the Calendar opens it: the row leaves the Rituals table", async () => {
    const habit = habitRows(view()).find((row) => !row.facts.tick && row.facts.habit !== "wall_sit")!;
    const id = rowId(habit.nativeId);
    expect(edits.state(HABITS, id).fields.done).toEqual({ value: "done" });
    const changed = await Effect.runPromise(edits.edit(HABITS, id, "done", "not_done", SOURCE));
    expect(changed.gone).toBe(true);
    expect(statusOf(String(habit.facts.date), String(habit.facts.habit))).toBe("not_done");
    const back = await Effect.runPromise(edits.undo(changed.edit!, SOURCE));
    expect(back.gone).toBe(false);
    expect(drift()).toEqual([]);
  }, 60_000);

  it("ticks lights-out done on a day it is asked (its first, closed not done), and refuses a day before it joined the ritual", async () => {
    expect(statusOf(LIGHTS_OUT_SINCE, "lights_out")).toBe("not_done");
    const at = tapOn(LIGHTS_OUT_SINCE);
    expect(await Effect.runPromise(tick(LIGHTS_OUT_SINCE, "lights_out", true, at))).toEqual({ value: "done" });
    expect(statusOf(LIGHTS_OUT_SINCE, "lights_out")).toBe("done");
    // The tap is his own report: done at its moment (his stated time), before midnight, so on time.
    expect(doings(LIGHTS_OUT_SINCE, "lights_out").map(([doneAt, basis]) => [Date.parse(doneAt!), basis])).toEqual([[Date.parse(at), "user_stated"]]);
    expect(view().daily.rows.find((r) => r.date === LIGHTS_OUT_SINCE)!.cells.lights_out!.deadline).toMatchObject({ on_time: true, time_basis: "user_stated" });
    expect(drift()).toEqual([]);
    const before = addDays(LIGHTS_OUT_SINCE, -1);
    expect(view().daily.rows.find((r) => r.date === before)?.cells.lights_out?.basis).toBe("not_started");
    expect(await refusal(tick(before, "lights_out", true, tapOn(before)))).toMatchObject({ message: expect.stringMatching(/not asked/) });
    expect(statusOf(before, "lights_out")).toBe("not_applicable");
  }, 60_000);

  it("gives a page of the grid the locks each row's state says, on one read of the view", () => {
    const ids = habitRows(view()).slice(0, 20).map((row) => rowId(row.nativeId));
    const locks = edits.locks(HABITS, ids);
    for (const id of ids) {
      const locked = Object.fromEntries(Object.entries(edits.state(HABITS, id).fields).flatMap(([key, field]) => (field.locked ? [[key, field.locked]] : [])));
      expect(locks[id], id).toEqual(locked);
    }
  });

  it("leaves a wall sit to rituals, and refuses what a habit's day does not take", async () => {
    const held = habitRows(view()).find((row) => row.facts.habit === "wall_sit")!;
    const id = rowId(held.nativeId);
    expect(edits.state(HABITS, id).fields.done).toMatchObject({ value: null, locked: expect.stringMatching(/seconds/) });
    expect(await refusal(edits.edit(HABITS, id, "done", "not_done", SOURCE))).toBeInstanceOf(ForbiddenError);
    expect(await refusal(tick(String(held.facts.date), "wall_sit", true, tapOn(String(held.facts.date))))).toBeInstanceOf(InvalidInputError);
    const done = doneWithDoings();
    expect(await refusal(edits.edit(HABITS, habitRow(done.date, done.habit), "done", "maybe", SOURCE))).toBeInstanceOf(InvalidInputError);
    // The Ritual days table is only read: a habit's day is changed from its row in the Rituals table, or ticked on the tab.
    expect(await refusal(edits.edit("ritual-days", dayRow(done.date), done.habit, "not_done", SOURCE))).toBeInstanceOf(ForbiddenError);
  });

  it("refuses an undo once a doing has been logged since, though the tick is as the undo left it", async () => {
    const { date, habit } = doneWithDoings(2);
    const changed = await Effect.runPromise(edits.edit(HABITS, habitRow(date, habit), "done", "not_done", SOURCE));
    const undone = await Effect.runPromise(edits.undo(changed.edit!, SOURCE));
    expect(statusOf(date, habit)).toBe("done");
    // The bot logs a doing of it since: the tick stays done, and undoing the undo would remove the doing.
    const events = async () => ((await Effect.runPromise(ritualctl(folder, { op: "habit_events", from: date, to: date, habit }))) as { records: unknown[] }).records;
    const left = (await events()).length;
    await Effect.runPromise(ritualctl(folder, {
      op: "ritual_put", date, patch: {}, events: [{ habit, done_at: null, basis: "unknown" }],
      request_id: `made-up-bot-${Date.now()}:ritual`, source_text: `Made-up words. Source ID made-up-bot. Received at ${new Date().toISOString()}.`,
    }));
    expect(await events()).toHaveLength(left + 1);
    expect(await refusal(edits.undo(undone.edit!, SOURCE))).toMatchObject({ message: expect.stringMatching(/a doing logged or removed since/) });
    expect(await events()).toHaveLength(left + 1);
    expect(statusOf(date, habit)).toBe("done");
  }, 60_000);

  it("undoes a habit set not done that was ticked with no doings back to ticked with none, inventing no doing", async () => {
    const { date, habit } = closedWith("not_done")[2]!;
    const ask = (request: Record<string, unknown>) => Effect.runPromise(ritualctl(folder, request)) as Promise<{ records: Array<{ id: string; revision: number }> }>;
    const said = (step: string) => ({ request_id: `made-up-old-tick-${Date.now()}:${step}`, source_text: `Made-up words. Source ID made-up-old-tick. Received at ${new Date().toISOString()}.` });
    // A tick from before rituals kept doings: ticked, then its one doing removed, which leaves the tick.
    const day = (await ask({ op: "rituals", from: date, to: date })).records[0]!;
    await ask({ op: "correct", entity: "rituals", id: date, patch: { [habit]: true }, events: [{ habit, done_at: null, basis: "unknown" }], expected_revision: day.revision, reason: "Made-up old tick", ...said("tick") });
    const event = (await ask({ op: "habit_events", from: date, to: date, habit })).records[0]!;
    await ask({ op: "habit_event_remove", id: event.id, expected_revision: event.revision, reason: "Made-up old tick had none", ...said("bare") });
    expect([statusOf(date, habit), doings(date, habit)]).toEqual(["done", []]);

    // Its row in the Rituals table is the tick's, with no doing behind it, once the calendar has the store's rows (as the watch pushes them).
    life.module.context.calendar.replace(ritualsRows(view()));
    const changed = await Effect.runPromise(edits.edit(HABITS, rowId(tickId(date, habit)), "done", "not_done", SOURCE));
    expect(statusOf(date, habit)).toBe("not_done");
    const undone = await Effect.runPromise(edits.undo(changed.edit!, SOURCE));
    expect(undone.state!.fields.done).toEqual({ value: "done" });
    expect([statusOf(date, habit), doings(date, habit)]).toEqual(["done", []]);
    expect(drift()).toEqual([]);
    // Rituals takes a restore only of what the day had: a correct that claims one with another value is refused.
    const now = (await ask({ op: "rituals", from: date, to: date })).records[0]!;
    const history = (await Effect.runPromise(ritualctl(folder, { op: "history", entity: "rituals", id: date }))) as Array<{ id: number; after_json: string }>;
    const takenOff = history.findLast((c) => JSON.parse(c.after_json)[habit] === false)!;
    expect(await refusal(ritualctl(folder, { op: "correct", entity: "rituals", id: date, patch: { [habit]: false }, restores: takenOff.id, expected_revision: now.revision, reason: "Made-up", ...said("wrong") }))).toMatchObject({ message: expect.stringMatching(/puts back only what the day had/) });
  }, 60_000);

  it("undoes a habit set not done back to a timed doing told since 18 November, with when it was told", async () => {
    const eventsOn = (date: string, habit: string) => view().events.filter((e) => e.date === date && e.habit === habit);
    const day = closedWith("done").find(({ date, habit }) => eventsOn(date, habit).some((e) => e.done_at !== null && e.received_at !== null))!;
    const { date, habit } = day;
    const told = () => eventsOn(date, habit).map((e) => [e.done_at, e.basis, e.received_at]);
    const before = told();
    expect(before.some(([doneAt, , received]) => doneAt !== null && received !== null)).toBe(true);
    const changed = await Effect.runPromise(edits.edit(HABITS, habitRow(date, habit), "done", "not_done", SOURCE));
    expect(doings(date, habit)).toEqual([]);
    await Effect.runPromise(edits.undo(changed.edit!, SOURCE));
    expect(told()).toEqual(before);
    expect(drift()).toEqual([]);
  }, 60_000);

  it("undoes a habit set not done back to a doing whose time was read from his recorded data, with where it was read", async () => {
    const { date, habit } = closedWith("not_done")[4]!;
    const ask = (request: Record<string, unknown>) => Effect.runPromise(ritualctl(folder, request)) as Promise<{ records: Array<{ revision: number }> }>;
    const said = (step: string) => ({ request_id: `made-up-recorded-${Date.now()}:${step}`, source_text: `Made-up words. Source ID made-up-recorded. Received at ${new Date().toISOString()}.` });
    const source = "location history: recorder trip trip-from-made-up-visit, 07:42 to 08:15";
    const day = (await ask({ op: "rituals", from: date, to: date })).records[0]!;
    await ask({ op: "correct", entity: "rituals", id: date, patch: { [habit]: true }, events: [{ habit, done_at: tapOn(date, "08:15"), basis: "data_recorded", time_source: source }], expected_revision: day.revision, reason: "Made-up recorded doing", ...said("tick") });
    const recorded = () => view().events.filter((e) => e.date === date && e.habit === habit).map((e) => [e.done_at, e.basis, e.time_source]);
    const before = recorded();
    expect(before).toEqual([[expect.any(String), "data_recorded", source]]);
    life.module.context.calendar.replace(ritualsRows(view()));
    const changed = await Effect.runPromise(edits.edit(HABITS, habitRow(date, habit), "done", "not_done", SOURCE));
    expect(recorded()).toEqual([]);
    await Effect.runPromise(edits.undo(changed.edit!, SOURCE));
    expect([statusOf(date, habit), recorded()]).toEqual(["done", before]);
  }, 60_000);

  it("undoes a habit set not done back to its doings as first recorded: their times, a receipt's kept as recorded before 18 November, and when each was told, unknown for those from before", async () => {
    const eventsOn = (date: string, habit: string) => view().events.filter((e) => e.date === date && e.habit === habit);
    const day = closedWith("done").find(({ date, habit }) => eventsOn(date, habit).length >= 2 && eventsOn(date, habit).some((e) => e.done_at !== null && e.basis === "user_stated"))!;
    const { date, habit } = day;
    const timed = eventsOn(date, habit).find((e) => e.done_at !== null && e.basis === "user_stated")!;
    const other = eventsOn(date, habit).find((e) => e.id !== timed.id)!;
    const told = () => eventsOn(date, habit).map((e) => [e.done_at, e.basis, e.received_at]);
    // Doings recorded before 18 November, when the store kept no told time: one with its receipt as its time (basis
    // message_received), and one as it was.
    const store = new DatabaseSync(join(ritualsRoot(folder), STORE_FILE));
    store.prepare("UPDATE habit_events SET basis='message_received', received_at=NULL WHERE id=?").run(timed.id);
    store.prepare("UPDATE habit_events SET received_at=NULL WHERE id=?").run(other.id);
    store.close();
    const before = told();
    expect(before.filter(([, , received]) => received === null)).toHaveLength(2);
    const changed = await Effect.runPromise(edits.edit(HABITS, habitRow(date, habit), "done", "not_done", SOURCE));
    expect(doings(date, habit)).toEqual([]);
    await Effect.runPromise(edits.undo(changed.edit!, SOURCE));
    // Each as it was before the edit: those told since keep when they were told, not the undo's moment or a sibling's
    // receipt, and those from before have none still.
    expect(told()).toEqual(before);
    expect(drift()).toEqual([]);

    // A receipt kept before it held when a doing was told puts it back as not known.
    const again = await Effect.runPromise(edits.edit(HABITS, habitRow(date, habit), "done", "not_done", SOURCE));
    expect(again.edit).not.toBeNull();
    const record = ((await Effect.runPromise(ritualctl(folder, { op: "rituals", from: date, to: date }))) as { records: Array<{ revision: number }> }).records[0]!;
    const history = (await Effect.runPromise(ritualctl(folder, { op: "history", entity: "rituals", id: date }))) as Array<{ id: number; after_json: string }>;
    const takenOff = history.findLast((c) => JSON.parse(c.after_json)[habit] === false)!;
    await Effect.runPromise(ritualctl(folder, {
      op: "correct", entity: "rituals", id: date, patch: { [habit]: true }, restores: takenOff.id, events: [{ habit, done_at: null, basis: "unknown" }],
      expected_revision: record.revision, reason: "Made-up undo from an old receipt",
      request_id: `made-up-old-receipt-${Date.now()}:correct`, source_text: `Made-up words. Source ID made-up-old-receipt. Received at ${new Date().toISOString()}.`,
    }));
    expect(told()).toEqual([[null, "unknown", null]]);

    // When a doing put back was told is the store's to say, from its audit of the doing removed, never the request's.
    const store2 = new DatabaseSync(join(ritualsRoot(folder), STORE_FILE));
    store2.prepare("UPDATE habit_events SET received_at='2026-10-01T09:00:00Z' WHERE date=? AND habit=?").run(date, habit);
    store2.close();
    life.module.context.calendar.replace(ritualsRows(view()));
    const third = await Effect.runPromise(edits.edit(HABITS, habitRow(date, habit), "done", "not_done", SOURCE));
    expect(third.edit).not.toBeNull();
    const day3 = ((await Effect.runPromise(ritualctl(folder, { op: "rituals", from: date, to: date }))) as { records: Array<{ revision: number }> }).records[0]!;
    const history3 = (await Effect.runPromise(ritualctl(folder, { op: "history", entity: "rituals", id: date }))) as Array<{ id: number; after_json: string }>;
    const takenOff3 = history3.findLast((c) => JSON.parse(c.after_json)[habit] === false)!;
    const restore = (event: Record<string, unknown>, step: string) => ritualctl(folder, {
      op: "correct", entity: "rituals", id: date, patch: { [habit]: true }, restores: takenOff3.id, events: [{ habit, done_at: null, basis: "unknown", ...event }],
      expected_revision: day3.revision, reason: "Made-up undo",
      request_id: `made-up-told-${Date.now()}:${step}`, source_text: `Made-up words. Source ID made-up-told. Received at ${new Date().toISOString()}.`,
    });
    expect(await refusal(restore({ received_at: "2001-01-01T00:00:00Z" }, "forged"))).toMatchObject({ message: expect.stringMatching(/An event has only habit, done_at, basis and time_source/) });
    await Effect.runPromise(restore({}, "kept"));
    expect(told().map(([at, basis, received]) => [at, basis, Date.parse(String(received))])).toEqual([[null, "unknown", Date.parse("2026-10-01T09:00:00Z")]]);

    // A doing the undone change never took off is not told by an older removal of a doing like it.
    const store3 = new DatabaseSync(join(ritualsRoot(folder), STORE_FILE));
    store3.prepare("DELETE FROM habit_events WHERE date=? AND habit=?").run(date, habit);
    store3.close();
    life.module.context.calendar.replace(ritualsRows(view()));
    const fourth = await Effect.runPromise(edits.edit(HABITS, habitRow(date, habit), "done", "not_done", SOURCE));
    expect(fourth.edit).not.toBeNull();
    const day4 = ((await Effect.runPromise(ritualctl(folder, { op: "rituals", from: date, to: date }))) as { records: Array<{ revision: number }> }).records[0]!;
    const history4 = (await Effect.runPromise(ritualctl(folder, { op: "history", entity: "rituals", id: date }))) as Array<{ id: number; after_json: string }>;
    await Effect.runPromise(ritualctl(folder, {
      op: "correct", entity: "rituals", id: date, patch: { [habit]: true }, restores: history4.findLast((c) => JSON.parse(c.after_json)[habit] === false)!.id,
      events: [{ habit, done_at: null, basis: "unknown" }], expected_revision: day4.revision, reason: "Made-up undo",
      request_id: `made-up-unrelated-${Date.now()}:correct`, source_text: `Made-up words. Source ID made-up-unrelated. Received at ${new Date().toISOString()}.`,
    }));
    expect(told()).toEqual([[null, "unknown", null]]);
  }, 60_000);

  it("undoes the edit's own change, not a later one alike: a doing put back keeps when it was told", async () => {
    const { date, habit } = closedWith("done").filter((d) => doings(d.date, d.habit).length === 1)[3]!;
    const told = () => view().events.filter((e) => e.date === date && e.habit === habit).map((e) => [e.done_at, e.basis, e.received_at]);
    const store = new DatabaseSync(join(ritualsRoot(folder), STORE_FILE));
    store.prepare("UPDATE habit_events SET done_at=NULL, basis='unknown', received_at='2026-10-01T08:00:00Z' WHERE date=? AND habit=?").run(date, habit);
    store.close();
    life.module.context.calendar.replace(ritualsRows(view()));
    const ask = (request: Record<string, unknown>) => Effect.runPromise(ritualctl(folder, request)) as Promise<{ records: Array<{ id: string; revision: number }> }>;
    const said = (step: string) => ({ request_id: `made-up-agent-${date}-${habit}:${step}`, source_text: "Made-up words. Source ID made-up-agent. Received at 2026-10-02T20:00:00Z." });
    // The table takes it off, its doing with it; an agent ticks it again with another doing like it, told at 20:00, then
    // takes that doing off and the tick with it.
    const changed = await Effect.runPromise(edits.edit(HABITS, habitRow(date, habit), "done", "not_done", SOURCE));
    const ticked = (await ask({ op: "rituals", from: date, to: date })).records[0]!;
    await ask({ op: "correct", entity: "rituals", id: date, patch: { [habit]: true }, events: [{ habit, done_at: null, basis: "unknown" }], expected_revision: ticked.revision, reason: "Made-up tick again", ...said("tick") });
    const other = (await ask({ op: "habit_events", from: date, to: date, habit })).records[0]!;
    await ask({ op: "habit_event_remove", id: other.id, expected_revision: other.revision, reason: "Made-up", ...said("remove") });
    const unticked = (await ask({ op: "rituals", from: date, to: date })).records[0]!;
    await ask({ op: "correct", entity: "rituals", id: date, patch: { [habit]: false }, expected_revision: unticked.revision, reason: "Made-up take back", ...said("untick") });
    // The table's undo puts its own doing back as it was told, at 08:00, never the agent's 20:00.
    await Effect.runPromise(edits.undo(changed.edit!, SOURCE));
    expect(told().map(([at, basis, received]) => [at, basis, Date.parse(String(received))])).toEqual([[null, "unknown", Date.parse("2026-10-01T08:00:00Z")]]);
  }, 60_000);

  it("undoes an edit again once its undo is undone", async () => {
    const done = doneWithDoings();
    const changed = await Effect.runPromise(edits.edit(HABITS, habitRow(done.date, done.habit), "done", "not_done", SOURCE));
    const undone = await Effect.runPromise(edits.undo(changed.edit!, SOURCE));
    expect(await refusal(edits.undo(changed.edit!, SOURCE))).toMatchObject({ message: expect.stringMatching(new RegExp(`undone by #${undone.edit}`)) });
    await Effect.runPromise(edits.undo(undone.edit!, SOURCE));
    expect(statusOf(done.date, done.habit)).toBe("not_done");
    // The edit stands again, so it can be undone again.
    await Effect.runPromise(edits.undo(changed.edit!, SOURCE));
    expect(statusOf(done.date, done.habit)).toBe("done");
    expect(drift()).toEqual([]);
  }, 60_000);

  it("gives two edits made at once, by ritualctl's own processes, numbers and request ids of their own", async () => {
    own.processes = true;
    // One habit of each of two days, each with a doing of its own on record.
    const withDoings = closedWith("done").filter(({ date, habit }) => doings(date, habit).length > 0);
    const two = withDoings.filter(({ date }, i) => withDoings.findIndex((other) => other.date === date) === i).slice(-2);
    expect(two).toHaveLength(2);
    const ids = two.map(({ date, habit }) => habitRow(date, habit));
    const [a, b] = await Effect.runPromise(Effect.all(ids.map((id) => edits.edit(HABITS, id, "done", "not_done", SOURCE)), { concurrency: "unbounded" }));
    expect(a!.edit).not.toBeNull();
    expect(b!.edit).not.toBeNull();
    expect(a!.edit).not.toBe(b!.edit);
    for (const { date, habit } of two) expect(statusOf(date, habit)).toBe("not_done");
  }, 60_000);
});
