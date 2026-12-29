// The location history's tool at the agents' door (agents.ts, range.ts) on the module's made-up data alone (the two
// made-up exports and the recorder's made-up batches, fixtures/), kept as the testing data keeps them: a span of both
// sources, each day from the export the precedence rule picks; when each source was near a place, so an agent can say
// when the owner left one place and reached another; places found by home, work or Google's names, and refused naming
// no coordinate; the span's limits; and the tool served by the door itself to a key granted nothing (as Albert's is),
// its call kept in the call log with no coordinate and no label.

import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addDays, calendarDayOf, calendarDayStart, Clock, Effect, wallClock } from "life-archive/sdk/server.ts";
import { MCP_PATH, setClock, testingDoor, testingLifeArchive, type TestingLifeArchive } from "life-archive/sdk/testing.ts";
import { firstMadeUpDay, MARKET, PARK, WORK } from "../fixtures/timeline.ts";
import { writeMadeUpTimeline } from "../fixtures/write.ts";
import locationModule from "../module.ts";
import { LOCATION_HISTORY } from "../wire.ts";
import { locationAgents, MOST_POINTS, thinned } from "./agents.ts";
import { whenOf } from "./when.ts";

let root: string;
let life: TestingLifeArchive;
let first: string;
let clock: Clock.Clock;
const day = (n: number) => addDays(first, n);

beforeAll(async () => {
  setClock({ timeZone: "Australia/Melbourne", locale: "en-AU" });
  root = await mkdtemp(join(tmpdir(), `${LOCATION_HISTORY}-agents-`));
  life = await testingLifeArchive(root, locationModule);
  const now = wallClock("2026-12-05", "12:00");
  first = firstMadeUpDay(calendarDayOf(now));
  clock = {
    currentTimeMillisUnsafe: () => now,
    currentTimeMillis: Effect.succeed(now),
    currentTimeNanosUnsafe: () => BigInt(now) * 1_000_000n,
    currentTimeNanos: Effect.succeed(BigInt(now) * 1_000_000n),
    monotonicTimeNanosUnsafe: () => BigInt(now) * 1_000_000n,
    monotonicTimeNanos: Effect.succeed(BigInt(now) * 1_000_000n),
    sleep: () => Effect.void,
  };
  await writeMadeUpTimeline(root, life.module.db!, now);
});

afterAll(async () => {
  life?.close();
  await rm(root, { recursive: true, force: true });
});

type Moment = { at: string; what: string; record?: string; lat: number; lng: number; accuracyM?: number; metres?: number };
type Stretch = { first: Moment; last: Moment; before: Moment | null; after: Moment | null };
type Near = { label: string; radiusM: number; placeFrom: string; google: { stretches: Stretch[]; closest: Moment | null }; recorder: { stretches: Stretch[]; closest: Moment | null } };
type Answer = {
  from: string;
  to: string;
  reach: { google: string | null; recorder: string | null };
  days: Array<{ day: string; export: number | null }>;
  google: { visits: Array<Record<string, unknown>>; trips: Array<Record<string, unknown>>; points: { count: number; list?: Array<{ at: string }> } };
  recorder: { visits: Array<Record<string, unknown>>; points: { count: number; list?: Array<{ at: string; accuracyM: number }> }; rough: { count: number } };
  near?: Near[];
};

const tool = () => locationAgents(life.module.db!).tools[0];
const run = (input: Record<string, unknown>) => Effect.runPromise((tool().run(input as never, { agent: "albert", grants: [] }) as Effect.Effect<unknown>).pipe(Effect.provideService(Clock.Clock, clock))) as Promise<Answer>;
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;

describe("a span of the location history", () => {
  it("gives Google's visits, trips and points of each day from its export, with their times as written", async () => {
    const answer = await run({ from: day(1) });
    expect(answer.days).toEqual([{ day: day(1), export: 1, exportImported: expect.stringMatching(ISO) }]);
    expect(answer.from).toMatch(/T06:00:00[+-]\d{2}:\d{2}$/);
    // Day 1's: home from day 0's evening, the ride, the park, the tram with no path point, the market, home again, and
    // the drive across 06:00 whose first part is day 1's small hours.
    expect(answer.google.visits.map((v) => v.place)).toEqual(["Home", "Unknown place", "Unknown place", "Home"]);
    // Home from day 0's evening, whole, saying it began before the span; the drive across the next 06:00 whole, saying it lasts past it.
    expect(answer.google.visits[0]).toMatchObject({ start: expect.stringMatching(new RegExp(`^${day(0)}T19:10:00`)), startsBefore: true, endsAfter: false, semantic: "Home", export: 1, confidence: expect.any(Number) });
    const drive = answer.google.trips.at(-1)!;
    expect(drive).toMatchObject({ endsAfter: true, to: { lat: expect.any(Number), lng: expect.any(Number) } });
    expect(Date.parse(drive.end as string)).toBeGreaterThan(Date.parse(answer.to));
    expect(answer.google.trips.map((t) => t.mode)).toEqual(["Cycling", "Tram", "Walking", "Passenger vehicle"]);
    expect(answer.google.trips[0]).toMatchObject({ start: expect.stringMatching(/T08:00:00\.000[+-]\d{2}:\d{2}$/), from: { named: "Home" }, to: { named: null }, meters: 4200, modeConfidence: 0.341234 });
    expect(answer.google.points.count).toBeGreaterThan(0);
    for (const point of answer.google.points.list!) expect(point.at).toMatch(ISO);
    expect(answer.recorder).toMatchObject({ visits: [], points: { count: 0 }, rough: { count: 0 } });
  });

  it("reads a day the newer export holds whole from it, though the older holds it too", async () => {
    const answer = await run({ from: `${day(7)}T12:00`, to: `${day(7)}T13:00` });
    expect(answer.days).toMatchObject([{ day: day(7), export: 2 }]);
    // Work in the older export, revised to an unknown place in the newer.
    expect(answer.google.visits.map((v) => v.place)).toEqual(["Unknown place"]);
  });

  it("lays the recorder's points and visits beside Google's, its rough fix apart, its times as the phone wrote them", async () => {
    const answer = await run({ from: `${day(8)}T17:00`, to: `${day(8)}T19:00` });
    expect(answer.recorder.points.list!.map((p) => p.at.slice(11, 16))).toEqual(["18:05", "18:17"]);
    expect(answer.recorder.points.list![0].at).toMatch(/\.000[+-]\d{2}:\d{2}$/);
    expect(answer.recorder.rough.count).toBe(1);
    expect(answer.recorder.visits).toHaveLength(2);
    // At work since 08:47, before the span: its true arrival answered, saying so; its departure at 17:44 within it.
    expect(answer.recorder.visits[0]).toMatchObject({ arrived: expect.stringMatching(/T08:47/), startsBefore: true, from: expect.stringMatching(/T08:47/), departed: expect.stringMatching(/T17:44/), endsAfter: false, ends: "departure", named: "Work", accuracyM: 35 });
  });

  it("answers each record the span overlaps whole, its true times and places, saying where it reaches past the span; the points listed the span's own", async () => {
    for (const [from, to] of [[`${day(8)}T12:00`, `${day(8)}T13:00`], [`${day(8)}T17:00`, `${day(8)}T18:10`], [`${day(1)}T08:10`, `${day(1)}T09:00`]]) {
      const answer = await run({ from, to });
      const [start, end] = [whenOf(from, "from")!, whenOf(to, "to")!];
      for (const record of [...answer.google.visits, ...answer.google.trips]) {
        expect(record.startsBefore).toBe(Date.parse(record.start as string) < start);
        expect(record.endsAfter).toBe(Date.parse(record.end as string) > end);
      }
      for (const trip of answer.google.trips) expect([trip.from, trip.to]).not.toContain(null);
      for (const point of [...answer.google.points.list!, ...answer.recorder.points.list!]) expect(Date.parse(point.at) >= start && Date.parse(point.at) < end, `${point.at} lies outside ${from} to ${to}`).toBe(true);
    }
    // 12:00 to 13:00 of day 8 lies in the day at work, Google's visit and the recorder's alike: each answered whole.
    const noon = await run({ from: `${day(8)}T12:00`, to: `${day(8)}T13:00` });
    expect(noon.google.visits).toMatchObject([{ startsBefore: true, endsAfter: true }]);
    expect(noon.google.visits[0].start).not.toMatch(/T12:00:00/);
    expect(noon.recorder.visits).toMatchObject([{ startsBefore: true, endsAfter: true, arrived: expect.stringMatching(/T08:47/), departed: expect.stringMatching(/T17:44/), ends: "departure" }]);
  });

  it("says how far each source reaches, so a day past the exports is the recorder's alone", async () => {
    const answer = await run({});
    expect(answer.days).toEqual([{ day: day(10), export: null }]);
    expect(answer.google).toMatchObject({ visits: [], trips: [], points: { count: 0 } });
    expect(answer.reach.google).toMatch(new RegExp(`^${day(9)}T10:40:00`));
    expect(answer.reach.recorder).toMatch(ISO);
    // At work since 08:44, its departure not known yet: there still.
    expect(answer.recorder.visits.at(-1)).toMatchObject({ departed: null, ends: "now", named: "Work" });
  });

  it("gives a fix's speed where iOS gave it, his steps, and the diary when asked, the time asleep no accuracy's", async () => {
    const span = { from: `${day(9)}T09:00`, to: `${day(9)}T09:30` };
    const answer = (await run({ ...span, steps: true, diary: true })) as unknown as { recorder: Record<string, Record<string, unknown>> };
    const [at0905, at0915] = answer.recorder.points.list as Array<Record<string, unknown>>;
    expect(at0905).toMatchObject({ accuracyM: 8, speedMps: 1.3, courseDeg: 84, altitudeM: 212.5 });
    expect(at0915).not.toHaveProperty("speedMps");
    // Twenty-two minutes of steps, then none to 10:00, of which eight are the span's.
    expect(answer.recorder.steps).toMatchObject({ meters: 22 * 78, secondsCounted: 30 * 60 });
    expect(answer.recorder.steps.intervals).toHaveLength(23);
    // Tracked closely since 08:58, asleep from 09:06 to 09:12, resting from 09:22.
    expect(answer.recorder.diary).toMatchObject({ secondsAt: { high: 16 * 60, asleep: 6 * 60, low: 8 * 60 } });
    expect((answer.recorder.diary.entries as Array<{ kind: string }>).map((one) => one.kind)).toEqual(["asleep", "tracking", "send"]);
    const plain = (await run(span)) as unknown as typeof answer;
    expect([plain.recorder.steps.intervals, plain.recorder.diary]).toEqual([undefined, undefined]);
  });

  it("leaves the points out when asked, keeping their counts", async () => {
    const answer = await run({ from: day(8), points: false });
    expect(answer.google.points.list).toBeUndefined();
    expect(answer.google.points.count).toBeGreaterThan(0);
    expect(answer.recorder.points).toEqual({ count: 7 });
  });
});

describe("when he was near a place", () => {
  it("says when he left work and reached the park, by each source, a rough fix never a moment", async () => {
    const answer = await run({ from: `${day(8)}T17:00`, to: `${day(8)}T19:00`, near: [{ place: "work" }, { label: "Park", lat: PARK[0], lng: PARK[1], radiusM: 100 }], points: false });
    const [work, park] = answer.near!;
    expect(work).toMatchObject({ label: "Work", placeFrom: "work", radiusM: 250 });
    expect(park).toMatchObject({ label: "Park", placeFrom: "given", radiusM: 100 });
    // Google: at work until its visit ends and the ride begins at 17:45; its next path point, two minutes on, is on the way.
    const left = work.google.stretches.at(-1)!;
    expect(left.last).toMatchObject({ what: "trip begins", at: expect.stringMatching(/T17:45:00/) });
    expect(left.after).toMatchObject({ what: "path point", at: expect.stringMatching(/T17:47:00/) });
    expect(left.after!.metres).toBeGreaterThan(250);
    // The recorder: its visit departed at 17:44, as its trip to the park began there (the trip's record, which a time
    // read from it names); its next moment is the point at 18:05, past the rough fix at 17:50.
    const leftRecorded = work.recorder.stretches.at(-1)!;
    expect(leftRecorded.last).toMatchObject({ what: "trip begins", at: expect.stringMatching(/T17:44/), record: expect.stringMatching(/^trip-from-/) });
    expect(leftRecorded.after).toMatchObject({ what: "point", at: expect.stringMatching(/T18:05/), accuracyM: 65 });
    // Reached the park: Google's trip ends at 18:20, its last path point a minute before; the recorder's trip ends as its visit arrives, at 18:22.
    expect(park.google.stretches[0].first).toMatchObject({ what: "trip ends", at: expect.stringMatching(/T18:20:00/) });
    expect(park.google.stretches[0].before).toMatchObject({ what: "path point", at: expect.stringMatching(/T18:19:00/) });
    expect(park.recorder.stretches[0].first).toMatchObject({ what: "trip ends", at: expect.stringMatching(/T18:22/) });
    expect(park.recorder.stretches[0].before).toMatchObject({ what: "point", at: expect.stringMatching(/T18:17/) });
    for (const near of [work, park]) for (const stretch of near.recorder.stretches) for (const m of [stretch.first, stretch.last, stretch.before, stretch.after]) expect(m?.accuracyM ?? 0).toBeLessThanOrEqual(100);
  });

  it("gives the closest moment of a place never reached", async () => {
    const answer = await run({ from: day(1), near: [{ label: "The coast", lat: 51, lng: 10, radiusM: 1000 }] });
    expect(answer.near![0].google.stretches).toEqual([]);
    expect(answer.near![0].google.closest!.metres).toBeGreaterThan(1000);
    expect(answer.near![0].recorder).toEqual({ moments: 0, stretches: [], closest: null });
  });

  it("finds a place by the name Google gave it, and refuses one it kept in more than one spot, naming no coordinate", async () => {
    const answer = await run({ from: day(0), near: [{ place: "market hall", radiusM: 100 }] });
    expect(answer.near![0]).toMatchObject({ label: "Market hall", placeFrom: "google-place", lat: MARKET[0], lng: MARKET[1] });
    expect(answer.near![0].google.stretches[0]).toMatchObject({
      before: { what: "path point", at: expect.stringMatching(/T18:04:00/) },
      first: { what: "trip ends", at: expect.stringMatching(/T18:05:00/) },
      last: { what: "trip begins", at: expect.stringMatching(/T18:50:00/) },
      after: { what: "path point", at: expect.stringMatching(/T18:54:00/) },
    });
    // A second "Market hall" elsewhere, made up for this case.
    const db = life.module.db!;
    const at = wallClock(day(2), "12:00");
    db.prepare("INSERT INTO visit (snapshot_id, start_at, end_at, start_text, end_text, lat, lng, name) VALUES (1, ?, ?, 'made up', 'made up', ?, ?, 'Market hall')").run(at, at + 3_600_000, WORK[0], WORK[1]);
    try {
      const refused = run({ from: day(3), near: [{ place: "Market hall" }] });
      await expect(refused).rejects.toThrow(/more than one spot \(Market hall \(last \d{4}-\d{2}-\d{2}\)\): give the place's lat and lng/);
      await expect(refused).rejects.not.toThrow(/\d+\.\d{3,}/);
    } finally {
      db.prepare("DELETE FROM visit WHERE start_text = 'made up'").run();
    }
    await expect(run({ near: [{ place: "Nowhere" }] })).rejects.toThrow(/no place Google named has "Nowhere"/);
    await expect(run({ near: [{ lat: 50.5 }] })).rejects.toThrow(/both lat and lng/);
  });
});

describe("the span asked for", () => {
  it("reads days, local times and instants, a day as its 06:00", () => {
    expect(whenOf(day(1), "from")).toBe(calendarDayStart(day(1)));
    expect(whenOf(day(1), "to")).toBe(calendarDayStart(day(2)));
    expect(whenOf(`${day(1)}T17:20`, "from")).toBe(wallClock(day(1), "17:20"));
    expect(whenOf(`${day(1)}T17:20:30`, "to")).toBe(wallClock(day(1), "17:20") + 30_000);
    expect(whenOf("2026-03-02T17:20:00+11:00", "from")).toBe(Date.parse("2026-03-02T06:20:00Z"));
    expect(whenOf("yesterday", "from")).toBeNull();
  });

  it("refuses a span that ends first, one over a week, and words that are no time", async () => {
    await expect(run({ from: day(2), to: day(1) })).rejects.toThrow(/is not after/);
    await expect(run({ from: day(0), to: day(8) })).rejects.toThrow(/at most 7 days/);
    // A week is seven archive days, however long a day the clocks change on: in Melbourne they go back an hour on 4 April
    // 2027 (seven days of 169 hours) and forward on 3 October 2027 (of 167).
    await expect(run({ from: "2027-04-01", to: "2027-04-07" })).resolves.toMatchObject({ days: Array.from({ length: 7 }, (_, n) => ({ day: addDays("2027-04-01", n) })) });
    await expect(run({ from: "2027-04-01", to: "2027-04-08" })).rejects.toThrow(/at most 7 days/);
    await expect(run({ from: "2027-09-30", to: "2027-10-06" })).resolves.toMatchObject({ days: { length: 7 } });
    await expect(run({ from: "2027-09-30T06:00", to: "2027-10-07T06:00" })).resolves.toMatchObject({ days: { length: 7 } });
    await expect(run({ from: "2027-09-30T06:00", to: "2027-10-07T06:30" })).rejects.toThrow(/at most 7 days/);
    // From 04:00 on 3 October 2027, after the clocks went forward in its archive day: a week is to 04:00 seven days on.
    await expect(run({ from: "2027-10-03T04:00", to: "2027-10-10T04:00" })).resolves.toHaveProperty("days");
    await expect(run({ from: "2027-10-03T04:00", to: "2027-10-10T04:30" })).rejects.toThrow(/at most 7 days/);
    await expect(run({ from: "last tuesday" })).rejects.toThrow(/not a day, a time or an instant/);
    await expect(run({ to: day(1) })).rejects.toThrow(/give from with to/);
  });

  it("thins a long list evenly, keeping its first and last", () => {
    const list = Array.from({ length: 1234 }, (_, n) => n);
    const thin = thinned(list, MOST_POINTS);
    expect(thin).toHaveLength(MOST_POINTS);
    expect([thin[0], thin.at(-1)]).toEqual([0, 1233]);
    expect(thinned([1, 2], MOST_POINTS)).toEqual([1, 2]);
  });
});

describe("at the agents' door", () => {
  let server: Server;
  let url: string;
  let keys: ReturnType<typeof testingDoor>["keys"];
  let key: string;

  beforeAll(async () => {
    const door = testingDoor(life);
    keys = door.keys;
    key = keys.add("albert", [], Date.now());
    server = createServer((req, res) => void door.handler(req, res));
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}${MCP_PATH}`;
  });

  afterAll(() => server?.close());

  it("is offered to a key granted nothing, and keeps a call with no coordinate and no label", async () => {
    const client = new Client({ name: "test", version: "0" }, { versionNegotiation: { mode: "legacy" } });
    await client.connect(new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers: { authorization: `Bearer ${key}` } } }));
    expect((await client.listTools()).tools.map((t) => t.name)).toContain("location_history_range");
    const result = await client.callTool({ name: "location_history_range", arguments: { from: `${day(8)}T17:00`, to: `${day(8)}T19:00`, near: [{ label: "Park", lat: PARK[0], lng: PARK[1] }] } });
    expect(result.isError).not.toBe(true);
    const answer = JSON.parse((result.content as Array<{ text: string }>)[0].text) as Answer;
    expect(answer.near![0].recorder.stretches.length).toBeGreaterThan(0);
    const refused = await client.callTool({ name: "call_tool", arguments: { name: "location_history_range", arguments: { near: [{ label: "Park", lat: PARK[0], lng: PARK[1], radiusM: 5 }] } } });
    expect(refused.isError).toBe(true);
    await client.close();
    const [invalid, kept] = keys.calls({ agent: "albert", last: 2 });
    expect(invalid).toMatchObject({ tool: "location_history_range", ok: false, error: "ToolRefused", arguments: { invalid: ["near"] } });
    expect(kept).toMatchObject({ tool: "location_history_range", module: LOCATION_HISTORY, access: "facts", ok: true });
    expect(kept.arguments).toEqual({ from: `${day(8)}T17:00`, to: `${day(8)}T19:00`, places: 1, placesBy: "coordinates" });
    expect(JSON.stringify(kept.arguments)).not.toMatch(/Park|50\.\d|10\.\d/);
  });
});
