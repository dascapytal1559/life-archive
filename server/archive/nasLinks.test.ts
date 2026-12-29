// A link at the top of the archive's folder (nasLinks.ts), as the owner's vault is one into a cloud drive: followed, what
// it points at in the night's snapshot at its path beside the link, and a restore bringing both back; a link pointing
// into the archive's folder or at a folder holding it taken as the link alone; the files the Mac has only in its
// cloud drive counted; one whose folder does not answer (as one does while macOS asks whether the job may reach iCloud
// Drive; here, a folder it may not read) or is not there, or would land on a name already in the snapshot, left out that night, failing the run and forgetting nothing. The repository is a folder of the test's, its password in a file, as in nasBackup.test.ts. A
// placeholder of iCloud Drive cannot be made here: that restic leaves one out is restic's (`--exclude-cloud-files`).

import { existsSync } from "node:fs";
import { chmod, mkdir, mkdtemp, readlink, realpath, rename, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { Effect } from "effect";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { runPromise } from "../effectRuntime.ts";
import { copyTestRepository } from "../fixtures/resticRepository.ts";
import { backupTargets, findRestic, FolderRepository, type PasswordStore, Restic, runNasBackup } from "./nasBackup.ts";
import { followedLinks, ONLINE_ONLY, onlineOnly, reachable } from "./nasLinks.ts";

const NIGHT = Date.parse("2026-10-16T03:00:00+11:00");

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
/** A checkout with no module, so nothing is left out but the core's own. */
let modulesRoot: string;

async function put(path: string, text: string, under = dataDir): Promise<void> {
  await mkdir(join(under, path, ".."), { recursive: true });
  await writeFile(join(under, path), text);
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "nas-links-"));
  dataDir = join(root, "data");
  modulesRoot = join(root, "checkout");
  await mkdir(join(modulesRoot, "modules"), { recursive: true });
  await mkdir(dataDir, { recursive: true });
  const core = new DatabaseSync(join(dataDir, "core.sqlite"));
  core.exec("CREATE TABLE made_up (id INTEGER PRIMARY KEY)");
  core.close();
  await put("connectors/telegram.json", "{}");
  // The owner's vault, in a made-up cloud drive, linked from the archive's folder.
  await put("Journals/2026-10-15.md", "a made-up day", join(root, "cloud", "Vault"));
  await symlink(join(root, "cloud", "Vault"), join(dataDir, "Vault"));
});

afterEach(() => rm(root, { recursive: true, force: true }));

/** The files in a snapshot, from its root. */
async function snapshotFiles(restic: Restic, snapshot = "latest"): Promise<string[]> {
  const lines = JSON.parse(`[${(await runPromise(restic.run(["ls", "--json", snapshot]))).trim().split("\n").join(",")}]`) as { type?: string; path?: string; struct_type?: string }[];
  return lines.filter((l) => l.struct_type === "node" && l.type === "file").map((l) => l.path!).sort();
}

describe("the links at the top of the archive's folder", () => {
  it("follows one to a folder outside it, one whose target is not there too, and takes as the link alone one pointing into it or at a folder holding it", async () => {
    await symlink(join(root, "gone"), join(dataDir, "Gone"));
    await symlink(join(dataDir, "connectors"), join(dataDir, "Inside"));
    await symlink(root, join(dataDir, "Above"));
    const real = await realpath(root);
    expect(await followedLinks(await realpath(dataDir), ["Above", "Gone", "Inside", "Vault", "connectors", "core.sqlite"])).toEqual([
      { entry: "Above", to: root, folder: null },
      { entry: "Gone", to: join(root, "gone"), folder: join(root, "gone") },
      { entry: "Inside", to: join(dataDir, "connectors"), folder: null },
      { entry: "Vault", to: join(root, "cloud", "Vault"), folder: join(real, "cloud", "Vault") },
    ]);
  });

  it("names what a link points at as a target beside the link, landing at its path from the folder it shares with the archive's", async () => {
    const real = await realpath(root);
    const { targets, links } = await backupTargets(dataDir, [], modulesRoot);
    expect(targets).toEqual(["../../Vault", "../../connectors", "../../../cloud/Vault"]);
    expect(links).toEqual([{ entry: "Vault", to: join(root, "cloud", "Vault"), folder: join(real, "cloud", "Vault"), target: "../../../cloud/Vault", path: "/cloud/Vault", alone: null }]);
  });

  it("takes as the link alone one whose folder would land on a name already there, what two links point at once, and one of the other folders as that folder", async () => {
    const real = await realpath(root);
    await put("note.md", "a made-up note", join(root, "Beside"));
    await put("note.md", "a made-up note", join(root, "notes"));
    await symlink(join(root, "Beside"), join(dataDir, "Beside"));
    await symlink(join("..", "Dangling"), join(dataDir, "Dangling"));
    await symlink(join(root, "cloud", "Vault"), join(dataDir, "Journal"));
    await symlink(join(root, "notes"), join(dataDir, "Notes"));
    const { targets, links } = await backupTargets(dataDir, [{ folder: join(root, "notes"), exclude: [] }], modulesRoot);
    expect(targets).toEqual(["../../Beside", "../../Dangling", "../../Journal", "../../Notes", "../../Vault", "../../connectors", "../../../cloud/Vault", "../../../notes"]);
    expect(links.map(({ entry, folder, target, path, alone }) => [entry, folder, target, path, alone])).toEqual([
      ["Beside", join(real, "Beside"), null, "/Beside", "clash"],
      ["Dangling", join(real, "Dangling"), null, "/Dangling", "clash"],
      ["Journal", join(real, "cloud", "Vault"), "../../../cloud/Vault", "/cloud/Vault", null],
      ["Notes", join(real, "notes"), null, "/notes", "taken"],
      ["Vault", join(real, "cloud", "Vault"), "../../../cloud/Vault", "/cloud/Vault", null],
    ]);
  });

  it("finds a folder reachable that lists, and none that is not there or may not be read", async () => {
    expect(await Effect.runPromise(reachable(join(root, "cloud", "Vault")))).toBe(true);
    expect(await Effect.runPromise(reachable(join(root, "not-there")))).toBe(false);
  });

  it("counts the files the Mac has only in its cloud drive on macOS alone: none in a folder of plain files", async () => {
    expect(await Effect.runPromise(onlineOnly(join(root, "cloud", "Vault"), "linux"))).toBeNull();
    if (process.platform === "darwin") {
      expect(await Effect.runPromise(onlineOnly(join(root, "cloud", "Vault")))).toBe(0);
      expect(ONLINE_ONLY).toEqual(["--exclude-cloud-files"]);
    }
    expect(await Effect.runPromise(onlineOnly(join(root, "not-there"), "darwin"))).toBeNull();
  });
});

describe.skipIf(!resticBin)("a night's snapshot with the vault linked in", () => {
  it("holds the vault's files at their path and the link as a link, and a restore brings both back", { timeout: 120_000 }, async () => {
    await copyTestRepository(resticBin!, root);
    const restic = new Restic(resticBin!, new FolderRepository(join(root, "repo")), new FilePasswordStore(join(root, "password")), ["--no-cache", "--no-lock"]);
    const lines: string[] = [];
    await runPromise(runNasBackup({ dataDir, restic, otherFolders: [], now: NIGHT, modulesRoot, log: (line) => lines.push(line) }));
    expect(await snapshotFiles(restic)).toEqual(["/cloud/Vault/Journals/2026-10-15.md", "/connectors/telegram.json", "/core.sqlite"]);
    expect(lines).toContain(`taking Vault, a link, and what it points at, ${join(await realpath(root), "cloud", "Vault")}, as /cloud/Vault`);
    // Nothing there is only in a cloud drive, so nothing is said of it.
    expect(lines.filter((line) => line.includes("cloud drive"))).toEqual([]);
    await runPromise(restic.run(["restore", "latest", "--target", join(root, "restored")]));
    expect(await readlink(join(root, "restored", "Vault"))).toBe(join(root, "cloud", "Vault"));
    expect(existsSync(join(root, "restored", "cloud", "Vault", "Journals", "2026-10-15.md"))).toBe(true);
    // A dry run says so too, and takes nothing.
    const dry: string[] = [];
    await runPromise(runNasBackup({ dataDir, restic, otherFolders: [], now: NIGHT + 86_400_000, modulesRoot, dryRun: true, log: (line) => dry.push(line) }));
    expect(dry).toContain(`would take Vault, a link, and what it points at, ${join(await realpath(root), "cloud", "Vault")}, as /cloud/Vault`);
  });

  it("forgets nothing, and fails, on a night the vault it points at is not there", { timeout: 120_000 }, async () => {
    await copyTestRepository(resticBin!, root);
    const restic = new Restic(resticBin!, new FolderRepository(join(root, "repo")), new FilePasswordStore(join(root, "password")), ["--no-cache", "--no-lock"]);
    await runPromise(runNasBackup({ dataDir, restic, otherFolders: [], now: NIGHT, modulesRoot }));
    await rename(join(root, "cloud", "Vault"), join(root, "cloud", "Renamed"));
    // As many nights on as would have forgotten the last snapshot that holds the vault.
    for (const night of [1, 9]) await expect(runPromise(runNasBackup({ dataDir, restic, otherFolders: [], now: NIGHT + night * 86_400_000, modulesRoot }))).rejects.toThrow(/Vault, which Vault links to, is not there or did not answer .*no snapshot was forgotten/);
    expect(await runPromise(restic.snapshots())).toHaveLength(3);
  });

  it("takes the link alone, everything else too, forgets nothing, and fails when the vault lies beside the archive's folder", { timeout: 120_000 }, async () => {
    await copyTestRepository(resticBin!, root);
    const restic = new Restic(resticBin!, new FolderRepository(join(root, "repo")), new FilePasswordStore(join(root, "password")), ["--no-cache", "--no-lock"]);
    await rename(join(root, "cloud", "Vault"), join(root, "Vault"));
    await rm(join(dataDir, "Vault"));
    await symlink(join(root, "Vault"), join(dataDir, "Vault"));
    const lines: string[] = [];
    const failed = runPromise(runNasBackup({ dataDir, restic, otherFolders: [], now: NIGHT, modulesRoot, log: (line) => lines.push(line) }));
    await expect(failed).rejects.toThrow(/Vault, which Vault links to, would be \/Vault in the snapshot, where something else already is .*: snapshot [0-9a-f]{8} holds the link alone, .*no snapshot was forgotten\.$/);
    expect(lines).toContain("forgot no snapshot, as what Vault links to was not taken");
    expect(await snapshotFiles(restic)).toEqual(["/connectors/telegram.json", "/core.sqlite"]);
  });

  it("takes the link alone on a night what it points at does not answer, forgets nothing, and fails saying why", { timeout: 120_000 }, async () => {
    await copyTestRepository(resticBin!, root);
    const restic = new Restic(resticBin!, new FolderRepository(join(root, "repo")), new FilePasswordStore(join(root, "password")), ["--no-cache", "--no-lock"]);
    await runPromise(runNasBackup({ dataDir, restic, otherFolders: [], now: NIGHT, modulesRoot }));
    const vault = join(root, "cloud", "Vault");
    await chmod(vault, 0o000);
    try {
      const lines: string[] = [];
      // Seven nights on, when the first would be forgotten on any other night.
      const failed = runPromise(runNasBackup({ dataDir, restic, otherFolders: [], now: NIGHT + 7 * 86_400_000, modulesRoot, log: (line) => lines.push(line) }));
      await expect(failed).rejects.toThrow(/Vault, which Vault links to, is not there or did not answer within 60 s: snapshot [0-9a-f]{8} holds the link alone, .*no snapshot was forgotten/);
      expect(lines).toContain("forgot no snapshot, as what Vault links to was not taken");
      // The night's snapshots of the archive's folder (restic.snapshots' own tag): the first is still there.
      expect(await runPromise(restic.snapshots())).toHaveLength(2);
      expect(await snapshotFiles(restic)).toEqual(["/connectors/telegram.json", "/core.sqlite"]);
    } finally {
      await chmod(vault, 0o755);
    }
  });
});
