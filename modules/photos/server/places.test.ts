// The PhotoPlaces service the photos module offers (places.ts): when and where his own photographs were taken, and the
// library's own words for where, from what memory shows, facts alone; none while nothing is loaded, and never one he did not take himself or with no place;
// and whether a library can be loaded here at all.

import { Effect } from "effect";
import { describe, expect, it } from "vitest";
import { PhotoPlaces } from "../services.ts";
import { PhotoMemory, type LoadedPhoto } from "./memory.ts";
import { photoPlacesLayer, placedBetween } from "./places.ts";

const photo = (uuid: string, taken: string, more: Partial<LoadedPhoto> = {}): LoadedPhoto => ({
  uuid, taken: Date.parse(taken), zone: 660, lat: 50.5321, lon: 10.4712, kind: "photo", width: 1, height: 1, favourite: false, place: "Sampletown", camera: null, from: null, hidden: false, own: true, ...more,
});

describe("his own photographs' times and places", () => {
  it("are none while nothing is loaded", async () => {
    const memory = new PhotoMemory();
    expect(await Effect.runPromise(Effect.flatMap(Effect.service(PhotoPlaces), (service) => service.between(0, Date.now())).pipe(Effect.provide(photoPlacesLayer(memory))))).toBeNull();
  });

  it("are those taken in the span that he took and that have a place, oldest first", () => {
    const memory = new PhotoMemory();
    const photos = [
      photo("A", "2026-12-03T07:00:00Z"),
      photo("B", "2026-12-03T07:30:00Z", { own: false }),
      photo("C", "2026-12-03T07:40:00Z", { lat: null, lon: null }),
      photo("D", "2026-12-03T08:10:00Z", { place: null }),
      photo("E", "2026-12-03T10:00:00Z"),
    ];
    memory.show({ source: "made-up", loadedAt: 0, leftOut: {} as never, photos, keys: photos.map((one) => one.uuid), tiles: photos.map(() => Buffer.alloc(0)), thumbs: photos.map(() => null), colour: false });
    expect(placedBetween(memory, Date.parse("2026-12-03T06:45:00Z"), Date.parse("2026-12-03T09:00:00Z"))).toEqual([
      { taken: Date.parse("2026-12-03T07:00:00Z"), lat: 50.5321, lng: 10.4712, place: "Sampletown" },
      { taken: Date.parse("2026-12-03T08:10:00Z"), lat: 50.5321, lng: 10.4712, place: null },
    ]);
  });

  it("can be loaded on a Mac, and off one only once a library is shown (the made-up one painted)", async () => {
    const memory = new PhotoMemory();
    const canLoad = (platform: NodeJS.Platform) => Effect.runPromise(Effect.flatMap(Effect.service(PhotoPlaces), (service) => service.canLoad).pipe(Effect.provide(photoPlacesLayer(memory, platform))));
    expect(await canLoad("darwin")).toBe(true);
    expect(await canLoad("linux")).toBe(false);
    memory.show({ source: "made-up", loadedAt: 0, leftOut: {} as never, photos: [], keys: [], tiles: [], thumbs: [], colour: false });
    expect(await canLoad("linux")).toBe(true);
  });
});
