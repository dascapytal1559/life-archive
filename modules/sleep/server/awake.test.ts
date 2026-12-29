// A night's "14hr day", the Sleep table's Awake before (calendar.ts's awakeBefore): how long he had been awake when he
// lay down, from his last waking before it, a night's or a nap's; the word "day" only when that waking was a night's. First the count
// on made-up times alone (a whole number of hours, no night before, a waking more than a day back, a nap, overlapping
// sessions), then through an import of made-up sessions as the server imports them: the Sleep table's Awake before, a night
// imported before the one that comes before it, and a nap that comes between. Made-up nights only.

import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addDays, wallClock } from "life-archive/sdk/server.ts";
import { NO_FILTERS, setClock, testingLifeArchive, type TestingLifeArchive } from "life-archive/sdk/testing.ts";
import type { EightSleepSession } from "../connectors/eight-sleep-export/night.ts";
import { writeMadeUpExport } from "../fixtures/nights.ts";
import sleep from "../module.ts";
import { NAP_SECONDS } from "../wire.ts";
import { AWAKE_WINDOW_MS, awakeBefore, type Rest } from "./calendar.ts";
import { SLEEP_TAB } from "./table.ts";

const HOUR = 3600_000;

describe("how long he had been awake when he lay down", () => {
  /** A made-up session that lay down at hour `bed` and woke at hour `woke` (hours from an arbitrary origin), sleeping `slept` hours. */
  const rest = (id: number, bed: number | null, woke: number | null, slept: number): Rest => ({ id, bed: bed === null ? null : bed * HOUR, woke: woke === null ? null : woke * HOUR, sleptSeconds: slept * 3600 });

  it("counts from the night before's waking to lying down, a night's, and says a whole number of hours as it is", () => {
    const night = rest(1, 0, 8, 8);
    expect(awakeBefore(rest(2, 22, 30, 8), [night])).toEqual({ seconds: 14 * 3600, nap: false });
    expect(awakeBefore(rest(2, 23.5, 31, 7), [night])).toEqual({ seconds: 15.5 * 3600, nap: false });
  });

  it("counts from the latest waking before it, a nap's included, and calls it a nap's when that session slept under three hours", () => {
    const all = [rest(1, 0, 8, 8), rest(2, 13, 14.5, 1.5), rest(3, 22, 30, 8)];
    expect(awakeBefore(all[2], all)).toEqual({ seconds: 7.5 * 3600, nap: true });
    expect(NAP_SECONDS).toBe(3 * 3600);
    // Three hours exactly is a night: a sleep of its own, a day's count.
    expect(awakeBefore(rest(3, 22, 30, 8), [rest(1, 0, 8, 8), rest(2, 13, 14.5, 3)])).toEqual({ seconds: 7.5 * 3600, nap: false });
  });

  it("says nothing without a bed time, without a night before, or when the last waking was a day or more before", () => {
    const night = rest(1, 0, 8, 8);
    expect(awakeBefore(rest(2, null, 30, 8), [night])).toBeNull();
    expect(awakeBefore(rest(1, 0, 8, 8), [night])).toBeNull();
    expect(awakeBefore(rest(2, 22, 30, 8), [rest(1, 0, null, 0)])).toBeNull();
    expect(awakeBefore(rest(2, 8 + AWAKE_WINDOW_MS / HOUR, 40, 8), [night])).toBeNull();
    expect(awakeBefore(rest(2, 8 + AWAKE_WINDOW_MS / HOUR - 0.5, 40, 8), [night])).toEqual({ seconds: (AWAKE_WINDOW_MS / HOUR - 0.5) * 3600, nap: false });
  });

  it("leaves out a session that woke after he lay down, as overlapping sessions do", () => {
    const all = [rest(1, 0, 8, 8), rest(2, 22, 26.7, 3.1), rest(3, 26, 36, 8)];
    expect(awakeBefore(all[2], all)).toEqual({ seconds: 18 * 3600, nap: false });
  });
});

describe("the In bed entries of imported sessions", () => {
  setClock({ timeZone: "Australia/Melbourne", locale: "en-AU" });
  let root: string;
  let life: TestingLifeArchive;
  // Fixed base in February (no Melbourne DST change across D(1)..D(11)), so overnight durations never shift by an hour.
  const D = (n: number) => addDays("2026-02-01", n);

  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), "life-archive-sleep-awake-"));
    life = await testingLifeArchive(root, sleep);
    await mkdir(join(root, "connectors"), { recursive: true });
    await writeFile(join(root, "connectors", "eight-sleep-export.json"), JSON.stringify({ enabled: true }));
  }, 60_000);

  afterAll(async () => {
    life.close();
    await rm(root, { recursive: true, force: true });
  });

  /** A night that lay down at `clock` on `day`: 10 minutes awake, then eight hours asleep (woke 8h10m after lying down), 5 minutes awake after. */
  const night = (day: string, clock: string): EightSleepSession => ({
    ts: wallClock(day, clock) / 1000,
    stages: [{ stage: "awake", duration: 600 }, { stage: "light", duration: 3 * 3600 }, { stage: "deep", duration: 3600 }, { stage: "rem", duration: 4 * 3600 }, { stage: "awake", duration: 300 }],
  });
  /** An hour's nap that lay down at `clock` on `day`. */
  const nap = (day: string, clock: string): EightSleepSession => ({ ts: wallClock(day, clock) / 1000, stages: [{ stage: "light", duration: 1800 }, { stage: "deep", duration: 1800 }] });

  let exports = 0;
  const bring = async (...sessions: EightSleepSession[]) => {
    const folder = join("platform-exports", "eight-sleep", `awake-${++exports}`);
    await writeMadeUpExport(root, sessions, folder);
    await life.archive.importHistory("eight-sleep-export", join(root, folder));
  };
  /** How long he had been awake before each night, by the minute he lay down, as the Sleep table says it ("" for no count). */
  const titles = () => {
    const rows = SLEEP_TAB.rows(life.reads(), NO_FILTERS, { offset: 0, limit: 100, sort: "when", direction: "asc" as const, after: null }).rows;
    return rows.map((row): [string, string] => [new Date(row.cells.bed as number).toISOString().slice(0, 16), String(row.cells.awake ?? "")]);
  };
  const lying = (day: string, clock: string) => new Date(wallClock(day, clock)).toISOString().slice(0, 16);

  it("say the hours awake since the night before, plain for the first night and for one more than a day after the last waking", async () => {
    await bring(night(D(2), "22:50"), night(D(3), "22:50"), night(D(7), "23:00"));
    expect(titles()).toEqual([
      [lying(D(2), "22:50"), ""],
      // The first night woke at 07:00 on D3 (lying down 22:50, ten minutes awake, eight hours asleep); lying down again at 22:50 is 15h50m.
      [lying(D(3), "22:50"), "15.8hr day"],
      // The last waking was at 07:00 on D4, days before.
      [lying(D(7), "23:00"), ""],
    ]);
  });

  it("move the count of a night that follows one imported later, and a nap between them takes the word day away", async () => {
    // A night before the first, imported after it: the first now counts from it, and the second's row is unchanged.
    await bring(night(D(1), "22:50"));
    expect(titles().slice(0, 3)).toEqual([
      [lying(D(1), "22:50"), ""],
      [lying(D(2), "22:50"), "15.8hr day"],
      [lying(D(3), "22:50"), "15.8hr day"],
    ]);
    // A nap at 13:00 on D3 (asleep till 14:00), after the 07:00 waking: it counts 6hr of day, and the night after counts from the nap, 8h50m, with no "day".
    await bring(nap(D(3), "13:00"));
    expect(titles().filter(([at]) => at >= lying(D(3), "00:00") && at <= lying(D(3), "23:59"))).toEqual([
      [lying(D(3), "13:00"), "6hr day"],
      [lying(D(3), "22:50"), "8.8hr"],
    ]);
    // The calendar's rebuild makes the same rows, so nothing drifts, nor does a night's neighbour's row.
    expect(life.archive.calendar.drift()).toEqual([]);
  });

  it("make a whole number of hours plain, never a '.0'", async () => {
    // Woke at 07:00 on D11, lying down again at 22:00: fifteen hours.
    await bring(night(D(10), "22:50"), night(D(11), "22:00"));
    const rows = titles().filter(([at]) => at >= lying(D(10), "00:00"));
    expect(rows).toEqual([
      [lying(D(10), "22:50"), ""],
      [lying(D(11), "22:00"), "15hr day"],
    ]);
  });
});
