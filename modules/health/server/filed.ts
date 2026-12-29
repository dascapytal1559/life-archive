// What agents filed into the medical record at the archive's MCP door (filing.ts's tools), the second medical record
// code writes (after measured.json): modules/health/filed.json in the archive's folder, beside by-hand.json, holding
//
//   documents    each document an agent filed: the original the owner handed it (a clinic's PDF, a scan, a photo of
//                a dosing sheet), copied byte for byte into the health exports (platform-exports/health-documents/
//                <the day filed>/<its date>_<its source>/<its own name>), with its source, date, kind and the notes
//                it carries that are no result, its SHA-256 (the same file again is the same document) and who filed
//                it when;
//   results      what was transcribed from a filed document, each a result of a catalogue test (or of a test the
//                catalogue lacks, under its printed name), exactly as printed, with the document's own reference,
//                its notes, whether the reading is uncertain and why, and a doctor's stated chance immunotherapy
//                would succeed where one is written beside it;
//   treatments   each treatment recorded (its system, the tests it answers, what it is and since when), which answers
//                its results on the page as by-hand.json's treatments do;
//   attachments  which filed document belongs to which filed result or treatment (a month's dosing sheet to the
//                immunotherapy it records), shown among that record's sources.
//
// Each record has a number of its own, one count across them all, never reused. Health keeps no changesets, so the
// undo is the command: `npm run module -- health filed` lists them by number (never a value), `filed remove <n ...>` takes
// them out, a document with its results, its attachments and the copy filed in the exports (the original stays where
// the agent found it). Written whole, one change at a time (store.ts's writtenFile); the archive's nightly NAS copy and
// Time Machine keep its folder and the exports, as they keep the rest of them.

import { createHash } from "node:crypto";
import { mkdir, readFile, rm, stat } from "node:fs/promises";
import { basename, dirname, extname, join, sep } from "node:path";
import { agentGivenPath, writeOnce } from "life-archive/sdk/server.ts";
import { joinedKey, testOf, type System } from "./catalogue.ts";
import { byHandFiles, HEALTH_EXPORTS, isDay, readByHand, readImported, writtenFile, type Reading, type Treatment } from "./store.ts";

export const FILED_FILE = "filed.json";

/** Where filed documents are kept, in the archive's folder: the third of the health exports. */
export const FILED_EXPORTS = HEALTH_EXPORTS[2];

/** What a document is. */
export const DOCUMENT_KINDS = ["lab-report", "test", "scan", "assessment", "letter", "prescription", "treatment", "other"] as const;
export type DocumentKind = (typeof DOCUMENT_KINDS)[number];

/** The largest document filed, in bytes: a scan or photo is a few MB. */
export const MOST_BYTES = 64 * 1024 * 1024;

const jpeg = (head: Buffer) => head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff;
const isoMedia = (head: Buffer) => head.subarray(4, 8).toString("latin1") === "ftyp";

/** The files a document may be, by extension, each with how its first bytes begin. */
const FORMATS: Record<string, (head: Buffer) => boolean> = {
  ".pdf": (head) => head.subarray(0, 5).toString("latin1") === "%PDF-",
  ".jpg": jpeg,
  ".jpeg": jpeg,
  ".png": (head) => head.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  ".heic": isoMedia,
  ".heif": isoMedia,
  ".webp": (head) => head.subarray(0, 4).toString("latin1") === "RIFF" && head.subarray(8, 12).toString("latin1") === "WEBP",
};
export const DOCUMENT_EXTENSIONS = Object.keys(FORMATS);

/** Who wrote a record, and when (ISO). */
interface Stamp {
  by: string;
  at: string;
}

export interface FiledDocument extends Stamp {
  id: number;
  /** Where it is kept, from the archive's folder. */
  file: string;
  /** The clinic, lab or practitioner, as the document names it. */
  source: string;
  /** Its own date: the day tested, collected or written, YYYY-MM-DD. */
  date: string;
  kind: DocumentKind;
  /** The name it had when it was filed. */
  original: string;
  sha256: string;
  /** What it says that is no result (consent given, no antihistamines in the 48 hours before), as written. */
  notes: string | null;
}

export interface FiledResult extends Stamp {
  id: number;
  /** The filed document it was transcribed from. */
  document: number;
  /** The catalogue test's key, or "unknown:<printed name>" for a test the catalogue lacks. */
  test: string;
  /** The name as the document prints it. */
  printed: string;
  date: string;
  value: number | null;
  qualifier: "<" | ">" | null;
  text: string | null;
  unit: string | null;
  /** The document's own reference range or interval, as printed. */
  reference: string | null;
  note: string | null;
  page: number | null;
  /** Why the reading is not certain, when it is not. */
  uncertain: string | null;
  /** The doctor's stated chance, in percent, that immunotherapy for it would succeed. */
  immunotherapy: number | null;
}

export interface FiledTreatment extends Stamp {
  id: number;
  system: System;
  /** The catalogue tests it answers, or null for every one of its system's. */
  tests: string[] | null;
  what: string;
  /** YYYY-MM or YYYY-MM-DD. */
  since: string;
}

export interface FiledAttachment extends Stamp {
  id: number;
  document: number;
  /** The filed result or treatment it belongs to. */
  to: number;
}

export interface Filed {
  version: 1;
  /** The next record's number. */
  next: number;
  documents: FiledDocument[];
  results: FiledResult[];
  treatments: FiledTreatment[];
  attachments: FiledAttachment[];
}

/** A request the store refuses, in words for the agent. */
export class FilingRefused extends Error {}

const refuse = (message: string): never => {
  throw new FilingRefused(message);
};

const SINCE = /^\d{4}-(0[1-9]|1[0-2])(-\d{2})?$/;

/** What is wrong with a filed file, or null. */
export function filedProblem(file: Filed): string | null {
  if (file.version !== 1) return "version is 1";
  if (!Number.isInteger(file.next) || ![file.documents, file.results, file.treatments, file.attachments].every(Array.isArray)) return "next is a number, and documents, results, treatments and attachments lists";
  const ids = [...file.documents, ...file.results, ...file.treatments, ...file.attachments].map((r) => r.id);
  if (ids.some((id) => !Number.isInteger(id) || id < 1 || id >= file.next)) return "each record's number is a whole number below next";
  if (new Set(ids).size !== ids.length) return "each record has a number of its own";
  const documents = new Set(file.documents.map((d) => d.id));
  for (const d of file.documents) {
    if (!d.file || !d.source || !isDay(d.date) || !DOCUMENT_KINDS.includes(d.kind) || !/^[0-9a-f]{64}$/.test(d.sha256)) return `document ${d.id}: a file, a source, a date, a kind and its SHA-256`;
  }
  for (const r of file.results) {
    if (!documents.has(r.document)) return `result ${r.id}: its document ${r.document} is not filed`;
    if (!testOf(r.test) && !r.test.startsWith("unknown:")) return `result ${r.id}: ${JSON.stringify(r.test)} is no test`;
    if (!r.printed || !isDay(r.date)) return `result ${r.id}: its printed name and a date`;
    if ((r.value === null) === (r.text === null)) return `result ${r.id}: a value or a text, one of them`;
    if (r.value !== null && !Number.isFinite(r.value)) return `result ${r.id}: its value is a number`;
    if (r.immunotherapy !== null && !(r.immunotherapy >= 0 && r.immunotherapy <= 100)) return `result ${r.id}: immunotherapy is a percentage`;
  }
  for (const t of file.treatments) {
    if (!t.what || !SINCE.test(t.since) || (t.since.length > 7 && !isDay(t.since))) return `treatment ${t.id}: what it is, and since when (YYYY-MM or YYYY-MM-DD)`;
    if (t.tests !== null && (t.tests.length === 0 || t.tests.some((key) => testOf(key)?.system !== t.system))) return `treatment ${t.id}: its tests are its system's`;
  }
  const owners = new Set([...file.results, ...file.treatments].map((r) => r.id));
  for (const a of file.attachments) {
    if (!documents.has(a.document) || !owners.has(a.to)) return `attachment ${a.id}: a filed document, to a filed result or treatment`;
  }
  return null;
}

const filedFile = writtenFile<Filed>(FILED_FILE, () => ({ version: 1, next: 1, documents: [], results: [], treatments: [], attachments: [] }), filedProblem);

/** modules/health/filed.json, or null when there is none; an Error naming what is wrong when it is not as this file says. */
export const readFiled = filedFile.read;

/**
 * The document at `path` (its full path on this computer, "~/" read as the home folder), read whole and checked: a PDF
 * or a picture that is what its name says, at most MOST_BYTES, never a file of a place of the sensitive tier (the archive's own
 * folder, where it is filed already or is someone's message's media, a Photos library, the Mac's messages and the rest:
 * the SDK's agentGivenPath); else FilingRefused, saying why.
 */
export async function documentAt(path: string, dataDir: string): Promise<{ bytes: Buffer; original: string; sha256: string }> {
  const at = agentGivenPath(path, dataDir);
  if ("refused" in at) return refuse(at.refused);
  const real = at.real;
  const info = await stat(real).catch(() => refuse(`there is no file at ${path}`));
  const format = FORMATS[extname(real).toLowerCase()];
  if (!format) refuse(`a document is a PDF or a picture (${DOCUMENT_EXTENSIONS.join(", ")}), and ${basename(path)} is not`);
  if (!info.isFile() || info.size === 0) refuse(`${path} is no file with anything in it`);
  if (info.size > MOST_BYTES) refuse(`${basename(path)} is ${Math.ceil(info.size / 1024 / 1024)} MB; a document is at most ${MOST_BYTES / 1024 / 1024} MB`);
  const bytes = await readFile(real);
  if (!format(bytes.subarray(0, 16))) refuse(`${basename(path)} is not the ${extname(real).toLowerCase()} file its name says`);
  return { bytes, original: basename(real), sha256: createHash("sha256").update(bytes).digest("hex") };
}

/**
 * The PDF of the exports (from the archive's folder `dataDir`, not a filed document's) with these very bytes whose
 * results reach the record already: one the import reads (imported.json's "report") or one transcribed by hand
 * (by-hand.json); null when none is. An export the import leaves unread, or one by-hand.json skips, may be filed, as
 * its results reach the record no other way: a reader written later for its layout must skip a PDF filed already, so
 * its results are never imported twice.
 */
async function readTwin(dataDir: string, read: DocumentAsk["read"]): Promise<string | null> {
  const [imported, byHand] = await Promise.all([readImported(dataDir), readByHand(dataDir)]);
  const reached = new Set([...(imported?.files ?? []).filter((f) => f.read === "report").map((f) => f.path), ...byHandFiles(byHand).transcribed]);
  for (const file of reached) {
    if (!file.toLowerCase().endsWith(".pdf") || file.startsWith(`${FILED_EXPORTS}${sep}`)) continue;
    const path = join(dataDir, file);
    if ((await stat(path).catch(() => null))?.size !== read.bytes.length) continue;
    if (createHash("sha256").update(await readFile(path)).digest("hex") === read.sha256) return file;
  }
  return null;
}

/** A source as a folder's name: its letters and digits, words joined by "_" ("Sample_Allergy_Clinic"). */
export function sourceFolder(source: string): string {
  return source.normalize("NFKD").replace(/\p{M}/gu, "").replace(/[^\p{L}\p{N}]+/gu, "_").replace(/^_+|_+$/g, "").slice(0, 80) || "unnamed";
}

/** The filed result or treatment numbered `id`, which a document may be attached to; else FilingRefused. */
function attachable(file: Filed, id: number): void {
  if (!file.results.some((r) => r.id === id) && !file.treatments.some((t) => t.id === id)) refuse(`#${id} is no filed result or treatment, which is what a document is attached to`);
}

/** Attaches the document to `to`, unless it is already; answers the attachment, new or kept. */
function attach(file: Filed, document: number, to: number, stamp: Stamp): FiledAttachment {
  const kept = file.attachments.find((a) => a.document === document && a.to === to);
  if (kept) return kept;
  const attachment = { id: file.next++, document, to, ...stamp };
  file.attachments.push(attachment);
  return attachment;
}

export interface DocumentAsk extends Stamp {
  /** What documentAt read. */
  read: { bytes: Buffer; original: string; sha256: string };
  source: string;
  date: string;
  kind: DocumentKind;
  notes: string | null;
  /** A filed result or treatment to attach it to. */
  attachTo: number | null;
  /** The day it is filed, YYYY-MM-DD, its export's folder. */
  today: string;
}

/**
 * Files a document: copied into the exports and recorded, or, when the same bytes are filed already, that document
 * (replayed), attached to `attachTo` either way; refused when the same bytes are an export PDF whose results reach
 * the record already (readTwin). Nothing is kept when the record cannot be written.
 */
export async function fileDocument(dataDir: string, ask: DocumentAsk): Promise<{ document: FiledDocument; replayed: boolean; attachment: FiledAttachment | null }> {
  let copied: string | null = null;
  try {
    return await filedFile.change(dataDir, async (file) => {
      if (ask.attachTo !== null) attachable(file, ask.attachTo);
      const stamp = { by: ask.by, at: ask.at };
      let document = file.documents.find((d) => d.sha256 === ask.read.sha256);
      const replayed = document !== undefined;
      if (!document) {
        const twin = await readTwin(dataDir, ask.read);
        if (twin !== null) refuse(`the same file is in the health exports already, as ${twin}, and its results are read into the record from there`);
        const folder = join(FILED_EXPORTS, ask.today, `${ask.date}_${sourceFolder(ask.source)}`);
        const ext = extname(ask.read.original);
        const stem = ask.read.original.slice(0, ask.read.original.length - ext.length);
        for (let n = 1; copied === null; n++) {
          const name = n === 1 ? ask.read.original : `${stem} (${n})${ext}`;
          const path = join(dataDir, folder, name);
          await mkdir(dirname(path), { recursive: true });
          if (await writeOnce(path, ask.read.bytes)) copied = join(folder, name);
        }
        document = { id: file.next++, file: copied, source: ask.source, date: ask.date, kind: ask.kind, original: ask.read.original, sha256: ask.read.sha256, notes: ask.notes, ...stamp };
        file.documents.push(document);
      }
      const attachment = ask.attachTo === null ? null : attach(file, document.id, ask.attachTo, stamp);
      return { document, replayed, attachment };
    });
  } catch (error) {
    if (copied !== null) await rm(join(dataDir, copied), { force: true });
    throw error;
  }
}

/** A result to add: its day null for its document's own. */
export type ResultAsk = Omit<FiledResult, "id" | "document" | "by" | "at" | "date"> & { date: string | null };

/** Keeps results transcribed from the filed document `document`, numbered in turn; refused, keeping none, when one repeats a test of that document on its day. */
export const addResults = (dataDir: string, document: number, asked: readonly ResultAsk[], stamp: Stamp): Promise<FiledResult[]> =>
  filedFile.change(dataDir, (file) => {
    const own = file.documents.find((d) => d.id === document) ?? refuse(`#${document} is no filed document: file it first with health_document_file`);
    const results = asked.map((result) => ({ ...result, date: result.date ?? own.date }));
    const keyOf = (r: { test: string; date: string }) => `${r.test} ${r.date}`;
    const before = new Map(file.results.filter((r) => r.document === document).map((r) => [keyOf(r), r.id]));
    const seen = new Set<string>();
    for (const result of results) {
      const already = before.get(keyOf(result));
      if (already !== undefined) refuse(`document #${document} has a result for ${result.test} on ${result.date} already (#${already}; \`npm run module -- health filed remove ${already}\` takes it out)`);
      if (seen.has(keyOf(result))) refuse(`${result.test} on ${result.date} is given twice`);
      seen.add(keyOf(result));
    }
    const kept = results.map((result) => ({ id: file.next++, document, ...result, ...stamp }));
    file.results.push(...kept);
    return kept;
  });

export type TreatmentAsk = Omit<FiledTreatment, "id" | "by" | "at">;

/** Records a treatment, or answers the same one recorded before (replayed); attaches the filed documents `documents` to it. */
export const addTreatment = (dataDir: string, treatment: TreatmentAsk, documents: readonly number[], stamp: Stamp): Promise<{ treatment: FiledTreatment; replayed: boolean; attachments: FiledAttachment[] }> =>
  filedFile.change(dataDir, (file) => {
    const missing = documents.filter((id) => !file.documents.some((d) => d.id === id));
    if (missing.length > 0) refuse(`${missing.map((id) => `#${id}`).join(", ")} ${missing.length === 1 ? "is no filed document" : "are no filed documents"}: nothing recorded`);
    const testsOf = (tests: readonly string[] | null) => JSON.stringify(tests && [...tests].sort());
    const same = (t: FiledTreatment) => t.system === treatment.system && t.what === treatment.what && t.since === treatment.since && testsOf(t.tests) === testsOf(treatment.tests);
    let kept = file.treatments.find(same);
    const replayed = kept !== undefined;
    if (!kept) {
      kept = { id: file.next++, ...treatment, tests: treatment.tests && [...treatment.tests].sort(), ...stamp };
      file.treatments.push(kept);
    }
    return { treatment: kept, replayed, attachments: documents.map((d) => attach(file, d, kept.id, stamp)) };
  });

/**
 * Takes records out by number, in one write: a document with its results and every attachment of it, a result or
 * treatment with its attachments; then deletes each removed document's copy in the exports. Answers what went.
 */
export async function removeFiled(dataDir: string, ids: readonly number[]): Promise<{ removed: Array<{ id: number; kind: "document" | "result" | "treatment" | "attachment" }>; deleted: string[] }> {
  const gone = await filedFile.change(dataDir, (file) => {
    const wanted = new Set(ids);
    const documents = file.documents.filter((d) => wanted.has(d.id));
    const fromDocuments = new Set(documents.map((d) => d.id));
    const results = file.results.filter((r) => wanted.has(r.id) || fromDocuments.has(r.document));
    const treatments = file.treatments.filter((t) => wanted.has(t.id));
    const owners = new Set([...results, ...treatments].map((r) => r.id));
    const attachments = file.attachments.filter((a) => wanted.has(a.id) || fromDocuments.has(a.document) || owners.has(a.to));
    const out = <T extends { id: number }>(list: T[], removed: T[]) => list.filter((r) => !removed.includes(r));
    file.documents = out(file.documents, documents);
    file.results = out(file.results, results);
    file.treatments = out(file.treatments, treatments);
    file.attachments = out(file.attachments, attachments);
    return {
      removed: [
        ...documents.map((r) => ({ id: r.id, kind: "document" as const })),
        ...results.map((r) => ({ id: r.id, kind: "result" as const })),
        ...treatments.map((r) => ({ id: r.id, kind: "treatment" as const })),
        ...attachments.map((r) => ({ id: r.id, kind: "attachment" as const })),
      ].sort((a, b) => a.id - b.id),
      deleted: documents.map((d) => d.file),
    };
  });
  for (const file of gone.deleted) await rm(join(dataDir, file), { force: true });
  return gone;
}

/** The files of the documents attached to the filed record `id`. */
function attachedTo(file: Filed, id: number): string[] {
  return file.attachments.filter((a) => a.to === id).flatMap((a) => file.documents.filter((d) => d.id === a.document).map((d) => d.file));
}

/**
 * Each filed result as a result of its test (one filed before the catalogue knew its printed name, of the test that has
 * it now), from its document's source; the documents attached to it among its sources, after its own.
 */
export function filedReadings(file: Filed | null): Reading[] {
  if (!file) return [];
  return file.results.map((r) => {
    const document = file.documents.find((d) => d.id === r.document)!;
    return {
      test: joinedKey(r),
      date: r.date,
      value: r.value,
      qualifier: r.qualifier,
      text: r.text,
      unit: r.unit,
      printed: r.printed,
      labRange: r.reference,
      lab: document.source,
      sources: [r.page === null ? document.file : `${document.file} p${r.page}`, ...attachedTo(file, r.id)],
      alsoAs: [],
      note: r.note,
      ...(r.uncertain === null ? {} : { uncertain: r.uncertain }),
      ...(r.immunotherapy === null ? {} : { immunotherapy: r.immunotherapy }),
      filed: r.id,
    };
  });
}

/** Each filed treatment as by-hand.json's are, with its number and the files of the documents attached to it. */
export function filedTreatments(file: Filed | null): Array<Treatment & { filed: number; sources: string[] }> {
  return (file?.treatments ?? []).map((t) => ({ system: t.system, ...(t.tests ? { tests: t.tests } : {}), what: t.what, since: t.since, filed: t.id, sources: attachedTo(file!, t.id) }));
}
