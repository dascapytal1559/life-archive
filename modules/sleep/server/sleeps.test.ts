// The nights as he slept them (sleeps.ts): the tracker's sessions he was out of bed less than two hours between are one
// night, the time between them out of bed, whichever end of the night the short one is at; two hours or more apart they
// are two; what slept under three hours is a nap; a session with no time in bed is neither; a short doze half an hour or
// more out of bed from the rest of the night sets neither when he fell asleep nor when he woke. Made-up sessions only,
// read by the connector as an export's are and written as an import writes them.

import { describe, expect, it } from "vitest";
import { openModuleDatabase, wallClock } from "life-archive/sdk/server.ts";
import { readNight, type EightSleepSession } from "../connectors/eight-sleep-export/night.ts";
import { NAP_SECONDS, type SleepNight } from "../wire.ts";
import { SLEEP_DATABASE } from "./db.ts";
import { applySleep } from "./nights.ts";
import { BACK_TO_BED_SECONDS, joinSessions, nights, sleeps } from "./sleeps.ts";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/** A session that starts at `ms`, its stages each in minutes, its score and its one heart rate reading. */
function sessionAt(ms: number, stages: Array<[string, number]>, score = 80, heart = 54): EightSleepSession {
  return {
    ts: Math.round(ms / 1000),
    score,
    stages: stages.map(([stage, minutes]) => ({ stage, duration: minutes * 60 })),
    timeseries: { heartRate: [[new Date(ms + 30 * MINUTE).toISOString(), heart]] },
  };
}

/** A session that starts on `day` at `time` (the archive's clock). */
const session = (day: string, time: string, stages: Array<[string, number]>, score = 80, heart = 54) => sessionAt(wallClock(day, time), stages, score, heart);

/** A whole night from 22:30: ten minutes out, a quarter hour awake, 7 h asleep, ten minutes awake, five out. */
const night = (day: string) => session(day, "22:30", [["out", 10], ["awake", 15], ["light", 180], ["deep", 60], ["rem", 60], ["light", 120], ["awake", 10], ["out", 5]]);

/** A short sleep's stages: five minutes out, ten awake, `asleep` minutes of light sleep, five awake, five out. */
const SHORT = (asleep: number): Array<[string, number]> => [["out", 5], ["awake", 10], ["light", asleep], ["awake", 5], ["out", 5]];

/** A short sleep from `time`, scored 60, its heart rate 62. */
const short = (day: string, time: string, asleep: number) => session(day, time, SHORT(asleep), 60, 62);

/** The nights `sessions` make, as the database keeps them after an import of them, newest first. */
function sleptAs(...sessions: EightSleepSession[]) {
  const db = openModuleDatabase(":memory:", SLEEP_DATABASE).db;
  const source = Number(db.prepare("INSERT INTO source (platform, connector, kind, label, started_at, finished_at, status) VALUES ('eight-sleep', 'eight-sleep-export', 'export', 'made up', 0, 0, 'ok')").run().lastInsertRowid);
  const { rows } = applySleep(sessions.map((s) => readNight(s, "/archive/made-up.zip").night), db, { id: source, platform: "eight-sleep", kind: "export", seenAt: 0, folder: "/archive" });
  const found = sleeps(db, { staged: 10 });
  const unstaged = nights(db);
  db.close();
  return { sleeps: found, nights: found.map((s) => s.night), unstaged, rows };
}

/** The session `s` alone, as its night. */
const alone = (s: EightSleepSession) => sleptAs(s).nights[0];

describe("a night he went back to bed in", () => {
  it("joins a session he was back in bed for less than two hours after he got up (the gap at the night's end), the gap out of bed", () => {
    const main = night("2026-03-10");
    const first = alone(main);
    // Up at 06:05; back in bed 50 minutes later, the next morning (another rituals day: past 06:00).
    const back = short("2026-03-11", "06:50", 60);
    const second = alone(back);
    expect(second.day).toBe("2026-03-11");
    const { nights: found, rows } = sleptAs(main, back);
    expect(found).toHaveLength(1);
    const [joined] = found;
    const gap = (second.bedAt! - first.upAt!) / 1000;
    expect(gap).toBe(50 * 60);
    expect(joined).toMatchObject({
      id: first.id, day: "2026-03-10", nap: false, at: first.at, endAt: second.endAt,
      bedAt: first.bedAt, asleepAt: first.asleepAt, wokeAt: second.wokeAt, upAt: second.upAt,
      sleep: first.sleep + second.sleep, light: first.light + second.light, awake: first.awake + second.awake, out: first.out + second.out + gap,
    });
    // In bed from the first's bed time to the last's up: asleep, awake and out of bed, the gap among it.
    expect(joined.sleep + joined.awake + joined.out).toBe((joined.upAt! - joined.bedAt!) / 1000);
    // Its stages run on from the first's start through the gap (out of bed) to the last's end.
    expect(joined.stages!.reduce((sum, [, s]) => sum + s, 0) * 1000).toBe(joined.endAt - joined.at);
    expect(joined.stages).toEqual([...first.stages!.slice(0, -1), ["out", gap], ...SHORT(60).slice(1).map(([stage, minutes]) => [stage, minutes * 60])]);
    // Its vitals: weighted by time in bed, the lowest heart rate of either, the score rounded.
    expect(joined.heartRate!.lowest).toBe(54);
    expect(joined.heartRate!.average).toBeGreaterThan(54);
    expect(joined.heartRate!.average).toBeLessThan(58);
    expect(joined.score).toBeGreaterThan(60);
    expect(joined.score).toBeLessThan(80);
    expect(Number.isInteger(joined.score)).toBe(true);
    // One row on the calendar, keyed on the first session, from in bed to the last waking.
    expect(rows.map((row) => [row.nativeId, row.at, row.atEnd])).toEqual([[String(main.ts), first.bedAt, second.wokeAt]]);
  });

  it("joins a short session he got up from and was back in bed within two hours of (the gap at the night's start)", () => {
    // In bed at 21:05, asleep 20 minutes, up 21:40; back to bed at 22:40 for the night.
    const early = short("2026-03-10", "21:00", 20);
    const { nights: found } = sleptAs(early, night("2026-03-10"));
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ day: "2026-03-10", nap: false, bedAt: alone(early).bedAt, upAt: alone(night("2026-03-10")).upAt });
    expect(found[0].out).toBe((alone(night("2026-03-10")).bedAt! - alone(early).upAt!) / 1000);
  });

  it("wakes and gets up with the last of either, where one session lies inside another", () => {
    const main = night("2026-03-10");
    const inner = short("2026-03-11", "01:00", 20);
    const { nights: found, rows } = sleptAs(main, inner);
    expect(found).toHaveLength(1);
    // All of the inner one's time is the outer's, which counts it once.
    expect(found[0]).toEqual(alone(main));
    expect(rows).toHaveLength(1);
  });

  /** A night's sums and its stages, against its own clock. */
  const agrees = (n: SleepNight) => {
    expect(n.sleep + n.awake + n.out).toBe((n.upAt! - n.bedAt!) / 1000);
    expect(n.light + n.deep + n.rem).toBe(n.sleep);
    expect(n.stages!.reduce((total, [, seconds]) => total + seconds, 0)).toBe((n.endAt - n.at) / 1000);
  };

  it("counts once the time two sessions were in bed at once, the rest of the later one kept", () => {
    const main = night("2026-03-10");
    const up = alone(main).upAt!;
    // In bed from half an hour before he got up from the first, 90 minutes asleep: an hour and a quarter of it is left.
    const later = sessionAt(up - 30 * MINUTE, [["awake", 15], ["light", 90], ["out", 5]]);
    const [n] = sleptAs(main, later).nights;
    agrees(n);
    expect(n).toMatchObject({ bedAt: alone(main).bedAt, upAt: alone(later).upAt, wokeAt: alone(later).wokeAt, sleep: (420 + 75) * 60 });
    expect(n.stages!.at(-1)).toEqual(["out", 300]);
    expect(n.stages!.at(-2)).toEqual(["light", 75 * 60]);
  });

  it("goes to bed with whichever session he lay down in first, however early another began", () => {
    // One starts at 21:00 and sees him lie down at 23:00; another, from 22:00, sees him lie down at 22:10.
    const early = session("2026-03-10", "21:00", [["out", 120], ["light", 360], ["out", 10]]);
    const other = session("2026-03-10", "22:00", [["out", 10], ["awake", 20], ["light", 60], ["out", 5]]);
    const [n] = sleptAs(early, other).nights;
    agrees(n);
    expect(n).toMatchObject({ at: alone(early).at, bedAt: alone(other).bedAt, asleepAt: alone(other).asleepAt, upAt: alone(early).upAt, sleep: 390 * 60, awake: 20 * 60, out: 0 });
  });

  it("gives the same sums for a night whose stages are not answered", () => {
    const main = night("2026-03-10");
    const later = sessionAt(alone(main).upAt! - 30 * MINUTE, [["awake", 15], ["light", 90], ["out", 5]]);
    expect(sleptAs(main, later).unstaged).toEqual(sleptAs(main, later).nights.map((n) => ({ ...n, stages: null })));
  });

  it("joins a run of them, each less than two hours from the one before", () => {
    const { nights: found } = sleptAs(short("2026-03-10", "21:00", 20), night("2026-03-10"), short("2026-03-11", "06:50", 60));
    expect(found).toHaveLength(1);
    expect(found[0].sleep).toBe((20 + 420 + 60) * 60);
  });

  it("keeps two sessions two hours or more apart two, the short one a nap of its own", () => {
    const main = night("2026-03-10");
    const up = alone(main).upAt!;
    // Back in bed exactly two hours after he got up (its five minutes out of bed first): no longer the same night.
    const later = sessionAt(up + BACK_TO_BED_SECONDS * 1000 - 5 * MINUTE, SHORT(60));
    expect(alone(later).bedAt! - up).toBe(BACK_TO_BED_SECONDS * 1000);
    const { nights: found, rows } = sleptAs(main, later);
    expect(found.map((n) => [n.day, n.nap])).toEqual([["2026-03-11", true], ["2026-03-10", false]]);
    expect(rows).toHaveLength(2);
    // A minute sooner, and it is the night's again.
    expect(sleptAs(main, sessionAt(up + BACK_TO_BED_SECONDS * 1000 - 6 * MINUTE, SHORT(60))).nights).toHaveLength(1);
  });
});

// How the Sleep page reads a broken night (the recommended option A of the call on it): a doze
// of ten minutes or less, half an hour or more out of bed from the main sleep, is left out of when he fell asleep and
// woke, and each half hour or more out of bed inside the night is a gap.
describe("a broken night", () => {
  it("falls asleep with the main sleep when a doze of ten minutes or less came before 45 minutes out of bed", () => {
    // In bed 22:35, a doze 22:40 to 22:48, up 22:50 to 23:35, asleep 23:45 to 06:25, up 06:35.
    const broken = session("2026-03-10", "22:30", [["out", 5], ["awake", 5], ["light", 8], ["awake", 2], ["out", 45], ["awake", 10], ["light", 180], ["deep", 60], ["rem", 60], ["light", 100], ["awake", 10], ["out", 5]]);
    const { sleeps: [one], unstaged } = sleptAs(broken);
    expect(one.night).toMatchObject({ bedAt: wallClock("2026-03-10", "22:35"), asleepAt: wallClock("2026-03-10", "23:45"), wokeAt: wallClock("2026-03-11", "06:25"), upAt: wallClock("2026-03-11", "06:35"), sleep: (8 + 400) * 60 });
    expect(one.gaps).toEqual([{ from: wallClock("2026-03-10", "22:50"), to: wallClock("2026-03-10", "23:35") }]);
    // The same read where its stages are not answered (the calendar's, the agents').
    expect(unstaged[0].asleepAt).toBe(wallClock("2026-03-10", "23:45"));
  });

  it("wakes with the main sleep when he was back in bed 50 minutes after getting up for a six-minute doze", () => {
    // The night: in bed 22:40, asleep 22:55, woke 05:55, up 06:05; back in bed 06:55, a doze 07:05 to 07:11, up 07:16.
    const { sleeps: [one] } = sleptAs(night("2026-03-10"), short("2026-03-11", "06:50", 6));
    expect(one.night).toMatchObject({ asleepAt: wallClock("2026-03-10", "22:55"), wokeAt: wallClock("2026-03-11", "05:55"), upAt: wallClock("2026-03-11", "07:16"), sleep: (420 + 6) * 60 });
    expect(one.gaps).toEqual([{ from: wallClock("2026-03-11", "06:05"), to: wallClock("2026-03-11", "06:55") }]);
  });

  it("keeps a doze's times, and has no gap, when he was out of bed less than half an hour", () => {
    const { sleeps: [one] } = sleptAs(session("2026-03-10", "22:30", [["out", 5], ["light", 8], ["out", 29], ["awake", 10], ["light", 400], ["out", 5]]));
    expect(one.night.asleepAt).toBe(wallClock("2026-03-10", "22:35"));
    expect(one.gaps).toEqual([]);
  });
});

describe("a nap", () => {
  it("is what sleeps under three hours, alone or joined, and a night is what sleeps three or more", () => {
    const { nights: found } = sleptAs(night("2026-03-10"), short("2026-03-11", "14:00", 60));
    expect(found.map((n) => [n.day, n.nap, n.sleep])).toEqual([["2026-03-11", true, 3600], ["2026-03-10", false, 7 * 3600]]);
    expect(alone(short("2026-03-11", "14:00", NAP_SECONDS / 60)).nap).toBe(false);
    expect(alone(short("2026-03-11", "14:00", NAP_SECONDS / 60 - 1)).nap).toBe(true);
    // Two naps he was back in bed between within two hours are one sleep, a night once it is three hours asleep.
    expect(sleptAs(short("2026-03-11", "13:00", 100), short("2026-03-11", "15:00", 100)).nights.map((n) => [n.nap, n.sleep])).toEqual([[false, 200 * 60]]);
  });

  it("lay in bed awake is a nap of no sleep, not a night of none", () => {
    expect(alone(session("2026-03-11", "14:00", [["awake", 40]]))).toMatchObject({ nap: true, sleep: 0, asleepAt: null, wokeAt: null });
  });
});

describe("a session with no time in bed", () => {
  it("is neither a night nor a nap: one with no stages, or out of bed alone, is left out, joining nothing", () => {
    const empty = session("2026-03-11", "06:30", []);
    const outOnly = session("2026-03-11", "07:00", [["out", 30]]);
    const { nights: found, rows } = sleptAs(night("2026-03-10"), empty, outOnly);
    expect(found).toHaveLength(1);
    expect(found[0]).toEqual(alone(night("2026-03-10")));
    expect(rows).toHaveLength(1);
    expect(sleptAs(empty, outOnly).nights).toEqual([]);
  });
});

describe("joinSessions", () => {
  const at = (h: number, bed: number | null, up: number | null) => ({ at: h * HOUR, endAt: (up ?? h) * HOUR, bedAt: bed === null ? null : bed * HOUR, upAt: up === null ? null : up * HOUR });

  it("joins in time order whatever the order given, and measures a gap from the latest he got up of the night so far", () => {
    const [a, b, c, d] = [at(0, 0, 8), at(1, 1, 3), at(9, 9.5, 10), at(12, 12, 13)];
    // b lies inside a: c is 1.5 h from a's 8:00, not 6.5 h from b's 3:00; d is 2 h from c.
    expect(joinSessions([d, c, b, a])).toEqual([[a, b, c], [d]]);
    expect(joinSessions([at(0, null, null), a])).toEqual([[a]]);
  });

  it("reads nights over every session, so a range of days keeps a night whose last session is on the next", () => {
    const db = openModuleDatabase(":memory:", SLEEP_DATABASE).db;
    db.prepare("INSERT INTO source (platform, connector, kind, label, started_at, finished_at, status) VALUES ('eight-sleep', 'eight-sleep-export', 'export', 'made up', 0, 0, 'ok')").run();
    applySleep([night("2026-03-10"), short("2026-03-11", "06:50", 60)].map((s) => readNight(s, "/archive/made-up.zip").night), db, { id: 1, platform: "eight-sleep", kind: "export", seenAt: 0, folder: "/archive" });
    expect(nights(db, { from: "2026-03-11" })).toEqual([]);
    expect(nights(db, { from: "2026-03-10", to: "2026-03-10" }).map((n) => n.sleep)).toEqual([8 * 3600]);
    db.close();
  });
});
