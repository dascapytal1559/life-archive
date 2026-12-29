// A file locked to the archive machine's key (lock.ts), on made-up bytes in a temporary folder: opened whole by that
// key, refused by another, refused when changed or cut short, and no plaintext left behind by a refusal.

import { randomBytes } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, truncateSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { lockFile, newLockKeys, unlockFile } from "./lock.ts";

const scratch = mkdtempSync(join(tmpdir(), "locked-"));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));
const keys = newLockKeys();

describe("a locked export", () => {
  it("opens whole with the key it was locked to, and holds none of its bytes in the clear", async () => {
    const plain = join(scratch, "instagram-made-up.zip");
    const bytes = randomBytes(1_500_000);
    writeFileSync(plain, bytes);
    await lockFile(plain, `${plain}.locked`, keys.publicKey);
    expect(readFileSync(`${plain}.locked`).includes(bytes.subarray(1000, 1064))).toBe(false);
    await unlockFile(`${plain}.locked`, join(scratch, "opened.zip"), keys.privateKey);
    expect(readFileSync(join(scratch, "opened.zip")).equals(bytes)).toBe(true);
    expect(statSync(`${plain}.locked`).mode & 0o007).toBe(0);
  }, 30_000);

  it("is refused by another key, and when changed or cut short, leaving no plaintext", async () => {
    const plain = join(scratch, "facebook-made-up.zip");
    writeFileSync(plain, randomBytes(200_000));
    await lockFile(plain, `${plain}.locked`, keys.publicKey);
    await expect(unlockFile(`${plain}.locked`, join(scratch, "other.zip"), newLockKeys().privateKey)).rejects.toThrow(/not locked to this key/);
    const changed = readFileSync(`${plain}.locked`);
    changed[changed.length - 100] ^= 1;
    writeFileSync(join(scratch, "changed.locked"), changed);
    await expect(unlockFile(join(scratch, "changed.locked"), join(scratch, "changed.zip"), keys.privateKey)).rejects.toThrow(/did not open whole/);
    expect(existsSync(join(scratch, "changed.zip.part"))).toBe(false);
    expect(existsSync(join(scratch, "changed.zip"))).toBe(false);
    truncateSync(`${plain}.locked`, 100);
    await expect(unlockFile(`${plain}.locked`, join(scratch, "short.zip"), keys.privateKey)).rejects.toThrow(/cut short|not locked/);
    writeFileSync(join(scratch, "plain.txt"), "not locked");
    await expect(unlockFile(join(scratch, "plain.txt"), join(scratch, "x"), keys.privateKey)).rejects.toThrow(/is not a locked file/);
  }, 60_000);
});
