// The attached photos' tools at the archive's MCP door (module.ts's `agents`; the core's server/mcp/; docs/agents.md):
//
//   entry_photos_attach  write  attaches photos the owner sent an agent to a day of his (its journal's) or to an entry of
//                               the calendar (a workout, a habit done, a logbook entry, a hangout...: the `entry`
//                               calendar_day gives each row), each kept whole at its full quality, by its path on the
//                               archive's machine or its bytes inline, each with his words for it (its caption) and
//                               the name he sent it under; answers each photo's number and facts
//   entry_photos_caption write  sets or changes the caption of photos already attached, by number
//   entry_photos_caption_remove
//                        write  takes the caption of photos already attached away, by number
//   entry_photos_list    facts  the photos of a day (its own and its entries') or of one entry: their facts alone
//   entry_photos_read    facts  the pictures of photos by number, each a smaller version made for the answer (an MCP
//                               image beside the facts), so an agent sees again what he sent it, and only that
//   entry_photos_remove  write  takes photos out for good, by number: the undo of an attach made in error
//
// The pictures are the photos he sent his agents, not read from his Photos library (whose pictures are sensitive, and
// the photos module's photos_pictures_content shows only those he approved): personal, as a picture may show him or
// someone in his life (server/privacy.ts). A photo he sent an agent is shown back to that agent alone (entry_photos_read
// refuses the rest, as originals.ts does): he sent it for that use, and his privacy policy takes an approval for one use
// as none for any other (his answer of 8 December 2026, "ur call", on the review's finding that any key could see
// one). Each look is kept in the trail of content reads as a record, and nothing public holds one.
//
// Each photo is told with when it was taken and where that came from (`taken_from`): its file's EXIF, or, for a file
// that says nothing (a chat app's upload strips it), Photos' record of the photo of its name (libraryTime.ts), so an
// agent can time an entry by its photo.

import { readFile } from "node:fs/promises";
import { calendarDayOf, Clock, defineTool, Effect, isDay, isoAt, Schema, ToolRefused, UnavailableError, WithImages, type ModuleAgents, type ModuleLive, type ModuleStore } from "life-archive/sdk/server.ts";
import type { EntryKey } from "life-archive/sdk/wire.ts";
import type { PhotoFacts, PhotoTarget } from "../wire.ts";
import { SMALL_EDGE, smallerVersion } from "./http.ts";
import { captionOf, IntakeRefused, MOST_CALL_BYTES, MOST_PHOTO_BYTES, MOST_PHOTOS, readGiven } from "./intake.ts";
import { timeFromLibrary } from "./libraryTime.ts";
import { PICTURE_TYPES } from "./picture.ts";
import { MOST_CAPTION_CHARACTERS, photoStore } from "./store.ts";

const Day = (what: string) => Schema.String.annotate({ description: what });

const Entry = Schema.Struct({
  module: Schema.String.check(Schema.isMinLength(1)),
  origin: Schema.String.check(Schema.isMinLength(1)),
  native_id: Schema.String.check(Schema.isMinLength(1)),
}).annotate({ description: "An entry of the calendar by its key, exactly as calendar_day gives it for the row (its `entry`: module, origin and native_id)." });

const Photo = Schema.Struct({
  path: Schema.optionalKey(Schema.String.annotate({ description: "The photo's full path on the archive's computer (\"/Users/…/IMG_0412.jpg\", or from ~/): the file he sent you, as it is." })),
  data: Schema.optionalKey(Schema.String.annotate({ description: "Or its bytes, base64 (a data: address too), when you are not on the archive's computer: the file as he sent it, never a copy made smaller." })),
  name: Schema.optionalKey(Schema.String.annotate({ description: "The file's name as he sent it (\"IMG_0412.jpg\"), when the file you hold goes by another (an app's own name for it) or is given as data; the path's own name is kept otherwise." })),
  caption: Schema.optionalKey(Schema.String.annotate({ description: `His words for this photo (\"breakfast\"), exactly as he gave them, never your own: kept as they are, shown with the photo; at most ${MOST_CAPTION_CHARACTERS} characters. Leave it out when he said nothing of this one.` })),
});

/** Why a photo attached has no time, by what the library could say (libraryTime.ts's Timed). */
const UNTIMED = {
  off: "the file says none, and there is no Photos library to ask (the photos module is off).",
  unloaded: "the file says none, and his Photos library is not read yet (the server reads it as it starts and every 15 minutes): it is looked for then, and entry_photos_list shows its time once found.",
  read: "the file says none, and his Photos library holds no single photo of its name taken in the week before, nor one of its very size (a name with no camera's counter or timestamp, \"image.jpg\", is found by its size alone; one taken just now may not have reached the Mac's library yet: it is looked for again each time the library is read, every 15 minutes, and entry_photos_list shows its time once found).",
} as const;

/** The calls that give `photos` back the captions they had: their captions set again, and taken away from those that had none. */
function captionsUndo(photos: readonly PhotoFacts[]): string {
  const had = photos.flatMap((photo) => (photo.caption === null ? [] : [{ photo: photo.id, caption: photo.caption }]));
  const none = photos.flatMap((photo) => (photo.caption === null ? [photo.id] : []));
  return [
    ...(had.length > 0 ? [`entry_photos_caption with photos ${JSON.stringify(had)}`] : []),
    ...(none.length > 0 ? [`entry_photos_caption_remove with photos ${JSON.stringify(none)}`] : []),
  ].join(", then ");
}

/** A photo as the tools answer it: its facts, never a pixel. */
const told = (photo: PhotoFacts) => ({
  photo: photo.id,
  name: photo.name,
  caption: photo.caption,
  type: photo.type,
  bytes: photo.bytes,
  taken_at: photo.takenAt,
  taken_from: photo.takenFrom,
  attached_at: isoAt(photo.attachedAt),
  attached_by: photo.attachedBy,
  to: "day" in photo.to
    ? { day: photo.to.day }
    : { entry: { module: photo.to.entry.module, origin: photo.to.entry.origin, native_id: photo.to.entry.nativeId }, ...(photo.to.now ? { kind: photo.to.now.kind, day: photo.to.now.day } : { gone: "the calendar no longer holds this entry" }) },
});

const keyOf = (entry: { module: string; origin: string; native_id: string }): EntryKey => ({ module: entry.module, origin: entry.origin, nativeId: entry.native_id });

/** The target asked for: a day or an entry, one of the two. */
function targetOf(input: { day?: string | undefined; entry?: { module: string; origin: string; native_id: string } | undefined }, nothing: string): Effect.Effect<PhotoTarget, ToolRefused> {
  if ((input.day === undefined) === (input.entry === undefined)) return Effect.fail(new ToolRefused({ message: `${nothing}: give a day or an entry, one of the two` }));
  if (input.day !== undefined && !isDay(input.day)) return Effect.fail(new ToolRefused({ message: `${nothing}: day is a date, YYYY-MM-DD, not ${JSON.stringify(input.day)}` }));
  return Effect.succeed(input.day !== undefined ? { day: input.day } : { entry: keyOf(input.entry!) });
}

/** The longest edge of the larger version entry_photos_read makes, px: enough to read a sign or a receipt in it. */
const LARGE_EDGE = 1600;

/** The most photos one entry_photos_read shows. */
const MOST_SHOWN = 10;

/** The tools, over the module's database, the archive's folder (`folder`; the originals in the module's own), the calendar the core lends it and the trail of reads. */
export function entryPhotosAgents({ db, folder, calendar, contentLog }: ModuleStore & ModuleLive): ModuleAgents {
  const store = photoStore(db, folder, calendar);
  const dataDir = folder;
  /** A read of the calendar that fails (the archive not open) as the archive's 503. */
  const reading = <T>(work: () => T): Effect.Effect<T, UnavailableError> => Effect.try({ try: work, catch: (error) => new UnavailableError(`the archive is not available: ${(error as Error).message}`) });
  return {
    about:
      "Photos attached to the owner's days and to the entries of his calendar: a meal on his journal's day, the photos of a run, a hangout, a habit done, anything logged. Each is kept whole, at its full quality, as the file he sent (its name, his words for it as its caption, its type and size, when it was taken, and when it was attached); he sees them under the day on the Journal and Events pages and in the entry's drawer, and you see again those he sent you with entry_photos_read. Their facts are entry_photos_list's, and their pictures entry_photos_read's, to see again what he sent you: a photo he sent another agent is shown back to that agent alone. When he sends photos with something to log, log it first, then attach them to its day or to its entry (calendar_day gives each row's `entry`). Each photo's `taken_at` is when it was taken, and `taken_from` where that came from: \"exif\", the file's own, or \"photos\", his Photos library's record of the photo of its name, for a file that says nothing (a chat app's upload strips it); null when neither says. So when he asks for something to be timed by its photo, attach the photo and use its taken_at (an entry logged with no time takes its time from it through its own module's edit).",
    tools: [
      defineTool({
        name: "entry_photos_attach",
        title: "Attach photos",
        description:
          `Attaches photos the owner sent you to a day of his (\`day\`: his journal's day, 06:00 to 06:00, an evening's photo after midnight belonging to the day before) or to one entry of his calendar (\`entry\`: the key calendar_day gives each row, a workout, a habit done, a logbook entry, a hangout, a call...), one of the two. Each photo is \`path\`, the file on the archive's computer, or \`data\`, its bytes in base64 with its \`name\`, when you are elsewhere: the original he sent, never a screenshot or a copy made smaller. Give each its \`caption\`, his own words for that photo when he gave any (\"breakfast\", \"dinner\": which words go with which photo, as he sent them), and its \`name\`, the file name he sent it under, when the file you hold is named otherwise. Kept byte for byte (${PICTURE_TYPES.join(", ")}; at most ${MOST_PHOTO_BYTES / 1024 / 1024} MB each, ${MOST_PHOTOS} and ${MOST_CALL_BYTES / 1024 / 1024} MB a call), with its name, caption, type, size, when it was taken (\`taken_at\`, and \`taken_from\`: \"exif\", the file's own, or \"photos\", his Photos library's record of the photo of its name when the file says nothing, found only when one photo of that name is exactly its size, or, when the name carries a camera's counter or a timestamp, as IMG_0412 does, one was taken in the week before) and when you attached it; nothing is attached unless every photo can be. The same photo on the same day or entry again is the same one (\`replayed\`), taking the caption given with it, unless it has one and another agent sent it too: then its caption stays, and entry_photos_caption changes it. A photo he sent to more than one agent, each attaching it, is one photo, shown back to each of them. A caption given later, or changed, goes through entry_photos_caption, and one taken away through entry_photos_caption_remove. To attach photos to something not logged yet, log it first (journal_save, logbook_add, rituals_write...), then attach them to its day or its entry. The answer is each photo's number and facts; entry_photos_read shows it again. The undo is entry_photos_remove.`,
        access: "write",
        input: {
          day: Schema.optionalKey(Day("The day the photos belong to, YYYY-MM-DD (his journal's day, 06:00 to 06:00). Give this or entry.")),
          entry: Schema.optionalKey(Entry),
          photos: Schema.Array(Photo).check(Schema.isMinLength(1)).annotate({ description: "The photos, in order: each a path or its data, with its caption and name when he gave them." }),
        },
        scope: ({ day, entry, photos }) => ({ op: "entry_photos_attach", ...(day === undefined ? {} : { day }), ...(entry === undefined ? {} : { module: entry.module }), photos: photos.length }),
        run: (input, call) =>
          Effect.gen(function* () {
            const nothing = "nothing attached";
            const target = yield* targetOf(input, nothing);
            const now = yield* Clock.currentTimeMillis;
            let day: string;
            if ("day" in target) {
              if (target.day > calendarDayOf(now)) return yield* new ToolRefused({ message: `${nothing}: ${target.day} has not begun yet` });
              day = target.day;
            } else {
              const found = yield* reading(() => store.entry(target.entry));
              if (found === null) return yield* new ToolRefused({ message: `${nothing}: the calendar holds no entry under that key; take it as calendar_day gives it for the row (its \`entry\`)` });
              if (found.row.shape !== "moment") return yield* new ToolRefused({ message: `${nothing}: that is a day's summary, not an entry; attach photos of the day with \`day\`` });
              day = found.now.day;
            }
            const handed = yield* Effect.tryPromise({
              try: () => readGiven(input.photos, dataDir),
              catch: (error) => (error instanceof IntakeRefused ? new ToolRefused({ message: `${nothing}: ${error.message}` }) : new UnavailableError(`the photos could not be read: ${(error as Error).message}`)),
            });
            const attached = yield* Effect.tryPromise({
              try: () => store.attach(target, day, handed, call.agent, now),
              catch: (error) => new UnavailableError(`the photos could not be kept: ${(error as Error).message}`),
            });
            const ids = attached.map(({ photo }) => photo.id);
            // A file that says nothing of when it was taken is timed by Photos' record of it, where one matches. The photos
            // are attached whatever comes of it: a time that could not be kept now is kept by the module's work later.
            const { library } = yield* timeFromLibrary(store, ids).pipe(Effect.orElseSucceed(() => ({ library: "unloaded" as const })));
            const kept = yield* reading(() => store.byIds(ids));
            const untimed = attached.filter(({ photo }) => kept.get(photo.id)!.takenAt === null).map(({ photo }) => photo.name);
            return {
              attached: attached.map(({ photo, replayed }) => ({ ...told(kept.get(photo.id)!), replayed })),
              undo: `entry_photos_remove with photos ${JSON.stringify(ids)}`,
              next: `He sees them under the day on the Journal and Events pages, and in the entry's drawer; entry_photos_read shows them to you again.${untimed.length === 0 ? "" : ` No time is known for ${untimed.join(", ")}: ${UNTIMED[library]}`}`,
            };
          }),
      }),
      defineTool({
        name: "entry_photos_caption",
        title: "Caption attached photos",
        description:
          `Sets or changes the caption of photos already attached, by their numbers (as entry_photos_attach or entry_photos_list answered them): his own words for each photo (\"breakfast\"), exactly as he gave them, never your own, kept as they are (only the whitespace around them taken off; at most ${MOST_CAPTION_CHARACTERS} characters) and shown with the photo on the Journal and Events pages. A caption is never empty: entry_photos_caption_remove takes one away. Nothing is changed unless every number names a photo. Answers each photo's facts as they are now, and the undo: the captions they had.`,
        access: "write",
        input: {
          photos: Schema.Array(
            Schema.Struct({
              photo: Schema.Number.annotate({ description: "The photo's number." }),
              caption: Schema.String.annotate({ description: "His words for it, as he gave them." }),
            }),
          ).check(Schema.isMinLength(1)).annotate({ description: "Each photo by its number, with its caption." }),
        },
        scope: ({ photos }) => ({ op: "entry_photos_caption", photos: photos.map((one) => one.photo).join(",") }),
        run: ({ photos }) =>
          Effect.gen(function* () {
            const nothing = "nothing captioned";
            const ids = photos.map((one) => one.photo);
            const twice = ids.filter((id, i) => ids.indexOf(id) !== i);
            if (twice.length > 0) return yield* new ToolRefused({ message: `${nothing}: photo ${[...new Set(twice)].join(", ")} is given more than once` });
            const captions: Array<{ id: number; caption: string | null }> = [];
            for (const one of photos) {
              const said = captionOf(one.caption);
              if ("refused" in said) return yield* new ToolRefused({ message: `${nothing}: photo ${one.photo}: ${said.refused}` });
              if (said.caption === null) return yield* new ToolRefused({ message: `${nothing}: photo ${one.photo}'s caption is empty: entry_photos_caption_remove takes a caption away` });
              captions.push({ id: one.photo, caption: said.caption });
            }
            const found = yield* reading(() => store.byIds(ids));
            const missing = ids.filter((id) => !found.has(id));
            if (missing.length > 0) return yield* new ToolRefused({ message: `${nothing}: no photo numbered ${missing.join(", ")}` });
            const changed = yield* reading(() => store.caption(captions));
            return { captioned: changed.map(({ now }) => told(now)), undo: captionsUndo(changed.map(({ was }) => was)) };
          }),
      }),
      defineTool({
        name: "entry_photos_caption_remove",
        title: "Take attached photos' captions away",
        description:
          "Takes the caption of photos already attached away, by their numbers (as entry_photos_attach or entry_photos_list answered them), on the owner's word: each photo stays, with no words for it. Nothing is changed unless every number names a photo. Answers each photo's facts as they are now, and the undo: the captions they had.",
        access: "write",
        input: { photos: Schema.Array(Schema.Number).check(Schema.isMinLength(1)).annotate({ description: "The photos' numbers." }) },
        scope: ({ photos }) => ({ op: "entry_photos_caption_remove", photos: photos.join(",") }),
        run: ({ photos }) =>
          Effect.gen(function* () {
            const ids = [...new Set(photos)];
            const found = yield* reading(() => store.byIds(ids));
            const missing = ids.filter((id) => !found.has(id));
            if (missing.length > 0) return yield* new ToolRefused({ message: `no caption taken away: no photo numbered ${missing.join(", ")}` });
            const changed = yield* reading(() => store.caption(ids.map((id) => ({ id, caption: null }))));
            return { uncaptioned: changed.map(({ now }) => told(now)), undo: captionsUndo(changed.map(({ was }) => was)) };
          }),
      }),
      defineTool({
        name: "entry_photos_list",
        title: "The photos of a day or an entry",
        description:
          "The photos attached to a day (`day`: those attached to the day itself, then those of each entry on it now, and of an entry no longer on the calendar that was on it when they were attached) or to one entry of the calendar (`entry`, as calendar_day gives it), one of the two, in the order attached: each photo's number, file name, caption (his words for it; null when he gave none), type, size, when it was taken (`taken_at`) and where that came from (`taken_from`: \"exif\", the file's own, or \"photos\", his Photos library's record of the photo of its name, for a file that says nothing; null when neither says), when and by whom it was attached, and what it is attached to. Facts only: entry_photos_read shows the pictures.",
        access: "facts",
        input: {
          day: Schema.optionalKey(Day("A day, YYYY-MM-DD. Give this or entry.")),
          entry: Schema.optionalKey(Entry),
        },
        run: (input) =>
          Effect.gen(function* () {
            const target = yield* targetOf(input, "nothing listed");
            const photos = yield* reading(() => ("day" in target ? store.ofDay(target.day) : store.of(target)));
            return { photos: photos.map(told) };
          }),
      }),
      defineTool({
        name: "entry_photos_read",
        title: "See attached photos",
        description:
          `Shows the pictures of photos attached to his days and entries, by their numbers (as entry_photos_list or entry_photos_attach answered them; at most ${MOST_SHOWN} a call): each made now, turned as the camera held it, at most ${SMALL_EDGE} px on its longer side (\`size\` small, the default) or ${LARGE_EDGE} px (\`size\` large, to read words in it), a JPEG, and answered as an image after the photos' facts, in their order. These are photos he sent an agent, each shown back to the agent he sent it to alone: a number another agent attached is refused, and nothing is shown. The pictures of his camera roll (his Photos library) are sensitive, shown only once he approves them (photos_pictures_content). A kind this computer cannot make a smaller version of (a HEIC) is said so, with its facts, and no picture. Nothing is shown unless every number names a photo. Each look is kept in the archive's trail of reads.`,
        access: "facts",
        input: {
          photos: Schema.Array(Schema.Number).check(Schema.isMinLength(1), Schema.isMaxLength(MOST_SHOWN)).annotate({ description: "The photos' numbers." }),
          size: Schema.optionalKey(Schema.Literals(["small", "large"]).annotate({ description: `small (${SMALL_EDGE} px, the default) or large (${LARGE_EDGE} px).` })),
        },
        scope: ({ photos, size }) => ({ op: "entry_photos_read", photos: photos.join(","), size: size ?? "small" }),
        run: ({ photos, size }, call) =>
          Effect.gen(function* () {
            const found = yield* reading(() => store.byIds(photos));
            const missing = photos.filter((id) => !found.has(id));
            if (missing.length > 0) return yield* new ToolRefused({ message: `nothing shown: no photo numbered ${missing.join(", ")}` });
            // A photo he sent an agent is shown back to that agent alone (see the top; originals.ts).
            const originals = yield* reading(() => new Map(photos.map((id) => [id, store.original(id)])));
            const others = photos.filter((id) => !originals.get(id)?.sentTo.includes(call.agent));
            if (others.length > 0) return yield* new ToolRefused({ message: `nothing shown: photo ${[...new Set(others)].join(", ")} was sent to another agent, not ${call.agent}, and a photo he sent is shown back only to the agent he sent it to` });
            const edge = size === "large" ? LARGE_EDGE : SMALL_EDGE;
            const shown: Array<ReturnType<typeof told> & { shown: boolean; why?: string }> = [];
            const images: Array<{ data: string; mimeType: string }> = [];
            for (const id of [...new Set(photos)]) {
              const original = originals.get(id) ?? null;
              const picture = original === null
                ? null
                : yield* Effect.tryPromise({ try: async () => smallerVersion(await readFile(original.path), edge), catch: (error) => error as Error }).pipe(Effect.orElseSucceed(() => null));
              if (picture === null) {
                shown.push({ ...told(found.get(id)!), shown: false, why: `no smaller version of a ${found.get(id)!.type} can be made on this computer` });
                continue;
              }
              shown.push({ ...told(found.get(id)!), shown: true });
              images.push({ data: picture.toString("base64"), mimeType: "image/jpeg" });
            }
            yield* reading(() => contentLog.record({ surface: "mcp", reader: call.agent, what: "entry-photos-read", scope: { photos: shown.filter((one) => one.shown).map((one) => one.photo).join(","), size: size ?? "small" } }));
            return new WithImages({ photos: shown, note: "The pictures follow, one for each photo shown, in this order." }, images);
          }),
      }),
      defineTool({
        name: "entry_photos_remove",
        title: "Remove attached photos",
        description:
          "Takes photos out for good, by their numbers (as entry_photos_attach or entry_photos_list answered them): each photo's record, and its file, which nothing brings back. The undo of an attach made in error (the wrong photo, or the wrong day or entry), only on the owner's word. Nothing is removed unless every number names a photo. Answers what each was, never a picture.",
        access: "write",
        input: { photos: Schema.Array(Schema.Number).check(Schema.isMinLength(1)).annotate({ description: "The photos' numbers." }) },
        scope: ({ photos }) => ({ op: "entry_photos_remove", photos: photos.join(",") }),
        run: ({ photos }) =>
          Effect.gen(function* () {
            const found = yield* reading(() => store.byIds(photos));
            const missing = photos.filter((id) => !found.has(id));
            if (missing.length > 0) return yield* new ToolRefused({ message: `nothing removed: no photo numbered ${missing.join(", ")}` });
            const removed = yield* Effect.tryPromise({ try: () => store.remove(photos), catch: (error) => new UnavailableError(`the photos could not be removed: ${(error as Error).message}`) });
            return { removed: removed.map(told) };
          }),
      }),
    ],
  };
}
