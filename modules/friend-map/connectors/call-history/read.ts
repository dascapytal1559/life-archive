// Reads the phone's call history: CallHistory.storedata, the Core Data SQLite database the iPhone keeps its Recents
// in. iCloud syncs Apple's own calls of it to the Mac (~/Library/Application Support/CallHistoryDB/); the whole of it,
// other apps' calls too, is only in the iPhone itself and an encrypted backup of it (extract.ts takes it out; an
// unencrypted backup leaves it out).
//
//   ZCALLRECORD                  one row per call: ZUNIQUE_ID, ZDATE (seconds since 2001-01-01),
//                                ZDURATION (seconds connected), ZORIGINATED (1: the captain called),
//                                ZANSWERED (1: an incoming call picked up), ZADDRESS (the number, Apple ID
//                                or app's handle as the phone wrote it), ZNAME (a name the phone, or the app,
//                                had for them), ZSERVICE_PROVIDER (com.apple.Telephony, com.apple.FaceTime,
//                                or another app's bundle id), ZCALLTYPE (1 phone, 8 FaceTime video, 16
//                                FaceTime audio), ZCALL_CATEGORY (1 audio, 2 video)
//   ZHANDLE                      each party's number, Apple ID or app handle, with ZNORMALIZEDVALUE (E.164)
//   Z_2REMOTEPARTICIPANTHANDLES  which ZHANDLE rows were on each call
//   AddressBook.sqlitedb         the iPhone's own address book (see ../addressBook.ts), optional:
//                                beside the database; or the address book the `contacts` setting
//                                names, the iPhone's or the Mac's Contacts
//
// It reads one of two scopes of the file:
//
// - Apple's calls (the call-history connector, platform "phone"): phone and FaceTime calls. The other party is an
//   account keyed as imessage-db keys one: a phone number in E.164 (the handle's normalised value, else the address
//   written as normalizeHandle reads it), an email in lowercase, or the short code as written. So the rules can put a
//   number's calls on the person who already holds that number in iMessage (people.ts, "rule:same-number"). An
//   account is named by ZNAME, else the address book, else shown by its handle. A group FaceTime call is left out and
//   counted.
// - One app's calls (call-history-discord and the rest, ./apps.ts, on the app's own platform): the calls the app
//   handed to iOS. Each party is an account keyed by its handle as the app gave it (a number in E.164, an email in
//   lowercase, anything else as written), named by ZNAME when the call has one party, everyone on a group call (a Discord server's voice channel) kept, and added only when the archive
//   has no such account (AccountEvent.fallback). Each call is marked a copy (CallEvent.copy): the app's own record of
//   it, under its own id, is the same call (server/callCopies.ts).
//
// A call is keyed on its ZUNIQUE_ID, so importing a newer copy adds only the calls since. The Mac's copy and the
// iPhone's share it for most calls; the importer tells which of the rest are one (server/doubleCalls.ts), partly by the
// record's exact length (ZDURATION). An outgoing call never has ZANSWERED set, so one is answered when it was
// connected (lasted any time at all), which a voicemail is too; an incoming call is answered when ZANSWERED says so.
// Calls from a withheld number, and calls of the other scope, are left out and counted.
//
// The database is copied to a work folder in the archive's own folder (../workFolder.ts) and read there, never written.

import { rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { DatabaseSync, SQLOutputValue } from "node:sqlite";
import type { Connector, HistoryOptions } from "life-archive/sdk/connector.ts";
import { isNumberName, isPhone, normalizeHandle } from "../../server/names.ts";
import { importAddressBook } from "../addressBook.ts";
import { columnsOf, isFile, openCopy, plain, type Row } from "../appDb.ts";
import { openWorkFolder } from "life-archive/sdk/server.ts";
import { workFolders } from "../workFolder.ts";
import { appCallsId, appCallsManifest, type CallingApp, callingAppOf } from "./apps.ts";
import { manifest } from "./manifest.ts";
import type { AccountEvent, CallService, FriendMapEvent } from "../../events.ts";

/** Apple counts time from 2001-01-01; this is that moment in milliseconds since 1970. */
export const APPLE_EPOCH_MS = 978_307_200_000;
const DATABASE = "CallHistory.storedata";
const TELEPHONY = "com.apple.Telephony";
const FACETIME = "com.apple.FaceTime";
const FACETIME_VIDEO = 8;
const FACETIME_AUDIO = 16;
const VIDEO_CATEGORY = 2;

/** Where an account's name came from, best first, each with the tally that counts it. */
const NAME_SOURCES = {
  call: "accounts named by the call history",
  addressBook: "accounts named from the address book",
  phone: "accounts shown by phone number",
  email: "accounts shown by email",
  handle: "accounts shown by the handle they call from",
} as const;

/**
 * The bundle id a call's ZSERVICE_PROVIDER names, the phone's own where it names none. An iPhone's own copy writes an
 * app's Team ID before it (53Q6R32WPB.com.hammerandchisel.discord).
 */
export const providerOf = (written: SQLOutputValue | undefined): string => str(written).replace(/^[A-Z0-9]{10}\./, "") || TELEPHONY;

/** Which calls of the file to read: Apple's (null), or one app's. */
export type CallScope = CallingApp | null;

export const callHistory: Connector<FriendMapEvent> = { manifest, history: (options) => readCallHistory(options) };

/** The connector of one app's calls (apps.ts), run by its own main file in apps/. */
export function appCallsConnector(app: CallingApp): Connector<FriendMapEvent> {
  return { manifest: appCallsManifest(app), history: (options) => readCallHistory(options, app) };
}

export async function readCallHistory({ sources, config, mediaDir, emit }: HistoryOptions<FriendMapEvent>, scope: CallScope = null): Promise<void> {
  if (sources.length !== 1) throw new Error(`name one folder (or its ${DATABASE})`);
  const [source] = sources;
  const tallies = new Map<string, number>();
  const tally = (name: string, count = 1) => tallies.set(name, (tallies.get(name) ?? 0) + count);
  const databasePath = (await isFile(source)) ? source : join(source, DATABASE);
  if (!(await isFile(databasePath))) throw new Error(`there is no ${DATABASE} in ${source}`);
  const work = await openWorkFolder(workFolders(mediaDir), "call-history");
  const opened: DatabaseSync[] = [];
  try {
    const db = (await openCopy(databasePath, work))!;
    opened.push(db);
    const columns = columnsOf(db, "ZCALLRECORD");
    if (columns.length === 0) throw new Error(`the database has no ZCALLRECORD table; is it the phone's ${DATABASE}?`);
    const missing = ["Z_PK", "ZUNIQUE_ID", "ZDATE", "ZDURATION", "ZORIGINATED", "ZANSWERED", "ZADDRESS"].filter((c) => !columns.includes(c));
    if (missing.length > 0) throw new Error(`the database's ZCALLRECORD has no ${missing.join(", ")}; its schema is not one this connector knows`);

    // The address book, for Apple's calls: the one the settings name (the iPhone's or the Mac's), which must be
    // there, else the iPhone's beside the database.
    const addressBook = scope ? null : await importAddressBook(config.contacts, dirname(databasePath), work);

    // Each call's other parties, by their handle rows (a group call has several), in the order the phone keeps them.
    const parties = new Map<number, Row[]>();
    if (columnsOf(db, "Z_2REMOTEPARTICIPANTHANDLES").length > 0 && columnsOf(db, "ZHANDLE").length > 0) {
      for (const row of db
        .prepare(
          `SELECT j.Z_2REMOTEPARTICIPANTCALLS AS call, h.ZVALUE AS value, h.ZNORMALIZEDVALUE AS normalized
           FROM Z_2REMOTEPARTICIPANTHANDLES j JOIN ZHANDLE h ON h.Z_PK = j.Z_4REMOTEPARTICIPANTHANDLES ORDER BY h.Z_PK`,
        )
        .all() as Row[]) {
        const call = Number(row.call);
        parties.set(call, [...(parties.get(call) ?? []), row]);
      }
    }

    const bookEntry = (key: string) =>
      !addressBook ? undefined
      : isPhone(key) ? addressBook.lookup(key.slice(1))
      : key.includes("@") ? addressBook.lookupEmail(key)
      : undefined;
    const announced = new Map<string, AccountEvent>();
    const announce = async (key: string, callName: string) => {
      if (announced.has(key)) return;
      const book = bookEntry(key)?.name;
      const [displayName, nameSource]: [string, keyof typeof NAME_SOURCES] =
        callName && !isNumberName(callName) ? [callName, "call"]
        : book && !isNumberName(book) ? [book, "addressBook"]
        : [key, isPhone(key) ? "phone" : key.includes("@") ? "email" : "handle"];
      const account: AccountEvent = {
        kind: "account", key, keyKind: "id", displayName, nameSource,
        ...(isPhone(key) || key.includes("@") ? { handle: key } : {}),
        // An app's account the archive already keeps (its export's) keeps its own name.
        ...(scope ? { fallback: true } : {}),
      };
      announced.set(key, account);
      tally(NAME_SOURCES[nameSource]);
      await emit(account);
    };

    const rows = db.prepare("SELECT * FROM ZCALLRECORD ORDER BY ZDATE, Z_PK").all() as Row[];
    let first = Infinity;
    let last = -Infinity;
    for (const [done, row] of rows.entries()) {
      if (done > 0 && done % 1000 === 0) await emit({ kind: "progress", done, total: rows.length, note: "calls" });
      const id = str(row.ZUNIQUE_ID);
      const at = appleSeconds(row.ZDATE);
      if (!id || at === null) {
        tally("calls without an id or a time, left out");
        continue;
      }
      const provider = providerOf(row.ZSERVICE_PROVIDER);
      const app = callingAppOf(provider);
      const service = scope ? appService(scope, provider, row) : appleService(provider, row);
      if (!service) {
        if (scope) continue;
        tally(app ? `calls through ${app.app}, left out: ${appCallsId(app.platform)} reads them` : `calls through another app (${provider}), left out`);
        continue;
      }
      const handles = parties.get(Number(row.Z_PK)) ?? [];
      // Apple's group calls are left out, as they always were; an app's are kept (a Discord server's voice channel).
      if (!scope && handles.length > 1) {
        tally("group calls, left out");
        continue;
      }
      // The call's own address stands for its one party's, never for each of a group call's.
      const keys = [...new Set((handles.length > 0 ? handles : [undefined]).flatMap((handle) => keyOf(handle, handles.length > 1 ? "" : str(row.ZADDRESS)) ?? []))];
      if (keys.length === 0) {
        tally("calls from a withheld or unknown number, left out");
        continue;
      }
      // A name the call history keeps is the call's, so it names its one party only.
      for (const key of keys) await announce(key, keys.length === 1 ? str(row.ZNAME) : "");
      const outgoing = Number(row.ZORIGINATED) === 1;
      const durationSeconds = Math.max(0, Math.round(Number(row.ZDURATION) || 0));
      const answered = outgoing ? durationSeconds > 0 : Number(row.ZANSWERED) === 1;
      tally(`${keys.length > 1 ? "group " : ""}${service} calls, ${answered ? "answered" : "not answered"}`);
      await emit({
        kind: "call",
        id,
        with: keys[0],
        ...(keys.length > 1 ? { alsoWith: keys.slice(1) } : {}),
        at,
        durationSeconds,
        direction: outgoing ? "outgoing" : "incoming",
        answered,
        service,
        ...(scope ? { copy: true } : {}),
        raw: plain(row, []),
      });
      first = Math.min(first, at);
      last = Math.max(last, at);
    }
    await emit({ kind: "progress", done: rows.length, total: rows.length, note: "calls" });
    // What the phone's history covers is the phone's calls; an app's calls in it say nothing of the app's chats.
    if (!scope && first <= last) await emit({ kind: "coverage", from: first, to: last });
    for (const [name, count] of tallies) await emit({ kind: "tally", name, count });
  } finally {
    for (const db of opened) db.close();
    await rm(work, { recursive: true, force: true });
  }
}

/** Over what an Apple call was; null for one through an app. */
function appleService(provider: string, row: Row): CallService | null {
  if (provider === TELEPHONY) return "phone";
  if (provider !== FACETIME) return null;
  const type = Number(row.ZCALLTYPE ?? 1);
  return type === FACETIME_AUDIO ? "facetime-audio"
    : type === FACETIME_VIDEO || Number(row.ZCALL_CATEGORY) === VIDEO_CATEGORY ? "facetime-video"
    : "facetime-audio";
}

/** Over what one app's call was, voice or video; null for a call not through `app`. */
function appService(app: CallingApp, provider: string, row: Row): CallService | null {
  if (!app.providers.includes(provider)) return null;
  return Number(row.ZCALL_CATEGORY) === VIDEO_CATEGORY || Number(row.ZCALLTYPE) === FACETIME_VIDEO ? "video" : "voice";
}

/**
 * A party's account key: the handle's E.164 form when the phone worked one out, else the handle or address as
 * written, read as normalizeHandle reads any handle (an email in lowercase, a national number in the settings' phone
 * country, an app's own handle as it is); null for a withheld number.
 */
export function keyOf(handle: Row | undefined, address: string): string | null {
  const normalized = str(handle?.normalized);
  if (isPhone(normalized)) return normalized;
  const written = str(handle?.value) || address;
  return written ? normalizeHandle(written) : null;
}

/** Milliseconds since 1970 for a Core Data date (seconds since 2001, with a fraction), or null for none. */
export function appleSeconds(value: SQLOutputValue | undefined): number | null {
  if (typeof value !== "number" && typeof value !== "bigint") return null;
  const seconds = Number(value);
  return seconds > 0 ? Math.round(seconds * 1000) + APPLE_EPOCH_MS : null;
}

function str(value: SQLOutputValue | undefined): string {
  return typeof value === "string" ? value.trim() : typeof value === "number" || typeof value === "bigint" ? String(value) : "";
}
