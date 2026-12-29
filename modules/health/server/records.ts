// The medical record as an agent reads it (agents.ts's health_records): every record the Medical record page shows, flattened
// to one list of the same shape whatever it is (a lab's result, a scan's, the physical assessment's, a measurement the
// owner took, an immunisation, a medicine, a Medicare service or PBS item, and each document of the health exports),
// and that list filtered by words, kind and days. Built on the page's own answer (judge.ts's healthAnswer), so a result
// stands here as it stands on the page: judged, by the same authority, with the same range.
//
// Pure: the documents and their text come from documents.ts.

import { testOf } from "./catalogue.ts";
import type { DocumentKind } from "./filed.ts";
import { SELF_MEASURED } from "./measured.ts";
import { fileOf, type FileRead } from "./store.ts";
import type { HealthAnswer, Limits } from "../wire.ts";

/** What a record is, as health_records' `kind` names it. */
export const RECORD_KINDS = ["lab", "scan", "assessment", "measurement", "immunisation", "medicine", "service", "pbs", "treatment", "document"] as const;
export type RecordKind = (typeof RECORD_KINDS)[number];

/** One record of the medical record, as health_records answers it: its kind, day and name first, the rest as it has them. */
export interface HealthRecord {
  kind: RecordKind;
  /** The day (collected, given, dispensed, supplied), YYYY-MM-DD, or YYYY-MM for a treatment begun in a month; null for a document no record or name dates. */
  date: string | null;
  /** The test's name as the Medical record page writes it, the disease, the medicine, the service, or the document's file. */
  name: string;
  /** Where it was read: each file, from the archive's folder, with " p<page>" where it helps. Read one whole with health_document. */
  sources: string[];
  [more: string]: unknown;
}

/** A document of the health exports (documents.ts), with the lines of its text that matched, if any. */
export interface DocumentEntry {
  file: string;
  date: string | null;
  lab: string | null;
  /** How it was read: as a lab report, by hand (transcribed in by-hand.json), skipped by hand, filed by an agent (filed.json), or not at all. */
  read: FileRead;
  /** For a document an agent filed: its number, what it is, and its notes that are no result. */
  filed?: { number: number; kind: DocumentKind; notes: string | null };
}

/** What a filter asks for: any of `query`'s words (each case-insensitive, matched where a word begins: holdsAny), these kinds, these days. */
export interface RecordFilter {
  query: readonly string[];
  kinds: readonly RecordKind[];
  from: string | null;
  to: string | null;
}

/** An interval as words: "3.5–5.2", "< 5.2", "> 1.0", "≤ 120". */
export function limitsText(limits: Limits | null): string | null {
  if (!limits) return null;
  const { low, high, lowOpen, highOpen } = limits;
  if (low !== null && high !== null) return `${low}–${high}`;
  if (high !== null) return `${highOpen ? "<" : "≤"} ${high}`;
  if (low !== null) return `${lowOpen ? ">" : "≥"} ${low}`;
  return null;
}

/**
 * Every record the page's answer holds, but the documents (documentRecords adds them), in no order. `kindOf` names
 * what a filed document is, so a result from a filed scan or assessment is one.
 */
export function answerRecords(answer: HealthAnswer, kindOf: (file: string) => DocumentKind | null = () => null): HealthRecord[] {
  const physicalFiles = new Set(answer.physical.map((physical) => physical.file));
  const results = answer.tests.flatMap((test) =>
    test.points.map((point): HealthRecord => {
      const filedAs = kindOf(fileOf(point.sources[0]));
      const kind: RecordKind = point.lab.startsWith(SELF_MEASURED)
        ? "measurement"
        : filedAs === "scan" || filedAs === "assessment"
          ? filedAs
          : point.sources.some((source) => physicalFiles.has(fileOf(source)))
            ? "assessment"
            : testOf(test.key)?.system === "body"
              ? "scan"
              : "lab";
      const result = point.value !== null ? `${point.qualifier ?? ""}${point.value}${point.unit ? ` ${point.unit}` : ""}` : (point.text ?? "");
      return {
        kind,
        date: point.date,
        name: test.name,
        test: test.key,
        system: test.system,
        result,
        printed: point.printed,
        status: point.status,
        range: limitsText(point.limits),
        rangeBy: point.by,
        labRange: point.labRange,
        alsoAs: point.alsoAs,
        note: point.note,
        ...(point.uncertain !== null ? { uncertain: point.uncertain } : {}),
        ...(point.immunotherapy !== null ? { immunotherapy: `${point.immunotherapy}%` } : {}),
        lab: point.lab,
        ...(test.treatment ? { treatment: test.treatment } : {}),
        ...(point.filed !== null ? { filed: point.filed } : {}),
        sources: point.sources,
      };
    }),
  );
  // Each physical assessment's numbers that are no test's reading (a measured one is a result above, on its day).
  const physical = answer.physical.flatMap(({ file, date, groups }) =>
    groups
      .filter((group) => group.from !== "measured")
      .flatMap((group) =>
        group.numbers.map((number): HealthRecord => ({
          kind: "assessment",
          date,
          name: number.label,
          result: number.value !== null ? `${number.value}${number.unit ? ` ${number.unit}` : ""}` : (number.text ?? ""),
          from: group.from,
          everlab: number.everlab,
          status: number.status,
          sources: [number.page === null ? file : `${file} p${number.page}`],
        })),
      ),
  );
  const { immunisations, medicines, services, pbs, treatments } = answer.records;
  return [
    ...results,
    ...physical,
    ...immunisations.map((r): HealthRecord => ({ kind: "immunisation", date: r.date, name: r.against, vaccine: r.vaccine, diseases: r.diseases.map((d) => d.everyday ?? d.name), transcribed: r.transcribed, sources: r.sources })),
    ...medicines.map((r): HealthRecord => ({ kind: "medicine", date: r.date, name: r.medicine, record: r.record, brand: r.brand, directions: r.directions, supply: r.supply, transcribed: r.transcribed, sources: r.sources })),
    ...services.map((r): HealthRecord => ({ kind: "service", date: r.date, name: r.description, item: r.item, provider: r.provider, fee: r.fee, transcribed: r.transcribed, sources: r.sources })),
    ...pbs.map((r): HealthRecord => ({ kind: "pbs", date: r.supplied, name: r.medicine, prescribed: r.prescribed, brand: r.brand, form: r.form, quantity: r.quantity, repeats: r.repeats, code: r.code, transcribed: r.transcribed, sources: r.sources })),
    // A treatment's day is when it began: YYYY-MM-DD, or YYYY-MM where only the month is known.
    ...treatments.map((r): HealthRecord => ({ kind: "treatment", date: r.since, name: r.what, system: r.system, tests: r.tests ?? `every ${r.system} result`, ...(r.filed !== null ? { filed: r.filed } : {}), sources: r.sources })),
  ];
}

/** At most this many matching lines of one document are answered; health_document reads it whole. */
export const LINES_PER_DOCUMENT = 12;

/** The documents as records: each with its day, lab, how it was read, how many records were read from it, and the lines of its text that matched (the first LINES_PER_DOCUMENT, and how many more). */
export function documentRecords(
  documents: readonly DocumentEntry[],
  records: readonly HealthRecord[],
  matches: ReadonlyMap<string, Array<{ page: number; line: string }>>,
): HealthRecord[] {
  return documents.map((document) => {
    const lines = matches.get(document.file);
    return {
      kind: "document",
      date: document.date,
      name: document.file,
      lab: document.lab,
      read: document.read,
      ...(document.filed ? { filed: document.filed.number, documentKind: document.filed.kind, ...(document.filed.notes ? { notes: document.filed.notes } : {}) } : {}),
      records: records.filter((record) => record.sources.some((source) => fileOf(source) === document.file)).length,
      ...(lines ? { lines: lines.slice(0, LINES_PER_DOCUMENT), ...(lines.length > LINES_PER_DOCUMENT ? { moreLines: lines.length - LINES_PER_DOCUMENT } : {}) } : {}),
      sources: [document.file],
    };
  });
}

/** A date's first day, to compare with YYYY-MM-DD: a month's (YYYY-MM) is its 1st. */
const firstDayOf = (date: string): string => (date.length === 7 ? `${date}-01` : date);
/** A date's last day, to compare with YYYY-MM-DD: a month's (YYYY-MM) sorts after each of its days. */
const lastDayOf = (date: string): string => (date.length === 7 ? `${date}-31` : date);

/** Whether a record is one the filter asks for (a month-only date, a treatment's, when its month meets the days); a document matches its words by its name, or by its text's `lines`. */
export function matches(record: HealthRecord, filter: RecordFilter): boolean {
  if (filter.kinds.length > 0 && !filter.kinds.includes(record.kind)) return false;
  if (filter.from !== null && (record.date === null || lastDayOf(record.date) < filter.from)) return false;
  if (filter.to !== null && (record.date === null || firstDayOf(record.date) > filter.to)) return false;
  if (filter.query.length === 0) return true;
  if (record.kind === "document" && Array.isArray(record.lines) && record.lines.length > 0) return true;
  return holdsAny(wordsOf(record), filter.query);
}

const LETTER_OR_DIGIT = /[\p{L}\p{N}]/u;

/**
 * Whether `text` holds any of `query`'s words or phrases, without case, where a word of it begins: "ferr" finds
 * "Ferritin" and "ige" finds "specific IgE", but not "antigen".
 */
export function holdsAny(text: string, query: readonly string[]): boolean {
  const lower = text.toLowerCase();
  return query.some((word) => {
    const sought = word.toLowerCase();
    for (let at = lower.indexOf(sought); at !== -1; at = lower.indexOf(sought, at + 1)) {
      if (at === 0 || !LETTER_OR_DIGIT.test(lower[at - 1]) || !LETTER_OR_DIGIT.test(sought[0])) return true;
    }
    return false;
  });
}

/** Every text a record holds, its sources among them, as one string to search. */
function wordsOf(record: HealthRecord): string {
  const texts: string[] = [];
  const walk = (value: unknown): void => {
    if (typeof value === "string") texts.push(value);
    else if (Array.isArray(value)) value.forEach(walk);
  };
  for (const [key, value] of Object.entries(record)) if (key !== "kind" && key !== "status") walk(value);
  return texts.join("\n");
}

/** Newest first; a record with no day last; then by kind and name. */
export function byDateNewestFirst(a: HealthRecord, b: HealthRecord): number {
  if (a.date !== b.date) return a.date === null ? 1 : b.date === null ? -1 : b.date.localeCompare(a.date);
  return RECORD_KINDS.indexOf(a.kind) - RECORD_KINDS.indexOf(b.kind) || a.name.localeCompare(b.name);
}
