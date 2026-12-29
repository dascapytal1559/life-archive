// What an agent saw of an inspiration and what it made of it, kept apart from the captain's own words and tags as the
// AI's tags are: the only code that reads or writes inspiration_seen, inspiration_agent_note and inspiration_agent_tag,
// and the kept files of role `seen` (db.ts's second migration).
//
//   seen        what the visits' host showed of it (an X post, FxTwitter) (visits/fetch.ts): the address it opened, what kind of thing it was, the
//               post's author, its sound as the page names it (or the track its words name) and its own words as its
//               page showed them, its audio's transcript (its engine kept with no words when it had none to hear)
//               and what its sound is like (music, other sounds), both made on this Mac, what could not be got, part
//               by part with why (visits/parts.ts) and in a line, and its pictures or a few frames of its video as
//               kept files. A fetch made
//               again replaces the last (its files' rows go; the files stay in files/, by their hash, as every kept
//               file does)
//   agent note  the agent's description of it (what it shows, its mood, colour, motion, feel) and the words it
//               suggests for it, written as tags are, best first: its vocabulary, never his, which stays his to choose
//
// None of it is one of his edits: no changeset, as the AI's tags make none.

import { InvalidInputError, normalizeTag, NotFoundError, transaction, type Db } from "life-archive/sdk/server.ts";
import { type MissingPart, readMissing } from "./visits/parts.ts";
import type { KeptFile } from "./store.ts";
import type { InspirationDetail } from "../wire.ts";

/** What a fetch found it to be: one picture, several (a carousel), a video, or a page of another kind. */
export const SEEN_KINDS = ["picture", "pictures", "video", "page"] as const;
export type SeenKind = (typeof SEEN_KINDS)[number];

/** The longest of each kept: a post's words can be long, a transcript longer (a video is transcribed whole: three hours of speech or so). */
export const SEEN_LIMITS = { opened: 2000, author: 200, text: 8000, transcript: 200_000, heard: 1000, engine: 300, note: 500, description: 4000, words: 12 } as const;

/** What a fetch brings, its files already kept by their hash (files.ts). */
export interface SeenInput {
  readonly opened: string;
  readonly kind: SeenKind;
  readonly author?: string | null;
  readonly sound?: string | null;
  readonly text?: string | null;
  readonly transcript?: string | null;
  readonly transcriptEngine?: string | null;
  /** What its sound is like (instruments, tempo, mood, texture), heard on this Mac, and what heard it. */
  readonly heard?: string | null;
  readonly heardEngine?: string | null;
  readonly note?: string | null;
  /** What it could not get, part by part (visits/parts.ts); none when it got everything. */
  readonly missing?: readonly MissingPart[];
  /** Its pictures, or its video's frames, in order. */
  readonly files: readonly KeptFile[];
}

/** What was seen of an item, as it is read back. */
export interface Seen {
  readonly at: number;
  readonly agent: string;
  readonly opened: string;
  readonly kind: SeenKind;
  readonly author: string | null;
  readonly sound: string | null;
  readonly text: string | null;
  readonly transcript: string | null;
  readonly transcriptEngine: string | null;
  readonly heard: string | null;
  readonly heardEngine: string | null;
  readonly note: string | null;
  /** What it could not get, part by part; null for a fetch kept before these were (its note alone says what it lacks). */
  readonly missing: readonly MissingPart[] | null;
  /** Its kept files, in order: each served at the page's files/<id>. */
  readonly files: ReadonlyArray<{ readonly id: number; readonly mime: string; readonly bytes: number }>;
}

/** An item's sound as a fetch found it (wire.ts's InspirationDetail.sound). */
export type ItemSound = NonNullable<InspirationDetail["sound"]>;

interface SeenRow {
  at: number;
  agent: string;
  opened: string;
  kind: SeenKind;
  author: string | null;
  sound: string | null;
  text: string | null;
  transcript: string | null;
  transcript_engine: string | null;
  heard: string | null;
  heard_engine: string | null;
  note: string | null;
  missing: string | null;
}

/** The agent's description of an item and the words it suggests, best first. */
export interface AgentNote {
  readonly description: string;
  readonly words: readonly string[];
  readonly agent: string;
  readonly at: number;
}

export class SeenStore {
  private readonly db: Db;

  constructor(db: Db) {
    this.db = db;
  }

  /** Keeps what the agent `agent` saw of item `id`, in place of what was seen before. */
  keepSeen(id: number, agent: string, input: SeenInput, now: number): void {
    this.existing(id);
    if (!(SEEN_KINDS as readonly string[]).includes(input.kind)) throw new InvalidInputError(`"${input.kind}" is not one of ${SEEN_KINDS.join(", ")}`);
    const row = {
      opened: required(input.opened, "the address opened", SEEN_LIMITS.opened),
      author: text(input.author, SEEN_LIMITS.author, { line: true }),
      sound: text(input.sound, SEEN_LIMITS.author, { line: true }),
      text: text(input.text, SEEN_LIMITS.text),
      transcript: text(input.transcript, SEEN_LIMITS.transcript),
      engine: text(input.transcriptEngine, SEEN_LIMITS.engine, { line: true }),
      heard: text(input.heard, SEEN_LIMITS.heard, { line: true }),
      heardEngine: text(input.heardEngine, SEEN_LIMITS.engine, { line: true }),
      note: text(input.note, SEEN_LIMITS.note, { line: true }),
      // Each part's why one line, cut as a note is.
      missing: JSON.stringify((input.missing ?? []).map((m) => ({ part: m.part, why: text(m.why, SEEN_LIMITS.note, { line: true }) ?? "", cause: m.cause }))),
    };
    transaction(this.db, () => {
      this.db
        .prepare(
          `INSERT OR REPLACE INTO inspiration_seen (inspiration_id, at, agent, opened, kind, author, sound, text, transcript, transcript_engine, heard, heard_engine, note, missing)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(id, now, agent, row.opened, input.kind, row.author, row.sound, row.text, row.transcript, row.engine, row.heard, row.heard ? row.heardEngine : null, row.note, row.missing);
      this.db.prepare("DELETE FROM inspiration_file WHERE inspiration_id = ? AND role = 'seen'").run(id);
      const keep = this.db.prepare("INSERT OR IGNORE INTO inspiration_file (inspiration_id, role, path, mime, bytes, sha256, added_at) VALUES (?, 'seen', ?, ?, ?, ?, ?)");
      for (const file of input.files) keep.run(id, file.path, file.mime, file.bytes, file.sha256, now);
    });
  }

  /** What was seen of item `id`; null when nothing has been. */
  seen(id: number): Seen | null {
    const row = this.db.prepare("SELECT * FROM inspiration_seen WHERE inspiration_id = ?").get(id) as
      | SeenRow
      | undefined;
    if (!row) return null;
    const files = (this.db.prepare("SELECT id, mime, bytes FROM inspiration_file WHERE inspiration_id = ? AND role = 'seen' ORDER BY id").all(id) as
      Array<{ id: number; mime: string; bytes: number }>).map((f) => ({ ...f }));
    return {
      at: row.at, agent: row.agent, opened: row.opened, kind: row.kind, author: row.author, sound: row.sound, text: row.text, transcript: row.transcript,
      transcriptEngine: row.transcript_engine, heard: row.heard, heardEngine: row.heard_engine, note: row.note, missing: readMissing(row.missing), files,
    };
  }

  /** What item `id`'s sound is, for the page and the map: its name (as its page named it, or the track its words name) and how it sounds; null when no fetch heard or named it. */
  sound(id: number): ItemSound | null {
    const row = this.db.prepare("SELECT sound, heard, heard_engine FROM inspiration_seen WHERE inspiration_id = ?").get(id) as
      | { sound: string | null; heard: string | null; heard_engine: string | null }
      | undefined;
    return row && (row.sound || row.heard) ? { name: row.sound, heard: row.heard, engine: row.heard_engine } : null;
  }

  /** Keeps the agent's description of item `id` and the words it suggests (each written as a tag, at most twelve), in place of the last. */
  describe(id: number, agent: string, description: unknown, words: readonly unknown[], now: number): AgentNote {
    this.existing(id);
    const clean = required(description, "a description", SEEN_LIMITS.description);
    const kept = cleanWords(words);
    transaction(this.db, () => {
      this.db.prepare("INSERT OR REPLACE INTO inspiration_agent_note (inspiration_id, description, agent, at) VALUES (?, ?, ?, ?)").run(id, clean, agent, now);
      this.db.prepare("DELETE FROM inspiration_agent_tag WHERE inspiration_id = ?").run(id);
      const insert = this.db.prepare("INSERT INTO inspiration_agent_tag (inspiration_id, name, rank) VALUES (?, ?, ?)");
      kept.forEach((name, rank) => insert.run(id, name, rank));
    });
    return { description: clean, words: kept, agent, at: now };
  }

  /** The agent's description of item `id` and its words; null when there is none. */
  note(id: number): AgentNote | null {
    const row = this.db.prepare("SELECT description, agent, at FROM inspiration_agent_note WHERE inspiration_id = ?").get(id) as { description: string; agent: string; at: number } | undefined;
    if (!row) return null;
    const words = (this.db.prepare("SELECT name FROM inspiration_agent_tag WHERE inspiration_id = ? ORDER BY rank").all(id) as Array<{ name: string }>).map((w) => w.name);
    return { description: row.description, words, agent: row.agent, at: row.at };
  }

  private existing(id: number): void {
    if (!Number.isSafeInteger(id) || !this.db.prepare("SELECT 1 FROM inspiration WHERE id = ?").get(id)) throw new NotFoundError(`there is no inspiration #${id}`);
  }
}

/** An item as the page is sent it: the store's detail, with the agent's note and the sound a fetch found when there are. */
export function withAgentNote(item: InspirationDetail, seen: SeenStore): InspirationDetail {
  const note = seen.note(item.id);
  return { ...item, agentNote: note ? { description: note.description, words: [...note.words], agent: note.agent, at: note.at } : null, sound: seen.sound(item.id) };
}

/** The words an agent suggests, as kept: each written as a tag (those that are none dropped), without repeats, at most twelve. */
export function cleanWords(words: readonly unknown[]): string[] {
  const out: string[] = [];
  for (const word of words) {
    try {
      const clean = normalizeTag(word);
      if (!out.includes(clean)) out.push(clean);
    } catch {
      // Not a tag (a sentence, say): left out.
    }
  }
  return out.slice(0, SEEN_LIMITS.words);
}

/** Text as kept: trimmed, its lines kept (single-spaced each, at most one blank line between) or, for `line`, one line; null for none; cut short past `limit`. */
function text(value: unknown, limit: number, { line = false }: { line?: boolean } = {}): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string") throw new InvalidInputError("expected text");
  const clean = line
    ? value.trim().replace(/\s+/g, " ")
    : value.replace(/\r\n?/g, "\n").split("\n").map((l) => l.trim().replace(/[ \t]+/g, " ")).join("\n").replace(/\n{3,}/g, "\n\n").trim();
  if (!clean) return null;
  return clean.length > limit ? `${clean.slice(0, limit - 1).trimEnd()}…` : clean;
}

/** Text that must be there, up to `limit` characters (refused past it: an agent's own words are its to shorten). */
function required(value: unknown, what: string, limit: number): string {
  if (typeof value !== "string") throw new InvalidInputError(`${what} is text`);
  const clean = text(value, Number.MAX_SAFE_INTEGER);
  if (!clean) throw new InvalidInputError(`${what} is empty`);
  if (clean.length > limit) throw new InvalidInputError(`${what} is at most ${limit} characters (this is ${clean.length})`);
  return clean;
}

/** What npm run check-data says of them: each suggested word written as a tag is, at most twelve to an item. */
export function seenProblems(db: Db): string[] {
  const problems: string[] = [];
  for (const row of db.prepare("SELECT DISTINCT name FROM inspiration_agent_tag").all() as Array<{ name: string }>) {
    if (cleanWords([row.name])[0] !== row.name) problems.push(`agent's word "${row.name}": it is not written the way the app writes tags`);
  }
  for (const row of db.prepare("SELECT inspiration_id AS id, count(*) AS n FROM inspiration_agent_tag GROUP BY inspiration_id HAVING n > ?").all(SEEN_LIMITS.words) as Array<{ id: number; n: number }>) {
    problems.push(`inspiration #${row.id}: ${row.n} words suggested by an agent, more than ${SEEN_LIMITS.words}`);
  }
  return problems;
}
