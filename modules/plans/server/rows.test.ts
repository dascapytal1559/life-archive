// The plans' rows made again as the server starts (rows.ts), over the made-up plans: every row made once when the
// calendar holds rows made before a row's shape changed, then not again until the shape or the unproven day changes. And
// a calendar whose events show only once backed (settings.json's plans.backedOnly), over the made-up shared calendar: the
// captain (21 December 2026), "can we remove events in my shared calendar with [her] unless I confirm (meaning that I
// have photos or journals or location data to back it up)", those still to come hidden with them, as he chose, or dotted
// until they end.

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { addDays, calendarDayOf, wallClock } from "life-archive/sdk/server.ts";
import { setClock, testingLifeArchive, type TestingLifeArchive } from "life-archive/sdk/testing.ts";
import { SHARED_CALENDAR, writeMadeUpPlans, writeMadeUpSharedCalendar } from "../fixtures/plans.ts";
import plansModule from "../module.ts";
import { PLANS } from "../wire.ts";
import type { PlanRows } from "./plans.ts";
import type { BackedOnly } from "./standing.ts";
import { keepRowsCurrent, pushEnded, ROWS_SHAPE, unknownCalendars } from "./rows.ts";

setClock({ timeZone: "Australia/Melbourne", locale: "en-AU" });
const NOW = wallClock("2026-12-05", "12:00");

let root: string;
let life: TestingLifeArchive;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), `${PLANS}-rows-`));
  life = await testingLifeArchive(root, plansModule);
  writeMadeUpPlans(life.module.db!, root, NOW);
  life.archive.calendar.rebuild();
});

afterEach(async () => {
  life.close();
  await rm(root, { recursive: true, force: true });
});

it("makes every row again once when they were made before, and again when the unproven day or the shape of a row changes", () => {
  const sink = life.archive.calendar.sink;
  const standings = () => sink.rowsOf(PLANS).map((row) => row.facts.standing ?? null);
  // Rows as an older shape pushed them: no standing.
  sink.replace(PLANS, sink.rowsOf(PLANS).map((row) => ({ ...row, facts: { ...row.facts, standing: null, sources: null } })));
  expect(standings().every((one) => one === null)).toBe(true);

  const calendar = life.module.context.calendar;
  let from = "2000-01-01";
  const rows: PlanRows = { db: life.module.db!, unprovenFrom: () => from };
  expect(keepRowsCurrent(rows, calendar, 1)).toBe(true);
  expect(standings().every((one) => one !== null)).toBe(true);
  expect(standings()).not.toContain("planned");
  expect(keepRowsCurrent(rows, calendar, 2)).toBe(false);

  // A day after every made-up plan: what nothing confirmed is only planned now.
  from = "2999-01-01";
  expect(keepRowsCurrent(rows, calendar, 3)).toBe(true);
  expect(standings()).toContain("planned");
  expect(standings()).not.toContain("unproven");

  // Made by this shape on the same unproven day: not again; by the shape before it on the same day: again.
  const made = (shape: number) => life.module.db!.prepare("UPDATE rows_made SET stamp = ? WHERE id = 1").run(JSON.stringify({ shape, unprovenFrom: from }));
  made(ROWS_SHAPE);
  expect(keepRowsCurrent(rows, calendar, 4)).toBe(false);
  made(ROWS_SHAPE - 1);
  expect(keepRowsCurrent(rows, calendar, 5)).toBe(true);
});

describe("a calendar whose events show only once backed", () => {
  const PAST = ["Choir concert", "Sampletown fair", "Dinner with Ada Sample"];
  const GAMES = { title: "Games night", end: wallClock(addDays(calendarDayOf(NOW), 2), "21:30") };
  let now: number;
  const rows = (backedOnly: readonly BackedOnly[]): PlanRows => ({ db: life.module.db!, unprovenFrom: () => "2000-01-01", backedOnly, now: () => now });
  const standings = () => Object.fromEntries(life.archive.calendar.sink.rowsOf(PLANS).filter((row) => [...PAST, GAMES.title].includes(String(row.facts.title))).map((row) => [row.facts.title, row.facts.standing]));

  beforeEach(() => {
    now = NOW;
    writeMadeUpSharedCalendar(life.module.db!, root, NOW);
  });

  it.each([
    { name: "none so named: each unbacked one dotted, as ever", rule: [], standings: ["unproven", "unproven", "confirmed", "unproven"] },
    { name: "named by its name: left out, those to come too, the backed one staying", rule: [{ calendar: "Riley and Ada" }], standings: ["planned", "planned", "confirmed", "planned"] },
    { name: "named by Google's id for it, those to come dotted", rule: [{ calendar: SHARED_CALENDAR, upcoming: "dotted" as const }], standings: ["planned", "planned", "confirmed", "unproven"] },
  ])("$name", ({ rule, standings: expected }) => {
    keepRowsCurrent(rows(rule), life.module.context.calendar, NOW);
    expect(standings()).toEqual(Object.fromEntries([...PAST, GAMES.title].map((title, at) => [title, expected[at]])));
    // Every other calendar of his keeps its own.
    expect(life.archive.calendar.sink.rowsOf(PLANS).find((row) => row.facts.title === "Lunch with Bruno Example")!.facts.standing).toBe("unproven");
  });

  it("takes a dotted one off the calendar by itself once it ends, though the server was off as it did", () => {
    const dotted = rows([{ calendar: "Riley and Ada", upcoming: "dotted" }]);
    const { calendar } = life.module.context;
    keepRowsCurrent(dotted, calendar, NOW);
    now = GAMES.end - 1;
    expect(pushEnded(dotted, calendar, now)).toBe(0);
    expect(standings()[GAMES.title]).toBe("unproven");
    now = GAMES.end + 3 * 86_400_000;
    expect(pushEnded(dotted, calendar, now)).toBe(1);
    expect(standings()[GAMES.title]).toBe("planned");
  });

  it("tells a name that is no calendar of his, as a wrong one would leave its events shown", () => {
    expect(unknownCalendars(rows([{ calendar: "riley AND ada" }, { calendar: "Riley and Cleo" }]))).toEqual(["Riley and Cleo"]);
  });
});
