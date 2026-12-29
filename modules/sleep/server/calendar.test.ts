// Each night on the core's calendar (calendar.ts), the Sleep table over them (table.ts) and their drawer: a made-up
// Eight Sleep export imported as the server imports it pushes a row for each night, from in bed to woke and
// its four times in its facts, the tracker's own (no time told); imported again it pushes nothing new, and a later
// export's changed night moves its row; the calendar's rebuild makes the same rows, so nothing drifts. Made-up nights only.

import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { cardDay } from "life-archive/sdk/calendar.ts";
import { addDays, calendarDayOf, dayKey, wallClock } from "life-archive/sdk/server.ts";
import { EVENTS_DAY_BEGINS, NO_FILTERS, testingLifeArchive, type TestingLifeArchive } from "life-archive/sdk/testing.ts";
import { awakeText, BACK_TITLE, hoursText, sleepEvents as sleepCards } from "../calendarKind.ts";
import { readNight, type EightSleepSession } from "../connectors/eight-sleep-export/night.ts";
import { madeUpNapsAndReturns, madeUpSession, madeUpSessions, MADE_UP_EIGHT_SLEEP, writeMadeUpExport } from "../fixtures/nights.ts";
import sleep from "../module.ts";
import { nights } from "./sleeps.ts";
import { nightRows, SLEEP_NIGHT_KIND, sleepEvents } from "./calendar.ts";
import { SLEEP_TAB } from "./table.ts";

const PAGE = { offset: 0, limit: 500, sort: "when", direction: "desc" as const, after: null };
const NOW = Date.parse("2026-12-05T01:00:00Z");

let root: string;
let life: TestingLifeArchive;
const today = calendarDayOf(NOW);

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "life-archive-sleep-calendar-"));
  life = await testingLifeArchive(root, sleep);
  await mkdir(join(root, "connectors"), { recursive: true });
  await writeFile(join(root, "connectors", "eight-sleep-export.json"), JSON.stringify({ enabled: true }));
}, 60_000);

afterAll(async () => {
  life.close();
  await rm(root, { recursive: true, force: true });
});

/** The calendar's rows of the nights, as it keeps them: key, its sleep's start and end, day, facts, and when told and how. */
const kept = () =>
  (
    life.reads().calendar.prepare(`SELECT native_id, subkind, at, at_end, day, facts, told_at, time_basis FROM event WHERE module = 'sleep' AND kind = ? ORDER BY at`).all(SLEEP_NIGHT_KIND) as Array<{
      native_id: string;
      subkind: string | null;
      at: number;
      at_end: number | null;
      day: string;
      facts: string;
      told_at: number | null;
      time_basis: string | null;
    }>
  ).map(({ facts, ...row }) => ({ ...row, facts: JSON.parse(facts) as Record<string, string | number | null> }));

describe("each night on the calendar", () => {
  it("is pushed as an export is imported, a row a night, from in bed to woke and its four times beside it, the tracker's own", async () => {
    const sessions = madeUpSessions(NOW, 5);
    await writeMadeUpExport(root, sessions);
    await life.archive.importHistory("eight-sleep-export", join(root, MADE_UP_EIGHT_SLEEP));
    const rows = kept();
    expect(rows).toHaveLength(5);
    const night = nights(life.module.db!).at(-1)!;
    const row = rows.find((r) => r.facts.night === night.day)!;
    expect([row.subkind, row.at, row.at_end, row.day]).toEqual([null, night.bedAt, night.wokeAt, dayKey(night.bedAt!)]);
    expect(row.facts).toMatchObject({ bed: night.bedAt, asleep: night.asleepAt, woke: night.wokeAt, up: night.upAt, slept: night.sleep });
    // The same key every export: the tracker's own; never a time told.
    expect(rows.map((r) => r.native_id)).toEqual(sessions.map((session) => String(session.ts)).sort());
    expect(rows.every((r) => r.told_at === null && r.time_basis === null)).toBe(true);
    expect(life.archive.calendar.drift()).toEqual([]);
  });

  it("is pushed again for a night that changed, moving with it, and a later export's new night joins them", async () => {
    const before = kept();
    const sessions = madeUpSessions(NOW, 5);
    const next = join("platform-exports", "eight-sleep", addDays(today, 1));
    // The same nights, the first ten minutes longer out of bed before lying down (and so every time of it later), and a night more.
    const [first, ...rest] = sessions;
    const [lying, ...stages] = first.stages!;
    const later = [{ ...first, stages: [{ ...lying, duration: lying.duration! + 600 }, ...stages] }, ...rest, madeUpSession(today, 99)];
    await writeMadeUpExport(root, later, next);
    const result = await life.archive.importHistory("eight-sleep-export", join(root, next));
    expect(result.counts.events).toEqual({ sleep_night: { added: 1, updated: 1, unchanged: 4 } });
    const after = kept();
    expect(after).toHaveLength(before.length + 1);
    const moved = (row: { native_id: string }) => row.native_id === String(first.ts);
    expect(after.filter(moved).map((row) => [row.at, row.at_end])).toEqual(before.filter(moved).map((row) => [row.at + 600_000, row.at_end! + 600_000]));
    expect(life.archive.calendar.drift()).toEqual([]);
  });

  it("is one row for a night he went back to bed in, keyed on its first session: a session imported before its night loses its own row", async () => {
    // Tomorrow night, and a session he was back in bed for 40 minutes after he got up from it, imported first, alone.
    const tomorrow = addDays(today, 1);
    const main = madeUpSession(tomorrow, 100);
    const up = readNight(main, "/made-up.zip").night.upAt!;
    const minutes: Array<[string, number]> = [["out", 5], ["awake", 10], ["light", 60], ["awake", 5], ["out", 5]];
    const back: EightSleepSession = { ts: Math.round((up + 35 * 60_000) / 1000), score: 60, stages: minutes.map(([stage, m]) => ({ stage, duration: m * 60 })) };
    const backNight = readNight(back, "/made-up.zip").night;
    const first = join("platform-exports", "eight-sleep", addDays(today, 2));
    await writeMadeUpExport(root, [back], first);
    await life.archive.importHistory("eight-sleep-export", join(root, first));
    const alone = kept().find((row) => row.native_id === String(back.ts))!;
    expect(backNight.bedAt! - up).toBe(40 * 60_000);
    expect(alone.facts).toMatchObject({ night: calendarDayOf(backNight.bedAt!), slept: 3600 });
    expect(sleepCards(SLEEP_TAB.rows(life.reads(), NO_FILTERS, PAGE).rows.filter((row) => row.cells.when === alone.at)).find((card) => card.eventPart === undefined)!.title).toBe("Nap");

    const second = join("platform-exports", "eight-sleep", addDays(today, 3));
    await writeMadeUpExport(root, [main], second);
    await life.archive.importHistory("eight-sleep-export", join(root, second));
    const rows = kept();
    expect(rows.some((row) => row.native_id === String(back.ts))).toBe(false);
    const night = rows.find((row) => row.native_id === String(main.ts))!;
    const joined = nights(life.module.db!).find((n) => n.day === tomorrow)!;
    expect([night.at, night.at_end]).toEqual([joined.bedAt, joined.wokeAt]);
    expect(joined.wokeAt).toBe(backNight.wokeAt);
    expect(night.facts).toMatchObject({ night: tomorrow, up: backNight.upAt, slept: joined.sleep });
    expect(joined.nap).toBe(false);
    // The 40 minutes he was up between them are a gap: his getting up and going back to bed on the calendar.
    expect(night.facts.gaps).toBe(JSON.stringify([[up, backNight.bedAt]]));
    const cards = sleepCards(SLEEP_TAB.rows(life.reads(), NO_FILTERS, PAGE).rows.filter((row) => row.cells.when === night.at));
    expect(cards.filter((card) => card.eventPart?.startsWith("gap-")).map((card) => [card.title, card.at])).toEqual([["Out of bed", up], [BACK_TITLE, backNight.bedAt]]);
    expect(life.archive.calendar.drift()).toEqual([]);
  });

  it("is what the calendar's rebuild makes from the nights, and a night's lost time drifts until it is rebuilt", () => {
    const count = kept().length;
    expect(life.archive.calendar.rebuild().sleep).toEqual({ added: 0, updated: 0, unchanged: count, forgotten: 0 });
    const db = life.module.db!;
    // The oldest night, a session alone (the newest is two joined: its first session's up is not the night's).
    const night = nights(db).at(-1)!;
    db.prepare("UPDATE sleep_night SET up_at = NULL WHERE id = ?").run(night.id);
    expect(life.archive.calendar.drift()).toEqual([{ module: "sleep", origin: "eight-sleep", nativeId: expect.any(String), kind: SLEEP_NIGHT_KIND, change: "differs" }]);
    expect(life.archive.calendar.rebuild().sleep).toMatchObject({ updated: 1 });
    expect(life.archive.calendar.drift()).toEqual([]);
  });

  it("is the Sleep table's row, newest first: when it began, its night, its four times, how long he slept, how long he had been awake and its gaps", () => {
    const reads = life.reads();
    const answer = SLEEP_TAB.rows(reads, NO_FILTERS, PAGE);
    expect(answer.total).toBe(kept().length);
    expect(Object.keys(answer.rows[0].cells)).toEqual(["when", "night", "bed", "asleep", "woke", "up", "slept", "awake", "gaps"]);
    const all = nights(life.module.db!);
    const newest = all.find((night) => night.bedAt === answer.rows[0].cells.when)!;
    expect(answer.rows[0].cells).toMatchObject({ bed: newest.bedAt, asleep: newest.asleepAt, woke: newest.wokeAt, up: newest.upAt, slept: newest.sleep });
    expect(hoursText(Number(answer.rows[0].cells.slept))).toMatch(/^\d+(\.\d)?hr$/);
    // Each night but the first (nothing before it) says how long he had been awake, in a day's hours.
    expect(answer.rows.slice(0, -1).every((row) => /^\d+(\.\d)?hr day$/.test(String(row.cells.awake)))).toBe(true);
    expect(answer.rows.at(-1)!.cells.awake).toBeNull();
    expect(awakeText(3600, true)).toBe("1hr");
    expect(sleep.tabs).toEqual([SLEEP_TAB]);
  });

  it("opens a drawer that says how the night went: in bed, each stage, its score and vitals", () => {
    const night = nights(life.module.db!).find((n) => n.score !== null && n.upAt !== null && n.heartRate !== null && n.rmssd !== null && n.breathingRate !== null)!;
    const detail = sleepEvents(life.module.db!).detail(SLEEP_NIGHT_KIND, "eight-sleep", kept().find((row) => row.at === night.bedAt)!.native_id)!;
    expect(detail.more.map((field) => [field.label, field.value])).toEqual([
      ["Time in bed", Math.round((night.upAt! - night.bedAt!) / 1000)],
      ["Deep", night.deep],
      ["REM", night.rem],
      ["Light", night.light],
      ["Awake in bed", night.awake],
      ...(night.out > 0 ? [["Out of bed in the night", night.out]] : []),
      ["Sleep score", night.score],
      ["Lowest heart rate", `${Math.round(night.heartRate!.lowest)} bpm`],
      ["HRV", `${Math.round(night.rmssd!)} ms`],
      ["Breathing", `${Number(night.breathingRate!.toFixed(1))} a minute`],
    ]);
    expect(sleepEvents(life.module.db!).detail(SLEEP_NIGHT_KIND, "eight-sleep", "nope")).toBeNull();
    expect(sleepEvents(life.module.db!).detail("workout", "eight-sleep", String(night.id))).toBeNull();
  });
});

describe("a night's row", () => {
  const night = { origin: "eight-sleep", nativeId: "100", day: "2026-03-01", bed: 1_000, asleep: 2_000, woke: 3_000, up: 4_000, sleptSeconds: 30_240, awake: { seconds: 50_400, nap: false }, gaps: [] };

  it("keeps its start in bed and its end at woke, its four times, the seconds he slept and the hours awake before it", () => {
    expect(nightRows(night).map((row) => [row.nativeId, row.kind, row.subkind, row.at, row.atEnd, row.facts])).toEqual([
      ["100", SLEEP_NIGHT_KIND, null, 1_000, 3_000, { night: "2026-03-01", bed: 1_000, asleep: 2_000, woke: 3_000, up: 4_000, slept: 30_240, awake: 50_400 }],
    ]);
    expect(nightRows({ ...night, awake: { seconds: 18_000, nap: true } })[0].facts).toMatchObject({ awake: 18_000, nap: 1 });
    expect(nightRows({ ...night, sleptSeconds: 0, awake: null })[0].facts).toEqual({ night: "2026-03-01", bed: 1_000, asleep: 2_000, woke: 3_000, up: 4_000 });
  });

  it("is on the day its first card is on, so a night in bed before a day's end and asleep after it is read and counted there", () => {
    const [inBed, asleep] = [wallClock("2026-11-02", "05:50"), wallClock("2026-11-02", "06:10")];
    const [row] = nightRows({ ...night, bed: inBed, asleep, woke: asleep + 25_200_000, up: asleep + 26_000_000 });
    const cards = sleepCards([{ id: "1", at: row.at, cells: { when: row.at, night: "1 Nov 2026", ...row.facts, awake: null } }]);
    expect([row.at, ...cards.map((card) => card.at)]).toEqual([inBed, inBed, asleep, asleep + 26_000_000]);
    // Its row is on the calendar's day (06:00 to 06:00) its first card is on, 1 November, so that day's read has it.
    const day = (at: number) => cardDay({ at, allDay: false }, EVENTS_DAY_BEGINS);
    expect([day(row.at), day(cards[0].at), day(cards[1].at)]).toEqual(["2026-11-01", "2026-11-01", "2026-11-02"]);
    // With no time in bed, where its sleep begins.
    expect(nightRows({ ...night, bed: null }).map((one) => one.at)).toEqual([2_000]);
  });

  it("takes in bed and out of bed for a missing end, is a moment with one time, and is none with no time", () => {
    expect(nightRows({ ...night, asleep: null, woke: null }).map((row) => [row.at, row.atEnd])).toEqual([[1_000, 4_000]]);
    expect(nightRows({ ...night, bed: null, asleep: null, woke: null }).map((row) => [row.at, row.atEnd, row.facts.bed])).toEqual([[4_000, null, null]]);
    expect(nightRows({ ...night, bed: null, asleep: null, woke: null, up: null })).toEqual([]);
  });
});

// The review agreed 9 December 2026: the table's count of nights leaves the naps out, as the Sleep page does.
it("charts the nights alone: a nap is no night, nor is a day with no sleep on it", async () => {
  // Twenty nights but the tenth, so a day stands empty, with the naps and returns to bed made for them.
  const made = madeUpSessions(NOW, 20).filter((_, n) => n !== 9);
  const sessions = [...made, ...madeUpNapsAndReturns(made)].toSorted((a, b) => a.ts! - b.ts!);
  const later = join(root, "platform-exports", "eight-sleep", addDays(today, 3));
  await writeMadeUpExport(root, sessions, join("platform-exports", "eight-sleep", addDays(today, 3)));
  await life.archive.importHistory("eight-sleep-export", later);
  const naps = nights(life.module.db!).filter((night) => night.nap).length;
  expect(naps).toBeGreaterThan(0);
  const { buckets, total } = SLEEP_TAB.volume(life.reads(), NO_FILTERS, { grain: "day", measure: "nights", split: null });
  expect(total).toBe(kept().length - naps);
  expect(buckets.some((bucket) => bucket.value === 0)).toBe(true);
});
