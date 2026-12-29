// The daily ritual's habits as a list each person sets (src/habits.ts, schema version 14), on made-up habits only: a
// new store keeps none, a habit is added with its name and measure (never a name the day or the dashboard keeps beside
// the habits, nor a field of its own), renamed, stopped from today on and asked again, removed only when nothing is
// recorded, and every change is audited like any write; a later import agrees with the list on what it gives and adds
// the rest as habit_add would; a day takes answers only for the habits on the list and only on the days each is asked,
// and a due-by time judges any habit.
import { expect, layer } from "@effect/vitest";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { Clock, Effect } from "effect";
import * as path from "node:path";
import { openStore } from "../src/store.ts";
import { readView } from "../src/view.ts";
import { stoppedAt } from "../fixtures/rituals.ts";
import { BUNDLE, messageOf, tempDirectory, untimed } from "./helpers/fixtures.ts";

// 03:00 UTC is 14:00 in Melbourne (AEDT, +11): Saturday 14 November 2026 is the open day, the 13th closed.
const NOW = Date.parse("2026-11-14T03:00:00Z");
const atNow = <A, E, R>(effect: Effect.Effect<A, E, R>) => Effect.provideService(effect, Clock.Clock, stoppedAt(NOW));
// Two days before: Thursday 12 November 2026 is the open day.
const atEarlier = <A, E, R>(effect: Effect.Effect<A, E, R>) => Effect.provideService(effect, Clock.Clock, stoppedAt(NOW - 2 * 86_400_000));

let n = 0;
const said = () => ({ request_id: `habit-list-test:${++n}`, source_text: "Made-up habit list test. Received at 2026-11-14T13:00:00+11:00." });
const add = (record: Record<string, unknown>) => ({ op: "habit_add", record, ...said() });
const correct = (id: string, patch: Record<string, unknown>, revision: number) => ({ op: "correct", entity: "habits", id, patch, expected_revision: revision, reason: "Made-up change", ...said() });
const put = (date: string, patch: Record<string, unknown>, events: ReadonlyArray<Record<string, unknown>> = untimed(...Object.keys(patch))) => ({ op: "ritual_put", date, patch, events, ...said() });

const newStore = Effect.gen(function* () {
  const root = yield* tempDirectory;
  return { root, store: yield* openStore(path.join(root, "data")) };
});

const failure = (effect: Effect.Effect<unknown, unknown>) => Effect.map(Effect.flip(effect), messageOf);

layer(NodeServices.layer, { excludeTestServices: true })("the habit list", (it) => {
  it.effect("starts empty: a new store keeps no habit, and a day takes no habit's answer until one is added", () =>
    atNow(
      Effect.scoped(
        Effect.gen(function* () {
          const { store } = yield* newStore;
          expect(yield* store.request({ op: "habits" })).toEqual({ records: [] });
          expect(yield* failure(store.request(put("2026-11-13", { water: true })))).toMatch(/Unknown day fields.*none yet: add habits with habit_add/);
          const ack = (yield* store.request(add({ name: "Glass of water", measure: "tick" }))) as any;
          // Its id from its name, its field its id, asked from today, the first on the page.
          expect(ack.record).toEqual({ id: "glass_of_water", field: "glass_of_water", name: "Glass of water", doing: null, measure: "tick", since: "2026-11-14", until: null, due_by: null, journal: false, position: 0 });
          const second = (yield* store.request(add({ name: "Cold shower", measure: "tick", since: null }))) as any;
          expect(second.record).toMatchObject({ id: "cold_shower", position: 1, since: null });
          const listed = (yield* store.request({ op: "habits" })) as any;
          expect(listed.records.map((h: any) => [h.id, h.revision > 0])).toEqual([["glass_of_water", true], ["cold_shower", true]]);
          // A day before a habit joined takes no answer for it; from then on it does.
          expect(yield* failure(store.request(put("2026-11-13", { glass_of_water: true })))).toMatch(/glass_of_water is part of the ritual from 2026-11-14/);
          yield* store.request(put("2026-11-14", { glass_of_water: true, cold_shower: false }, untimed("glass_of_water")));
          expect(((yield* store.request({ op: "rituals", from: "2026-11-14", to: "2026-11-14" })) as any).records[0]).toMatchObject({ glass_of_water: true, cold_shower: false });
          // Every change to the list is audited like any write.
          expect(((yield* store.request({ op: "history", entity: "habits", id: "cold_shower" })) as any[]).map((c) => c.action)).toEqual(["habit_add"]);
        }),
      ),
    ),
  );

  it.effect("refuses a second habit of the same id or field, a second journal habit, and a change to an id, field or measure", () =>
    atNow(
      Effect.scoped(
        Effect.gen(function* () {
          const { store } = yield* newStore;
          yield* store.request(add({ id: "diary", name: "Diary", measure: "tick", journal: true }));
          expect(yield* failure(store.request(add({ id: "diary", name: "Diary again", measure: "tick" })))).toMatch(/already exists/);
          expect(yield* failure(store.request(add({ id: "notes", name: "Notes", measure: "tick" })))).toMatch(/lower-case letters/);
          expect(yield* failure(store.request(add({ id: "evening_log", name: "Evening log", measure: "tick", journal: true })))).toMatch(/diary is already the journal habit/);
          const revision = ((yield* store.request({ op: "habits" })) as any).records[0].revision;
          expect(yield* failure(store.request(correct("diary", { measure: "seconds" }, revision)))).toMatch(/id, field and measure are fixed/);
          const renamed = (yield* store.request(correct("diary", { name: "Journal of the day", doing: "Wrote" }, revision))) as any;
          expect(renamed.record).toMatchObject({ id: "diary", field: "diary", name: "Journal of the day", doing: "Wrote" });
        }),
      ),
    ),
  );

  it.effect("names a habit after none of the names a day or the dashboard keeps beside the habits, and gives it no field of its own", () =>
    atNow(
      Effect.scoped(
        Effect.gen(function* () {
          const { root, store } = yield* newStore;
          for (const reserved of ["workout", "activities", "workout_count", "has_ritual", "notes"])
            expect(yield* failure(store.request(add({ id: reserved, name: "Made-up", measure: "tick" })))).toMatch(new RegExp(`none of .*${reserved}`));
          // A name that would make one is given another id; the workout days' rate stays its own.
          const workout = (yield* store.request(add({ name: "Workout", measure: "tick", since: null }))) as any;
          expect(workout.record).toMatchObject({ id: "h_workout", field: "h_workout" });
          yield* store.request(put("2026-11-13", { h_workout: true }));
          yield* store.request({ op: "workout_add", record: { id: "made-up-walk", date: "2026-11-13", type: "walk", details: "Made-up walk.", started_at: null, ended_at: null, basis: "unknown" }, ...said() });
          const { rates, workout_rate } = (yield* readView(root, NOW * 1000)).daily;
          expect(rates.h_workout).toMatchObject({ done: 1, denominator: 1 });
          expect(workout_rate).toMatchObject({ done: 1, denominator: 1 });
          expect(yield* failure(store.request(add({ name: "Wall sit", measure: "seconds", field: "wall_sit_seconds" })))).toMatch(/A new habit's field is its id \(wall_sit\)/);
        }),
      ),
    ),
  );

  it.effect("keeps a habit named before its name was reserved: answered, renamed, given a due-by, stopped and removed as any other", () =>
    atNow(
      Effect.scoped(
        Effect.gen(function* () {
          const { root, store } = yield* newStore;
          // As habit_add made them before workout and has_ritual were reserved.
          for (const [position, id] of ["workout", "has_ritual"].entries())
            yield* store.sql.unsafe("INSERT INTO habits(id,field,name,doing,measure,since,until,due_by,journal,position) VALUES(?,?,'Made-up',NULL,'tick',NULL,NULL,NULL,0,?)", [id, id, position]);
          const revision = (id: string) => Effect.map(store.request({ op: "habits" }), (answer: any) => answer.records.find((h: any) => h.id === id).revision as number);
          yield* store.request(put("2026-11-13", { workout: true }));
          // The dashboard keeps its own keys apart from theirs: the habit's rate and cell are its own, the workout days'
          // rate (none logged) the dashboard's.
          const { daily } = yield* readView(root, NOW * 1000);
          expect(daily.rates.workout).toMatchObject({ done: 1, denominator: 1 });
          expect(daily.workout_rate).toMatchObject({ done: 0, denominator: 1 });
          const day = daily.rows.find((row: any) => row.date === "2026-11-13")!;
          expect([day.cells.workout?.status, day.workouts.count]).toEqual(["done", 0]);
          const renamed = (yield* store.request(correct("workout", { name: "Made-up drill", due_by: "21:00" }, yield* revision("workout")))) as any;
          expect(renamed.record).toMatchObject({ id: "workout", field: "workout", name: "Made-up drill", due_by: "21:00" });
          const stopped = (yield* store.request(correct("workout", { until: "2026-11-14" }, yield* revision("workout")))) as any;
          expect(stopped.record).toMatchObject({ id: "workout", until: "2026-11-14" });
          yield* store.request({ op: "habit_remove", id: "has_ritual", expected_revision: yield* revision("has_ritual"), reason: "Added by mistake", ...said() });
          expect(((yield* store.request({ op: "habits" })) as any).records.map((h: any) => h.id)).toEqual(["workout"]);
        }),
      ),
    ),
  );

  it.effect("stops a habit from today on: its days so far stay, later days are not asked (ended), and it can be asked again", () =>
    atNow(
      Effect.scoped(
        Effect.gen(function* () {
          const { root, store } = yield* newStore;
          yield* store.request(add({ id: "water", name: "Water", measure: "tick", since: "2026-11-10" }));
          yield* store.request(add({ id: "fruit", name: "Fruit", measure: "tick", since: "2026-11-10" }));
          yield* store.request(put("2026-11-11", { fruit: true }));
          const revision = () => Effect.map(store.request({ op: "habits" }), (answer: any) => answer.records.find((h: any) => h.id === "water").revision as number);
          // Never from a day already gone: the 11th, closed and unanswered, stays a day it was not done.
          expect(yield* failure(store.request(correct("water", { until: "2026-11-11" }, yield* revision())))).toMatch(/water can be stopped from today on \(until 2026-11-13, while today has no answer, or later\)/);
          expect((yield* readView(root, NOW * 1000)).daily.rows.find((row) => row.date === "2026-11-11")!.cells.water).toMatchObject({ status: "not_done" });
          yield* store.request(put("2026-11-12", { water: true, fruit: true }));
          // Stopped on the 12th, while it was the open day.
          yield* atEarlier(store.request(correct("water", { until: "2026-11-12" }, yield* revision())));
          expect(yield* failure(store.request(put("2026-11-13", { water: true })))).toMatch(/water was stopped after 2026-11-12/);
          yield* store.request(put("2026-11-13", { fruit: false }, []));
          const view = yield* readView(root, NOW * 1000);
          const cells = (day: string) => view.daily.rows.find((row) => row.date === day)!.cells;
          expect(cells("2026-11-12").water).toMatchObject({ status: "done" });
          expect(cells("2026-11-13").water).toMatchObject({ status: "not_applicable", basis: "ended" });
          expect(cells("2026-11-13").fruit).toMatchObject({ status: "not_done", basis: "explicit_report" });
          // Its rate counts only the days it was asked: the 13th, after its stop, is left out (rates span the recorded days).
          expect(view.daily.rates.water).toMatchObject({ done: 1, denominator: 2 });
          expect(view.daily.rates.fruit).toMatchObject({ done: 2, denominator: 3 });
          // Asked again: from today on; the 13th, closed while it was stopped, stays a day it was not asked.
          yield* store.request(correct("water", { until: null }, yield* revision()));
          const again = yield* readView(root, NOW * 1000);
          expect(again.daily.rows.find((row) => row.date === "2026-11-13")!.cells.water).toMatchObject({ status: "not_applicable", basis: "exception" });
          yield* store.request(put("2026-11-14", { water: true }));
        }),
      ),
    ),
  );

  it.effect("stopped on the day before today, a habit is not asked today while today has no answer of it; an answered today stays", () =>
    atNow(
      Effect.scoped(
        Effect.gen(function* () {
          const { root, store } = yield* newStore;
          yield* store.request(add({ id: "water", name: "Water", measure: "tick", since: "2026-11-10" }));
          yield* store.request(add({ id: "fruit", name: "Fruit", measure: "tick", since: "2026-11-10" }));
          const revision = (id: string) => Effect.map(store.request({ op: "habits" }), (answer: any) => answer.records.find((h: any) => h.id === id).revision as number);
          // Today (the 14th) has fruit's answer, not water's: water stops from today, fruit cannot.
          yield* store.request(put("2026-11-14", { fruit: true }));
          yield* store.request(correct("water", { until: "2026-11-13" }, yield* revision("water")));
          expect(yield* failure(store.request(correct("fruit", { until: "2026-11-13" }, yield* revision("fruit"))))).toMatch(/fruit has an answer on 2026-11-14, after 2026-11-13/);
          expect(yield* failure(store.request(put("2026-11-14", { water: true })))).toMatch(/water was stopped after 2026-11-13/);
          const cells = (yield* readView(root, NOW * 1000)).daily.rows.find((row) => row.date === "2026-11-14")!.cells;
          expect(cells.water).toMatchObject({ status: "not_applicable", basis: "ended" });
          expect(cells.fruit).toMatchObject({ status: "done" });
        }),
      ),
    ),
  );

  it.effect("asked again, a habit's days while it was stopped stay not asked, never misses, beside the exceptions already kept", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const { store } = yield* newStore;
        const on = (stamp: string) => <A, E, R>(effect: Effect.Effect<A, E, R>) => Effect.provideService(effect, Clock.Clock, stoppedAt(Date.parse(stamp)));
        // 03:00 UTC is 14:00 in Melbourne: the 1st of November is the open day, then the 18th.
        const first = on("2026-11-01T03:00:00Z");
        const eighteenth = on("2026-11-18T03:00:00Z");
        for (const id of ["water", "fruit"]) yield* first(store.request(add({ id, name: id, measure: "tick", since: "2026-10-30" })));
        const revision = (id: string) => Effect.map(store.request({ op: "habits" }), (answer: any) => answer.records.find((h: any) => h.id === id).revision as number);
        for (const id of ["water", "fruit"]) yield* first(store.request(correct(id, { until: "2026-11-01" }, yield* revision(id))));
        yield* first(store.request(put("2026-10-30", { water: false, fruit: false }, [])));
        // Fruit was already kept not asked for three of its stopped days.
        yield* first(store.request({ op: "exception_add", record: { habit: "fruit", start_date: "2026-11-05", end_date: "2026-11-07", reason: "Made-up trip" }, ...said() }));
        for (const id of ["water", "fruit"]) yield* eighteenth(store.request(correct(id, { until: null }, yield* revision(id))));
        // Today is asked again: it takes the tick.
        yield* eighteenth(store.request(put("2026-11-18", { water: true })));
        const status = (yield* eighteenth(store.request({ op: "ritual_status", from: "2026-10-30", to: "2026-11-18" }))) as any;
        const days = (from: string, to: string) => status.records.filter((r: any) => r.date >= from && r.date <= to);
        for (const habit of ["water", "fruit"]) {
          expect(days("2026-10-30", "2026-11-01").map((r: any) => r.habits[habit].status)).toEqual(["not_done", "not_done", "not_done"]);
          const stopped = days("2026-11-02", "2026-11-17");
          expect(stopped).toHaveLength(16);
          expect(stopped.every((r: any) => r.habits[habit].status === "not_applicable")).toBe(true);
          expect(days("2026-11-18", "2026-11-18")[0].habits[habit].status).toBe(habit === "water" ? "done" : "unreported");
        }
        const kept = ((yield* store.request({ op: "applicability_exceptions" })) as any).records.map((r: any) => [r.habit, r.start_date, r.end_date]);
        expect(kept.toSorted()).toEqual([
          ["fruit", "2026-11-02", "2026-11-04"],
          ["fruit", "2026-11-05", "2026-11-07"],
          ["fruit", "2026-11-08", "2026-11-17"],
          ["water", "2026-11-02", "2026-11-17"],
        ]);
      }),
    ),
  );

  it.effect("takes a later import's habits as the list has them on every key it gives, and adds a new one as habit_add would", () =>
    atNow(
      Effect.scoped(
        Effect.gen(function* () {
          const { store } = yield* newStore;
          yield* store.request({ op: "import", bundle: BUNDLE });
          const later = (habits: ReadonlyArray<Record<string, unknown>>) => ({
            op: "import",
            bundle: { format: BUNDLE.format, habits, documents: [], checkpoints: [], rituals: [], workouts: [], uncertainties: [`made-up ${++n}`] },
          });
          // The same habits, without the place or first day the list gave them: nothing to add, nothing in conflict.
          const again = BUNDLE.habits.map(({ position: _position, since: _since, ...habit }: Record<string, unknown>) => habit);
          expect(yield* store.request(later(again))).toMatchObject({ replayed: false });
          expect(yield* failure(store.request(later([{ id: "water", name: "Glass of water", measure: "tick" }])))).toMatch(/Import conflicts with habit water/);
          expect(yield* failure(store.request(later([{ name: "Evening log", measure: "tick", journal: true }])))).toMatch(/diary is already the journal habit/);
          expect(yield* failure(store.request(later([{ name: "Fresh", measure: "tick" }, { name: "Fresh", measure: "seconds" }])))).toMatch(/Import conflicts with habit fresh/);
          expect((((yield* store.request({ op: "habits" })) as any).records as any[]).map((h) => h.id)).toEqual(BUNDLE.habits.map((h: any) => h.id));
        }),
      ),
    ),
  );

  it.effect("removes only a habit with nothing recorded; one with answers is stopped instead", () =>
    atNow(
      Effect.scoped(
        Effect.gen(function* () {
          const { store } = yield* newStore;
          yield* store.request(add({ id: "water", name: "Water", measure: "tick", since: null }));
          yield* store.request(add({ id: "typo", name: "Typo", measure: "tick", since: null }));
          yield* store.request(put("2026-11-13", { water: true }));
          const records = ((yield* store.request({ op: "habits" })) as any).records as any[];
          const remove = (id: string) => ({ op: "habit_remove", id, expected_revision: records.find((h) => h.id === id).revision, reason: "Added by mistake", ...said() });
          expect(yield* failure(store.request(remove("water")))).toMatch(/water has answers, times or exceptions recorded; stop asking it/);
          yield* store.request(remove("typo"));
          expect((((yield* store.request({ op: "habits" })) as any).records as any[]).map((h) => h.id)).toEqual(["water"]);
          // Its audit keeps what it was.
          const history = (yield* store.request({ op: "history", entity: "habits", id: "typo" })) as any[];
          expect(history.map((c) => c.action)).toEqual(["habit_add", "habit_remove"]);
        }),
      ),
    ),
  );

  it.effect("judges any habit with a due-by time against it, the same evening's clock or the next morning's", () =>
    atNow(
      Effect.scoped(
        Effect.gen(function* () {
          const { root, store } = yield* newStore;
          yield* store.request(add({ id: "screens_off", name: "Screens off", measure: "tick", since: null, due_by: "22:00" }));
          yield* store.request(add({ id: "seconds_hold", name: "Hold", measure: "seconds", since: null }));
          yield* store.request(put("2026-11-12", { screens_off: true }, [{ habit: "screens_off", done_at: "2026-11-12T21:30:00+11:00", basis: "user_stated" }]));
          yield* store.request(put("2026-11-13", { screens_off: true, seconds_hold: 75 }, [
            { habit: "screens_off", done_at: "2026-11-13T22:15:00+11:00", basis: "user_stated" },
            { habit: "seconds_hold", done_at: null, basis: "unknown" },
          ]));
          const view = yield* readView(root, NOW * 1000);
          const cell = (day: string, habit: string) => view.daily.rows.find((row) => row.date === day)!.cells[habit]!;
          expect(cell("2026-11-12", "screens_off").deadline).toMatchObject({ at: "2026-11-12T22:00:00+11:00", on_time: true });
          expect(cell("2026-11-13", "screens_off").deadline).toMatchObject({ on_time: false });
          // A habit measured in seconds shows its time held.
          expect(cell("2026-11-13", "seconds_hold")).toMatchObject({ status: "done", text: "1:15", numeric: true });
          expect(view.habits.map((h) => h.id)).toEqual(["screens_off", "seconds_hold"]);
        }),
      ),
    ),
  );
});
