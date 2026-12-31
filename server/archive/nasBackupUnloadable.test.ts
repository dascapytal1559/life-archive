// The NAS backup with a module that cannot be loaded beside one that can (nasKept.ts's top says what it does): for each
// of the three ways a module fails to load (its manifest broken, this life archive's SDK outside the range it says, its
// code throwing as it is imported), what the snapshot is given, that the run goes on to its end and then fails in the
// words a person reads, and that verify reports rather than stops. And the night that must not be one of those: main
// merged into the checkout while it runs, bringing a module that asks for a later SDK than the process runs on (a night
// of December 2026 took two modules as plain files and forgot nothing for it). The loadable one is the made-up module
// (server/fixtures/garden/), the other a made-up module, herb-bed; the repository is a folder of the test's, its
// password in a file, as in nasBackup.test.ts.

import { existsSync, writeFileSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { Effect } from "effect";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { runPromise } from "../effectRuntime.ts";
import { copyTestRepository } from "../fixtures/resticRepository.ts";
import { GARDEN_STORE, installGardenIn } from "../fixtures/garden.ts";
import { loadModules, nightlyModules } from "../modules/loader.ts";
import { integrityCheck } from "./backups.ts";
import { findRestic, FolderRepository, nasLine, type PasswordStore, readNasStatus, recordNasFailure, Restic, runNasBackup, SNAPSHOT_TAG, TRANSCRIPTS_TAG, verifiedWhole, verifyNasBackup } from "./nasBackup.ts";
import { unloadableFailure } from "./nasKept.ts";
import { runNight } from "./nasNight.ts";

const DAY = 86_400_000;
// 03:00 in Melbourne (UTC+11 in October).
const NIGHT = Date.parse("2026-10-16T03:00:00+11:00");

const resticBin = (() => {
  try {
    return findRestic();
  } catch {
    return null;
  }
})();

/** A password in a file of the test's folder, read with cat. */
class FilePasswordStore implements PasswordStore {
  readonly command: string;
  readonly file: string;
  constructor(file: string) {
    this.file = file;
    this.command = `cat ${file}`;
  }
  has(): Effect.Effect<boolean> {
    return Effect.sync(() => existsSync(this.file));
  }
  store(password: string): Effect.Effect<void> {
    return Effect.promise(() => writeFile(this.file, password));
  }
}

let root: string;
let dataDir: string;
let checkout: string;
let restic: Restic;
const dbs: DatabaseSync[] = [];

async function put(path: string, text: string, under = dataDir): Promise<void> {
  await mkdir(join(under, path, ".."), { recursive: true });
  await writeFile(join(under, path), text);
}

/** A SQLite database at `path` in the archive's folder, with a row, in WAL mode with a write not checkpointed, as the server leaves one. */
async function database(path: string): Promise<void> {
  await mkdir(join(dataDir, path, ".."), { recursive: true });
  const db = new DatabaseSync(join(dataDir, path));
  db.exec("PRAGMA journal_mode = WAL; PRAGMA wal_autocheckpoint = 0; CREATE TABLE bed (id INTEGER PRIMARY KEY, plant TEXT)");
  db.prepare("INSERT INTO bed (plant) VALUES (?)").run("thyme");
  dbs.push(db);
}

/** The three ways a module fails to load, each as its folder in the checkout and how the loader says it. */
const WAYS = [
  {
    way: "its manifest cannot be read",
    install: async (folder: string) => {
      await put("package.json", "{ not json", folder);
      await put("module.ts", "export default {};\n", folder);
    },
    problem: /herb-bed\/package\.json could not be read: /,
  },
  {
    way: "it says a range of the SDK this life archive is outside",
    install: async (folder: string) => {
      await put("package.json", JSON.stringify({ name: "made-up", private: true, lifeArchive: { sdk: "^9.0.0" } }), folder);
      await put("module.ts", "throw new Error('never imported');\n", folder);
    },
    problem: /herb-bed\/package\.json says it runs on SDK \^9\.0\.0, and this life archive's SDK is .*: update the life archive$/,
  },
  {
    way: "its code throws as it is imported",
    install: async (folder: string) => {
      await put("package.json", JSON.stringify({ name: "made-up", private: true, lifeArchive: true }), folder);
      await put("module.ts", "throw new Error('the made-up module fails as it loads');\n", folder);
    },
    problem: /herb-bed\/module\.ts could not be loaded: the made-up module fails as it loads$/,
  },
];

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "life-archive-nas-unloadable-"));
  dataDir = join(root, "data");
  checkout = join(root, "checkout");
  await installGardenIn(checkout);
  // A made-up archive's folder: the core's database, the garden's store and its own backups, and herb-bed's folder.
  await mkdir(dataDir, { recursive: true });
  await database("core.sqlite");
  await put("platform-exports/made-up/photo.jpg", "made-up photo");
  await database(join("modules/garden", GARDEN_STORE));
  await put("modules/garden/data/backups/seeds-20261016T031953.sqlite3", "its own copy");
  // herb-bed's: the database the core opens for any module, a store it keeps itself, what it would leave out, and a
  // file the core's pattern for the databases it opens would leave out though it is none.
  await database("modules/herb-bed/herb-bed.sqlite");
  await database("modules/herb-bed/data/beds.sqlite3");
  await put("modules/herb-bed/cache/scratch.json", "{}");
  await put("modules/herb-bed/notes.sqlite3", "not one the core opens");
  if (resticBin) {
    await copyTestRepository(resticBin, root);
    restic = new Restic(resticBin, new FolderRepository(join(root, "repo")), new FilePasswordStore(join(root, "password")), ["--no-cache", "--no-lock"]);
  }
});

afterEach(async () => {
  for (const db of dbs.splice(0)) db.close();
  await rm(root, { recursive: true, force: true });
});

/** The files in a snapshot, from its root. */
async function snapshotFiles(snapshot: string): Promise<string[]> {
  const lines = JSON.parse(`[${(await runPromise(restic.run(["ls", "--json", snapshot]))).trim().split("\n").join(",")}]`) as { type?: string; path?: string; struct_type?: string }[];
  return lines.filter((l) => l.struct_type === "node" && l.type === "file").map((l) => l.path!).sort();
}

/** As many nights before `NIGHT` as the retention keeps, one a day, so that the next forgets the first: their ids, oldest first. */
async function nightsBefore(): Promise<string[]> {
  for (let day = 9; day <= 15; day++) {
    await runPromise(restic.run(["backup", "-q", "--tag", SNAPSHOT_TAG, "--time", `2026-10-${String(day).padStart(2, "0")} 03:00:00`, "platform-exports"], { cwd: dataDir }));
  }
  return (await runPromise(restic.snapshots())).map((s) => s.short_id);
}

/** The words a night's failure says, with herb-bed's problem and the night's snapshot. */
const failure = (problem: string, snapshot: string) =>
  `could not load the module herb-bed, so snapshot ${snapshot} holds it only as plain files, not as a verified backup; everything else in it is backed up as every night. ` +
  `herb-bed: ${problem}. Its folder, modules/herb-bed/, was taken whole as plain files, with nothing in it left out. modules/herb-bed/herb-bed.sqlite, which the core opens for every module, went in as a checked copy; nothing else in it is one. A SQLite database in it that was being written as it was copied may not open. ` +
  `Not known without its code: which of its files are databases, what of its folder it would leave out, any folder it keeps elsewhere in the archive's folder (taken with the rest, never left out), and which folders it keeps for ever (its whole folder went into the never-forgotten snapshot in their place). No snapshot was forgotten tonight. ` +
  "To see what is wrong: npm run modules -- check herb-bed";

describe.skipIf(!resticBin).each(WAYS)("a module that does not load because $way, beside one that does", ({ install, problem: says }) => {
  it("takes everything else as every night and its folder whole as plain files, forgets nothing, then fails saying so; verify reports it and goes on", { timeout: 120_000 }, async () => {
    await install(join(checkout, "modules", "herb-bed"));
    const problem = (await loadModules({ root: checkout, all: true })).broken.find((m) => m.id === "herb-bed")!.problem;
    expect(problem).toMatch(says);
    const before = await nightsBefore();

    // A dry run says the same, and does not stop at it.
    const dry: string[] = [];
    const dryError = await runPromise(Effect.flip(runNasBackup({ dataDir, restic, otherFolders: [], now: NIGHT, dryRun: true, modulesRoot: checkout, log: (line) => dry.push(line) })));
    expect(dryError.message).toBe(unloadableFailure([{ id: "herb-bed", problem, there: true, databases: ["modules/herb-bed/herb-bed.sqlite"], strays: ["modules/herb-bed/notes.sqlite3"] }], { dryRun: true }));
    expect(dryError.message).toMatch(/^could not load the module herb-bed, so tonight's snapshot would hold it only as plain files, .* No snapshot would be forgotten tonight\. To see what is wrong: npm run modules -- check herb-bed$/);
    expect(dry).toContain("would forget no snapshot, as a module could not be loaded");
    expect((await runPromise(restic.snapshots())).map((s) => s.short_id)).toEqual(before);

    const lines: string[] = [];
    const error = await runPromise(Effect.flip(runNasBackup({ dataDir, restic, otherFolders: [], now: NIGHT, modulesRoot: checkout, log: (line) => lines.push(line) })));
    const snapshots = await runPromise(restic.snapshots());
    // The night's snapshot was made, and every older one kept.
    const night = snapshots.at(-1)!.short_id;
    expect(snapshots.map((s) => s.short_id)).toEqual([...before, night]);
    expect(error.message).toBe(failure(problem, night));
    expect(lines).toContain(`could not load the module herb-bed (${problem}): taking modules/herb-bed/ whole as plain files, in the night's snapshot and the never-forgotten one; the run fails at its end`);
    expect(lines).toContain("forgot no snapshot, as a module could not be loaded");

    // The loadable one as every night: its store a checked copy, its own backups left out. herb-bed's folder whole, its
    // database the core opens a checked copy (no -wal), everything else as plain files, the stray among them.
    expect((await snapshotFiles(night)).filter((file) => file.startsWith("/modules/"))).toEqual([
      "/modules/garden/data/seeds.sqlite3",
      "/modules/herb-bed/cache/scratch.json",
      "/modules/herb-bed/data/beds.sqlite3",
      "/modules/herb-bed/data/beds.sqlite3-shm", "/modules/herb-bed/data/beds.sqlite3-wal",
      "/modules/herb-bed/herb-bed.sqlite",
      "/modules/herb-bed/notes.sqlite3",
    ]);
    await runPromise(restic.run(["restore", night, "--include", "/modules/herb-bed/herb-bed.sqlite", "--include", "/modules/garden/data/seeds.sqlite3", "--target", join(root, "restored")]));
    expect(integrityCheck(join(root, "restored/modules/herb-bed/herb-bed.sqlite"))).toBe("ok");
    expect(integrityCheck(join(root, "restored/modules/garden/data/seeds.sqlite3"))).toBe("ok");
    // Its whole folder in the never-forgotten snapshot too, less the live files of the database copied in the night's.
    const kept = await runPromise(restic.snapshots(TRANSCRIPTS_TAG));
    expect(await snapshotFiles(kept.at(-1)!.short_id)).toEqual(["/modules/herb-bed/cache/scratch.json", "/modules/herb-bed/data/beds.sqlite3", "/modules/herb-bed/data/beds.sqlite3-shm", "/modules/herb-bed/data/beds.sqlite3-wal", "/modules/herb-bed/notes.sqlite3"]);

    // Recorded as a failure, never a success, as any failed run is (nas-backup.ts records what it fails with).
    expect(await readNasStatus(dataDir)).toBeNull();
    await recordNasFailure(dataDir, error, NIGHT + 60_000);
    expect(nasLine(await readNasStatus(dataDir), NIGHT + DAY)).toBe(`NAS backup: none made yet; the last try failed 2026-10-15T16:01:00.000Z: ${failure(problem, night)} (npm run nas-backup)`);

    // verify reports it, checks the rest, and is not whole.
    const said: string[] = [];
    const verified = await runPromise(verifyNasBackup({ dataDir, restic, otherFolders: [], modulesRoot: checkout, log: (line) => said.push(line) }));
    expect(verified).toMatchObject({
      snapshot: night,
      integrity: { "core.sqlite": "ok", "modules/herb-bed/herb-bed.sqlite": "ok", "modules/garden/data/seeds.sqlite3": "ok" },
      missing: [],
      transcripts: { snapshot: kept.at(-1)!.short_id, missing: [], wanted: true },
      unloadable: [{ id: "herb-bed", problem, there: true }],
    });
    expect(verifiedWhole(verified)).toBe(false);
    expect(said).toContain(
      `the module herb-bed could not be loaded (${problem}), so what of modules/herb-bed/ to check cannot be told, and it is NOT verified: snapshot ${night} holds it as plain files; only modules/herb-bed/herb-bed.sqlite, which the core opens for every module, is checked, above. To see what is wrong: npm run modules -- check herb-bed`,
    );
  });
});

describe.skipIf(!resticBin)("a merge into the checkout while the backup runs", () => {
  it("takes every module as a verified backup, as it was loaded when the run started, and forgets what is due; verify the same", { timeout: 120_000 }, async () => {
    const module = join(checkout, "modules", "herb-bed");
    const manifest = (sdk?: string) => JSON.stringify({ name: "made-up", private: true, lifeArchive: sdk ? { sdk } : true });
    await put("package.json", manifest(), module);
    await put("module.ts", `import { defineModule } from ${JSON.stringify(new URL("../../sdk/server.ts", import.meta.url).href)};\nexport default defineModule({ id: "herb-bed", backup: { databases: ["data/beds.sqlite3"], exclude: ["cache"] } });\n`, module);
    const merge = () => writeFileSync(join(module, "package.json"), manifest("^9.0.0"));
    const before = await nightsBefore();

    // The NAS is reached once the nightly work is done, so what happens here happens between it and the snapshot.
    const merged = Effect.sync(() => {
      merge();
      return restic;
    });
    const lines: string[] = [];
    const night = await runPromise(runNight({ dataDir, restic: merged, otherFolders: [], now: NIGHT, dryRun: false, modulesRoot: checkout, modules: Effect.promise(() => nightlyModules({ root: checkout })), log: (line) => lines.push(line) }));
    // The merge is one the checkout's modules no longer load after.
    expect((await loadModules({ root: checkout, all: true })).broken.map((m) => m.id)).toEqual(["herb-bed"]);

    expect(night.failed).toBe(false);
    expect(lines.filter((line) => /could not|ERROR/.test(line))).toEqual([]);
    // Its own store a checked copy (no -wal), what it says to leave out left out.
    expect((await snapshotFiles(night.backup.snapshot!)).filter((file) => file.startsWith("/modules/herb-bed/"))).toEqual(["/modules/herb-bed/data/beds.sqlite3", "/modules/herb-bed/herb-bed.sqlite"]);
    expect(night.backup.forgotten).toEqual([before[0]]);
    expect((await runPromise(restic.snapshots())).map((s) => s.short_id)).toEqual([...before.slice(1), night.backup.snapshot]);

    // verify, the merge coming while it reads the repository back.
    await put("package.json", manifest(), module);
    const verified = await runPromise(verifyNasBackup({ dataDir, restic, otherFolders: [], modulesRoot: checkout, log: (line) => { if (line.startsWith("restic check:")) merge(); } }));
    expect((await loadModules({ root: checkout, all: true })).broken.map((m) => m.id)).toEqual(["herb-bed"]);
    expect(verified.integrity).toMatchObject({ "modules/herb-bed/data/beds.sqlite3": "ok", "modules/garden/data/seeds.sqlite3": "ok" });
    expect(verified.unloadable).toBeUndefined();
  });
});

describe("pieces", () => {
  it("says two modules that did not load, one with no folder in the archive's, in a dry run", () => {
    const modules = [
      { id: "herb-bed", problem: "made-up problem one", there: true, databases: [], strays: [] },
      { id: "seed-tray", problem: "made-up problem two", there: false, databases: [], strays: [] },
    ];
    expect(unloadableFailure(modules, { dryRun: true })).toBe(
      "could not load the modules herb-bed and seed-tray, so tonight's snapshot would hold them only as plain files, not as a verified backup; everything else in it would be backed up as every night. " +
        "herb-bed: made-up problem one. Its folder, modules/herb-bed/, would be taken whole as plain files, with nothing in it left out. Nothing in it is a checked copy. A SQLite database in it that was being written as it was copied may not open. " +
        "seed-tray: made-up problem two. The archive's folder has no modules/seed-tray/, so nothing of it would be taken. " +
        "Not known without their code: which of their files are databases, what of their folders they would leave out, any folder they keep elsewhere in the archive's folder (taken with the rest, never left out), and which folders they keep for ever (each whole folder would go into the never-forgotten snapshot in their place). No snapshot would be forgotten tonight. " +
        "To see what is wrong: npm run modules -- check herb-bed seed-tray",
    );
  });
});
