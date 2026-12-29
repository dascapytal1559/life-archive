// The LocationNear service the location history offers (near.ts), on the module's made-up data alone: when the
// recorder and Google had him near a place, each source apart, and where a place he named is.

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { addDays, calendarDayOf, Clock, Effect, wallClock } from "life-archive/sdk/server.ts";
import { setClock, testingLifeArchive, type TestingLifeArchive } from "life-archive/sdk/testing.ts";
import { firstMadeUpDay, HOME, MARKET, PARK } from "../fixtures/timeline.ts";
import { writeMadeUpTimeline } from "../fixtures/write.ts";
import locationModule from "../module.ts";
import { LocationNear } from "../services.ts";
import { LOCATION_HISTORY } from "../wire.ts";
import { locationNearLayer, nearAnswer } from "./near.ts";

let root: string;
let life: TestingLifeArchive;
let now: number;
let first: string;
let clock: Clock.Clock;
const at = (day: number, time: string) => wallClock(addDays(first, day), time);

beforeAll(async () => {
  setClock({ timeZone: "Australia/Melbourne", locale: "en-AU" });
  root = await mkdtemp(join(tmpdir(), `${LOCATION_HISTORY}-near-`));
  life = await testingLifeArchive(root, locationModule);
  now = wallClock("2026-12-05", "12:00");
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

it("says when the recorder had him near a place, and from when to when each source holds moments over the span", () => {
  const answer = nearAnswer(life.module.db!, { lat: PARK[0], lng: PARK[1], radiusM: 250 }, at(8, "17:45"), at(8, "20:00"), now);
  const recorder = answer.stretches.filter((one) => one.source === "recorder");
  expect(recorder).toHaveLength(1);
  expect(recorder[0]).toMatchObject({ first: at(8, "18:22"), last: at(8, "19:28") });
  expect(answer.covered.some((one) => one.first <= at(8, "18:22") && one.last >= at(8, "19:28"))).toBe(true);
  expect(answer.closestM).toBeLessThan(250);
});

it("takes a point the phone took while he stayed, a little off, as no end of the stay", () => {
  // A fix 300 m off the park, inside the recorder's visit there, as a phone takes one soon after he arrives.
  const db = life.module.db!;
  const one = db.prepare("SELECT installation, device_id AS device, received_at AS received FROM recorder_event WHERE kind = 'visit' LIMIT 1").get() as { installation: string; device: number; received: number };
  const fix = at(8, "18:40");
  const put = (north: number) =>
    db.prepare(
      `INSERT INTO recorder_event (installation, event_id, kind, captured_at, captured_text, lat, lng, accuracy_m, device_id, received_at, updated_at)
       VALUES (?, 'made-up-fix-in-a-stay', 'point', ?, ?, ?, ?, 14, ?, ?, ?)`,
    ).run(one.installation, fix, new Date(fix).toISOString(), PARK[0] + north, PARK[1], one.device, one.received, one.received);
  const stretches = () => nearAnswer(db, { lat: PARK[0], lng: PARK[1], radiusM: 250 }, at(8, "17:45"), at(8, "20:00"), now).stretches.filter((s) => s.source === "recorder");
  try {
    put(0.0027);
    expect(stretches()).toHaveLength(1);
    expect(stretches()[0]).toMatchObject({ first: at(8, "18:22"), last: at(8, "19:28") });
    // One 3 km off is no fix of the stay (agreed 9 December 2026): he was there too, and it is told.
    db.prepare("DELETE FROM recorder_event WHERE event_id = 'made-up-fix-in-a-stay'").run();
    put(0.027);
    expect(stretches()).toHaveLength(2);
  } finally {
    db.prepare("DELETE FROM recorder_event WHERE event_id = 'made-up-fix-in-a-stay'").run();
  }
});

it("hears another phone during a stay left open on an old one, and never takes the silence between visits as covered", () => {
  // Agreed 9 December 2026. The old phone's last word is a visit at the park, never ended; the new one is at the market hall two days on.
  const db = life.module.db!;
  const device = (name: string) => Number(db.prepare("INSERT INTO recorder_device (name, created_at, revoked_at) VALUES (?, 0, 0)").run(name).lastInsertRowid);
  const event = (id: string, kind: "point" | "visit", phone: number, when: number, place: readonly [number, number], departed: number | null = null) =>
    db.prepare(
      `INSERT INTO recorder_event (installation, event_id, kind, captured_at, captured_text, arrived_at, arrived_text, departed_at, departed_text, lat, lng, accuracy_m, device_id, received_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 14, ?, 0, 0)`,
    ).run(`made-up-${phone}`, `made-up-two-phones-${id}`, kind, when, new Date(when).toISOString(), kind === "visit" ? when : null, kind === "visit" ? new Date(when).toISOString() : null, departed, departed === null ? null : new Date(departed).toISOString(), place[0], place[1], phone);
  const [old, young] = [device("made-up-old-phone"), device("made-up-new-phone")];
  const soon = now - 4 * 3600_000;
  const minute = (n: number) => soon + n * 60_000;
  try {
    event("old", "visit", old, now - 30 * 3600_000, PARK);
    event("here", "visit", young, minute(0), MARKET, minute(20));
    event("way", "point", young, minute(24), MARKET);
    event("later", "visit", young, minute(90), MARKET, minute(120));
    const answer = nearAnswer(db, { lat: MARKET[0], lng: MARKET[1], radiusM: 250 }, minute(0), minute(120), now);
    expect(answer.stretches.some((one) => one.source === "recorder" && one.first <= minute(24) && one.last >= minute(24))).toBe(true);
    const coveredAt = (when: number) => answer.covered.some((one) => one.first <= when && one.last >= when);
    expect([coveredAt(minute(10)), coveredAt(minute(100))]).toEqual([true, true]);
    // From the point on the way to the next visit, only single points were recorded, each covering its own moment alone.
    expect(answer.covered.filter((one) => one.first < minute(90) && one.last > minute(24) && one.last > one.first)).toEqual([]);
  } finally {
    db.prepare("DELETE FROM recorder_event WHERE event_id LIKE 'made-up-two-phones-%'").run();
    db.prepare("DELETE FROM recorder_device WHERE id IN (?, ?)").run(old, young);
  }
});

it("counts a moment near a place only when it is no farther from it than from the point it is to be nearer than", () => {
  const recorder = (spot: Parameters<typeof nearAnswer>[1]) => nearAnswer(life.module.db!, spot, at(8, "17:45"), at(8, "20:00"), now).stretches.filter((s) => s.source === "recorder");
  // A spot 200 m off the park, wide enough to hold it: his time in the park is near it, but nearer the park itself.
  const beside = { lat: PARK[0] + 200 / 111_320, lng: PARK[1], radiusM: 400 };
  expect(recorder(beside)).toHaveLength(1);
  expect(recorder({ ...beside, nearerThan: { lat: PARK[0], lng: PARK[1] } })).toEqual([]);
  expect(recorder({ lat: PARK[0], lng: PARK[1], radiusM: 250, nearerThan: { lat: beside.lat, lng: beside.lng } })).toMatchObject([{ first: at(8, "18:22"), last: at(8, "19:28") }]);
});

it("says none near a place he was not at, with how close he came", () => {
  const answer = nearAnswer(life.module.db!, { lat: MARKET[0], lng: MARKET[1], radiusM: 250 }, at(8, "17:45"), at(8, "20:00"), now);
  expect(answer.stretches.filter((one) => one.source === "recorder")).toEqual([]);
  expect(answer.closestM).toBeGreaterThan(250);
});

it("finds a place he named as the location history knows it, and nothing for one it does not", async () => {
  const named = (name: string) => Effect.runPromise(Effect.flatMap(Effect.service(LocationNear), (service) => service.named(name, now)).pipe(Effect.provide(locationNearLayer(life.module.db!))));
  expect(await named("Market hall")).toMatchObject({ label: "Market hall", from: "google-place" });
  expect(await named("market")).toMatchObject({ label: "Market hall", from: "google-place" });
  // A name inside another word names nothing: "Mark" is not in "Market hall".
  expect(await named("Mark")).toBeNull();
  expect(await named("home")).toMatchObject({ label: "Home", from: "home" });
  expect(Math.abs((await named("home"))!.lat - HOME[0])).toBeLessThan(0.01);
  expect(await named("a place never visited")).toBeNull();
});

it("says where he stayed over a span: the recorder's visit at the park, whole, beside where his trips there ended", async () => {
  const stays = await Effect.runPromise(Effect.flatMap(Effect.service(LocationNear), (service) => service.stays(at(8, "17:45"), at(8, "20:00"))).pipe(Effect.provide(locationNearLayer(life.module.db!)), Effect.provideService(Clock.Clock, clock)));
  const park = stays.filter((stay) => stay.source === "recorder" && stay.what === "visit" && Math.abs(stay.lat - PARK[0]) < 0.003 && Math.abs(stay.lng - PARK[1]) < 0.003);
  expect(park).toHaveLength(1);
  expect(park[0]!.from).toBeLessThanOrEqual(at(8, "18:22"));
  expect(park[0]!.to).toBeGreaterThanOrEqual(at(8, "19:28"));
  expect(stays.every((stay) => stay.from < at(8, "20:00") && stay.to >= at(8, "17:45"))).toBe(true);
  expect(stays.map((stay) => stay.from)).toEqual([...stays.map((stay) => stay.from)].sort((a, b) => a - b));
});
