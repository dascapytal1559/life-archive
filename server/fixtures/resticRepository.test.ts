// A test's restic repository (resticRepository.ts, resticKey.ts): Poly1305 as RFC 8439 gives it; the copy is a
// repository restic opens with its made-up password and a cheap key, refuses with any other, and finds whole; the key
// is never rewritten under a password that is not its own.

import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { findRestic } from "../archive/nasBackup.ts";
import { CHEAP_SCRYPT, cheapenKey, poly1305, TEST_KEY_OWNER } from "./resticKey.ts";
import { copyTestRepository, TEST_REPOSITORY_PASSWORD } from "./resticRepository.ts";

const resticBin = (() => {
  try {
    return findRestic();
  } catch {
    return null;
  }
})();

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "life-archive-restic-repository-"));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

it("tags as RFC 8439 does", () => {
  // Its section 2.5.2, the message as its bytes.
  const key = Buffer.from("85d6be7857556d337f4452fe42d506a80103808afb0db2fd4abff6af4149f51b", "hex");
  const message = Buffer.from("43727970746f6772617068696320466f72756d2052657365617263682047726f7570", "hex");
  expect(poly1305(message, key).toString("hex")).toBe("a8061dc1305136c6c22b8baf0c0127a9");
});

describe.skipIf(!resticBin)("a test's repository", () => {
  /** restic on the repository at `<root>/repo`, with `password`: its status and what it said. */
  const restic = (password: string, ...args: string[]) => {
    writeFileSync(join(root, "try-password"), password);
    return spawnSync(resticBin!, [...args, "--no-cache", "--repo", join(root, "repo"), "--password-file", join(root, "try-password")], { encoding: "utf8", env: { PATH: process.env.PATH ?? "", HOME: root } });
  };

  it("opens with its made-up password and its cheap key, is whole, and refuses another password", { timeout: 60_000 }, async () => {
    await copyTestRepository(resticBin!, root);
    expect(readFileSync(join(root, "password"), "utf8")).toBe(TEST_REPOSITORY_PASSWORD);
    const [key] = readdirSync(join(root, "repo", "keys"));
    expect(JSON.parse(readFileSync(join(root, "repo", "keys", key!), "utf8"))).toMatchObject({ ...CHEAP_SCRYPT, ...TEST_KEY_OWNER });
    expect(restic(TEST_REPOSITORY_PASSWORD, "check").status).toBe(0);
    const refused = restic("another made-up password", "cat", "config");
    expect(refused.status).not.toBe(0);
    expect(refused.stderr).toContain("wrong password");
  });

  it("is never rewritten under a password that is not its key's", { timeout: 60_000 }, async () => {
    // A copy of the run's template, its key restic's own format as an init leaves it, sealed under its made-up password.
    await copyTestRepository(resticBin!, root);
    const before = readdirSync(join(root, "repo", "keys"));
    const key = readFileSync(join(root, "repo", "keys", before[0]!));
    expect(() => cheapenKey(join(root, "repo"), "another made-up password")).toThrow("seal does not match");
    expect(readdirSync(join(root, "repo", "keys"))).toEqual(before);
    expect(readFileSync(join(root, "repo", "keys", before[0]!))).toEqual(key);
    expect(restic(TEST_REPOSITORY_PASSWORD, "check").status).toBe(0);
  });
});
