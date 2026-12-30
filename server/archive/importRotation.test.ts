// The rotation of the before-import backups against the NAS's nightly backup (importRotation.ts), as the captain
// approved it on 28 December 2026: the two newest stay, an older one goes only once a recent finished NAS backup is
// seen to hold its databases (those the night takes: one its module leaves out is not waited for), and nothing goes when that cannot be verified. On a real restic repository in a folder,
// holding a night the nightly backup itself made of a made-up archive.

import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { Effect } from "effect";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { runPromise } from "../effectRuntime.ts";
import { copyTestRepository } from "../fixtures/resticRepository.ts";
import { backupName, createBackup, pruneBackups } from "./backups.ts";
import { importCheck } from "./importRotation.ts";
import { findRestic, FolderRepository, NasBackupError, type NasStatus, type PasswordStore, Restic, runNasBackup, STATUS_FILE } from "./nasBackup.ts";

const HOUR = 60 * 60 * 1000;
const NIGHT = Date.parse("2026-10-16T06:00:00+11:00");
const NOW = NIGHT + 9 * HOUR;
const SDK = new URL("../../sdk/server.ts", import.meta.url).href;

const resticBin = (() => {
  try {
    return findRestic();
  } catch {
    return null;
  }
})();

let root: string;
let dataDir: string;
let backups: string;
let restic: Restic;

function database(file: string): void {
  const db = new DatabaseSync(file);
  db.exec("CREATE TABLE tree (id INTEGER PRIMARY KEY, name TEXT); INSERT INTO tree (name) VALUES ('made-up quince')");
  db.close();
}

/** A before-import backup taken `hours` from the night, as files: the core's copy and one for each named module database. */
async function taken(hours: number, label: string, modules = ["orchard.sqlite"]): Promise<string[]> {
  const name = backupName(NIGHT + hours * HOUR, `before-import-${label}`);
  const names = [name, ...modules.map((module) => name.replace(/sqlite$/, module))];
  for (const file of names) await writeFile(join(backups, file), "a made-up copy");
  return names;
}

const files = async () => (await readdir(backups, { withFileTypes: true })).filter((entry) => entry.isFile() && entry.name !== "nas-backup.json").map((entry) => entry.name).sort();

async function record(change: (status: NasStatus) => NasStatus): Promise<void> {
  const file = join(dataDir, STATUS_FILE);
  await writeFile(file, JSON.stringify(change(JSON.parse(await readFile(file, "utf8")) as NasStatus)));
}

describe.skipIf(!resticBin)("the before-import backups' rotation, with a NAS backup", () => {
  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), "life-archive-rotation-"));
    dataDir = join(root, "data");
    backups = join(dataDir, "backups");
    await mkdir(join(dataDir, "modules", "orchard"), { recursive: true });
    await mkdir(join(root, "checkout", "modules"), { recursive: true });
    database(join(dataDir, "core.sqlite"));
    database(join(dataDir, "modules", "orchard", "orchard.sqlite"));
    await copyTestRepository(resticBin!, root);
    const passwords: PasswordStore = { command: `cat ${join(root, "password")}`, has: () => Effect.sync(() => existsSync(join(root, "password"))), store: () => Effect.void };
    restic = new Restic(resticBin!, new FolderRepository(join(root, "repo")), passwords, ["--no-cache", "--no-lock"]);
    await runPromise(runNasBackup({ dataDir, restic, otherFolders: [], now: NIGHT, modulesRoot: join(root, "checkout") }));
  });

  afterEach(() => rm(root, { recursive: true, force: true }));

  const check = (opened: Effect.Effect<Restic, Error> = Effect.succeed(restic)) => importCheck(dataDir, { restic: opened, repository: "made-up/restic", modulesRoot: join(root, "checkout") });

  it("keeps the two newest as an import takes its own, deletes whole each older one the night holds, and leaves one taken since the night", async () => {
    const old = [...(await taken(-60, "calls")), ...(await taken(-20, "messages")), ...(await taken(-2, "calls"))];
    const sinceTheNight = await taken(1, "films");
    const newest = await taken(5, "books");
    await writeFile(join(backups, "by-hand.sqlite"), "kept by hand");
    const held: Array<[string, boolean]> = [];

    const made = await createBackup(dataDir, backups, "before-import-trips", { now: NOW, imports: check(), onHeld: (why, failed) => held.push([why, failed]), modulesRoot: join(root, "checkout") });

    expect(made.pruned).toEqual(old.sort());
    const written = backupName(NOW, "before-import-trips");
    expect(await files()).toEqual(["by-hand.sqlite", ...sinceTheNight, ...newest, written, written.replace(/sqlite$/, "orchard.sqlite")].sort());
    expect(held).toEqual([["1 older before-import backup is kept until a NAS backup taken after it finishes", false]]);
  });

  it.each<{ when: string; arrange?: () => Promise<void>; opened?: () => Effect.Effect<Restic, Error>; now?: number; why: RegExp }>([
    { when: "the NAS does not answer", opened: () => Effect.fail(new NasBackupError({ message: "the NAS did not answer over ssh" })), why: /could not be verified: the NAS did not answer/ },
    { when: "the repository cannot be read", arrange: () => rm(join(root, "password")), why: /could not be verified: restic exited/ },
    { when: "its last night failed", arrange: () => record((status) => ({ ...status, lastFailureAt: new Date(NIGHT + HOUR).toISOString(), lastFailure: "too little room" })), why: /its last run failed, .*: too little room/ },
    { when: "its last night is over two days old", now: NIGHT + 49 * HOUR, why: /over two days old/ },
    { when: "no night is recorded", arrange: () => rm(join(dataDir, STATUS_FILE)), why: /no run that finished/ },
    { when: "the recorded night is not there", arrange: () => record((status) => ({ ...status, lastSuccessAt: new Date(NIGHT + HOUR).toISOString() })), why: /does not hold the snapshot its last run made/ },
  ])("deletes none, however old, when $when", async ({ arrange, opened, now = NOW, why }) => {
    for (const [hours, label] of [[-60, "calls"], [-20, "messages"], [-3, "films"], [-2, "books"]] as const) await taken(hours, label);
    const before = await files();
    await arrange?.();
    const held: Array<[string, boolean]> = [];

    expect(await pruneBackups(backups, { now, imports: check(opened?.()), onHeld: (said, failed) => held.push([said, failed]) })).toEqual([]);

    expect(await files()).toEqual(before);
    expect(held).toEqual([[expect.stringMatching(why), true]]);
  });

  it("keeps one holding a database the night has no copy of", async () => {
    const pond = await taken(-20, "pond", ["orchard.sqlite", "pond.sqlite"]);
    const covered = await taken(-10, "calls");
    await taken(-3, "films");
    await taken(-2, "books");
    const held: string[] = [];
    // The pond's module still has its database, made since the night.
    await mkdir(join(dataDir, "modules", "pond"));
    database(join(dataDir, "modules", "pond", "pond.sqlite"));

    expect(await pruneBackups(backups, { now: NOW, imports: check(), onHeld: (why) => held.push(why) })).toEqual(covered.sort());
    expect(await files()).toEqual(expect.arrayContaining(pond));
    expect(held).toEqual([expect.stringMatching(/holds no copy of pond\.sqlite$/)]);
  });

  // A bug: the night copied the word index and the open places list though their modules leave them out, and once it
  // did not, a backup holding one would have waited for good on a night that held it.
  it("goes by what the night takes: a database its module leaves out is not in the night, and does not hold back a backup that has a copy of it", async () => {
    const pond = join(root, "checkout", "modules", "pond");
    await mkdir(pond);
    await writeFile(join(pond, "package.json"), JSON.stringify({ name: "made-up", private: true, lifeArchive: true }));
    await writeFile(join(pond, "module.ts"), `import { defineModule } from ${JSON.stringify(SDK)};\nexport default defineModule({ id: "pond", backup: { databases: ["carp.sqlite"], exclude: ["reeds.sqlite*"] } });\n`);
    await mkdir(join(dataDir, "modules", "pond"));
    for (const name of ["carp.sqlite", "pond.sqlite", "reeds.sqlite"]) database(join(dataDir, "modules", "pond", name));
    const later = NIGHT + 2 * HOUR;
    const night = await runPromise(runNasBackup({ dataDir, restic, otherFolders: [], now: later, modulesRoot: join(root, "checkout") }));
    const listed = await runPromise(restic.run(["ls", night.snapshot!, "/modules/pond"]));
    expect(listed.split("\n").filter((line) => line.endsWith(".sqlite"))).toEqual(["/modules/pond/carp.sqlite", "/modules/pond/pond.sqlite"]);

    const old = await taken(-20, "calls", ["orchard.sqlite", "carp.sqlite", "pond.sqlite", "reeds.sqlite"]);
    await taken(-3, "films");
    await taken(-2, "books");
    const held: string[] = [];
    expect(await pruneBackups(backups, { now: NOW, imports: check(), onHeld: (why) => held.push(why) })).toEqual(old.sort());
    expect(held).toEqual([]);
  });
});
