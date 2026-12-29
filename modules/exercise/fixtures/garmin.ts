// Made-up Garmin activities, as the Personal API gives them, and a made-up Personal API to fetch them from. Every value
// is invented, as polar.ts's are (the same made-up runs, curves and loops, so a Garmin copy and a Polar copy of one
// made-up run are the same activity), and the FIT files are written here, field by field, by FIT's rules (encodeFit).
// For the garmin connector's tests (../connectors/garmin.test.ts), the comparison's (../server/compare.test.ts) and the
// testing data (writeMadeUpGarmin), whose Fitness page then has an activity with both copies to compare.
//
//   encodeFit           a FIT file of the messages given, its checksums right
//   madeUpGarminFit     a made-up run's FIT file, as a Forerunner 965 records it: from the wrist, a strap, or both
//   madeUpSummary       its item in the activity search
//   fakePersonalApi     a made-up Personal API on 127.0.0.1 (token, search, download), recording what it is asked

import { once } from "node:events";
import { mkdir, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { EXPORTS_FOLDER, runPromise, transaction, zipBytes } from "life-archive/sdk/server.ts";
import type { GarminSummary } from "../connectors/garmin/activity.ts";
import { DOWNLOAD_PATH, SEARCH_PATH, TOKEN_PATH } from "../connectors/garmin/api.ts";
import { FIT_EPOCH_S, fitCrc } from "../connectors/garmin/fit.ts";
import { copiedEvents, COPIES } from "../connectors/garmin/read.ts";
import { applyWorkouts } from "../server/apply.ts";
import { circle, distanceCurve, heartRateCurve, TESTING_RUNS, type MadeUpRun } from "./polar.ts";

/** The made-up watch, as its FIT file names it (Garmin's product 4315). */
export const WATCH = "Forerunner 965";
export const WATCH_PRODUCT = 4315;

/** A field to write: its number, FIT base type (0x84 uint16, 0x86 uint32, 0x85 sint32, 0x02 uint8, 0x00 enum, ...) and value (null: FIT's invalid). */
export interface FitField {
  num: number;
  type: number;
  value: number | null | Array<number | null>;
}

const SIZES: Record<number, number> = { 0x00: 1, 0x01: 1, 0x02: 1, 0x0a: 1, 0x83: 2, 0x84: 2, 0x8b: 2, 0x85: 4, 0x86: 4, 0x8c: 4 };
const INVALID: Record<number, number> = { 0x00: 0xff, 0x01: 0x7f, 0x02: 0xff, 0x0a: 0, 0x83: 0x7fff, 0x84: 0xffff, 0x8b: 0, 0x85: 0x7fffffff, 0x86: 0xffffffff, 0x8c: 0 };

/** A FIT file of `messages`, each defined afresh on local type 0 before its data (simple, and as FIT allows). */
export function encodeFit(messages: ReadonlyArray<{ num: number; fields: readonly FitField[] }>): Buffer {
  const parts: Buffer[] = [];
  for (const { num, fields } of messages) {
    const sizeOf = (f: FitField) => SIZES[f.type] * (Array.isArray(f.value) ? f.value.length : 1);
    const definition = Buffer.alloc(6 + fields.length * 3);
    definition[0] = 0x40;
    definition[2] = 0; // little-endian
    definition.writeUInt16LE(num, 3);
    definition[5] = fields.length;
    fields.forEach((f, i) => {
      definition[6 + i * 3] = f.num;
      definition[7 + i * 3] = sizeOf(f);
      definition[8 + i * 3] = f.type;
    });
    const data = Buffer.alloc(1 + fields.reduce((n, f) => n + sizeOf(f), 0));
    let at = 1;
    for (const f of fields) {
      for (const v of Array.isArray(f.value) ? f.value : [f.value]) {
        const value = v ?? INVALID[f.type];
        const size = SIZES[f.type];
        if (f.type === 0x01 || f.type === 0x83 || f.type === 0x85) data.writeIntLE(value, at, size);
        else data.writeUIntLE(value, at, size);
        at += size;
      }
    }
    parts.push(definition, data);
  }
  const records = Buffer.concat(parts);
  const header = Buffer.alloc(14);
  header[0] = 14;
  header[1] = 0x20;
  header.writeUInt16LE(2132, 2);
  header.writeUInt32LE(records.length, 4);
  header.write(".FIT", 8, "latin1");
  header.writeUInt16LE(fitCrc(header.subarray(0, 12)), 12);
  const body = Buffer.concat([header, records]);
  const crc = Buffer.alloc(2);
  crc.writeUInt16LE(fitCrc(body));
  return Buffer.concat([body, crc]);
}

/** Which heart-rate sensors the made-up watch used: its wrist alone, a strap alone, or both (the strap's RR logged for `rrFor` of the run, from its start). */
export type MadeUpSensors = { wrist: true; strap?: false } | { strap: true; wrist?: boolean; rrFor?: number };

/** How the made-up watch's copy differs from Polar's of the same run: its start (s later), heart rate (bpm higher, s behind) and distance (as a share). */
export interface WatchDrift {
  startS?: number;
  heartRateBpm?: number;
  heartRateLagS?: number;
  distance?: number;
  /** Metres north its positions are put. */
  northM?: number;
  /** The watch paused from its second `from` to `to` (Polar's copy did not): a record at each, none between. */
  paused?: { from: number; to: number };
}

const SEMICIRCLES = 2 ** 31 / 180;

/** The instant a made-up run starts, ms. */
export const runStart = (run: MadeUpRun) => Date.parse(`${run.start}Z`) - run.offset * 60_000;

/**
 * A made-up run's FIT file, as the made-up watch records it: a record each second while its timer runs (heart rate,
 * position, distance, speed), its timer's start and stop (and a pause's) as events, its sensors listed (device_info),
 * its RR intervals logged as hrv messages where a strap's were, and one session.
 */
export function madeUpGarminFit(run: MadeUpRun, sensors: MadeUpSensors, drift: WatchDrift = {}): Buffer {
  const seconds = run.minutes * 60;
  const start = Math.round(runStart(run) / 1000 + (drift.startS ?? 0)) - FIT_EPOCH_S;
  const hr = heartRateCurve(seconds, run.seed);
  const route = circle(seconds, run.seed, run.around);
  const curve = distanceCurve(seconds, run.km, run.seed);
  const lag = drift.heartRateLagS ?? 0;
  // The watch's second i is the run's second i + startS (it started that much later, or earlier, standing still before),
  // so at the same moment both copies say the same thing but for the drift made up: the route's point of that second,
  // and the heart rate and distance of Polar's sample one before it (a Polar sample k is at second k + 1: track.ts).
  const shift = drift.startS ?? 0;
  const clamp = (k: number) => Math.min(seconds - 1, Math.max(0, k));
  const at = (i: number) => clamp(i + shift);
  const sample = (i: number) => clamp(i + shift - 1);
  // The run's distance at the watch's second i: none yet at the run's start, else its sample's.
  const ran = (i: number) => (i + shift <= 0 ? 0 : curve[sample(i)]);
  const distance = Array.from({ length: seconds }, (_, i) => Math.max(0, ran(i) - ran(0)) * (drift.distance ?? 1));
  const u = (v: number | null) => (v === null ? null : Math.round(v));
  const devices = [
    { num: 23, fields: [{ num: 253, type: 0x86, value: start }, { num: 0, type: 0x02, value: 0 }, { num: 2, type: 0x84, value: 1 }, { num: 4, type: 0x84, value: WATCH_PRODUCT }, { num: 25, type: 0x00, value: 5 }] },
    ...("wrist" in sensors && sensors.wrist
      ? [{ num: 23, fields: [{ num: 253, type: 0x86, value: start }, { num: 0, type: 0x02, value: 5 }, { num: 1, type: 0x02, value: 10 }, { num: 25, type: 0x00, value: 5 }] }]
      : []),
    ...("strap" in sensors && sensors.strap
      ? [{ num: 23, fields: [{ num: 253, type: 0x86, value: start }, { num: 0, type: 0x02, value: 7 }, { num: 1, type: 0x02, value: 120 }, { num: 2, type: 0x84, value: 123 }, { num: 25, type: 0x00, value: 1 }] }]
      : []),
  ];
  const rrFor = "strap" in sensors && sensors.strap ? (sensors.rrFor ?? (sensors.wrist ? 0 : 1)) : 0;
  const records: Array<{ num: number; fields: FitField[] }> = [];
  const paused = drift.paused;
  const timer = (i: number, type: number) => ({ num: 21, fields: [{ num: 253, type: 0x86, value: start + i }, { num: 0, type: 0x00, value: 0 }, { num: 1, type: 0x00, value: type }] });
  records.push(timer(0, 0));
  for (let i = 0; i < seconds; i++) {
    if (paused && i > paused.from && i < paused.to) continue;
    const beat = hr[clamp(sample(i) - lag)] + (drift.heartRateBpm ?? 0);
    const p = route[at(i)];
    const speed = i > 0 ? (distance[i] - distance[i - 1]) * 1000 : 0;
    records.push({
      num: 20,
      fields: [
        { num: 253, type: 0x86, value: start + i },
        { num: 0, type: 0x85, value: u((p.latitude + (drift.northM ?? 0) / 111_195) * SEMICIRCLES) },
        { num: 1, type: 0x85, value: u(p.longitude * SEMICIRCLES) },
        { num: 3, type: 0x02, value: Math.round(beat) },
        { num: 5, type: 0x86, value: u(distance[i] * 100) },
        { num: 73, type: 0x86, value: u(Math.max(0, speed)) },
      ],
    });
    if (i < rrFor * seconds) records.push({ num: 78, fields: [{ num: 0, type: 0x84, value: [Math.round(60_000 / beat), null, null, null, null] }] });
    // A pause: stopped (4, stop all) at its record, started again at the next.
    if (paused && i === paused.from) records.push(timer(i, 4));
    if (paused && i === paused.to) records.push(timer(i, 0));
  }
  records.push(timer(seconds, 4));
  const timed = (seconds - (paused ? paused.to - paused.from : 0)) * 1000;
  const session = {
    num: 18,
    fields: [
      { num: 253, type: 0x86, value: start + seconds },
      { num: 2, type: 0x86, value: start },
      { num: 5, type: 0x00, value: run.sport === "CYCLING" ? 2 : run.sport === "WALKING" ? 11 : 1 },
      { num: 6, type: 0x00, value: 0 },
      { num: 7, type: 0x86, value: seconds * 1000 },
      { num: 8, type: 0x86, value: timed },
      { num: 9, type: 0x86, value: u(distance.at(-1)! * 100) },
    ],
  };
  const fileId = { num: 0, fields: [{ num: 0, type: 0x00, value: 4 }, { num: 1, type: 0x84, value: 1 }, { num: 2, type: 0x84, value: WATCH_PRODUCT }, { num: 4, type: 0x86, value: start }] };
  return encodeFit([fileId, ...devices, ...records, session]);
}

/** A made-up run's item in Garmin's activity search, as `id`. */
export function madeUpSummary(id: number, run: MadeUpRun, drift: WatchDrift = {}): GarminSummary & Record<string, unknown> {
  const at = runStart(run) + (drift.startS ?? 0) * 1000;
  const gmt = new Date(at).toISOString().slice(0, 19).replace("T", " ");
  const local = new Date(at + run.offset * 60_000).toISOString().slice(0, 19).replace("T", " ");
  return {
    activityId: id, activityName: "Made-up Running", startTimeLocal: local, startTimeGMT: gmt,
    activityType: { typeKey: run.sport === "CYCLING" ? "cycling" : run.sport === "WALKING" ? "walking" : "running" },
    distance: run.km * 1000 * (drift.distance ?? 1), duration: run.minutes * 60, elapsedDuration: run.minutes * 60, manufacturer: "GARMIN",
  };
}

/** A made-up JWT whose `exp` is `expiresAt` (ms), unsigned: the connector never checks a token's signature, Garmin does. */
export function madeUpJwt(expiresAt: number, nonce = "a"): string {
  const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
  return `${part({ alg: "none" })}.${part({ exp: Math.floor(expiresAt / 1000), nonce })}.made-up`;
}

/** One request the made-up Personal API was asked. */
export interface GarminAsked {
  method: string;
  path: string;
  /** What it carried: the key, a token it gave, or neither. */
  auth: "key" | "token" | "none";
}

/** A made-up activity the made-up Personal API holds: its summary, and its original's FIT file (none: an activity with no file). */
export interface HeldActivity {
  summary: GarminSummary & Record<string, unknown>;
  fit: Buffer | null;
}

/**
 * A made-up Personal API on 127.0.0.1 that takes the key `key`: tokens for it (each lasting `tokenMs`), the activity
 * search (newest first, paged, from startDate) and each original as a zip holding its FIT file; `refuseKey` makes it
 * refuse the key (401), as Garmin does once a key expires.
 */
export async function fakePersonalApi(options: { key: string; activities: HeldActivity[]; tokenMs?: number }) {
  const asked: GarminAsked[] = [];
  const tokens = new Set<string>();
  const state = { refuseKey: false, key: options.key };
  let issued = 0;
  const server: Server = createServer((req, res) => {
    req.resume();
    req.on("end", () => {
      const url = new URL(req.url ?? "/", "http://127.0.0.1");
      const authorization = req.headers.authorization ?? "";
      const bearer = authorization.startsWith("Bearer ") ? authorization.slice(7) : null;
      const auth = authorization === `ApiKey ${state.key}` ? "key" : bearer && tokens.has(bearer) && !state.refuseKey ? "token" : "none";
      asked.push({ method: req.method ?? "GET", path: `${url.pathname}${url.search}`, auth });
      const json = (status: number, value: unknown) => res.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify(value));
      if (req.method === "POST" && url.pathname === TOKEN_PATH) {
        if (auth !== "key" || state.refuseKey) return json(401, { error: "invalid key" });
        const token = madeUpJwt(Date.now() + (options.tokenMs ?? 24 * 3_600_000), String(++issued));
        tokens.add(token);
        return void res.writeHead(200, { "Content-Type": "text/plain" }).end(token);
      }
      if (auth !== "token") return json(401, { error: "unauthorized" });
      if (url.pathname === SEARCH_PATH) {
        const start = Number(url.searchParams.get("start") ?? 0);
        const limit = Number(url.searchParams.get("limit") ?? 20);
        const from = url.searchParams.get("startDate");
        const list = options.activities
          .map((a) => a.summary)
          .filter((s) => !from || (s.startTimeLocal ?? "").slice(0, 10) >= from)
          .sort((a, b) => (b.startTimeGMT ?? "").localeCompare(a.startTimeGMT ?? ""));
        return json(200, list.slice(start, start + limit));
      }
      if (url.pathname.startsWith(DOWNLOAD_PATH)) {
        const held = options.activities.find((a) => String(a.summary.activityId) === url.pathname.slice(DOWNLOAD_PATH.length));
        if (!held) return json(404, { error: "not found" });
        if (!held.fit) return json(404, { error: "no file" });
        return void res.writeHead(200, { "Content-Type": "application/zip" }).end(zipBytes([{ name: `${held.summary.activityId}_ACTIVITY.fit`, data: held.fit }]));
      }
      return json(404, { error: "not found" });
    });
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    asked,
    state,
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      }),
  };
}

/** The testing data's Garmin runs: the watch's copies of two of polar.ts's TESTING_RUNS. */
export const TESTING_GARMIN = {
  /** TESTING_RUNS.october, from the wrist alone: it reads a little low and behind, its distance a little short. */
  october: { id: 9000000001, run: TESTING_RUNS.october, sensors: { wrist: true }, drift: { startS: 3, heartRateBpm: -3, heartRateLagS: 8, distance: 0.97, northM: 4 } },
  /** TESTING_RUNS.latest, a strap paired with the watch beside its wrist, the strap's RR logged for the first two thirds. */
  latest: { id: 9000000002, run: TESTING_RUNS.latest, sensors: { strap: true, wrist: true, rrFor: 2 / 3 }, drift: { startS: -2, distance: 1.01, northM: 2 } },
} satisfies Record<string, { id: number; run: MadeUpRun; sensors: MadeUpSensors; drift: WatchDrift }>;

/**
 * Puts made-up Garmin copies in a testing archive's folder, as the garmin connector would (platform-exports/garmin/<day>/),
 * the connector's settings (the made-up watch's strap heart rate trusted, switched off: a testing folder has no key),
 * and their workout events in the module's index on `db`, as one of its imports. Each is a copy of a made-up Polar run
 * (writeMadeUpPolar), so its activity has both copies to compare.
 */
export async function writeMadeUpGarmin(db: DatabaseSync, dataDir: string): Promise<void> {
  const root = join(dataDir, EXPORTS_FOLDER, COPIES);
  for (const { id, run, sensors, drift } of Object.values(TESTING_GARMIN)) {
    const summary = madeUpSummary(id, run, drift);
    const dir = join(root, String(summary.startTimeLocal).slice(0, 10));
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, `${id}.json`), JSON.stringify(summary));
    await writeFile(join(dir, `${id}.fit`), madeUpGarminFit(run, sensors, drift));
  }
  await mkdir(join(dataDir, "connectors"), { recursive: true });
  await writeFile(join(dataDir, "connectors", "garmin.json"), `${JSON.stringify({ enabled: false, trustedHeartRate: [{ device: WATCH, sensor: "Polar H10" }], pollEveryHours: 1 }, null, 2)}\n`);
  const { events } = await runPromise(copiedEvents(root));
  transaction(db, () => {
    const now = Date.now();
    const source = Number(db.prepare("INSERT INTO source (platform, connector, kind, label, started_at, finished_at, status) VALUES ('garmin', 'garmin', 'live', 'testing data', ?, ?, 'ok')").run(now, now).lastInsertRowid);
    const { counts } = applyWorkouts(events, db, { id: source, platform: "garmin", kind: "live", seenAt: now, folder: dataDir });
    db.prepare("UPDATE source SET counts_json = ? WHERE id = ?").run(JSON.stringify(counts), source);
  });
}
