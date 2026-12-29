// The attached photos' routes (wire.ts says each), under the module's own address, for the archive's own pages alone.
//
// Facts and pictures are answered apart. The lists of a day's or an entry's photos are facts (open to public): names,
// types, sizes, times. The pictures (a photo's original and the smaller version the page shows in a row of them) are
// personal (server/privacy.ts: a picture may show him or someone in his life), so nothing public holds one: answered here
// to the archive's own pages (fromOwnPage, and a browser's own word that its page is this server's: Sec-Fetch-Site),
// each kept in the trail of content reads as it is answered (`entry-photos-small`, `entry-photos-full`), never kept by a
// browser (no-store), and the smaller version made in memory for that one answer and kept nowhere. Agents see them at
// the archive's MCP door (agents.ts's entry_photos_read). What this cannot stop is README.md's to say.

import type { IncomingMessage, ServerResponse } from "node:http";
import { readFile } from "node:fs/promises";
import sharp from "sharp";
import { Effect, ForbiddenError, fromOwnPage, InvalidInputError, isDay, NotFoundError, sendJson, UnavailableError, type ModuleLive, type Route } from "life-archive/sdk/server.ts";
import { ENTRY_PHOTOS_API } from "../wire.ts";
import type { PhotoStore } from "./store.ts";

type RouteErrors = NotFoundError | InvalidInputError | ForbiddenError | UnavailableError;

/** The longest edge of a photo's smaller version, px: sharp on a phone's row and a desk's drawer at twice their size. */
export const SMALL_EDGE = 640;

/**
 * A smaller version of the picture `bytes`, made now and kept nowhere: turned as the camera held it, at most `edge` on
 * its longer side, a JPEG. Rejects for a kind this Mac's image library cannot read (a HEIC: its codec is not in sharp's
 * own build).
 */
export const smallerVersion = (bytes: Buffer, edge: number): Promise<Buffer> =>
  sharp(bytes, { failOn: "none" }).rotate().resize({ width: edge, height: edge, fit: "inside", withoutEnlargement: true }).jpeg({ quality: 82 }).toBuffer();

/** Pictures are never kept by a browser, and never guessed at by one. */
const PICTURE_HEADERS = { "cache-control": "no-store", "x-content-type-options": "nosniff" } as const;

function sendBytes(res: ServerResponse, type: string, bytes: Buffer, name?: string): void {
  // The file's own name, for a browser that saves it; quoted plainly, and in full as RFC 5987 says.
  const disposition = name === undefined ? "inline" : `inline; filename="${name.replace(/[^\x20-\x7e]|["\\]/g, "_")}"; filename*=UTF-8''${encodeURIComponent(name)}`;
  res.writeHead(200, { ...PICTURE_HEADERS, "content-type": type, "content-length": bytes.length, "content-disposition": disposition });
  res.end(bytes);
}

/**
 * Refuses a picture to anything but a browser showing the archive's own page: what fromOwnPage refuses, and a request
 * that does not say, as every browser the archive serves does, that it comes from this server's own page (or was typed
 * in its address bar): Sec-Fetch-Site same-origin or none. A program can say so too; the trail keeps whatever asks.
 */
const forOwnPage = (req: IncomingMessage): Effect.Effect<void, ForbiddenError> =>
  Effect.flatMap(fromOwnPage(req), () => {
    const site = req.headers["sec-fetch-site"];
    return site === "same-origin" || site === "none" ? Effect.void : Effect.fail(new ForbiddenError("an attached photo is shown only on this archive's own pages"));
  });

/** The attached photos' routes over `store`, keeping each picture answered in `trail`. */
export function entryPhotosRoute(store: PhotoStore, trail: ModuleLive["contentLog"]): Route<RouteErrors, never> {
  const reading = <T>(work: () => T): Effect.Effect<T, UnavailableError> => Effect.try({ try: work, catch: (error) => new UnavailableError(`the archive is not available: ${(error as Error).message}`) });
  return (req, res) =>
    Effect.gen(function* () {
      const url = new URL(req.url ?? "/", "http://localhost");
      if (!url.pathname.startsWith(`${ENTRY_PHOTOS_API}/`)) return yield* new NotFoundError(`the attached photos answer only under ${ENTRY_PHOTOS_API}`);
      yield* fromOwnPage(req);
      if (req.method !== "GET") return sendJson(res, 405, { error: "the attached photos are only looked at here; agents attach them at the archive's door" });
      const steps = url.pathname.slice(ENTRY_PHOTOS_API.length + 1).split("/");
      const [first = "", second = ""] = steps;

      if (first === "day" && steps.length === 1) {
        const day = url.searchParams.get("day") ?? "";
        if (!isDay(day)) return yield* new InvalidInputError(`day is a date, YYYY-MM-DD, not ${JSON.stringify(day)}`);
        return sendJson(res, 200, { photos: yield* reading(() => store.ofDay(day)) });
      }
      if (first === "entry" && steps.length === 1) {
        const [module, origin, nativeId] = ["module", "origin", "native_id"].map((name) => url.searchParams.get(name) ?? "");
        if (!module || !origin || !nativeId) return yield* new InvalidInputError("an entry is its module, origin and native_id");
        return sendJson(res, 200, { photos: yield* reading(() => store.of({ entry: { module, origin, nativeId: nativeId! } })) });
      }

      // Everything below is a picture: kept in the trail before it is answered.
      if ((first !== "small" && first !== "full") || steps.length !== 2 || !/^\d+$/.test(second)) return yield* new NotFoundError(`no route GET ${url.pathname}`);
      yield* forOwnPage(req);
      const id = Number(second);
      const original = yield* reading(() => store.original(id));
      if (original === null) return yield* new NotFoundError(`there is no attached photo ${id}`);
      const bytes = yield* Effect.tryPromise({ try: () => readFile(original.path), catch: (error) => new UnavailableError(`photo ${id}'s file could not be read: ${(error as Error).message}`) });
      yield* reading(() => trail.record({ surface: "viewer", reader: null, what: first === "full" ? "entry-photos-full" : "entry-photos-small", scope: { photo: id } }));
      if (first === "full") return sendBytes(res, original.type, bytes, original.name);
      // The smaller version, made now and kept nowhere: turned as the camera held it, at most SMALL_EDGE on its longer
      // side. A kind this Mac's image library cannot read (a HEIC: its codec is not in sharp's own build) has none,
      // and the page shows the original, which Safari can.
      const small = yield* Effect.tryPromise({
        try: () => smallerVersion(bytes, SMALL_EDGE),
        catch: () => new UnavailableError(`no smaller version of photo ${id} (${original.type}) can be made here; its original may show`),
      });
      return sendBytes(res, "image/jpeg", small);
    });
}
