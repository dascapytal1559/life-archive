// Infinitary's provenance (provenance.ts), beside FirstMate's (firstmate.ts): which sessions are Infinitary's, and which
// of them is its first mate's and which a crewmate's. Read only, never changed.
//
// Nobody types into an Infinitary session. The captain's words reach the first mate wrapped in Infinitary's own
// context envelope, and reach a crewmate only through the first mate, so every prompt in one of its sessions is a
// program's or an agent's: what the captain typed is counted from Infinitary's own database (humanSent.ts),
// never from these sessions. A session is Infinitary's when any of these says so:
//   - its entrypoint is `infinitary` (a Claude-served session, which Claude Code's file says Infinitary ran),
//   - its account is infinitary or infinitary-<account> (the folder of an Infinitary Claude account, or the Pi dialect's
//     record in Infinitary's data folder), or
//   - its session file, or the folder it ran in, is under Infinitary's data folder.
//
// Which kind it is comes from where it lives, never from what a prompt says: firstmate/ and supervision/ (the first
// mate's sessions and the retired supervisor's, and the folder the first mate runs in) are `firstmate-main`; a task's
// crewmates/<id>/ record and its worktree under worktrees/<id> are a `worker`, its task the one firstmate.db names for
// that id (its key, else the id). An Infinitary session that is placed in neither is a worker by guess: never the
// captain's.

import { existsSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { readOnlyAddress } from "life-archive/sdk/server.ts";
import type { Orchestrator, Provenance } from "./provenance.ts";
import { under, type SessionKind, type SessionRecord } from "./rules.ts";

/** The app tag Infinitary's sessions take (rules.ts's app family). */
export const INFINITARY_APP = "infinitary";

/** The session kinds Infinitary's sessions take. */
export const FIRST_MATE = "firstmate-main";
export const WORKER = "worker";

/** What a session needs of itself to be told Infinitary's. */
export type InfinitaryCandidate = Pick<SessionRecord, "entrypoint" | "project" | "facts"> & { file?: string };

/** Whether `s` is an Infinitary session, by its entrypoint, its account, or where its file or folder is (see the top). `data` is Infinitary's data folder, when known. */
export function isInfinitarySession(s: InfinitaryCandidate, data: string | null = null): boolean {
  if (s.entrypoint === INFINITARY_APP) return true;
  if (/^infinitary(?:-|$)/.test(s.facts.account ?? "")) return true;
  return data !== null && ((s.file !== undefined && under(s.file, data)) || under(s.project, data));
}

/** Infinitary's records, as a retag reads them: its data folder and each task's key by its id. */
export interface InfinitaryRecords {
  data: string;
  /** Each task's key (its project's prefix and number) by its id, which names its crewmates/<id>/ and worktrees/<id>. */
  taskOfId: Map<string, string>;
}

/** No records yet, for the data folder `data`. */
export const noInfinitaryRecords = (data: string): InfinitaryRecords => ({ data, taskOfId: new Map() });

/** Infinitary's records in its data folder `data`: firstmate.db opened read-only, each task's id and key; none when it is not there or cannot be read. */
export function readInfinitary(data: string): InfinitaryRecords {
  const records = noInfinitaryRecords(data);
  const file = join(data, "firstmate.db");
  if (!existsSync(file)) return records;
  let source: DatabaseSync | undefined;
  try {
    source = new DatabaseSync(readOnlyAddress(file), { readOnly: true });
    for (const row of source.prepare(`SELECT id, "key" FROM tasks`).all() as Array<{ id: string; key: string | null }>) records.taskOfId.set(row.id, row.key || row.id);
  } catch {
    return records;
  } finally {
    source?.close();
  }
  return records;
}

/** Infinitary's data folder where `data` is not it: the archive's copy of it (another computer's, infinitary@<computer>, too), and another computer's own, by where the app keeps it (infinitaryData). */
const ANOTHER_DATA = /^(?:transcripts\/infinitary(?:@[^/]+)?|.*\/(?:Library\/Application Support|\.config)\/infinitary)\//;

/** `path`'s steps inside an Infinitary data folder, none when it is in none. A computer that only runs work keeps its worktrees in the folder's work/. */
function insideData(path: string, data: string): string[] {
  const inside = under(path, data) ? path.slice(data.replace(/\/+$/, "").length + 1) : ANOTHER_DATA.test(path) ? path.replace(ANOTHER_DATA, "") : "";
  return inside.replace(/^work\//, "").split("/");
}

/** The task id in a path of an Infinitary data folder: crewmates/<id>/..., worktrees/<id>/..., null elsewhere. */
function idIn(path: string, data: string): string | null {
  const [folder, id] = insideData(path, data);
  return (folder === "crewmates" || folder === "worktrees") && id ? id : null;
}

/** Whether `path` is where the first mate (or the retired supervisor) keeps its sessions or runs. */
const firstMateHome = (path: string, data: string): boolean => ["firstmate", "supervision"].includes(insideData(path, data)[0]!);

/** The kind an Infinitary session is, from where it lives (see the top of this file). */
export function infinitaryKind(s: InfinitaryCandidate, records: InfinitaryRecords): SessionKind {
  const { data } = records;
  const places = [s.file, s.project].filter((path): path is string => path !== undefined);
  const id = places.map((path) => idIn(path, data)).find((found) => found !== null) ?? null;
  if (id !== null) return { kind: WORKER, task: records.taskOfId.get(id) ?? id, guess: false, app: INFINITARY_APP };
  if (places.some((path) => firstMateHome(path, data))) return { kind: FIRST_MATE, guess: false, app: INFINITARY_APP };
  return { kind: WORKER, guess: true, app: INFINITARY_APP };
}

/** What the rules ask Infinitary, answered from its records: its sessions' kind, and nothing of the prompts' text (no marker is its own). */
export function infinitaryOrchestrator(records: InfinitaryRecords): Orchestrator {
  return {
    said: () => undefined,
    recordedKind: (s) => (isInfinitarySession(s, records.data) ? infinitaryKind(s, records) : undefined),
    placedKind: () => undefined,
    homeKind: () => undefined,
    senderOf: () => undefined,
    steererOf: (kind) => (kind.app === INFINITARY_APP ? { who: "system", guess: true, channel: "wake-up" } : undefined),
    messageSaid: () => undefined,
    projectOf: () => undefined,
  };
}

/** Infinitary's provenance, its records in `data`. */
export const infinitaryProvenance = (data: string): Provenance => ({
  markerOf: () => null,
  begunAsWorker: () => false,
  read: () => infinitaryOrchestrator(readInfinitary(data)),
});
