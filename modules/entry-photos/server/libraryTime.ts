// When a photo was taken, for one whose file says nothing (a chat app's upload strips a photo's EXIF, and with it the
// time it was taken): Photos' own record of it, found in his library by the name the file kept, through the photos
// module's service (services.ts's PhotoLibraryNames). Facts alone, open as every fact of a photo is: a name, when it
// was taken, its clock and its original's size; no picture is opened, and nothing is copied from the library.
//
// A name alone is no match: an iPhone names its photos IMG_0001 to IMG_9999 and comes round again, so his library may
// hold an IMG_0412 of each of several years. A photo is matched only when the match is unambiguous:
//
//   1. of the items of its name (any extension, any case: a chat app sends IMG_0412.HEIC as IMG_0412.jpg), those whose
//      original is exactly as many bytes as the file are it; else
//   2. when its name carries a camera's counter or a timestamp (four digits or more in a row: IMG_0412, DSC_0042), those
//      taken in the week before it was attached (NAME_WINDOW_MS; a few minutes after, CLOCK_SLACK_MS, for the phone's
//      clock and the Mac's) are it, since no phone comes round to the same number within a week. A name an app gives
//      anything ("image.jpg") is matched by its size alone;
//
// and only when what is left agrees on one time (the same photo kept twice is still one time). Otherwise it keeps no time.
//
// Its time is written as the library keeps it, at the photo's own clock when the library kept one
// ("2026-03-17T19:20:05+09:00"), else at the archive's; and marked as Photos' (`taken_from` 'photos'), never taken for
// the file's own. A photo is looked for as it is attached and again each time a load of the library changes its names
// (module.ts's work), so one attached before his phone's photo reached the Mac's library is timed once it does, and the
// photos attached before this rule are timed by the same pass as the server starts.

import { Effect, Option } from "effect";
import { isoAt } from "life-archive/sdk/server.ts";
import { PhotoLibraryNames, type NamedLibraryItem } from "../services.ts";
import type { PhotoStore } from "./store.ts";

/** How long before it was attached a photo may have been taken to be found by its name and that alone: a week. */
export const NAME_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

/** How long after it was attached a photo's time may be all the same: the phone's clock and the Mac's may differ a little. */
export const CLOCK_SLACK_MS = 5 * 60 * 1000;

/** Whether `name` (its extension aside) carries a camera's counter or a timestamp: four digits or more in a row. */
export const countedName = (name: string): boolean => /\d{4}/.test(name.trim().replace(/(?<=.)\.[^.]*$/, ""));

/** A photo with no time of its own, as it is looked for: its name, its size and when it was attached. */
export interface Untimed {
  readonly id: number;
  readonly name: string;
  readonly bytes: number;
  readonly attachedAt: number;
}

/** The one time `items` (the library's items of the photo's name) agree it was taken; null when none, or more than one. */
function oneTime(items: readonly NamedLibraryItem[]): NamedLibraryItem | null {
  const times = new Set(items.map((item) => `${item.taken} ${item.zone}`));
  return times.size === 1 ? items[0]! : null;
}

/** The library's item that `photo` is, of `items` (those of its name), by the rule above; null when there is no single one. */
export function matchInLibrary(photo: Pick<Untimed, "name" | "bytes" | "attachedAt">, items: readonly NamedLibraryItem[]): NamedLibraryItem | null {
  const sameBytes = items.filter((item) => item.bytes === photo.bytes);
  if (sameBytes.length > 0) return oneTime(sameBytes);
  if (!countedName(photo.name)) return null;
  return oneTime(items.filter((item) => item.taken <= photo.attachedAt + CLOCK_SLACK_MS && item.taken >= photo.attachedAt - NAME_WINDOW_MS));
}

/** An item's time as words: at its own clock, with its offset ("2026-03-17T19:20:05+09:00"), else at the archive's. */
export function takenWords(item: NamedLibraryItem): string {
  if (item.zone === null) return isoAt(item.taken);
  const pad = (n: number) => String(Math.trunc(Math.abs(n))).padStart(2, "0");
  const wall = new Date(Math.floor(item.taken / 1000) * 1000 + item.zone * 60_000).toISOString().slice(0, 19);
  return `${wall}${item.zone >= 0 ? "+" : "-"}${pad(item.zone / 60)}:${pad(item.zone % 60)}`;
}

/** What a pass found: whether the library could be asked (`off`: the photos module is; `unloaded`: none is read yet), the photos with no time it looked for, and those it timed. */
export interface Timed {
  readonly library: "off" | "unloaded" | "read";
  readonly looked: number;
  readonly timed: number;
}

/** A store's read or write as an Effect, failing with what it threw (the archive not open, say). */
const storing = <T>(work: () => T): Effect.Effect<T, Error> => Effect.try({ try: work, catch: (error) => (error instanceof Error ? error : new Error(String(error))) });

/**
 * Times each photo of `store` with no time (of `ids`, or all) by Photos' record of it, where the photos module offers
 * its library's names and one is loaded; nothing changes where it does not, or a photo matches no single item.
 */
export const timeFromLibrary = (store: PhotoStore, ids?: readonly number[]): Effect.Effect<Timed, Error> =>
  Effect.gen(function* () {
    const library = yield* Effect.serviceOption(PhotoLibraryNames);
    if (Option.isNone(library)) return { library: "off", looked: 0, timed: 0 };
    const untimed = yield* storing(() => store.untimed(ids));
    const times: Array<{ id: number; takenAt: string }> = [];
    for (const photo of untimed) {
      const items = yield* library.value.named(photo.name);
      if (items === null) return { library: "unloaded", looked: 0, timed: 0 };
      const item = matchInLibrary(photo, items);
      if (item !== null) times.push({ id: photo.id, takenAt: takenWords(item) });
    }
    return { library: "read", looked: untimed.length, timed: times.length === 0 ? 0 : yield* storing(() => store.timeFromPhotos(times)) };
  });
