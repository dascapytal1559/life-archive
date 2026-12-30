// What the unlock page asks of diskutil (lockPage.ts): the volume's first passphrase, and its unlock. The passphrase
// reaches diskutil on its standard input alone, so it is never an argument, in a file, in the environment or in a log,
// and what a failure says is diskutil's own words, which never quote it. The account the server runs as does both: an
// administrator's may, signed in or not, with no program of root's.
//
// Each reads the volume's state again after what it asked for and goes by that, never by diskutil's exit alone. Neither
// forces an unmount: that leaves the key held, so an unlock after it would prove nothing. They run one at a time
// (lockPage.ts), and reading the state for the page changes nothing.

import { existsSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Data, Effect } from "effect";
import { run, type RunFailed } from "../childProcess.ts";
import { type ArchiveVolume, DISKUTIL, SETTING_UP, settingUp, type VolumeState, volumeState } from "./volume.ts";

/** Why the passphrase was not set or did not open the volume, in the words the page says. */
export class NotUnlocked extends Data.TaggedError("NotUnlocked")<{ readonly message: string; readonly detail?: string }> {}

/** The least a passphrase holds: NIST's SP 800-63B-4 asks for 15 characters of a password used alone. */
export const LEAST_CHARACTERS = 15;

/** How often a lock is asked for before it is given up, a second apart: a program looking at a volume just mounted (Spotlight) refuses it for some seconds. */
const LOCK_TRIES = 20;

/** What macOS itself puts on a volume, so one that holds only these is empty. */
const MACOS_OWN = new Set([".DS_Store", ".DocumentRevisions-V100", ".Spotlight-V100", ".TemporaryItems", ".Trashes", ".fseventsd"]);

/** The volume as the page shows it: diskutil's state, or one it cannot know. */
export type PageState =
  | VolumeState
  /** Open since its first passphrase was set, which no unlock has proved yet. */
  | { readonly is: "unproven" }
  /** Open, with no archive on it yet. */
  | { readonly is: "no-archive" };

/** diskutil, or a test's stand-in for it. */
export interface Disk {
  readonly state: (volume: ArchiveVolume) => VolumeState;
  readonly ask: (args: string[], input?: string) => Effect.Effect<unknown, RunFailed>;
}
const diskutil: Disk = { state: volumeState, ask: (args, input) => run(DISKUTIL, args, input === undefined ? {} : { input: `${input}\n` }) };

const failed = (message: string) => (error: RunFailed) => new NotUnlocked({ message, detail: error.message });

/** The volume's state for the page, `folder` the archive's on it. */
export const stateForPage = (volume: ArchiveVolume, folder: string, disk = diskutil): Effect.Effect<PageState> =>
  Effect.sync(() => {
    const state = disk.state(volume);
    if (state.is !== "open") return state;
    if (settingUp(volume)) return { is: "unproven" };
    return existsSync(folder) ? state : { is: "no-archive" };
  });

/** Locks the volume, whatever it takes to be sure: only diskutil saying it is locked ends it well. */
const lock = (volume: ArchiveVolume, disk: Disk): Effect.Effect<void, NotUnlocked> =>
  Effect.gen(function* () {
    let detail: string | undefined;
    for (let tries = 0; tries < LOCK_TRIES; tries += 1) {
      if (tries > 0) yield* Effect.sleep("1 second");
      detail = yield* disk.ask(["apfs", "lockVolume", volume.uuid]).pipe(Effect.as(undefined), Effect.catch((error) => Effect.succeed(error.message)));
      if (disk.state(volume).is === "locked") return;
    }
    return yield* new NotUnlocked({ message: "The archive's disk is still in use, so the passphrase could not be checked. Try again in a minute.", detail: detail ?? "diskutil does not say it is locked" });
  });

/** Gives the empty volume its first passphrase and locks it, so the first unlock proves the passphrase before anything is kept there. */
export const setPassphrase = (volume: ArchiveVolume, passphrase: string, disk = diskutil): Effect.Effect<void, NotUnlocked> =>
  Effect.gen(function* () {
    if ([...passphrase].length < LEAST_CHARACTERS) return yield* new NotUnlocked({ message: `Use at least ${LEAST_CHARACTERS} characters.` });
    const before = disk.state(volume);
    if (before.is !== "no-passphrase") return yield* new NotUnlocked({ message: "The archive's passphrase cannot be set now. Reload this page." });
    if (!before.mounted) yield* disk.ask(["mount", volume.uuid]).pipe(Effect.mapError(failed("The archive's volume could not be prepared.")));
    // Read again once mounted: the mark goes to a path and the passphrase to a UUID, and only now is it known that both are one disk.
    const now = disk.state(volume);
    if (now.is !== "no-passphrase" || !now.mounted) {
      // Mounted under another name now, it would stay there once the other disk is gone.
      const kept = before.mounted ? undefined : yield* disk.ask(["unmount", volume.uuid]).pipe(Effect.as(undefined), Effect.catch((error) => Effect.succeed(error.message)));
      if (disk.state(volume).is === "no-passphrase") return yield* new NotUnlocked({ message: "Another disk is in the archive's place, so nothing was changed. Eject it, then try again.", detail: `its volume is ${now.is}` });
      return yield* new NotUnlocked({ message: "Another disk is in the archive's place, so no passphrase was set, and the archive's own could not be put back. Eject the other disk, then restart the Mac.", detail: kept ?? `its volume is ${now.is}` });
    }
    const mark = join(volume.root, SETTING_UP);
    yield* Effect.try({
      try: () => {
        const holds = readdirSync(volume.root).filter((name) => !MACOS_OWN.has(name) && name !== SETTING_UP);
        if (holds.length > 0) throw new NotUnlocked({ message: "The archive's volume already holds files, so nothing was changed. A new passphrase needs an empty one.", detail: `it holds ${holds.length}` });
        rmSync(mark, { force: true });
        writeFileSync(mark, "", { mode: 0o600, flag: "wx" });
      },
      catch: (error) => (error instanceof NotUnlocked ? error : new NotUnlocked({ message: "The archive's volume cannot be written to.", detail: (error as Error).message })),
    });
    // A failure leaves the mark: whether or not diskutil had begun, nothing may take the volume for proved.
    yield* disk.ask(["apfs", "encryptVolume", volume.uuid, "-user", "disk", "-stdinpassphrase"], passphrase).pipe(Effect.mapError(failed("The passphrase was not set.")));
    yield* lock(volume, disk);
  });

/** Opens the volume with its passphrase, which diskutil compares only on a locked one. */
export const unlock = (volume: ArchiveVolume, passphrase: string, disk = diskutil): Effect.Effect<void, NotUnlocked> =>
  Effect.gen(function* () {
    const before = disk.state(volume);
    // Opened meanwhile by someone else.
    if (before.is === "open" && !settingUp(volume)) return;
    if (before.is === "open" || before.is === "unmounted") yield* lock(volume, disk);
    const refused = yield* disk.ask(["apfs", "unlockVolume", volume.uuid, "-user", "disk", "-stdinpassphrase"], passphrase).pipe(
      Effect.as(null),
      Effect.catch((error) => Effect.succeed(error)),
    );
    const now = disk.state(volume);
    if (now.is === "open" && refused === null) return rmSync(join(volume.root, SETTING_UP), { force: true });
    if (now.is === "open" && !settingUp(volume)) return;
    if (now.is === "elsewhere") {
      // Left open under another name, it would stay there once the other disk is gone.
      const open = yield* lock(volume, disk).pipe(Effect.as(undefined), Effect.catch((error) => Effect.succeed(error.detail)));
      if (open === undefined) return yield* new NotUnlocked({ message: "Another disk is in the archive's place, so the archive was locked again. Eject it, then try again.", detail: `it opened at ${now.at}` });
      return yield* new NotUnlocked({ message: "Another disk is in the archive's place. The archive opened beside it and could not be locked again. Eject the other disk, then restart the Mac, which locks it.", detail: `it opened at ${now.at}: ${open}` });
    }
    if (refused && /passphrase incorrect/i.test(refused.message)) return yield* new NotUnlocked({ message: "That passphrase is not right." });
    return yield* new NotUnlocked({ message: "The archive could not be opened. Try again.", detail: refused?.message ?? `its volume is ${now.is}` });
  });
