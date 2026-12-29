// T3 Code's chart annotations, kept in the archive so the AI usage page's chart carries the same dated notes as T3's
// Usage chart (fork/README.md's "Chart annotations"; the captain, 3 December 2026: "add annotations just like T three
// code"). The captain writes them in a file of his own beside T3's data, `<T3 home>/userdata/usage-annotations.json`: a
// list, each note a day (YYYY-MM-DD), a label, and optionally `"logo": "t3"` (T3's logo after the label). Each night
// reads it and keeps the list whole in the module's meta (ANNOTATIONS_KEY), in place of the last night's, so the page
// shows an edit the night after it, where T3's shows it at once. No file is no notes, as in T3; a file that is no such
// list leaves the last night's as they were, and the night says why.

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { getMeta, setMeta, type Db } from "life-archive/sdk/server.ts";
import { ANNOTATIONS_KEY } from "../db.ts";
import type { UsageAnnotation } from "../../wire.ts";

/** T3's annotations file under its home (T3Command's `home`). */
export const annotationsFile = (home: string): string => join(home, "userdata", "usage-annotations.json");

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** The notes in the file's text, oldest first, a note given twice once, or why it is no list of notes (T3 takes it whole or not at all). */
export function readAnnotations(text: string): UsageAnnotation[] | string {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return "not JSON";
  }
  if (!Array.isArray(raw)) return "not a list";
  const notes: UsageAnnotation[] = [];
  for (const entry of raw as Array<Record<string, unknown>>) {
    if (!entry || typeof entry !== "object") return "a note that is not an object";
    if (typeof entry.date !== "string" || !DAY.test(entry.date)) return "a note with no day (YYYY-MM-DD)";
    const label = typeof entry.label === "string" ? entry.label.trim() : "";
    if (!label) return "a note with no label";
    if (entry.logo !== undefined && entry.logo !== "t3") return `a logo T3 does not draw (${JSON.stringify(entry.logo)})`;
    const note: UsageAnnotation = { date: entry.date, label, ...(entry.logo === "t3" ? { logo: "t3" as const } : {}) };
    if (!notes.some((n) => n.date === note.date && n.label === note.label && n.logo === note.logo)) notes.push(note);
  }
  return notes.sort((a, b) => a.date.localeCompare(b.date));
}

/** The notes read from `file` and kept in `db` (or, with `dryRun`, only read): none when there is no file; fails on one that is no list of notes. */
export function fileAnnotations(db: Db, file: string, { dryRun = false } = {}): UsageAnnotation[] {
  const read = existsSync(file) ? readAnnotations(readFileSync(file, "utf8")) : [];
  if (typeof read === "string") throw new Error(`T3's annotations (${file}): ${read}`);
  if (!dryRun) setMeta(db, ANNOTATIONS_KEY, JSON.stringify(read));
  return read;
}

/** The notes as last kept (written by fileAnnotations alone); none before the first. */
export function annotations(db: Db): UsageAnnotation[] {
  const kept = getMeta(db, ANNOTATIONS_KEY);
  return kept === null ? [] : (JSON.parse(kept) as UsageAnnotation[]);
}
