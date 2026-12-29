// The privacy scan's scanner over the archives this checkout names (dataHome.ts's archivesOf): the one way every check of
// what is about to be public reads the archive's private names, whether of the repository's files (tools/night/check.ts)
// or of a built demo (tools/demo/check.ts); and why a check that could read none is not enough for a public site.

import { existsSync } from "node:fs";
import { hostname, userInfo } from "node:os";
import { isTestingFolder } from "../dataHome.ts";
import { loadPrivateData } from "./dictionary.ts";
import type { Scanner } from "./files.ts";
import { emptyDictionary, PrivacyScanner, type Finding } from "./scan.ts";

/** What a check scans with: the scanner, and the archives' folders it read (none without one). */
export interface ArchivePrivacy {
  scanner: Scanner;
  archives: readonly string[];
  /** What it could not check, in a line. */
  note?: string;
  /** No archive's folder was named at all, so the check refuses: nothing is passed unchecked. */
  unnamed?: true;
  /** The archives named that are testing folders (dataHome.ts's TESTING_MARK), whose names are made up and so not looked for. */
  madeUp?: readonly string[];
}

/**
 * The scanner over the archive at `archive` (its names and terms, when it has them; none with no archive's
 * folder, null), and what it could not read. A testing folder's names (TESTING_MARK)
 * are made up, the very ones the repository's tests and fixtures write, so they are not looked for: its scanner has the
 * shapes, and its terms and allowed ones, alone.
 */
function scannerOf(archive: string | null): { scanner: PrivacyScanner; note: string | undefined } {
  const data = loadPrivateData(archive);
  const { allowed, terms, note } = data;
  const dictionary = archive !== null && isTestingFolder(archive) ? undefined : data.dictionary;
  let machine: string[] = [];
  try {
    machine = [userInfo().username, hostname().split(".")[0]!];
  } catch {
    // No user record (some sandboxes): nothing to add.
  }
  return { scanner: new PrivacyScanner(dictionary ?? emptyDictionary(), { allowed, machine, terms }), note };
}

/** Several scanners as one: every place any of them finds, each once, in order. */
export function everyScanner(scanners: readonly Scanner[]): Scanner {
  if (scanners.length === 1) return scanners[0]!;
  return {
    scan: (text) => {
      const found = new Map<string, Finding>();
      for (const scanner of scanners) for (const finding of scanner.scan(text)) found.set(`${finding.start}:${finding.end}:${finding.rule}`, finding);
      return [...found.values()].sort((a, b) => a.start - b.start || a.end - b.end);
    },
  };
}

/**
 * The scan over the archives `archives` (dataHome.ts's archivesOf: in a worktree, the main checkout's
 * too): each archive's private names and terms, a text found by any of them found, each archive by its own allow-list.
 * One whose module data is there but whose names cannot be read throws (loadPrivateData's NamesUnreadable); each that
 * gives no names (a folder with no module data, or one not there at all) keeps its note, naming it, whatever the
 * others gave: a demo's build and check warn of it. With none named at all (a
 * checkout that names no archive's folder), the patterns alone, marked `unnamed`, which every check refuses.
 */
export function privacyOfArchives(archives: readonly string[]): ArchivePrivacy {
  if (archives.length === 0) {
    const { scanner, note } = scannerOf(null);
    return { scanner, archives: [], ...(note === undefined ? {} : { note }), unnamed: true };
  }
  const each = archives.map(scannerOf);
  const notes = each.flatMap(({ note }) => (note === undefined ? [] : [note]));
  const madeUp = archives.filter((archive) => existsSync(archive) && isTestingFolder(archive));
  return {
    scanner: everyScanner(each.map(({ scanner }) => scanner)),
    archives: archives.filter((archive) => existsSync(archive)),
    ...(notes.length > 0 ? { note: notes.join("; ") } : {}),
    ...(madeUp.length > 0 ? { madeUp } : {}),
  };
}

/**
 * Why the check `privacy` (privacyOfArchives) is not enough for a public site, or null: it read no real archive's private
 * names, because none was named, one named gave none (its note), or every one named is a testing folder, whose made-up
 * names are not looked for.
 */
export function namesRefusal(privacy: ArchivePrivacy): string | null {
  if (privacy.unnamed) return "no archive's folder is named for this checkout (LIFE_ARCHIVE_DATA, in the environment or its .env.local), so the check cannot look for the archive's private names";
  if (privacy.note) return `the check cannot read the private names of every archive named: ${privacy.note}`;
  if (privacy.archives.every((archive) => privacy.madeUp?.includes(archive))) return "every archive named is a testing folder, whose names are made up and not looked for, so no real archive's private names were checked: name the archive's folder";
  return null;
}

/** The line a check says when an archive it was given is a testing folder, whose names are made up and not looked for. */
export const madeUpLine = (folders: readonly string[]): string =>
  `The names of ${folders.join(", ")}, ${folders.length === 1 ? "a testing folder" : "testing folders"} npm run testing-data made, are made up, the very ones the repository's tests write, so they were not looked for: no real archive's names were checked there.`;
