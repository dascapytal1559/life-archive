// The inspirations' plain reads (the list, the tags, an item), apart from their routes (http.ts): plain code over the
// module's database that the static demo runs in its page too (demo.ts), so it imports nothing a browser cannot load
// (the routes' own, the map's thumbnails among them, stay in http.ts and mapHttp.ts).

import { readInspirationFilter } from "../wire.ts";
import { type SeenStore, withAgentNote } from "./seen.ts";
import type { Inspirations } from "./store.ts";

/** A whole number in the query string, `fallback` when it is not there; NaN (refused by the store) for anything else. */
export function whole(text: string | null, fallback: number): number {
  if (text === null || text === "") return fallback;
  return /^\d+$/.test(text) ? Number(text) : Number.NaN;
}

/** What a read of the store answers at `path` (under INSPIRATIONS_API): the list (filtered and paged), the tags, an item; undefined for any other path. */
export function inspirationsRead(store: Inspirations, path: string, url: URL, seen: SeenStore): unknown {
  let match: RegExpExecArray | null;
  if (path === "/") {
    const page = { offset: whole(url.searchParams.get("offset"), 0), limit: whole(url.searchParams.get("limit"), 60) };
    return store.list(readInspirationFilter(url.searchParams), page);
  }
  if (path === "/tags") return store.tags();
  if ((match = /^\/items\/(\d+)$/.exec(path))) return withAgentNote(store.existing(Number(match[1])), seen);
  return undefined;
}
