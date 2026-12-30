// What a program of an archive on a locked volume waits for (when-open.ts), by looking: nothing tells a process that a
// volume opened.

import { existsSync } from "node:fs";
import { Effect } from "effect";
import { sleepFor } from "../sleepUntil.ts";
import { type ArchiveVolume, isOpen, isOpenNow, mounted, volumeState } from "./volume.ts";

/** How often a waiting program looks: a look at a folder. */
const LOOK_MS = 5_000;
/** How often while something is mounted there that is not the open archive: each look then asks diskutil. */
const LOOK_AGAIN_MS = 30_000;

/**
 * Waits until the volume is open with `folder` there on it, both at one look: a wait for the folder can last days, and
 * meanwhile the volume can be locked again and another disk, with a folder of that name, take its place, or it can be
 * decrypted where it is: diskutil is asked afresh before anything goes on. `state` is a test's stand-in for diskutil.
 */
export const untilOpen = (volume: ArchiveVolume, folder = volume.root, state = volumeState): Effect.Effect<void> =>
  Effect.gen(function* () {
    for (;;) {
      const open = isOpen(volume, state);
      if (open && existsSync(folder) && isOpenNow(volume, state)) return;
      yield* sleepFor(!open && mounted(volume.root) ? LOOK_AGAIN_MS : LOOK_MS);
    }
  });

/**
 * Waits, once the volume has opened, for the archive's folder: a volume just set up has none until it is moved or made
 * there, and a server started now would begin an empty one in its place. Whether it was already there: an archive only
 * now moved in was never locked, so it missed nothing.
 */
export const untilFolder = (volume: ArchiveVolume, folder: string, log: (line: string) => void, state = volumeState): Effect.Effect<boolean> =>
  Effect.gen(function* () {
    const wasThere = existsSync(folder);
    if (!wasThere) log(`waiting: the archive's volume is open, and its folder is not there yet (${folder})`);
    yield* untilOpen(volume, folder, state);
    return wasThere;
  });
