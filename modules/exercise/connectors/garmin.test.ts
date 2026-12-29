// The garmin connector, on a made-up Personal API and made-up FIT files only (../fixtures/garmin.ts), never Garmin's:
// a FIT file read whole (and one cut short or altered refused), where each heart-rate sample came from, the activity
// read for the index (its streams, never a heart rate or a coordinate), the key exchanged for tokens, its copies kept
// once in their day's folder, the import through the core's host (again: nothing changes), a refused key as "reconnect
// needed" live and asking Garmin nothing more until the Keychain holds another, and the setup.

import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "@effect/vitest";
import { Effect, Fiber } from "effect";
import { TestClock } from "effect/testing";
import { afterAll, beforeAll } from "vitest";
import { runPromise, type ModuleStore } from "life-archive/sdk/server.ts";
import { testingLifeArchive, validateEvent, type ConnectorEvent } from "life-archive/sdk/testing.ts";
import { encodeFit, fakePersonalApi, madeUpGarminFit, madeUpJwt, madeUpSummary, WATCH } from "../fixtures/garmin.ts";
import type { MadeUpRun } from "../fixtures/polar.ts";
import { EXERCISE_KINDS, type WorkoutEvent } from "../events.ts";
import exercise from "../module.ts";
import { WorkoutIndex } from "../server/workoutIndex.ts";
import { activityOf, readActivity, sensorsOf, workoutEvent } from "./garmin/activity.ts";
import { exchangeKey, fitOfOriginal, jwtExpiry, personalApi } from "./garmin/api.ts";
import { FitError, fitCrc, readFit } from "./garmin/fit.ts";
import { copiedEvents, COPIES, fetchNew, garminConnector, KEY_LOOK_EVERY_MS } from "./garmin/read.ts";
import { KEYCHAIN_ACCOUNT, KEYCHAIN_SERVICE, keychainSecrets, memorySecrets } from "./garmin/secrets.ts";
import { POLL_EVERY_HOURS, readSettings } from "./garmin/settings.ts";
import { garminSetup, KEY_PAGE } from "./garmin/setup.ts";

const RUN: MadeUpRun = { start: "2026-10-14T06:50:00", offset: 660, minutes: 20, km: 3.5, seed: 7 };
const OTHER: MadeUpRun = { start: "2026-10-15T17:30:00", offset: 660, minutes: 15, km: 2.5, seed: 8 };
const KEY = "made-up-key-1";

let root: string;
beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "life-archive-garmin-"));
});
afterAll(async () => {
  await rm(root, { recursive: true, force: true });
});

describe("a FIT file", () => {
  it("is read message by message, its fields by number, FIT's invalid values as null", () => {
    const fit = encodeFit([
      { num: 0, fields: [{ num: 0, type: 0x00, value: 4 }, { num: 2, type: 0x84, value: 4315 }] },
      { num: 20, fields: [{ num: 253, type: 0x86, value: 1_100_000_000 }, { num: 3, type: 0x02, value: 140 }, { num: 0, type: 0x85, value: -12345 }, { num: 7, type: 0x84, value: null }] },
    ]);
    expect(readFit(fit)).toEqual([
      { num: 0, fields: { 0: 4, 2: 4315 } },
      { num: 20, fields: { 253: 1_100_000_000, 3: 140, 0: -12345, 7: null } },
    ]);
  });

  it("reads a compressed timestamp from the last full one, and a chain of files", () => {
    const one = encodeFit([{ num: 20, fields: [{ num: 253, type: 0x86, value: 1_100_000_030 }, { num: 3, type: 0x02, value: 120 }] }]);
    // A definition of local type 1 (heart rate alone), then a record with a compressed header: local type 1, offset 3.
    const records = Buffer.from([...one.subarray(14, one.length - 2), 0x41, 0, 0, 20, 0, 1, 3, 1, 0x02, 0x80 | (1 << 5) | 3, 125]);
    const header = Buffer.from(one.subarray(0, 14));
    header.writeUInt32LE(records.length, 4);
    header.writeUInt16LE(fitCrc(header.subarray(0, 12)), 12);
    const body = Buffer.concat([header, records]);
    const file = Buffer.concat([body, Buffer.from([fitCrc(body) & 0xff, fitCrc(body) >> 8])]);
    // 1_100_000_030 is ...11110 in its low five bits, so an offset of 3 rolls over: 30 -> 35.
    expect(readFit(file).map((m) => m.fields)).toEqual([{ 253: 1_100_000_030, 3: 120 }, { 3: 125, 253: 1_100_000_035 }]);
    expect(readFit(Buffer.concat([one, one]))).toHaveLength(2);
  });

  it("checks its CRC as FIT's CRC-16 (CRC-16/ARC), whose published check value for \"123456789\" is 0xBB3D", () => {
    expect(fitCrc(Buffer.from("123456789", "latin1"))).toBe(0xbb3d);
  });

  it("reads a file written by hand to the FIT protocol, its CRCs worked out apart from this reader, one definition little-endian and one big-endian", () => {
    const fit = Buffer.from([
      // A 14-byte header: protocol 2.0, profile 21.32, 37 bytes of records, ".FIT", the header's CRC (0xF67B).
      14, 0x20, 0x54, 0x08, 37, 0, 0, 0, 0x2e, 0x46, 0x49, 0x54, 0x7b, 0xf6,
      // Local type 0 defined little-endian as a record (20): timestamp (253) uint32, heart rate (3) uint8; then its data.
      0x40, 0, 0, 20, 0, 2, 253, 4, 0x86, 3, 1, 0x02,
      0x00, 30, 171, 144, 65, 120,
      // Local type 1 defined big-endian as a record: timestamp uint32, power (7) uint16; then its data, the power invalid.
      0x41, 0, 1, 0, 20, 2, 253, 4, 0x86, 7, 2, 0x84,
      0x01, 65, 144, 171, 31, 0xff, 0xff,
      // The file's CRC (0x8DF3).
      0xf3, 0x8d,
    ]);
    expect(readFit(fit)).toEqual([
      { num: 20, fields: { 253: 1_100_000_030, 3: 120 } },
      { num: 20, fields: { 253: 1_100_000_031, 7: null } },
    ]);
  });

  it("is no FIT file in an original too short to say what it is", async () => {
    for (const bytes of [[0x50], [0x50, 0x4b], [0x50, 0x4b, 0x03]]) expect(await fitOfOriginal(Buffer.from(bytes), join(root, "short", ".incoming"))).toBeNull();
  });

  it("is read from a work folder of its own in the archive's .incoming, gone after, which clears what a stopped run left there", async () => {
    const incoming = join(root, "left", ".incoming");
    await mkdir(incoming, { recursive: true });
    // A run that stopped (its process has ended) left its folder, a run still going (this test's parent) its own.
    const stopped = `garmin-original-${spawnSync(process.execPath, ["-e", ""]).pid}-made-up`;
    const going = `garmin-original-${process.ppid}-made-up`;
    for (const name of [stopped, going]) await mkdir(join(incoming, name));
    await expect(fitOfOriginal(Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.alloc(60)]), incoming)).rejects.toThrow();
    expect(await readdir(incoming)).toEqual([going]);
  });

  it("is refused when its checksum is wrong, it is cut short, or it is not one", () => {
    const fit = madeUpGarminFit(RUN, { wrist: true });
    const altered = Buffer.from(fit);
    altered[200] ^= 0xff;
    expect(() => readFit(altered)).toThrow(FitError);
    expect(() => readFit(fit.subarray(0, fit.length - 100))).toThrow(/ends before its records do/);
    expect(() => readFit(Buffer.from("PK\u0003\u0004 not a FIT file"))).toThrow(/not a FIT file/);
  });
});

describe("a Garmin activity", () => {
  it("is read from its FIT file: when, the sport, how far, the watch, and each second's readings", () => {
    const activity = readActivity(madeUpGarminFit(RUN, { wrist: true }));
    expect(activity).toMatchObject({ at: Date.parse("2026-10-13T19:50:00Z"), endAt: Date.parse("2026-10-13T20:10:00Z"), sport: "RUNNING", family: "run", recorder: WATCH });
    expect(activity.distanceMeters).toBeCloseTo(3500, -1);
    expect(activity.records).toHaveLength(1200);
    expect(activity.records[10]).toMatchObject({ t: 10, sensor: "wrist" });
    expect(activity.records[10].lat).toBeCloseTo(0, 1);
  });

  it("says where each heart-rate sample came from: the wrist, a strap, or, with both listed, a strap only beside its RR intervals", () => {
    const bySensor = (sensors: Parameters<typeof madeUpGarminFit>[1]) => {
      const counted: Record<string, number> = {};
      for (const r of readActivity(madeUpGarminFit(RUN, sensors)).records) counted[r.sensor!] = (counted[r.sensor!] ?? 0) + 1;
      return counted;
    };
    expect(bySensor({ wrist: true })).toEqual({ wrist: 1200 });
    expect(bySensor({ strap: true })).toEqual({ external: 1200 });
    const both = bySensor({ strap: true, wrist: true, rrFor: 0.5 });
    // The first half has RR beside it; RR_REACH_S more seconds past it count too, the rest is not known.
    expect(both.external).toBeGreaterThanOrEqual(600);
    expect(both.external).toBeLessThanOrEqual(606);
    expect(both.unknown).toBe(1200 - both.external);
    expect(bySensor({ strap: true, wrist: true, rrFor: 0 })).toEqual({ unknown: 1200 });
    // An ANT+ strap by Polar, and a Bluetooth one, are external; the watch's optical sensor is its wrist.
    const device = (fields: Record<number, number>) => ({ num: 23, fields });
    expect(sensorsOf([device({ 25: 1, 1: 120, 2: 123 }), device({ 25: 3, 1: 1 }), device({ 25: 5, 1: 10 })])).toEqual({
      external: [{ maker: "Polar", product: null, name: null, via: "ant+" }, { maker: null, product: null, name: null, via: "bluetooth" }],
      wrist: true,
    });
  });

  it("is a workout event of when, how far, the watch and its streams, its heart rate counted by sensor, never a value", () => {
    const fit = madeUpGarminFit(RUN, { strap: true, wrist: true, rrFor: 0.5 });
    const event = workoutEvent(madeUpSummary(42, RUN), readActivity(fit), { file: "/archive/platform-exports/garmin/2026-10-14/42.json", fit: "/archive/platform-exports/garmin/2026-10-14/42.fit", bytes: 300 });
    expect(event).toMatchObject({ kind: "workout", id: "42", sport: "RUNNING", family: "run", recorder: WATCH, rawFile: "/archive/platform-exports/garmin/2026-10-14/42.fit", bytes: 300 });
    expect(event.streams.heartRate).toEqual({ samples: 1200, everySeconds: 1, sensors: { external: expect.any(Number), unknown: expect.any(Number) } });
    expect(Object.keys(event.streams).sort()).toEqual(["distance", "gps", "heartRate", "rr", "speed"]);
    expect(validateEvent(event, EXERCISE_KINDS)).toEqual({ event });
    expect(JSON.stringify(event)).not.toMatch(/"lat"|"lon"|"v"|records/);
    expect(validateEvent({ ...event, streams: { heartRate: { samples: 3, everySeconds: 1, sensors: { strap: 3 } } } }, EXERCISE_KINDS)).toEqual({ error: "(workout) streams.heartRate.sensors counts samples by external, wrist, unknown" });
    expect(validateEvent({ ...event, streams: { gps: { samples: 3, everySeconds: 1, sensors: { external: 3 } } } }, EXERCISE_KINDS)).toEqual({ error: "(workout) streams.gps holds only samples and everySeconds" });
  });

  it("is the summary alone when Garmin has no FIT file for it, with no streams", () => {
    const event = workoutEvent(madeUpSummary(43, RUN), null, { file: "/archive/43.json", bytes: 100 });
    expect(event).toEqual({ kind: "workout", id: "43", sport: "RUNNING", family: "run", at: Date.parse("2026-10-13T19:50:00Z"), endAt: Date.parse("2026-10-13T20:10:00Z"), distanceMeters: 3500, streams: {}, file: "/archive/43.json", bytes: 100 });
    expect(() => workoutEvent({ activityId: 44 }, null, { file: "/a", bytes: 1 })).toThrow(/neither a FIT file nor a start/);
    expect(() => activityOf([])).toThrow(/no session and no records/);
  });
});

describe("the Personal API", () => {
  it.live("exchanges the key for a token, reuses it, asks again when a request is refused, and says a refused key", () =>
    Effect.gen(function* () {
      const fake = yield* Effect.promise(() => fakePersonalApi({ key: KEY, activities: [{ summary: madeUpSummary(1, RUN), fit: madeUpGarminFit(RUN, { wrist: true }) }] }));
      try {
        const token = yield* exchangeKey(fake.url, KEY);
        expect(token.expiresAt).toBeGreaterThan(Date.now() + 23 * 3_600_000);
        expect(jwtExpiry("not.a-jwt")).toBeNull();
        const api = personalApi(fake.url, KEY);
        expect((yield* api.search({ start: 0 })).map((s) => s.activityId)).toEqual([1]);
        const original = yield* api.original(1);
        expect(original!.subarray(0, 2).toString("latin1")).toBe("PK");
        const held = yield* Effect.promise(() => fitOfOriginal(original!, join(root, "api", ".incoming")));
        expect(held?.entries).toBe(1);
        expect(readActivity(held!.fit).recorder).toBe(WATCH);
        expect(yield* api.original(99)).toBeNull();
        // One token for all of it, the key sent only to the token endpoint.
        expect(fake.asked.filter((a) => a.auth === "key").map((a) => a.method)).toEqual(["POST", "POST"]);
        expect(fake.asked.filter((a) => a.method === "GET").every((a) => a.auth === "token")).toBe(true);
        fake.state.refuseKey = true;
        const refused = yield* Effect.flip(exchangeKey(fake.url, KEY));
        expect(refused._tag).toBe("GarminKeyRefused");
        expect(refused.message).not.toContain(KEY);
      } finally {
        yield* Effect.promise(() => fake.close());
      }
    }));
});

describe("a pass", () => {
  it.live("keeps each activity once in its day's folder, its FIT out of its zip, then searches only from a week before the newest", () =>
    Effect.gen(function* () {
      const fit = madeUpGarminFit(RUN, { wrist: true });
      const fake = yield* Effect.promise(() =>
        fakePersonalApi({ key: KEY, activities: [{ summary: madeUpSummary(1, RUN), fit }, { summary: madeUpSummary(2, OTHER), fit: null }] }),
      );
      const dir = join(root, "pass", COPIES);
      try {
        const first = yield* fetchNew(personalApi(fake.url, KEY), dir);
        expect(first).toEqual({ copied: 2, fits: 1, tallies: { noFit: 1 } });
        // The zip was read in the media folder's .incoming, never the system's temporary folder, and is gone.
        expect(yield* Effect.promise(() => readdir(join(root, "pass", ".incoming")))).toEqual([]);
        expect(yield* Effect.promise(() => readdir(join(dir, "2026-10-14")))).toEqual(["1.fit", "1.json"]);
        expect(yield* Effect.promise(() => readdir(join(dir, "2026-10-15")))).toEqual(["2.json"]);
        expect(Buffer.compare(yield* Effect.promise(() => readFile(join(dir, "2026-10-14", "1.fit"))), fit)).toBe(0);

        fake.asked.length = 0;
        const again = yield* fetchNew(personalApi(fake.url, KEY), dir);
        expect(again).toEqual({ copied: 0, fits: 0, tallies: { noFit: 1 } });
        const searched = fake.asked.filter((a) => a.path.startsWith("/activitylist"));
        expect(searched.map((a) => new URL(a.path, "http://x").searchParams.get("startDate"))).toEqual(["2026-10-08"]);
        // Only the one with no FIT file is asked for again.
        expect(fake.asked.filter((a) => a.path.startsWith("/download")).map((a) => a.path)).toEqual(["/download-service/files/activity/2"]);

        const { events, unread, stamps } = yield* copiedEvents(dir);
        expect(events.map((e) => [e.id, e.rawFile !== undefined, Object.keys(e.streams).length > 0])).toEqual([["1", true, true], ["2", false, false]]);
        expect(unread).toBe(0);
        // With the cursor, only a copy whose files changed is read again.
        expect((yield* copiedEvents(dir, [], { copies: stamps })).events).toEqual([]);
        expect((yield* copiedEvents(dir, [], { copies: { ...stamps, 1: "0 0" } })).events.map((e) => e.id)).toEqual(["1"]);
        // A deleted workout is neither kept nor written, by its id or as the same activity.
        const deleted = [{ origin: "garmin", id: "2", family: "run" as const, at: 0, endAt: 1 }];
        expect((yield* copiedEvents(dir, deleted)).events.map((e) => e.id)).toEqual(["1"]);
        const fresh = join(root, "pass-deleted", COPIES);
        const kept = yield* fetchNew(personalApi(fake.url, KEY), fresh, [{ origin: "polar", id: "x", family: "run", at: Date.parse("2026-10-13T19:50:30Z"), endAt: Date.parse("2026-10-13T20:10:00Z") }]);
        expect(kept.tallies.deleted).toBe(1);
        expect(yield* Effect.promise(() => readdir(fresh))).toEqual(["2026-10-15"]);
      } finally {
        yield* Effect.promise(() => fake.close());
      }
    }));

  it.live("never keeps a FIT file that does not read whole, and tries it again", () =>
    Effect.gen(function* () {
      const cut = madeUpGarminFit(RUN, { wrist: true }).subarray(0, 500);
      const fake = yield* Effect.promise(() => fakePersonalApi({ key: KEY, activities: [{ summary: madeUpSummary(1, RUN), fit: cut }] }));
      const dir = join(root, "cut", COPIES);
      try {
        expect(yield* fetchNew(personalApi(fake.url, KEY), dir)).toEqual({ copied: 1, fits: 0, tallies: { badFit: 1 } });
        expect(yield* Effect.promise(() => readdir(join(dir, "2026-10-14")))).toEqual(["1.json"]);
      } finally {
        yield* Effect.promise(() => fake.close());
      }
    }));
});

const hasSecurity = existsSync("/usr/bin/security");

describe.skipIf(!hasSecurity)("the Keychain, a keychain file of the test's own", () => {
  it.live("keeps the key under its label, replaces it, and refuses what would not be safe on security's line", () =>
    Effect.gen(function* () {
      const keychain = join(root, "garmin.keychain-db");
      expect(spawnSync("/usr/bin/security", ["create-keychain", "-p", "made-up", keychain]).status).toBe(0);
      try {
        const secrets = keychainSecrets(keychain);
        expect(yield* secrets.key).toBeNull();
        yield* secrets.setKey(KEY);
        expect(yield* secrets.key).toBe(KEY);
        yield* secrets.setKey("made-up-key-2");
        expect(yield* secrets.key).toBe("made-up-key-2");
        const found = spawnSync("/usr/bin/security", ["find-generic-password", "-s", KEYCHAIN_SERVICE, "-a", KEYCHAIN_ACCOUNT, keychain], { encoding: "utf8" });
        expect(found.stdout).toContain('<blob>="Life archive: Garmin Personal API key"');
        const refused = yield* Effect.flip(secrets.setKey("a b"));
        expect(refused.message).toMatch(/holds a character/);
        expect(refused.message).not.toContain("a b");
      } finally {
        spawnSync("/usr/bin/security", ["delete-keychain", keychain]);
      }
    }));
});

describe("the Keychain off macOS", () => {
  it.effect("is not there: reading or keeping the key fails, saying it needs a Mac", () =>
    Effect.gen(function* () {
      const secrets = keychainSecrets(undefined, "linux");
      expect((yield* Effect.flip(secrets.key)).message).toMatch(/not a Mac: the garmin connector needs one/);
      expect((yield* Effect.flip(secrets.setKey(KEY))).message).toMatch(/not a Mac/);
    }));
});

describe.skipIf(!hasSecurity)("the import into the module's index", () => {
  it("brings each activity in once through the host, and again changes nothing; a refused key fails it", async () => {
    const dataDir = join(root, "archive");
    const keychain = join(root, "import.keychain-db");
    expect(spawnSync("/usr/bin/security", ["create-keychain", "-p", "made-up", keychain]).status).toBe(0);
    const fake = await fakePersonalApi({ key: KEY, activities: [{ summary: madeUpSummary(1, RUN), fit: madeUpGarminFit(RUN, { wrist: true }) }, { summary: madeUpSummary(2, OTHER), fit: madeUpGarminFit(OTHER, { strap: true }) }] });
    const life = await testingLifeArchive(dataDir, exercise);
    try {
      const { db } = life.module.context as ModuleStore;
      await runPromise(keychainSecrets(keychain).setKey(KEY));
      await mkdir(join(dataDir, "connectors"), { recursive: true });
      await writeFile(join(dataDir, "connectors", "garmin.json"), JSON.stringify({ enabled: true, source: fake.url, keychain }));
      const first = await life.archive.importHistory("garmin", undefined);
      expect(first.counts.events).toEqual({ workout: { added: 2, updated: 0, unchanged: 0 } });
      const again = await life.archive.importHistory("garmin", undefined);
      expect(again.counts.events).toEqual({ workout: { added: 0, updated: 0, unchanged: 2 } });
      const rows = new WorkoutIndex(db).all();
      expect(rows.map((r) => [r.origin, r.nativeId, r.subkind, r.workout.recorder])).toEqual([["garmin", "1", "run", WATCH], ["garmin", "2", "run", WATCH]]);
      expect(rows[0].workout).toMatchObject({ file: "platform-exports/garmin/2026-10-14/1.json", rawFile: "platform-exports/garmin/2026-10-14/1.fit" });
      expect(rows[0].workout.streams.heartRate?.sensors).toEqual({ wrist: 1200 });
      expect(rows[1].workout.streams.heartRate?.sensors).toEqual({ external: 900 });
      expect(JSON.stringify(db.prepare("SELECT * FROM workout").all())).not.toMatch(/"lat"|"lon"|records/);
      fake.state.refuseKey = true;
      fake.state.key = "a-new-key";
      await expect(life.archive.importHistory("garmin", undefined)).rejects.toThrow(/reconnect needed: Garmin refused the Personal API key \(401\)/);
    } finally {
      life.close();
      await fake.close();
      spawnSync("/usr/bin/security", ["delete-keychain", keychain]);
    }
  });
});

describe("the garmin connector, live", () => {
  it.effect("fetches when it starts and every hour, says reconnect needed on a refused key and asks nothing more until a new one", () =>
    Effect.gen(function* () {
      const fake = yield* Effect.promise(() => fakePersonalApi({ key: KEY, activities: [{ summary: madeUpSummary(1, RUN), fit: madeUpGarminFit(RUN, { wrist: true }) }] }));
      const secrets = memorySecrets(KEY);
      const written: ConnectorEvent<WorkoutEvent>[] = [];
      const until = (done: () => boolean) =>
        Effect.promise(async () => {
          for (let i = 0; i < 400 && !done(); i++) await new Promise((resolve) => setTimeout(resolve, 10));
        });
      const fiber = yield* garminConnector(() => secrets).sync!({
        sources: [fake.url], config: {}, mediaDir: join(root, "live"), cursor: null, onCommand: () => {},
        emit: async (event) => void written.push(event),
      }).pipe(Effect.forkChild({ startImmediately: true }));
      yield* until(() => written.some((e) => e.kind === "state"));
      expect(written.filter((e) => e.kind === "workout").map((e) => e.id)).toEqual(["1"]);
      expect(written.find((e) => e.kind === "checkpoint")).toEqual({ kind: "checkpoint", cursor: { copies: { 1: expect.stringMatching(/^\d+ \d+$/) } } });
      expect(written.at(-1)).toMatchObject({ kind: "state", state: "connected", detail: expect.stringMatching(/, 1 activity kept$/) });

      // The next pass finds nothing new: a checkpoint alone, no workout written again.
      written.length = 0;
      yield* TestClock.adjust(POLL_EVERY_HOURS * 3_600_000);
      yield* until(() => written.some((e) => e.kind === "checkpoint"));
      expect(written.filter((e) => e.kind === "workout")).toEqual([]);

      // The key expires: Garmin refuses it, and the token it gave.
      fake.state.refuseKey = true;
      fake.state.key = "made-up-key-2";
      written.length = 0;
      fake.asked.length = 0;
      yield* TestClock.adjust(POLL_EVERY_HOURS * 3_600_000);
      yield* until(() => written.some((e) => e.kind === "state"));
      expect(written).toEqual([{ kind: "state", state: "logged-out", detail: expect.stringMatching(/^reconnect needed: Garmin refused the Personal API key \(401\)/) }]);
      const asked = fake.asked.length;
      yield* TestClock.adjust(KEY_LOOK_EVERY_MS * 5);
      yield* Effect.promise(() => new Promise((resolve) => setTimeout(resolve, 50)));
      expect(fake.asked).toHaveLength(asked);

      // A setup again gives another key: the next look takes it.
      fake.state.refuseKey = false;
      secrets.held.key = "made-up-key-2";
      yield* TestClock.adjust(KEY_LOOK_EVERY_MS);
      yield* until(() => written.some((e) => e.kind === "state" && e.state === "connected"));
      expect(fake.asked.slice(asked).some((a) => a.auth === "key")).toBe(true);
      yield* Fiber.interrupt(fiber);
      yield* Effect.promise(() => fake.close());
    }));

  it.effect("says it is not connected when the Keychain holds no key, and asks Garmin nothing", () =>
    Effect.gen(function* () {
      const written: ConnectorEvent<WorkoutEvent>[] = [];
      const fiber = yield* garminConnector(() => memorySecrets()).sync!({
        sources: ["http://127.0.0.1:9"], config: {}, mediaDir: join(root, "none"), cursor: null, onCommand: () => {},
        emit: async (event) => void written.push(event),
      }).pipe(Effect.forkChild({ startImmediately: true }));
      yield* Effect.promise(() => new Promise((resolve) => setTimeout(resolve, 50)));
      expect(written).toEqual([{ kind: "state", state: "logged-out", detail: "not connected yet: run npm run module -- exercise garmin setup" }]);
      yield* Fiber.interrupt(fiber);
    }));
});

describe("the setup", () => {
  const options = (fake: { url: string }, secrets: ReturnType<typeof memorySecrets>, settingsFile: string, answer: string) => {
    const lines: string[] = [];
    const opened: string[] = [];
    const asked: Array<{ question: string; secret: boolean }> = [];
    return {
      lines, opened, asked,
      options: {
        secrets, settingsFile, apiUrl: fake.url, log: (line: string) => void lines.push(line),
        open: (url: string) => Effect.sync(() => void opened.push(url)),
        ask: (question: string, o?: { secret?: boolean }) => Effect.sync(() => (asked.push({ question, secret: o?.secret ?? false }), answer)),
      },
    };
  };

  it.live("asks for the key unseen, checks it with Garmin, keeps it and switches the connector on, saying how to trust a strap", () =>
    Effect.gen(function* () {
      const fake = yield* Effect.promise(() => fakePersonalApi({ key: KEY, activities: [{ summary: madeUpSummary(1, RUN), fit: null }] }));
      const settingsFile = join(root, "setup", "garmin.json");
      const secrets = memorySecrets();
      const run = options(fake, secrets, settingsFile, ` ${KEY} `);
      try {
        const done = yield* garminSetup(run.options);
        expect(done.kept).toBe("new");
        expect(done.check.newest?.activityId).toBe(1);
        expect(secrets.held.key).toBe(KEY);
        expect(run.opened).toEqual([KEY_PAGE]);
        expect(run.asked).toEqual([{ question: "Personal API key (not shown): ", secret: true }]);
        expect(yield* Effect.promise(() => readSettings(settingsFile))).toEqual({ enabled: true });
        expect(run.lines.join("\n")).toMatch(/Profile & Account.*Account Settings.*Personal API Key/s);
        expect(run.lines.join("\n")).toMatch(/"trustedHeartRate": \[\{"device": "Forerunner 965", "sensor": "Polar H10"\}\]/);
        expect(run.lines.join("\n")).not.toContain(KEY);

        // Run again, the Keychain's key is checked and kept; nothing asked.
        const again = options(fake, secrets, settingsFile, "never asked");
        expect((yield* garminSetup(again.options)).kept).toBe("existing");
        expect(again.asked).toEqual([]);

        // A key Garmin refuses is not kept, and the old one stays.
        fake.state.refuseKey = true;
        const wrong = options(fake, secrets, settingsFile, "made-up-wrong");
        const failed = yield* Effect.flip(garminSetup({ ...wrong.options, replace: true }));
        expect(failed.message).toMatch(/Garmin refused the Personal API key/);
        expect(secrets.held.key).toBe(KEY);
      } finally {
        yield* Effect.promise(() => fake.close());
      }
    }));

  it.live("asks for a new key when the Keychain's is refused", () =>
    Effect.gen(function* () {
      const fake = yield* Effect.promise(() => fakePersonalApi({ key: "made-up-key-2", activities: [] }));
      const secrets = memorySecrets("made-up-expired");
      const run = options(fake, secrets, join(root, "setup2", "garmin.json"), "made-up-key-2");
      try {
        expect((yield* garminSetup(run.options)).kept).toBe("new");
        expect(secrets.held.key).toBe("made-up-key-2");
        expect(run.lines[0]).toMatch(/Checking the Personal API key/);
        expect(run.lines.join("\n")).toMatch(/Give a new one/);
      } finally {
        yield* Effect.promise(() => fake.close());
      }
    }));
});

it("makes up tokens the connector reads the end of", () => {
  expect(jwtExpiry(madeUpJwt(Date.parse("2026-11-14T00:00:00Z")))).toBe(Date.parse("2026-11-14T00:00:00Z"));
});
