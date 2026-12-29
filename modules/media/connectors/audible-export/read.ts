// The audible-export connector: his listening, from the Audible part of Amazon's "Request your data" export, filed in
// platform-exports/audible/<export date>/ (its zip or unpacked). A STUB on columns no one here has seen yet: nothing
// public lists the Audible folder's files, so what it reads is assumed, said here, and checked when the first export
// arrives (then this file is changed to what is there). No audible-cli and no sign-in: the export is the sanctioned
// route.
//
// Assumed: a CSV whose path names listening (Audible.Listening/Listening.csv, say), one row a listening session, with
//   - the audiobook's ASIN, in a column named ASIN;
//   - when the session began, in Start Date (or Start Time, Date): an ISO time or a YYYY-MM-DD day, read as the
//     archive's local day it begins with (the first ten characters of an ISO time are its UTC day, a day off at worst);
//   - optionally how long, in Event Duration Milliseconds (or Listening Duration Milliseconds, Duration Milliseconds);
//   - optionally its title, in Product Name (or Title).
// Each ASIN listened to is one book-read copy (format audio, keyed audible/<ASIN>), begun on its first day, with the
// minutes of all its sessions; it is never marked finished, since a session does not say so (a library file with a
// finished date is a later step). A file of that name with no ASIN column, or a row it cannot read, is counted (tally
// audible-rows-not-read); an export with no listening file at all is refused, saying what it looked for.

import { whole, type Connector } from "life-archive/sdk/connector.ts";
import type { BookReadEvent } from "../../events.ts";
import { parseCsv } from "../../server/csv.ts";
import { exportTexts } from "../exportFiles.ts";
import { manifest } from "./manifest.ts";

export const UNREAD_TALLY = "audible-rows-not-read";

/** A listening file, by its path: a CSV whose path names listening. */
const LISTENING = (path: string) => path.endsWith(".csv") && /listen/.test(path);

/** The first of `names` a row has a value under, by its name in any case. */
function column(row: Record<string, string>, names: readonly string[]): string | null {
  const keys = Object.keys(row);
  for (const name of names) {
    const key = keys.find((k) => k.trim().toLowerCase() === name.toLowerCase());
    if (key && row[key]!.trim() !== "") return row[key]!.trim();
  }
  return null;
}

const ASIN = ["ASIN"];
const START = ["Start Date", "Start Time", "Date"];
const DURATION = ["Event Duration Milliseconds", "Listening Duration Milliseconds", "Duration Milliseconds"];
const TITLE = ["Product Name", "Title"];

/**
 * The copies a listening file's rows make: one per ASIN. A session given twice (the same ASIN, start and length: the
 * zip and the folder unpacked from it, both in the export's folder) counts once.
 */
export function listeningEntries(rows: ReadonlyArray<Record<string, string>>): { events: BookReadEvent[]; unread: number } {
  const byAsin = new Map<string, { title: string | null; first: string; ms: number }>();
  const sessions = new Set<string>();
  let unread = 0;
  for (const row of rows) {
    const asin = column(row, ASIN);
    const start = column(row, START);
    const day = start?.slice(0, 10) ?? null;
    if (!asin || !day || !/^\d{4}-\d{2}-\d{2}$/.test(day)) {
      unread++;
      continue;
    }
    const duration = column(row, DURATION);
    const session = JSON.stringify([asin, start, duration]);
    if (sessions.has(session)) continue;
    sessions.add(session);
    const ms = Number(duration ?? 0);
    const kept = byAsin.get(asin) ?? { title: null, first: day, ms: 0 };
    kept.title ??= column(row, TITLE);
    if (day < kept.first) kept.first = day;
    if (Number.isFinite(ms) && ms > 0) kept.ms += ms;
    byAsin.set(asin, kept);
  }
  const events = [...byAsin].map(([asin, kept]): BookReadEvent => ({
    kind: "book-read", id: `audible/${asin}`, title: kept.title ?? asin, format: "audio", asin, started: kept.first,
    ...(kept.ms > 0 ? { listenedMinutes: Math.round(kept.ms / 60_000) } : {}),
  }));
  return { events, unread };
}

export const audibleExport: Connector<BookReadEvent> = {
  manifest,
  history: ({ sources, emit }) =>
    whole(async () => {
      const files = (await Promise.all(sources.map((source) => exportTexts(source, LISTENING)))).flat();
      if (files.length === 0) {
        throw new Error("no listening CSV in the export (a .csv whose path names listening): the Audible export's files are not yet known here; open it and fit modules/media/connectors/audible-export/read.ts to them");
      }
      const rows = files.flatMap((file) => parseCsv(file.text));
      const read = listeningEntries(rows);
      for (const event of read.events) await emit(event);
      if (read.unread > 0) await emit({ kind: "tally", name: UNREAD_TALLY, count: read.unread });
    }),
};
