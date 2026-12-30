// The owner's ask: the sign-ins of an archive on a locked volume are in an owner-only file there, with no keychain. Every
// value here is made up.

import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { keepSignIn, printCommand, signInKept, signInsKept } from "./signInsFile.ts";

let folder: string;
let file: string;

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "life-archive-sign-ins-"));
  file = join(folder, "sign-ins.json");
});

afterEach(() => rmSync(folder, { recursive: true, force: true }));

it("keeps each service's values apart in one file its owner alone reads, and forgets the one asked", async () => {
  await Promise.all([keepSignIn(file, "life-archive-polar", "client", "1234:made-up"), keepSignIn(file, "life-archive-garmin", "key", "made-up-key")]);
  await keepSignIn(file, "life-archive-polar", "token", "77:made-up-token");
  expect(statSync(file).mode & 0o777).toBe(0o600);
  expect(readdirSync(folder).filter((name) => name.endsWith(".partial"))).toEqual([]);
  expect(signInsKept(file)).toHaveLength(3);
  await keepSignIn(file, "life-archive-polar", "client", null);
  expect(signInKept(file, "life-archive-polar", "client")).toBeNull();
  expect(signInKept(file, "life-archive-polar", "token")).toBe("77:made-up-token");
  expect(signInKept(file, "life-archive-garmin", "key")).toBe("made-up-key");
  expect(signInsKept(file).map(({ service, name }) => `${service} ${name}`).sort()).toEqual(["life-archive-garmin key", "life-archive-polar token"]);
});

it("never quotes a file it cannot read, which is full of secrets, nor writes over it", async () => {
  writeFileSync(file, '{"life-archive-polar": {"client": "1234:made-up"');
  expect(() => signInKept(file, "life-archive-polar", "client")).toThrow(/^the sign-ins' file cannot be read$/);
  await expect(keepSignIn(file, "life-archive-garmin", "key", "made-up-key")).rejects.toThrow("cannot be read");
});

it.skipIf(process.platform !== "darwin")("prints a value alone for restic, by a command that does not hold it", async () => {
  await keepSignIn(file, "life-archive-nas-backup", "restic", "made-up-password");
  const command = printCommand(file, "life-archive-nas-backup", "restic");
  expect(command).not.toContain("made-up-password");
  expect(execFileSync("/bin/sh", ["-c", command], { encoding: "utf8" }).trim()).toBe("made-up-password");
});
