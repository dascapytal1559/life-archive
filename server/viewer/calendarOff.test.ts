// The Events calendar's day summaries (calendarDays.ts) hand the page every module's day rows as they were pushed,
// naming their people through each module's owner and saying who of everyone on the days each owner hides; a module
// that is switched off (or broken) contributes nothing (rows, names, hidden), although its rows stay in the calendar's
// file as they were (push.ts). On made-up rows of three made-up modules (one that keeps letters, one that keeps
// stretches, and the garden), pushed by hand, with the modules on and then off: the core names no module.

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CALENDAR_FILE, openCalendar, type CalendarDb } from "../calendar/db.ts";
import type { EventOwner } from "../calendar/owners.ts";
import type { CalendarRow } from "../calendar/rows.ts";
import { EventSink } from "../calendar/sink.ts";
import { calendarDays } from "./calendarDays.ts";
import { closeReads, openReads } from "./connection.ts";
import type { Reads } from "./tab.ts";

const DAY = "2026-03-01";
const ASK = { from: DAY, to: "2026-03-02" };

const row = (module: string, kind: string, over: Partial<CalendarRow>): CalendarRow => ({
  module, origin: "made-up", nativeId: `${kind}-${over.nativeId ?? "1"}`, shape: "day", kind, subkind: null, at: Date.parse(`${DAY}T06:00:00+11:00`), atEnd: null, day: DAY, self: true,
  direction: null, size: null, hasContent: false, people: [], facts: {}, summary: null, ...over,
});

/** Modules made up for the test, each with day rows of kinds the core has never heard of. */
const LETTERS = "letters";
const STRETCHES = "stretches";
const GARDEN = "garden";

/**
 * What the three would have pushed for the day: a count of letters, two people written to, a visit from a third, how
 * the stretches went, and the garden's day (with the same ids as the letters', which are its own people).
 */
const ROWS: CalendarRow[] = [
  row(LETTERS, "letters", { summary: { letters: 7 } }),
  row(LETTERS, "letters_to", { nativeId: "a", people: [1], summary: { letters: 4 } }),
  row(LETTERS, "letters_to", { nativeId: "b", people: [2], summary: { letters: 3 } }),
  row(LETTERS, "visit", { shape: "moment", nativeId: "c", people: [3], at: Date.parse(`${DAY}T12:00:00+11:00`) }),
  row(STRETCHES, "stretch_day", { summary: { done: ["Stretch"], notDone: [], notYet: [] } }),
  row(GARDEN, "beds_watered", { people: [3, 1], summary: { beds: 4, which: ["north", "south"], by: { north: "hose" } } }),
];

const OWNER: EventOwner = {
  labelPeople: (ids) => Object.fromEntries(ids.map((id) => [id, `Sample ${id}`])),
  detail: () => null,
  hiddenPeople: (ids) => ids.filter((id) => id === 3),
};

/** The garden's owner: it names its own people, but not its 3, and hides its 1. */
const GARDEN_OWNER: EventOwner = {
  labelPeople: (ids) => Object.fromEntries(ids.filter((id) => id !== 3).map((id) => [id, `Plot keeper ${id}`])),
  detail: () => null,
  hiddenPeople: (ids) => ids.filter((id) => id === 1),
};

/** The day rows as the answer gives them, by module, then kind, then the order they were pushed. */
const LETTERS_ROWS = [
  { module: LETTERS, kind: "letters", people: [], summary: { letters: 7 } },
  { module: LETTERS, kind: "letters_to", people: [1], summary: { letters: 4 } },
  { module: LETTERS, kind: "letters_to", people: [2], summary: { letters: 3 } },
];
const GARDEN_ROWS = [{ module: GARDEN, kind: "beds_watered", people: [3, 1], summary: { beds: 4, by: { north: "hose" }, which: ["north", "south"] } }];
const STRETCHES_ROWS = [{ module: STRETCHES, kind: "stretch_day", people: [], summary: { done: ["Stretch"], notDone: [], notYet: [] } }];

describe("a module switched off on the calendar's day summaries", () => {
  let dir: string;
  let calendar: CalendarDb;
  const opened: Reads[] = [];
  const readsWith = (off: readonly string[]) => {
    const reads = openReads(join(dir, CALENDAR_FILE), new Map([[LETTERS, OWNER], [GARDEN, GARDEN_OWNER]]), new Map(), new Set(off));
    opened.push(reads);
    return reads;
  };

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), "life-archive-calendar-off-"));
    calendar = openCalendar(join(dir, CALENDAR_FILE));
    const sink = new EventSink(calendar);
    for (const module of new Set(ROWS.map((r) => r.module))) sink.push(module, ROWS.filter((r) => r.module === module));
  });

  afterAll(async () => {
    for (const reads of opened) closeReads(reads);
    calendar.close();
    await rm(dir, { recursive: true, force: true });
  });

  it("shows every module that is on: its day rows as pushed, a kind it does not know among them, its people named by its owner, and whom each hides", () => {
    const answer = calendarDays(readsWith([]), ASK);
    expect(answer.days).toEqual([{ day: DAY, rows: [...GARDEN_ROWS, ...LETTERS_ROWS, ...STRETCHES_ROWS] }]);
    // Each module's people by its own ids: the garden's 1 is not the letters' 1, and one its owner does not know is called by its number.
    expect(answer.people).toEqual({ [GARDEN]: { 1: "Plot keeper 1", 3: "Person 3" }, [LETTERS]: { 1: "Sample 1", 2: "Sample 2" } });
    // Each hides its own: the letters their 3 (on the day by a visit alone), not their 1; the garden its 1, not its 3.
    expect(answer.hidden).toEqual({ [GARDEN]: [1], [LETTERS]: [3] });
  });

  it("shows nothing of a module once it is off, though its rows are still in the calendar", () => {
    const answer = calendarDays(readsWith([LETTERS]), ASK);
    expect(answer.days).toEqual([{ day: DAY, rows: [...GARDEN_ROWS, ...STRETCHES_ROWS] }]);
    // Nobody of the letters' is named and nobody hidden: with the module off nobody is left to name them.
    expect(answer.people).toEqual({ [GARDEN]: { 1: "Plot keeper 1", 3: "Person 3" } });
    expect(answer.hidden).toEqual({ [GARDEN]: [1] });
    expect(new EventSink(calendar).rowsOf(LETTERS)).toHaveLength(4);
  });

  it("leaves the day out altogether when everything it had is off", () => {
    expect(calendarDays(readsWith([LETTERS, STRETCHES, GARDEN]), ASK)).toEqual({ days: [], people: {}, hidden: {}, closes: [] });
  });
});
