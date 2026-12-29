// Made-up lights-out reports only: the sixth of the made-up habits (helpers/fixtures.ts's TEST_HABITS), the day it
// joined the ritual (its since), its midnight deadline (its due_by), how it counts in full completion, and what the view
// says of it.
import { expect, layer } from "@effect/vitest";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { Clock, Effect, Result } from "effect";
import * as path from "node:path";
import type { Cell } from "../src/applicability.ts";
import { deadlineOf } from "../src/deadlines.ts";
import type { Habit } from "../src/habits.ts";
import { openStore } from "../src/store.ts";
import { readView } from "../src/view.ts";
import { stoppedAt } from "../fixtures/rituals.ts";
import { habitRequests, messageOf, tempDirectory, untimed } from "./helpers/fixtures.ts";

// 03:00 UTC is 14:00 in Melbourne (AEDT, +11): Saturday 14 November 2026 is the open day, the 13th closed.
const NOW = Date.parse("2026-11-14T03:00:00Z");
const atNow = <A, E, R>(effect: Effect.Effect<A, E, R>) => Effect.provideService(effect, Clock.Clock, stoppedAt(NOW));

const OLD_HABITS = { water: true, fruit: true, yoga: true, diary: true, wall_sit: 60 };

const put = (date: string, patch: Record<string, unknown>, events: ReadonlyArray<Record<string, unknown>>, id: string) => ({
  op: "ritual_put",
  date,
  patch,
  events,
  request_id: `fictional-lights-out:${id}`,
  source_text: `Fictional lights-out report ${id}; times as stated.`,
});
const lightsOutAt = (done_at: string | null) => ({ habit: "lights_out", done_at, basis: done_at === null ? "unknown" : "user_stated" });

/** A store at the current schema in a rituals root of its own (data/ under it), as the view reads one, keeping the made-up habits. */
const newStore = Effect.gen(function* () {
  const root = yield* tempDirectory;
  const store = yield* openStore(path.join(root, "data"));
  for (const request of habitRequests("lights-out-habit")) yield* store.request(request);
  return { root, store };
});

/** A habit as the store keeps it: the made-up lights-out, due by midnight from 2026-11-09, unless changed. */
const habit = (changes: Partial<Habit> = {}): Habit => ({
  id: "lights_out",
  field: "lights_out",
  name: "Lights out",
  doing: null,
  measure: "tick",
  since: "2026-11-09",
  until: null,
  due_by: "00:00",
  journal: false,
  position: 5,
  ...changes,
});
const LIGHTS_OUT = habit();
const WATER = habit({ id: "water", field: "water", name: "Water", since: null, due_by: null, position: 0 });

const cell = (status: Cell["status"]): Cell => ({ status, basis: "explicit_report", raw: null, applicable: true, included_in_completion: true, exception_id: null });

layer(NodeServices.layer, { excludeTestServices: true })("lights-out", (it) => {
  it.effect("joins the ritual on 2026-11-09: an earlier day was not asked it, takes no answer, and keeps its completion", () =>
    atNow(
      Effect.gen(function* () {
        const { store } = yield* newStore;
        const habits = (yield* store.request({ op: "habits" })) as any;
        expect(habits.records.find((h: any) => h.id === "lights_out")).toMatchObject({ since: "2026-11-09", due_by: "00:00" });
        const early = yield* store.request(put("2026-11-08", { lights_out: true }, [lightsOutAt(null)], "early")).pipe(Effect.flip);
        expect(messageOf(early)).toMatch(/lights_out is part of the ritual from 2026-11-09/);
        const earlyEvent = yield* store.request(put("2026-11-08", {}, [lightsOutAt(null)], "early-event")).pipe(Effect.flip);
        expect(messageOf(earlyEvent)).toMatch(/from 2026-11-09/);
        // A day before it, every other habit done, is complete as it always was.
        yield* store.request(put("2026-11-08", OLD_HABITS, untimed("water", "fruit", "yoga", "diary", "wall_sit"), "old"));
        const status = (yield* store.request({ op: "ritual_status", from: "2026-11-08", to: "2026-11-08" })) as any;
        expect(status.records[0].habits.lights_out).toMatchObject({ status: "not_applicable", basis: "not_started", applicable: false, included_in_completion: false });
        expect(status.records[0].full_completion.complete).toBe(true);
        expect(status.by_habit.lights_out).toEqual({ done: 0, applicable: 0, percentage: null });
        expect(status.completion).toEqual({ done: 5, applicable: 5, percentage: 100 });
      }),
    ),
  );

  it.effect("is a core habit from then: its tick needs its time, and the ritual is complete only with it", () =>
    atNow(
      Effect.gen(function* () {
        const { store } = yield* newStore;
        const untold = yield* store.request(put("2026-11-13", { lights_out: true }, [], "untold")).pipe(Effect.flip);
        expect(messageOf(untold)).toMatch(/Ticking lights_out needs its time/);
        yield* store.request(put("2026-11-13", OLD_HABITS, untimed("water", "fruit", "yoga", "diary", "wall_sit"), "five"));
        const partial = (yield* store.request({ op: "ritual_checklist", ritual: "evening", date: "2026-11-13" })) as any;
        expect(partial.full_completion).toMatchObject({ complete: false, remaining_core: ["lights_out"] });
        const ack = (yield* store.request(put("2026-11-13", {}, [lightsOutAt("2026-11-13T23:20:00+11:00")], "tick"))) as any;
        expect(ack.record.lights_out).toBe(true);
        expect(ack.events).toHaveLength(1);
        const whole = (yield* store.request({ op: "ritual_checklist", ritual: "evening", date: "2026-11-13" })) as any;
        expect(whole.full_completion).toMatchObject({ complete: true, remaining_core: [] });
        const events = (yield* store.request({ op: "habit_events", from: "2026-11-13", to: "2026-11-13", habit: "lights_out" })) as any;
        expect(events.records.map((e: any) => [e.done_at, e.basis])).toEqual([["2026-11-13T12:20:00Z", "user_stated"]]);
        // An exception can excuse it, as any habit.
        yield* store.request({
          op: "exception_add",
          record: { habit: "lights_out", start_date: "2026-11-15", end_date: "2026-11-16", reason: "Fictional night flight" },
          request_id: "fictional-lights-out:exception",
          source_text: "Fictional exception",
        });
      }),
    ),
  );

  it.effect("is green before midnight, red at or after it or when its day closed without it, and unjudged with no time", () =>
    atNow(
      Effect.gen(function* () {
        const { root, store } = yield* newStore;
        yield* store.request(put("2026-11-09", { lights_out: true }, [lightsOutAt("2026-11-09T23:59:59+11:00")], "on-time"));
        yield* store.request(put("2026-11-10", { lights_out: true }, [lightsOutAt("2026-11-11T00:00:00+11:00")], "at-midnight"));
        yield* store.request(put("2026-11-11", { lights_out: true }, [lightsOutAt(null)], "untimed"));
        yield* store.request(put("2026-11-12", { water: true }, untimed("water"), "missed"));
        yield* store.request(put("2026-11-13", { lights_out: false }, [], "said-no"));
        const daily = (yield* readView(root, NOW * 1000, { daysThroughActive: true })).daily;
        const of = (date: string) => daily.rows.find((row) => row.date === date)!.cells.lights_out!;
        expect(of("2026-11-09").deadline).toEqual({ at: "2026-11-10T00:00:00+11:00", on_time: true, done_at: "2026-11-09T23:59:59+11:00", time_basis: "user_stated" });
        expect(of("2026-11-10").deadline).toEqual({ at: "2026-11-11T00:00:00+11:00", on_time: false, done_at: "2026-11-11T00:00:00+11:00", time_basis: "user_stated" });
        expect(of("2026-11-10").status).toBe("done");
        expect(of("2026-11-11").deadline).toMatchObject({ on_time: null, done_at: null, time_basis: "unknown" });
        expect([of("2026-11-12").status, of("2026-11-12").basis, of("2026-11-12").deadline?.on_time]).toEqual(["not_done", "missing_after_close", false]);
        expect([of("2026-11-13").status, of("2026-11-13").deadline?.on_time]).toEqual(["not_done", false]);
        expect([of("2026-11-14").status, of("2026-11-14").deadline]).toEqual(["unreported", { at: "2026-11-15T00:00:00+11:00", on_time: null, done_at: null, time_basis: null }]);
        // Every other habit's cell is as it was: no deadline.
        expect(daily.rows.every((row) => Object.entries(row.cells).every(([habit, c]) => (habit === "lights_out") === ("deadline" in c)))).toBe(true);
        // A late tick, and one with no time, still count as done: three of the five closed days it was asked.
        expect(daily.rates.lights_out).toEqual({ done: 3, denominator: 5, percentage: 60 });
      }),
    ),
  );

  it("judges the first known time of the day, against midnight after the logical date", () => {
    const events = [
      { habit: "lights_out" as const, date: "2026-11-09", done_at: "2026-11-09T13:30:00Z", basis: "user_stated" as const },
      { habit: "lights_out" as const, date: "2026-11-09", done_at: "2026-11-09T12:45:00Z", basis: "message_received" as const },
      { habit: "lights_out" as const, date: "2026-11-09", done_at: null, basis: "unknown" as const },
      { habit: "water" as const, date: "2026-11-09", done_at: "2026-11-09T09:00:00Z", basis: "user_stated" as const },
    ];
    const later = NOW * 1000;
    const judged = Result.getOrThrow(deadlineOf(LIGHTS_OUT, "2026-11-09", cell("done"), events, later));
    expect(judged).toEqual({ at: "2026-11-10T00:00:00+11:00", on_time: true, done_at: "2026-11-09T23:45:00+11:00", time_basis: "message_received" });
    expect(Result.getOrThrow(deadlineOf(WATER, "2026-11-09", cell("done"), events, later))).toBeNull();
    expect(Result.getOrThrow(deadlineOf(LIGHTS_OUT, "2026-11-09", cell("not_applicable"), events, later))).toBeNull();
    // A due-by time from 06:00 on is the logical date's own evening: 23:30 is before it, so late.
    expect(Result.getOrThrow(deadlineOf(habit({ due_by: "22:30" }), "2026-11-09", cell("done"), events, later))).toEqual({
      at: "2026-11-09T22:30:00+11:00",
      on_time: false,
      done_at: "2026-11-09T23:45:00+11:00",
      time_basis: "message_received",
    });
    // Due by 06:00 is due by the day's close, the next morning's 06:00: 23:45 is in time, not late.
    expect(Result.getOrThrow(deadlineOf(habit({ due_by: "06:00" }), "2026-11-09", cell("done"), events, later))).toEqual({
      at: "2026-11-10T06:00:00+11:00",
      on_time: true,
      done_at: "2026-11-09T23:45:00+11:00",
      time_basis: "message_received",
    });
  });

  it("leaves the open day with no answer unjudged before midnight, and late from midnight on, though it closes at 06:00", () => {
    const unanswered = (stamp: string) => Result.getOrThrow(deadlineOf(LIGHTS_OUT, "2026-11-09", cell("unreported"), [], Date.parse(stamp) * 1000))?.on_time;
    expect(unanswered("2026-11-09T23:59:59+11:00")).toBeNull();
    expect(unanswered("2026-11-10T00:00:00+11:00")).toBe(false);
    expect(unanswered("2026-11-10T00:30:00+11:00")).toBe(false);
    expect(unanswered("2026-11-10T05:59:59+11:00")).toBe(false);
  });
});
