// The library's items by their original files' names (names.ts), which the module offers the other modules: found by a
// name but for its extension and its case, every item of the library and not only what the page shows, held from a
// load's facts onwards, and a turn of the service's `changes` for each load that changed them and none for one that did
// not. Over made-up items and a made-up library (testing/library.ts): nobody's photographs.

import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect, Fiber, Queue, Stream } from "effect";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Context, serve } from "life-archive/sdk/server.ts";
import { PhotoLibraryNames } from "../services.ts";
import { standInHelper } from "../testing/helper.ts";
import { appleSeconds, writeMadeUpLibrary, type MadeUpAsset } from "../testing/library.ts";
import { photosRoute } from "./http.ts";
import type { LibraryAsset } from "./library.ts";
import { loadOnce } from "./loader.ts";
import { PhotoMemory } from "./memory.ts";
import { LibraryNames, photoLibraryNamesLayer, stemOf } from "./names.ts";
import { DEFAULTS } from "./rules.ts";
import { Tickets } from "./tickets.ts";

const asset = (uuid: string, taken: string, fileName: string | null, more: Partial<LibraryAsset> = {}): LibraryAsset => ({
  uuid, taken: Date.parse(taken), zone: 540, lat: null, lon: null, kind: "photo", width: 1, height: 1, favourite: false, hidden: false, screenshot: false,
  savedBy: null, sharedWithYou: false, camera: null, place: null, edited: null, fileName, fileBytes: fileName === null ? null : 1000, ...more,
});

describe("the names", () => {
  it("are a file's name but for its extension, in any case", () => {
    expect(stemOf("IMG_0412.jpg")).toBe("IMG_0412");
    expect(stemOf(" img_0412.HEIC ")).toBe("IMG_0412");
    expect(stemOf("IMG_0412")).toBe("IMG_0412");
    expect(stemOf(".hidden")).toBe(".HIDDEN");
    expect(stemOf("a.b.png")).toBe("A.B");
  });

  it("find every item of that name, oldest first, with when it was taken, its clock and its original's size", () => {
    const names = LibraryNames.of([
      asset("B", "2026-03-17T10:20:05Z", "IMG_0412.HEIC", { fileBytes: 2_000_000 }),
      asset("A", "2021-09-20T14:15:16Z", "IMG_0412.HEIC", { zone: -180, fileBytes: 1_500_000 }),
      asset("C", "2021-09-20T14:16:00Z", "IMG_0412.MOV", { kind: "video", zone: null, fileBytes: null }),
      asset("D", "2026-03-17T11:00:00Z", null),
      asset("E", "2026-03-17T11:00:00Z", "IMG_0413.HEIC", { hidden: true, screenshot: true }),
    ]);
    expect(names.named("img_0412.jpg")).toEqual([
      { taken: Date.parse("2021-09-20T14:15:16Z"), zone: -180, bytes: 1_500_000 },
      { taken: Date.parse("2021-09-20T14:16:00Z"), zone: null, bytes: null },
      { taken: Date.parse("2026-03-17T10:20:05Z"), zone: 540, bytes: 2_000_000 },
    ]);
    // What the page leaves out is named all the same: a photo he sent an agent is his to have timed.
    expect(names.named("IMG_0413.jpg")).toHaveLength(1);
    expect(names.named("IMG_9999.jpg")).toEqual([]);
  });

  it("come to the same digest for the same names in any order, and another for any change", () => {
    const one = [asset("A", "2026-03-17T10:00:00Z", "IMG_0001.HEIC"), asset("B", "2026-03-17T11:00:00Z", "IMG_0002.HEIC")];
    expect(LibraryNames.of(one).digest).toBe(LibraryNames.of([...one].reverse()).digest);
    expect(LibraryNames.of(one).digest).not.toBe(LibraryNames.of([one[0]!]).digest);
    expect(LibraryNames.of(one).digest).not.toBe(LibraryNames.of([one[0]!, { ...one[1]!, fileBytes: 2 }]).digest);
  });
});

describe("the service", () => {
  it("answers null while no load's names are held, then each name's items; and turns `changes` once as it is run with names held and once for each change, never for the same names again", async () => {
    const memory = new PhotoMemory();
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const service = yield* PhotoLibraryNames;
          expect(yield* service.named("IMG_0001.jpg")).toBeNull();
          memory.setNames(LibraryNames.of([asset("A", "2026-03-17T10:00:00Z", "IMG_0001.HEIC")]));
          expect(yield* service.named("IMG_0001.jpg")).toEqual([{ taken: Date.parse("2026-03-17T10:00:00Z"), zone: 540, bytes: 1000 }]);
          const turns = yield* Queue.unbounded<number>();
          let count = 0;
          const watching = yield* service.changes.pipe(Stream.runForEach(() => Queue.offer(turns, ++count)), Effect.forkScoped);
          // Run with names held: a turn at once, to look with what is there.
          expect(yield* Queue.take(turns)).toBe(1);
          // The same names again (a load that found nothing new): no turn; new ones: a turn.
          memory.setNames(LibraryNames.of([asset("A", "2026-03-17T10:00:00Z", "IMG_0001.HEIC")]));
          memory.setNames(LibraryNames.of([asset("A", "2026-03-17T10:00:00Z", "IMG_0001.HEIC"), asset("B", "2026-03-17T10:05:00Z", "IMG_0002.HEIC")]));
          expect(yield* Queue.take(turns)).toBe(2);
          expect(yield* Queue.size(turns)).toBe(0);
          yield* Fiber.interrupt(watching);
        }),
      ).pipe(Effect.provide(photoLibraryNamesLayer(memory))),
    );
  });
});

describe("a load", () => {
  const ASSETS: MadeUpAsset[] = [
    { uuid: "D1000000-0000-4000-8000-000000000001", created: appleSeconds("2026-03-17T10:20:05Z"), zoneSeconds: 32400, fileName: "IMG_0412.HEIC", fileBytes: 2_000_000 },
    { uuid: "D2000000-0000-4000-8000-000000000002", created: appleSeconds("2026-03-17T11:00:00Z"), savedBy: "net.whatsapp.WhatsApp", fileName: "IMG_0413.JPG", fileBytes: 200_000 },
  ];
  let root: string, library: string, server: Server;
  const memory = new PhotoMemory();
  const tickets = new Tickets();

  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), "photos-names-test-"));
    library = join(root, "Made-up.photoslibrary");
    await mkdir(join(root, "runs"));
    await writeMadeUpLibrary(library, ASSETS);
    server = createServer(serve(Context.empty(), photosRoute(memory, tickets, { record: () => {} }, async () => { throw new Error("no photo at full size here"); })));
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  });

  afterAll(async () => {
    await new Promise((resolve) => server?.close(resolve));
    await rm(root, { recursive: true, force: true });
  });

  it("holds the names of every item it read, the one the rules leave out among them", async () => {
    const app = standInHelper(() => `http://127.0.0.1:${(server.address() as AddressInfo).port}`, library);
    const report = await Effect.runPromise(loadOnce({ memory, tickets, settings: () => ({ library, show: DEFAULTS, colour: false }), unready: () => null, launch: app.launch, workRoot: join(root, "runs") }));
    expect(report).toMatchObject({ seen: 2, shown: 1 });
    expect(memory.named("IMG_0412.jpg")).toEqual([{ taken: Date.parse("2026-03-17T10:20:05Z"), zone: 540, bytes: 2_000_000 }]);
    expect(memory.named("IMG_0413.jpg")).toEqual([{ taken: Date.parse("2026-03-17T11:00:00Z"), zone: null, bytes: 200_000 }]);
  });
});
