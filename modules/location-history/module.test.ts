// The location history on made-up data alone (fixtures/timeline.ts: two exports of ten days around a made-up town),
// through the real paths: the connector's reader, the host's import of it in one transaction, the module's writer, the
// reads the page asks for and its route. The first acceptance pass of the reviewed map's module: a repeated import, an
// overlapping and truncated export (and an older one imported after a newer), the time zone and the archive's 06:00,
// a trip with no path point, a gap of over four days, a trip with an uncertain mode and one too long to be one trip,
// and a file that is not the export, refused without a value said and with nothing kept.

import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Context, Effect } from "life-archive/sdk/server.ts";
import { serve, setClock, testingLifeArchive, validateEvent, type TestingLifeArchive } from "life-archive/sdk/testing.ts";
import { readExport, TimelineFormatError } from "./connectors/google-timeline-export/parse.ts";
import { LOCATION_KINDS } from "./events.ts";
import { exportText, newerExport, olderExport } from "./fixtures/timeline.ts";
import locationModule from "./module.ts";
import { LocalMaps } from "./services.ts";
import { daysArrived } from "./server/arrivals.ts";
import { locationRoute } from "./server/http.ts";
import { dayOf, gapsBetween, timeline, tripLabel, visitLabel } from "./server/timeline.ts";
import { dayUrl, LOCATION_HISTORY, MAP_API, TIMELINE_API, type DayAnswer, type TimelineAnswer, type TripEntry, type VisitEntry } from "./wire.ts";

const FIRST = "2026-03-02";
const day = (n: number) => {
  const date = new Date(`${FIRST}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + n);
  return date.toISOString().slice(0, 10);
};
const HASH = "a".repeat(64);
const HOUR = 60 * 60 * 1000;

let root: string;
let life: TestingLifeArchive;

beforeEach(async () => {
  setClock({ timeZone: "Australia/Melbourne", locale: "en-AU" });
  root = await mkdtemp(join(tmpdir(), `${LOCATION_HISTORY}-`));
  life = await testingLifeArchive(root, locationModule);
  await mkdir(join(root, "connectors"), { recursive: true });
  await writeFile(join(root, "connectors", "google-timeline-export.json"), JSON.stringify({ enabled: true }));
});

afterEach(async () => {
  life.close();
  await rm(root, { recursive: true, force: true });
});

/** Files an export as an import files it, and gives its folder. */
async function filed(entries: readonly Record<string, unknown>[], date: string, name = "Timeline.json"): Promise<string> {
  const folder = join(root, "platform-exports", "google-timeline", date);
  await mkdir(folder, { recursive: true });
  await writeFile(join(folder, name), exportText(entries));
  return folder;
}

const db = () => life.module.db!;
const counted = (table: string) => (db().prepare(`SELECT count(*) AS n FROM ${table}`).get() as { n: number }).n;

describe("the iPhone's export", () => {
  it("is read by its structure, every event it makes passing its kind's check", () => {
    const read = readExport(exportText(olderExport(FIRST)), HASH);
    expect(read.snapshot).toMatchObject({ kind: "location-snapshot", sha256: HASH, visits: 11, trips: 10, skipped: 0 });
    expect(read.records.length).toBe(read.snapshot.visits + read.snapshot.trips + read.snapshot.paths);
    for (const event of [read.snapshot, ...read.records]) expect(validateEvent(event, LOCATION_KINDS)).toEqual({ event });
    // Each record keeps its times as written, its offset with them.
    expect(read.records[0]).toMatchObject({ kind: "location-visit", start: expect.stringMatching(/\+1[01]:00$/) });
  });

  it("leaves out an entry of a kind it does not read, counting it", () => {
    const read = readExport(JSON.stringify([...olderExport(FIRST), { startTime: "2026-03-02T09:00:00+11:00", endTime: "2026-03-02T10:00:00+11:00", timelineMemory: {} }]), HASH);
    expect(read.snapshot.skipped).toBe(1);
  });

  it("refuses what is not the export, naming the entry and the field and never a value", () => {
    const bad = olderExport(FIRST);
    const visit = bad[0].visit as { topCandidate: { placeLocation: string } };
    visit.topCandidate.placeLocation = "geo:123.456789,10.5";
    const refused = () => readExport(JSON.stringify(bad), HASH);
    expect(refused).toThrow(TimelineFormatError);
    expect(refused).toThrow("entry 1's visit placeLocation is not a latitude and longitude");
    expect(() => refused()).not.toThrow(/123\.456789/);
    expect(() => readExport(JSON.stringify({ semanticSegments: [] }), HASH)).toThrow(/Android Timeline export/);
    expect(() => readExport("[]", HASH)).toThrow(/no visit, activity or path/);
  });

  it("reads a long history, its span from its first start to its last end", () => {
    const start = Date.parse("2016-01-01T00:00:00Z");
    const entries = Array.from({ length: 200_000 }, (_, n) => ({
      startTime: new Date(start + n * HOUR).toISOString(),
      endTime: new Date(start + n * HOUR + (n === 7 ? 500_000 : 1) * HOUR).toISOString(),
      visit: { topCandidate: { placeLocation: "geo:50.5,10.5" } },
    }));
    const read = readExport(JSON.stringify(entries), HASH);
    expect([read.snapshot.visits, read.snapshot.firstAt, read.snapshot.lastAt]).toEqual([200_000, start, start + 500_007 * HOUR]);
  });
});

describe("its imports", () => {
  it("keep an export once, however often the same file is imported", async () => {
    const folder = await filed(olderExport(FIRST), day(8));
    const first = await life.archive.importHistory("google-timeline-export", folder);
    expect(first.counts.events).toMatchObject({ export: { added: 1, unchanged: 0 }, visit: { added: 11 }, trip: { added: 10 } });
    const rows = { visits: counted("visit"), trips: counted("trip"), points: counted("point") };
    const again = await life.archive.importHistory("google-timeline-export", folder);
    expect(again.counts.events).toMatchObject({ export: { added: 0, unchanged: 1 }, visit: { added: 0, unchanged: 11 } });
    expect({ visits: counted("visit"), trips: counted("trip"), points: counted("point") }).toEqual(rows);
    expect(counted("snapshot")).toBe(1);
  });

  it("read each day from one export: an overlapping, truncated newer one neither counts a day twice nor loses the older days", async () => {
    await life.archive.importHistory("google-timeline-export", await filed(olderExport(FIRST), day(8)));
    const since = { at: Date.now(), snapshot: (db().prepare("SELECT max(id) AS id FROM snapshot").get() as { id: number }).id };
    await life.archive.importHistory("google-timeline-export", await filed(newerExport(FIRST), day(10)));
    // What came with it, for the plans checked again: the days the older did not hold whole, never all its history.
    expect(daysArrived(db(), since)).toEqual([8, 9].map(day));
    const read = timeline(db(), Date.now());
    expect(read.days.map((d) => d.day)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map(day));
    const [older, newer] = [...read.snapshots].sort((a, b) => a.id - b.id);
    // Days 0 to 2 only the older reaches; 3 to 9 the newer, which reaches later.
    expect(read.days.map((d) => d.snapshot)).toEqual([older.id, older.id, older.id, ...Array(7).fill(newer.id)]);
    expect([older.days, newer.days]).toEqual([3, 7]);
    // Day 7 is in both: counted once, as the newer has it (its afternoon visit revised from Work to an unknown place).
    const seventh = dayOf(db(), day(7), Date.now());
    expect(seventh.entries.filter((e) => e.kind === "visit").map((e) => e.label)).toEqual(["Home", "Unknown place", "Home"]);
    for (const d of read.days) {
      const held = dayOf(db(), d.day, Date.now());
      expect([d.visits, d.trips, d.points]).toEqual([held.entries.filter((e) => e.kind === "visit").length, held.entries.filter((e) => e.kind === "trip").length, held.points.length]);
    }
    // Day 1, which only the older export reaches, is kept whole.
    expect(dayOf(db(), day(1), Date.now()).entries.length).toBeGreaterThan(5);
  });

  it("keep the newer export's days when an older one is imported after it", async () => {
    await life.archive.importHistory("google-timeline-export", await filed(newerExport(FIRST), day(10)));
    await life.archive.importHistory("google-timeline-export", await filed(olderExport(FIRST), day(8)));
    const read = timeline(db(), Date.now());
    const newer = read.snapshots.find((s) => s.lastAt === Math.max(...read.snapshots.map((x) => x.lastAt)))!;
    expect(read.days.slice(3).every((d) => d.snapshot === newer.id)).toBe(true);
    expect(dayOf(db(), day(7), Date.now()).entries.some((e) => e.kind === "visit" && e.label === "Work")).toBe(false);
  });

  it("refuse a file that is not the export whole, keeping nothing of it", async () => {
    const bad = olderExport(FIRST);
    (bad.at(-1) as { endTime: string }).endTime = "yesterday";
    const folder = await filed(bad, day(8));
    await expect(life.archive.importHistory("google-timeline-export", folder)).rejects.toThrow(/entry \d+'s endTime is not a timestamp with its offset/);
    expect([counted("snapshot"), counted("visit"), counted("trip"), counted("point")]).toEqual([0, 0, 0, 0]);
  });
});

it("count each visit and trip once in the totals, though one across 06:00 is on both its days", async () => {
  const read = readExport(exportText(olderExport(FIRST)), HASH);
  await life.archive.importHistory("google-timeline-export", await filed(olderExport(FIRST), day(8)));
  const { totals } = timeline(db(), Date.now());
  expect([totals.visits, totals.trips, totals.points]).toEqual([read.snapshot.visits, read.snapshot.trips, read.snapshot.points]);
});

describe("the days, as the page reads them", () => {
  beforeEach(async () => {
    await life.archive.importHistory("google-timeline-export", await filed(olderExport(FIRST), day(8)));
    await life.archive.importHistory("google-timeline-export", await filed(newerExport(FIRST), day(10)));
  });

  it("run from 06:00 to 06:00 in the archive's zone: a stay and a trip across 06:00 are on both days, the small hours the day before's", () => {
    const zero = dayOf(db(), day(0), Date.now());
    const one = dayOf(db(), day(1), Date.now());
    expect(new Date(one.start).toISOString()).toBe(`${day(0)}T19:00:00.000Z`); // 06:00 in Melbourne, summer time
    const home = (d: DayAnswer) => d.entries.find((e) => e.kind === "visit" && e.label === "Home" && e.start < d.end && e.end > d.start && e.end - e.start > 10 * HOUR);
    expect(home(zero)?.id).toBe(home(one)?.id);
    // Day 2's 05:40 drive is day 1's last trip, and day 2's first, begun "Earlier".
    const two = dayOf(db(), day(2), Date.now());
    const drive = one.entries.filter((e) => e.kind === "trip").at(-1) as TripEntry;
    expect(drive.id).toBe(two.entries[0].id);
    expect(drive.start).toBeLessThan(two.start);
    expect(drive.path.length).toBeGreaterThan(0);
    // Its points before 06:00 are day 1's, those after day 2's.
    expect(one.points.filter(([at]) => at >= drive.start).length + two.points.filter(([at]) => at < drive.end).length).toBe(drive.path.length);
  });

  it("show a trip with no path point, one whose mode Google is unsure of, and one too long to be one trip", () => {
    const one = dayOf(db(), day(1), Date.now());
    const tram = one.entries.find((e) => e.kind === "trip" && e.mode === "in tram") as TripEntry;
    expect([tram.label, tram.path, tram.modeUncertain]).toEqual(["Tram", [], false]);
    const ride = one.entries.find((e) => e.kind === "trip" && e.mode === "cycling") as TripEntry;
    expect([ride.label, ride.modeUncertain, ride.modeProbability]).toEqual(["Cycling", true, 0.341234]);
    const night = dayOf(db(), day(2), Date.now()).entries.find((e) => e.kind === "trip" && e.long) as TripEntry;
    expect([night.label, night.modeUncertain, night.end - night.start]).toEqual(["Passenger vehicle", true, 6.5 * HOUR]);
  });

  it("name home and work by those words, and keep a gap of over four days with no path point", () => {
    const visits = dayOf(db(), day(0), Date.now()).entries.filter((e): e is VisitEntry => e.kind === "visit");
    expect(visits.map((v) => [v.label, v.labelled])).toEqual([["Home", true], ["Work", true], ["Market hall", false], ["Home", true]]);
    // The export's home and work places come with the day, each once, for the page to name a trip's end by.
    const named = dayOf(db(), day(0), Date.now()).named;
    expect(named.map((n) => n.label).sort()).toEqual(["Home", "Work"]);
    for (const v of visits.filter((one) => one.labelled)) expect(named.some((n) => n.label === v.label && Math.abs(n.place[0] - v.place[0]) < 1e-4 && Math.abs(n.place[1] - v.place[1]) < 1e-4)).toBe(true);
    const gaps = timeline(db(), Date.now()).gaps;
    expect(gaps.length).toBe(1);
    expect(gaps[0].to - gaps[0].from).toBeGreaterThan(4 * 24 * HOUR);
  });
});

describe("the words and the gaps", () => {
  it("call a trip by Google's mode, and a visit Home, Work, its name or an unknown place", () => {
    expect(["in passenger vehicle", "walking", "in tram", "UNKNOWN_ACTIVITY_TYPE", null].map(tripLabel)).toEqual(["Passenger vehicle", "Walking", "Tram", "Travel", "Travel"]);
    expect([visitLabel("Home", null), visitLabel("Inferred Work", "x"), visitLabel("Unknown", null), visitLabel("Searched Address", "A hall")]).toEqual([
      { label: "Home", labelled: true }, { label: "Work", labelled: true }, { label: "Unknown place", labelled: false }, { label: "A hall", labelled: false },
    ]);
  });

  it("count a gap between stretches, never inside one, and one stretch's overlap with another as none", () => {
    expect(gapsBetween([{ path: 1, at: 0 }, { path: 1, at: 100 }, { path: 2, at: 50 }, { path: 2, at: 150 }, { path: 3, at: 400 }])).toEqual([{ from: 150, to: 400 }]);
  });
});

describe("its route", () => {
  const offered = {
    regions: Effect.succeed([{ region: "sample-city", bbox: [10, 50, 11, 51] as [number, number, number, number], maxZoom: 15 }]),
    tile: (region: string) => Effect.succeed(region === "sample-city" ? new Uint8Array([1, 2, 3]) : null),
    glyphs: () => Effect.succeed(null),
  };
  const handler = (maps: boolean) => serve((maps ? Context.make(LocalMaps, offered) : Context.empty()) as Context.Context<never>, locationRoute(db()));

  async function get(maps: boolean, path: string, headers: Record<string, string> = {}): Promise<Response> {
    const { createServer } = await import("node:http");
    const server = createServer(handler(maps));
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    const { port } = server.address() as { port: number };
    try {
      return await fetch(`http://127.0.0.1:${port}${path}`, { headers });
    } finally {
      server.close();
    }
  }

  beforeEach(async () => {
    await life.archive.importHistory("google-timeline-export", await filed(olderExport(FIRST), day(8)));
  });

  it("answers the days with the maps the exercise module keeps, and none while it is off", async () => {
    const withMaps = (await (await get(true, TIMELINE_API)).json()) as TimelineAnswer;
    expect(withMaps.maps).toEqual([{ region: "sample-city", bbox: [10, 50, 11, 51], maxZoom: 15 }]);
    expect(withMaps.days.length).toBe(8);
    expect(((await (await get(false, TIMELINE_API)).json()) as TimelineAnswer).maps).toBeNull();
  });

  it("answers a day, and refuses what is no day", async () => {
    expect(((await (await get(false, dayUrl(day(1)))).json()) as DayAnswer).entries.length).toBeGreaterThan(5);
    expect((await get(false, `${TIMELINE_API}/yesterday`)).status).toBe(400);
    expect((await get(false, `${TIMELINE_API}/%E0%A4%A`)).status).toBe(400);
    expect((await get(true, `${MAP_API}/%E0%A4%A/14/8000/5000.mvt`)).status).toBe(400);
    expect((await get(true, `${MAP_API}/fonts/%E0%A4%A/0-255.pbf`)).status).toBe(400);
  });

  it("serves a map's tiles from the maps kept here, and none while the exercise module is off", async () => {
    const tile = await get(true, `${MAP_API}/sample-city/14/8000/5000.mvt`);
    expect([tile.status, [...new Uint8Array(await tile.arrayBuffer())]]).toEqual([200, [1, 2, 3]]);
    expect((await get(true, `${MAP_API}/elsewhere/14/8000/5000.mvt`)).status).toBe(204);
    expect((await get(false, `${MAP_API}/sample-city/14/8000/5000.mvt`)).status).toBe(404);
  });

  it("answers only the archive's own page", async () => {
    expect((await get(false, TIMELINE_API, { "sec-fetch-site": "cross-site" })).status).toBe(403);
  });
});

it("names everything another module could meet by its own id", async () => {
  expect(JSON.parse(await readFile(new URL("package.json", import.meta.url), "utf8")).name).toBe(`life-archive-${LOCATION_HISTORY}`);
  expect(locationModule.database?.file).toBe(`${LOCATION_HISTORY}.sqlite`);
  expect(Object.keys(LOCATION_KINDS).every((kind) => kind.startsWith("location-"))).toBe(true);
});
