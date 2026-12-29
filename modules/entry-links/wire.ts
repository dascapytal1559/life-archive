// What both of the attached links' halves share: the module's id and name, its routes and the shapes they answer.
// Neither half imports the other's files: the server half's are no page's to load.
//
//   GET  ENTRY_LINKS_API/day?day=YYYY-MM-DD                -> LinksAnswer: the links of a day: those attached to the day
//                                                             itself, and to each entry on it now
//   GET  ENTRY_LINKS_API/entry?module=&origin=&native_id=  -> LinksAnswer: the links attached to one entry
//
// Every route answers the archive's own pages alone; agents attach and read links at the archive's MCP door.

import { moduleApi, type EntryKey } from "life-archive/sdk/wire.ts";

/** Its id: its folder's name under modules/, and the first word of every name of it another module could meet. */
export const ENTRY_LINKS = "entry-links";

/** Its name as a person says it. */
export const ENTRY_LINKS_NAME = "Attached links";

export const ENTRY_LINKS_API = moduleApi(ENTRY_LINKS);

/** What a link is attached to: a day of his (its journal's day, 06:00 to 06:00), or an entry of the calendar by its key. */
export type LinkTarget = { readonly day: string } | { readonly entry: EntryKey };

/** The entry a link is attached to, as the calendar holds it now: its kind and when; null when it is no longer there. */
export interface EntryNow {
  kind: string;
  /** When it began, ms; for one with no time, its date's midnight. */
  at: number;
  /** Whether it has a time of its own. */
  timed: boolean;
  /** Its calendar day now (06:00 to 06:00). */
  day: string;
}

/** A link as the page and the agents are told of it. */
export interface LinkFacts {
  /** Its number. */
  id: number;
  /** The web address, as the agent gave it (written as a browser writes it: "https://www.youtube.com/watch?v=…"). */
  url: string;
  /** The site's name, from the address alone: its host without a leading "www." ("youtube.com"). */
  site: string;
  /** His words for it, as he gave them; null when he gave none. */
  caption: string | null;
  /** The page's own title, as the agent already knew it when it attached the link (never fetched); null when it gave none. */
  title: string | null;
  /** When it was attached, ms, and by whom (the agent whose key attached it). */
  attachedAt: number;
  attachedBy: string;
  /** The day it is attached to, or the entry with how the calendar holds it now (null when the entry has gone). */
  to: { day: string } | { entry: EntryKey; now: EntryNow | null };
}

/** The links of a day or of an entry, in the order they were attached. */
export interface LinksAnswer {
  links: LinkFacts[];
}

/** A web address's site, as a person says it: its host without a leading "www." ("youtube.com", "en.wikipedia.org"). */
export const siteOf = (url: string): string => new URL(url).hostname.replace(/^www\./, "");

export const dayUrl = (day: string): string => `${ENTRY_LINKS_API}/day?day=${encodeURIComponent(day)}`;
export const entryUrl = (entry: EntryKey): string =>
  `${ENTRY_LINKS_API}/entry?${new URLSearchParams({ module: entry.module, origin: entry.origin, native_id: entry.nativeId }).toString()}`;
