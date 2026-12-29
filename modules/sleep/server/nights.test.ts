// The nights a sleep tracker recorded: a made-up Eight Sleep session read as its night (../connectors/eight-sleep-export/
// night.ts: its four times, its stages' seconds, its vitals), the night's check (../events.ts), and the
// eight-sleep-export connector run as the server runs it (a process of its own, its nights checked and applied to the
// module's database, nights.ts) on a made-up export's zip: imported again it adds nothing, and a later export beside it
// adds only its new night and brings a changed one up to date. Then what the Sleep page's route, the Sources tab and
// the agents' sleep_nights answer of them; the nights' one-time move from the health module's database (db.ts); and the
// made-up nights. Made-up nights only.

import { once } from "node:events";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addDays, calendarDayOf, Clock, Effect, wallClock } from "life-archive/sdk/server.ts";
import { openModuleDatabase, testingLifeArchive, validateEvent, type TestingLifeArchive } from "life-archive/sdk/testing.ts";
import { AFTER_BUILT_TALLY, NO_BUILD_TIME_TALLY, NO_SCORE_TALLY, NOT_KEPT_TALLY, UNREAD_TALLY } from "../connectors/eight-sleep-export/read.ts";
import { readNight, type EightSleepSession } from "../connectors/eight-sleep-export/night.ts";
import { checkSleepNight, checkSleepNightHeld, SLEEP_KINDS, SLEEP_NIGHT_HELD, type SleepEvent, type SleepNightEvent } from "../events.ts";
import { madeUpSession, madeUpSessions, MADE_UP_EIGHT_SLEEP, sessionEnd, writeMadeUpExport, writeMadeUpNights } from "../fixtures/nights.ts";
import sleep from "../module.ts";
import { SLEEP_API, STAGED_NIGHTS, type SleepAnswer } from "../wire.ts";
import { sleepAgents } from "./agents.ts";
import { SLEEP_DATABASE, SLEEP_DB } from "./db.ts";
import { createSleepApi } from "./http.ts";
import { applySleep, broughtSleep, sleepCountsSaid } from "./nights.ts";
import { nights, sleeps } from "./sleeps.ts";

const iso = (ms: number) => new Date(ms).toISOString();
const MINUTE = 60_000;

describe("an Eight Sleep session read as its night", () => {
  // 22:00 out of bed 30 min, awake 20, light 60, out 5 (a trip in the night), light 40, deep 50, REM 30, awake 15, out 10.
  const start = Date.parse("2026-02-10T11:00:00Z");
  const session: EightSleepSession = {
    ts: start / 1000,
    score: 0,
    stages: [
      { stage: "out", duration: 1800 },
      { stage: "awake", duration: 1200 },
      { stage: "light", duration: 3600 },
      { stage: "out", duration: 300 },
      { stage: "light", duration: 2400 },
      { stage: "deep", duration: 3000 },
      { stage: "rem", duration: 1800 },
      { stage: "awake", duration: 900 },
      { stage: "out", duration: 600 },
    ],
    snoring: [
      { start: iso(start + 90 * MINUTE), end: iso(start + 95 * MINUTE), duration: 300, intensity: "light" },
      { start: iso(start + 100 * MINUTE), end: iso(start + 130 * MINUTE), duration: 1800, intensity: "none" },
    ],
    elevationEvents: [{ timestamp: iso(start + 40 * MINUTE), presetName: "sleep", reason: "smart-bedtime", headAngle: 10, feetAngle: 0 }],
    timeseries: {
      heartRate: [[iso(start + 60 * MINUTE), 60], [iso(start + 65 * MINUTE), 56], [iso(start + 70 * MINUTE), 0], [iso(start + 75 * MINUTE), 64]],
      hrv: [[iso(start + 60 * MINUTE), 100], [iso(start + 65 * MINUTE), 900], [iso(start + 70 * MINUTE), 120]],
      rmssd: [[iso(start + 60 * MINUTE), 30], [iso(start + 65 * MINUTE), 40]],
      refinedRespiratoryRateNightly: [[iso(start + 60 * MINUTE), 13.04]],
      respiratoryRate: [[iso(start + 60 * MINUTE), 99]],
      tempRoomC: [[iso(start), 19], [iso(start + 60 * MINUTE), 20]],
      tnt: [[iso(start + 61 * MINUTE), 1], [iso(start + 90 * MINUTE), 1]],
      heating: [],
      respitoryRateOld: [[iso(start + 60 * MINUTE), 12]],
    },
    refinedStages: [{ stage: "light", duration: 120 }],
  };
  const file = "/made-up/eight_sleep_data.zip";

  it("finds when he went to bed, fell asleep, woke and got out of bed, and his seconds in each stage between", () => {
    const { night } = readNight(session, file);
    expect(night).toMatchObject({ kind: "sleep_night", id: String(start / 1000), at: start, file });
    expect(night.bedAt).toBe(start + 30 * MINUTE);
    expect(night.asleepAt).toBe(start + 50 * MINUTE);
    expect(night.wokeAt).toBe(start + (50 + 60 + 5 + 40 + 50 + 30) * MINUTE);
    expect(night.upAt).toBe(night.wokeAt! + 15 * MINUTE);
    expect(night.endAt).toBe(night.upAt! + 10 * MINUTE);
    // The trip out of bed in the night counts; the time out of bed before lying down and after getting up does not.
    expect(night.seconds).toEqual({ light: 6000, deep: 3000, rem: 1800, awake: 2100, out: 300 });
  });

  it("says what its signals came to, keeps every signal under its own name, and leaves the export's 0 score out", () => {
    const read = readNight(session, file);
    expect(read.night.vitals).toEqual({
      heartRate: { average: 60, lowest: 56, highest: 64 },
      hrv: 120,
      rmssd: 35,
      breathingRate: 13,
      roomCelsius: 19.5,
      tossTurns: 2,
      snoringSeconds: 300,
    });
    expect(read.night.score).toBeUndefined();
    expect(read.noScore).toBe(true);
    expect(Object.keys(read.night.series).sort()).toEqual(["heartRate", "heating", "hrv", "refinedRespiratoryRateNightly", "respiratoryRate", "respitoryRateOld", "rmssd", "tempRoomC", "tnt"]);
    expect(read.night.series.heartRate[0]).toEqual([start + 60 * MINUTE, 60]);
    expect(read.night.elevation).toEqual([{ at: start + 40 * MINUTE, preset: "sleep", reason: "smart-bedtime", headAngle: 10, feetAngle: 0 }]);
    expect(read.ignored).toEqual(["refinedStages"]);
    expect(readNight({ ...session, score: 82 }, file).night.score).toBe(82);
  });

  it("is a night its check passes, and the check names what is wrong without its value", () => {
    const { night } = readNight(session, file);
    expect(checkSleepNight(night as unknown as Record<string, unknown>)).toBeNull();
    expect(validateEvent(night, SLEEP_KINDS)).toMatchObject({ event: { kind: "sleep_night" } });
    const wrong = (change: Record<string, unknown>) => checkSleepNight({ ...night, ...change } as unknown as Record<string, unknown>);
    expect(wrong({ wokeAt: night.asleepAt! - 1 })).toBe("asleepAt must not be after wokeAt");
    expect(wrong({ upAt: night.endAt + 1 })).toBe("upAt must be within the session");
    expect(wrong({ seconds: { ...night.seconds, deep: -1 } })).toBe("seconds.deep must be a whole number");
    expect(wrong({ series: { heartRate: [["then", 60]] } })).toBe("series.heartRate must be a list of [ms, number]");
    expect(wrong({ score: 0 })).toBe("score must be a whole number from 1 to 100");
    expect(wrong({ text: "words" })).toMatch(/no text/);
    const held = { kind: SLEEP_NIGHT_HELD, id: night.id, at: night.at, endAt: night.endAt, builtAt: night.endAt + 5 * MINUTE, file };
    expect(validateEvent(held, SLEEP_KINDS)).toMatchObject({ event: { kind: "sleep_night_held" } });
    expect(checkSleepNightHeld({ ...held, builtAt: "then" })).toMatch(/builtAt/);
  });

  it("throws for a session it cannot read, rather than guess", () => {
    expect(() => readNight({ ...session, ts: undefined }, file)).toThrow(/no start/);
    expect(() => readNight({ ...session, stages: [{ stage: "dozing", duration: 60 }] }, file)).toThrow(/stage/);
  });
});

describe("the eight-sleep-export connector, the Sleep page's route and sleep_nights", () => {
  let root: string;
  let life: TestingLifeArchive;
  let page: Server;
  let pageUrl: string;
  const NOW = Date.parse("2026-12-05T01:00:00Z");
  const today = calendarDayOf(NOW);
  const clock: Clock.Clock = {
    currentTimeMillisUnsafe: () => NOW,
    currentTimeMillis: Effect.succeed(NOW),
    currentTimeNanosUnsafe: () => BigInt(NOW) * 1_000_000n,
    currentTimeNanos: Effect.succeed(BigInt(NOW) * 1_000_000n),
    monotonicTimeNanosUnsafe: () => BigInt(NOW) * 1_000_000n,
    monotonicTimeNanos: Effect.succeed(BigInt(NOW) * 1_000_000n),
    sleep: () => Effect.void,
  };

  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), "life-archive-sleep-"));
    life = await testingLifeArchive(root, sleep);
    page = createServer(createSleepApi(life.module.db!, life.archive.calendar.sink));
    page.listen(0, "127.0.0.1");
    await once(page, "listening");
    pageUrl = `http://127.0.0.1:${(page.address() as AddressInfo).port}`;
    await mkdir(join(root, "connectors"), { recursive: true });
    await writeFile(join(root, "connectors", "eight-sleep-export.json"), JSON.stringify({ enabled: true }));
  }, 60_000);
  afterAll(async () => {
    page.close();
    life.close();
    await rm(root, { recursive: true, force: true });
  });

  it("imports the export's zip a night a session, once however often it is imported, and a later export's new and changed nights alone", async () => {
    const sessions = madeUpSessions(NOW, 10);
    const zip = await writeMadeUpExport(root, sessions);
    const first = await life.archive.importHistory("eight-sleep-export", join(root, MADE_UP_EIGHT_SLEEP));
    expect(first.counts.events).toEqual({ sleep_night: { added: 10, updated: 0, unchanged: 0 } });
    expect(first.counts.tallies).toEqual({ [NO_SCORE_TALLY]: 5 });
    const again = await life.archive.importHistory("eight-sleep-export", zip);
    expect(again.counts.events).toEqual({ sleep_night: { added: 0, updated: 0, unchanged: 10 } });

    // The next export: the same nights, one with a score now, a night more, and a line that is no session.
    const later = [...sessions.slice(0, 9), { ...sessions[9], score: 77 }, madeUpSession(today, 99), { ts: "never" } as unknown as EightSleepSession];
    const next = join(root, "platform-exports", "eight-sleep", addDays(today, 1));
    await writeMadeUpExport(root, later, join("platform-exports", "eight-sleep", addDays(today, 1)));
    const third = await life.archive.importHistory("eight-sleep-export", next);
    expect(third.counts.events).toEqual({ sleep_night: { added: 1, updated: 1, unchanged: 9 } });
    expect(third.counts.tallies).toMatchObject({ [UNREAD_TALLY]: 1 });
    expect(third.counts.tallies[NOT_KEPT_TALLY]).toBeUndefined();

    const db = life.module.db!;
    const kept = nights(db);
    expect(kept).toHaveLength(11);
    // Each belongs to the rituals day he went to bed in, newest first.
    expect(kept[0].day).toBe(today);
    expect(kept.map((n) => n.day)).toEqual(kept.map((n) => calendarDayOf(n.bedAt!)));
    expect(kept.find((n) => n.score === 77)).toBeDefined();
    expect(broughtSleep(db)).toEqual([{ connector: "eight-sleep-export", kind: "sleep_night", count: 11 }]);
  });

  it("answers the Sleep page every night with its times, stages and vitals, the newest with their stages in order", async () => {
    const answer = (await (await fetch(`${pageUrl}${SLEEP_API}`)).json()) as SleepAnswer;
    expect(answer.nights).toHaveLength(11);
    const night = answer.nights[1];
    expect(night.bedAt! <= night.asleepAt! && night.asleepAt! < night.wokeAt! && night.wokeAt! <= night.upAt!).toBe(true);
    expect(night.sleep).toBe(night.light + night.deep + night.rem);
    expect(night.heartRate).toMatchObject({ lowest: expect.any(Number) });
    expect(night.rmssd).toBeGreaterThan(0);
    // Its stages in order, which run from the session's start to its end, and add up to its seconds in each stage.
    const seconds = night.stages!.reduce((sum, [, s]) => sum + s, 0);
    expect(night.at + seconds * 1000).toBe(night.endAt);
    expect(night.stages!.filter(([stage]) => stage === "deep").reduce((sum, [, s]) => sum + s, 0)).toBe(night.deep);
    expect((await fetch(`${pageUrl}${SLEEP_API}`, { method: "POST" })).status).toBe(405);
  });

  it("gives agents the nights of a range of days, the last fortnight's by default", async () => {
    const [tool] = sleepAgents(life.module.db!).tools;
    expect(tool.name).toBe("sleep_nights");
    const run = (input: Record<string, unknown>) =>
      Effect.runPromise((tool.run(input as never, { agent: "tester", grants: [] }) as Effect.Effect<unknown>).pipe(Effect.provideService(Clock.Clock, clock))) as Promise<{ found: number; nights: Array<Record<string, unknown>> }>;
    const fortnight = await run({});
    expect(fortnight.found).toBe(11);
    const one = await run({ from: today, to: today });
    expect(one.nights).toHaveLength(1);
    expect(one.nights[0]).toMatchObject({ day: today, source: "eight-sleep", minutes: { asleep: expect.any(Number) } });
    expect(String(one.nights[0].wentToBed)).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}[+-]\d{2}:\d{2}$/);
    await expect(run({ from: today, to: addDays(today, -1) })).rejects.toThrow(/before/);
  });
});

describe("a night read from the tracker's connector", () => {
  const HOUR = 60 * MINUTE;
  const start = Date.parse("2026-02-10T11:00:00Z");
  const exported = (from: number, hours: number) => readNight({ ts: from / 1000, stages: [{ stage: "awake", duration: 600 }, { stage: "light", duration: hours * 3600 - 600 }] }, "/made-up/platform-exports/eight-sleep/2026-02-12/eight_sleep_data.zip").night;
  /** As the connector gives it: a key of its own, and no file. */
  const read = (id: string, from: number, hours: number): SleepNightEvent => {
    const { file: _, ...night } = exported(from, hours);
    return { ...night, id };
  };
  const source: Parameters<typeof applySleep>[2] = { id: 1, platform: "eight-sleep", kind: "live", folder: "/made-up", seenAt: 1 };
  const database = () => {
    const { db } = openModuleDatabase(":memory:", SLEEP_DATABASE);
    db.prepare("INSERT INTO source (id, platform, connector, kind, label, started_at, status) VALUES (1, 'eight-sleep', 'made-up', 'live', 'made-up', 1, 'ok')").run();
    return db;
  };
  const keys = (db: ReturnType<typeof database>) => (db.prepare("SELECT native_id AS id FROM sleep_night ORDER BY at").all() as Array<{ id: string }>).map(({ id }) => id);

  it("gives way to the export's copy of it, which may begin well before, whichever comes first, and stays where the export has none", () => {
    const whole = exported(start, 9);
    // The same night begun 99 minutes later, the next night, and one an export's end only touches.
    const connector = [read("same", start + 99 * MINUTE, 7), read("touched", start + 8.5 * HOUR, 2), read("next", start + 24 * HOUR, 8)];
    for (const order of [[connector, [whole]], [[whole], connector]]) {
      const db = database();
      for (const events of order) applySleep(events as SleepEvent[], db, source);
      expect(keys(db)).toEqual([whole.id, "touched", "next"]);
    }
    const db = database();
    applySleep(connector, db, source);
    expect(applySleep([read("next", start + 24 * HOUR, 9)], db, source).counts.events).toEqual({ sleep_night: { added: 0, updated: 1, unchanged: 0 } });
    const { counts } = applySleep([whole], db, source);
    expect(counts).toMatchObject({ replaced: 1 });
    expect(sleepCountsSaid(counts)).toEqual([expect.stringContaining("replaced: 1")]);
    expect(checkSleepNight(connector[0] as unknown as Record<string, unknown>)).toBeNull();
  });
});

describe("a night still being recorded when its export was built", () => {
  let root: string;
  let life: TestingLifeArchive;
  const exportOf = (day: string) => join("platform-exports", "eight-sleep", day);

  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), "life-archive-sleep-open-"));
    life = await testingLifeArchive(root, sleep);
    await mkdir(join(root, "connectors"), { recursive: true });
    await writeFile(join(root, "connectors", "eight-sleep-export.json"), JSON.stringify({ enabled: true }));
  }, 60_000);
  afterAll(async () => {
    life.close();
    await rm(root, { recursive: true, force: true });
  });

  // Four whole nights, and the fifth's session as the export built in the morning has it, he still in bed: its recording
  // cut off at minutes before the build, and as the next export has it, whole, ending with getting up.
  const whole = madeUpSessions(Date.parse("2026-02-06T01:00:00Z"), 5);
  const last = whole[4];
  const cut: EightSleepSession = { ...last, stages: last.stages!.slice(0, -4) };
  const builtAt = sessionEnd(cut) + 5 * MINUTE;
  const nightCount = () => (life.module.db!.prepare("SELECT count(*) AS n FROM sleep_night").get() as { n: number }).n;
  const kept = (session: EightSleepSession) => life.module.db!.prepare("SELECT at_end FROM sleep_night WHERE native_id = ?").get(String(session.ts)) as { at_end: number } | undefined;

  it("is held back, never kept cut off, and taken out where an import kept it cut off before; the next export brings it whole", async () => {
    const morning = await writeMadeUpExport(root, [...whole.slice(0, 4), cut], exportOf("2026-02-05"), builtAt);
    // As the archive had it before nights still being recorded were held back: the cut-off night kept, from this export.
    const db = life.module.db!;
    const source = Number(db.prepare("INSERT INTO source (platform, connector, kind, label, started_at, finished_at, status) VALUES ('eight-sleep', 'eight-sleep-export', 'export', 'made up', 0, 0, 'ok')").run().lastInsertRowid);
    applySleep([readNight(cut, morning).night], db, { id: source, platform: "eight-sleep", kind: "export", seenAt: 0, folder: root });
    expect(kept(cut)?.at_end).toBe(sessionEnd(cut));

    const first = await life.archive.importHistory("eight-sleep-export", join(root, exportOf("2026-02-05")));
    expect(first.counts.events).toEqual({ sleep_night: { added: 4, updated: 0, unchanged: 0 } });
    expect(first.counts).toMatchObject({ stillRecording: { held: 1, removed: 1 } });
    expect(sleepCountsSaid(first.counts)).toEqual(["Nights held back, still being recorded when the export was built: 1, 1 of them taken out as an earlier import kept them cut off; the next export brings them whole."]);
    expect(kept(cut)).toBeUndefined();
    expect(nightCount()).toBe(4);
    // Imported again, it holds the night back again and has nothing to take out.
    const again = await life.archive.importHistory("eight-sleep-export", join(root, exportOf("2026-02-05")));
    expect(again.counts).toMatchObject({ events: { sleep_night: { added: 0, updated: 0, unchanged: 4 } }, stillRecording: { held: 1, removed: 0 } });
    expect(nightCount()).toBe(4);

    // The next export, built once he was up, brings the night whole; the morning's again leaves it so.
    await writeMadeUpExport(root, whole, exportOf("2026-02-12"));
    const next = await life.archive.importHistory("eight-sleep-export", join(root, exportOf("2026-02-12")));
    expect(next.counts.events).toEqual({ sleep_night: { added: 1, updated: 0, unchanged: 4 } });
    expect(next.counts).not.toHaveProperty("stillRecording");
    expect(sleepCountsSaid(next.counts)).toEqual([]);
    expect(kept(last)?.at_end).toBe(sessionEnd(last));
    const earlier = await life.archive.importHistory("eight-sleep-export", join(root, exportOf("2026-02-05")));
    expect(earlier.counts).toMatchObject({ stillRecording: { held: 1, removed: 0 } });
    expect(kept(last)?.at_end).toBe(sessionEnd(last));
  });

  it("holds back nothing of an export unpacked, which has lost its build time, nor of a zip whose time its nights run past, and counts each", async () => {
    const unpacked = join(root, exportOf("2026-02-20"));
    await mkdir(unpacked, { recursive: true });
    await writeFile(join(unpacked, "sleep_nights.ndjson"), `${[...whole.slice(0, 4), cut].map((s) => JSON.stringify(s)).join("\n")}\n`);
    const loose = await life.archive.importHistory("eight-sleep-export", unpacked);
    expect(loose.counts.tallies).toMatchObject({ [NO_BUILD_TIME_TALLY]: 1 });
    expect(loose.counts).not.toHaveProperty("stillRecording");

    await writeMadeUpExport(root, whole, exportOf("2026-02-21"), Date.parse("2026-01-01T00:00:00Z"));
    const restamped = await life.archive.importHistory("eight-sleep-export", join(root, exportOf("2026-02-21")));
    expect(restamped.counts.tallies).toMatchObject({ [AFTER_BUILT_TALLY]: 5 });
    expect(restamped.counts).not.toHaveProperty("stillRecording");
  });

  it("holds back none of a zip's nights once one runs past its time, a night ending just before that time among them", async () => {
    // Stamped too early: twenty minutes after the fourth night ended, a day before the fifth did.
    const early = sessionEnd(whole[3]) + 20 * MINUTE;
    await writeMadeUpExport(root, whole, exportOf("2026-02-23"), early);
    const restamped = await life.archive.importHistory("eight-sleep-export", join(root, exportOf("2026-02-23")));
    expect(restamped.counts.tallies).toMatchObject({ [AFTER_BUILT_TALLY]: 1 });
    expect(restamped.counts).not.toHaveProperty("stillRecording");
    expect(kept(whole[3])?.at_end).toBe(sessionEnd(whole[3]));
  });

  it("holds back nothing of a zip whose files' time is zeroed, and counts it as an export without its build time", async () => {
    const zip = await writeMadeUpExport(root, [...whole.slice(0, 4), cut], exportOf("2026-02-22"), builtAt);
    const bytes = await readFile(zip);
    // Each file's MS-DOS date and time zeroed, in its local header and in the central directory, as a careless writer leaves them.
    for (let at = 0; at + 4 <= bytes.length; at++) {
      const signature = bytes.readUInt32LE(at);
      if (signature === 0x04034b50) bytes.writeUInt32LE(0, at + 10);
      else if (signature === 0x02014b50) bytes.writeUInt32LE(0, at + 12);
    }
    await writeFile(zip, bytes);
    const zeroed = await life.archive.importHistory("eight-sleep-export", zip);
    expect(zeroed.counts.tallies).toMatchObject({ [NO_BUILD_TIME_TALLY]: 1 });
    expect(zeroed.counts).not.toHaveProperty("stillRecording");
  });

  it("leaves a night kept whole, whichever export brought it, and takes out only a copy that runs no further than the held one", () => {
    const db = openModuleDatabase(":memory:", SLEEP_DATABASE).db;
    const source = Number(db.prepare("INSERT INTO source (platform, connector, kind, label, started_at, finished_at, status) VALUES ('eight-sleep', 'eight-sleep-export', 'export', 'made up', 0, 0, 'ok')").run().lastInsertRowid);
    const apply = (...events: SleepEvent[]) =>
      applySleep(events, db, { id: source, platform: "eight-sleep", kind: "export", seenAt: 0, folder: "/archive" }).counts;
    const file = (day: string) => `/archive/platform-exports/eight-sleep/${day}/eight_sleep_data.zip`;
    const held = { kind: SLEEP_NIGHT_HELD, id: String(cut.ts), at: cut.ts! * 1000, endAt: sessionEnd(cut), builtAt, file: file("2026-02-05") } as const;
    // Whole, from a later export, from a zip in no dated folder (his Downloads), or from a later message of one day.
    for (const whole of [file("2026-02-12"), "/Users/made-up/Downloads/eight_sleep_data.zip", "/archive/platform-exports/eight-sleep/2026-02-05/message-3/eight_sleep_data.zip"]) {
      db.prepare("DELETE FROM sleep_night").run();
      apply(readNight(last, whole).night);
      expect(apply(held)).toMatchObject({ stillRecording: { held: 1, removed: 0 } });
      expect(nights(db)).toHaveLength(1);
    }
    // Over within the hour before the build, a night is held with the end a later export keeps it whole with: that copy stays.
    db.prepare("DELETE FROM sleep_night").run();
    apply(readNight(cut, file("2026-02-12")).night);
    expect(apply(held)).toMatchObject({ stillRecording: { held: 1, removed: 0 } });
    expect(nights(db)).toHaveLength(1);
    // Kept cut off, wherever it came from, it is taken out.
    db.prepare("DELETE FROM sleep_night").run();
    apply(readNight(cut, "/Users/made-up/Downloads/eight_sleep_data.zip").night);
    expect(apply(held)).toMatchObject({ stillRecording: { held: 1, removed: 1 } });
    expect(nights(db)).toHaveLength(0);
    db.close();
  });
});

describe("exports imported in any order", () => {
  it("leave a night as the latest export that holds it has it, whichever is imported again", () => {
    const db = openModuleDatabase(":memory:", SLEEP_DATABASE).db;
    const source = Number(db.prepare("INSERT INTO source (platform, connector, kind, label, started_at, finished_at, status) VALUES ('eight-sleep', 'eight-sleep-export', 'export', 'made up', 0, 0, 'ok')").run().lastInsertRowid);
    const exports = new Map<string, SleepNightEvent>();
    const apply = (...events: SleepNightEvent[]) => {
      const { counts, rows } = applySleep(events, db, { id: source, platform: "eight-sleep", kind: "export", seenAt: 0, folder: "/archive" });
      return { ...counts.events.sleep_night!, rows: rows.length, score: nights(db)[0]!.score };
    };
    const bring = (folder: string, score?: number) => {
      const file = `/archive/platform-exports/eight-sleep/${folder}/eight_sleep_data.zip`;
      if (score !== undefined) exports.set(folder, readNight({ ...madeUpSession("2026-01-04", 5), score }, file).night);
      return apply(exports.get(folder)!);
    };
    const all = () => apply(...[...exports].sort(([a], [b]) => a.localeCompare(b)).map(([, night]) => night));
    expect(bring("2026-01-05", 70)).toMatchObject({ added: 1, score: 70 });
    expect(bring("2026-01-12", 80)).toMatchObject({ updated: 1, score: 80 });
    // The older again, one between them for the first time, and all of them together.
    expect(bring("2026-01-05")).toEqual({ added: 0, updated: 0, unchanged: 1, rows: 1, score: 80 });
    expect(bring("2026-01-08", 75)).toMatchObject({ unchanged: 1, score: 80 });
    expect(all()).toEqual({ added: 0, updated: 0, unchanged: 3, rows: 1, score: 80 });
    // A later one that holds it the same is the latest that does.
    expect(bring("2026-01-19", 80)).toMatchObject({ unchanged: 1, score: 80 });
    expect(bring("2026-01-15", 60)).toMatchObject({ unchanged: 1, score: 80 });
    // Two more of one day, told apart by the messages they came in.
    expect(bring("2026-01-19/message-9", 81)).toMatchObject({ updated: 1, score: 81 });
    expect(bring("2026-01-19/message-12", 82)).toMatchObject({ updated: 1, score: 82 });
    expect(bring("2026-01-19/message-9")).toMatchObject({ unchanged: 1, score: 82 });
    expect(all()).toEqual({ added: 0, updated: 0, unchanged: 7, rows: 1, score: 82 });
    db.close();
  });
});

describe("the made-up nights", () => {
  it("go to bed on the evening of their day", () => {
    const day = "2026-03-01";
    const { night } = readNight(madeUpSession(day, 3), "/made-up.zip");
    expect(night.bedAt! >= wallClock(day, "22:40")).toBe(true);
    expect(calendarDayOf(night.bedAt!)).toBe(day);
  });
});

describe("the nights' answer and the made-up half year", () => {
  it("gives only the newest nights their stages, and the testing data half a year of nights with weekends later to bed, naps, mornings back in bed and dozes cut off from their nights", async () => {
    const db = openModuleDatabase(":memory:", SLEEP_DATABASE).db;
    const dir = await mkdtemp(join(tmpdir(), "life-archive-sleep-made-up-"));
    try {
      await writeMadeUpNights(dir, db, Date.parse("2026-11-30T01:00:00Z"));
      const every = sleeps(db, { staged: STAGED_NIGHTS }).map((s) => s.night);
      // 182 nights, 14 of them two sessions he went back to bed between, 31 a doze and its night, and 20 naps.
      expect((db.prepare("SELECT count(*) AS n FROM sleep_night").get() as { n: number }).n).toBe(182 + 14 + 31 + 20);
      const all = every.filter((n) => !n.nap);
      expect(all).toHaveLength(182);
      expect(every.filter((n) => n.nap)).toHaveLength(20);
      expect(every.filter((n) => n.nap).every((n) => n.sleep < 3 * 3600 && calendarDayOf(n.bedAt!) === n.day)).toBe(true);
      expect(all.filter((n) => n.stages !== null && n.stages.filter(([stage]) => stage === "out").length > 2)).not.toHaveLength(0);
      // The newest 30 nights, the naps among them counted apart and without.
      expect(all.slice(0, STAGED_NIGHTS).every((n) => n.stages !== null)).toBe(true);
      expect(all.slice(STAGED_NIGHTS).every((n) => n.stages === null)).toBe(true);
      expect(every.slice(0, STAGED_NIGHTS).some((n) => n.nap)).toBe(true);
      expect(every.filter((n) => n.nap).every((n) => n.stages === null)).toBe(true);
      expect(nights(db).every((n) => n.stages === null)).toBe(true);
      const bedClock = (n: (typeof all)[number]) => (n.bedAt! - wallClock(n.day, "12:00")) / 60_000;
      const weekend = all.filter((n) => [5, 6].includes(new Date(`${n.day}T12:00:00Z`).getUTCDay()));
      const weekday = all.filter((n) => !weekend.includes(n));
      const mean = (list: typeof all) => list.reduce((sum, n) => sum + bedClock(n), 0) / list.length;
      expect(mean(weekend) - mean(weekday)).toBeGreaterThan(30);
    } finally {
      db.close();
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe("the nights' one-time move from the health module", () => {
  // SUNSET(sunset-la-sleep-page): when the data has moved, with db.ts's movedFromHealth.
  const healthFile = (folder: string) => join(folder, "modules", "health", "health.sqlite");
  const sleepFile = (folder: string) => join(folder, "modules", "sleep", SLEEP_DB);
  let folder: string;

  beforeAll(async () => {
    folder = await mkdtemp(join(tmpdir(), "life-archive-sleep-move-"));
  });
  afterAll(() => rm(folder, { recursive: true, force: true }));

  /** The health module's database as it was, at its place in `at`: the same schema, half a year of nights in it. */
  const healthDatabase = async (at: string) => {
    await mkdir(join(at, "modules", "health"), { recursive: true });
    const db = SLEEP_DATABASE.open!(healthFile(at), join(at, "elsewhere"));
    await writeMadeUpNights(at, db, Date.parse("2026-11-30T01:00:00Z"));
    db.close();
  };

  it("moves it to the sleep module's place the first time the module opens its database, every night with it", async () => {
    const at = join(folder, "moved");
    await healthDatabase(at);
    const db = SLEEP_DATABASE.open!(sleepFile(at), at);
    try {
      expect(nights(db).filter((n) => !n.nap)).toHaveLength(182);
    } finally {
      db.close();
    }
    expect(existsSync(healthFile(at))).toBe(false);
    expect(existsSync(sleepFile(at))).toBe(true);
    // Opened again, there is nothing left to move.
    SLEEP_DATABASE.open!(sleepFile(at), at).close();
  });

  it("moves nothing for a dry run's copy in memory, and refuses while both files are there", async () => {
    const at = join(folder, "both");
    await healthDatabase(at);
    SLEEP_DATABASE.open!(":memory:", at).close();
    expect(existsSync(healthFile(at))).toBe(true);
    await mkdir(dirname(sleepFile(at)), { recursive: true });
    await writeFile(sleepFile(at), "");
    expect(() => SLEEP_DATABASE.open!(sleepFile(at), at)).toThrow(/both .* are there/);
    expect(existsSync(healthFile(at))).toBe(true);
  });
});
