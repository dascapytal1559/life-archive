// A load: the photos of this Mac's Photos library brought into the server's memory (memory.ts) and nowhere else, by the
// module's Mac app, which holds macOS's permission to read Photos (helper.ts), so the server itself is never let into
// the library and needs no Full Disk Access. The archive runs one when the server starts and every 15 minutes after
// (autoload.ts), one of facts and names alone (without step 3's small pictures, or step 4) until something first asks
// for the pictures. On a ticket of the server's own (tickets.ts), the app:
//
//   1. asks macOS whether it may read Photos, saying so first when macOS is to ask its owner (`asking`);
//   2. puts a copy of the library's database (an instant clone) into a folder of this load's own that only the owner
//      can open, and says so (the first `next`). The server reads the facts from it (library.ts) and removes it at once;
//      the folder goes as the load ends, however it ends, and one a killed server left is removed as the next load starts
//      (sweepLeftovers). The library itself is never written to. The items' names
//      (names.ts) are held from then on, for the other modules;
//   3. the rules (rules.ts) say which items are shown; the rest are counted and never touched. Of those shown, the server
//      takes over the pictures it already holds of every photo neither new nor edited since, and asks the app for the
//      small pictures of the rest, a batch at a time: the app reads each through PhotoKit at THUMB_EDGE as Photos keeps
//      it on this Mac (nothing is asked of iCloud), and hands the batch over (each later `next`). The server makes a tile
//      and a small picture of each (thumbs.ts), in memory;
//   4. once the last batch is in, what the load found is shown, unless it is what was shown already.
//
// What is shown stays shown until then, so the page is never blank while a load runs, and since a load takes over what
// it still shows rather than reading it again, the memory holds one library, not two. No load is a read of anyone's
// content: it keeps nothing in the trail, which keeps the looks at pictures (http.ts).

import { mkdtemp, readdir, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Data, Deferred, Effect, Queue } from "effect";
import { THUMB_EDGE, type LeftOut } from "../wire.ts";
import { DATABASE_COPY, isPhotoKitUuid, LibraryUnreadable, photoKitId, readFacts, type LibraryAsset } from "./library.ts";
import type { LoadedPhoto, PhotoMemory, Pictures } from "./memory.ts";
import { LibraryNames } from "./names.ts";
import { leftOutBy, libraryProblem, nothingLeftOut, ownPhoto, sourceWord, type PhotosSettings } from "./rules.ts";
import { picturesOf } from "./thumbs.ts";
import type { LoadStep, StepAnswer, Tickets } from "./tickets.ts";

/**
 * A load that could not be made, in words: why, and what to do about it. `lasting` when only its owner's hand puts it
 * right (the app not built or built from other code, a library setting it would refuse, Photos keeping the app out), so
 * the schedule waits its normal while before the next (autoload.ts); otherwise it may clear by itself and is tried again soon.
 */
export class LoadFailed extends Data.TaggedError("LoadFailed")<{ readonly message: string; readonly lasting?: boolean }> {}

/**
 * Whether the app's failure is Photos keeping it out (helper/main.swift's `refusal`: refused, restricted or allowed for
 * some photos only; or macOS's question about Photos left unanswered), which only its owner puts right.
 */
export const keptOut = (why: string): boolean =>
  /^Photos is .+ for Life Archive Photos\b/.test(why) || why.startsWith("macOS asked whether Life Archive Photos may read Photos, and nobody answered");

/** How long a load waits on the app at each turn, in ms. */
export interface LoadWaits {
  /** For the app to claim its order and copy the database. */
  readonly first: number;
  /** For each batch, once the app is reading. */
  readonly step: number;
  /** For macOS's question to the owner to be answered (the app gives up sooner by itself). */
  readonly asking: number;
  /** For macOS's launcher to launch the app. */
  readonly launch: number;
}

export const WAITS: LoadWaits = { first: 60_000, step: 120_000, asking: 9 * 60_000, launch: 30_000 };

export interface LoadDeps {
  readonly memory: PhotoMemory;
  readonly tickets: Tickets;
  readonly settings: () => PhotosSettings;
  /** Why the app cannot be launched now (not a Mac, not built, built from other code than the server runs), or null. */
  readonly unready: () => string | null;
  /** Launches the app with `ticket` alone (helper.ts's launchHelper; a test's stand-in). */
  readonly launch: (ticket: string) => Promise<void>;
  /** Where a load's folder for the copy of the database is made (the system's temporary folder unless said). */
  readonly workRoot?: string;
  readonly waits?: LoadWaits;
}

export interface LoadReport {
  /** Items the library shows. */
  readonly seen: number;
  /** Of them, those the rules show. */
  readonly shown: number;
  /** Of those, the ones now shown, each with its pictures. */
  readonly loaded: number;
  /** Small pictures read this time, and taken over from what was shown. */
  readonly read: number;
  readonly kept: number;
  /** Small pictures handed over that could not be read as pictures. */
  readonly failed: number;
  /** Left out by the rules, and (`noThumbnail`) for having no small picture on this Mac; the unreadable are not among them. */
  readonly leftOut: LeftOut;
  /** Whether what is shown changed (a load that found what was shown keeps it, version and all). */
  readonly changed: boolean;
  readonly seconds: number;
  /** True when the load read only the library's database facts and names, skipping small pictures. */
  readonly namesOnly?: boolean;
}

/** The start of a load's folder's name: the process whose load it is follows, then mkdtemp's random part (`life-archive-photos-<pid>-XXXXXX`). The app is handed the folder empty, so the owner can only be in the name. */
const WORK_PREFIX = "life-archive-photos-";

const isRunning = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
};

/** The process a load's folder is named for, or null when its name holds none. */
const ownerOf = (name: string): number | null => {
  const owner = /^(\d+)-/.exec(name.slice(WORK_PREFIX.length))?.[1];
  return owner === undefined || Number(owner) <= 0 ? null : Number(owner);
};

/**
 * Removes the folders a stopped server left behind in `root` (a kill, a crash or a second stop skips the load's own
 * clean-up, and the folder may hold the copy of the library's database): only those named with this module's prefix,
 * whose name's process no longer runs. A folder of a process still running (this one or another server of the archive)
 * is never touched. Never fails: what cannot be removed is tried again by the next load.
 */
export async function sweepLeftovers(root: string): Promise<void> {
  const names = await readdir(root).catch(() => [] as string[]);
  await Promise.all(names.filter((name) => name.startsWith(WORK_PREFIX)).map(async (name) => {
    const folder = join(root, name);
    try {
      const owner = ownerOf(name);
      if (owner === null || isRunning(owner) || !(await stat(folder)).isDirectory()) return;
      await rm(folder, { recursive: true, force: true });
    } catch {
      // Gone already, or not ours to remove: the next load looks again.
    }
  }));
}

/** The most small pictures asked for in one batch. */
export const BATCH = 96;
const AT_ONCE = 6;

/** What a later load knows a photo by: its id, and when it was last edited, so an edited photo is read again. */
const keyOf = (asset: LibraryAsset): string => `${asset.uuid}@${asset.edited ?? ""}`;

const factsOf = (asset: LibraryAsset): LoadedPhoto => ({
  uuid: asset.uuid, taken: asset.taken, zone: asset.zone, lat: asset.lat, lon: asset.lon, kind: asset.kind, width: asset.width, height: asset.height,
  favourite: asset.favourite, place: asset.place, camera: asset.camera, from: sourceWord(asset.savedBy), hidden: asset.hidden, own: ownPhoto(asset),
});

/** What a load found and has so far, between the app's steps. */
interface Plan {
  readonly seen: number;
  readonly leftOut: LeftOut;
  /** Whether the library's names changed in this load. */
  readonly namesChanged: boolean;
  /** Whether this load reads small pictures (false for a names-only pass). */
  readonly withPictures: boolean;
  /** The items the rules show, oldest first. */
  readonly shown: ReadonlyArray<{ readonly asset: LibraryAsset; readonly key: string }>;
  /** Pictures by key: taken over from what was shown, or read now. */
  readonly pictures: Map<string, Pictures>;
  /** The keys whose small pictures are to be read, in order; `at` of them asked for so far, the last batch `asked`. */
  readonly want: readonly string[];
  readonly uuids: Map<string, string>;
  at: number;
  asked: readonly string[];
  kept: number;
  read: number;
  failed: number;
  /** The keys whose small pictures were handed over and could not be read (counted in `failed`). */
  readonly unreadable: Set<string>;
}

/** The facts from the copy of the database in `into`, which is removed as soon as they are read; the plan for the pictures. */
const planFrom = (deps: LoadDeps, into: string, withPictures: boolean): Effect.Effect<Plan, LoadFailed> =>
  Effect.gen(function* () {
    const assets = yield* Effect.try({
      try: () => readFacts(into),
      catch: (error) => new LoadFailed({ message: error instanceof LibraryUnreadable ? error.message : `the copy of the Photos library's database could not be read: ${(error as Error).message}` }),
    }).pipe(Effect.ensuring(Effect.promise(() => Promise.all(["", "-wal", "-shm"].map((side) => rm(join(into, DATABASE_COPY + side), { force: true }))))));
    // The names and places are facts alone, held as soon as they are read, whatever becomes of the pictures' part of the load.
    const namesChanged = deps.memory.setNames(LibraryNames.of(assets));
    const placed = assets
      .filter((asset) => ownPhoto(asset) && asset.lat !== null && asset.lon !== null)
      .sort((a, b) => a.taken - b.taken)
      .map((asset) => ({ taken: asset.taken, lat: asset.lat!, lng: asset.lon!, place: asset.place }));
    deps.memory.setPlaces(placed);
    const show = deps.settings().show, leftOut = nothingLeftOut(), shown: Plan["shown"][number][] = [];
    for (const asset of assets) {
      const why = leftOutBy(asset, show);
      if (why) leftOut[why]++;
      else shown.push({ asset, key: keyOf(asset) });
    }
    shown.sort((a, b) => a.asset.taken - b.asset.taken);
    const pictures = new Map<string, Pictures>(), want: string[] = [], uuids = new Map<string, string>();
    if (withPictures) {
      for (const { asset, key } of shown) {
        const held = deps.memory.picture(key);
        if (held) pictures.set(key, held);
        // One the app could not ask PhotoKit for is never asked: it has no small picture to show.
        else if (isPhotoKitUuid(asset.uuid)) { want.push(key); uuids.set(key, asset.uuid); }
      }
    }
    deps.memory.setLoading(want.length > 0 ? { done: 0, total: want.length } : null);
    return { seen: assets.length, leftOut, namesChanged, withPictures, shown, pictures, want, uuids, at: 0, asked: [], kept: pictures.size, read: 0, failed: 0, unreadable: new Set() };
  });

/** Splits a batch the app handed over into one small picture per photo asked for: each a length (4 bytes) and that many bytes, none when Photos keeps no small picture of it on this Mac. */
export function splitBatch(body: Buffer, count: number): Buffer[] {
  const pictures: Buffer[] = [];
  let at = 0;
  for (let i = 0; i < count; i++) {
    if (at + 4 > body.length) throw new Error(`the batch held ${i} of the ${count} pictures asked for`);
    const length = body.readUInt32BE(at);
    if (at + 4 + length > body.length) throw new Error("a picture of the batch runs past its end");
    pictures.push(body.subarray(at + 4, at + 4 + length));
    at += 4 + length;
  }
  if (at !== body.length) throw new Error("the batch holds more than the pictures asked for");
  return pictures;
}

/** Makes a tile and a small picture of each picture of the batch the app handed over for `plan.asked`. */
const takeBatch = (deps: LoadDeps, plan: Plan, body: Buffer): Effect.Effect<void, LoadFailed> =>
  Effect.gen(function* () {
    const given = yield* Effect.try({ try: () => splitBatch(body, plan.asked.length), catch: (error) => new LoadFailed({ message: `Life Archive Photos handed over a batch the server could not read: ${(error as Error).message}` }) });
    yield* Effect.forEach(
      plan.asked,
      (key, i) => {
        const bytes = given[i]!;
        // None handed over: Photos keeps no small picture of it on this Mac (counted as such once the load ends).
        if (bytes.length === 0) return Effect.void;
        // A copy, so the batch it came in is let go.
        return Effect.tryPromise(() => picturesOf(Buffer.from(bytes))).pipe(
          Effect.map((pictures) => { plan.pictures.set(key, pictures); plan.read++; }),
          Effect.catch(() => Effect.sync(() => { plan.failed++; plan.unreadable.add(key); })),
        );
      },
      { concurrency: AT_ONCE, discard: true },
    );
    deps.memory.setLoading({ done: plan.at, total: plan.want.length });
  });

/** The next batch to ask the app for, as PhotoKit names its photos; null when every small picture wanted was asked for. */
function nextBatch(plan: Plan): string[] | null {
  if (plan.at >= plan.want.length) return null;
  plan.asked = plan.want.slice(plan.at, plan.at + BATCH);
  plan.at += plan.asked.length;
  return plan.asked.map((key) => photoKitId(plan.uuids.get(key)!));
}

/** Shows what the load found: each photo the rules show that has its pictures, oldest first (or just finishes a names-only pass). */
function finish(deps: LoadDeps, plan: Plan, began: number): LoadReport {
  const leftOut = { ...plan.leftOut };
  if (!plan.withPictures) {
    deps.memory.setLoading(null);
    return { seen: plan.seen, shown: plan.shown.length, loaded: 0, read: 0, kept: 0, failed: 0, leftOut, changed: plan.namesChanged, seconds: (Date.now() - began) / 1000, namesOnly: true };
  }
  const shown = plan.shown.filter(({ key }) => {
    if (plan.pictures.has(key)) return true;
    // An unreadable one is counted as such (`failed`), not as one with no small picture.
    if (!plan.unreadable.has(key)) leftOut.noThumbnail++;
    return false;
  });
  const pictures = shown.map(({ key }) => plan.pictures.get(key)!);
  const changed = deps.memory.show({
    source: "photos-library",
    loadedAt: Date.now(),
    leftOut,
    photos: shown.map(({ asset }) => factsOf(asset)),
    keys: shown.map(({ key }) => key),
    tiles: pictures.map((one) => one.tile),
    thumbs: pictures.map((one) => one.thumb),
    colour: deps.settings().colour,
  });
  deps.memory.setLoading(null);
  return { seen: plan.seen, shown: plan.shown.length, loaded: shown.length, read: plan.read, kept: plan.kept, failed: plan.failed, leftOut, changed, seconds: (Date.now() - began) / 1000 };
}

const answer = (step: LoadStep, status: number, body: Record<string, unknown>) => Effect.sync(() => { Deferred.doneUnsafe(step.reply, Effect.succeed<StepAnswer>({ status, body })); });

/** The load's side of its conversation with the app: each step taken from `steps` and answered, until the load is shown or fails. */
const converse = (deps: LoadDeps, ticket: string, into: string, steps: Queue.Queue<LoadStep>, began: number, withPictures: boolean): Effect.Effect<LoadReport, LoadFailed> =>
  Effect.gen(function* () {
    const waits = deps.waits ?? WAITS;
    let plan: Plan | null = null, wait = waits.first, asked = false;
    const silent = (): LoadFailed =>
      asked ? new LoadFailed({ message: `macOS's question whether Life Archive Photos may read Photos was not answered within ${Math.round(waits.asking / 60_000)} minutes: click Allow when it shows again`, lasting: true })
      : new LoadFailed({ message: !deps.tickets.claimed(ticket) ? `Life Archive Photos did not ask for its order within ${Math.round(waits.first / 1000)} s: rebuild it with \`npm run module -- photos helper\` on the Mac`
        : `Life Archive Photos stopped answering in the middle of the load (nothing came within ${Math.round(wait / 1000)} s)` });
    for (;;) {
      const step = yield* Queue.take(steps).pipe(Effect.timeoutOrElse({ duration: wait, orElse: () => Effect.fail(silent()) }));
      // Every step taken is answered, whatever happens to the load meanwhile (an answer already given stands).
      const done = yield* Effect.gen(function* () {
        if (step.name === "error") {
          yield* answer(step, 200, { taken: true });
          const why = step.body.toString("utf8").trim() || "Life Archive Photos could not load the photos, and did not say why";
          return yield* new LoadFailed({ message: why, lasting: keptOut(why) });
        }
        if (step.name === "asking") {
          asked = true; wait = waits.asking;
          deps.memory.setStatus({ state: "asking" });
          yield* answer(step, 200, {});
          return null;
        }
        if (asked) { asked = false; deps.memory.setStatus({ state: "loading" }); }
        wait = waits.step;
        if (plan === null) plan = yield* planFrom(deps, into, withPictures);
        else yield* takeBatch(deps, plan, step.body);
        const read = nextBatch(plan);
        if (read) { yield* answer(step, 200, { read }); return null; }
        const report = finish(deps, plan, began);
        yield* answer(step, 200, { done: true });
        return report;
      }).pipe(
        Effect.tapError((failed) => answer(step, 409, { error: failed.message })),
        Effect.ensuring(answer(step, 409, { error: "the load has ended" })),
      );
      if (done) return done;
    }
  });

/** One load, through the module's Mac app. With `pictures: false`, reads only the library's database facts and names. */
export const loadOnce = (deps: LoadDeps, options?: { readonly pictures?: boolean }): Effect.Effect<LoadReport, LoadFailed> =>
  Effect.scoped(
    Effect.gen(function* () {
      const withPictures = options?.pictures ?? true;
      const began = Date.now();
      const why = deps.unready() ?? libraryProblem(deps.settings().library);
      if (why) return yield* new LoadFailed({ message: why, lasting: true });
      const root = deps.workRoot ?? tmpdir();
      yield* Effect.promise(() => sweepLeftovers(root));
      // mkdtemp makes the folder for its owner alone (0700), and it stays empty until the app fills it (the app takes no other); its name says whose load it is, so a later load knows whether it is still in use.
      const into = yield* Effect.acquireRelease(
        Effect.tryPromise({ try: () => mkdtemp(join(root, `${WORK_PREFIX}${process.pid}-`)),
          catch: (error) => new LoadFailed({ message: `the server could not make a folder for the copy of the library's database: ${(error as Error).message}` }) }),
        (folder) => Effect.promise(() => rm(folder, { recursive: true, force: true })),
      );
      const steps = yield* Queue.unbounded<LoadStep>();
      const ticket = deps.tickets.open({ task: "load", library: deps.settings().library, into, edge: THUMB_EDGE }, steps);
      yield* Effect.addFinalizer(() => Effect.sync(() => { deps.tickets.close(ticket); deps.memory.setLoading(null); }));
      const launchWithin = (deps.waits ?? WAITS).launch;
      yield* Effect.tryPromise({ try: () => deps.launch(ticket), catch: (error) => new LoadFailed({ message: `Life Archive Photos could not be launched: ${(error as Error).message}` }) }).pipe(
        Effect.timeoutOrElse({ duration: launchWithin, orElse: () => Effect.fail(new LoadFailed({ message: `Life Archive Photos could not be launched: macOS's launcher did not finish within ${Math.round(launchWithin / 1000)} s` })) }),
      );
      return yield* converse(deps, ticket, into, steps, began, withPictures);
    }),
  );

/** A report in a line for the server's log: counts and times, never a name or a place. */
export function reportLine(report: LoadReport): string {
  const n = (count: number) => count.toLocaleString("en");
  if (report.namesOnly) {
    return `${report.changed ? "loaded names:" : "unchanged names:"} ${n(report.seen)} library items in ${report.seconds.toFixed(1)} s (small pictures wait until asked)`;
  }
  const left = Object.values(report.leftOut).reduce((sum, count) => sum + count, 0);
  return `${report.changed ? "loaded" : "unchanged:"} ${n(report.loaded)} of the library's ${n(report.seen)} items in ${report.seconds.toFixed(1)} s (${n(report.read)} small pictures read, ${n(report.kept)} kept, ${n(left)} left out${report.failed > 0 ? `, ${n(report.failed)} unreadable` : ""})`;
}
