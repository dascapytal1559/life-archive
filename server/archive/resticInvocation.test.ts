// A restic run's arguments (nasBackup.ts's resticInvocation): the archive's own Restic keeps restic's cache and takes
// its lock for every command; a test's, made with --no-cache and --no-lock, keeps no cache and takes no lock for a
// command that only reads, never for one that writes. Its password is read by its command alone.

import { Effect } from "effect";
import { expect, it } from "vitest";
import { FolderRepository, type PasswordStore, Restic, resticInvocation } from "./nasBackup.ts";

const passwords: PasswordStore = {
  command: "cat /made-up/password",
  has: () => Effect.succeed(true),
  store: () => Effect.void,
};
const repository = new FolderRepository("/made-up/repo");
const READS = [["snapshots", "--json"], ["restore", "made-up-id", "--target", "/made-up/out"], ["ls", "made-up-id"], ["cat", "config"], ["dump", "made-up-id", "a"], ["check"], ["list", "snapshots"]];
const WRITES = [["backup", "/made-up/folder"], ["forget", "made-up-id"], ["prune"], ["init"], ["unlock", "-q"], ["tag", "--add", "kept", "made-up-id"]];

it("takes restic's lock for every command and keeps its cache, unless made for a test", () => {
  const archive = new Restic("/made-up/restic", repository, passwords);
  for (const args of [...READS, ...WRITES]) expect(resticInvocation(archive, args).args).toEqual(["-r", repository.url, ...args]);
});

it("a test's takes no lock for a command that only reads, and keeps no cache", () => {
  const test = new Restic("/made-up/restic", repository, passwords, ["--no-cache", "--no-lock"]);
  for (const args of READS) expect(resticInvocation(test, args).args).toEqual(["-r", repository.url, "--no-cache", "--no-lock", ...args]);
  for (const args of WRITES) expect(resticInvocation(test, args).args).toEqual(["-r", repository.url, "--no-cache", ...args]);
});

it("reads the password by its command alone, never one the environment names", () => {
  const was = process.env.RESTIC_PASSWORD;
  process.env.RESTIC_PASSWORD = "made-up-password";
  try {
    const { env } = resticInvocation(new Restic("/made-up/restic", repository, passwords), ["snapshots"]);
    expect(env.RESTIC_PASSWORD_COMMAND).toBe("cat /made-up/password");
    expect(env.RESTIC_PASSWORD).toBeUndefined();
  } finally {
    if (was === undefined) delete process.env.RESTIC_PASSWORD;
    else process.env.RESTIC_PASSWORD = was;
  }
});
