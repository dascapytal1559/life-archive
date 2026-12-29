// Reading the health exports into the archive's health results (`npm run module -- health import`; docs/features.md's "Health"):
// every PDF under each of HEALTH_EXPORTS' <export date>/ folders (Everlab's, My Health Record's and the documents
// agents filed; a new export goes beside the others, as every platform's does), each read as the lab report it is (an
// Everlab Pathology Results Report, everlab.ts; a QML Pathology report as My Health Record attaches it, qml.ts), or
// left to health/filed.json when an agent filed it (or when its bytes are those of a document an agent filed: the
// filed copy wins, so a PDF filed from Downloads and later exported again shows its results once), or to
// health/by-hand.json when that file transcribes it or skips it, or listed as unread for someone to transcribe. Run
// again at any time: it reads every export afresh and writes health/imported.json whole, so the same exports always
// give the same file.

import { createHash } from "node:crypto";
import { readdir, readFile, stat } from "node:fs/promises";
import { join, relative } from "node:path";
import { isPathologyReport, readPathologyReport } from "./everlab.ts";
import { readPdfLines, type PdfLine } from "./pdf.ts";
import { isQmlReport, readQmlReport } from "./qml.ts";
import { MOST_BYTES, readFiled, type Filed } from "./filed.ts";
import { byHandFiles, HEALTH_EXPORTS, readByHand, readImported, writeImported, type ByHand, type FileRead, type Imported, type Reading } from "./store.ts";

/** Where Everlab's exports are, in the archive's folder. */
export const EVERLAB_EXPORTS = HEALTH_EXPORTS[0];

/** Where My Health Record's exports are, in the archive's folder. */
export const MY_HEALTH_RECORD_EXPORTS = HEALTH_EXPORTS[1];

/** The lab reports the import reads, each by whether a PDF's pages are one and how its results are read. */
const FORMATS: ReadonlyArray<{ is: (pages: readonly PdfLine[][]) => boolean; read: (pages: readonly PdfLine[][], file: string) => Reading[] }> = [
  { is: isPathologyReport, read: readPathologyReport },
  { is: isQmlReport, read: readQmlReport },
];

export interface ImportAsk {
  dataDir: string;
  byHand: ByHand | null;
  /** What agents filed (filed.ts): their documents are left to it, as by-hand.json's are to it. */
  filed?: Filed | null;
  /** Reads PDFs as lines of cells (pdf.ts); a test gives made-up ones. */
  read?: (files: readonly string[]) => Promise<Map<string, PdfLine[][]>>;
  now?: Date;
}

/**
 * After filed documents are taken out: when imported.json names one of `documents` as an export's twin (its results
 * counted from the filed copy and none read from the export), the exports are read again and imported.json written, so
 * that export's results count again. Null when imported.json names none of them.
 */
export async function importAgainForRemoved(dataDir: string, documents: readonly number[], options: Pick<ImportAsk, "read" | "now"> = {}): Promise<{ imported: Imported; written: string } | null> {
  const before = await readImported(dataDir);
  if (!before?.files.some((f) => f.read === "twin" && f.twin !== undefined && documents.includes(f.twin))) return null;
  const [byHand, filed] = await Promise.all([readByHand(dataDir), readFiled(dataDir)]);
  const imported = await importHealth({ dataDir, byHand, filed, ...options });
  return { imported, written: await writeImported(dataDir, imported) };
}

/** What the exports hold now, as health/imported.json would keep it. */
export async function importHealth({ dataDir, byHand, filed = null, read = readPdfLines, now = new Date() }: ImportAsk): Promise<Imported> {
  const found = await Promise.all(HEALTH_EXPORTS.map((root) => everyFile(join(dataDir, root))));
  const pdfs = found.flat().filter((file) => file.toLowerCase().endsWith(".pdf")).map((file) => relative(dataDir, file)).sort();
  const { transcribed, skipped } = byHandFiles(byHand);
  const filedFiles = new Set((filed?.documents ?? []).map((document) => document.file));
  // An export PDF with the very bytes of a document an agent filed is that document: the filed copy wins, over by-hand.json too, so its results are not read twice.
  const filedBySha = new Map((filed?.documents ?? []).map((document) => [document.sha256, document.id]));
  const twins = new Map<string, number>();
  if (filedBySha.size > 0) {
    for (const file of pdfs) {
      if (filedFiles.has(file)) continue;
      const path = join(dataDir, file);
      if ((await stat(path)).size > MOST_BYTES) continue;
      const twin = filedBySha.get(createHash("sha256").update(await readFile(path)).digest("hex"));
      if (twin !== undefined) twins.set(file, twin);
    }
  }
  const leftTo = (file: string): FileRead | null => (filedFiles.has(file) ? "filed" : twins.has(file) ? "twin" : transcribed.has(file) ? "by-hand" : skipped.has(file) ? "skipped" : null);
  const toRead = pdfs.filter((file) => leftTo(file) === null);
  const lines = await read(toRead.map((file) => join(dataDir, file)));
  const files: Imported["files"] = [];
  const readings: Reading[] = [];
  for (const file of pdfs) {
    const left = leftTo(file);
    if (left === "twin") {
      files.push({ path: file, read: left, twin: twins.get(file) });
      continue;
    }
    if (left !== null) {
      files.push({ path: file, read: left });
      continue;
    }
    const pages = lines.get(join(dataDir, file)) ?? [];
    // A report none of whose results could be read is laid out in a way the reader does not know: one to transcribe.
    const read = FORMATS.find((f) => f.is(pages))?.read(pages, file) ?? [];
    files.push({ path: file, read: read.length > 0 ? "report" : "unread" });
    readings.push(...read);
  }
  return { version: 1, importedAt: now.toISOString(), files, readings: sameOnce(readings) };
}

/** Readings printed alike by two files (a panel exported twice) kept once, with both files; then in date and test order. */
export function sameOnce(readings: readonly Reading[]): Reading[] {
  const kept = new Map<string, Reading>();
  for (const reading of readings) {
    const key = JSON.stringify([reading.test, reading.date, reading.value, reading.qualifier, reading.text, reading.unit, reading.alsoAs]);
    const same = kept.get(key);
    if (same) same.sources = [...new Set([...same.sources, ...reading.sources])];
    else kept.set(key, { ...reading, sources: [...reading.sources] });
  }
  return [...kept.values()].sort((a, b) => a.date.localeCompare(b.date) || a.test.localeCompare(b.test) || a.sources[0].localeCompare(b.sources[0]));
}

/** Every file under `dir` (dot files too: Everlab names some panels ".ANAEMIA.pdf"); none when it is not there. */
async function everyFile(dir: string): Promise<string[]> {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true, recursive: true });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
  return entries.filter((entry) => entry.isFile()).map((entry) => join(entry.parentPath, entry.name));
}
