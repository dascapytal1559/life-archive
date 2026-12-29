// The attached photos' lines of the privacy policy (sdk/server.ts's ModulePrivacy; the core's policy is
// server/privacy/policy.ts, and docs/privacy.md is them all). The photos his agents attach to his days and entries are
// the photos he sent them: by his word of 4 December 2026 a photo that reaches the archive any other way than his
// camera roll is not sensitive ("we can reword the photos part of the privacy to just be my camera role"), and his
// camera roll's pictures are (his word of 7 December 2026, the photos module's). Their pictures are personal (a picture
// may show him or someone in his life, which is the personal tier's test), and a photo he sent an
// agent is shown back to that agent alone (entry_photos_read, originals.ts: he sent it for that use, and his privacy
// policy takes an approval for one use as none for any other; his answer of 8 December 2026, "ur call"); and nothing
// public holds one. Until his word of
// 4 December 2026 they were sensitive, by the choice made as they came (21 November 2026).
// What is known of a photo without looking at it (its name, his words for it as its caption, its type, size, when it was
// taken and where that came from, when and by whom it was attached, what it is attached to) is open to public.

import type { ModulePrivacy } from "life-archive/sdk/server.ts";

export const ENTRY_PHOTOS_PRIVACY: ModulePrivacy = {
  personal: [
    "the pictures of the photos his agents attach to his days and to the entries of his calendar (the attached photos module's: the photos he sent them, copies he handed over, never read from his Photos library), since a picture may show him or someone in his life: every original, kept byte for byte in `modules/entry-photos/photos/<day>/` of the archive's folder, and every smaller version of one the archive's server makes to show it",
  ],
  open: [
    "the attached photos' records (`modules/entry-photos/entry-photos.sqlite`): each photo's number, its file's name as it came (or as he sent it), his words for it (its caption, as he gave them), its media type (read from its bytes), its size and its bytes' hash, when it was taken (its EXIF's capture time, as the file says it; for a file that says nothing, the time his Photos library's own record gives the one photo of its name it matches, by facts alone: `modules/entry-photos/server/libraryTime.ts`) and which of the two it came from, when it was attached and by which agent (and every agent that attached it, each he sent it to), and what it is attached to: a day, or an entry of the calendar by its key there (module, origin and the source's own id), and when that entry was erased",
  ],
  guards: [
    "the facts are answered to the archive's own pages (`GET /life-archive/api/m/entry-photos/day` and `/entry`) and to every key at the agents' door (`entry_photos_list`); a write's call is kept in the call log by its op, day or module and how many photos (a caption's by the photos' numbers), never a file's name, a caption or bytes",
    "the pictures are answered to the archive's own pages alone (another site's page is refused, and a request that does not say it comes from the archive's own page, by its Sec-Fetch-Site, too), with no-store, so no browser keeps one, and at the agents' door to the agents he sent it to alone (each that attached it), as a smaller version made for that answer (`entry_photos_read`: at most 640 or 1600 px on its longer side, a JPEG; a photo only other agents attached is refused); each look is kept in the trail of content reads as a record (`entry-photos-small`, `entry-photos-full`, `entry-photos-read`, by the photo's number); a smaller version is made in memory for its one answer and kept nowhere; no table, calendar row, export or part of the demo carries a picture; one original is handed byte for byte to the inventory when the agent he sent it to gives an item that photo as its picture, and to no other agent (`AttachedPhotoFiles`, `modules/entry-photos/server/originals.ts`: a picture he sends an agent himself is shown back to that agent alone), its read kept in the trail under the agent first (`entry-photos-full`, with the item it is for); the inventory keeps that copy (its own lines)",
    "the originals are copied in only from what an agent was handed: never from a place of the sensitive tier on this computer (a Photos library, whose Hidden album's originals sit in the same folder as the rest, so an agent copying from it could reach one without his approval, the archive's own folder, the Mac's messages, the iPhone backup or the bridge rig's data: the SDK's agentGivenPath, which health's filing asks too), with the same refusal whether a file is there or not; what the archive cannot stop by itself (a program of the Mac reading the module's folder, or asking the server as the page does) is said in `modules/entry-photos/README.md`",
  ],
};
