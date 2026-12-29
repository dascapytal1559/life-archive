// The AttachedPhotoFiles service the attached photos module offers (../services.ts): a photo he sent an agent, its
// original as it was attached, byte for byte, by its number, for another module to keep. The inventory is its asker: an
// item's picture may be a photo he sent of his own thing (modules/inventory/server/pictureTools.ts).
//
// Only for the agent he sent it to: a picture he sends an agent himself may be shown back to that agent, even when it is
// in his camera roll, and to no other (his word of 4 December 2026; his answer of 8 December 2026, "ur call": his
// privacy policy takes an approval for one use as none for any other), as entry_photos_read shows it (agents.ts). So the
// photo is handed over only when the asker reads for the agent that attached it, and refused, saying so, for any other. Its read is kept in the trail of content reads as the asker's, with why, as an
// agent's look at one is (`entry-photos-full`).

import { readFile } from "node:fs/promises";
import { Clock, Effect, Layer } from "effect";
import type { ModuleLive } from "life-archive/sdk/server.ts";
import { AttachedPhotoFiles, type AttachedPhotoFile } from "../services.ts";
import type { PhotoStore } from "./store.ts";

/** What the trail of content reads calls a read of an attached photo's original, as the page's are (http.ts). */
export const ORIGINAL_READ = "entry-photos-full";

/** Photo `photo`'s original from `store`, its read kept in `trail` as `reader`'s with `why`; fails saying so for no such photo, or one sent to another agent. */
export const attachedOriginal = (store: PhotoStore, trail: ModuleLive["contentLog"], photo: number, reader: string, why: string): Effect.Effect<AttachedPhotoFile, Error> =>
  Effect.gen(function* () {
    const original = yield* Effect.try({ try: () => store.original(photo), catch: (error) => new Error(`the attached photos are not available: ${(error as Error).message}`) });
    if (original === null) return yield* Effect.fail(new Error(`there is no attached photo ${photo} (give its number as entry_photos_list lists it)`));
    if (!original.sentTo.includes(reader)) return yield* Effect.fail(new Error(`attached photo ${photo} was sent to another agent, not ${reader}: a photo he sent is given back only to the agent he sent it to`));
    const content = yield* Effect.tryPromise({ try: () => readFile(original.path), catch: (error) => new Error(`attached photo ${photo}'s file could not be read: ${(error as Error).message}`) });
    trail.record({ surface: "mcp", reader, what: ORIGINAL_READ, scope: { photo }, why }, yield* Clock.currentTimeMillis);
    return { name: original.name, type: original.type, content: new Uint8Array(content) };
  });

/** The service over `store`, its reads kept in `trail`. */
export const attachedPhotoFilesLayer = (store: PhotoStore, trail: ModuleLive["contentLog"]): Layer.Layer<AttachedPhotoFiles> =>
  Layer.succeed(AttachedPhotoFiles, { original: (photo, reader, why) => attachedOriginal(store, trail, photo, reader, why) });
