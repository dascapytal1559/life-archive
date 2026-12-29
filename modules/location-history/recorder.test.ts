// The iPhone recorder's side of the archive on made-up data alone (fixtures/recorder.ts, about the made-up town of the
// made-up exports), through the real paths: the `recorder` command's tokens, the door's checks and its one transaction,
// and the days the Location page reads. The cases the contract (docs/recorder-contract.md) must hold: a batch delivered
// twice, a visit whose departure comes later (and lasts while the phone's points stay within its place), a bad or
// revoked token, an oversized batch, an event the contract does not take, the phone's motion activity, steps and diary, the retired
// versions' addresses, the check that the phone has not gone quiet, and a day the recorder alone holds.

import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { TestClock } from "effect/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Context, Effect, wallClock } from "life-archive/sdk/server.ts";
import { fakeNotifier, serve, setClock, testingLifeArchive, type TestingLifeArchive } from "life-archive/sdk/testing.ts";
import { keepRecorderBatches } from "./fixtures/write.ts";
import { MADE_UP_INSTALLATION, NO_SIGNALS, recorderBatches } from "./fixtures/recorder.ts";
import { exportText, HOME, MARKET, newerExport, olderExport, WORK } from "./fixtures/timeline.ts";
import locationModule from "./module.ts";
import { locationRoute } from "./server/http.ts";
import { listDevices, storeBatch, tokenHash, type RecorderAnswer } from "./server/recorder.ts";
import { readBatch, readStamp, RECORDER_MAX_BYTES, RECORDER_MAX_EVENTS } from "./server/recorderBatch.ts";
import { CHECK_TOLD, recorderCommand } from "./server/recorderCommand.ts";
import { recorderInfo } from "./server/recorderDays.ts";
import { LOOK_EVERY_MS, recorderWatch } from "./server/recorderWatch.ts";
import { dayOf, timeline } from "./server/timeline.ts";
import { LOCATION_API, LOCATION_HISTORY, RECORDER_EVENTS_API, RECORDER_VERSION } from "./wire.ts";

const FIRST = "2026-03-02";
const day = (n: number) => {
  const date = new Date(`${FIRST}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + n);
  return date.toISOString().slice(0, 10);
};
/** The archive's clock in the tests: noon of day 10, the day the recorder alone holds. */
const NOW = Date.parse(`${day(10)}T01:00:00Z`);

let root: string;
let life: TestingLifeArchive;

beforeEach(async () => {
  setClock({ timeZone: "Australia/Melbourne", locale: "en-AU" });
  root = await mkdtemp(join(tmpdir(), `${LOCATION_HISTORY}-recorder-`));
  life = await testingLifeArchive(root, locationModule);
});

afterEach(async () => {
  life.close();
  await rm(root, { recursive: true, force: true });
});

const db = () => life.module.db!;
const rows = () => (db().prepare("SELECT count(*) AS n FROM recorder_event").get() as { n: number }).n;
const activities = () => db().prepare("SELECT event_id AS id, captured_text AS captured, activity, activities, confidence FROM recorder_activity ORDER BY captured_at").all();

/** Issues a device's token through the command, as the owner would, and gives it. */
function issued(name = "iphone"): string {
  const lines: string[] = [];
  recorderCommand(db(), ["issue", name], NOW, (line) => lines.push(line));
  return lines.at(-1)!;
}

/** A point event, made up about the made-up town. */
const point = (n: number, extra: Record<string, unknown> = {}) => ({
  id: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`, kind: "point", capturedAt: `${day(9)}T09:${String(n % 60).padStart(2, "0")}:00+11:00`,
  lat: HOME[0], lng: HOME[1], accuracyM: 40, ...NO_SIGNALS, ...extra,
});
/** A change of the phone's motion activity, made up. */
const activity = (n: number, extra: Record<string, unknown> = {}) => ({
  id: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`, kind: "activity", capturedAt: `${day(9)}T09:${String(n % 60).padStart(2, "0")}:00+11:00`,
  activities: ["cycling"], confidence: "high", ...extra,
});
const batch = (events: unknown[]) => ({ version: RECORDER_VERSION, installation: MADE_UP_INSTALLATION, events });

/** POSTs `body` to the recorder's door (or to `address`) with `token`, through the module's route, as the phone would. */
async function send(body: unknown, token: string | null, headers: Record<string, string> = {}, method = "POST", address = RECORDER_EVENTS_API): Promise<{ status: number; answer: Record<string, unknown> }> {
  const server = createServer(serve(Context.empty() as Context.Context<never>, locationRoute(db())));
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const { port } = server.address() as { port: number };
  try {
    const response = await fetch(`http://127.0.0.1:${port}${address}`, {
      method,
      headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers },
      body: method === "POST" ? (typeof body === "string" ? body : JSON.stringify(body)) : undefined,
    });
    return { status: response.status, answer: (await response.json()) as Record<string, unknown> };
  } finally {
    server.close();
  }
}

describe("the recorder's tokens", () => {
  it("are shown once as issued and kept only as their SHA-256; a revoked one stops at once", async () => {
    const token = issued();
    expect(token).toMatch(/^la_rec_[A-Za-z0-9_-]{43}$/);
    const kept = db().prepare("SELECT * FROM recorder_device").all() as Array<Record<string, unknown>>;
    expect(kept).toHaveLength(1);
    expect(JSON.stringify(kept)).not.toContain(token);
    expect(kept[0].token_sha256).toBe(tokenHash(token));
    expect(() => issued()).toThrow(/has a live token already/);

    expect((await send(batch([point(1)]), token)).status).toBe(200);
    const listed: string[] = [];
    recorderCommand(db(), ["list"], NOW, (line) => listed.push(line));
    expect(listed[0]).toMatch(/^iphone {2}live {2}issued .*, last sent .* on version 4 {2}1 event from 1 installation$/);

    recorderCommand(db(), ["revoke", "iphone"], NOW, () => {});
    expect((await send(batch([point(2)]), token)).status).toBe(401);
    expect(rows()).toBe(1);
    // The name may be issued again; the old token stays dead, and the events it delivered stay.
    const again = issued();
    expect((await send(batch([point(2)]), again)).status).toBe(200);
    expect((await send(batch([point(3)]), token)).status).toBe(401);
    expect(rows()).toBe(2);
    expect(() => recorderCommand(db(), ["revoke", "ipad"], NOW, () => {})).toThrow(/no live device is called ipad/);
    expect(() => recorderCommand(db(), ["issue", "iphone_2"], NOW, () => {})).toThrow(/lower-case letters/);
  });

  it("refuse a batch with no token, a token that is not one, or another scheme, storing nothing", async () => {
    issued();
    for (const token of [null, "la_rec_notatokenthearchiveissued", "la_mcp_somethingelse"]) {
      const refused = await send(batch([point(1)]), token);
      expect(refused.status).toBe(401);
    }
    expect((await send(batch([point(1)]), null, { authorization: "Basic aXBob25lOnB3" })).status).toBe(401);
    expect(rows()).toBe(0);
  });
});

describe("the recorder's door", () => {
  let token: string;
  beforeEach(() => {
    token = issued();
  });

  it("stores a batch once, however often it is delivered, and answers the ids it holds", async () => {
    const [first] = recorderBatches(day(0));
    const sent = (first as { events: Array<{ id: string }> }).events;
    // Each event kept once, across the kinds' tables.
    const kept = () => listDevices(db())[0].events;
    const delivered = await send(first, token);
    expect(delivered.status).toBe(200);
    expect(delivered.answer).toEqual({ stored: sent.map((e) => e.id), rejected: [] } satisfies RecorderAnswer);
    expect(kept()).toBe(sent.length);
    // The answer was lost, say, and the phone sends the same batch again: acknowledged whole, no second row.
    const again = await send(first, token);
    expect(again.answer).toEqual(delivered.answer);
    expect(kept()).toBe(sent.length);
    // An id in upper case (Swift's UUID().uuidString) is the same event, answered as sent.
    const upper = { ...sent[1], id: sent[1].id.toUpperCase() };
    expect((await send(batch([upper]), token)).answer.stored).toEqual([upper.id]);
    expect(kept()).toBe(sent.length);
  });

  it("fills in a visit's departure when it is sent again by its id, and never undoes a known time", async () => {
    const visit = { id: "00000000-0000-4000-8000-000000009001", kind: "visit", capturedAt: `${day(9)}T11:05:00+11:00`, lat: HOME[0], lng: HOME[1], accuracyM: 35, arrivedAt: `${day(9)}T11:05:00+11:00`, departedAt: null };
    await send(batch([visit]), token);
    const read = () => db().prepare("SELECT arrived_text AS arrived, departed_text AS departed, accuracy_m AS accuracy FROM recorder_event WHERE event_id = ?").get(visit.id);
    expect(read()).toEqual({ arrived: visit.arrivedAt, departed: null, accuracy: 35 });
    const left = { ...visit, capturedAt: `${day(10)}T08:10:00+11:00`, departedAt: `${day(10)}T08:10:00+11:00`, accuracyM: 20 };
    expect((await send(batch([left]), token)).answer).toEqual({ stored: [visit.id], rejected: [] });
    expect(read()).toEqual({ arrived: visit.arrivedAt, departed: left.departedAt, accuracy: 20 });
    // The first event delivered again late (its answer lost): its unknown departure and older fix change nothing.
    await send(batch([visit]), token);
    expect(read()).toEqual({ arrived: visit.arrivedAt, departed: left.departedAt, accuracy: 20 });
    expect(rows()).toBe(1);
  });

  it("comes to the same visit in either order of its arrival and departure events, a refined arrival kept", async () => {
    const arrival = { kind: "visit", capturedAt: `${day(9)}T08:47:00+11:00`, lat: HOME[0], lng: HOME[1], accuracyM: 35, arrivedAt: `${day(9)}T08:47:00+11:00`, departedAt: null };
    const departure = { ...arrival, capturedAt: `${day(9)}T17:45:00+11:00`, accuracyM: 20, arrivedAt: `${day(9)}T08:41:00+11:00`, departedAt: `${day(9)}T17:44:00+11:00` };
    // Both made at the same instant (iOS handing over both at once); and a departure that does not know the arrival.
    const together = { ...departure, capturedAt: arrival.capturedAt, departedAt: arrival.capturedAt };
    const unknown = { ...departure, arrivedAt: null };
    const cases = [
      { events: [arrival, departure], held: { arrived: departure.arrivedAt, departed: departure.departedAt, captured: departure.capturedAt, accuracy: 20 } },
      { events: [arrival, together], held: { arrived: together.arrivedAt, departed: together.departedAt, captured: together.capturedAt, accuracy: 20 } },
      { events: [arrival, unknown], held: { arrived: arrival.arrivedAt, departed: unknown.departedAt, captured: unknown.capturedAt, accuracy: 20 } },
    ];
    let n = 9200;
    for (const { events: [first, second], held } of cases) {
      for (const order of [[first, second], [second, first], [first, second, first], [second, first, second]]) {
        const id = point(++n).id;
        for (const event of order) expect((await send(batch([{ id, ...event }]), token)).answer).toEqual({ stored: [id], rejected: [] });
        expect(db().prepare("SELECT arrived_text AS arrived, departed_text AS departed, captured_text AS captured, accuracy_m AS accuracy FROM recorder_event WHERE event_id = ?").get(id)).toEqual(held);
      }
    }
  });

  it("refuses alone an event that would end a held visit before it began, storing the rest of its batch", async () => {
    const at = (time: string) => `${day(9)}T${time}:00+11:00`;
    const visit = (n: number, capturedAt: string, arrivedAt: string | null, departedAt: string | null) => ({ id: point(n).id, kind: "visit", capturedAt, lat: HOME[0], lng: HOME[1], accuracyM: 35, arrivedAt, departedAt });
    const held = [visit(9301, at("10:00"), at("10:00"), null), visit(9302, at("10:00"), null, at("10:00"))];
    await send(batch(held), token);
    const read = () => db().prepare("SELECT event_id AS id, captured_text AS captured, arrived_text AS arrived, departed_text AS departed FROM recorder_event WHERE kind = 'visit' ORDER BY event_id").all();
    const before = read();
    const sent = await send(batch([visit(9301, at("10:05"), null, at("09:55")), visit(9302, at("10:06"), at("10:05"), null), point(1)]), token);
    expect(sent).toEqual({
      status: 200,
      answer: {
        stored: [point(1).id],
        rejected: [
          { index: 0, id: point(9301).id, reason: "events[0].departedAt is before the arrivedAt held" },
          { index: 1, id: point(9302).id, reason: "events[1].arrivedAt is after the departedAt held" },
        ],
      },
    });
    expect(read()).toEqual(before);
    expect(rows()).toBe(3);
    // The visit still takes a departure after its arrival.
    const left = visit(9301, at("11:00"), null, at("10:50"));
    expect((await send(batch([left]), token)).answer).toEqual({ stored: [left.id], rejected: [] });
    expect(read()[0]).toEqual({ id: left.id, captured: at("11:00"), arrived: at("10:00"), departed: at("10:50") });
  });

  it("refuses an event the contract does not take on its own, by its place and field, never a value", async () => {
    const lat = 123.456789;
    const answer = (await send(batch([point(1), point(2, { lat }), point(3, { heading: 4 }), { kind: "point" }, point(5, { capturedAt: "2026-03-11 09:00" })]), token)).answer as unknown as RecorderAnswer;
    expect(answer.stored).toEqual([point(1).id]);
    expect(answer.rejected).toEqual([
      { index: 1, id: point(2).id, reason: "events[1].lat is not a latitude" },
      { index: 2, id: point(3).id, reason: 'events[2] has a field a point does not carry ("heading")' },
      { index: 3, id: null, reason: "events[3].id is not a UUID" },
      { index: 4, id: point(5).id, reason: "events[4].capturedAt is not an ISO 8601 time with its offset" },
    ]);
    expect(JSON.stringify(answer)).not.toContain(String(lat));
    // A visit carries both times, null while not known; an id held as a point is not taken as a visit.
    const place = { capturedAt: point(1).capturedAt, lat: HOME[0], lng: HOME[1], accuracyM: 40, kind: "visit", arrivedAt: null };
    expect(((await send(batch([{ ...place, id: point(1).id, departedAt: null }, { ...place, id: point(6).id }]), token)).answer as unknown as RecorderAnswer).rejected).toEqual([
      { index: 0, id: point(1).id, reason: "events[0].id is held as a point, not a visit" },
      { index: 1, id: point(6).id, reason: "events[1].departedAt is missing (null when not known)" },
    ]);
    expect(rows()).toBe(1);
  });

  it("refuses a batch that is not the contract's whole, and a batch too large with 413, storing nothing", async () => {
    expect((await send({ ...batch([point(1)]), version: 1 }, token)).status).toBe(400);
    expect((await send({ installation: MADE_UP_INSTALLATION, events: [point(1)] }, token)).status).toBe(400);
    expect((await send({ ...batch([point(1)]), installation: "my-iphone" }, token)).status).toBe(400);
    expect((await send({ ...batch([point(1)]), device: "iphone" }, token)).status).toBe(400);
    expect((await send("{not json", token)).status).toBe(400);
    const many = Array.from({ length: RECORDER_MAX_EVENTS + 1 }, (_, n) => point(n + 1));
    expect((await send(batch(many), token)).status).toBe(413);
    // Under the count, over the bytes.
    const heavy = batch([{ ...point(1), padding: "x".repeat(RECORDER_MAX_BYTES) }]);
    expect((await send(heavy, token)).status).toBe(413);
    expect(rows()).toBe(0);
    expect((await send(batch(many.slice(0, RECORDER_MAX_EVENTS)), token)).answer.stored).toHaveLength(RECORDER_MAX_EVENTS);
  });

  it("takes only POST, and refuses another site's page", async () => {
    expect((await send(null, token, {}, "GET")).status).toBe(405);
    expect((await send(batch([point(1)]), token, { "sec-fetch-site": "cross-site" })).status).toBe(403);
    expect((await send(batch([point(1)]), token, { origin: "https://elsewhere.example" })).status).toBe(403);
    expect(rows()).toBe(0);
  });

  it("takes the phone's motion activity, each change once in a table of its own, and an id as one event's across kinds", async () => {
    expect((await send(batch([activity(1), point(2)]), token)).answer).toEqual({ stored: [activity(1).id, point(2).id], rejected: [] });
    expect(activities()).toEqual([{ id: activity(1).id, captured: activity(1).capturedAt, activity: "cycling", activities: '["cycling"]', confidence: "high" }]);
    // A change of activity is no place, so never a row among the points and visits (whose next row ends an open visit).
    expect(rows()).toBe(1);
    // Sent again, even changed: acknowledged and left as it was.
    expect((await send(batch([activity(1, { activities: ["walking", "stationary"] })]), token)).answer).toEqual({ stored: [activity(1).id], rejected: [] });
    expect(activities()).toEqual([{ id: activity(1).id, captured: activity(1).capturedAt, activity: "cycling", activities: '["cycling"]', confidence: "high" }]);
    // One that names every activity held and more gives them to it, as for a change kept with the first alone.
    await send(batch([activity(1, { activities: ["walking", "cycling"] })]), token);
    expect(activities()).toEqual([{ id: activity(1).id, captured: activity(1).capturedAt, activity: "cycling", activities: '["walking","cycling"]', confidence: "high" }]);
    const answer = (await send(batch([activity(2), point(1), activity(3, { activities: ["skating"] }), activity(4, { confidence: 0.9 }), activity(5, { lat: HOME[0] })]), token)).answer;
    expect(answer).toEqual({
      stored: [],
      rejected: [
        { index: 0, id: activity(2).id, reason: "events[0].id is held as a point, not an activity" },
        { index: 1, id: point(1).id, reason: "events[1].id is held as an activity, not a point" },
        { index: 2, id: activity(3).id, reason: "events[2].activities is not a list, each once, of walking, running, cycling, automotive, stationary or unknown" },
        { index: 3, id: activity(4).id, reason: "events[3].confidence is not low, medium or high" },
        { index: 4, id: activity(5).id, reason: 'events[4] has a field an activity does not carry ("lat")' },
      ],
    });
    expect(listDevices(db()).map((d) => [d.name, d.events, d.installations])).toEqual([["iphone", 2, 1]]);
  });

  it("takes the steps and the diary, each once, in tables of their own, and refuses a diary word that could carry a number", async () => {
    const at = (time: string) => `${day(9)}T${time}:00+11:00`;
    const steps = { id: point(1).id, kind: "steps", capturedAt: at("09:00"), endedAt: at("09:01"), steps: 104, distanceM: 78.5, paceSPerM: 0.8, floorsUp: null, floorsDown: null };
    const tracking = { id: point(2).id, kind: "tracking", capturedAt: at("09:00"), accuracy: "high", cause: "left-area" };
    const sent = { id: point(3).id, kind: "send", capturedAt: at("09:00"), endedAt: at("09:00"), route: "direct", events: 12, status: null, failure: "timed-out" };
    for (let n = 0; n < 2; n++) expect((await send(batch([steps, tracking, sent]), token)).answer).toEqual({ stored: [steps.id, tracking.id, sent.id], rejected: [] });
    expect(listDevices(db())[0].events).toBe(3);
    expect(db().prepare("SELECT steps, distance_m AS meters, floors_up AS floors, ended_text AS ended FROM recorder_steps").all()).toEqual([{ steps: 104, meters: 78.5, floors: null, ended: at("09:01") }]);
    expect(db().prepare("SELECT kind, accuracy, cause, route, status, failure FROM recorder_diary ORDER BY event_id").all()).toEqual([
      { kind: "tracking", accuracy: "high", cause: "left-area", route: null, status: null, failure: null },
      { kind: "send", accuracy: null, cause: null, route: "direct", status: null, failure: "timed-out" },
    ]);
    const { floorsUp: _floorsUp, ...without } = steps;
    const refused = [
      { ...tracking, id: point(5).id, cause: "at-50.5049" },
      { ...tracking, id: point(6).id, lat: HOME[0] },
      { ...sent, id: point(7).id, status: 200 },
      { ...without, id: point(8).id },
      { ...steps, id: point(9).id, endedAt: at("09:00") },
      point(10, { speedMps: 1.4 }),
      { ...steps, id: tracking.id },
    ];
    expect(((await send(batch(refused), token)).answer as unknown as RecorderAnswer).rejected.map((one) => one.reason)).toEqual([
      "events[0].cause is not lower-case words joined by hyphens, at most 40 characters",
      'events[1] has a field a tracking does not carry ("lat")',
      "events[2] says neither or both of status and failure: exactly one is null",
      "events[3].floorsUp is missing (null when not known)",
      "events[4].endedAt is not after its capturedAt",
      "events[5].speedMps and speedAccuracyMps are not both known or both null",
      "events[6].id is held as a tracking, not a steps",
    ]);
    expect(listDevices(db())[0].events).toBe(3);
  });

  // The contract's "Where it sends": a version the archive does not take is answered 404, so a phone sending one keeps its queue.
  it("has no address for versions 1 and 2 any more: a phone still sending one is answered 404 and keeps its queue, nothing stored", async () => {
    for (const version of [1, 2]) {
      const sent = await send({ ...batch([point(1), activity(2)]), version }, token, {}, "POST", `${LOCATION_API}/recorder/v${version}/events`);
      expect(sent.status).toBe(404);
    }
    expect([rows(), activities()]).toEqual([0, []]);
  });

  // The contract's version 4: a phone built for version 3 sends on to the archive, and a version 3 batch never carries a workout.
  it("takes an Apple Health workout once by its UUID, whichever installation sends it; refuses a bad one by its field and one in a version 3 batch", async () => {
    const workout = {
      id: "6F1C2A7E-3B4D-4E5F-8A9B-0C1D2E3F4A01", kind: "workout", capturedAt: `${day(9)}T07:30:00+11:00`, endedAt: `${day(9)}T08:10:00+11:00`,
      activityType: "cycling", sourceName: "eBike Flow", sourceBundleId: "com.example.ebike-flow", distanceM: 8200, energyKcal: null,
      events: [{ type: "pause", at: `${day(9)}T08:00:00+11:00` }], route: [[0, HOME[0], HOME[1], 5], [600, WORK[0], WORK[1], 5]],
    };
    const workouts = () => db().prepare("SELECT uuid, installation, activity_type AS type, revision FROM recorder_workout").all();
    expect((await send(batch([workout]), token)).answer).toEqual({ stored: [workout.id], rejected: [] });
    // Reinstalled, the phone sends Health's workouts again under a new installation: still one workout, unchanged.
    const reinstalled = "9b0d4c2e-1a3f-4b5c-8d6e-7f8091a2b3c4";
    expect((await send({ ...batch([workout]), installation: reinstalled }, token)).answer.stored).toEqual([workout.id]);
    expect(workouts()).toEqual([{ uuid: workout.id.toLowerCase(), installation: MADE_UP_INSTALLATION, type: "cycling", revision: 1 }]);

    const lat = 91.234567;
    const bad = (await send(batch([{ ...workout, id: point(1).id, route: [[0, lat, HOME[1], 5]] }, { ...workout, id: point(2).id, events: [{ type: "pause", at: `${day(9)}T09:00:00+11:00` }] }]), token)).answer;
    expect(bad).toEqual({ stored: [], rejected: [{ index: 0, id: point(1).id, reason: "events[0].route[0] is not a latitude and longitude" }, { index: 1, id: point(2).id, reason: "events[1].events[0].at is outside the workout" }] });
    expect(JSON.stringify(bad)).not.toContain(String(lat));

    const v3 = await send({ ...batch([point(3), { ...workout, id: point(4).id }]), version: 3 }, token, {}, "POST", `${LOCATION_API}/recorder/v3/events`);
    expect(v3.answer).toEqual({ stored: [point(3).id], rejected: [{ index: 1, id: point(4).id, reason: "events[1].kind is not point, visit, activity, steps, tracking, launch, asleep or send (a workout is version 4's)" }] });
    expect([rows(), workouts().length]).toEqual([1, 1]);
  });

  it("reads a time with its offset to the millisecond, and nothing without one", () => {
    expect(readStamp("2026-03-11T09:00:00Z")?.at).toBe(Date.parse("2026-03-11T09:00:00Z"));
    expect(readStamp("2026-03-11T20:00:00.123456+11:00")?.at).toBe(Date.parse("2026-03-11T09:00:00.123Z"));
    expect([readStamp("2026-03-11T09:00:00"), readStamp("2026-03-11"), readStamp(1773219600000)]).toEqual([null, null, null]);
  });
});

describe("the check that the phone has not gone quiet", () => {
  /** Runs the check at `time` (the archive's clock) on day `n`: its exit code and each line's first word. */
  const check = (n: number, time: string): [number, string[]] => {
    const lines: string[] = [];
    const code = recorderCommand(db(), ["check"], wallClock(day(n), time), (line) => lines.push(line));
    return [code, lines.map((line) => line.split(" ")[0])];
  };
  /** A place taken at `taken` and received at `received`, on day 9, as the phone's contact. */
  const received = (n: number, taken: string, at: string) => {
    const { id } = db().prepare("SELECT id FROM recorder_device").get() as { id: number };
    const when = wallClock(day(9), at);
    storeBatch(db(), id, readBatch(batch([point(n, { capturedAt: new Date(wallClock(day(9), taken)).toISOString() })]), when, RECORDER_VERSION), when);
    db().prepare("UPDATE recorder_device SET last_used_at = ?").run(when);
  };
  beforeEach(() => {
    recorderCommand(db(), ["issue", "iphone"], wallClock(day(8), "12:00"), () => {});
  });

  it("tells of a place that came over an hour late, once a day, and never of one in time", () => {
    received(1, "09:10", "10:05");
    expect(check(9, "10:06")).toEqual([0, ["WELL"]]);
    received(2, "10:20", "11:30");
    expect(check(9, "11:31")).toEqual([CHECK_TOLD, ["LATE"]]);
    received(3, "10:40", "12:30");
    expect(check(9, "12:31")).toEqual([0, ["TOLD"]]);
    // A day on, what came late since is told; the day after, nothing has.
    expect(check(10, "11:31")[1]).toContain("LATE");
    expect(check(11, "11:31")[1]).not.toContain("LATE");
  });

  it("tells of over 8 hours of silence between 09:00 and 01:00, not of a night, and of a new silence after a contact", () => {
    received(1, "22:00", "22:00");
    // Three hours to 01:00, none to 09:00, five more to 14:00.
    expect(check(10, "14:00")).toEqual([0, ["WELL"]]);
    expect(check(10, "14:01")).toEqual([CHECK_TOLD, ["SILENT"]]);
    expect(check(10, "23:00")).toEqual([0, ["TOLD"]]);
    expect(check(11, "14:01")).toEqual([CHECK_TOLD, ["SILENT"]]);
  });

  // The captain's ask: the hourly check inside the archive, built beside the script that asks `recorder check` until
  // the switch, so it may not take that script's findings before then, nor lose one the inbox could not take.
  it("is told hourly by the server only where INFINITARY_AXI is set, and again until the note is taken", async () => {
    received(1, "22:00", "22:00");
    const notes = new Map<string, string>();
    let refusal: string | null = null;
    await Effect.runPromise(
      Effect.gen(function* () {
        yield* TestClock.setTime(wallClock(day(10), "18:01"));
        yield* Effect.forkScoped(recorderWatch(db(), () => {}));
        yield* TestClock.adjust(LOOK_EVERY_MS);
        expect(notes.size).toBe(0);

        vi.stubEnv("INFINITARY_AXI", "/made/up/infinitary-axi");
        refusal = "the app is closed";
        yield* TestClock.adjust(LOOK_EVERY_MS);
        expect(notes.size).toBe(0);

        refusal = null;
        yield* TestClock.adjust(LOOK_EVERY_MS);
        yield* TestClock.adjust(LOOK_EVERY_MS);
        expect([...notes.values()]).toEqual([expect.stringMatching(/^\[life-archive recorder, automated\] SILENT iphone: /)]);
      }).pipe(Effect.scoped, Effect.provide(fakeNotifier(notes, () => refusal)), Effect.provide(TestClock.layer())),
    ).finally(() => vi.unstubAllEnvs());
    expect(check(10, "23:00")).toEqual([0, ["TOLD"]]);
  });

  it("tells of a check that fails three hours running, and at each failure on until the note is taken", async () => {
    const unreadable = new DatabaseSync(":memory:");
    unreadable.close();
    const notes = new Map<string, string>();
    let refusal: string | null = null;
    let sent = 0;
    const inbox = fakeNotifier(notes, () => {
      sent += 1;
      return refusal;
    });
    await Effect.runPromise(
      Effect.gen(function* () {
        vi.stubEnv("INFINITARY_AXI", "/made/up/infinitary-axi");
        yield* TestClock.setTime(wallClock(day(10), "09:30"));
        yield* Effect.forkScoped(recorderWatch(unreadable, () => {}));
        yield* TestClock.adjust(LOOK_EVERY_MS);
        expect(sent).toBe(0);

        refusal = "the app is closed";
        yield* TestClock.adjust(LOOK_EVERY_MS);
        expect([sent, notes.size]).toEqual([1, 0]);

        refusal = null;
        yield* TestClock.adjust(LOOK_EVERY_MS);
        yield* TestClock.adjust(LOOK_EVERY_MS);
        expect(sent).toBe(2);
        expect([...notes]).toEqual([[`recorder-check-failed-${day(10)}`, expect.stringMatching(/^\[life-archive recorder, automated\] the recorder could not be checked 4 hours running/)]]);
      }).pipe(Effect.scoped, Effect.provide(inbox), Effect.provide(TestClock.layer())),
    ).finally(() => vi.unstubAllEnvs());
  });
});

describe("the recorder's layer, as the page reads it", () => {
  /** Files and imports a made-up export. */
  async function imported(entries: readonly Record<string, unknown>[], date: string): Promise<void> {
    await mkdir(join(root, "connectors"), { recursive: true });
    await writeFile(join(root, "connectors", "google-timeline-export.json"), JSON.stringify({ enabled: true }));
    const folder = join(root, "platform-exports", "google-timeline", date);
    await mkdir(folder, { recursive: true });
    await writeFile(join(folder, "Timeline.json"), exportText(entries));
    await life.archive.importHistory("google-timeline-export", folder);
  }

  it("lies beside Google's days, a day it alone holds among them, and never in Google's totals", async () => {
    await imported(olderExport(FIRST), day(8));
    await imported(newerExport(FIRST), day(10));
    const before = timeline(db(), NOW);
    const eighthBefore = dayOf(db(), day(8), NOW);
    keepRecorderBatches(db(), recorderBatches(FIRST), NOW);
    const read = timeline(db(), NOW);
    expect(read.days.map((d) => d.day)).toEqual([...before.days.map((d) => d.day), day(10)]);
    expect([read.totals, read.gaps, read.snapshots]).toEqual([{ ...before.totals, days: before.totals.days + 1 }, before.gaps, before.snapshots]);
    expect(read.recorder).toMatchObject({ points: 25, rough: 1, visits: 9, installations: 1 });
    // Day 9's night at home runs into day 10, so it is a visit on both.
    expect(read.days.slice(-3).map((d) => [d.day, d.snapshot === null, d.recorder])).toEqual([
      [day(8), false, { points: 7, visits: 4 }],
      [day(9), false, { points: 15, visits: 5 }],
      [day(10), true, { points: 3, visits: 2 }],
    ]);

    const alone = dayOf(db(), day(10), NOW);
    expect([alone.snapshot, alone.entries, alone.points]).toEqual([null, [], []]);
    expect(alone.recorder.points.map((p) => p.accuracyM)).toEqual([65, 65, 65]);
    expect(alone.recorder.visits.map((v) => [v.arrivedAt !== null, v.departedAt !== null])).toEqual([[true, true], [true, false]]);
    // Home and work are named on it too, by the newest export's, so the page names them rather than give coordinates.
    expect(alone.named.map((n) => n.label).sort()).toEqual(["Home", "Work"]);

    // A day both hold keeps Google's as it was, the recorder's apart.
    const both = dayOf(db(), day(8), NOW);
    expect({ ...both, recorder: { points: [], rough: [], visits: [], trips: [] } }).toEqual(eighthBefore);
    expect([both.recorder.points.length, both.recorder.rough.map((p) => p.accuracyM)]).toEqual([7, [1414]]);
  });

  it("keeps an open visit to the installation's next event that leaves its place, else to now, so a stay begun last evening is on today", async () => {
    const token = issued();
    const home = { id: "00000000-0000-4000-8000-000000009101", kind: "visit", capturedAt: `${day(9)}T20:00:00+11:00`, lat: HOME[0], lng: HOME[1], accuracyM: 35, arrivedAt: `${day(9)}T20:00:00+11:00`, departedAt: null };
    await send(batch([home]), token);
    const today = () => dayOf(db(), day(10), NOW).recorder.visits;
    expect(today().map((v) => [v.id, v.to, v.ends])).toEqual([[home.id, NOW, "now"]]);
    expect(timeline(db(), NOW).days.map((d) => [d.day, d.recorder.visits])).toEqual([[day(9), 1], [day(10), 1]]);
    // A point at home says the phone is still there: the stay goes on.
    await send(batch([point(6, { capturedAt: `${day(10)}T08:30:00+11:00` })]), token);
    expect(today().map((v) => [v.to, v.ends])).toEqual([[NOW, "now"]]);
    // The phone moved on at 09:00, a point at work says, before its departure came: the stay ends there.
    await send(batch([point(7, { capturedAt: `${day(10)}T09:00:00+11:00`, lat: WORK[0], lng: WORK[1] })]), token);
    expect(today()[0].to).toBe(Date.parse(`${day(10)}T09:00:00+11:00`));
    expect([today()[0].departedAt, today()[0].ends]).toEqual([null, "next-event"]);
    // Its departure, sent after, is where it ends.
    await send(batch([{ ...home, capturedAt: `${day(10)}T09:10:00+11:00`, departedAt: `${day(10)}T08:55:00+11:00` }]), token);
    expect([today()[0].to, today()[0].ends]).toEqual([Date.parse(`${day(10)}T08:55:00+11:00`), "departure"]);
  });

  it("ends an open visit at a reinstall's next event, under the same device name alone, else keeps it to now", async () => {
    const token = issued();
    const at = (time: string) => `${day(10)}T${time}:00+11:00`;
    const home = { id: point(9301).id, kind: "visit", capturedAt: `${day(9)}T20:00:00+11:00`, lat: HOME[0], lng: HOME[1], accuracyM: 35, arrivedAt: `${day(9)}T20:00:00+11:00`, departedAt: null };
    await send(batch([home]), token);
    const ends = () => dayOf(db(), day(10), NOW).recorder.visits.map((v) => [v.id, v.to, v.ends]);
    // Revoked with nothing after it: still there, as far as the archive knows.
    recorderCommand(db(), ["revoke", "iphone"], NOW, () => {});
    expect(ends()).toEqual([[home.id, NOW, "now"]]);
    // Another device's events say nothing of this phone.
    await send({ ...batch([point(1, { capturedAt: at("07:00"), lat: WORK[0], lng: WORK[1] })]), installation: "5a3e0c1e-8f0b-4c56-9a51-7d3f1c2b9e41" }, issued("ipad"));
    expect(ends()).toEqual([[home.id, NOW, "now"]]);
    // Reinstalled and issued again under its name: the new installation's first event away ends the old one's stay.
    const reinstall = "5a3e0c1e-8f0b-4c56-9a51-7d3f1c2b9e42";
    await send({ ...batch([point(2, { capturedAt: at("09:00"), lat: WORK[0], lng: WORK[1] })]), installation: reinstall }, issued());
    expect(ends()).toEqual([[home.id, Date.parse(at("09:00")), "next-event"]]);
    expect(recorderInfo(db(), NOW).lastAt).toBe(Date.parse(at("09:00")));
  });

  it("does not end an open visit at an event before the phone made it: iOS reports an arrival after the fact", async () => {
    const token = issued();
    const at = (time: string) => `${day(10)}T${time}:00+11:00`;
    const work = { id: point(9401).id, kind: "visit", capturedAt: at("08:55"), lat: HOME[0], lng: HOME[1], accuracyM: 35, arrivedAt: at("08:47"), departedAt: null };
    await send(batch([work, point(1, { capturedAt: at("08:50") }), point(2, { capturedAt: at("08:55") })]), token);
    const span = () => dayOf(db(), day(10), NOW).recorder.visits.map((v) => [v.from, v.to]);
    expect(span()).toEqual([[Date.parse(at("08:47")), NOW]]);
    await send(batch([point(3, { capturedAt: at("09:30"), lat: MARKET[0], lng: MARKET[1] })]), token);
    expect(span()).toEqual([[Date.parse(at("08:47")), Date.parse(at("09:30"))]]);
  });

  it("keeps an open visit to when the phone made it, whose clock may run ahead of the archive's", async () => {
    const ahead = new Date(NOW + 5 * 60_000).toISOString();
    await send(batch([{ id: point(9402).id, kind: "visit", capturedAt: ahead, lat: HOME[0], lng: HOME[1], accuracyM: 35, arrivedAt: new Date(NOW - 60_000).toISOString(), departedAt: null }]), issued());
    expect(dayOf(db(), day(10), NOW).recorder.visits.map((v) => [v.from, v.to])).toEqual([[NOW - 60_000, NOW + 5 * 60_000]]);
  });

  it("puts a visit whose arrival is not known no later than its departure, on the day counted", async () => {
    const token = issued();
    const unknown = { id: point(9403).id, kind: "visit", lat: HOME[0], lng: HOME[1], accuracyM: 35, arrivedAt: null };
    const at = (time: string) => `${day(10)}T${time}:00+11:00`;
    await send(batch([{ ...unknown, capturedAt: `${day(9)}T20:00:00+11:00`, departedAt: null }]), token);
    const departed = Date.parse(at("05:50"));
    await send(batch([{ ...unknown, capturedAt: at("06:05"), departedAt: at("05:50") }]), token);
    // Departed before day 10 began at 06:00, reported after: it is day 9's, in its counts and its list alike.
    expect(timeline(db(), NOW).days.map((d) => [d.day, d.recorder.visits])).toEqual([[day(9), 1]]);
    expect(dayOf(db(), day(9), NOW).recorder.visits.map((v) => [v.from, v.to])).toEqual([[departed, departed]]);
    expect(dayOf(db(), day(10), NOW).recorder.visits).toEqual([]);
    // An open visit made the evening before ends when that one is known to have been, not when it was reported.
    const before = { ...unknown, id: point(9404).id, capturedAt: `${day(9)}T18:00:00+11:00`, arrivedAt: `${day(9)}T18:00:00+11:00`, departedAt: null };
    await send(batch([before]), token);
    expect(dayOf(db(), day(9), NOW).recorder.visits.map((v) => [v.id, v.to])).toEqual([[before.id, departed], [unknown.id, departed]]);
  });

  it("makes the days of the recorder's alone when no export is kept", () => {
    keepRecorderBatches(db(), recorderBatches(FIRST), NOW);
    const read = timeline(db(), NOW);
    expect(read.days.map((d) => d.day)).toEqual([day(7), day(8), day(9), day(10)]);
    expect(read.days.every((d) => d.snapshot === null && d.points === 0)).toBe(true);
    expect(read.totals).toEqual({ days: 4, visits: 0, trips: 0, points: 0 });
    expect(dayOf(db(), day(10), NOW).named).toEqual([]);
  });
});

describe("a rough fix", () => {
  // A made-up day about the made-up town: a point in the small hours, then twice a coarse phone-tower fix (iOS's 1,414 m)
  // kilometres off, each followed minutes later by a precise fix where the phone was.
  const at = (date: string, time: string) => `${date}T${time}+11:00`;
  const TRUE: [number, number] = MARKET;
  const TOWER: [number, number] = [50.4712, 10.5508];
  const fix = (n: number, time: string, place: [number, number], accuracyM: number, date = day(10)) =>
    point(9500 + n, { capturedAt: at(date, time), lat: place[0], lng: place[1], accuracyM });
  const fixes = [fix(1, "03:15:00", TRUE, 25), fix(2, "10:20:00", TOWER, 1414), fix(3, "10:24:00", TRUE, 15), fix(4, "11:40:00", TOWER, 1414), fix(5, "11:47:00", TRUE, 8)];
  const LATE = Date.parse(at(day(10), "13:00:00"));

  it("is kept as it came, but is no point of the day's: not drawn as one, counted or joined by a line", async () => {
    await send(batch(fixes), issued());
    // Stored unchanged, every one.
    expect(db().prepare("SELECT accuracy_m AS m, lat FROM recorder_event ORDER BY captured_at").all().map((row) => [row.m, row.lat])).toEqual(fixes.map((f) => [f.accuracyM, f.lat]));
    // The small hours' fix is day 9's (the archive's day runs from 06:00); day 10 holds the other four.
    const tenth = dayOf(db(), day(10), LATE).recorder;
    expect(tenth.points.map((p) => [p.id, p.accuracyM])).toEqual([[fixes[2].id, 15], [fixes[4].id, 8]]);
    expect(tenth.rough.map((p) => [p.id, p.place, p.accuracyM])).toEqual([[fixes[1].id, TOWER, 1414], [fixes[3].id, TOWER, 1414]]);
    expect(timeline(db(), LATE).days.map((d) => [d.day, d.recorder])).toEqual([[day(9), { points: 1, visits: 0 }], [day(10), { points: 2, visits: 0 }]]);
    expect(recorderInfo(db(), LATE)).toMatchObject({ points: 3, rough: 2, visits: 0, lastAt: Date.parse(at(day(10), "11:47:00")) });
  });

  it("does not end an open visit: only a precise fix or a visit says the phone moved on", async () => {
    // A stay at home; the precise fixes are at the market, away from it.
    const stay = { id: point(9510).id, kind: "visit", capturedAt: at(day(10), "09:20:00"), lat: HOME[0], lng: HOME[1], accuracyM: 35, arrivedAt: at(day(10), "09:10:00"), departedAt: null };
    await send(batch([stay, ...fixes]), issued());
    expect(dayOf(db(), day(10), LATE).recorder.visits.map((v) => [v.to, v.ends])).toEqual([[Date.parse(at(day(10), "10:24:00")), "next-event"]]);
  });
});
