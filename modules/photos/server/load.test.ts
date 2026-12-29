// The archive's own load (loader.ts) and its schedule (autoload.ts), over a made-up library (testing/library.ts) with
// a stand-in for the module's Mac app (testing/helper.ts), which speaks to the server as the app does: a load's
// conversation on its ticket, a second load reading only what is new or edited and keeping the rest's pictures (one
// library in memory, never two), what is shown staying shown while a load runs, why a load failed in words, macOS asking
// its owner, the app never claiming its order or stopping halfway, the schedule's states for the page, and no photo of
// his Hidden album or Recently Deleted ever answered to the day reconcile (pictures.ts).

import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Context, Effect, Fiber, serve } from "life-archive/sdk/server.ts";
import { showMadeUpWithDay } from "../fixtures/madeUpDay.ts";
import { standInHelper, type StandInOptions } from "../testing/helper.ts";
import { appleSeconds, writeMadeUpLibrary, type MadeUpAsset } from "../testing/library.ts";
import { photosAgents } from "./agents.ts";
import { autoload } from "./autoload.ts";
import { photosRoute } from "./http.ts";
import { keptOut, loadOnce, reportLine, WAITS, type LoadDeps } from "./loader.ts";
import { PhotoMemory } from "./memory.ts";
import { photoPicturesLayer, SMALL_READ } from "./pictures.ts";
import { placedBetween } from "./places.ts";
import { PhotoPictures } from "../services.ts";
import { DEFAULTS } from "./rules.ts";
import { Tickets } from "./tickets.ts";

const FIRST: MadeUpAsset[] = [
  { uuid: "C1000000-0000-4000-8000-000000000001", created: appleSeconds("2023-01-01T00:00:00Z"), place: "Hobart" },
  { uuid: "C2000000-0000-4000-8000-000000000002", created: appleSeconds("2023-02-01T00:00:00Z") },
  { uuid: "C3000000-0000-4000-8000-000000000003", created: appleSeconds("2023-03-01T00:00:00Z") },
  { uuid: "C4000000-0000-4000-8000-000000000004", created: appleSeconds("2023-04-01T00:00:00Z"), savedBy: "com.facebook.Messenger" },
];

let work: string, library: string, root: string, server: Server;
const memory = new PhotoMemory();
const tickets = new Tickets();
const trail: unknown[] = [];
const base = () => `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

/** What a load is run with here: the made-up library, a stand-in for the app, and quick waits. */
function deps(app: StandInOptions | ((ticket: string) => Promise<void>) = {}, more: Partial<LoadDeps> = {}): LoadDeps & { runs: Promise<string>[] } {
  const stand = typeof app === "function" ? { launch: app, runs: [] } : standInHelper(base, library, app);
  return { memory, tickets, settings: () => ({ library, show: DEFAULTS, colour: true }), unready: () => null, launch: stand.launch, workRoot: root, runs: stand.runs, ...more };
}

const failed = async (effect: ReturnType<typeof loadOnce>) => {
  const outcome = await Effect.runPromise(Effect.result(effect));
  if (outcome._tag === "Success") throw new Error("the load did not fail");
  return outcome.failure;
};
const failure = async (effect: ReturnType<typeof loadOnce>) => (await failed(effect)).message;

/** A launch that fails its first `times` tries (a failure for a while only), then launches the stand-in for the app. */
function launcherBusy(times: number, then = deps().launch) {
  let tries = 0;
  return { tries: () => tries, launch: async (ticket: string) => { if (++tries <= times) throw new Error("the launcher is busy"); return then(ticket); } };
}

beforeAll(async () => {
  work = await mkdtemp(join(tmpdir(), "photos-load-test-"));
  library = join(work, "Made-up.photoslibrary");
  root = join(work, "runs");
  await mkdir(root);
  await writeMadeUpLibrary(library, FIRST);
  const route = photosRoute(memory, tickets, { record: (read) => { trail.push(read); } }, async () => { throw new Error("no photo at full size here"); });
  server = createServer(serve(Context.empty(), route));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
});

afterAll(async () => {
  await new Promise((resolve) => server?.close(resolve));
  await rm(work, { recursive: true, force: true });
});

describe("a load and the next", () => {
  it("loads what the rules show", async () => {
    const run = deps();
    const report = await Effect.runPromise(loadOnce(run));
    expect(report).toMatchObject({ seen: 4, shown: 3, loaded: 3, read: 3, kept: 0, changed: true, leftOut: { savedByChat: 1 } });
    expect(await Promise.all(run.runs)).toEqual(["done"]);
    expect(reportLine(report)).toMatch(/^loaded 3 of the library's 4 items in \d+\.\d s \(3 small pictures read, 0 kept, 1 left out\)$/);
    expect(await readdir(root)).toEqual([]);
  });

  it("changes nothing when the library has not changed: it reads no picture, and the page keeps its photos and their version", async () => {
    const before = memory.loaded()!;
    const run = deps();
    const report = await Effect.runPromise(loadOnce(run));
    expect(report).toMatchObject({ loaded: 3, read: 0, kept: 3, changed: false });
    expect(reportLine(report)).toMatch(/^unchanged: 3 of/);
    expect(memory.loaded()).toBe(before);
    expect(await Promise.all(run.runs)).toEqual(["done"]);
  });

  it("reads only what is new or edited, keeps the very pictures of the rest, and shows what was shown until it ends", async () => {
    const before = memory.loaded()!;
    const keptThumb = before.thumbs[1]!, keptTile = before.tiles[1]!;
    // A photo added, and the first one edited in Photos since.
    await writeMadeUpLibrary(library, [{ ...FIRST[0]!, edited: 720000000 }, ...FIRST.slice(1), { uuid: "C5000000-0000-4000-8000-000000000005", created: appleSeconds("2023-05-01T00:00:00Z") }]);
    const seen: Array<{ version: string; loading: unknown }> = [];
    const run = deps({ beforeBatch: async () => { seen.push({ version: memory.loaded()!.version, loading: memory.index().loading }); } });
    const report = await Effect.runPromise(loadOnce(run));
    expect(report).toMatchObject({ seen: 5, shown: 4, loaded: 4, read: 2, kept: 2, changed: true });
    // Meanwhile the page had what it had, and the load said how far it was with what it read.
    expect(seen).toEqual([{ version: before.version, loading: { done: 0, total: 2 } }]);
    const after = memory.loaded()!;
    expect(after.version).not.toBe(before.version);
    expect(after.photos.map((photo) => photo.uuid.slice(0, 2))).toEqual(["C1", "C2", "C3", "C5"]);
    // The photo neither new nor edited is the same picture in memory, not a copy of it.
    expect(after.thumbs[1]).toBe(keptThumb);
    expect(after.tiles[1]).toBe(keptTile);
    expect(after.thumbs[0]).not.toBe(before.thumbs[0]);
    expect(memory.index().loading).toBeNull();
  });

  it("is no read of anyone's content: nothing goes into the trail", () => {
    expect(trail).toEqual([]);
  });
});

describe("a load that cannot be made", () => {
  it("says why, as the app said it, and keeps what is shown", async () => {
    const before = memory.loaded();
    expect(await failed(loadOnce(deps({ photos: "refused" })))).toMatchObject({ message: "Photos is refused for Life Archive Photos", lasting: true });
    expect(memory.loaded()).toBe(before);
    expect(await readdir(root)).toEqual([]);
  });

  it("says that macOS is asking its owner while it waits for the answer, and goes on loading once it is given", async () => {
    let during = "";
    const run = deps({ photos: "asked", afterAsking: async () => { during = memory.loadStatus().state; } });
    memory.setStatus({ state: "loading" });
    await Effect.runPromise(loadOnce(run));
    expect(await Promise.all(run.runs)).toEqual(["done"]);
    expect(during).toBe("asking");
    expect(memory.loadStatus().state).toBe("loading");
  });

  it("launches no app that is not ready, saying what to do", async () => {
    let launched = 0;
    const why = "the app is not built yet: run `npm run module -- photos helper` on the Mac";
    expect(await failed(loadOnce(deps(async () => { launched++; }, { unready: () => why })))).toMatchObject({ message: why, lasting: true });
    expect(launched).toBe(0);
  });

  it("calls lasting only a failure its owner's hand puts right: Photos keeping the app out, never the app failing for a while", async () => {
    // The app's words (helper/main.swift's refusal, and its question left unanswered).
    for (const word of ["refused", "restricted on this Mac", "allowed for some photos", "not asked yet"]) {
      expect(keptOut(`Photos is ${word} for Life Archive Photos: in System Settings, open Privacy & Security, then Photos, and allow Life Archive Photos`)).toBe(true);
    }
    expect(keptOut("macOS asked whether Life Archive Photos may read Photos, and nobody answered: click Allow when it asks again")).toBe(true);
    for (const why of ["the library could not be copied: no room left", "Photos has no photo with that id any more", "Life Archive Photos could not load the photos, and did not say why"]) expect(keptOut(why)).toBe(false);
    const busy = await failed(loadOnce(deps(async () => { throw new Error("the launcher is busy"); })));
    expect(busy.message).toBe("Life Archive Photos could not be launched: the launcher is busy");
    expect(busy.lasting).toBeFalsy();
  });

  it("lets go of a load whose app never asks for its order, saying to rebuild it, and its folder with it", async () => {
    const message = await failure(loadOnce(deps(async () => {}, { waits: { ...WAITS, first: 30 } })));
    expect(message).toMatch(/did not ask for its order.*npm run module -- photos helper/);
    expect(await readdir(root)).toEqual([]);
  });

  it("launches no app on a library setting it would refuse, saying what to give", async () => {
    let launched = 0;
    const launch = async () => { launched++; };
    for (const [named, why] of [["Pictures/Made-up.photoslibrary", /not a whole path/], [join(work, "Made-up"), /not a Photos library.*\.photoslibrary/]] as const) {
      expect(await failure(loadOnce(deps(launch, { settings: () => ({ library: named, show: DEFAULTS, colour: true }) })))).toMatch(why);
    }
    expect(launched).toBe(0);
    expect(await readdir(root)).toEqual([]);
  });

  it("lets go of a load whose launch never finishes, saying so, and its folder with it", async () => {
    const message = await failure(loadOnce(deps(() => new Promise<void>(() => {}), { waits: { ...WAITS, launch: 30 } })));
    expect(message).toMatch(/could not be launched: macOS's launcher did not finish within/);
    expect(await readdir(root)).toEqual([]);
    expect(memory.index().loading).toBeNull();
  });

  it("lets go of a load whose app stops halfway, and the app is told the load has ended", async () => {
    const run = deps({ beforeBatch: () => new Promise((resolve) => setTimeout(resolve, 150)) }, { waits: { ...WAITS, step: 30 } });
    await writeMadeUpLibrary(library, [...FIRST, { uuid: "C6000000-0000-4000-8000-000000000006", created: appleSeconds("2023-06-01T00:00:00Z") }]);
    expect(await failure(loadOnce(run))).toMatch(/stopped answering in the middle of the load/);
    // When the app comes back with its batch, nothing waits on its ticket any more.
    expect(await Promise.all(run.runs)).toEqual(["ended 404"]);
    expect(await readdir(root)).toEqual([]);
    expect(memory.index().loading).toBeNull();
  });

  it("removes the folders a killed server left, as a load starts, and no folder of a process still running or not its own", async () => {
    const gone = spawnSync(process.execPath, ["-e", "process.stdout.write(String(process.pid))"], { encoding: "utf8" }).stdout.trim();
    const kept = await mkdtemp(join(root, "kept-"));
    const made = async (name: string) => {
      const folder = join(root, name);
      await mkdir(folder);
      await writeFile(join(folder, "Photos.sqlite"), "a copy of the database");
    };
    await made(`life-archive-photos-${gone}-Ab12Cd`);
    await made(`life-archive-photos-${process.pid}-Ef34Gh`);
    await mkdir(join(root, "photos-other"));
    await Effect.runPromise(loadOnce(deps()));
    expect((await readdir(root)).sort()).toEqual([`life-archive-photos-${process.pid}-Ef34Gh`, "photos-other", kept.slice(root.length + 1)].sort());
    for (const left of await readdir(root)) await rm(join(root, left), { recursive: true });
  });
});

describe("his Hidden album", () => {
  it("is loaded only when his settings show hidden photos, and then each such photo is marked hidden, for the agents' door to refuse", async () => {
    const own = join(work, "Hidden.photoslibrary");
    await writeMadeUpLibrary(own, [
      { uuid: "CA000000-0000-4000-8000-00000000000A", created: appleSeconds("2023-10-01T00:00:00Z") },
      { uuid: "CB000000-0000-4000-8000-00000000000B", created: appleSeconds("2023-11-01T00:00:00Z"), hidden: true },
    ]);
    for (const hidden of [false, true]) {
      const shown = new PhotoMemory();
      const stand = standInHelper(base, own);
      await Effect.runPromise(loadOnce({ ...deps(), memory: shown, settings: () => ({ library: own, show: { ...DEFAULTS, hidden }, colour: true }), launch: stand.launch }));
      expect(await Promise.all(stand.runs)).toEqual(["done"]);
      expect(shown.loaded()!.photos.map((photo) => [photo.uuid.slice(0, 2), photo.hidden]), `hidden shown: ${hidden}`).toEqual(hidden ? [["CA", false], ["CB", true]] : [["CA", false]]);
      expect(shown.index().hidden).toEqual(hidden ? [0, 1] : [0]);
    }
  });

  it("never reaches the day reconcile: PhotoPictures answers no Hidden photo nor one in Recently Deleted, by its facts or its picture", async () => {
    const own = join(work, "Kept.photoslibrary");
    const [seen, hiddenOne, deleted] = ["CC000000-0000-4000-8000-00000000000C", "CD000000-0000-4000-8000-00000000000D", "CE000000-0000-4000-8000-00000000000E"];
    await writeMadeUpLibrary(own, [
      { uuid: seen, created: appleSeconds("2023-12-01T00:00:00Z") },
      { uuid: hiddenOne, created: appleSeconds("2023-12-01T01:00:00Z"), hidden: true },
      { uuid: deleted, created: appleSeconds("2023-12-01T02:00:00Z"), trashed: true },
    ]);
    const shown = new PhotoMemory();
    const stand = standInHelper(base, own);
    await Effect.runPromise(loadOnce({ ...deps(), memory: shown, settings: () => ({ library: own, show: { ...DEFAULTS, hidden: true }, colour: true }), launch: stand.launch }));
    expect(await Promise.all(stand.runs)).toEqual(["done"]);
    const reads: unknown[] = [];
    const pictures = Effect.runSync(PhotoPictures.pipe(Effect.provide(photoPicturesLayer(shown, { record: (read) => void reads.push(read) }))));
    expect((await Effect.runPromise(pictures.between(0, Date.parse("2030-01-01T00:00:00Z"))))!.map((photo) => photo.id)).toEqual([seen]);
    expect([...(await Effect.runPromise(pictures.pictures([seen, hiddenOne, deleted], "a-made-up-reader"))).keys()]).toEqual([seen]);
    expect([...(await Effect.runPromise(pictures.pictures([hiddenOne, deleted], "a-made-up-reader"))).keys()]).toEqual([]);
    expect(reads).toEqual([{ surface: "job", reader: "a-made-up-reader", what: SMALL_READ, scope: { pictures: 1 } }]);
  });
});

describe("whether a library can ever be loaded here, as the day reconcile asks", () => {
  const canLoad = (memory: PhotoMemory, platform: NodeJS.Platform) =>
    Effect.runSync(PhotoPictures.pipe(Effect.flatMap((pictures) => pictures.canLoad), Effect.provide(photoPicturesLayer(memory, { record: () => undefined }, platform))));

  it("is no off a Mac, which has no Photos to read, and yes on a Mac before its first load", () => {
    expect(canLoad(new PhotoMemory(), "linux")).toBe(false);
    expect(canLoad(new PhotoMemory(), "darwin")).toBe(true);
  });

  it("is yes off a Mac with the made-up library painted", () => {
    const painted = new PhotoMemory();
    showMadeUpWithDay(painted, 40, false);
    expect(canLoad(painted, "linux")).toBe(true);
  });
});

describe("photos the app cannot read", () => {
  it("never asks the app for one PhotoKit cannot be asked for, and counts a picture handed over unreadable once, apart from those with none", async () => {
    const own = join(work, "Odd.photoslibrary");
    const odd = "c7000000-0000-4000-8000-000000000007";
    await writeMadeUpLibrary(own, [
      { uuid: "C8000000-0000-4000-8000-000000000008", created: appleSeconds("2023-08-01T00:00:00Z") },
      { uuid: "C9000000-0000-4000-8000-000000000009", created: appleSeconds("2023-09-01T00:00:00Z") },
      { uuid: odd, created: appleSeconds("2023-07-01T00:00:00Z") },
    ]);
    const stand = standInHelper(base, own, { unreadable: (id) => id.startsWith("C9") });
    const report = await Effect.runPromise(loadOnce({ ...deps(), memory: new PhotoMemory(), settings: () => ({ library: own, show: DEFAULTS, colour: true }), launch: stand.launch }));
    expect(await Promise.all(stand.runs)).toEqual(["done"]);
    expect(stand.asked.flat().map((id) => id.slice(0, 2))).toEqual(["C8", "C9"]);
    expect(report).toMatchObject({ seen: 3, shown: 3, loaded: 1, read: 1, failed: 1, leftOut: { noThumbnail: 1 } });
    expect(reportLine(report)).toMatch(/\(1 small pictures read, 0 kept, 1 left out, 1 unreadable\)$/);
  });
});

describe("the schedule", () => {
  it("off a Mac, says there is no Photos to read and tries nothing", async () => {
    const own = new PhotoMemory();
    let launched = 0;
    await Effect.runPromise(autoload({ ...deps(async () => { launched++; }), memory: own, log: () => {}, platform: "linux" }));
    expect(own.loadStatus()).toMatchObject({ state: "failed", nextAt: null, error: expect.stringMatching(/not running on a Mac/) });
    expect(launched).toBe(0);
  });

  it("loads as it starts, tries again soon after a failure for a while only, and every so often after a load that ended well, saying each in the log once", async () => {
    const own = new PhotoMemory(), lines: string[] = [];
    const { launch } = launcherBusy(2);
    const fiber = Effect.runFork(autoload({ ...deps(), memory: own, launch, log: (line) => lines.push(line), platform: "darwin", retryMs: 20, refreshMs: 60_000 }));
    try {
      await expect.poll(() => own.loadStatus().state, { timeout: 5000 }).toBe("loaded");
      const status = own.loadStatus();
      expect(status.error).toBeNull();
      expect(status.nextAt! - status.endedAt!).toBe(60_000);
      expect(status.seconds).toBeGreaterThanOrEqual(0);
      expect(own.loaded()!.photos.length).toBeGreaterThan(0);
      // Two failures alike are one line; the load after them is another.
      expect(lines).toEqual(["load failed: Life Archive Photos could not be launched: the launcher is busy", expect.stringMatching(/^loaded \d+ of the library's/)]);
    } finally {
      await Effect.runPromise(Fiber.interrupt(fiber));
    }
    expect(await readdir(root)).toEqual([]);
  });

  it("says no failure while the load after one is under way", async () => {
    const own = new PhotoMemory();
    const busy = launcherBusy(1, async () => {});
    const fiber = Effect.runFork(autoload({ ...deps(busy.launch), memory: own, log: () => {}, platform: "darwin", retryMs: 20 }));
    try {
      await expect.poll(() => busy.tries(), { timeout: 5000 }).toBe(2);
      expect(own.loadStatus()).toMatchObject({ state: "loading", error: null, nextAt: null });
      expect(own.loadStatus().endedAt).not.toBeNull();
    } finally {
      await Effect.runPromise(Fiber.interrupt(fiber));
    }
  });

  it("while it waits to try again after a failure for a while only, says the failure and the soon try", async () => {
    const own = new PhotoMemory();
    const busy = launcherBusy(Infinity);
    const fiber = Effect.runFork(autoload({ ...deps(busy.launch), memory: own, log: () => {}, platform: "darwin", retryMs: 60_000, refreshMs: 900_000 }));
    try {
      await expect.poll(() => own.loadStatus().state, { timeout: 5000 }).toBe("failed");
      const status = own.loadStatus();
      expect(status.error).toBe("Life Archive Photos could not be launched: the launcher is busy");
      expect(status.nextAt! - status.endedAt!).toBe(60_000);
      expect(own.index().source).toBe("none");
    } finally {
      await Effect.runPromise(Fiber.interrupt(fiber));
    }
  });

  it("after a failure for a lasting cause, waits the normal while, launching nothing and asking nothing meanwhile", async () => {
    for (const lasting of [{ unready: () => "the app is not built" }, {}] as const) {
      const own = new PhotoMemory();
      // Photos refusing the app (the stand-in's "refused"), or the app not built, which launches nothing.
      const run = deps({ photos: "refused" }, lasting);
      const fiber = Effect.runFork(autoload({ ...run, memory: own, log: () => {}, platform: "darwin", retryMs: 20, refreshMs: 60_000 }));
      try {
        await expect.poll(() => own.loadStatus().state, { timeout: 5000 }).toBe("failed");
        const status = own.loadStatus();
        expect(status.nextAt! - status.endedAt!).toBe(60_000);
        // A retry in 20 ms would have come and gone many times over.
        await new Promise((resolve) => setTimeout(resolve, 200));
        expect(own.loadStatus()).toMatchObject({ state: "failed", endedAt: status.endedAt });
        expect(run.runs.length).toBe("unready" in lasting ? 0 : 1);
      } finally {
        await Effect.runPromise(Fiber.interrupt(fiber));
      }
    }
  });

  it("with lazy enabled, loads only names and places at start, wakes at once on first picture ask, and fires watchDays on later refreshes", async () => {
    const own = new PhotoMemory(), lines: string[] = [];
    const namesSeen: number[] = [];
    const daysSeen: string[][] = [];
    own.watchNames(() => namesSeen.push(own.librarySize() ?? 0));
    own.watchDays((days) => daysSeen.push([...days]));
    const lib = join(work, "Lazy.photoslibrary");
    await writeMadeUpLibrary(lib, FIRST);
    const stand = standInHelper(base, lib);
    const fiber = Effect.runFork(autoload({ ...deps(), memory: own, settings: () => ({ library: lib, show: DEFAULTS, colour: true }), launch: stand.launch, log: (line) => lines.push(line), platform: "darwin", lazy: true, refreshMs: 60_000 }));
    try {
      await expect.poll(() => own.loadStatus().state, { timeout: 5000 }).toBe("idle");
      expect(own.hasNames()).toBe(true);
      expect(own.librarySize()).toBe(4);
      expect(namesSeen).toEqual([4]);
      expect(own.loaded()).toBeNull();
      expect(stand.asked).toEqual([]);
      // PhotoPlaces answers from facts alone without triggering a thumbnail load.
      expect(placedBetween(own, 0, Date.parse("2030-01-01T00:00:00Z"))).not.toBeNull();
      expect(own.picturesWanted()).toBe(false);
      // First ask through PhotoPictures wakes autoload at once and loads small pictures.
      const pictures = Effect.runSync(PhotoPictures.pipe(Effect.provide(photoPicturesLayer(own, { record: () => undefined }))));
      expect(await Effect.runPromise(pictures.between(0, Date.parse("2030-01-01T00:00:00Z")))).toBeNull();
      expect(own.picturesWanted()).toBe(true);
      await expect.poll(() => own.loadStatus().state, { timeout: 5000 }).toBe("loaded");
      expect(own.loaded()!.photos).toHaveLength(3);
      expect(stand.asked.flat()).toHaveLength(3);
      // A later refresh that adds a photo fires watchDays as before.
      await writeMadeUpLibrary(lib, [...FIRST, { uuid: "CF000000-0000-4000-8000-00000000000F", created: appleSeconds("2023-07-15T00:00:00Z") }]);
      await Effect.runPromise(loadOnce({ ...deps(), memory: own, settings: () => ({ library: lib, show: DEFAULTS, colour: true }), launch: stand.launch }));
      expect(daysSeen).toEqual([["2023-07-15"]]);
    } finally {
      await Effect.runPromise(Fiber.interrupt(fiber));
    }
  });

  it("triggers picture loading on the Photos page index and both agent tools, but not on peek status", async () => {
    // Photos page index triggers picture loading; peek=1 (photos status CLI) does not.
    const pageMem = new PhotoMemory();
    pageMem.setStatus({ state: "idle" });
    const pageRoute = photosRoute(pageMem, new Tickets(), { record: () => undefined }, async () => { throw new Error("unused"); });
    const pageServer = createServer(serve(Context.empty(), pageRoute));
    await new Promise<void>((resolve) => pageServer.listen(0, "127.0.0.1", resolve));
    const url = `http://127.0.0.1:${(pageServer.address() as AddressInfo).port}`;
    try {
      const peekRes = await fetch(`${url}/life-archive/api/m/photos/index?peek=1`);
      expect(peekRes.status).toBe(200);
      expect(pageMem.picturesWanted()).toBe(false);
      expect((await peekRes.json() as { load: { state: string } }).load.state).toBe("idle");

      const viewRes = await fetch(`${url}/life-archive/api/m/photos/index`);
      expect(viewRes.status).toBe(200);
      expect(pageMem.picturesWanted()).toBe(true);
      expect((await viewRes.json() as { load: { state: string } }).load.state).toBe("loading");
    } finally {
      await new Promise((resolve) => pageServer.close(resolve));
    }

    // Both agent tools trigger picture loading when nothing is loaded yet.
    for (const [name, input] of [["photos_facts", { from: "2026-03-01" }], ["photos_pictures_content", { ids: ["C1"] }]] as const) {
      const agentMem = new PhotoMemory();
      const tool = photosAgents(agentMem).tools.find((t) => t.name === name)!;
      await Effect.runPromise(
        (tool.run as unknown as (i: object, c: { agent: string; grants: string[] }) => Effect.Effect<unknown, { message: string }>)(input, { agent: "tester", grants: ["content:photos"] }).pipe(Effect.result),
      );
      expect(agentMem.picturesWanted(), name).toBe(true);
    }
  });
});
