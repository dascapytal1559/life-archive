// The photos module's tools at the archive's MCP door (module.ts's `agents`; the core's server/mcp/; docs/agents.md):
//
//   photos_facts             facts    what is known of each photo of his camera roll (his Photos library) taken over
//                                     some days, without looking at it: when, where (coordinates and the library's own
//                                     name for the place), whether a photo, a video or a Live Photo, its size, the
//                                     camera, which app saved it, whether a favourite
//   photos_pictures_content  content  the small pictures (at most THUMB_EDGE px, as the server holds them in memory) of
//                                     exactly the photos the owner named or approved, by id: MCP images beside their
//                                     facts, never a file written; never one of his Hidden album
//
// Which events a photo joined is the day reconcile's (modules/reconcile/: its reconcile_day), not this module's.
//
// A photograph's facts are open to public (but someone else's home's coordinates, personal). The pictures of his camera
// roll are sensitive, by his word of 7 December 2026 ("Let's move photos back to sensitive tier. Just photos in my camera
// roll. Sensitive means at my explicit approval an external model can still access it."), so they are shown as his
// messages are read (friend map's friend_map_messages_content): only to a key granted `content:photos` (or `content`),
// only the ids he approved, with his words as `why`, the core keeping each call in the trail of content reads before
// the answer leaves (server/mcp/http.ts). The pictures of his Hidden album are refused even then: no tool answers one,
// whatever his settings show him on the page. Recently Deleted is never loaded (library.ts), so none of it is here to
// answer (server/privacy.ts). The day reconcile's models, on this Mac alone, read them through PhotoPictures
// (pictures.ts), not here.

import { addDays, calendarDayStart, defineTool, Effect, isDay, isoAt, Schema, ToolRefused, WithImages, type ModuleAgents } from "life-archive/sdk/server.ts";
import { THUMB_EDGE } from "../wire.ts";
import type { PhotoMemory } from "./memory.ts";

/** How many photos photos_facts answers unless asked for fewer or more, and the most it answers. */
const FACTS_SHOWN = 500;
const MOST_FACTS = 2000;

/** The most pictures one photos_pictures_content shows. */
export const MOST_PICTURES = 40;

/** The tools, over his library as the server holds it (`memory`). */
export function photosAgents(memory: PhotoMemory): ModuleAgents {
  return {
    about:
      "The owner's camera roll (his Photos library), by its photos' facts: when and where each was taken, with which camera, whether a favourite; and by the small pictures of the photos he approved (photos_pictures_content). Which of his events a photo joined is the day reconcile's (reconcile_day). His pictures are the sensitive tier: see one only once he names or approves it, and never copy one out of the archive. No tool answers a picture of his Hidden album.",
    tools: [
      defineTool({
        name: "photos_facts",
        title: "His photos' facts over some days",
        description:
          `What is known of each photo of the owner's camera roll (his Photos library, as the archive last loaded it) taken over some days, without looking at it, oldest first: its \`id\` (its id in Photos), when it was taken (\`taken_at\`, on the archive's clocks, and \`zone\`, the camera's own clock in minutes east of UTC, null when it kept none), where (\`lat\` and \`lon\` as exactly as the photo records it, and \`place\`, the library's own name for it; null for none), its \`kind\` (photo, video or live), \`width\` and \`height\`, the \`camera\`, the app that saved it when it was not the camera (\`savedBy\`: AirDrop, an app's name), whether it is a \`favourite\`. Which events it joined is reconcile_day's. Days are \`from\` and \`to\` (YYYY-MM-DD, the archive's calendar days, 06:00 to 06:00; \`to\` is \`from\` unless given). At most \`limit\` (${FACTS_SHOWN} unless said, ${MOST_FACTS} at most), with \`more\` saying how many were left. Screenshots, hidden photos and what chat apps saved are in it only when his settings show them (\`hidden\` true for one of his Hidden album). Facts only, never a picture: his pictures are the sensitive tier, so use this to list to him the fewest exact photos you need to see and why; those he names or approves photos_pictures_content shows.`,
        access: "facts",
        input: {
          from: Schema.String.annotate({ description: "The first day, YYYY-MM-DD." }),
          to: Schema.optionalKey(Schema.String.annotate({ description: "The last day, YYYY-MM-DD; the first day unless given." })),
          limit: Schema.optionalKey(Schema.Number.annotate({ description: `How many photos at most (${FACTS_SHOWN} unless said, ${MOST_FACTS} at most).` })),
        },
        scope: ({ from, to }) => ({ op: "photos_facts", from, to: to ?? from }),
        run: ({ from, to, limit }) =>
          Effect.gen(function* () {
            const last = to ?? from;
            for (const day of [from, last]) if (!isDay(day)) return yield* new ToolRefused({ message: `nothing listed: a day is a date, YYYY-MM-DD, not ${JSON.stringify(day)}` });
            if (last < from) return yield* new ToolRefused({ message: `nothing listed: to (${last}) is before from (${from})` });
            const library = memory.loaded();
            if (library === null) {
              memory.requestPictures();
              return yield* new ToolRefused({ message: "nothing listed: his Photos library is not loaded yet (the archive is loading it now; this can take about a minute); ask again shortly" });
            }
            const [start, stop] = [calendarDayStart(from), calendarDayStart(addDays(last, 1))];
            const most = Math.max(1, Math.min(Math.floor(limit ?? FACTS_SHOWN), MOST_FACTS));
            const taken = library.photos.filter((photo) => photo.taken >= start && photo.taken < stop).sort((a, b) => a.taken - b.taken || a.uuid.localeCompare(b.uuid));
            const shown = taken.slice(0, most);
            return {
              from,
              to: last,
              library: { source: library.source, loadedAt: isoAt(library.loadedAt) },
              count: taken.length,
              ...(taken.length > shown.length ? { more: taken.length - shown.length } : {}),
              photos: shown.map((photo) => {
                return {
                  id: photo.uuid,
                  taken_at: isoAt(photo.taken),
                  zone: photo.zone,
                  lat: photo.lat,
                  lon: photo.lon,
                  place: photo.place,
                  kind: photo.kind,
                  width: photo.width,
                  height: photo.height,
                  camera: photo.camera,
                  savedBy: photo.from,
                  favourite: photo.favourite,
                  ...(photo.hidden ? { hidden: true } : {}),
                };
              }),
            };
          }),
      }),
      defineTool({
        name: "photos_pictures_content",
        title: "See the photos he approved",
        description:
          `Shows exactly the photos of the owner's camera roll (his Photos library, as the archive last loaded it) that he named outright or approved, by id (photos_facts lists them; at most ${MOST_PICTURES} a call): each the small picture the archive holds in memory, at most ${THUMB_EDGE} px on its longer side (a video's is its poster frame), a JPEG, answered as an image after the photos' facts, in their order; nothing is written to a file. Nothing at all is shown when any id is one of his Hidden album (no tool shows one) or one the archive did not load (deleted, left out by his settings, or not loaded yet), and nothing while Photos keeps the archive out or its last good load is old: the refusal says which and why. His pictures are the sensitive tier: from photos_facts, list to him the fewest exact photos you need and why, call this only for those he named or approved, give his own words as \`why\`, and keep what you see to your answer to him: never a note, a log, your memory or a prompt to another agent, and never a copy out of the archive. Every call is kept in the archive's trail of content reads with your name, the ids and his words.`,
        access: "content",
        input: {
          ids: Schema.Array(Schema.String).check(Schema.isMinLength(1), Schema.isMaxLength(MOST_PICTURES)).annotate({ description: "The ids in Photos of the photos he named or approved." }),
        },
        scope: ({ ids }) => ({ photos: [...new Set(ids)].sort().join(",") }),
        run: ({ ids }) =>
          Effect.gen(function* () {
            const library = memory.loaded();
            if (library === null) memory.requestPictures();
            const withheld = memory.picturesWithheld();
            if (library === null || withheld !== null) return yield* new ToolRefused({ message: `nothing shown: ${withheld}` });
            const notShown: Array<{ id: string; why: string }> = [];
            const asked: number[] = [];
            for (const id of new Set(ids)) {
              const slot = memory.slotOf(id, library);
              if (slot === null) notShown.push({ id, why: "not in his library as the archive last loaded it: deleted, left out by his settings (photos.show), or not loaded yet" });
              else if (library.photos[slot]!.hidden) notShown.push({ id, why: "in his Hidden album: no tool shows it" });
              else asked.push(slot);
            }
            const shown: Array<{ id: string; taken_at: string; kind: string; width: number; height: number; place: string | null; savedBy: string | null }> = [];
            const images: Array<{ data: string; mimeType: string }> = [];
            for (const slot of asked) {
              const photo = library.photos[slot]!;
              const picture = yield* Effect.promise(() => memory.thumb(slot, library));
              if (picture === null) {
                notShown.push({ id: photo.uuid, why: "one the archive holds no small picture of" });
                continue;
              }
              shown.push({ id: photo.uuid, taken_at: isoAt(photo.taken), kind: photo.kind, width: photo.width, height: photo.height, place: photo.place, savedBy: photo.from });
              images.push({ data: picture.toString("base64"), mimeType: "image/jpeg" });
            }
            // A load that replaced the library while this call ran: its slots name other photos, so none is shown.
            if (memory.loaded() !== library) return yield* new ToolRefused({ message: "nothing shown: his library was loaded again while this call ran; ask again" });
            // Exactly the photos he approved, or none: a part of an approval is not what he approved.
            if (notShown.length > 0) return yield* new ToolRefused({ message: `nothing shown: ${notShown.map(({ id, why }) => `${id} is ${why}`).join("; ")}` });
            return new WithImages({ photos: shown, note: "The pictures follow, one for each photo in `photos`, in this order." }, images);
          }),
      }),
    ],
  };
}
