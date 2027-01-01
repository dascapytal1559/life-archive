// What is recorded of the files Infinitary stages for its agents' sessions (stagedFiles.ts), in tables of their own in
// transcripts/index.sqlite (transcriptIndex.ts): each different content once, each different set of (path, content)
// once, and for each staged folder its references, in the order its sets were met, which say which set it had.

import { createHash } from "node:crypto";
import type { DatabaseSync, SQLInputValue, StatementSync } from "node:sqlite";
import { transaction } from "life-archive/sdk/server.ts";

/** A file of a staged folder: its path in that folder, and its content. */
export interface StagedFile {
  path: string;
  size: number;
  sha256: string;
}

/** That a staged folder held a set. */
export interface StagedReference {
  source: string;
  /** The staged folder's path in its source. */
  folder: string;
  /** Its place among the folder's references: a later one is higher. One found later to be earlier goes below the first, so it may be 0 or less. */
  nth: number;
  set: string;
  /** The earliest modification time among its files when it was first taken. */
  firstWriteMs: number;
  /** stampOf its files as the tool last had them: the same, and none is read again. */
  stamp: string;
  /** When a pass first found the folder gone. */
  goneAt?: string;
}

/** How much a source's references name, and what their contents take, one shared with another source counted in both. */
export interface StagedSums {
  sessions: number;
  references: number;
  /** The files the references give back, and their bytes. */
  files: number;
  raw: number;
  /** The different contents they name, and the bytes they are stored in. */
  contents: number;
  stored: number;
}

/** `temp` makes them in the connection alone, where a database from before them is only read. */
export const stagedSchema = (temp = false): string => {
  const table = temp ? "CREATE TEMP TABLE" : "CREATE TABLE";
  return `
  ${table} staged_content (
    id INTEGER PRIMARY KEY,
    sha256 TEXT NOT NULL UNIQUE,
    size INTEGER NOT NULL,
    stored INTEGER NOT NULL
  ) STRICT;
  ${table} staged_set (
    id INTEGER PRIMARY KEY,
    sha256 TEXT NOT NULL UNIQUE
  ) STRICT;
  ${table} staged_set_file (
    set_id INTEGER NOT NULL REFERENCES staged_set(id),
    path TEXT NOT NULL,
    content_id INTEGER NOT NULL REFERENCES staged_content(id),
    PRIMARY KEY (set_id, path)
  ) STRICT, WITHOUT ROWID;
  ${table} staged_session (
    source INTEGER NOT NULL REFERENCES source(id),
    folder TEXT NOT NULL,
    nth INTEGER NOT NULL,
    set_id INTEGER NOT NULL REFERENCES staged_set(id),
    first_write_ms REAL NOT NULL,
    stamp TEXT NOT NULL,
    gone_at TEXT,
    PRIMARY KEY (source, folder, nth)
  ) STRICT, WITHOUT ROWID;
`;
};

/** Takes the tables away again, for the code from before them. */
export const DROP_STAGED = "DROP TABLE staged_session; DROP TABLE staged_set_file; DROP TABLE staged_set; DROP TABLE staged_content;";

const hashOf = (lines: string[]): string => createHash("sha256").update(lines.sort().join("\n")).digest("hex");

/** What names a set: the same paths with the same contents, whatever order they come in. */
export const setOf = (files: readonly StagedFile[]): string => hashOf(files.map(({ path, size, sha256 }) => `${path}\0${size}\0${sha256}`));

/** What a folder's files look like without reading them. */
export const stampOf = (files: ReadonlyArray<{ path: string; size: number; mtimeMs: number }>): string => hashOf(files.map(({ path, size, mtimeMs }) => `${path}\0${size}\0${mtimeMs}`));

const REFERENCES = `SELECT source.name AS source, folder, nth, staged_set.sha256 AS "set", first_write_ms, stamp, gone_at
  FROM staged_session JOIN source ON source.id = staged_session.source JOIN staged_set ON staged_set.id = set_id`;
interface ReferenceRow { source: string; folder: string; nth: number; set: string; first_write_ms: number; stamp: string; gone_at: string | null }
const asReference = ({ first_write_ms, gone_at, ...row }: ReferenceRow): StagedReference => ({ ...row, firstWriteMs: first_write_ms, ...(gone_at === null ? {} : { goneAt: gone_at }) });

const SOURCE_ID = "(SELECT id FROM source WHERE name = ?)";

/** The staged files' part of an open TranscriptIndex. */
export class StagedIndex {
  readonly #db: DatabaseSync;
  readonly #prepared = new Map<string, StatementSync>();
  constructor(db: DatabaseSync) {
    this.#db = db;
  }

  #one(sql: string): StatementSync {
    const prepared = this.#prepared.get(sql) ?? this.#db.prepare(sql);
    this.#prepared.set(sql, prepared);
    return prepared;
  }

  #references(where: string, ...values: SQLInputValue[]): StagedReference[] {
    return (this.#one(`${REFERENCES} ${where} ORDER BY source.name, folder, nth`).all(...values) as unknown as ReferenceRow[]).map(asReference);
  }

  /** Every reference, or a source's, each folder's together and in their order. */
  references(source?: string): StagedReference[] {
    return source === undefined ? this.#references("") : this.#references("WHERE source.name = ?", source);
  }

  /** A folder's references in their order: the last is what it held when last looked at. */
  of(source: string, folder: string): StagedReference[] {
    return this.#references("WHERE source.name = ? AND folder = ?", source, folder);
  }

  /** A set's files, in the order of their paths. */
  files(set: string): StagedFile[] {
    return this.#one("SELECT path, size, c.sha256 AS sha256 FROM staged_set_file JOIN staged_content c ON c.id = content_id WHERE set_id = (SELECT id FROM staged_set WHERE sha256 = ?) ORDER BY path").all(set).map((row) => ({ ...row }) as unknown as StagedFile);
  }

  /** The size of the file at `path` in a folder, by the last of its references that has it. */
  sizeIn(source: string, folder: string, path: string): number | undefined {
    return (this.#one(`SELECT size FROM staged_session s JOIN staged_set_file f ON f.set_id = s.set_id JOIN staged_content c ON c.id = content_id WHERE source = ${SOURCE_ID} AND folder = ? AND path = ? ORDER BY nth DESC LIMIT 1`).get(source, folder, path) as { size: number } | undefined)?.size;
  }

  /** Every content kept, with the bytes it is stored in. */
  contents(): Array<{ sha256: string; size: number; stored: number }> {
    return this.#one("SELECT sha256, size, stored FROM staged_content ORDER BY sha256").all() as unknown as Array<{ sha256: string; size: number; stored: number }>;
  }

  content(sha256: string): { size: number; stored: number } | undefined {
    return this.#one("SELECT size, stored FROM staged_content WHERE sha256 = ?").get(sha256) as { size: number; stored: number } | undefined;
  }

  /** Records a content whose stored file is on the disk. */
  saveContent(sha256: string, size: number, stored: number): void {
    this.#one("INSERT INTO staged_content (sha256, size, stored) VALUES (?, ?, ?) ON CONFLICT (sha256) DO UPDATE SET stored = excluded.stored").run(sha256, size, stored);
  }

  /** Records a folder's reference, or what changed of one, with its set when that is new. Every content must be recorded already. */
  save({ source, folder, nth, set, firstWriteMs, stamp, goneAt }: StagedReference, files: readonly StagedFile[]): void {
    transaction(this.#db, () => {
      if (this.#one("INSERT INTO staged_set (sha256) VALUES (?) ON CONFLICT (sha256) DO NOTHING").run(set).changes > 0) {
        const put = this.#one("INSERT INTO staged_set_file (set_id, path, content_id) VALUES ((SELECT id FROM staged_set WHERE sha256 = ?), ?, (SELECT id FROM staged_content WHERE sha256 = ?))");
        for (const { path, sha256 } of files) put.run(set, path, sha256);
      }
      this.#one(`INSERT OR REPLACE INTO staged_session (source, folder, nth, set_id, first_write_ms, stamp, gone_at) VALUES (${SOURCE_ID}, ?, ?, (SELECT id FROM staged_set WHERE sha256 = ?), ?, ?, ?)`)
        .run(source, folder, nth, set, firstWriteMs, stamp, goneAt ?? null);
    });
  }

  /** Records when a folder was found gone, or, with null, that it is there, on its last reference. */
  saveGone({ source, folder, nth }: StagedReference, goneAt: string | null): void {
    this.#one(`UPDATE staged_session SET gone_at = ? WHERE source = ${SOURCE_ID} AND folder = ? AND nth = ?`).run(goneAt, source, folder, nth);
  }

  /** Takes a folder's references out, for the way back. */
  remove(source: string, folder: string): void {
    this.#one(`DELETE FROM staged_session WHERE source = ${SOURCE_ID} AND folder = ?`).run(source, folder);
  }

  sums(source: string): StagedSums {
    return {
      ...(this.#one(`SELECT count(DISTINCT folder) AS sessions, count(*) AS "references" FROM staged_session WHERE source = ${SOURCE_ID}`).get(source) as { sessions: number; references: number }),
      ...(this.#one(`SELECT coalesce(sum(times * n), 0) AS files, coalesce(sum(times * bytes), 0) AS raw
        FROM (SELECT set_id, count(*) AS times FROM staged_session WHERE source = ${SOURCE_ID} GROUP BY set_id)
        JOIN (SELECT set_id, count(*) AS n, sum(size) AS bytes FROM staged_set_file JOIN staged_content c ON c.id = content_id GROUP BY set_id) USING (set_id)`).get(source) as { files: number; raw: number }),
      ...(this.#one(`SELECT count(*) AS contents, coalesce(sum(stored), 0) AS stored FROM staged_content
        WHERE id IN (SELECT content_id FROM staged_set_file WHERE set_id IN (SELECT set_id FROM staged_session WHERE source = ${SOURCE_ID}))`).get(source) as { contents: number; stored: number }),
    };
  }
}
