// Where the archive's folder is (dataHome.ts): LIFE_ARCHIVE_DATA from the environment, then .env.local, and nowhere
// else: with none named there is no folder, and what needs one refuses; its old name FRIEND_MAP_DATA is refused wherever
// it is set. Every folder here
// is made up, under a temporary one, and none in the home folder is ever named, made or read.

import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ArchiveNameRetired, ArchiveNotNamed, archiveFolder, archivesOf, archiveUrl, envSetting, jobNode, jobPath, namedArchiveFolder, pathSetting, sameFolder } from "./dataHome.ts";

let root: string;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "life-archive-data-home-"));
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

const envLocal = (text: string) => writeFile(join(root, ".env.local"), text);

describe("archiveFolder", () => {
  it("is none with nothing named: it refuses in one sentence, naming the checkout and its .env.local", () => {
    expect(namedArchiveFolder({ root, env: {} })).toBeNull();
    expect(() => archiveFolder({ root, env: {} })).toThrow(ArchiveNotNamed);
    expect(() => archiveFolder({ root, env: {} })).toThrow(`No archive's folder is named for the checkout at ${root}: if it is the checkout that serves your archive, write LIFE_ARCHIVE_DATA=<the archive's folder> into ${join(root, ".env.local")}; otherwise run it with LIFE_ARCHIVE_DATA set to a testing folder (npm run testing-data -- <folder> makes one).`);
    // The checkout as REPO names it, with its closing slash, is said without it.
    expect(() => archiveFolder({ root: `${root}/`, env: {} })).toThrow(`for the checkout at ${root}: `);
  });

  it("is none in a checkout that holds a real data/, a link at data/, a linked worktree or a main checkout: nothing but a name finds it", async () => {
    await mkdir(join(root, "data"));
    expect(namedArchiveFolder({ root, env: {} })).toBeNull();
    await rm(join(root, "data"), { recursive: true });
    await mkdir(join(root, "moved"));
    await symlink(join(root, "moved"), join(root, "data"));
    expect(namedArchiveFolder({ root, env: {} })).toBeNull();
    await writeFile(join(root, ".git"), "gitdir: /srv/life-archive/.git/worktrees/one\n");
    expect(namedArchiveFolder({ root, env: {} })).toBeNull();
    await envLocal("LIFE_ARCHIVE_DATA=/srv/named\n");
    expect(archiveFolder({ root, env: {} })).toBe("/srv/named");
    await rm(join(root, ".git"));
    await rm(join(root, ".env.local"));
    await mkdir(join(root, ".git"));
    expect(namedArchiveFolder({ root, env: {} })).toBeNull();
  });

  it("reads .env.local, so nothing need be exported", async () => {
    await envLocal("LIFE_ARCHIVE_ALLOWED_HOSTS=example.test\n# the life archive\nLIFE_ARCHIVE_DATA=/srv/life-archive/data\n");
    expect(archiveFolder({ root, env: {} })).toBe("/srv/life-archive/data");
  });

  it("takes .env.local's paths from the repository, and ~/ as the home folder, quoted or not", async () => {
    await envLocal("LIFE_ARCHIVE_DATA=own\n");
    expect(archiveFolder({ root, env: {} })).toBe(join(root, "own"));
    await envLocal('LIFE_ARCHIVE_DATA="~/life-archive/data"\n');
    expect(archiveFolder({ root, env: {} })).toBe(join(homedir(), "life-archive", "data"));
  });

  it("refuses FRIEND_MAP_DATA, its old name, wherever it is set, naming LIFE_ARCHIVE_DATA, and never passes it over for a folder named", async () => {
    await envLocal("FRIEND_MAP_DATA=/srv/old-archive\nLIFE_ARCHIVE_DATA=/srv/life-archive\n");
    expect(() => archiveFolder({ root, env: {} })).toThrow(ArchiveNameRetired);
    expect(() => namedArchiveFolder({ root, env: {} })).toThrow(`FRIEND_MAP_DATA is set in ${join(root, ".env.local")}, and is no name of the archive's folder any more: name it LIFE_ARCHIVE_DATA instead, and unset FRIEND_MAP_DATA.`);
    await envLocal("LIFE_ARCHIVE_DATA=/srv/life-archive\n");
    // A habit of the old name in the environment never runs on the real archive .env.local names.
    expect(() => archiveFolder({ root, env: { FRIEND_MAP_DATA: "/tmp/old-archive-testing" } })).toThrow("FRIEND_MAP_DATA is set in the environment");
    expect(() => archiveFolder({ root, env: { FRIEND_MAP_DATA: "/tmp/old", LIFE_ARCHIVE_DATA: "/tmp/new" } })).toThrow(ArchiveNameRetired);
    // Set empty, it is set to nothing, and names nothing.
    expect(archiveFolder({ root, env: { FRIEND_MAP_DATA: "" } })).toBe("/srv/life-archive");
  });

  it("reads the environment before .env.local", async () => {
    await envLocal("LIFE_ARCHIVE_DATA=/srv/life-archive\n");
    expect(archiveFolder({ root, env: { LIFE_ARCHIVE_DATA: "/tmp/archive" } })).toBe("/tmp/archive");
  });

  it("runs on a testing folder alone when the environment names it, whatever .env.local names", async () => {
    await envLocal("LIFE_ARCHIVE_DATA=/srv/life-archive\n");
    expect(archiveFolder({ root, env: { LIFE_ARCHIVE_DATA: "/tmp/archive-testing" } })).toBe("/tmp/archive-testing");
  });

  it("passes over a setting left empty: one left empty everywhere names none", async () => {
    await envLocal("LIFE_ARCHIVE_DATA=/srv/life-archive\n");
    expect(archiveFolder({ root, env: { LIFE_ARCHIVE_DATA: "" } })).toBe("/srv/life-archive");
    await envLocal("LIFE_ARCHIVE_DATA=\n");
    expect(namedArchiveFolder({ root, env: {} })).toBeNull();
    expect(() => archiveFolder({ root, env: {} })).toThrow(ArchiveNotNamed);
  });
});

describe("archivesOf", () => {
  /** git in `cwd`, quietly, with no hook and no one's own configuration. */
  const git = (cwd: string, ...args: string[]) =>
    execFileSync("git", ["-c", "core.hooksPath=/dev/null", "-c", "user.name=Sample", "-c", "user.email=sample@example.test", ...args], { cwd, stdio: "ignore", env: { PATH: process.env.PATH, HOME: root, GIT_CONFIG_NOSYSTEM: "1" } });

  it("is the folders named alone: none with nothing named, and the checkout's own when it names one", async () => {
    expect(archivesOf({ root, env: {} })).toEqual([]);
    await envLocal("LIFE_ARCHIVE_DATA=/srv/life-archive\n");
    expect(archivesOf({ root, env: {} })).toEqual(["/srv/life-archive"]);
    // A testing folder the environment names is one more, and hides it not.
    expect(archivesOf({ root, env: { LIFE_ARCHIVE_DATA: "/tmp/archive-testing" } })).toEqual(["/tmp/archive-testing", "/srv/life-archive"]);
  });

  it("in a linked worktree that names none, is the folder its main checkout names, and none when that names none either", async () => {
    const main = join(root, "main");
    const tree = join(root, "tree");
    await mkdir(main);
    git(main, "init", "-q");
    git(main, "commit", "-q", "--allow-empty", "-m", "A start");
    git(main, "worktree", "add", "-q", tree);
    expect(archivesOf({ root: tree, env: {} })).toEqual([]);
    await writeFile(join(main, ".env.local"), "LIFE_ARCHIVE_DATA=/srv/life-archive\n");
    expect(archivesOf({ root: tree, env: {} })).toEqual(["/srv/life-archive"]);
    // Its own named beside it, first; the one name once.
    await writeFile(join(tree, ".env.local"), "LIFE_ARCHIVE_DATA=/tmp/archive-testing\n");
    expect(archivesOf({ root: tree, env: {} })).toEqual(["/tmp/archive-testing", "/srv/life-archive"]);
    await writeFile(join(tree, ".env.local"), "LIFE_ARCHIVE_DATA=/srv/life-archive\n");
    expect(archivesOf({ root: tree, env: {} })).toEqual(["/srv/life-archive"]);
    // The environment naming a testing folder hides neither the main checkout's nor the worktree's own.
    expect(archivesOf({ root: tree, env: { LIFE_ARCHIVE_DATA: "/tmp/archive-testing" } })).toEqual(["/tmp/archive-testing", "/srv/life-archive"]);
    await writeFile(join(tree, ".env.local"), "LIFE_ARCHIVE_DATA=/tmp/archive-own\n");
    expect(archivesOf({ root: tree, env: { LIFE_ARCHIVE_DATA: "/tmp/archive-testing" } })).toEqual(["/tmp/archive-testing", "/tmp/archive-own", "/srv/life-archive"]);
    // The worktree itself names no folder: what it opens it refuses.
    await rm(join(tree, ".env.local"));
    expect(() => archiveFolder({ root: tree, env: {} })).toThrow(ArchiveNotNamed);
  });
});

describe("envSetting and archiveUrl", () => {
  it("read the environment, then .env.local, passing over a setting left empty", async () => {
    await envLocal("LIFE_ARCHIVE_URL=http://127.0.0.1:4651\nLIFE_ARCHIVE_ALLOWED_HOSTS=\n");
    expect(envSetting("LIFE_ARCHIVE_URL", { root, env: {} })).toBe("http://127.0.0.1:4651");
    expect(envSetting("LIFE_ARCHIVE_URL", { root, env: { LIFE_ARCHIVE_URL: "http://127.0.0.1:4652" } })).toBe("http://127.0.0.1:4652");
    expect(envSetting("LIFE_ARCHIVE_ALLOWED_HOSTS", { root, env: {} })).toBeUndefined();
    expect(archiveUrl({ root, env: { LIFE_ARCHIVE_URL: "" } })).toBe("http://127.0.0.1:4651");
  });

  it("put the archive's server on port 4650 of this Mac, with nothing set", () => {
    expect(archiveUrl({ root, env: {} })).toBe("http://127.0.0.1:4650");
  });

  it("read a path setting's ~/ as the home folder", () => {
    expect(pathSetting("FIRSTMATE_HOME", { root, env: { FIRSTMATE_HOME: "~/firstmate" } })).toBe(join(homedir(), "firstmate"));
    expect(pathSetting("FIRSTMATE_HOME", { root, env: {} })).toBeUndefined();
  });

  it("run a job's agent on LIFE_ARCHIVE_NODE, else this Node, that Node's folder first on its PATH", () => {
    expect(jobNode({ root, env: {} })).toBe(process.execPath);
    expect(jobNode({ root, env: { LIFE_ARCHIVE_NODE: "~/shims/node" } })).toBe(join(homedir(), "shims", "node"));
    expect(jobPath("/opt/shims/node", "/opt/tools").split(":").slice(0, 3)).toEqual(["/opt/shims", "/opt/tools", "/opt/homebrew/bin"]);
  });
});

describe("sameFolder", () => {
  it("is one folder however it is reached, and paths that do not exist as written", async () => {
    await mkdir(join(root, "archive"));
    await symlink(join(root, "archive"), join(root, "link"));
    expect(sameFolder(join(root, "link"), join(root, "archive", "."))).toBe(true);
    expect(sameFolder(join(root, "archive"), join(root, "other"))).toBe(false);
    expect(sameFolder(join(root, "gone", "x", ".."), join(root, "gone"))).toBe(true);
  });
});
