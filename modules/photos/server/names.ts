// The library's items by their original files' names, which the module offers the other modules (services.ts's
// PhotoLibraryNames): so a photo the owner sent elsewhere, which lost its EXIF on the way (a chat app's upload) but kept
// its name, can be found in his library and timed by the library's record of it (the attached photos module's
// server/libraryTime.ts). Facts alone, open as every fact of a photo is: a name, when it was taken, its clock and its
// original's size. Nothing here is made of a picture, and nothing is kept but in the server's memory, beside the rest of
// a load (memory.ts), each load's names taking the place of the last's.
//
// Every item the library shows is named here, whether the Photos page shows it or not (a screenshot, a photo he hid, what
// a chat app saved): a photo he sent an agent himself is his to have timed, wherever his library keeps it. Beside the
// names, each item's id, so the day reconcile can tell a photo he deleted (gone from the library, or in its Recently
// Deleted) from one the page leaves out (pictures.ts's missing; modules/reconcile/server/gone.ts).

import { createHash } from "node:crypto";
import { Effect, Layer, Queue, Stream } from "effect";
import { PhotoLibraryNames, type NamedLibraryItem } from "../services.ts";
import type { LibraryAsset } from "./library.ts";
import type { PhotoMemory } from "./memory.ts";

/** A file's name without its extension, in upper case: "IMG_0412.jpg" and "img_0412.HEIC" are both "IMG_0412". */
export function stemOf(name: string): string {
  const trimmed = name.trim();
  const dot = trimmed.lastIndexOf(".");
  return (dot > 0 ? trimmed.slice(0, dot) : trimmed).toUpperCase();
}

/** The items of one load by their original files' stems, each oldest first, and every item's id. */
export class LibraryNames {
  /** What the names and ids come to, so a load that changed none of them changes nothing. */
  readonly digest: string;
  private readonly byStem: ReadonlyMap<string, readonly NamedLibraryItem[]>;
  private readonly ids: ReadonlySet<string>;

  private constructor(byStem: ReadonlyMap<string, readonly NamedLibraryItem[]>, ids: ReadonlySet<string>, digest: string) {
    this.byStem = byStem;
    this.ids = ids;
    this.digest = digest;
  }

  /** The names of `assets` (a load's facts, library.ts's readFacts): each item that kept its original's name. */
  static of(assets: readonly LibraryAsset[]): LibraryNames {
    const byStem = new Map<string, NamedLibraryItem[]>();
    const hash = createHash("sha256");
    const sorted = [...assets].sort((a, b) => a.taken - b.taken || a.uuid.localeCompare(b.uuid));
    for (const asset of sorted) hash.update(asset.uuid);
    for (const asset of sorted) {
      if (asset.fileName === null) continue;
      const stem = stemOf(asset.fileName);
      const item: NamedLibraryItem = { taken: asset.taken, zone: asset.zone, bytes: asset.fileBytes };
      byStem.set(stem, [...(byStem.get(stem) ?? []), item]);
      hash.update(JSON.stringify([stem, item.taken, item.zone, item.bytes]));
    }
    return new LibraryNames(byStem, new Set(sorted.map((asset) => asset.uuid)), hash.digest("hex"));
  }

  /** Whether the library shows the item `uuid` (its id in Photos): false for one he deleted (in Recently Deleted, or gone). */
  has(uuid: string): boolean {
    return this.ids.has(uuid);
  }

  /** How many items the library shows. */
  get size(): number {
    return this.ids.size;
  }

  /** The items whose original file has `name` but for its extension, any case, oldest first. */
  named(name: string): readonly NamedLibraryItem[] {
    return this.byStem.get(stemOf(name)) ?? [];
  }
}

/** The service over `memory`: its names as they are at each ask, and a turn of `changes` for each load that changed them. */
export const photoLibraryNamesLayer = (memory: PhotoMemory): Layer.Layer<PhotoLibraryNames> =>
  Layer.succeed(PhotoLibraryNames, {
    named: (name) => Effect.sync(() => memory.named(name)),
    // One turn waiting at most: what it says is "look again", and two unanswered say no more than one.
    changes: Stream.callback<void>(
      (queue) =>
        Effect.acquireRelease(
          Effect.sync(() => {
            const stop = memory.watchNames(() => { Queue.offerUnsafe(queue, undefined); });
            if (memory.hasNames()) Queue.offerUnsafe(queue, undefined);
            return stop;
          }),
          (stop) => Effect.sync(stop),
        ),
      { bufferSize: 1, strategy: "sliding" },
    ),
  });
