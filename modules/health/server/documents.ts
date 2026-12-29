// The documents of the health exports, for agents (agents.ts's health_records and health_document): which there are,
// each with its day and lab, and their text, read from the PDFs themselves as the import reads them (pdf.ts: PDFKit on
// macOS, pdftotext elsewhere), kept in memory while a file is unchanged. The archive keeps no copy of a document's text:
// it is read from the export each time a file is new or changed, in well under a second for a few dozen reports.

import { stat } from "node:fs/promises";
import { join } from "node:path";
import type { Filed } from "./filed.ts";
import { readPdfLines, type PdfLine } from "./pdf.ts";
import { holdsAny, type DocumentEntry, type HealthRecord } from "./records.ts";
import { byHandFiles, fileOf, HEALTH_EXPORTS, type ByHand, type Imported } from "./store.ts";

/** A document's text: its pages, each its lines, each line's cells joined by two spaces. */
export type DocumentText = string[][];

/** What reads PDFs into lines: pdf.ts's, or a test's own. */
export type PdfReader = (files: readonly string[]) => Promise<Map<string, PdfLine[][]>>;

/**
 * Every document of the health exports the archive knows of: each PDF the import found (imported.json's files), each
 * file by-hand.json reads and each an agent filed (filed.json's, a picture among them), from the archive's folder; its
 * day, a filed document's own, else the earliest record read from it, else one its path names below the export's own
 * date; its lab, a filed document's source, else the one most of its results name, else its transcription's.
 */
export function healthDocuments(imported: Imported | null, byHand: ByHand, records: readonly HealthRecord[], filed: Filed | null = null): DocumentEntry[] {
  const read = new Map<string, DocumentEntry["read"]>((imported?.files ?? []).map((file) => [file.path, file.read]));
  const { transcribed, skipped } = byHandFiles(byHand);
  for (const file of transcribed) if (!read.has(file)) read.set(file, "by-hand");
  for (const file of skipped) if (!read.has(file)) read.set(file, "skipped");
  for (const document of filed?.documents ?? []) read.set(document.file, "filed");
  return [...read].map(([file, how]) => {
    const own = filed?.documents.find((document) => document.file === file);
    if (own) return { file, date: own.date, lab: own.source, read: how, filed: { number: own.id, kind: own.kind, notes: own.notes } };
    const from = records.filter((record) => record.sources.some((source) => fileOf(source) === file));
    const days = from.map((record) => record.date).filter((date): date is string => date !== null).sort();
    const labs = new Map<string, number>();
    for (const record of from) if (typeof record.lab === "string") labs.set(record.lab, (labs.get(record.lab) ?? 0) + 1);
    const lab = [...labs].sort((a, b) => b[1] - a[1])[0]?.[0] ?? byHand.documents.find((document) => document.file === file)?.lab ?? null;
    return { file, date: days[0] ?? dayInPath(file), lab, read: how };
  });
}

/** A day the path names below its export's own date folder ("…/2026-10-15/2026-03-10_Melbourne_Pathology/…"), or null. */
export function dayInPath(file: string): string | null {
  const root = HEALTH_EXPORTS.find((r) => file.startsWith(`${r}/`));
  const below = root ? file.slice(root.length + 1).split("/").slice(1).join("/") : file;
  return /(\d{4}-\d{2}-\d{2})/.exec(below)?.[1] ?? null;
}

/** What each reader has read, by file: kept while the file's time and size are unchanged. */
const caches = new WeakMap<PdfReader, Map<string, { mtimeMs: number; size: number; text: DocumentText }>>();

/**
 * The text of each file (from the archive's folder `dataDir`), read once and kept while the file is unchanged; a file
 * that is gone, or is no PDF, has none. An Error when the PDF reader cannot run, naming why.
 */
export async function documentTexts(dataDir: string, files: readonly string[], read: PdfReader = readPdfLines): Promise<Map<string, DocumentText>> {
  const cache = caches.get(read) ?? new Map<string, { mtimeMs: number; size: number; text: DocumentText }>();
  caches.set(read, cache);
  const texts = new Map<string, DocumentText>();
  const toRead: Array<{ file: string; path: string; mtimeMs: number; size: number }> = [];
  for (const file of files) {
    if (!file.toLowerCase().endsWith(".pdf")) continue;
    const path = join(dataDir, file);
    const found = await stat(path).catch(() => null);
    if (!found) continue;
    const kept = cache.get(path);
    if (kept && kept.mtimeMs === found.mtimeMs && kept.size === found.size) texts.set(file, kept.text);
    else toRead.push({ file, path, mtimeMs: found.mtimeMs, size: found.size });
  }
  if (toRead.length > 0) {
    const pages = await read(toRead.map((f) => f.path));
    for (const { file, path, mtimeMs, size } of toRead) {
      const text = (pages.get(path) ?? []).map((page) => page.map((line) => line.map(([cell]) => cell).join("  ")));
      cache.set(path, { mtimeMs, size, text });
      texts.set(file, text);
    }
  }
  return texts;
}

/** The lines of each document's text holding any of `query`'s words (as records.ts's holdsAny finds them), with their page (from 1). */
export function matchingLines(texts: ReadonlyMap<string, DocumentText>, query: readonly string[]): Map<string, Array<{ page: number; line: string }>> {
  const found = new Map<string, Array<{ page: number; line: string }>>();
  if (query.length === 0) return found;
  for (const [file, pages] of texts) {
    const lines = pages.flatMap((page, i) => page.filter((line) => holdsAny(line, query)).map((line) => ({ page: i + 1, line })));
    if (lines.length > 0) found.set(file, lines);
  }
  return found;
}
