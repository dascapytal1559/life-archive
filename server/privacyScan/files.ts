// The privacy check of whole files about to be public: the night command's tree (tools/night/check.ts) and, for what a built demo holds, the demo's check (tools/demo/check.ts). Each text file is
// scanned whole (scan.ts, with the archive's names and terms), and so is every file's path. A finding says the file, the
// line, the column and the rule, never the text it found (a path is named with what was found in it as "…").
//
// A PNG, JPEG or WebP picture's pixels cannot be read here, so each plain one is answered with its bytes for its caller
// to hold until a person has looked at it. A picture that carries anything beside its pixels and how to show them, that
// cannot be read to its end, or that has bytes after it, is a finding (pictures.ts). A picture embedded in a text file as
// a base64 data: address is decoded and judged as that picture would be as its own file, its findings at the address: a
// text picture (an SVG) by the scan and for the pictures it embeds in turn.
//
// Anything else that is not text is a finding of its own, never passed over: a database, a compressed archive (what it
// holds is not read), or any other file the scan cannot read. A symbolic link is judged by the path it holds, which is
// scanned, and one that leads out of the tree or to nothing is a finding. A file of one installation's own (a .env file
// but .env.example, AGENTS.local.md, CLAUDE.local.md) is a finding by its name alone, at any depth, whatever it holds.
// Plain synchronous code (docs/effect.md).

import { isAbsolute, posix } from "node:path";
import { EMBEDDED, embeddedPictures, PICTURE_RULES, pictureOf, pictureRule, type Picture } from "./pictures.ts";
import { lineAndColumn, type PrivacyScanner } from "./scan.ts";

/** What scans text: the scanner, or several as one (names.ts's everyScanner: each archive's). */
export type Scanner = Pick<PrivacyScanner, "scan">;

/** One place that stops a file: its file, line and column (1-based; both 0 for the whole file), and the rule. */
export interface FileFinding {
  readonly file: string;
  readonly line: number;
  readonly column: number;
  readonly rule: string;
}

/** A plain picture, whose pixels were not read: by its file's name, or, embedded in a text file, by <file>@<line>:<column>. */
export interface PlainPicture extends Picture {
  readonly name: string;
  readonly bytes: Buffer;
  readonly embedded: boolean;
}

/** What a file held: what stops it, and the plain pictures a person looks at. */
export interface FileScan {
  readonly findings: readonly FileFinding[];
  readonly pictures: readonly PlainPicture[];
}

/** A file as the scan reads it: its path in the tree, and the path its link holds, or its bytes. */
export type ScannedFile = { readonly file: string } & ({ readonly link: string } | { readonly bytes: Buffer });

/** The rules of a whole file, beside the scanner's own (scan.ts's RULES). */
export const FILE_RULES = {
  database: "a database, which a published tree never holds",
  archive: "a compressed archive, whose contents the scan cannot read: write it from text when the tests run instead",
  link: "a symbolic link that leads out of the tree, or to nothing",
  local: "a file of one installation's own (a .env file, AGENTS.local.md or CLAUDE.local.md), which is never committed or published",
  pictureText: PICTURE_RULES.text,
  pictureUnread: PICTURE_RULES.unread,
  unreadable: "a file that is neither text nor a PNG, JPEG or WebP picture, so the scan cannot read it",
} as const;

/** What a file is, from its bytes: text (as read), a picture (and what it holds beside its pixels), or a whole-file rule. */
type Kind = { readonly text: string } | { readonly picture: Picture } | { readonly rule: string };

const startsWith = (bytes: Buffer, ...head: number[]) => bytes.length >= head.length && head.every((byte, at) => bytes[at] === byte);
const ascii = (bytes: Buffer, from: number, to: number) => bytes.toString("latin1", from, to);

const UTF8 = new TextDecoder("utf-8", { fatal: true });

/** What the file at `path` (from the tree, its bytes `bytes`) is. */
function kindOf(path: string, bytes: Buffer): Kind {
  if (/\.(?:sqlite\d?|db)(?:-wal|-shm|-journal)?$/i.test(path) || ascii(bytes, 0, 16) === "SQLite format 3\0") return { rule: FILE_RULES.database };
  if (!bytes.includes(0)) {
    try {
      return { text: UTF8.decode(bytes) };
    } catch {
      // Not UTF-8: one of the kinds below, or one the scan cannot read.
    }
  }
  const picture = pictureOf(bytes);
  if (picture !== null) return { picture };
  // zip (and what is a zip: jar, docx), gzip, bzip2, xz, zstd and 7z.
  if (startsWith(bytes, 0x50, 0x4b) || startsWith(bytes, 0x1f, 0x8b) || ascii(bytes, 0, 3) === "BZh" || startsWith(bytes, 0xfd, 0x37, 0x7a, 0x58, 0x5a) || startsWith(bytes, 0x28, 0xb5, 0x2f, 0xfd) || startsWith(bytes, 0x37, 0x7a, 0xbc, 0xaf)) {
    return { rule: FILE_RULES.archive };
  }
  return { rule: FILE_RULES.unreadable };
}

/** What a picture embedded in text is when it is neither text nor a PNG, JPEG or WebP: the rule its file would break. */
const otherRule = (bytes: Buffer): string => {
  const kind = kindOf("", bytes);
  return "rule" in kind ? kind.rule : FILE_RULES.unreadable;
};

/** A text file's findings and those of each picture it embeds as a base64 data: address, at the address; `named` is what each finding calls the file. */
export function scanText(text: string, scanner: Scanner, named: string): FileScan {
  const findings: FileFinding[] = scanner.scan(text).map((found) => ({ file: named, ...lineAndColumn(text, found.start), rule: found.rule }));
  const pictures: PlainPicture[] = [];
  for (const { index, rules, plain } of embeddedPictures(text, { scan: (inner) => scanner.scan(inner), other: otherRule })) {
    const at = lineAndColumn(text, index);
    plain.forEach((picture, k) => pictures.push({ ...picture, embedded: true, name: `${named}@${at.line}:${at.column}${plain.length > 1 ? `#${k + 1}` : ""}` }));
    findings.push(...rules.map((rule) => ({ file: named, ...at, rule: `${rule}${EMBEDDED}` })));
  }
  return { findings, pictures };
}

/** A file of one installation's own, by its name, wherever it is: a .env file (but .env.example, the one written for anyone), AGENTS.local.md and CLAUDE.local.md. */
const isLocalFile = (path: string): boolean => {
  const name = posix.basename(path);
  return (/^\.env(?:\..+)?$/.test(name) && name !== ".env.example") || name === "AGENTS.local.md" || name === "CLAUDE.local.md";
};

/** Text as a check may print it, a path say: each run of it the scanner finds written as "…". */
export const masked = (text: string, scanner: Scanner): string => {
  const found = scanner.scan(text);
  return text.split("").map((character, at) => (found.some(({ start, end }) => at >= start && at < end) ? "\0" : character)).join("").replace(/\0+/g, "…");
};

/** The path in the tree the link at `file` leads to by the path it holds, `target`; null when that is out of the tree. */
export function linkTarget(file: string, target: string): string | null {
  const reached = posix.normalize(posix.join(posix.dirname(file), target));
  return isAbsolute(target) || reached === ".." || reached.startsWith("../") ? null : reached;
}

/**
 * One file's findings and plain pictures, each under `label` (its path, what was found in it written as "…", and any
 * word on where it is held). A link is judged by the path it holds, and by `leadsOut`, where its caller found it to lead
 * out of the tree or to nothing.
 */
export function scanFile(entry: ScannedFile, scanner: Scanner, { label = (named) => named, leadsOut = false }: { label?: (named: string) => string; leadsOut?: boolean } = {}): FileScan {
  const { file } = entry;
  const named = label(masked(file, scanner));
  const whole = (rule: string): FileFinding => ({ file: named, line: 0, column: 0, rule });
  const findings = scanner.scan(file).map((found) => whole(`${found.rule}, in its path`));
  if (isLocalFile(file)) findings.push(whole(FILE_RULES.local));
  if ("link" in entry) {
    if (leadsOut || linkTarget(file, entry.link) === null) findings.push(whole(FILE_RULES.link));
    for (const found of scanner.scan(entry.link)) findings.push({ file: named, ...lineAndColumn(entry.link, found.start), rule: found.rule });
    return { findings, pictures: [] };
  }
  const kind = kindOf(file, entry.bytes);
  if ("rule" in kind) return { findings: [...findings, whole(kind.rule)], pictures: [] };
  if ("picture" in kind) {
    const rule = pictureRule(kind.picture);
    return rule === null ? { findings, pictures: [{ ...kind.picture, name: named, bytes: entry.bytes, embedded: false }] } : { findings: [...findings, whole(rule)], pictures: [] };
  }
  const text = scanText(kind.text, scanner, named);
  return { findings: [...findings, ...text.findings], pictures: text.pictures };
}
