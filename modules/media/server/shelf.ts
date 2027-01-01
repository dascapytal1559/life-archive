// The books the owner's Audiobookshelf holds (db.ts's shelf_book), as it last said them (a `book-shelf` event): which of
// them a reading is of, for its Listen link (catalogue.ts's shelfItem), by the audiobook's ASIN, else by the title.
// The link's address is made as a row is drawn, from the settings' server and the book's id there, so no row of the
// calendar holds the server's address, and a server that moves moves every link.

import type { DatabaseSync } from "node:sqlite";
import { IN_DEMO } from "life-archive/sdk/demo.ts";
import type { ShelfBook } from "../events.ts";
import { mediaSettings } from "../settings.ts";
import { titleKey } from "./catalogue.ts";

/** Keeps `books` as all the server holds; whether anything changed. In the caller's transaction. */
export function keepShelf(db: DatabaseSync, books: readonly ShelfBook[]): boolean {
  const read = () => JSON.stringify(db.prepare("SELECT * FROM shelf_book ORDER BY item").all());
  const before = read();
  db.exec("DELETE FROM shelf_book");
  const insert = db.prepare("INSERT OR REPLACE INTO shelf_book (item, title, title_key, authors, asin, minutes) VALUES (?, ?, ?, ?, ?, ?)");
  for (const book of books) insert.run(book.id, book.title, titleKey(book.title), JSON.stringify(book.authors), book.asin ?? null, book.minutes ?? null);
  return read() !== before;
}

/** How long the server's copy of an item is, in minutes, when it says. */
export const shelfMinutes = (db: DatabaseSync, item: string): number | null =>
  (db.prepare("SELECT minutes FROM shelf_book WHERE item = ?").get(item) as { minutes: number | null } | undefined)?.minutes ?? null;

/** The Listen link of the book `item` on his server, as a table's cell; null with no such book, or no server in the settings. */
// The static demo has no server to open and its page cannot read settings.
export function listenCell(item: unknown, server = IN_DEMO ? undefined : mediaSettings().audiobookshelf?.server): { url: string; label: string } | null {
  return typeof item === "string" && item !== "" && server !== undefined ? { url: `${server}/item/${encodeURIComponent(item)}`, label: "Listen" } : null;
}
