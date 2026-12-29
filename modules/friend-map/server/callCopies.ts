// The phone's copies of apps' calls (connectors/call-history/apps.ts) and the apps' own records of the same calls are
// one call each. The phone keeps a Messenger call under its own id, and Messenger's export the same call as a call
// message under Messenger's; Discord's call notice and the phone's copy of the call likewise. Their ids never meet,
// so a copy is matched by when it was, which way and with whom: an app's own call record (a call message, or a call in
// no chat another connector brought) on the same platform, started within COPY_WINDOW_MS of it, the same way, with the
// same people. The nearest is taken, and one record answers one copy.
//
// Who a call was with is its accounts: a copy's, keyed by the handle the app gave the phone, and the record's (the
// people in its chat but the captain, or a call in no chat's own), keyed by the app's own ids, which need not be the
// same. So two calls are with the same people when some account on one is one person with some account on the other:
// the same account, accounts the rules or the captain put on one person, the same handle, or the same name (one a
// source found, never a stand-in or the account's own key). A copy and a record whose accounts all have handles or
// names, none of them shared, are told apart and never matched; when nothing about their accounts can tell (a copy
// shown only by its handle beside a record whose accounts have no handle), when and which way decide, after every
// record whose people are known to be the copy's. Two accounts on different people are never told apart for that
// alone: an account the rules have not yet joined with its own person's is a person of its own.
//
// - A copy whose record is already here adds no call: its id is kept with the record (a message's alias,
//   message_alias; a call in no chat's copy, call_copy), so importing it again finds it at once and no other copy
//   takes that record, and it gives the record the length it had none of (a Discord call notice says when it began,
//   not how long he was on it).
// - A record that comes after its copy (an export a week after the phone's backup) is kept, in its chat, and the copy
//   gives way to it: the copy's id becomes an alias of the record, the record takes the copy's length if it had none,
//   a note or answer the captain gave the copy moves to the record, and the copy's rows go. An app's own call in no
//   chat that comes after its copy (a Discord call someone else started, which the call cache keeps as a call in no
//   chat, chatCalls.ts; a WhatsApp three-way call) takes its copy's place the same way.
//
// The writer (write.ts) calls these inside the import's transaction. Two ids of one Apple call are doubleCalls.ts's.

import type { Db } from "life-archive/sdk/server.ts";
import { APP_CALLS_IDS } from "../connectors/call-history/apps.ts";
import { isNumberName, isPlaceholderName, nameKey } from "./names.ts";

/** How far apart a copy and its app's record may have started. */
export const COPY_WINDOW_MS = 2 * 60_000;

const COPY_CONNECTORS = JSON.stringify([...APP_CALLS_IDS]);

/**
 * Which copy each call in no chat is: the copy's id and the call's, on their platform. An app's own call and the
 * phone's copy of it (see the top), or an Apple call and the other id it is kept under (doubleCalls.ts).
 */
export const CALL_COPY_MIGRATION = `
  CREATE TABLE call_copy (
    platform TEXT NOT NULL,
    copy_id TEXT NOT NULL,
    platform_call_id TEXT NOT NULL,
    source_id INTEGER NOT NULL REFERENCES source(id),
    PRIMARY KEY (platform, copy_id)
  );
  CREATE INDEX call_copy_call ON call_copy (platform, platform_call_id);
`;

/** Which way a call message went, from its sender. */
const MESSAGE_DIRECTION = `CASE WHEN m.is_from_self = 1 OR coalesce(sender.is_self, 0) = 1 THEN 'outgoing' ELSE 'incoming' END`;

export interface CallMoment {
  at: number;
  direction: "incoming" | "outgoing";
}

/** A copy of a call, not yet kept: its id, when, which way, and the accounts (import_person ids) it was with. */
export interface CopySighting extends CallMoment {
  id: string;
  with: readonly number[];
}

/** An app's own record of a call: a call message, by its row, or a call in no chat, by its source's own id. */
export type AppRecord = { message: number } | { call: string };

/** An account on a call, as far as it tells who someone is. */
interface Party {
  id: number;
  key: string;
  person_id: number | null;
  handle: string | null;
  display_name: string;
  name_source: string | null;
}

const PARTY_COLUMNS = "ip.id, ip.key, ip.person_id, ip.handle, ip.display_name, ip.name_source";

/**
 * The app's own record a copy is, kept as that copy's (from `sourceId`): the call in no chat it was taken by, else, of
 * the call messages and calls in no chat no other copy has taken, the nearest with its people (see the top).
 */
export function keepCopy(db: Db, platform: string, copy: CopySighting, sourceId: number): AppRecord | null {
  const taken = db
    .prepare(
      `SELECT cc.platform_call_id AS id FROM call_copy cc WHERE cc.platform = ? AND cc.copy_id = ?
         AND EXISTS (SELECT 1 FROM call c WHERE c.platform = cc.platform AND c.platform_call_id = cc.platform_call_id AND c.message_id IS NULL)`,
    )
    .get(platform, copy.id) as { id: string } | undefined;
  if (taken) return { call: taken.id };
  const messages = (db
    .prepare(
      `SELECT m.id, m.sent_at AS at FROM message m
       JOIN source s ON s.id = m.first_source_id
       LEFT JOIN import_person sender ON sender.id = m.sender_account_id
       WHERE m.platform = ? AND m.type = 'call' AND m.unsent = 0 AND m.sent_at BETWEEN ? AND ?
         AND s.connector NOT IN (SELECT value FROM json_each(?)) AND ${MESSAGE_DIRECTION} = ?
         AND NOT EXISTS (
           SELECT 1 FROM message_alias a JOIN source s2 ON s2.id = a.source_id
           WHERE a.message_id = m.id AND s2.connector IN (SELECT value FROM json_each(?)))
       ORDER BY m.id`,
    )
    .all(platform, copy.at - COPY_WINDOW_MS, copy.at + COPY_WINDOW_MS, COPY_CONNECTORS, copy.direction, COPY_CONNECTORS) as Array<{ id: number; at: number }>)
    .map((message) => ({ record: { message: message.id } as AppRecord, at: message.at, accounts: messageParties(db, message.id) }));
  const calls = callsInNoChat(db, platform, copy, false).map((call) => ({ record: { call: call.id } as AppRecord, at: call.at, accounts: call.accounts }));
  const nearest = [...messages, ...calls].sort((a, b) => Math.abs(a.at - copy.at) - Math.abs(b.at - copy.at));
  const record = withTheSamePeople(db, copy.with, nearest, (one) => one.accounts)?.record ?? null;
  if (record === null) return null;
  if ("message" in record) aliasCopy(db, platform, copy.id, record.message, sourceId);
  else takeCopy(db, platform, copy.id, record.call, sourceId);
  return record;
}

/** Keeps `copyId`, a copy's id, as taken by the call in no chat `callId`, brought by `sourceId`. */
export function takeCopy(db: Db, platform: string, copyId: string, callId: string, sourceId: number): void {
  db.prepare("INSERT OR REPLACE INTO call_copy (platform, copy_id, platform_call_id, source_id) VALUES (?, ?, ?, ?)").run(platform, copyId, callId, sourceId);
}

/**
 * Gives the call message `messageId` the length `seconds` when it has none, and the calls in no chat that stand for it
 * (a Discord call notice's attendance) theirs; whether anything changed.
 */
export function giveLength(db: Db, messageId: number, seconds: number | undefined | null, sourceId: number): boolean {
  if (seconds === undefined || seconds === null) return false;
  const message = db.prepare("UPDATE message SET call_seconds = ?, last_source_id = ? WHERE id = ? AND call_seconds IS NULL").run(seconds, sourceId, messageId).changes;
  const calls = db.prepare("UPDATE call SET duration_seconds = ?, last_source_id = ? WHERE message_id = ? AND duration_seconds IS NULL").run(seconds, sourceId, messageId).changes;
  return Number(message) + Number(calls) > 0;
}

/** Gives the call in no chat `callId` the length `seconds` when it has none; whether it did. */
export function giveCallLength(db: Db, platform: string, callId: string, seconds: number | undefined | null, sourceId: number): boolean {
  if (seconds === undefined || seconds === null) return false;
  return Number(db
    .prepare("UPDATE call SET duration_seconds = ?, last_source_id = ? WHERE platform = ? AND platform_call_id = ? AND duration_seconds IS NULL")
    .run(seconds, sourceId, platform, callId).changes) > 0;
}

/** Keeps `copyId`, a copy's id, as an alias of the app's call message `messageId`, brought by `sourceId`. */
function aliasCopy(db: Db, platform: string, copyId: string, messageId: number, sourceId: number): void {
  db.prepare("INSERT OR IGNORE INTO message_alias (platform, platform_message_id, message_id, source_id) VALUES (?, ?, ?, ?)").run(platform, copyId, messageId, sourceId);
}

/**
 * When a copy of `record`, the app's own record of a call (new, at `call`), is already kept as a call in no chat, it
 * gives way to the record (see the top of this file): the record takes its length if it had none, and what the
 * captain said of the copy unless he said it of the record too, and keeps the copy's id (a message as an alias, a
 * call in no chat in call_copy), so a later import of the copy finds it. The copy's rows go. Whether one did.
 */
export function adoptCopy(db: Db, platform: string, record: AppRecord, call: CallMoment, sourceId: number): boolean {
  const people = "message" in record ? messageParties(db, record.message) : accountsOfCall(db, platform, record.call);
  const copy = withTheSamePeople(db, people, callsInNoChat(db, platform, call, true), (one) => one.accounts);
  if (!copy) return false;
  if ("message" in record) {
    aliasCopy(db, platform, copy.id, record.message, copy.source);
    giveLength(db, record.message, copy.seconds, sourceId);
  } else {
    takeCopy(db, platform, copy.id, record.call, copy.source);
    giveCallLength(db, platform, record.call, copy.seconds, sourceId);
  }
  moveCallWords(db, platform, copy.id, record);
  db.prepare("DELETE FROM call WHERE platform = ? AND platform_call_id = ?").run(platform, copy.id);
  return true;
}

/**
 * Moves the captain's note on the call in no chat `from`, and his answer, to `to`, unless he gave `to` its own. One he
 * took back is kept as an empty row (setCallNote), which is no note of his.
 */
export function moveCallWords(db: Db, platform: string, from: string, to: AppRecord): void {
  const [target, where, key] = "message" in to
    ? ["message_id = ?, platform = NULL, platform_call_id = NULL", "message_id = ?", [to.message]] as const
    : ["platform_call_id = ?", "platform_call_id = ? AND platform = ?", [to.call, platform]] as const;
  for (const [table, words] of [["call_note", "note"], ["call_answered", "answered"]]) {
    if (db.prepare(`SELECT 1 FROM ${table} WHERE platform = ? AND platform_call_id = ? AND ${words} <> ''`).get(platform, from)) {
      db.prepare(`DELETE FROM ${table} WHERE ${where} AND ${words} = ''`).run(...key);
    }
    db.prepare(`UPDATE ${table} SET ${target} WHERE platform = ? AND platform_call_id = ? AND NOT EXISTS (SELECT 1 FROM ${table} WHERE ${where})`)
      .run(key[0], platform, from, ...key);
    db.prepare(`DELETE FROM ${table} WHERE platform = ? AND platform_call_id = ?`).run(platform, from);
  }
}

/**
 * The calls in no chat on `platform` near `call`, the same way, nearest first: the phone's copies (`copies`), or the
 * apps' own no copy has taken; each with its id, length, first source and accounts.
 */
function callsInNoChat(db: Db, platform: string, call: CallMoment, copies: boolean): Array<{ id: string; at: number; seconds: number | null; source: number; accounts: number[] }> {
  const rows = db
    .prepare(
      `SELECT c.platform_call_id AS id, c.at, c.duration_seconds AS seconds, c.first_source_id AS source, c.import_person_id AS account
       FROM call c JOIN source s ON s.id = c.first_source_id
       WHERE c.platform = ? AND c.message_id IS NULL AND c.at BETWEEN ? AND ? AND c.direction = ?
         AND s.connector ${copies ? "IN" : "NOT IN"} (SELECT value FROM json_each(?))
         ${copies ? "" : "AND NOT EXISTS (SELECT 1 FROM call_copy cc WHERE cc.platform = c.platform AND cc.platform_call_id = c.platform_call_id)"}
       ORDER BY abs(c.at - ?), c.id`,
    )
    .all(platform, call.at - COPY_WINDOW_MS, call.at + COPY_WINDOW_MS, call.direction, COPY_CONNECTORS, call.at) as
    Array<{ id: string; at: number; seconds: number | null; source: number; account: number }>;
  const calls = new Map<string, { id: string; at: number; seconds: number | null; source: number; accounts: number[] }>();
  for (const row of rows) {
    const one = calls.get(row.id);
    if (one) one.accounts.push(row.account);
    else calls.set(row.id, { id: row.id, at: row.at, seconds: row.seconds, source: row.source, accounts: [row.account] });
  }
  return [...calls.values()];
}

/** The accounts a call in no chat was with. */
function accountsOfCall(db: Db, platform: string, callId: string): number[] {
  return (db.prepare("SELECT import_person_id AS id FROM call WHERE platform = ? AND platform_call_id = ?").all(platform, callId) as Array<{ id: number }>)
    .map((row) => row.id);
}

/** The accounts a call message was with: everyone in its chat but the captain, else whoever sent it if not him. */
function messageParties(db: Db, messageId: number): number[] {
  const members = db
    .prepare(
      `SELECT ip.id FROM message m JOIN conversation_member cm ON cm.conversation_id = m.conversation_id
       JOIN import_person ip ON ip.id = cm.account_id WHERE m.id = ? AND ip.is_self = 0`,
    )
    .all(messageId) as Array<{ id: number }>;
  if (members.length > 0) return members.map((row) => row.id);
  const sender = db
    .prepare("SELECT ip.id FROM message m JOIN import_person ip ON ip.id = m.sender_account_id WHERE m.id = ? AND m.is_from_self = 0 AND ip.is_self = 0")
    .get(messageId) as { id: number } | undefined;
  return sender ? [sender.id] : [];
}

/**
 * Of `candidates`, nearest first, the first with the same people as `people` (accounts), else the first whose people
 * nothing tells from them; never one told apart from them (see the top of this file).
 */
function withTheSamePeople<T>(db: Db, people: readonly number[], candidates: readonly T[], accountsOf: (candidate: T) => readonly number[]): T | null {
  const ours = partiesOf(db, people);
  let untold: T | null = null;
  for (const candidate of candidates) {
    const same = samePeople(ours, partiesOf(db, accountsOf(candidate)));
    if (same === true) return candidate;
    if (same === null && untold === null) untold = candidate;
  }
  return untold;
}

function partiesOf(db: Db, accounts: readonly number[]): Party[] {
  if (accounts.length === 0) return [];
  return db
    .prepare(`SELECT ${PARTY_COLUMNS} FROM import_person ip WHERE ip.id IN (SELECT value FROM json_each(?))`)
    .all(JSON.stringify(accounts)) as unknown as Party[];
}

/** Whether two calls were with the same people: true, false when told apart, null when nothing can tell. */
function samePeople(ours: readonly Party[], theirs: readonly Party[]): boolean | null {
  let apart = false;
  for (const a of ours) {
    for (const b of theirs) {
      const same = samePerson(a, b);
      if (same === true) return true;
      if (same === false) apart = true;
    }
  }
  return apart ? false : null;
}

/** Whether two accounts are one person: true, false when their handles or names differ, null when nothing can tell. */
function samePerson(a: Party, b: Party): boolean | null {
  if (a.id === b.id || (a.person_id !== null && a.person_id === b.person_id)) return true;
  if (a.handle !== null && a.handle === b.handle) return true;
  const [ours, theirs] = [nameOf(a), nameOf(b)];
  if (ours !== null && ours === theirs) return true;
  return (a.handle !== null && b.handle !== null) || (ours !== null && theirs !== null) ? false : null;
}

/** An account's name, compared as names are (nameKey), when a source found one: never a stand-in or its own key or handle. */
function nameOf(party: Party): string | null {
  const name = party.display_name;
  if (party.name_source === "none" || party.name_source === "number" || isPlaceholderName(name) || isNumberName(name)) return null;
  const key = nameKey(name);
  return key === nameKey(party.key) || (party.handle !== null && key === nameKey(party.handle)) ? null : key;
}
