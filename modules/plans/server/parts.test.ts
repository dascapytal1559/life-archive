// A plan that is part of another event of his, the same outing (parts.ts), over the made-up plans: the parts of some
// plans made those and no others through the module's service, each part's row naming the event it is part of and
// counting it as a source, the Plans table naming that event's row on the calendar by the calendar's own id (what the
// Events calendar folds the plan into), the event's row gone leaving the plan its own; and the refusals.

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { calendarDayOf, Clock, Effect, Layer, wallClock, type CalendarRow } from "life-archive/sdk/server.ts";
import { NO_FILTERS, rowsOf, setClock, tabOf, testingLifeArchive, type TestingLifeArchive } from "life-archive/sdk/testing.ts";
import { firstMadeUpDay, stoppedAt, writeMadeUpPlans } from "../fixtures/plans.ts";
import plansModule from "../module.ts";
import { DayPlans, type PlanPart } from "../services.ts";
import { planRowsOf } from "../settings.ts";
import { PLANS } from "../wire.ts";
import { dayPlansLayer } from "./dayPlans.ts";
import { keepParts, partsOn } from "./parts.ts";

setClock({ timeZone: "Australia/Melbourne", locale: "en-AU" });
const NOW = wallClock("2026-12-05", "12:00");
const FIRST = firstMadeUpDay(calendarDayOf(NOW));
const CLOCK = Layer.succeed(Clock.Clock, stoppedAt(NOW));

let root: string;
let life: TestingLifeArchive;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), `${PLANS}-parts-`));
  life = await testingLifeArchive(root, plansModule);
  writeMadeUpPlans(life.module.db!, root, NOW);
  life.archive.calendar.rebuild();
});

afterEach(async () => {
  life.close();
  await rm(root, { recursive: true, force: true });
});

const db = () => life.module.db!;
const idOf = (title: string) => (db().prepare("SELECT id FROM plan WHERE title = ?").get(title) as { id: number }).id;
const service = <A, E>(use: (plans: DayPlans["Service"]) => Effect.Effect<A, E>) =>
  Effect.runPromise(Effect.gen(function* () { return yield* use(yield* DayPlans); }).pipe(Effect.provide(Layer.merge(dayPlansLayer(planRowsOf(db()), life.module.context.calendar, null), CLOCK))));
const failure = <A, E>(use: (plans: DayPlans["Service"]) => Effect.Effect<A, E>) => service((plans) => Effect.flip(use(plans)));
const row = (title: string) => life.archive.calendar.sink.rowsOf(PLANS).find((one) => one.facts.title === title)!;
const tableRow = (title: string) =>
  rowsOf(life.reads(), tabOf(plansModule.tabs!, PLANS), NO_FILTERS, { offset: 0, limit: 20, sort: "when", direction: "asc", after: null }).rows.find((one) => one.cells.what === title)!;

/** A made-up hangout of another module's on the calendar, as friend map pushes one. */
const hangout = (nativeId: string): CalendarRow => {
  const at = wallClock(FIRST, "18:00");
  return {
    module: "friend-map", origin: "friend-map", nativeId, shape: "moment", kind: "hangout", subkind: null, at, atEnd: at + 3 * 3_600_000, day: FIRST,
    self: true, direction: null, size: null, hasContent: false, people: [4], facts: { time: "18:00", hours: 3 }, summary: null,
  };
};
const EVENING = { module: "friend-map", origin: "friend-map", nativeId: "58" };
const partOf = (planId: number, nativeId = "58"): PlanPart => ({ planId, event: { ...EVENING, nativeId }, what: "the hangout with Cleo at 6:00 pm", why: "at Sampletown Park through the hangout" });

describe("a plan part of another event of his", () => {
  it("makes the parts of the plans asked about those and no others, each its row naming the event and counted as a source", async () => {
    life.archive.calendar.sink.push("friend-map", [hangout("58")]);
    const groceries = idOf("Groceries");
    const lunch = idOf("Lunch with Bruno Example");
    expect(row("Lunch with Bruno Example").facts.standing).toBe("unproven");
    await service((one) => one.keepParts([groceries, lunch], [partOf(groceries), partOf(lunch)], "reconcile"));
    expect(row("Groceries").facts).toMatchObject({ partModule: "friend-map", partOrigin: "friend-map", partNativeId: "58", sources: "calendar,location,part" });
    expect(row("Groceries").facts.partWhat).toBeUndefined();
    // A plan nothing else confirmed is confirmed by the event it was part of.
    expect(row("Lunch with Bruno Example").facts).toMatchObject({ standing: "confirmed", sources: "calendar,part" });
    // The table names the event's row by the calendar's own id, which the Events calendar folds the plan into.
    const evening = life.archive.calendar.sink.rowsOf("friend-map")[0]!;
    const hostId = (life.reads().calendar.prepare("SELECT id FROM event WHERE module = 'friend-map' AND native_id = ?").get(evening.nativeId) as { id: number }).id;
    expect(tableRow("Groceries").cells).toMatchObject({ part: "the hangout at 6:00 pm", partOf: String(hostId) });

    // Made again with the lunch no longer part of anything: its part goes, the groceries' stands.
    await service((one) => one.keepParts([groceries, lunch], [partOf(groceries)], "reconcile"));
    expect(partsOn(db(), [groceries, lunch]).size).toBe(1);
    expect(row("Lunch with Bruno Example").facts.partNativeId).toBeUndefined();
    expect(row("Lunch with Bruno Example").facts.standing).toBe("unproven");
  });

  it("names no event's row once that event is gone from the calendar, so the plan is drawn on its own again", async () => {
    const groceries = idOf("Groceries");
    await service((one) => one.keepParts([groceries], [partOf(groceries, "59")], "reconcile"));
    expect(tableRow("Groceries").cells.partOf).toBeNull();
  });

  it("says what changed: a part made, moved to another event, or taken away, and nothing for one kept as it was", () => {
    const groceries = idOf("Groceries");
    expect(keepParts(db(), [groceries], [partOf(groceries)], "reconcile", 1)).toEqual([groceries]);
    expect(keepParts(db(), [groceries], [partOf(groceries)], "reconcile", 2)).toEqual([]);
    expect(keepParts(db(), [groceries], [partOf(groceries, "59")], "reconcile", 3)).toEqual([groceries]);
    expect(keepParts(db(), [groceries], [], "reconcile", 4)).toEqual([groceries]);
    expect(partsOn(db(), [groceries]).size).toBe(0);
  });

  it("refuses a part of a plan not asked about, a plan made part of two events, and a part that says nothing", async () => {
    const groceries = idOf("Groceries");
    const dentist = idOf("Dentist");
    expect((await failure((one) => one.keepParts([groceries], [partOf(dentist)], "reconcile"))).message).toMatch(/not among those/);
    expect((await failure((one) => one.keepParts([groceries], [partOf(groceries), partOf(groceries, "59")], "reconcile"))).message).toMatch(/two events/);
    expect((await failure((one) => one.keepParts([groceries], [{ ...partOf(groceries), why: " " }], "reconcile"))).message).toMatch(/says neither/);
    expect(partsOn(db(), [groceries]).size).toBe(0);
  });
});
