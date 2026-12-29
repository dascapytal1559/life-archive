// The services of the attached photos module (docs/modules.md, "The seams"), each a tag made by its key with the SDK's
// serviceKey, so it is the same service as the other side's tag of that key.
//
// It asks for one, optionally: with the photos module off, a photo whose file holds no time keeps none.
//
//   PhotoLibraryNames  the photos module's (modules/photos/services.ts): his Photos library's items by their original
//                      files' names, facts alone, which time a photo he sent without its EXIF (a chat app's upload strips
//                      it) by the library's record of the photo of its name (server/libraryTime.ts). Its shape is a copy
//                      of the offerer's, since a module imports only the SDK and its own files; the shipped set's tests
//                      hold it the same (shipped/modules/entry-photos/services.test.ts).
//
// It offers one:
//
//   AttachedPhotoFiles a photo he sent an agent, its original as it was attached, byte for byte, by its number, to
//                      the agent he sent it to alone (server/originals.ts), its read kept in the trail as the asker's:
//                      what the inventory keeps as an item's picture (modules/inventory/), its own copy held to this
//                      one (shipped/modules/inventory/services.test.ts).

import type { Stream } from "effect";
import { serviceKey, type Effect } from "life-archive/sdk/server.ts";

/** An item of the library as PhotoLibraryNames tells of it: facts alone. */
export interface NamedLibraryItem {
  /** When it was taken, ms since 1970. */
  readonly taken: number;
  /** Its own clock, minutes east of UTC, when the library kept one. */
  readonly zone: number | null;
  /** Its original file's size in bytes, when the library kept one. */
  readonly bytes: number | null;
}

/** The library's items by their original files' names, for another module. */
export class PhotoLibraryNames extends serviceKey<PhotoLibraryNames, {
  /**
   * The items whose original file has `name` but for its extension, in any case ("IMG_0412.jpg" finds IMG_0412.HEIC
   * and IMG_0412.MOV), oldest first; null while no library is loaded (none read yet since the server started, or a
   * made-up one).
   */
  readonly named: (name: string) => Effect.Effect<readonly NamedLibraryItem[] | null>;
  /** Once as it is run while a library is loaded, then once each time a load changes the names held: when to look again. */
  readonly changes: Stream.Stream<void>;
}>()("life-archive/PhotoLibraryNames") {}

/** A photo he sent an agent, as AttachedPhotoFiles hands it over: its original as it was attached, byte for byte. */
export interface AttachedPhotoFile {
  /** Its file's name, as it came or as he sent it. */
  readonly name: string;
  /** Its media type, read from its bytes. */
  readonly type: string;
  readonly content: Uint8Array;
}

/** The photos he sent his agents, for another module. */
export class AttachedPhotoFiles extends serviceKey<AttachedPhotoFiles, {
  /**
   * Photo `photo` (its number, as entry_photos_attach and entry_photos_list give it), its original as it was attached,
   * for `reader`, the agent he sent it to; its read kept in the trail of content reads as `reader`'s, with `why`. Fails
   * saying so when there is no such photo, or it was sent to another agent.
   */
  readonly original: (photo: number, reader: string, why: string) => Effect.Effect<AttachedPhotoFile, Error>;
}>()("life-archive/AttachedPhotoFiles") {}
