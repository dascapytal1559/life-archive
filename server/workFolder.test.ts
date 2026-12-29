// A run's work folder (workFolder.ts): its own, named by its run and its process, in the folder given (made if need
// be); one a process that has stopped left is removed as the next is opened, and one a running process holds, or a
// folder not named as work folders are, is left.

import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openWorkFolder } from "./workFolder.ts";

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "life-archive-work-folder-"));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe("a run's work folder", () => {
  it("is its own, named by its run and its process, in the folder given, made if need be", async () => {
    const folder = join(dir, "pond", ".incoming");
    const work = await openWorkFolder(folder, "made-up-run");
    expect(dirname(work)).toBe(folder);
    expect(basename(work).startsWith(`made-up-run-${process.pid}-`)).toBe(true);
    expect(await readdir(work)).toEqual([]);
  });

  it("clears what a stopped process left, and keeps a running process's and what is not a work folder", async () => {
    const folder = join(dir, "incoming");
    await mkdir(folder);
    // A process that has ended, and this test's parent, still running.
    const stopped = `made-up-run-${spawnSync(process.execPath, ["-e", ""]).pid}-left`;
    const going = `made-up-run-${process.ppid}-going`;
    for (const name of [stopped, going, "not-a-work-folder"]) await mkdir(join(folder, name));
    const work = await openWorkFolder(folder, "another-run");
    expect((await readdir(folder)).sort()).toEqual([basename(work), going, "not-a-work-folder"].sort());
  });
});
