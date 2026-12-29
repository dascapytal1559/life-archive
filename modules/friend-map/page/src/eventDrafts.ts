// What Add event's form (EventForm.tsx) edits, apart from React: a hangout's draft (a catch-up, src/catchUps.ts) and
// a call's (manual_call, calls.ts: everyone on it, each on one of their accounts or an app), what the form opens on
// (EventStart), a kind made from the other when the toggle changes it (hangoutOfCall, callOfHangout), and the call or
// trip a draft says once it says a whole one (callInput, tripOf). The archive's saves are eventSaves.ts.

import { MANUAL_CALL_APPS, type AccountSummary, type CatchUp, type GroupPerson, type LoggedCall, type ManualCallApp, type ManualCallInput, type PersonCall, type Trip } from "./archive.ts";
import { CALL_LENGTH_MOST_MINUTES, callLengthText, defaultCallAccount, parseCallLength } from "./calls.ts";
import { catchUpDayCount, DAYS_MOST, freshCatchUp, INVOLVEMENT_FULL } from "./catchUps.ts";
import type { EventKind } from "./eventWords.ts";
import { dayKey, timeOfDay } from "./time.ts";

/** What the form edits for a hangout: a catch-up, with everyone at it. */
export type HangoutDraft = Omit<CatchUp, "id">;

/**
 * What a call is on with someone: one of their accounts that carries calls (and its platform, for their chip), or for
 * someone with none, the app.
 */
export type CallOn = { accountId: number; platform: string } | { accountId: null; app: ManualCallApp };

/**
 * Someone on a call as the form edits it: who, what it is on with them (null until chosen: their usual one, once their
 * accounts are in), and how involved they were when the archive says (kept as it was; left out for someone put on it).
 */
export interface CallPick {
  person: GroupPerson;
  on: CallOn | null;
  involvement?: number;
}

/**
 * What the form edits for a call: everyone on it (a group call has several), its date and time (empty until given),
 * its length as typed, and its note; and how many more were on it unnamed, which the form does not change (the archive
 * keeps a call's as they were) but carries to a hangout it is made.
 */
export interface CallDraft {
  people: CallPick[];
  day: string;
  time: string;
  length: string;
  note: string;
  others: number;
}

/** A new call with `person` (or nobody yet) on `day` (today unless said): no time or length yet, on their usual account. */
export function freshCall(person?: GroupPerson, day = dayKey(Date.now())): CallDraft {
  return { people: person ? [{ person, on: null }] : [], day, time: "", length: "", note: "", others: 0 };
}

/** A logged call's group (everyone on it) as the form edits it, with the `others` on it unnamed (its PersonCall's). */
export function callDraftOf(call: LoggedCall, others = 0): CallDraft {
  return {
    others,
    people: call.people.map(({ person, accountId, platform, involvement }) => ({
      person,
      on: accountId !== null ? { accountId, platform }
        : { accountId: null, app: (MANUAL_CALL_APPS as readonly string[]).includes(platform) ? (platform as ManualCallApp) : "phone" },
      involvement,
    })),
    day: dayKey(call.at),
    time: timeOfDay(call.at),
    length: callLengthText(Math.round(call.durationSeconds / 60)),
    note: call.note,
  };
}

/** What a call is on with someone, chosen from their `accounts` that carry calls: `accountId`'s, or with none, the app. */
export function callOnOf(accounts: readonly Pick<AccountSummary, "id" | "platform">[], accountId: number): CallOn {
  return { accountId, platform: accounts.find((a) => a.id === accountId)?.platform ?? "other" };
}

/**
 * What a new call with someone is on, as their chip first shows it: of their `accounts` (any; those that carry calls
 * count) the one they are usually called on (defaultCallAccount, by `calls`), else, with none, the phone.
 */
export function usualCallOn(accounts: readonly Pick<AccountSummary, "id" | "platform">[], calls: readonly Pick<PersonCall, "accountId" | "at">[]): CallOn {
  const usual = defaultCallAccount(accounts, calls);
  return usual ? { accountId: usual.id, platform: usual.platform } : { accountId: null, app: "phone" };
}

/** `draft` with `person` put on it (once), not yet on anything chosen. */
export function withCallPerson(draft: CallDraft, person: GroupPerson): CallDraft {
  return draft.people.some((p) => p.person.id === person.id) ? draft : { ...draft, people: [...draft.people, { person, on: null }] };
}

/** `draft` with the call on `on` with person `personId`, everyone else as they were. */
export function choosingCallOn(draft: CallDraft, personId: number, on: CallOn): CallDraft {
  return { ...draft, people: draft.people.map((p) => (p.person.id === personId ? { ...p, on } : p)) };
}

/**
 * The call a draft says, when it says a whole one: someone, each on what it was on with them (their account, or on
 * none the app), a date, a time, and a length from 1 minute to a day; and its note, if any.
 */
export function callInput(draft: CallDraft): ManualCallInput | null {
  const minutes = parseCallLength(draft.length);
  if (draft.people.length === 0 || draft.people.some((p) => p.on === null) || !draft.day || !draft.time || minutes === null || minutes > CALL_LENGTH_MOST_MINUTES) return null;
  return {
    people: draft.people.map(({ person, on, involvement }) => ({
      personId: person.id, accountId: on!.accountId, app: on!.accountId === null ? on!.app : null, ...(involvement === undefined ? {} : { involvement }),
    })),
    day: draft.day,
    time: draft.time,
    minutes,
    note: draft.note,
  };
}

/**
 * A hangout as the form makes it from a call it changes into one: everyone on it, at its date and time, its length in
 * hours (to two places, as a hangout keeps them; 1 while the length says none), its note, and its unnamed others.
 */
export function hangoutOfCall(call: CallDraft): HangoutDraft {
  const minutes = parseCallLength(call.length);
  return {
    day: call.day, time: call.time || null, trip: null, hours: minutes === null ? 1 : Math.max(0.01, Math.round(minutes / 60 * 100) / 100), note: call.note,
    people: call.people.map((p) => ({ ...p.person, involvement: p.involvement ?? INVOLVEMENT_FULL })), others: call.others,
  };
}

/**
 * A call as the form makes it from a hangout it changes into one: everyone named at it, each on their usual account
 * (their chip picks it, as for someone put on a new call), at its date and time (none to fill in, without one), its
 * hours as a length in whole minutes (at least 1), its note, and its unnamed others, which the archive keeps on the call.
 */
export function callOfHangout(hangout: HangoutDraft): CallDraft {
  return {
    people: hangout.people.map(({ involvement, ...person }) => ({ person, on: null, involvement })), day: hangout.day, time: hangout.time ?? "",
    length: callLengthText(Math.min(CALL_LENGTH_MOST_MINUTES, Math.max(1, Math.round(hangout.hours * 60)))), note: hangout.note,
    others: hangout.others,
  };
}

/**
 * What the event form opens on: a new event (no `id`: the toggle picks the kind), or a hangout or a logged call to
 * change (`id`: on its kind, which the toggle can change, making it the other).
 */
export type EventStart =
  | { kind: EventKind; id?: undefined; hangout: HangoutDraft; call: CallDraft }
  | { kind: "hangout"; id: number; hangout: HangoutDraft }
  | { kind: "call"; id: number; call: CallDraft };

/**
 * What Add event starts with: a hangout and a call with `person` on `day` (today unless said), as freshCatchUp and
 * freshCall start them, on a hangout.
 */
export function newEvent(person?: GroupPerson, day?: string): EventStart {
  return { kind: "hangout", hangout: { ...freshCatchUp(person), ...(day ? { day } : {}) }, call: freshCall(person, day) };
}

/**
 * The trip a hangout's fields say, once they say a whole one: it started on `day` at `time` and ended on a later
 * `lastDay`, no later than today and at most DAYS_MOST days on, at `endTime`, with a private window each day; else null.
 */
export function tripOf(day: string, time: string, fields: Trip): Trip | null {
  const { lastDay, endTime, privateFrom, privateTo } = fields;
  if (!day || !time || !endTime || !privateFrom || !privateTo || !(lastDay > day) || lastDay > dayKey(Date.now())) return null;
  return catchUpDayCount({ day, trip: fields }) > DAYS_MOST ? null : { lastDay, endTime, privateFrom, privateTo };
}
