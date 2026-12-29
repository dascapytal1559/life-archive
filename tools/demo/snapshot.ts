// A module's real data for a demo built for this Mac alone (docs/demo.md's "Real data, for this Mac only";
// realData.ts keeps such a build off the web), taken only when its owner asks: the snapshot of the store a module
// declares (sdk/server.ts's `demo.real`: rituals', its data/ritual.sqlite3), SQLite's own online backup through a
// read-only connection (the store is never opened for writing, its journal mode never touched), into the archive's
// folder, demo-snapshots/<id>-<day>.sqlite3, outside every checkout and never in git; and the build's putting it in
// its made-up folder in place of the made-up store (build.ts). It is never opened here but to copy it: what it holds is
// read only by the server the build runs over it. The modules are found as the core finds any (the loader), never
// named here: the first-party ones in this checkout, as a demo holds no other.
//
//   node tools/demo/snapshot.ts <id> ...   today's snapshot of each module named (npm run snapshot:rituals, realRituals.ts)

import "../../server/onPinnedNode.ts";
import "../../server/onSettings.ts";
import { existsSync } from "node:fs";
import { copyFile, mkdir, rename, rm } from "node:fs/promises";
import { dirname, isAbsolute, join, normalize } from "node:path";
import { backup, DatabaseSync } from "node:sqlite";
import type { DemoRealData } from "../../sdk/server.ts";
import { archiveFolder } from "../../server/dataHome.ts";
import { loadModules, FIRST_PARTY_ONLY, type LoadedModule } from "../../server/modules/loader.ts";
import { moduleFolder } from "../../server/modules/store.ts";
import { realFlag, realIds, type DemoModule } from "./realData.ts";

/** Every module a demo can hold (the first-party ones here), loaded, by id and declaration: once a process. */
let loaded: Promise<LoadedModule[]> | null = null;
export const demoModules = (): Promise<LoadedModule[]> =>
  (loaded ??= loadModules({ all: true, env: { ...process.env, [FIRST_PARTY_ONLY]: "1" } }).then((modules) => [...modules.on]));

/** A module's real data a build takes: its id, its snapshot's day and file, and where its store goes (its `demo.real.store`). */
export interface RealData {
  readonly id: string;
  readonly day: string;
  readonly snapshot: string;
  readonly store: string;
}

/** The modules of `modules` whose real data a demo may hold, by id: their `demo.real`. */
export const realStores = (modules: readonly DemoModule[]): Map<string, DemoRealData> =>
  new Map(modules.flatMap((m) => (m.definition.demo?.real ? [[m.id, m.definition.demo.real] as const] : [])));

/** The real data of the module `id`, of `modules`; thrown when it declares none, saying which do. */
export function realOf(id: string, modules: readonly DemoModule[]): DemoRealData {
  const real = realStores(modules).get(id);
  if (!real) throw new Error(`no module "${id}" whose real data a demo may take: ${realIds(modules).join(", ") || "none"} can`);
  return real;
}

/**
 * The store `store` (from modules/<id>/) of the module `id` in the archive's folder `folder`; thrown, before anything is
 * read, copied or deleted, for a store that is not a file of the module's own folder (an absolute path, one with a `..`).
 */
export function storeIn(folder: string, id: string, store: string): string {
  if (isAbsolute(store) || store.split(/[\\/]/).includes("..") || normalize(store) === ".") {
    throw new Error(`the ${id} module declares its demo store as ${JSON.stringify(store)}, which is not a file of its own folder (modules/${id}/): a store is named from that folder, with no leading / and no ..`);
  }
  return join(moduleFolder(folder, id), store);
}

/** Where the snapshots are kept, in the archive's folder. */
export const SNAPSHOT_FOLDER = "demo-snapshots";

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** The snapshot of `day` of the module `id` in the archive's folder `archive`. */
export const snapshotFile = (archive: string, id: string, day: string): string => join(archive, SNAPSHOT_FOLDER, `${id}-${day}.sqlite3`);

/** Today, YYYY-MM-DD, on this machine's clock and zone. */
export function today(now = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/**
 * Takes the snapshot of `day` of the module `id`'s store `store` in the archive's folder `archive`: SQLite's backup from
 * a read-only connection, into a file beside the snapshot that is renamed over it once whole. Its path.
 */
export async function takeSnapshot(archive: string, id: string, store: string, day = today()): Promise<string> {
  if (!DAY.test(day)) throw new Error(`a snapshot's day is YYYY-MM-DD, not ${JSON.stringify(day)}`);
  const file = storeIn(archive, id, store);
  if (!existsSync(file)) throw new Error(`this archive has no ${id} store at ${file}`);
  const snapshot = snapshotFile(archive, id, day);
  await mkdir(dirname(snapshot), { recursive: true });
  const partial = `${snapshot}.partial`;
  await rm(partial, { force: true });
  const source = new DatabaseSync(file, { readOnly: true });
  try {
    await backup(source, partial);
  } finally {
    source.close();
  }
  await rename(partial, snapshot);
  return snapshot;
}

/** The snapshot of `day` of the module `id` in `archive`, which must have been taken (npm run snapshot:<id>). */
export function snapshotOf(archive: string, id: string, day: string): string {
  if (!DAY.test(day)) throw new Error(`--${realFlag(id)} names a snapshot by its day, YYYY-MM-DD, not ${JSON.stringify(day)}`);
  const file = snapshotFile(archive, id, day);
  if (!existsSync(file)) throw new Error(`no ${id} snapshot of ${day} at ${file}: npm run snapshot:${id} takes today's`);
  return file;
}

/**
 * The real data the archive `archive` holds of each module `days` names, by id, with its snapshot's day, or "today" for
 * one taken now (`take`; else the snapshot of that day, which must have been taken), of `modules`' declarations.
 */
export async function realData(archive: string, days: Readonly<Record<string, string>>, modules: readonly DemoModule[], { take }: { take: boolean }): Promise<RealData[]> {
  const real: RealData[] = [];
  for (const [id, asked] of Object.entries(days)) {
    const { store } = realOf(id, modules);
    const day = take && asked === "today" ? today() : asked;
    real.push({ id, day, store, snapshot: take && asked === "today" ? await takeSnapshot(archive, id, store, day) : snapshotOf(archive, id, day) });
  }
  return real;
}

/** Puts the snapshot `real` in the made-up folder `folder` as its module's store, in place of the made-up one. */
export async function placeSnapshot(real: RealData, folder: string): Promise<void> {
  const store = storeIn(folder, real.id, real.store);
  for (const leftover of ["", "-journal", "-wal", "-shm"]) await rm(`${store}${leftover}`, { force: true });
  await mkdir(dirname(store), { recursive: true });
  await copyFile(real.snapshot, store);
}

/** The module `id`'s made-up data in the folder `folder`, by its own fixtures: what the tests take a snapshot of. */
export async function writeMadeUp(id: string, folder: string): Promise<void> {
  const module = (await demoModules()).find((m) => m.id === id);
  if (!module) throw new Error(`this checkout has no ${id} module`);
  await module.definition.fixtures?.write(folder, { folder });
}

/** Takes today's snapshot of each module `ids` names in the archive's folder, saying where each went (see the top). */
export async function snapshotCommand(ids: readonly string[]): Promise<void> {
  const modules = await demoModules();
  if (ids.length === 0) throw new Error(`which module's real data: ${realIds(modules).join(", ") || "none"} can be taken`);
  const day = today();
  for (const id of ids) {
    const file = await takeSnapshot(archiveFolder(), id, realOf(id, modules).store, day);
    console.log(`Took today's snapshot of the ${id} store: ${file}. It stays in the archive's folder; npm run build:demo -- --${realFlag(id)} ${day} builds a demo for this Mac alone with it.`);
  }
}

if (import.meta.main) {
  try {
    await snapshotCommand(process.argv.slice(2));
  } catch (error) {
    console.error((error as Error).message);
    process.exit(1);
  }
}
