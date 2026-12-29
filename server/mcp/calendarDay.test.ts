// calendar_day's answer (calendarDay.ts's dayAnswer) reads a day as the Events calendar does, by the calendar's kinds
// (viewer/console/calendar/kinds.ts: each loaded module's `calendar`; the core declares none), on made-up rows.
//
// Its tables, on the made-up module's Garden table and the kind it declares for it (server/fixtures/garden.ts's
// GARDEN_KIND, as a module declares one): a card with no time (a plant watered at a time not known), kept at its
// date's midnight, before that day's 06:00, is on its date's day; one kept at the next date's midnight, inside this
// day's 06:00 to 06:00, is not; and a timed card of the small hours is the day before's. As the rituals agent found it
// with real modules' tables: a day of three logged workouts that counted none, and a stretch done with no time missing
// from its day's Rituals table.
//
// Its totals, on made-up day rows as their owners push them: each kind says the day's rows in its own words, under its
// own keys, in the kinds' order: a module's kind with an `order` among the others where it says, though declared
// after them (a made-up street's waves, 1st, and a made-up sea's tides, 4th, before a made-up home's chores, 5th), as
// friend map's Messages says its messages and messaged there and the AI usage module's Agents its agentMessages (each
// module's own test holds that, beside it); each of its own module's rows alone, so a made-up copy pushing rows of
// their kinds under its own id adds nothing; with no kind, the core alone, the day and its tables. A kind's key that is
// the answer's own, or an earlier kind's, is left out and said in its `clashes`, never written over.
//
// Its description, and the door's word of what the calendar holds (door.ts's coreAbout), in the kinds' own phrases: the
// made-up kinds' sentence, with some of them and with none. With every module this repository ships on, and with the
// base alone, they are shipped/server/mcp/calendarDay.test.ts's.

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { dayStart } from "../../src/time.ts";
import { rowsOfKind, summaryNumber, type CalendarKind } from "../../viewer/console/calendar/kind.ts";
import { calendarKinds } from "../../viewer/console/calendar/kinds.ts";
import { choreDayRow, HOME, HOME_KINDS, KINDS, kindsOf, STREET, WAVES } from "../../viewer/console/calendar/testing.ts";
import type { CalendarRow, Summary } from "../calendar/rows.ts";
import { CALENDAR_FILE, openCalendar } from "../calendar/db.ts";
import { WhereCopy } from "../calendar/where.ts";
import { GARDEN, GARDEN_KIND, GARDEN_TAB, wateringRow } from "../fixtures/garden.ts";
import { testReads, type TestReads } from "../fixtures/reads.ts";
import type { Tab } from "../viewer/tab.ts";
import { tabsWith } from "../viewer/tabs.ts";
import { dayAnswer, dayToolDescription, listed } from "./calendarDay.ts";
import { coreAbout } from "./door.ts";

let made = 0;
/** A watering, as the garden pushes it: at its time, or its date's midnight with none. */
const watered = (plant: string, day: string, time: string | null): CalendarRow => wateringRow({ id: ++made, plant, day, time, litres: null, note: "", wateredBy: "owner" });

/** A day row (shape `day`) as its owner pushes it: the waves and whom he waved to, a day's chores, the high tides. */
function dayRow(module: string, kind: string, nativeId: string, day: string, people: number[], summary: Summary): CalendarRow {
  return {
    module, origin: module, nativeId, shape: "day", kind, subkind: null, at: dayStart(day), atEnd: dayStart(day) + 86_400_000, day,
    self: true, direction: null, size: null, hasContent: false, people, facts: {}, summary,
  };
}

/** A made-up module that pushes day rows of the street's, the sea's and the home's kinds under its own id (it sorts before the home, as the calendar orders a day's rows). */
const COPY = "made-up-copy";

const ROWS: Record<string, () => CalendarRow[]> = {
  // The owners of the day rows the kinds read, by the ids they push under; none of them is installed here.
  [STREET]: () => [
    dayRow(STREET, "wave_day", "waves/2026-11-11", "2026-11-11", [], { waves: 12 }),
    dayRow(STREET, "waved", "waved/2026-11-11/3", "2026-11-11", [3], { waves: 3 }),
  ],
  [HOME]: () => {
    const chores = choreDayRow(2, 3);
    return [dayRow(HOME, chores.kind, "chores/2026-11-11", "2026-11-11", [], chores.summary as Summary)];
  },
  "made-up-sea": () => [dayRow("made-up-sea", "tide_day", "2026-11-11", "2026-11-11", [], { high: 2 })],
  // A copy of the others made under its own id, pushing day rows of their kinds: none of them is its to count.
  [COPY]: () => [
    dayRow(COPY, "wave_day", "waves/2026-11-11", "2026-11-11", [], { waves: 1000 }),
    dayRow(COPY, "tide_day", "2026-11-11", "2026-11-11", [], { high: 50 }),
    dayRow(COPY, "chore_day", "chores/2026-11-11", "2026-11-11", [], { done: 9, asked: 9 }),
  ],
  [GARDEN]: () => {
    made = 0;
    return [
      watered("fern", "2026-11-11", "20:30"),
      watered("basil", "2026-11-11", null),
      watered("mint", "2026-11-11", null),
      // The small hours of the 11th: the evening of the 10th, by the calendar's day.
      watered("lemon tree", "2026-11-11", "01:15"),
      // The next date's, with no time: at the 12th's midnight, inside the 11th's 06:00 to 06:00.
      watered("rose", "2026-11-12", null),
      // A day with more rows around it than are read: the 19th's small hours, then the 21st's, with no time.
      ...Array.from({ length: 500 }, () => watered("fern", "2026-11-20", "01:00")),
      watered("rose", "2026-11-21", null),
    ];
  },
};

/** A made-up module's kind of day total, 4th by its order: the day's high tides, under its own key. */
const TIDES: CalendarKind = {
  kind: "tides",
  label: "Tides",
  one: "tide",
  many: "tides",
  icon: "file",
  order: 4,
  total: { label: "High tides", one: "high tide", many: "high tides", of: (rows) => rowsOfKind(rows, "tide_day").reduce((sum, row) => sum + summaryNumber(row, "high"), 0) },
  say: (rows) => ({ tides: TIDES.total!.of(rows) }),
};

let dir: string;
let reads: TestReads;
let tabs: readonly Tab[];
let kinds: readonly CalendarKind[];

beforeAll(async () => {
  // The made-up module's table and its kind, the made-up home's, sea's and street's, as the door hands them to the
  // tool: each module's, in their order (the home's first, though its chores' order places them after the others).
  tabs = tabsWith([GARDEN_TAB as Tab]);
  kinds = calendarKinds([
    { module: HOME, kinds: HOME_KINDS },
    { module: GARDEN, kinds: [GARDEN_KIND] },
    { module: "made-up-sea", kinds: [TIDES] },
    { module: STREET, kinds: [WAVES] },
  ]);
  dir = await mkdtemp(join(tmpdir(), "life-archive-calendar-day-"));
  reads = testReads(dir, new Map(Object.entries(ROWS)));
});

afterAll(async () => {
  reads?.close();
  await rm(dir, { recursive: true, force: true });
});

const tableOf = (day: string, label: string) => {
  const answer = dayAnswer(reads.reads, tabs, kinds, day);
  return answer.tables.find((table) => table.table === label)!;
};

describe("calendar_day's day", () => {
  it("says the day's totals under the keys it always has, each kind in its own words, in the kinds' order, before its tables", () => {
    const answer = dayAnswer(reads.reads, tabs, kinds, "2026-11-11");
    // The street's waves 1st and the sea's tides 4th by their order, though the home's kinds are declared before them.
    expect(Object.keys(answer)).toEqual(["day", "runs", "waves", "tides", "chores", "tables"]);
    expect(answer).toMatchObject({ day: "2026-11-11", waves: 12, tides: 2, chores: { done: 2, asked: 3 } });
    // With no module declaring a kind, the core's keys alone: the day, when it runs, and its tables.
    expect(Object.keys(dayAnswer(reads.reads, tabs, [], "2026-11-11"))).toEqual(["day", "runs", "tables"]);
  });

  it("never lets a kind's words write over the answer's own keys or an earlier kind's, and says whose each one left out was", () => {
    const clashing: CalendarKind = { ...TIDES, kind: "clashing", say: () => ({ day: "not a day", runs: 0, tides: 99, swell: 1 }) };
    const answer = dayAnswer(reads.reads, tabs, [...kinds, clashing], "2026-11-11");
    expect(answer).toMatchObject({ day: "2026-11-11", runs: { from: expect.any(String), to: expect.any(String) }, tides: 2, swell: 1 });
    expect(answer.clashes).toEqual([
      `the clashing kind's "day" was left out: that key is the tool's own`,
      `the clashing kind's "runs" was left out: that key is the tool's own`,
      `the clashing kind's "tides" was left out: that key is the tides kind's`,
    ]);
  });

  it("hands each kind its own module's day rows alone: another module's rows of the same kind add nothing and replace nothing", () => {
    expect(dayAnswer(reads.reads, tabs, kinds, "2026-11-11")).toMatchObject({ waves: 12, tides: 2, chores: { done: 2, asked: 3 } });
    // The copy's rows are there: the kinds as declared, read with every module's rows, count them and take its chores for the home's.
    expect(dayAnswer(reads.reads, tabs, [WAVES, TIDES, ...HOME_KINDS], "2026-11-11")).toMatchObject({ waves: 1012, tides: 52, chores: { done: 9, asked: 9 } });
  });

  it("says a day with no rows as nothing, under the same keys", () => {
    const answer = dayAnswer(reads.reads, tabs, kinds, "2026-11-15");
    expect(answer).toMatchObject({ waves: 0, tides: 0, chores: null });
  });

  it("lists a module's table by the kind it declares, and not without its kind, nor a kind's whose table is not served", () => {
    const tables = (of: readonly CalendarKind[]) => dayAnswer(reads.reads, tabs, of, "2026-11-11").tables.map((table) => table.table);
    expect(tables(kinds)).toContain("Garden");
    expect(tables([])).not.toContain("Garden");
    expect(tables([])).toEqual([]);
    // A kind whose table is not served (the home's trips: no Trips table here) lists nothing.
    expect(tables(kinds)).toEqual(["Garden"]);
  });
});

describe("calendar_day's places", () => {
  it("says a row's place, as the module that keeps places copied it, only while that module is on", () => {
    const fern = tableOf("2026-11-11", "Garden").rows.find((row) => row.Plant === "fern")!;
    const entry = fern["entry"] as { module: string; origin: string; native_id: string };
    const key = { module: entry.module, origin: entry.origin, nativeId: entry.native_id };
    // Written as the module would, through a connection of its own to the calendar the reads read.
    const writing = openCalendar(join(dir, CALENDAR_FILE));
    new WhereCopy(writing).set("made-up-places", [{ key, where: { name: "Sampletown Park", area: "Sampletown", pin: [50.5, 10.5], maps: "https://www.google.com/maps/search/?api=1&query=Sampletown+Park" } }]);
    try {
      const rowOf = (providers: ReadonlySet<string>) => dayAnswer(reads.reads, tabs, kinds, "2026-11-11", providers).tables.find((table) => table.table === "Garden")!.rows.find((row) => row.Plant === "fern")!;
      expect(rowOf(new Set(["made-up-places"]))["where"]).toEqual({ name: "Sampletown Park", area: "Sampletown", maps: "https://www.google.com/maps/search/?api=1&query=Sampletown+Park" });
      expect(rowOf(new Set())).not.toHaveProperty("where");
    } finally {
      new WhereCopy(writing).set("made-up-places", [{ key, where: null }]);
      writing.close();
    }
  });
});

describe("calendar_day's cards with no time", () => {
  it("counts each card with no time on its own date", () => {
    const garden = tableOf("2026-11-11", "Garden");
    expect(garden.count).toBe(3);
    expect(tableOf("2026-11-12", "Garden").count).toBe(1);
    expect(tableOf("2026-11-13", "Garden").count).toBe(0);
  });

  it("lists a card with no time on its date, and none of the next date's, beside the day's timed ones", () => {
    const garden = tableOf("2026-11-11", "Garden");
    expect(garden.rows.map((row) => [row.Plant, row.Day])).toEqual([["basil", "2026-11-11"], ["mint", "2026-11-11"], ["fern", "2026-11-11"]]);
    // The 10th's evening keeps its small-hours watering, and not the 11th's kept at the 11th's midnight.
    expect(tableOf("2026-11-10", "Garden").rows.map((row) => row.Plant)).toEqual(["lemon tree"]);
    expect(tableOf("2026-11-12", "Garden").rows.map((row) => row.Plant)).toEqual(["rose"]);
  });

  it("counts only the rows it read and placed on the day, and says when there were more than it read", () => {
    const busy = tableOf("2026-11-20", "Garden");
    expect(busy).toMatchObject({ count: 0, rows: [], more: expect.stringMatching(/^more than 500 rows around the day/) });
    expect(tableOf("2026-11-11", "Garden")).not.toHaveProperty("more");
  });

  it("is what the calendar's rebuild would push", () => {
    expect(reads.calendar.drift()).toEqual([]);
  });
});

/** The description as every description begins and ends, around what it says a day holds. */
const described = (holds: string) => `One day of the calendar, 06:00 to 06:00 until the night's sleep after the day is in, then to when the owner fell asleep, if still up at 06:00, or woke, if earlier, in the archive's time zone, as the Events calendar shows it: ${holds}. Each row of a table carries its \`entry\` (its module, origin and native_id in the calendar), which a tool that attaches something to an entry (photos of it, say) takes as it is, and its \`where\` once he has said where it happened (its place's name, area and Google Maps link). Facts only: no message text.`;

/** The door's word of the calendar, around what it names among what the modules add. */
const about = (among: string) => `The archive's own calendar, as the Events calendar shows it: what each module that is on adds to it${among}. Days run 06:00 to 06:00 until the night's sleep after the day is in, then to when the owner fell asleep, if still up at 06:00, or woke, if earlier, in the archive's time zone.`;

describe("calendar_day's description and the door's word of the calendar", () => {
  it("lists words as a sentence does", () => {
    expect([[], ["a"], ["a", "b"], ["a", "b", "c"]].map((words) => listed(words))).toEqual(["", "a", "a and b", "a, b and c"]);
  });

  it("say what each kind on says of a day, then each row of each kind with cards, in the kinds' order, in their own words", () => {
    // The street's waves and the home's chores say; the knocks, picnics, parcels, chores and trips are rows, a picnic by its `one`.
    expect(dayToolDescription(KINDS)).toBe(
      described("how many waves he gave, how the day's chores went (done of asked), and each knock at his door, picnic, parcel sent, chore done and trip away, with its time and the people in it by name"),
    );
    expect(coreAbout(KINDS)).toBe(about(", every day's waves, knocks, picnics and chores among them"));
  });

  it("say only what the kinds on bring, as a sentence still, and with none that the calendar holds nothing yet", () => {
    expect(dayToolDescription(kindsOf("waves"))).toBe(described("how many waves he gave"));
    expect(dayToolDescription(kindsOf("picnics"))).toBe(described("each picnic, with its time and the people in it by name"));
    expect(dayToolDescription(kindsOf("waves", "knocks"))).toBe(described("how many waves he gave, and each knock at his door, with its time and the people in it by name"));
    expect(dayToolDescription(kindsOf("post", "trips"))).toBe(described("each parcel sent and trip away, with its time and the people in it by name"));
    expect(dayToolDescription([])).toBe(described("nothing yet, as no module that is on adds anything to the calendar"));
    expect(coreAbout(kindsOf("picnics"))).toBe(about(", every day's picnics among them"));
    // Kinds on that add nothing named, and none at all.
    expect(coreAbout(kindsOf("post", "trips"))).toBe(about(""));
    expect(coreAbout([])).toBe(about(", and none that is on adds anything yet"));
  });
});
