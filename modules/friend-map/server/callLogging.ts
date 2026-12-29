// Logging a call, as `npm run archive -- call add` and the agents' friend_map_call_add both do (cli/calls.ts,
// agents.ts): which account the call was on with each person, and how long it lasted when given its end. The call
// itself is People's addCall, the one path every logged call takes (the page's Add event, the Events page's Calls
// table, the CLI and the agents' door), recorded as a changeset by its caller.
//
// An agent identifies first, then writes: it finds the person (friend_map_people, `person find`), then the account a
// call with them goes on (callAccountOn, which both answer), and only then logs, by number. A call it logs is always on
// an account of each person's: someone with none on the call's app is refused, by name, never logged on no account, so
// the agent asks the owner which account (or whom, or which app) it was rather than guessing.

import { addDays, InvalidInputError, isDay, wallClock, type Db } from "life-archive/sdk/server.ts";
import { callPlatformName, defaultCallAccount, parseCallLength } from "../calls.ts";
import { MANUAL_CALL_APPS, type CallPersonInput, type ManualCallApp } from "../contractCalls.ts";
import { callsOf } from "./calls.ts";
import { appCovers } from "./manualCalls.ts";
import type { People } from "./people.ts";

/**
 * What a call was on, as given: accounts by number, a platform by name (discord, WhatsApp), and how involved anyone
 * was, by person number (the rest as they were, or 100).
 */
export interface CallOn {
  readonly accounts?: readonly number[];
  readonly platform?: string;
  readonly involvement?: ReadonlyMap<number, number>;
  /** How the refusals name an account as given (the CLI's --account) and a platform (--platform); "account" and "platform" when not said. */
  readonly said?: { readonly account: string; readonly platform: string };
}

/** What a call was on with someone before a change: their account, or on none, its app. */
export type CallWas = ReadonlyMap<number, { accountId: number | null; app: string | null }>;

/** A platform as named (`discord`, `Discord`, `FaceTime`, `Messenger`): its key, the account platforms and apps it covers; null when it is no call platform. */
export function callPlatform(name: string): string | null {
  const wanted = name.trim().toLowerCase();
  const keys = [...new Set<string>([...MANUAL_CALL_APPS, "imessage"])];
  return keys.find((key) => key === wanted) ?? keys.find((key) => key !== "other" && callPlatformName(key).toLowerCase() === wanted) ?? null;
}

/** The app a call on platform `name` is on (FaceTime for iMessage's), or null for none named; throws for a name that is no call platform. */
export function callApp(name: string | undefined, said = "platform"): ManualCallApp | null {
  if (name === undefined) return null;
  const platform = callPlatform(name);
  if (platform === null) throw new InvalidInputError(`${said} ${name} is not a platform a call is logged on: one of ${MANUAL_CALL_APPS.join(", ")}`);
  return (platform === "imessage" ? "facetime" : platform) as ManualCallApp;
}

/**
 * The account a call with `personId` on `app` goes on: theirs there that carries calls (the one they were last called
 * on there, if several); with no app, the one they are usually called on (defaultCallAccount). Null when they have
 * none: a call with them is not logged until the owner says which account (or whom, or which app) it was.
 */
export function callAccountOn(db: Db, people: People, personId: number, app: string | null): { id: number; platform: string } | null {
  const theirs = people.manualCalls.callAccounts(personId);
  return defaultCallAccount(app === null ? theirs : theirs.filter((account) => appCovers(app, account.platform)), callsOf(db, personId));
}

/**
 * Everyone on a call as given, anyone on no account on an app where they now have one put on that account
 * (callAccountOn): someone a call was logged with before they had it, as the page's form and the Events page's Calls
 * table send them back when it changes.
 */
export function onTheirAccounts(db: Db, people: People, everyone: readonly CallPersonInput[]): CallPersonInput[] {
  return everyone.map((person) => {
    const account = person.accountId === null ? callAccountOn(db, people, person.personId, person.app ?? "phone") : null;
    return account ? { ...person, accountId: account.id, app: null } : person;
  });
}

/** "no Discord account for Ada Example (#12)", or "no account that carries calls" with no app: what a refusal names for each person. */
export function noCallAccount(db: Db, personId: number, app: string | null): string {
  const { name } = (db.prepare("SELECT name FROM person WHERE id = ?").get(personId) as { name: string } | undefined) ?? { name: "someone" };
  return `no ${app === null ? "account that carries calls" : `${callPlatformName(app)} account`} for ${name} (#${personId})`;
}

/**
 * What a call is on with each of `personIds`, always an account of theirs: one `on.accounts` names, else theirs on
 * `on.platform`, else, changing a call, the one it was on with them (`before`; on none before, theirs on its app now),
 * else the one they are usually called on (callAccountOn). Someone with none there is refused, all of them named in one
 * refusal, so the agent can ask the owner which account it was, whether it was someone else, or another app; the one
 * exception is someone a call changed (`before`) had on no account, on the app it stays on, while they still have no
 * account there (a call logged before every call had to be on one). Each with how involved they were, as
 * `on.involvement` says (else left out: as they were, or 100). Refuses an account that is no one's on the call.
 */
export function callPeopleOn(db: Db, people: People, personIds: readonly number[], on: CallOn, before: CallWas = new Map()): CallPersonInput[] {
  const accounts = on.accounts ?? [];
  const said = on.said ?? { account: "account", platform: "platform" };
  const app = callApp(on.platform, said.platform);
  const used = new Set<number>();
  const missing: string[] = [];
  const everyone = personIds.map((personId): CallPersonInput => {
    const involvement = on.involvement?.get(personId);
    const involved = involvement === undefined ? {} : { involvement };
    const theirs = people.manualCalls.callAccounts(personId);
    const given = accounts.find((id) => theirs.some((account) => account.id === id));
    if (given !== undefined) used.add(given);
    const was = before.get(personId);
    // The account it was on with them, while still theirs and on the app it is on.
    const kept = theirs.find((a) => a.id === was?.accountId && (app === null || appCovers(app, a.platform)))?.id;
    const accountId = given ?? kept ?? callAccountOn(db, people, personId, app ?? (was?.accountId === null ? was.app : null))?.id ?? null;
    if (accountId !== null) return { personId, accountId, app: null, ...involved };
    const onApp = app ?? (was?.accountId === null ? was.app : null);
    if (was?.accountId === null && was.app === onApp) return { personId, accountId: null, app: was.app as ManualCallApp, ...involved };
    missing.push(noCallAccount(db, personId, onApp));
    return { personId, accountId: null, app: null };
  });
  const stray = accounts.find((id) => !used.has(id));
  if (stray !== undefined) throw new InvalidInputError(`${said.account} ${stray} is not one of theirs that carries calls, for anyone on the call`);
  if (missing.length > 0) {
    throw new InvalidInputError(
      `nothing logged: ${missing.join("; ")}. A call is logged on the account it was on: ask the owner which account it was, ` +
        "whether to add one (friend_map_account_add, `person account-add`; only on his word), or whether it was someone else or another app",
    );
  }
  return everyone;
}

/**
 * How many minutes a call (or a hangout: `noun`, as the refusals name it) that started at `time` on `day` lasted, given its length (`minutes`: 25, or "1:30" for an
 * hour and a half) or its end (`end`: 01:08, the next day when that is not after the start, or a day and time,
 * 2026-11-12 01:08), in the archive's time zone, so a call across a change of clocks lasts what it lasted.
 */
export function callMinutes(day: string, time: string, { minutes, end }: { minutes?: number | string; end?: string }, noun = "call"): number {
  if ((minutes === undefined) === (end === undefined)) throw new InvalidInputError(`give how long the ${noun} lasted or when it ended, one of the two`);
  if (minutes !== undefined) {
    const length = typeof minutes === "number" ? (Number.isInteger(minutes) && minutes >= 1 ? minutes : null) : parseCallLength(minutes);
    if (length === null) throw new InvalidInputError(`a ${noun}'s length is whole minutes (25), or hours and minutes (1:30)`);
    return length;
  }
  const match = /^\s*(?:(\d{4}-\d{2}-\d{2})[ T])?(\d{1,2}):(\d{2})\s*$/.exec(end!);
  if (!match || (match[1] !== undefined && !isDay(match[1])) || Number(match[2]) > 23 || Number(match[3]) > 59) {
    throw new InvalidInputError(`a ${noun}'s end is a time (01:08), or a day and a time (2026-11-12 01:08)`);
  }
  if (!isDay(day) || !/^\d{1,2}:\d{2}$/.test(time.trim())) throw new InvalidInputError(`a ${noun}'s start is a day (2026-11-11) and a time (21:52)`);
  const endTime = `${match[2]!.padStart(2, "0")}:${match[3]}`;
  const start = wallClock(day, time.trim());
  let finish = wallClock(match[1] ?? day, endTime);
  if (match[1] === undefined && finish <= start) finish = wallClock(addDays(day, 1), endTime);
  const length = Math.round((finish - start) / 60_000);
  if (length < 1) throw new InvalidInputError(`a ${noun} ends after it starts: ${match[1] ?? day} ${endTime} is not after ${day} ${time.trim()}`);
  return length;
}
