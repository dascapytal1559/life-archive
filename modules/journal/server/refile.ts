// The journal's re-file of a day whose close moved (sdk/server.ts's `refileDay`, the core's server/calendar/refile.ts):
// each source in raw/<day>/ or raw/<next day>/ that began between the old close and the new one was filed by the old
// one, so its files move to the raw folder of the day it is in now (src/day.ts's journalDayAt), and its record says
// that day (logical_ritual_date) and why (date_basis). Its recording in assets/<day it was filed on>/ moves to the
// same place under assets/<day it is in>/, and its related_files say so, as the Journal page finds a source's audio
// under its own day's assets (journals.ts's readDay); its transcripts, which are never rewritten (each record keeps
// their hash), still name it where it was first copied.
//
// Only a source the journal dated itself moves, its date_basis saying its day as the voice journal and journal_save
// write it ("so it belongs to ritual day <day>.", then any re-file's own sentences); one whose day was given by hand
// stays, said. A file of the same name already in the other folder with other bytes stops that source's move, said,
// nothing of it moved. The record moves last, so a move cut short is finished by the next ask: a file already there
// with the same bytes is taken for moved.
//
// Once a source moved, the two days' clean entries (Journals/<day>.md, written from the raw sources by the journal's
// own agent) are out of date: the agent is sent one note naming both to write again, and both days are told to the
// module's other readers as changed (days.ts's JournalDays changes: rituals' journal tick, the day reconcile).
//
// What moved is kept in raw/.refile-<day>.json until that note is sent: one that cannot be sent fails the re-file, and
// the core's next try (server/calendar/refile.ts) sends it, though nothing is left to move by then, and though the day
// has closed again since, at another instant than the one it moved by. The note's id is kept there too, made as the
// first of them moved: a try again is the same note, and a day that closes again where it once did is a new one, as the
// inbox drops a note whose id it had before.

import { mkdir, readdir, readFile, rename, rm, stat, unlink } from "node:fs/promises";
import { dirname, join } from "node:path";
import { addDays, atomicWrite, Effect, isoAt, isMissingFile, Layer, Notifier, when } from "life-archive/sdk/server.ts";
import { vaultFolder } from "../settings.ts";
import { dayBasis, journalDayAt } from "../src/day.ts";
import { tellChanged } from "./days.ts";
import { openJournals } from "./journals.ts";

/** What a note from the re-file starts with, as the voice journal's do (jobs/voice-journal/round.ts's NOTE_HEAD). */
export const REFILE_NOTE_HEAD = "[life-archive journal re-file, automated]";

/** A day whose close moved, as the core asks a module to re-file it (sdk/server.ts's `refileDay`): ms. */
interface DayRefile {
  readonly day: string;
  readonly from: number;
  readonly to: number;
}

const RECORD = ".source.json";

/**
 * The end of a date_basis the journal wrote itself: why (src/day.ts's dayBasis), its day, and the sentences of each
 * re-file of it since (REFILED), kept as they are.
 */
const OWN_BASIS = /(, before 06:00|, before he went to sleep that morning|, after he woke that morning)?, so it belongs to ritual day (\d{4}-\d{2}-\d{2})\.((?: Re-filed from \d{4}-\d{2}-\d{2} on \S+: .*)?)$/s;

/** A related file in the assets of `day`, as a record in raw/<day>/ names it. */
const assetsOf = (day: string) => `../../assets/${day}/`;

/** A source to move: its record's name and words, the files of it in its folder, and where it goes. */
interface Move {
  readonly from: string;
  readonly to: string;
  readonly record: string;
  readonly json: Record<string, unknown>;
  readonly files: readonly string[];
  /** Its related files in assets/<from>/, each by its path there. */
  readonly assets: readonly string[];
  readonly at: number;
}

/** What a day's re-files moved, until the journal's agent has its note: that note's id, and each source moved, in words. */
interface Pending {
  readonly id: string;
  readonly moved: string[];
}

const filesOf = async (folder: string): Promise<string[]> => {
  try {
    return (await readdir(folder, { withFileTypes: true })).filter((entry) => entry.isFile() && !entry.name.startsWith(".")).map((entry) => entry.name).sort();
  } catch (error) {
    if (isMissingFile(error)) return [];
    throw error;
  }
};

const bytesOf = async (path: string): Promise<Buffer | null> => {
  try {
    return await readFile(path);
  } catch (error) {
    if (isMissingFile(error)) return null;
    throw error;
  }
};

const exists = async (path: string): Promise<boolean> => (await stat(path).catch(() => null)) !== null;

/**
 * The files of the record `record` among `names` (one folder's): those it names (raw_file, a related file in the same
 * folder), and those named after it (`<stem>-...`, `<stem>....`) unless a longer record's stem names them too, as
 * `0704-voice-2`'s files are its own, not `0704-voice`'s.
 */
export function sourceFiles(record: string, json: Record<string, unknown>, names: readonly string[]): string[] {
  const stem = record.slice(0, -RECORD.length);
  const stems = names.filter((name) => name.endsWith(RECORD)).map((name) => name.slice(0, -RECORD.length));
  const owner = (name: string) => stems.filter((other) => name.startsWith(`${other}-`) || name.startsWith(`${other}.`)).sort((a, b) => b.length - a.length)[0];
  const named = new Set([json.raw_file, ...(Array.isArray(json.related_files) ? json.related_files : [])].filter((name): name is string => typeof name === "string" && !name.includes("/")));
  return names.filter((name) => name !== record && (named.has(name) || owner(name) === stem));
}

/**
 * The journal's re-file over the vault in the archive's folder `dataDir`, its note to the journal's agent sent through
 * `notes`; `now` is when a record says it was re-filed.
 */
export const journalRefile = (dataDir: string, notes: Layer.Layer<Notifier>, now: () => number = Date.now) =>
  (refile: DayRefile, apply: boolean): Effect.Effect<readonly string[], Error> =>
    Effect.gen(function* () {
      const journals = yield* files(() => openJournals(dataDir, vaultFolder()));
      if (journals === null) return [];
      const [low, high] = [Math.min(refile.from, refile.to), Math.max(refile.from, refile.to)];
      const days = [refile.day, addDays(refile.day, 1)];
      const lines: string[] = [];
      const moves: Move[] = [];
      for (const day of days) {
        const folder = join(journals.root, "raw", day);
        const names = yield* files(() => filesOf(folder));
        for (const record of names.filter((name) => name.endsWith(RECORD))) {
          let json: Record<string, unknown>;
          try {
            const parsed = JSON.parse(yield* files(() => readFile(join(folder, record), "utf8"))) as unknown;
            if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) continue;
            json = parsed as Record<string, unknown>;
          } catch {
            // A record that does not parse has no time to file it by.
            continue;
          }
          const began = typeof json.sent_at === "string" ? json.sent_at : typeof json.received_at === "string" ? json.received_at : null;
          const at = began === null ? NaN : Date.parse(began);
          if (!(at >= low && at < high)) continue;
          const to = journalDayAt(at);
          if (to === day) continue;
          const basis = typeof json.date_basis === "string" ? OWN_BASIS.exec(json.date_basis) : null;
          if (json.logical_ritual_date !== day || basis?.[2] !== day) {
            lines.push(`left raw/${day}/${record}, begun ${when(at)}: its day was given by hand, not worked out from its time`);
            continue;
          }
          const related = Array.isArray(json.related_files) ? json.related_files.filter((name): name is string => typeof name === "string") : [];
          const assets = related.filter((name) => name.startsWith(assetsOf(day))).map((name) => name.slice(assetsOf(day).length)).filter((path) => path.split("/").every((part) => part !== "" && part !== "." && part !== ".."));
          moves.push({ from: day, to, record, json, files: sourceFiles(record, json, names), assets, at });
        }
      }
      // What this re-file moves, kept until the agent has had its note, so a try after a failure still asks for it.
      const pending = join(journals.root, "raw", `.refile-${refile.day}.json`);
      const { id: noteId, moved }: Pending = yield* files(async () => {
        const kept = await bytesOf(pending);
        return kept === null ? { id: `journal-refile-${refile.day}-${now()}`, moved: [] } : (JSON.parse(kept.toString("utf8")) as Pending);
      });
      for (const move of moves) {
        const withFiles = [...move.files, ...move.assets.map((path) => `assets/${move.from}/${path}`)];
        const said = `raw/${move.from}/${move.record} (begun ${when(move.at)}${withFiles.length > 0 ? `, with ${withFiles.join(", ")}` : ""}) to raw/${move.to}/`;
        const fromFolder = join(journals.root, "raw", move.from);
        const toFolder = join(journals.root, "raw", move.to);
        // Each file of the source where it is and where it goes, its raw files and its assets.
        const pairs = [
          ...move.files.map((name) => ({ name: `raw/${move.to}/${name}`, here: join(fromFolder, name), there: join(toFolder, name) })),
          ...move.assets.map((path) => ({ name: `assets/${move.to}/${path}`, here: join(journals.root, "assets", move.from, ...path.split("/")), there: join(journals.root, "assets", move.to, ...path.split("/")) })),
        ];
        const clash = yield* files(async () => {
          // A record of the same name there for another source is never written over.
          const held = await bytesOf(join(toFolder, move.record));
          if (held !== null && (JSON.parse(held.toString("utf8")) as { source_id?: unknown }).source_id !== move.json.source_id) return `raw/${move.to}/${move.record}`;
          for (const pair of pairs) {
            const [here, there] = await Promise.all([bytesOf(pair.here), bytesOf(pair.there)]);
            if (here !== null && there !== null && !here.equals(there)) return pair.name;
          }
          return null;
        });
        if (clash !== null) {
          lines.push(`could not move ${said}: ${clash} is there already with other bytes, so none of it moved`);
          continue;
        }
        const carried = `raw/${move.from}/${move.record} moved to raw/${move.to}/`;
        if (!apply) {
          lines.push(`would move ${said}`);
          moved.push(carried);
          continue;
        }
        if (!moved.includes(carried)) moved.push(carried);
        yield* files(async () => {
          await atomicWrite(pending, JSON.stringify({ id: noteId, moved } satisfies Pending), { mode: 0o600 });
          await mkdir(toFolder, { recursive: true, mode: 0o700 });
          for (const { here, there } of pairs) {
            if (!(await exists(here))) continue;
            await mkdir(dirname(there), { recursive: true, mode: 0o700 });
            if (await exists(there)) await unlink(here);
            else await rename(here, there);
          }
          const basis = (move.json.date_basis as string).replace(OWN_BASIS, (_whole, _why, _day, since: string) => `${dayBasis(move.at)}, so it belongs to ritual day ${move.to}.${since}`);
          const record = {
            ...move.json,
            logical_ritual_date: move.to,
            date_basis: `${basis} Re-filed from ${move.from} on ${isoAt(now())}: it was filed while the close of ${refile.day} was ${when(refile.from)}, which that morning's sleep moved to ${when(refile.to)}.`,
            ...(Array.isArray(move.json.related_files)
              ? { related_files: move.json.related_files.map((name) => (typeof name === "string" && move.assets.some((path) => name === `${assetsOf(move.from)}${path}`) ? `${assetsOf(move.to)}${name.slice(assetsOf(move.from).length)}` : name)) }
              : {}),
          };
          await atomicWrite(join(toFolder, move.record), `${JSON.stringify(record, null, 2)}\n`, { mode: 0o600 });
          await unlink(join(fromFolder, move.record));
        });
        lines.push(`moved ${said}`);
      }
      if (moved.length === 0) return lines;
      const entries = days.map((day) => `Journals/${day}.md`);
      if (!apply) {
        lines.push(`would ask the journal's agent to write ${entries.join(" and ")} again`);
        return lines;
      }
      const note =
        `${REFILE_NOTE_HEAD} ${refile.day} closes at ${when(refile.to)} now that that morning's sleep is in, not at ${when(refile.from)}, so ` +
        `${moved.join("; ")}. ` +
        `The clean journals ${entries.join(" and ")} are yours to write again from their raw sources (removal-only, per the journal rules): what a moved source says belongs in its new day's.`;
      yield* Effect.gen(function* () {
        yield* (yield* Notifier).note(noteId, note);
      }).pipe(
        Effect.provide(notes),
        Effect.mapError((error) => new Error([...lines, `the note to the journal's agent could not be sent: ${error.message}`].join("; "))),
      );
      yield* files(() => rm(pending, { force: true }));
      lines.push(`asked the journal's agent to write ${entries.join(" and ")} again`);
      for (const day of days) tellChanged(day);
      return lines;
    });

const files = <A>(work: () => Promise<A>): Effect.Effect<A, Error> =>
  Effect.tryPromise({ try: work, catch: (error) => (error instanceof Error ? error : new Error(String(error))) });
