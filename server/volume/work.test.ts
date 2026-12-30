// What the unlock page asks of diskutil, with a stand-in for it that keeps a made-up volume's state and a folder for its
// mount point. The owner's ask: the page sets the passphrase the first time and unlocks after that, on that volume alone.
// Each case is a way a volume was taken for ready when it was not; that diskutil itself does as the stand-in says is
// proved on a disk image (docs/locked-volume.md).

import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect, Fiber } from "effect";
import { TestClock } from "effect/testing";
import { afterEach, beforeEach, expect, it } from "vitest";
import { RunFailed } from "../childProcess.ts";
import { SETTING_UP, type VolumeState } from "./volume.ts";
import { type Disk, setPassphrase, stateForPage, unlock } from "./work.ts";

const PASSPHRASE = "made-up words for a lock";

let root: string;
let volume: { uuid: string; root: string };
let state: VolumeState;
/** The verbs asked of diskutil, in order. */
let asked: string[];
/** How many locks a program with a file open there refuses, and whether one unmounts without locking. */
let busy: number;
let unmountsOnly: boolean;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "life-archive-work-"));
  volume = { uuid: "ED1CF3CD-C741-4B22-8845-C066F393A5FD", root };
  [state, asked, busy, unmountsOnly] = [{ is: "no-passphrase", mounted: true }, [], 0, false];
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

const disk: Disk = {
  state: () => state,
  ask: (args, input) =>
    Effect.suspend(() => {
      const verb = args[0] === "apfs" ? args[1]! : args[0]!;
      asked.push(verb);
      if (verb === "mount") state = { is: "no-passphrase", mounted: true };
      if (verb === "encryptVolume") state = { is: "open" };
      if (verb === "lockVolume") {
        if (busy-- > 0) return Effect.fail(new RunFailed({ message: "a file is open", code: 1 }));
        state = { is: unmountsOnly ? "unmounted" : "locked" };
      }
      if (verb === "unlockVolume") {
        if (state.is !== "locked") return Effect.fail(new RunFailed({ message: "it is not locked", code: 1 }));
        if (input !== PASSPHRASE) return Effect.fail(new RunFailed({ message: "Passphrase incorrect or user does not exist", code: 1 }));
        state = { is: "open" };
      }
      return Effect.void;
    }),
};

/** What `work` came to, a refusal as its words, with the seconds between tries passing at once. */
const outcome = (work: Effect.Effect<void, { message: string }>): Promise<string> =>
  Effect.runPromise(
    Effect.gen(function* () {
      const working = yield* Effect.forkChild(work.pipe(Effect.as("done"), Effect.catch((error) => Effect.succeed(error.message))), { startImmediately: true });
      yield* TestClock.adjust(60_000);
      return yield* Fiber.join(working);
    }).pipe(Effect.provide(TestClock.layer())),
  );
const shown = () => Effect.runPromise(stateForPage(volume, join(root, "life-archive"), disk)).then(({ is }) => is);

it("sets the first passphrase on an empty volume and locks it, and the first unlock alone makes it the archive's", async () => {
  state = { is: "no-passphrase", mounted: false };
  mkdirSync(join(root, ".fseventsd"));
  expect(await outcome(setPassphrase(volume, PASSPHRASE, disk))).toBe("done");
  expect(asked).toEqual(["mount", "encryptVolume", "lockVolume"]);
  expect(existsSync(join(root, SETTING_UP))).toBe(true);
  expect(await outcome(unlock(volume, "other made-up words", disk))).toBe("That passphrase is not right.");
  expect(existsSync(join(root, SETTING_UP))).toBe(true);
  expect(await outcome(unlock(volume, PASSPHRASE, disk))).toBe("done");
  expect(readdirSync(root)).toEqual([".fseventsd"]);
  expect(await shown()).toBe("no-archive");
  mkdirSync(join(root, "life-archive"));
  expect(await shown()).toBe("open");
});

it("gives a volume that holds files no passphrase, and writes nothing to it", async () => {
  writeFileSync(join(root, "someone's own"), "made up");
  expect(await outcome(setPassphrase(volume, PASSPHRASE, disk))).toContain("already holds files, so nothing was changed");
  expect([asked, readdirSync(root)]).toEqual([[], ["someone's own"]]);
});

// The owner's ask: the page alone opens the archive from the phone, so a disk of the same name may not leave it where no
// press of the page's brings it back.
it("changes nothing when another disk has its place, and goes on once that is ejected", async () => {
  let taken = true;
  const beside: Disk = {
    ...disk,
    ask: (args, input) =>
      disk.ask(args, input).pipe(
        Effect.tap(() =>
          Effect.sync(() => {
            const verb = args[0] === "apfs" ? args[1] : args[0];
            if (verb === "unmount") state = { is: "no-passphrase", mounted: false };
            if (taken && (verb === "mount" || verb === "unlockVolume")) state = { is: "elsewhere", at: `${root} 1` };
          }),
        ),
      ),
  };
  state = { is: "no-passphrase", mounted: false };
  expect(await outcome(setPassphrase(volume, PASSPHRASE, beside))).toContain("Another disk is in the archive's place, so nothing was changed");
  expect([asked, readdirSync(root), await shown()]).toEqual([["mount", "unmount"], [], "no-passphrase"]);
  taken = false;
  expect(await outcome(setPassphrase(volume, PASSPHRASE, beside))).toBe("done");
  taken = true;
  expect(await outcome(unlock(volume, PASSPHRASE, beside))).toContain("Another disk is in the archive's place, so the archive was locked again");
  expect(await shown()).toBe("locked");
  taken = false;
  expect(await outcome(unlock(volume, PASSPHRASE, beside))).toBe("done");
});

// The same ask: the page may not say the archive is locked when it is not, nor hide what brings it back.
it.each([["stays in use", "elsewhere", () => void (busy = 1000)], ["is unmounted with its key still held", "unmounted", () => void (unmountsOnly = true)]])("does not say it was locked again beside another disk when it %s", async (_what, left, make) => {
  const beside: Disk = { ...disk, ask: (args, input) => disk.ask(args, input).pipe(Effect.tap(() => Effect.sync(() => void (args[1] === "unlockVolume" && (state = { is: "elsewhere", at: `${root} 1` }))))) };
  state = { is: "locked" };
  make();
  const said = await outcome(unlock(volume, PASSPHRASE, beside));
  expect(said).toContain("could not be locked again. Eject the other disk, then restart the Mac");
  expect(await shown()).toBe(left);
});

it("does not say nothing was changed when its own volume could not be put back beside another disk", async () => {
  state = { is: "no-passphrase", mounted: false };
  const stuck: Disk = { ...disk, ask: (args) => (args[0] === "mount" ? Effect.sync(() => void (state = { is: "elsewhere", at: `${root} 1` })) : Effect.fail(new RunFailed({ message: "a file is open", code: 1 }))) };
  expect(await outcome(setPassphrase(volume, PASSPHRASE, stuck))).toContain("could not be put back. Eject the other disk, then restart the Mac");
});

it("is not set until diskutil says the volume is locked, asked again while a program holds it", async () => {
  busy = 3;
  expect(await outcome(setPassphrase(volume, PASSPHRASE, disk))).toBe("done");
  expect(asked.filter((verb) => verb === "lockVolume")).toHaveLength(4);
});

it.each([["stays in use", () => (busy = 1000)], ["is unmounted with its key still held", () => (unmountsOnly = true)]])("says so when it %s, and what is there stays unproven", async (_what, make) => {
  make();
  expect(await outcome(setPassphrase(volume, PASSPHRASE, disk))).toContain("still in use, so the passphrase could not be checked");
  // Never by force, which would unmount it and leave its key held.
  expect(new Set(asked)).toEqual(new Set(["encryptVolume", "lockVolume"]));
  if (state.is === "open") expect(await shown()).toBe("unproven");
  expect(existsSync(join(root, SETTING_UP))).toBe(true);
});

it("locks one left open since its passphrase was set, or unmounted, before it takes a passphrase", async () => {
  writeFileSync(join(root, SETTING_UP), "");
  state = { is: "open" };
  expect(await outcome(unlock(volume, "other made-up words", disk))).toBe("That passphrase is not right.");
  expect(asked).toEqual(["lockVolume", "unlockVolume"]);
  [state, asked] = [{ is: "unmounted" }, []];
  expect(await outcome(unlock(volume, PASSPHRASE, disk))).toBe("done");
  expect(asked).toEqual(["lockVolume", "unlockVolume"]);
});

it("changes nothing when the page is only looked at", async () => {
  writeFileSync(join(root, SETTING_UP), "");
  for (const now of [{ is: "open" }, { is: "unmounted" }, { is: "no-passphrase", mounted: false }] satisfies VolumeState[]) {
    state = now;
    await shown();
  }
  expect([asked, readdirSync(root)]).toEqual([[], [SETTING_UP]]);
});
