// The photos module's routes (wire.ts says each), under the module's own address.
//
// Facts and pictures are answered apart. The index is facts. Everything made of a picture's pixels (the atlas, a small
// picture, a photo at full size, the colours) is sensitive, by the captain's word of 7 December 2026, and is answered to
// his own pages as friend map's messages are, by his word of 18 November 2026 ("just make
// it the same as messages"): to the archive's own pages (fromOwnPage), on the
// doors the archive's server keeps for every page (this Mac, and the devices the tailnet's ACL admits), with no
// approval of its own; each picture answered kept in the trail of content reads before it is answered; and nothing
// ever kept in a browser's cache (no-store), so the only copies are Photos' own and this server's memory.
// No agent's key, tool or export leads to these routes: an agent sees a small picture only once he approves it, through
// the module's own content tool at the archive's MCP door (agents.ts's photos_pictures_content, never a hidden one). A
// program that asks here as the page does is answered as the page is, a hidden photo his settings show among them:
// agents are kept off these routes by their rules and the read trail. The module declares no table and no calendar row
// (module.test.ts holds it to that); the public demo keeps the made-up library's painted stand-ins alone
// (demoRecord.ts).
//
// What the archive cannot refuse by itself is said in README.md's "What this cannot stop".
//
// The app's routes take the pictures in, from this Mac alone and never from a page: the module's Mac app works only on
// a ticket of this server's own (tickets.ts), made for one load (loader.ts) or one look at a photo at full size
// (helper.ts): it claims the ticket's order here, and hands over here, and nowhere else.

import type { IncomingMessage, ServerResponse } from "node:http";
import { Effect } from "effect";
import { ForbiddenError, fromOwnPage, InvalidInputError, NotFoundError, readBody, sendJson, UnavailableError, type ModuleLive, type Route } from "life-archive/sdk/server.ts";
import { FULL_EDGE, PHOTOS_API } from "../wire.ts";
import { photoKitId } from "./library.ts";
import type { PhotoMemory } from "./memory.ts";
import type { Delivered, HelperOrder, LoadOrder, Tickets } from "./tickets.ts";

type RouteErrors = NotFoundError | InvalidInputError | ForbiddenError | UnavailableError;

/** What runs the module's Mac app on an order of one answer, and brings back what it delivered (helper.ts's runHelper, or a test's). */
export type HelperRun = (order: Exclude<HelperOrder, LoadOrder>, tickets: Tickets) => Promise<Delivered>;

const LOOPBACK = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);
/** The most one batch of small pictures, or one photo at full size, may weigh. */
const LOAD_MOST_BYTES = 48 * 1024 * 1024;

/** Pictures are never kept by a browser, and never guessed at by one. */
const PICTURE_HEADERS = { "cache-control": "no-store", "x-content-type-options": "nosniff", "content-disposition": "inline" } as const;

function sendBytes(res: ServerResponse, type: string, bytes: Buffer): void {
  res.writeHead(200, { ...PICTURE_HEADERS, "content-type": type, "content-length": bytes.length });
  res.end(bytes);
}

/**
 * Refuses a request that is not a program of this Mac's talking to the server directly: one from another machine, one
 * passed on by a proxy (the tailnet's), or one a browser's page sent.
 */
export const fromThisMac = (req: IncomingMessage): Effect.Effect<void, ForbiddenError> =>
  Effect.suspend(() => {
    const direct = LOOPBACK.has(req.socket.remoteAddress ?? "") && req.headers["x-forwarded-for"] === undefined && req.headers["tailscale-user-login"] === undefined;
    const page = req.headers.origin !== undefined || req.headers["sec-fetch-site"] !== undefined;
    return direct && !page ? Effect.void : Effect.fail(new ForbiddenError("photos are handed over only by the module's own Mac app, on this Mac"));
  });

/**
 * The photos module's routes over `memory`, keeping each look at a picture in `trail`; the module's Mac app works on
 * `tickets`, and `runHelper` runs it for one answer (a photo at full size, its test).
 */
export function photosRoute(memory: PhotoMemory, tickets: Tickets, trail: ModuleLive["contentLog"], runHelper: HelperRun): Route<RouteErrors, never> {
  const looked = (what: string, scope: Record<string, string | number>) => trail.record({ surface: "viewer", reader: null, what, scope });
  return (req, res) =>
    Effect.gen(function* () {
      const url = new URL(req.url ?? "/", "http://localhost");
      if (url.pathname !== PHOTOS_API && !url.pathname.startsWith(`${PHOTOS_API}/`)) return yield* new NotFoundError(`the photos module answers only under ${PHOTOS_API}`);
      const steps = url.pathname.slice(PHOTOS_API.length).split("/").slice(1);
      const [first = "", second = "", third = ""] = steps;

      // ---- The module's Mac app, on this Mac ------------------------------------------------------------------------
      if (first === "deliver" || first === "helper") {
        if (req.method !== "POST") return sendJson(res, 405, { error: "this takes a POST from the module's Mac app" });
        yield* fromThisMac(req);
        // The app claims its ticket's order: once, and only for a ticket this server made and still waits on.
        if (first === "deliver" && third === "claim" && steps.length === 3) {
          const order = tickets.claim(second);
          return order ? sendJson(res, 200, order) : sendJson(res, 404, { error: "this server made no such ticket, or it was claimed" });
        }
        // A load's steps: macOS is asking its owner, or the next batch (the load answers what to read next).
        if (first === "deliver" && (third === "asking" || third === "next") && steps.length === 3) {
          const body = third === "next" ? yield* readBody(req, LOAD_MOST_BYTES) : Buffer.alloc(0);
          const answered = yield* tickets.step(second, third, body);
          return answered ? sendJson(res, answered.status, answered.body) : sendJson(res, 404, { error: "no load waits on that ticket" });
        }
        if (first === "deliver" && steps.length === 2) {
          const body = yield* readBody(req, LOAD_MOST_BYTES);
          const failed = url.searchParams.get("error");
          // A load's ticket: the app says why it stopped, and the load answers.
          if (tickets.isLoad(second)) {
            const answered = yield* tickets.step(second, "error", Buffer.from(failed || body.toString("utf8")));
            return answered ? sendJson(res, answered.status, answered.body) : sendJson(res, 404, { error: "no load waits on that ticket" });
          }
          const waited = tickets.deliver(second, failed !== null ? new Error(failed || body.toString("utf8") || "Photos could not hand the photo over") : { bytes: body, permission: url.searchParams.get("permission") });
          return sendJson(res, waited ? 200 : 404, waited ? { taken: true } : { error: "nothing waits on that ticket" });
        }
        if (first === "helper" && second === "test" && steps.length === 2) {
          const got = yield* Effect.tryPromise({ try: () => runHelper({ task: "test" }, tickets), catch: (error) => new UnavailableError((error as Error).message) });
          return sendJson(res, 200, { bytes: got.bytes.length, permission: got.permission });
        }
        return yield* new NotFoundError(`no route POST ${url.pathname}`);
      }

      // ---- The page ----------------------------------------------------------------------------------------------------
      yield* fromOwnPage(req);
      if (req.method !== "GET") return sendJson(res, 405, { error: "the photos are only looked at here" });
      if (first === "index" && steps.length === 1) {
        if (url.searchParams.get("peek") !== "1") memory.requestPictures();
        return sendJson(res, 200, memory.index());
      }

      // Everything below is made of pictures, each kept in the trail before it is answered.
      if (!["colours", "atlas", "thumb", "full"].includes(first)) return yield* new NotFoundError(`no route GET ${url.pathname}`);
      const now = memory.loaded();
      if (!now) {
        memory.requestPictures();
        return yield* new UnavailableError("no photos are loaded yet: the archive is loading them now, and its index says how far it is");
      }
      if (url.searchParams.get("v") !== now.version) return yield* new UnavailableError("the photos shown have changed since the page asked: ask for the index again");
      if (first === "colours" && steps.length === 1) {
        if (!now.colours) return yield* new NotFoundError("colours are switched off (the settings' photos.colour)");
        looked("photos-small", { picture: "colours" });
        return sendBytes(res, "application/octet-stream", now.colours);
      }
      const n = Number(second);
      if (steps.length !== 2 || !/^\d+$/.test(second)) return yield* new NotFoundError(`no route GET ${url.pathname}`);
      if (first === "atlas") {
        const page = memory.atlasPage(n);
        if (!page) return yield* new NotFoundError(`there is no atlas page ${n}`);
        looked("photos-small", { picture: "atlas" });
        return sendBytes(res, "image/jpeg", yield* Effect.promise(() => page));
      }
      const photo = memory.photo(n, now);
      if (!photo) return yield* new NotFoundError(`there is no photo ${n}`);
      if (first === "thumb") {
        const thumb = yield* Effect.promise(() => memory.thumb(n, now));
        if (!thumb) return yield* new NotFoundError(`photo ${n} has no small picture`);
        looked("photos-small", { picture: "thumb" });
        return sendBytes(res, "image/jpeg", thumb);
      }
      // A photo at full size: one look, kept in the trail first (by its place in this load and when it was taken, never
      // its id in Photos), then fetched live and kept nowhere.
      looked("photos-full", { slot: n, taken: new Date(photo.taken).toISOString() });
      if (now.paint) return sendBytes(res, "image/jpeg", yield* Effect.promise(() => now.paint!(n, 1600)));
      const full = yield* Effect.tryPromise({ try: () => runHelper({ task: "fetch", photo: photoKitId(photo.uuid), edge: FULL_EDGE }, tickets), catch: (error) => new UnavailableError((error as Error).message) });
      return sendBytes(res, "image/jpeg", full.bytes);
    });
}
