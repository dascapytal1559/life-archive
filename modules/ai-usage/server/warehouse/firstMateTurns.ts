// The turns of Infinitary's first mate, filed for the AI usage page (../usage.ts). Its ledger says a call was the first
// mate's and when, but not what woke it nor which tasks it was about; its session files say both. So each turn is kept
// here as when it ran, whether the owner's message started it, and the ids of the tasks it names, and a call is the
// turn's it was made in. Never a word of a message is kept.
//
// Infinitary marks what it puts before its first mate (its servedFrame.ts): each part of a prompt opens with an
// invisible separator, U+2063, and a header naming the part's kind, `context` (the state of its crew), `wake` (what the
// app or a crewmate reports) or `user` (the owner's words). A press or a reply on a card comes as a wake, and the
// context then says when the owner did it (`captain_at`). Before the marks, a context's end was `[user]` for the
// owner's words and `[fm-op]` for the app's. A prompt with neither is taken as the owner's.
//
// The tasks a turn names are those its prompt, its reply or its tool calls name by key or id. The context is left out:
// it lists every open task, whatever the turn is about. So is what a tool answered.

import { readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { type Db, transaction } from "life-archive/sdk/server.ts";
import { projectFolder } from "../../connectors/llm-sessions/read.ts";
import { AwayCopies, type Waiting } from "../awayFiles.ts";
import { storedSession } from "../transcripts.ts";
import { readClaudeSession } from "./claude.ts";
import { readPiSession } from "./pi.ts";
import { isClaudeCopies, sessionFiles, type SessionFile, type WarehouseSource, warehouseSources } from "./sources.ts";
import type { ToolCall, WarehouseSession } from "./types.ts";

/** The first mate's own folder, below Infinitary's data folder: where its sessions run. */
export const FIRST_MATE_HOME = "firstmate/home";

const MARK = "\u2063";
const HEADER = /^FIRSTMATE_OP: v1 (context|wake|user)(?: [a-z-]+)?: /;
const OWNERS_ACT = /^\s*captain_at:/m;
const OLD_CONTEXT = "[fm-op] context";
const TASK_KEY = /\b[A-Z][A-Z0-9]{1,5}-\d+\b/g;
const TASK_ID = /\b[0-9a-f]{8}\b/g;

/** What a first mate's prompt says of its turn: whether the owner started it, and its words but the context's. */
export function readPrompt(text: string): { captain: boolean; about: string } {
  if (text.startsWith(MARK)) {
    let captain = false;
    const about: string[] = [];
    for (const part of text.split(MARK)) {
      const kind = HEADER.exec(part)?.[1];
      if (kind === "user" || (kind === "context" && OWNERS_ACT.test(part))) captain = true;
      if (kind !== "context") about.push(part);
    }
    return { captain, about: about.join("\n") };
  }
  if (text.startsWith(OLD_CONTEXT)) {
    const owners = text.indexOf("\n[user]\n");
    if (owners !== -1) return { captain: true, about: text.slice(owners) };
    const wake = text.indexOf("\n\n[fm-op]");
    return { captain: OWNERS_ACT.test(text), about: wake === -1 ? "" : text.slice(wake) };
  }
  return { captain: !text.startsWith("[fm-op]"), about: text };
}

interface Turn {
  id: string;
  at: number;
  endAt: number;
  captain: boolean;
  about: string[];
}

/** The turns of one of the first mate's sessions: each prompt with the reply to it, and a reply to no prompt (a background task's notice, woken by the tool) on its own. */
function turnsOf(session: WarehouseSession, words: ReadonlyMap<string, string>): Turn[] {
  const turns = new Map<string, Turn>();
  for (const turn of session.turns) {
    const text = words.get(turn.id) ?? "";
    if (turn.role === "prompt") {
      const { captain, about } = readPrompt(text);
      turns.set(turn.id, { id: turn.id, at: turn.at, endAt: turn.at, captain, about: [about] });
      continue;
    }
    const asked = turn.replyTo === undefined ? undefined : turns.get(turn.replyTo);
    const endAt = turn.endAt ?? turn.at;
    if (asked) {
      asked.endAt = Math.max(asked.endAt, endAt);
      asked.about.push(text);
    } else turns.set(turn.id, { id: turn.id, at: turn.at, endAt, captain: false, about: [text] });
  }
  return [...turns.values()];
}

function read(file: SessionFile): Turn[] {
  const words = new Map<string, string>();
  const said = (turn: string, text: string, calls: readonly ToolCall[] = []) => {
    words.set(turn, calls.length === 0 ? text : `${text}\n${JSON.stringify(calls.map((call) => call.input))}`);
  };
  const buffer = file.stored ? storedSession(file.stored) : readFileSync(file.path);
  // No line is told apart by its words here: the first mate's are read above.
  const options = { account: file.source.account, tally: () => {}, classify: () => null, said };
  const session = file.source.kind === "claude" ? readClaudeSession(file.path, buffer, options) : readPiSession(file.path, buffer, options);
  return typeof session === "string" ? [] : turnsOf(session, words);
}

/**
 * Files the turns of the first mate whose data folder is `data` from its session files that changed since they were last
 * read, and with `dataDir`, the archive's folder, from the archive's copies of those since gone. The tasks must be filed
 * first (infinitaryRecords.ts): a turn keeps the known ones it names. A copy that is on the NAS alone is left unread and
 * given to `onNas`: once it is back (../awayFiles.ts), another call reads it.
 */
export function fileFirstMateTurns(db: Db, data: string, { dataDir = null, sources = warehouseSources(), onNas = () => {} }: { dataDir?: string | null; sources?: readonly WarehouseSource[]; onNas?: (waiting: Waiting<string>) => void } = {}): number {
  const claudeFolder = projectFolder(join(data, FIRST_MATE_HOME));
  const files = sources.flatMap((source) => {
    if (source.kind === "claude") return sessionFiles(source, dataDir, (rel) => rel.split("/")[0] === claudeFolder);
    return source.layout === "infinitary" && source.root === data ? sessionFiles(source, dataDir, (rel) => rel.split("/")[0] === "firstmate") : [];
  });
  const seen = new Map((db.prepare("SELECT path, size, mtime_ms AS mtimeMs FROM llm_infinitary_turn_file").all() as Array<{ path: string; size: number; mtimeMs: number }>).map((f) => [f.path, f]));
  const originals = new Set(files.filter((file) => file.source.layout === undefined).map((file) => basename(file.rel)));
  // A helper's file holds none of the first mate's prompts; its calls fall in the turn that sent it. Infinitary's copy
  // of a Claude session is the session again where the client's own file is here.
  const changed = files.filter((file) => !file.subagent && !(isClaudeCopies(file.source) && originals.has(basename(file.rel))) && (seen.get(file.path)?.size !== file.size || seen.get(file.path)?.mtimeMs !== file.mtimeMs));
  if (changed.length === 0) return 0;

  const tasks = new Map<string, string>();
  for (const { id, key } of db.prepare("SELECT id, key FROM llm_infinitary_task").iterate() as Iterable<{ id: string; key: string | null }>) {
    tasks.set(id, id);
    if (key !== null) tasks.set(key, id);
  }
  const insert = db.prepare(
    `INSERT INTO llm_infinitary_turn (id, at, end_at, captain, tasks) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (id) DO UPDATE SET at = excluded.at, end_at = max(end_at, excluded.end_at), captain = excluded.captain, tasks = excluded.tasks`,
  );
  const done = db.prepare("INSERT INTO llm_infinitary_turn_file (path, size, mtime_ms) VALUES (?, ?, ?) ON CONFLICT (path) DO UPDATE SET size = excluded.size, mtime_ms = excluded.mtime_ms");
  let filed = 0;
  const away = dataDir === null ? null : new AwayCopies(dataDir);
  for (const file of changed) {
    const needs = file.stored === undefined || !away ? [] : away.needs(file.stored);
    if (needs.length > 0) {
      onNas({ item: file.path, needs });
      continue;
    }
    const turns = read(file);
    transaction(db, () => {
      for (const turn of turns) {
        const about = turn.about.join("\n");
        const named = new Set([...(about.match(TASK_KEY) ?? []), ...(about.match(TASK_ID) ?? [])].flatMap((name) => tasks.get(name) ?? []));
        insert.run(turn.id, turn.at, turn.endAt, turn.captain ? 1 : 0, JSON.stringify([...named].sort()));
      }
      done.run(file.path, file.size, file.mtimeMs);
    });
    filed += turns.length;
  }
  return filed;
}
