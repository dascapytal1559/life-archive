// The map a plan's venue is looked up on (lookup.ts): the coarse area a search is bounded to (only a grid cell of where
// he was leaves the machine, with room about it); Nominatim's answer read; its requests, against a stand-in server on
// the loopback, carrying the words and the box alone with the application's User-Agent, spaced a little over a second
// (on a clock of the test's own, so the gap is held to the millisecond and nothing waits it out),
// a refusal failing as the map unreachable; its answers kept, so the same words over the same area are asked once,
// a failure not kept; and the made-up map over any testing folder, by the core's mark alone.

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type IncomingHttpHeaders } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { it as effectIt } from "@effect/vitest";
import { Fiber } from "effect";
import { TestClock } from "effect/testing";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Effect } from "life-archive/sdk/server.ts";
import { madeUpMapIn, madeUpPlace, TESTING_MARK } from "../fixtures/madeUpMap.ts";
import { PLANS_DATABASE } from "./db.ts";
import { areaOf, GAP_MS, keptSearches, KEPT_MS, LookupFailed, mapPlacesOf, nominatim, USER_AGENT, type MapPlace, type PlaceMap } from "./lookup.ts";

/** Nominatim's answer for one made-up park, as format jsonv2 with namedetails and addressdetails gives it. */
const ANSWER = [
  {
    place_id: 1, osm_type: "way", osm_id: 4242, lat: "50.5250000", lon: "10.4800000", category: "leisure", type: "park", place_rank: 24, addresstype: "park",
    name: "Sampletown Lampworks", display_name: "Sampletown Lampworks, Sample Street, Sampletown", boundingbox: ["50.5240", "50.5260", "10.4790", "10.4810"],
    namedetails: { name: "Sampletown Lampworks", "name:en": "Sampletown Lampworks", alt_name: "The Lampworks" }, address: { park: "Sampletown Lampworks", road: "Sample Street", suburb: "Sampletown" },
  },
  { osm_type: "node", osm_id: 7, lat: "not a number", lon: "10.48", boundingbox: ["1", "2", "3", "4"] },
  {
    osm_type: "way", osm_id: 9, lat: "50.52", lon: "10.47", category: "building", type: "commercial", addresstype: "building", name: "",
    boundingbox: ["50.5199", "50.5201", "10.4699", "10.4701"], address: { house_number: "12", road: "Sample Street" },
  },
];

describe("the area a search is bounded to", () => {
  it("is the 0.1-degree cell where he was, widened by a cell each side, south of the equator and west of Greenwich too", () => {
    expect(areaOf(50.5253, 10.4801)).toEqual({ key: "50.5,10.4", south: 50.4, north: 50.7, west: 10.3, east: 10.6 });
    expect(areaOf(-37.8424, 144.9469)).toEqual({ key: "-37.9,144.9", south: -38, north: -37.7, west: 144.8, east: 145.1 });
    expect(areaOf(51.4989, -0.0011)).toEqual({ key: "51.4,-0.1", south: 51.3, north: 51.6, west: -0.2, east: 0.1 });
  });
});

describe("Nominatim's answer", () => {
  it("is read to places, their names, kinds, boxes and addresses; one that cannot be read is left out", () => {
    expect(mapPlacesOf(ANSWER)).toEqual([
      { id: "way/4242", name: "Sampletown Lampworks", names: ["The Lampworks"], category: "leisure", type: "park", addressType: "park", lat: 50.525, lng: 10.48, box: { south: 50.524, north: 50.526, west: 10.479, east: 10.481 }, houseNumber: null, road: "Sample Street" },
      { id: "way/9", name: "", names: [], category: "building", type: "commercial", addressType: "building", lat: 50.52, lng: 10.47, box: { south: 50.5199, north: 50.5201, west: 10.4699, east: 10.4701 }, houseNumber: "12", road: "Sample Street" },
    ]);
    expect(() => mapPlacesOf({ error: "made up" })).toThrow(/not a list/);
  });
});

/** A stand-in Nominatim on the loopback: answers `status` with ANSWER, keeping what each request asked. */
async function standInNominatim(status = 200) {
  const asked: Array<{ url: URL; headers: IncomingHttpHeaders }> = [];
  const server = createServer((req, res) => {
    asked.push({ url: new URL(req.url!, "http://127.0.0.1"), headers: req.headers });
    res.writeHead(status, { "content-type": "application/json" }).end(status === 200 ? JSON.stringify(ANSWER) : "{}");
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  closing.push(() => new Promise<void>((resolve) => server.close(() => resolve())));
  return { base: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, asked };
}
const closing: Array<() => Promise<void>> = [];
afterEach(async () => {
  vi.restoreAllMocks();
  for (const close of closing.splice(0)) await close();
});

describe("a search of Nominatim", () => {
  effectIt.effect("asks for the words over the area alone, as the application, bounded, a little over a second between requests", () =>
    Effect.gen(function* () {
      const { base, asked } = yield* Effect.promise(() => standInNominatim());
      // Each request as it is sent, on the test's clock: the stand-in hears of one only after it has crossed the loopback.
      const sent = vi.spyOn(globalThis, "fetch");
      const map = nominatim(base);
      const area = areaOf(50.5253, 10.4801);
      // The first is sent as it is asked, the clock never moved.
      const found = yield* map.search(" Lampworks ", area);
      expect(found.map((place) => place.id)).toEqual(["way/4242", "way/9"]);
      expect(sent).toHaveBeenCalledTimes(1);
      // Two more asked at once wait their turn: one sent GAP_MS after the first and not a millisecond sooner, the
      // other GAP_MS after that one, never with it.
      const second = yield* map.search("Lampworks", area).pipe(Effect.forkChild({ startImmediately: true }));
      const third = yield* map.search("Lampworks", area).pipe(Effect.forkChild({ startImmediately: true }));
      yield* TestClock.adjust(GAP_MS - 1);
      expect(sent).toHaveBeenCalledTimes(1);
      yield* TestClock.adjust(1);
      expect(sent).toHaveBeenCalledTimes(2);
      yield* Fiber.join(second);
      yield* TestClock.adjust(GAP_MS - 1);
      expect(sent).toHaveBeenCalledTimes(2);
      yield* TestClock.adjust(1);
      yield* Fiber.join(third);
      expect(sent).toHaveBeenCalledTimes(3);
      expect(asked).toHaveLength(3);
      const first = asked[0]!;
      expect(first.url.pathname).toBe("/search");
      expect(Object.fromEntries(first.url.searchParams)).toEqual({ q: "Lampworks", format: "jsonv2", namedetails: "1", addressdetails: "1", bounded: "1", limit: "40", viewbox: "10.3,50.7,10.6,50.4" });
      expect(first.headers["user-agent"]).toBe(USER_AGENT);
      expect(map.name).toMatch(/OpenStreetMap/);
    }));

  it("fails as the map unreachable when it refuses, or is not there", async () => {
    const { base } = await standInNominatim(503);
    const refused = await Effect.runPromise(Effect.flip(nominatim(base).search("Lampworks", areaOf(50.5, 10.5))));
    expect(refused).toBeInstanceOf(LookupFailed);
    expect(refused.message).toBe("the map answered 503");
    const gone = await Effect.runPromise(Effect.flip(nominatim("http://127.0.0.1:1").search("Lampworks", areaOf(50.5, 10.5))));
    expect(gone.message).toBe("could not reach the map");
  });
});

describe("the answers kept", () => {
  /** A map that answers `places` (or fails while `failing`), counting what it is asked. */
  const counting = (places: readonly MapPlace[]) => {
    const state = { asked: 0, failing: false };
    const search = () => Effect.suspend(() => (state.asked++, state.failing ? Effect.fail(new LookupFailed({ message: "made up" })) : Effect.succeed(places)));
    const map: PlaceMap = { name: "the made-up map", search, anywhere: search };
    return { map, state };
  };
  /** The module's database, in memory, its schema up to date. */
  const database = () => {
    const db = new DatabaseSync(":memory:");
    for (const migration of PLANS_DATABASE.migrations) db.exec(migration);
    return db;
  };

  it("gives the same words over the same area again unasked while under KEPT_MS old; other words or another area are asked", async () => {
    const db = database();
    const park = madeUpPlace("way/1", "Sampletown Lampworks", { category: "leisure", type: "park", addressType: "park" }, [50.525, 10.48]);
    const { map, state } = counting([park]);
    const kept = keptSearches(db, map);
    const area = areaOf(50.525, 10.48);
    expect(await Effect.runPromise(kept.search("Lampworks", area))).toEqual([park]);
    expect(await Effect.runPromise(kept.search("  lampworks ", area))).toEqual([park]);
    expect(state.asked).toBe(1);
    await Effect.runPromise(kept.search("Lampworks", areaOf(51.5, 10.48)));
    await Effect.runPromise(kept.search("Market hall", area));
    expect(state.asked).toBe(3);
    db.prepare("UPDATE place_search SET searched_at = searched_at - ?").run(KEPT_MS);
    await Effect.runPromise(kept.search("Lampworks", area));
    expect(state.asked).toBe(4);
  });

  it("keeps no failure: asked again next time", async () => {
    const db = database();
    const { map, state } = counting([]);
    const kept = keptSearches(db, map);
    state.failing = true;
    await Effect.runPromise(Effect.flip(kept.search("Lampworks", areaOf(50.5, 10.5))));
    state.failing = false;
    expect(await Effect.runPromise(kept.search("Lampworks", areaOf(50.5, 10.5)))).toEqual([]);
    expect(state.asked).toBe(2);
  });
});

describe("the map over a testing folder", () => {
  it("is the made-up one wherever the core's testing mark is, a folder the plans fixtures never wrote into among them, and never over another", () => {
    const folder = mkdtempSync(join(tmpdir(), "life-archive-plans-mark-"));
    try {
      expect(madeUpMapIn(folder)).toBeNull();
      // A testing folder made before the plans module had fixtures: the core's mark alone, no folder of the module's.
      writeFileSync(join(folder, TESTING_MARK), "{}\n");
      expect(madeUpMapIn(folder)?.name).toBe("the made-up map");
      // A folder named so is no mark.
      rmSync(join(folder, TESTING_MARK));
      mkdirSync(join(folder, TESTING_MARK));
      expect(madeUpMapIn(folder)).toBeNull();
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });
});
