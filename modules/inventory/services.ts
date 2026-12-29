// The service the inventory asks of another module (docs/modules.md, "The seams"): its copy of it, a tag made by the same
// key with the SDK's serviceKey, so it is the same service as its offerer's. It is asked for optionally, as a picture is
// set from what that module holds (server/pictureTools.ts): with the module off, that is refused, saying so, and a
// picture from anywhere else is as it was. The shipped set's tests hold the copy to its original
// (shipped/modules/inventory/services.test.ts).
//
//   AttachedPhotoFiles  the attached photos module's (modules/entry-photos/services.ts): a photo he sent an agent, its
//                       original byte for byte, by its number, to the agent he sent it to alone

import { serviceKey, type Effect } from "life-archive/sdk/server.ts";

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
