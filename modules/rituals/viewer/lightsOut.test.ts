// Lights-out's row on the Daily tab, on rituals' made-up store for Friday 20 November 2026 (../fixtures/rituals.ts), its
// marks worked out by hand from the store's pattern: madeUpStatus for the sixth habit, its times (lateAt, after
// midnight every fourth day back) and their bases, the day with no report. Green before midnight, red at or after it
// or for a closed day without it, neutral for a tick with no time, and nothing before 10 November, when it joined the
// ritual (ten days before the store's day, its since).

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { Clock, Effect } from "effect";
import { beforeAll, describe, expect, it } from "vitest";
import { madeUpRitualsView, stoppedAt, writeMadeUpRituals } from "../fixtures/rituals.ts";
import { ritualsDashboard } from "../server/dashboard.ts";
import { viewOf } from "../server/view.ts";
import { openStore } from "../src/store.ts";
import type { RitualsDashboard } from "../wire.ts";
import { daySlots, habitName, habitRow, habitsOf } from "./dots.ts";
import { ritualsViews } from "./HabitViews.tsx";
import { runCount, runMark, runWords } from "./run.ts";

// 03:00 UTC is 14:00 in Melbourne: the 20th is the open day.
const NOW = Date.parse("2026-11-20T03:00:00Z");
let dashboard: RitualsDashboard;

beforeAll(async () => {
  dashboard = ritualsDashboard(await madeUpRitualsView(NOW));
}, 60_000);

const DAYS = ["2026-11-10", "2026-11-11", "2026-11-12", "2026-11-13", "2026-11-14", "2026-11-15", "2026-11-16", "2026-11-17", "2026-11-18", "2026-11-19"];

describe("lights-out's row", () => {
  it("is the sixth habit, begun on 10 November, after diary", () => {
    expect(dashboard.attachments.active_date).toBe("2026-11-20");
    expect(habitsOf(dashboard.daily)).toEqual(["water", "fruit", "yoga", "wall_sit", "diary", "lights_out"]);
    expect(dashboard.habits.find((habit) => habit.id === "lights_out")).toMatchObject({ since: "2026-11-10", due_by: "00:00", position: 5 });
    const row = habitRow(dashboard.daily, "lights_out", "2026-11-20", { name: habitName(dashboard.habits, "lights_out") });
    expect([row.name, row.since]).toEqual(["Lights out", "2026-11-10"]);
    // The days before it began are no dot and not a grey "not asked" either: before the row.
    expect([...row.notAsked]).toEqual([]);
    expect(runMark(row, "2026-11-09")).toBe("before");
  });

  it("is green before midnight, red at or after it, neutral with no time, and a closed day without it red", () => {
    const row = habitRow(dashboard.daily, "lights_out", "2026-11-20");
    expect(DAYS.map((day) => row.dots.get(day)?.mark ?? null)).toEqual(["not_done", "late", "untimed", "done", "done", "not_done", null, "not_done", "done", "late"]);
    expect(row.dots.get("2026-11-20")?.mark).toBe("open");
    expect(DAYS.map((day) => runMark(row, day))).toEqual(["not_done", "late", "untimed", "done", "done", "not_done", "not_done", "not_done", "done", "late"]);
    // Its tooltip says when, how that is known and against what.
    expect(runWords(row, "2026-11-13")).toBe("Done · 23:49 as stated, before midnight");
    expect(runWords(row, "2026-11-11")).toBe("Done · 00:24 as stated, after midnight");
    // "Just now" is his stated time (rituals' rule since 18 November 2026).
    expect(runWords(row, "2026-11-18")).toBe("Done · 23:14 as stated, before midnight");
    expect(runWords(row, "2026-11-19")).toBe("Done · 00:00 as stated, after midnight");
    expect(runWords(row, "2026-11-12")).toBe("Done · time not given");
    expect(runWords(row, "2026-11-16")).toBe("Not done");
  });

  it("counts a late or untimed tick as done: its colour says when, its count that it was", () => {
    const row = habitRow(dashboard.daily, "lights_out", "2026-11-20");
    expect([row.done, row.counted]).toEqual([6, 9]);
    expect(runCount(row, daySlots("2026-11-01", "2026-11-19", "2026-11-20"))).toEqual({ done: 6, counted: 10 });
  });

  it("leaves every other habit's marks as they were: no deadline, plain green and red", () => {
    for (const habit of ["water", "fruit", "yoga", "wall_sit", "diary"]) {
      const row = habitRow(dashboard.daily, habit, "2026-11-20");
      expect([...row.dots.values()].every((dot) => dot.mark === "done" || dot.mark === "not_done" || dot.mark === "open")).toBe(true);
    }
  });
});

describe("lights-out's name", () => {
  it("is the list's, on its row; the Daily tab's tooltip names no habit of its own", () => {
    expect(habitName(dashboard.habits, "lights_out")).toBe("Lights out");
    const renamed = dashboard.habits.map((habit) => (habit.id === "lights_out" ? { ...habit, name: "Bed by twelve" } : habit));
    expect(habitName(renamed, "lights_out")).toBe("Bed by twelve");
    const daily = ritualsViews().find((view) => view.key === "rituals-daily")!;
    expect(daily.blurb).toMatch(/your habits/);
    expect(daily.blurb).not.toMatch(/lights[- ]out/i);
  });
});

describe("lights-out's today, by the clock", () => {
  // Friday 20 November 2026 in Melbourne (+11): 12:59 UTC is 23:59 that evening, 13:30 UTC is 00:30 the next morning,
  // both before the 06:00 close, so the 20th is the open day either way; the made-up store leaves its lights-out unanswered.
  const BEFORE_MIDNIGHT = Date.parse("2026-11-20T12:59:00Z");
  const AFTER_MIDNIGHT = Date.parse("2026-11-20T13:30:00Z");
  const TODAY = "2026-11-20";

  /** Lights-out's row on the made-up store written and read at `now`, after `then` (a write of its own) if given. */
  async function lightsOutToday(now: number, then?: Record<string, unknown>) {
    const root = await mkdtemp(join(tmpdir(), "life-archive-rituals-lights-out-"));
    try {
      await writeMadeUpRituals(root, now);
      if (then) {
        await Effect.runPromise(
          Effect.scoped(Effect.flatMap(openStore(join(root, "data")), (store) => store.request(then))).pipe(Effect.provideService(Clock.Clock, stoppedAt(now)), Effect.provide(NodeServices.layer)),
        );
      }
      const read = ritualsDashboard(await Effect.runPromise(viewOf(root, now, { daysThroughActive: true })));
      expect(read.attachments.active_date).toBe(TODAY);
      return habitRow(read.daily, "lights_out", TODAY);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  }

  it("is hollow at 23:59 with no answer: still going", async () => {
    const row = await lightsOutToday(BEFORE_MIDNIGHT);
    expect(row.dots.get(TODAY)).toEqual({ mark: "open", words: "Today, still going" });
  }, 60_000);

  it("is red at once at 00:30 with no answer, though its day is open until 06:00, and not counted", async () => {
    const row = await lightsOutToday(AFTER_MIDNIGHT);
    expect(row.dots.get(TODAY)).toEqual({ mark: "overdue", words: "Not done yet, past midnight" });
    const closed = [...row.dots.entries()].filter(([day]) => day !== TODAY);
    expect(row.counted).toBe(closed.length);
  }, 60_000);

  it("is green at 00:30 when it was ticked at 23:40", async () => {
    const row = await lightsOutToday(AFTER_MIDNIGHT, {
      op: "ritual_put",
      date: TODAY,
      patch: {},
      events: [{ habit: "lights_out", done_at: "2026-11-20T23:40:00+11:00", basis: "user_stated" }],
      request_id: "made-up:lights-out-before-midnight",
      source_text: "Made-up words: wound down at 11:40. Source ID made-up. 11:40 resolved to 23:40 on ritual date 2026-11-20.",
    });
    expect(row.dots.get(TODAY)).toEqual({ mark: "done", words: "Done · 23:40 as stated, before midnight" });
  }, 60_000);
});

describe("the made-up store's imported days", () => {
  it("are before lights-out joined, so a day imported is never a false 'no answer' of it", async () => {
    // 20 December 2026: the store's oldest three days, imported, are 23 to 25 November, before lights-out joined (10 December).
    const later = ritualsDashboard(await madeUpRitualsView(Date.parse("2026-12-20T03:00:00Z")));
    const imported = ["2026-11-23", "2026-11-24", "2026-11-25"];
    const cells = imported.map((day) => later.daily.rows.find((row) => row.date === day)!.cells.lights_out!);
    for (const cell of cells) expect(cell).toMatchObject({ status: "not_applicable", basis: "not_started" });
    const row = habitRow(later.daily, "lights_out", later.attachments.active_date);
    expect(row.since).toBe("2026-12-10");
    for (const day of imported) expect(runMark(row, day)).toBe("before");
    // Every other habit is answered on them: done or not done, never "no answer".
    for (const habit of ["water", "fruit", "diary"]) {
      const answered = imported.map((day) => later.daily.rows.find((row) => row.date === day)!.cells[habit]!);
      for (const cell of answered) expect(["done", "not_done"]).toContain(cell.status);
    }
  }, 60_000);
});
