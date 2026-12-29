// One phone or FaceTime call kept under two ids. The Mac's call history and the iPhone's share most calls' ids, but
// give some calls one each, and iCloud may put both in either file, so neither the id nor the file tells such a pair
// from two calls. What the two records say does:
//
//   - the other party: the same account, or two accounts of one person (a number and an Apple ID);
//   - when: started within SAME_START_MS, or within COPY_WINDOW_MS with the same exact length (the devices can date one
//     call more than a minute apart). Redials are what the short window keeps out: the nearest seen were 3.5 seconds;
//   - which way, over what, and whether it was answered: all the same;
//   - how long: the same, or one says nothing. A device that did not take the call keeps it at 0 seconds, so 0 is
//     no length. ZDURATION is measured to fractions of a millisecond, so two records with the same one are one call.
//
// Two records of one moment that disagree on any of it are doubtful, and stay two calls.
//
// The importer (write.ts) asks twinOf for each id it has not seen: a call already here takes the id as its copy's
// (call_copy, as an app's call takes the phone's copy of it: callCopies.ts), and no call is added. Two calls already
// stored are never merged by an import, which nothing could undo: `npm run archive -- double-calls` lists them, and
// merges them as one changeset (cli/calls.ts), whose rows as they were the change log keeps.

import { bumpMeta, type Db } from "life-archive/sdk/server.ts";
import type { CallEvent, CallService } from "../events.ts";
import { COPY_WINDOW_MS, moveCallWords, takeCopy } from "./callCopies.ts";

/** The platform of Apple's calls, phone and FaceTime (connectors/call-history). */
export const APPLE_CALLS = "phone";

/** How far apart two records with no exact length in common may say one call started. */
const SAME_START_MS = 2_000;

/** How near two exact lengths are the same one, in seconds: what a float loses on its way through the archive. */
const SAME_LENGTH_SECONDS = 0.001;

/** What two records are: one call, a pair nothing settles, or two calls. */
export type Verdict = "same" | "doubtful" | "apart";

/** What a record of a call says of it. */
export interface CallFacts {
  /** Who it was with: the person, else the account while it is no one's yet. */
  party: string;
  at: number;
  /** As exactly as its record says (ZDURATION); 0 when it says none. */
  seconds: number;
  direction: "incoming" | "outgoing";
  answered: boolean;
  service: CallService;
}

/** A stored call: its row's number and its source's id. */
export interface StoredCall extends CallFacts {
  id: number;
  callId: string;
}

/** Two stored calls and what they are to each other; `kept` is the one stored first. */
export interface CallPair {
  kept: StoredCall;
  other: StoredCall;
}

/** Whether two records have one exact length: measured, so never two that were only rounded to the same second. */
function sameExactLength(a: CallFacts, b: CallFacts): boolean {
  return a.seconds > 0 && !Number.isInteger(a.seconds) && Math.abs(a.seconds - b.seconds) < SAME_LENGTH_SECONDS;
}

/** What two records of calls are to each other (see the top). */
export function verdict(a: CallFacts, b: CallFacts): Verdict {
  const apart = Math.abs(a.at - b.at);
  if (a.party !== b.party || apart > COPY_WINDOW_MS) return "apart";
  const exact = sameExactLength(a, b);
  if (!exact && apart > SAME_START_MS) return "apart";
  const lengthsAgree = exact || a.seconds === 0 || b.seconds === 0 || Math.round(a.seconds) === Math.round(b.seconds);
  return a.direction === b.direction && a.service === b.service && a.answered === b.answered && lengthsAgree ? "same" : "doubtful";
}

/** Of `candidates`, the one call that `call` is, one with its exact length before the nearest; else the nearest doubtful one; else null. */
function nearest<T extends CallFacts>(call: CallFacts, candidates: readonly T[]): { verdict: "same" | "doubtful"; call: T } | null {
  const found = candidates
    .map((one) => ({ call: one, verdict: verdict(call, one), exact: sameExactLength(call, one), apart: Math.abs(call.at - one.at) }))
    .filter((one) => one.verdict !== "apart")
    .sort((a, b) => Number(b.verdict === "same") - Number(a.verdict === "same") || Number(b.exact) - Number(a.exact) || a.apart - b.apart)[0];
  return found ? { verdict: found.verdict as "same" | "doubtful", call: found.call } : null;
}

const PARTY = "coalesce('person ' || a.person_id, 'account ' || a.id)";

/** ZDURATION while the call still has the length it was imported with; a call given its copy's length since has that. */
const STORED = `
  SELECT c.id, c.platform_call_id AS callId, ${PARTY} AS party, c.at, c.direction, c.answered, c.service,
    CASE WHEN CAST(round(c.raw_json ->> '$.ZDURATION') AS INTEGER) = c.duration_seconds THEN c.raw_json ->> '$.ZDURATION'
      ELSE coalesce(c.duration_seconds, 0) END AS seconds
  FROM call c JOIN import_person a ON a.id = c.import_person_id
  WHERE c.platform = '${APPLE_CALLS}'`;

type StoredRow = Omit<StoredCall, "answered"> & { answered: number };
const asStored = (row: StoredRow): StoredCall => ({ ...row, answered: row.answered === 1 });

/** The stored call that `event`, an Apple call under an id not stored, with `account`, is or may be. */
export function twinOf(db: Db, event: CallEvent, account: number): { verdict: "same" | "doubtful"; call: StoredCall } | null {
  const near = (db
    .prepare(
      `${STORED} AND c.at BETWEEN ? AND ? AND c.import_person_id IN (
         SELECT o.id FROM import_person o JOIN import_person me ON me.id = ? WHERE o.id = me.id OR o.person_id = me.person_id)
       ORDER BY c.id`,
    )
    .all(event.at - COPY_WINDOW_MS, event.at + COPY_WINDOW_MS, account) as unknown as StoredRow[]).map(asStored);
  if (near.length === 0) return null;
  const measured = (event.raw as { ZDURATION?: unknown } | null)?.ZDURATION;
  return nearest({
    party: near[0]!.party, at: event.at, seconds: typeof measured === "number" ? measured : event.durationSeconds ?? 0,
    direction: event.direction, answered: event.answered, service: event.service,
  }, near);
}

/** The stored Apple call whose copy's id `copyId` is, by its source's id; null when it is no stored call's. */
export function keptUnder(db: Db, copyId: string): string | null {
  const row = db
    .prepare(
      `SELECT cc.platform_call_id AS id FROM call_copy cc JOIN call c ON c.platform = cc.platform AND c.platform_call_id = cc.platform_call_id
       WHERE cc.platform = ? AND cc.copy_id = ?`,
    )
    .get(APPLE_CALLS, copyId) as { id: string } | undefined;
  return row?.id ?? null;
}

/** Keeps `copyId` as a copy's of the stored Apple call `callId`, brought by `sourceId`. */
export const keepUnder = (db: Db, copyId: string, callId: string, sourceId: number): void => takeCopy(db, APPLE_CALLS, copyId, callId, sourceId);

/** Gives the stored Apple call `callId` the length `seconds` when it has none (0 is none: see the top); whether it did. */
export function giveMissingLength(db: Db, callId: string, seconds: number | undefined, sourceId: number): boolean {
  if (!seconds) return false;
  return Number(db
    .prepare("UPDATE call SET duration_seconds = ?, last_source_id = ? WHERE platform = ? AND platform_call_id = ? AND coalesce(duration_seconds, 0) = 0")
    .run(seconds, sourceId, APPLE_CALLS, callId).changes) > 0;
}

/** Whether the stored Apple call `callId` has a copy under another id, whose length it may have. */
export function hasCopy(db: Db, callId: string): boolean {
  return db.prepare("SELECT 1 FROM call_copy WHERE platform = ? AND platform_call_id = ?").get(APPLE_CALLS, callId) !== undefined;
}

/**
 * The stored Apple calls kept twice (`same`), and those that may be (`doubtful`), oldest first. Each call is weighed
 * against those stored before it, as the importer weighs a new one, so of several records of one call all join the
 * first; a pair each with its own note or answer of the captain's is doubtful, as merging would drop one.
 */
export function findDoubleCalls(db: Db): { same: CallPair[]; doubtful: CallPair[] } {
  const words = db.prepare(
    `SELECT (SELECT note FROM call_note WHERE platform = $platform AND platform_call_id = $call) AS note,
       (SELECT answered FROM call_answered WHERE platform = $platform AND platform_call_id = $call) AS answered`,
  );
  const wordsOf = (call: StoredCall) => words.get({ platform: APPLE_CALLS, call: call.callId }) as { note: string | null; answered: string | null };
  const bothSaid = (a: StoredCall, b: StoredCall) => {
    const [one, two] = [wordsOf(a), wordsOf(b)];
    return (["note", "answered"] as const).some((what) => Boolean(one[what]) && Boolean(two[what]) && one[what] !== two[what]);
  };
  const kept = new Map<string, StoredCall[]>();
  const same: CallPair[] = [];
  const doubtful: CallPair[] = [];
  for (const call of (db.prepare(`${STORED} ORDER BY c.id`).all() as unknown as StoredRow[]).map(asStored)) {
    const before = kept.get(call.party) ?? [];
    const twin = nearest(call, before);
    if (twin?.verdict === "same" && !bothSaid(twin.call, call)) {
      same.push({ kept: { ...twin.call }, other: call });
      if (twin.call.seconds === 0) twin.call.seconds = call.seconds;
      continue;
    }
    if (twin) doubtful.push({ kept: { ...twin.call }, other: call });
    kept.set(call.party, [...before, call]);
  }
  const oldest = (a: CallPair, b: CallPair) => a.kept.at - b.kept.at || a.other.id - b.other.id;
  return { same: same.sort(oldest), doubtful: doubtful.sort(oldest) };
}

/**
 * Merges each pair into the call stored first, inside the caller's changeset (changeTables.ts logs every row it
 * changes): the call takes the other's length when it has none and the captain's note and answer on it, the other's
 * id becomes a copy's, so no import adds it again, and the other's row goes.
 */
export function mergeDoubleCalls(db: Db, pairs: readonly CallPair[]): void {
  for (const { kept, other } of pairs) {
    const row = db.prepare("SELECT duration_seconds AS seconds, first_source_id AS source FROM call WHERE id = ?").get(other.id) as { seconds: number | null; source: number };
    giveMissingLength(db, kept.callId, row.seconds ?? undefined, row.source);
    moveCallWords(db, APPLE_CALLS, other.callId, { call: kept.callId });
    db.prepare("UPDATE call_copy SET platform_call_id = ? WHERE platform = ? AND platform_call_id = ?").run(kept.callId, APPLE_CALLS, other.callId);
    db.prepare("DELETE FROM call WHERE id = ?").run(other.id);
    keepUnder(db, other.callId, kept.callId, row.source);
  }
  // Open pages read the calls again when this moves.
  if (pairs.length > 0) bumpMeta(db, "people_version");
}
