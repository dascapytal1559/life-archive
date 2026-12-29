// The Inventory page's routes (module.ts's `routes`; wire.ts), under the module's own address: the items as the page
// draws them, a tile each and a thing on its setup's desk, each item's picture file, and the page's one write, a
// thing's places on its desk as he drags it there (Arrange). The items, their setups and their pictures are given by
// agents at the MCP door; the page sets places alone, each a correction kept as the page's (BY_THE_PAGE) beside the
// agents'. Who may ask is who may ask the viewer's other routes: a Host the door admits, the console's own page
// (fromOwnPage), and on the tailnet the devices its ACL admits; a write must be the page's own besides, as Rankings'
// are (mayWrite): a JSON body, and an Origin naming this server. The page offers Arrange on a desk alone; the static
// demo refuses it. The items' facts are open; his words are never answered here (inventory_list and inventory_profile do).

import { stat } from "node:fs/promises";
import type { IncomingMessage } from "node:http";
import type { DatabaseSync } from "node:sqlite";
import { Effect } from "effect";
import { answering, ForbiddenError, fromOwnPage, InvalidInputError, isMissingFile, NotFoundError, readJson, sendJson, sendRanged, type Route } from "life-archive/sdk/server.ts";
import { INVENTORY_API, ITEMS_URL, PICTURES_PATH, pictureUrl, type InventoryItem, type ItemsAnswer, type Place } from "../wire.ts";
import { pictureFileAt, typeOfFile } from "./pictures.ts";
import { Inventory, InventoryRefused, sourceWords, STATUSES } from "./store.ts";

/** Who a correction the Inventory page made is kept as, beside the agents' names. */
export const BY_THE_PAGE = "inventory-page";

/** The item whose places `path` sets (wire.ts's placesUrl: `ITEMS_URL/<id>/at`), or null for any other path. */
function placingOf(path: string): number | null {
  const match = path.startsWith(`${ITEMS_URL}/`) ? /^([1-9]\d{0,14})\/at$/.exec(path.slice(ITEMS_URL.length + 1)) : null;
  return match === null ? null : Number(match[1]);
}

/** Refuses a write that is not the page's own: a JSON body, and an Origin (which fromOwnPage has held to this server's). */
const mayWrite = (req: IncomingMessage): Effect.Effect<void, ForbiddenError | InvalidInputError> =>
  Effect.gen(function* () {
    if (!/^application\/json\b/i.test(req.headers["content-type"] ?? "")) return yield* new InvalidInputError("the body must be JSON (content-type: application/json)");
    if (req.headers.origin === undefined) return yield* new ForbiddenError("a thing's places are set from the Inventory page itself");
  });

/** A body read as a thing's places (the store holds each place's bounds), or null for none (Arrange's undo of a first place), or why it is neither. */
function placesBody(body: unknown): readonly Place[] | null {
  const { at } = (body ?? {}) as Record<string, unknown>;
  if (at !== null && !Array.isArray(at)) throw new InvalidInputError("say the thing's places, `at`: a list of its places on the desk, each its across, back and wide, or null for none");
  return at as Place[] | null;
}

/** Every item as the page draws it, those he has first, then those he wants, then those gone, each in the order told, and every setup with how it is drawn. */
export function itemsAnswer(inventory: Inventory): ItemsAnswer {
  const pictures = inventory.pictures();
  const items: InventoryItem[] = inventory.items().map((item) => {
    const picture = pictures.get(item.id);
    return {
      id: item.id,
      what: item.what,
      brand: item.brand,
      model: item.model,
      domain: item.domain,
      status: item.status,
      owner: item.owner,
      toldAt: item.toldAt,
      setup: item.setup,
      into: item.into,
      via: item.via,
      at: item.at,
      rank: item.rank,
      picture: picture === undefined ? null : { url: pictureUrl(picture.file), source: sourceWords(picture.source) },
    };
  });
  const rank = (item: InventoryItem) => STATUSES.indexOf(item.status);
  return { items: items.sort((a, b) => rank(a) - rank(b) || a.toldAt - b.toldAt || a.id - b.id), setups: inventory.setupLooks() };
}

/** The Inventory page's routes over the module's database `db` and the archive's folder `folder`, a place set at `now`. */
export function inventoryRoute(db: DatabaseSync, folder: string, now: () => number = Date.now): Route<NotFoundError | ForbiddenError | InvalidInputError, never> {
  const inventory = new Inventory(db);
  return (req, res) =>
    Effect.gen(function* () {
      const url = new URL(req.url ?? "/", "http://localhost");
      const id = placingOf(url.pathname);
      if (id !== null) {
        yield* fromOwnPage(req);
        if (req.method !== "PUT") return sendJson(res, 405, { error: `${url.pathname} is written with a PUT` });
        yield* mayWrite(req);
        const body = yield* readJson(req);
        yield* Effect.sync(() => {
          const at = placesBody(body);
          const when = now();
          try {
            if (inventory.place(id, at, { by: BY_THE_PAGE, now: when, toldAt: when }) === null) throw new NotFoundError(`there is no inventory item ${id}`);
          } catch (error) {
            if (error instanceof InventoryRefused) throw new InvalidInputError(error.message);
            throw error;
          }
        }).pipe(answering(InvalidInputError, NotFoundError));
        return sendJson(res, 200, itemsAnswer(inventory));
      }
      if (req.method !== "GET" && req.method !== "HEAD") return yield* new NotFoundError(`no route ${req.method} ${url.pathname}`);
      if (url.pathname === ITEMS_URL) {
        yield* fromOwnPage(req);
        return sendJson(res, 200, itemsAnswer(inventory));
      }
      const name = url.pathname.startsWith(`${INVENTORY_API}${PICTURES_PATH}`) ? url.pathname.slice(`${INVENTORY_API}${PICTURES_PATH}`.length) : null;
      const path = name === null ? null : pictureFileAt(folder, name);
      if (name === null || path === null) return yield* new NotFoundError(`no route ${req.method} ${url.pathname}`);
      yield* fromOwnPage(req);
      const size = yield* Effect.tryPromise({
        try: async () => (await stat(path)).size,
        catch: (error) => (isMissingFile(error) ? new NotFoundError(`there is no picture ${name}`) : new NotFoundError(`the picture ${name} cannot be read: ${(error as Error).message}`)),
      });
      // Named by its own bytes' hash, the file at this address never changes: the browser may keep it for good. Its
      // type is the one its bytes were checked as, and the browser is told not to guess another.
      yield* Effect.promise(() =>
        sendRanged(req, res, path, size, { "content-type": typeOfFile(name), "cache-control": "private, max-age=31536000, immutable", "x-content-type-options": "nosniff" }),
      );
    });
}
