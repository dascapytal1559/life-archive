// A folder a module stages files in on their way in (sdk/server.ts's `backup.staged`, as friend map stages Messages'
// attachments beside its rolling copy): left out of the night's snapshot, kept for good in the exports' snapshot while
// the backup holds its lock, and left out of it on a night its module holds the lock (clearing it), the lock itself in
// neither; the rest of its folder taken as every night; the files it writes for a moment (`backup.passing`) left out of
// the night's snapshot at their paths in the archive's folder; and each refused when it is no folder of the archive's
// outside modules/. The repository is a folder of the test's, its password in a file, as in nasBackup.test.ts.

import { existsSync } from "node:fs";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { Effect } from "effect";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { runPromise } from "../effectRuntime.ts";
import { copyTestRepository } from "../fixtures/resticRepository.ts";
import { settings } from "../settings.ts";
import { backupTargets, findRestic, FolderRepository, type PasswordStore, Restic, runNasBackup, SNAPSHOT_TAG } from "./nasBackup.ts";
import { EXPORTS_TAG } from "./nasExports.ts";
import { archiveExcludes, stagedLock } from "./nasKept.ts";

const NIGHT = Date.parse("2026-10-16T03:00:00+11:00");
const SDK = new URL("../../sdk/server.ts", import.meta.url).href;
const STAGED = "platform-exports/made-up/mac/Attachments";

const resticBin = (() => {
  try {
    return findRestic();
  } catch {
    return null;
  }
})();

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

async function put(path: string, text: string, under = dataDir): Promise<void> {
  await mkdir(join(under, path, ".."), { recursive: true });
  await writeFile(join(under, path), text);
}

/** A made-up checkout whose one module, seedling, stages files in `staged`, and writes the files `passing` for a moment. */
async function checkoutStaging(staged: string, passing: readonly string[] = []): Promise<string> {
  const checkout = join(root, `checkout-${[staged, ...passing].join("-").replaceAll("/", "-")}`);
  const folder = join(checkout, "modules", "seedling");
  await put("package.json", JSON.stringify({ name: "made-up", private: true, lifeArchive: true }), folder);
  await put("module.ts", `import { defineModule } from ${JSON.stringify(SDK)};\nexport default defineModule({ id: "seedling", backup: { databases: [], staged: [${JSON.stringify(staged)}], passing: ${JSON.stringify(passing)} } });\n`, folder);
  return checkout;
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "nas-staged-"));
  dataDir = join(root, "data");
  const core = new DatabaseSync(join(await mkdir(dataDir, { recursive: true }).then(() => dataDir), "core.sqlite"));
  core.exec("CREATE TABLE made_up (id INTEGER PRIMARY KEY)");
  core.close();
  await put("platform-exports/made-up/mac/chat.db", "the rolling copy");
  await put(`${STAGED}/0a/one.jpg`, "a made-up attachment on its way in");
});

afterEach(() => rm(root, { recursive: true, force: true }));

/** The files in a snapshot, from its root. */
async function snapshotFiles(restic: Restic, snapshot: string): Promise<string[]> {
  const lines = JSON.parse(`[${(await runPromise(restic.run(["ls", "--json", snapshot]))).trim().split("\n").join(",")}]`) as { type?: string; path?: string; struct_type?: string }[];
  return lines.filter((l) => l.struct_type === "node" && l.type === "file").map((l) => l.path!).sort();
}

describe.skipIf(!resticBin)("a folder a module stages files in", () => {
  it("is kept in the exports' snapshot and not the night's, the rest of its folder in both; on a night its module holds its lock, in neither", { timeout: 180_000 }, async () => {
    await copyTestRepository(resticBin!, root);
    const restic = new Restic(resticBin!, new FolderRepository(join(root, "repo")), new FilePasswordStore(join(root, "password")), ["--no-cache", "--no-lock"]);
    const modulesRoot = await checkoutStaging(STAGED);
    await runPromise(runNasBackup({ dataDir, restic, otherFolders: [], now: NIGHT, modulesRoot }));
    const night = await snapshotFiles(restic, (await runPromise(restic.snapshots(SNAPSHOT_TAG))).at(-1)!.short_id);
    const exported = await snapshotFiles(restic, (await runPromise(restic.snapshots(EXPORTS_TAG))).at(-1)!.short_id);
    for (const files of [night, exported]) {
      expect(files).toContain("/platform-exports/made-up/mac/chat.db");
      expect(files.filter((file) => file.includes(".lock/"))).toEqual([]);
    }
    expect(night.filter((file) => file.includes("/Attachments/"))).toEqual([]);
    expect(exported).toContain(`/${STAGED}/0a/one.jpg`);
    // The module, a live process not the backup, holds the lock as it clears the folder: tonight it is left out.
    await put(`${STAGED}/0b/two.jpg`, "another made-up attachment on its way in");
    await put(`${stagedLock(STAGED)}/lock`, String(process.ppid));
    const lines: string[] = [];
    await runPromise(runNasBackup({ dataDir, restic, otherFolders: [], now: NIGHT + 86_400_000, modulesRoot, log: (line) => lines.push(line) }));
    const held = await snapshotFiles(restic, (await runPromise(restic.snapshots(EXPORTS_TAG))).at(-1)!.short_id);
    expect(held.filter((file) => file.includes("/Attachments/") || file.includes(".lock/"))).toEqual([]);
    expect(lines).toContain(`${STAGED}: its module is clearing it, so tonight's snapshot of the exports leaves it out`);
  });
});

describe("what a module stages files in", () => {
  it("and the files it writes for a moment are left out of the night's snapshot at their paths in the archive's folder", async () => {
    const passing = ["seedling-job/lock", "platform-exports/made-up/.copying-mac"];
    const { excludes } = await backupTargets(dataDir, [], await checkoutStaging(STAGED, passing));
    const real = await realpath(dataDir);
    expect(excludes).toEqual(expect.arrayContaining([STAGED, stagedLock(STAGED), ...passing].map((path) => join(real, path))));
    await expect(archiveExcludes(settings(), await checkoutStaging(STAGED, ["modules/seedling/lock"]))).rejects.toThrow("the seedling module writes modules/seedling/lock for a moment, which is not a folder of the archive's folder outside modules/");
  });

  it("is left out with the core's own, and must be a folder of the archive's outside modules/", async () => {
    expect(await archiveExcludes(settings(), await checkoutStaging(STAGED))).toEqual(expect.arrayContaining([STAGED, stagedLock(STAGED)]));
    for (const wrong of ["/elsewhere", "../outside", "modules/seedling/incoming"]) {
      await expect(archiveExcludes(settings(), await checkoutStaging(wrong))).rejects.toThrow(`the seedling module stages files in ${wrong}, which is not a folder of the archive's folder outside modules/`);
    }
  });
});
