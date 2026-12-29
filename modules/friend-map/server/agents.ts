// Friend map's tools at the archive's MCP door (module.ts's `agents`; the core's server/mcp/; docs/agents.md):
//
//   friend_map_people    facts  who a name names, as the owner says it ("Ada", "ada sample", "#12"; personLookup.ts):
//                               the person, or the candidates when it names no one person, each with their names,
//                               tags, accounts (platform, display name, whether it carries calls, how many messages),
//                               calls in all, and the account a call with them on `platform` goes on (callAccount,
//                               null when they have none there), with his note for them and his drafts to them (his
//                               own writing, open to public and held back: any key reads it); never a message
//   friend_map_catch_ups  facts  the hangouts (catch-ups: time in person) over some days or with one person, and that
//                               person's calls, latest first, each with his note on it, as `npm run archive -- catch-ups`
//                               and `person show` print them
//   friend_map_messages  facts  the facts of a person's messages over some days (messageFacts.ts): each one's number,
//                               app, chat, sender, time, type, how long its text is, its files' kinds and who reacted;
//                               never a word, an emoji or a file. What an agent lists to the owner when it asks him to
//                               approve a read of particular messages
//   friend_map_messages_content  content  exactly the messages the owner named or approved, by number, and the
//                               reactions he approved by message and account, as `npm run archive -- read-messages`
//                               reads them (approvedReads.ts): refused, reading nothing, when anything named is not in
//                               the archive; the core adds `why` (his words) and keeps the read in the trail of content
//                               reads with the agent its key is for, before anything is answered. Named `_content`, as
//                               every content tool is and no other (server/mcp/tool.ts's CONTENT_TOOL), so a guard tells
//                               it by its name; `friend_map_messages_read` until 6 December 2026
//   friend_map_call_add  write  logs a call the owner had, as `npm run archive -- call add` does (People's addCall,
//                               after callLogging.ts's choice of account): with people by number (or named as he
//                               would name them), a day and its start by start_here's "Times on anything you log"
//                               (entryTime.ts's placeEntry: his stated one, else his message's arrival as time told,
//                               the call's end then, else none, on its day alone; told.ts) and its length, or its end from a start he
//                               stated, on a platform or account, how involved anyone was (0 to 100, 100 unless
//                               said); nothing is logged unless every name names one person and every person has an
//                               account on its platform (never on no account), and the answer is the logged call's
//                               facts and the changeset that undoes it. The order an agent takes is find the person,
//                               find their account, then log, asking the owner when either is missing (`about`).
//   friend_map_hangout_add  write  logs a hangout (time in person), as `npm run archive -- catch-up add` does
//                               (People's addCatchUp): people named the same way, a day, its start by the same rule,
//                               hours or an end, how many more were there unnamed, how involved anyone was, or a trip over several
//                               days; the same refusal
//                               and the same answer, the hangout's facts and its changeset
//   friend_map_person_add  write  adds someone known offline with no accounts yet, as `npm run archive -- person new`
//                               does (People's add), so a call or hangout with someone new can be logged next; refused,
//                               naming them, when someone already has that name or alias, unless `anyway`
//   friend_map_account_add  write  adds an account no import has brought yet to someone (by number), as `npm run
//                               archive -- person account-add` does (handAccounts.ts), on the owner's word, so a call
//                               with them on that platform can be logged next on it; refused, naming whose, for an
//                               account already here
//
// A write needs `write:friend-map` (or `write`): the door's grants are by access and module, and a narrower one (calls
// alone) would be a grant model of its own, for when friend map has a second write. Its changeset is recorded as the
// CLI's are (surface "cli": the agents' door is one more command line to friend map), described with the agent's name
// and the owner's words it passed as `why`; a call's note is his writing, so the call log keeps that it has one, never its words.

import { addDays, calendarDayAt, calendarDayOf, calendarDayStart, Clock, dayKey, defineTool, Effect, endingAt, entryTimeFields, InvalidInputError, NotFoundError, placedOnDay, placeEntry, Schema, statedTime, timeOfDay, ToolRefused, type ModuleAgents, type ModuleLive, type ModuleStore } from "life-archive/sdk/server.ts";
import { callDuration, callPlatformName, callTotals, carriesCalls } from "../calls.ts";
import { PRIVATE_FROM, PRIVATE_TO } from "../catchUps.ts";
import type { Trip, PersonSummary } from "../contract.ts";
import { callAccountOn, callApp, callMinutes, callPeopleOn, noCallAccount } from "./callLogging.ts";
import { callsOf } from "./calls.ts";
import { friendMapOf, type FriendMap } from "./friendMap.ts";
import { normalizeInvolvement } from "./involvement.ts";
import { addAccount } from "./handAccounts.ts";
import { accountOn, lookupPerson, unresolved } from "./personLookup.ts";
import { missingFrom, readApproved } from "./approvedReads.ts";
import { messageFacts, MOST_FACTS } from "./messageFacts.ts";

const Day = Schema.String.check(Schema.isPattern(/^\d{4}-\d{2}-\d{2}$/)).annotate({ description: "The day the call started, YYYY-MM-DD, the archive's day in its time zone, 06:00 to 06:00 (a call that started at 21:52 on Wednesday, or at 01:10 after Wednesday's evening, is Wednesday's); today or before." });
/** A day of a range a read asks about, YYYY-MM-DD. */
const DayOf = (what: string) => Schema.String.check(Schema.isPattern(/^\d{4}-\d{2}-\d{2}$/)).annotate({ description: what });
/** How many hangouts, and how many calls, friend_map_catch_ups answers unless asked for fewer or more, and the most it answers. */
const CATCH_UPS_SHOWN = 50;
const MOST_CATCH_UPS = 200;
/** When a call or hangout started, as start_here's "Times on anything you log" takes a time (entryTime.ts). */
const Time = statedTime(/^\d{1,2}:\d{2}$/, "When it started");

/**
 * Where a call or hangout logged at the door is placed (start_here's "Times on anything you log"; entryTime.ts's
 * placeEntry): its day and start, how that start is known (and where, for one read from his recorded data), whether it
 * has none, and when he told it. An end needs a start he gave (stated, or read from his recorded data), as one from his
 * message's arrival would make its length up, and so does a trip. Throws the archive's InvalidInputError for what was
 * given wrong.
 */
function placed(input: { day: string; time?: string; untimed?: boolean; told?: string; timeSource?: string; end?: string; until?: string }, now: number) {
  const place = placeEntry(input, now);
  const given = place.basis === "user_stated" || place.basis === "data_recorded";
  if (input.until !== undefined && !given) throw new InvalidInputError("a trip needs the time it started, as he said it: give time with until and end");
  if (input.end !== undefined && !given) throw new InvalidInputError("an end needs the time it started, as he said it: give how long it lasted instead");
  return place;
}

/**
 * Where a call or hangout logged at the door went, for its line in the call log: placedOnDay's day and start, moved to
 * the start `lengthOf` gives when it took the arrival's time (it ended then: endingAt), or as placedOnDay says when
 * either is refused. Its day is the archive's, as every tool takes and answers one.
 */
function scopeOf(input: Parameters<typeof placed>[0], at: number, lengthOf: (place: ReturnType<typeof placed>) => number) {
  const scope = placedOnDay(input, at);
  try {
    const place = placed(input, at);
    const start = endingAt(place, lengthOf(place));
    return start === place || start.time === null ? scope : { day: calendarDayAt(start.day, start.time), time: start.time };
  } catch {
    return scope;
  }
}

const Platform = Schema.String.annotate({ description: "The platform or app it was on: phone, facetime, whatsapp, messenger, instagram, signal, telegram, wechat, discord or other." });
const Involvement = Schema.Array(Schema.Struct({
  person: Schema.String.annotate({ description: "Someone in `people`, as given there (or their number, #12)." }),
  involvement: Schema.Number.annotate({ description: "How involved they were, 0 to 100 (\"Ada was 10\": 10)." }),
})).annotate({
  description: "How involved anyone was, when the owner says someone was less than wholly there (100 for everyone not named here): they count that part of its time, in closeness and in their time together (10 counts a tenth); its length stays whole.",
});

/**
 * The involvements `given` (Involvement) by person id: each one's `person` is one of `names` as given (case and space
 * aside), whose person is that of `personIds`, or a number among them (#12). Throws the archive's InvalidInputError for
 * someone not among them, or an involvement that is not one.
 */
function involvementNamed(names: readonly string[], personIds: readonly number[], given: ReadonlyArray<{ person: string; involvement: number }> = []): Map<number, number> {
  const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
  return new Map(given.map(({ person, involvement }) => {
    const index = names.findIndex((name) => same(name, person));
    const id = index >= 0 ? personIds[index] : personIds.find((p) => same(`#${p}`, person) || same(String(p), person));
    if (id === undefined) throw new InvalidInputError(`involvement names "${person}", who is not among the people given`);
    return [id, normalizeInvolvement(involvement)];
  }));
}

/**
 * A person as the facts tools answer them: their names, tags, accounts and calls, the account a call with them on
 * `app` (else their usual) goes on, or why there is none, his note for them and his drafts to them; never a message.
 */
function personFacts(friendMap: FriendMap, person: PersonSummary, app: string | null) {
  const calls = callTotals(callsOf(friendMap.db, person.id));
  const callAccount = callAccountOn(friendMap.db, friendMap.people, person.id, app);
  return {
    person: person.id,
    name: person.name,
    aliases: person.aliases,
    tags: person.tags,
    archived: person.archived,
    accounts: person.accounts.map((a) => ({
      account: a.id,
      platform: a.platform,
      displayName: a.displayName,
      handle: a.handle,
      carriesCalls: carriesCalls(a.platform),
      messages: a.messageCount,
      lastMessage: a.lastMessageAt === null ? null : dayKey(a.lastMessageAt),
    })),
    messages: person.messageCount,
    lastMessage: person.lastMessageAt === null ? null : dayKey(person.lastMessageAt),
    calls: { answered: calls.answered, minutes: Math.round(calls.seconds / 60), unanswered: calls.unanswered },
    callAccount: callAccount === null ? null : { account: callAccount.id, platform: callAccount.platform },
    note: person.note,
    drafts: friendMap.people.drafts.list(person.id).map((draft) => draft.text),
    ...(callAccount === null ? { noCallAccount: `${noCallAccount(friendMap.db, person.id, app)}: a call with them is refused until the owner says which account it was, or to add one (friend_map_account_add)` } : {}),
  };
}

/** Whether person `id` is archived (hidden from the map), as a write's answer says of each person it was logged with. */
const isArchived = (friendMap: FriendMap, id: number): boolean => (friendMap.structure.getPerson(id)?.archived ?? null) !== null;

/** The person each of `names` names (`narrow`ed to an account there, if given), or a refusal naming every one that names no one person. */
const everyoneNamed = (friendMap: FriendMap, names: readonly string[], narrow?: Parameters<typeof lookupPerson>[2]): Effect.Effect<number[], ToolRefused> =>
  Effect.suspend(() => {
    const lookups = names.map((name) => ({ name, lookup: lookupPerson(friendMap.structure, name, narrow) }));
    const missing = lookups.flatMap(({ name, lookup }) => (lookup.found === null ? [unresolved(name, lookup)] : []));
    if (missing.length > 0) {
      return Effect.fail(new ToolRefused({
        message: `nothing logged: ${missing.join(". ")}. Name each by number (#12) from friend_map_people; for a name that names no one, ask the owner whether it is someone already here under another name or someone new to add (friend_map_person_add, only on his word), and for several, which one.`,
      }));
    }
    return Effect.succeed(lookups.map(({ lookup }) => lookup.found!.id));
  });

/**
 * A hangout's length as addCatchUp takes it (catchUps.ts checks the rest): a trip from `until`, `end` and `private`
 * (its hours worked out from them), else `hours`, else the hours to `end` (the next day when not after the start), else
 * an hour, as `catch-up add` defaults. Throws the archive's InvalidInputError for what was given wrong.
 */
function hangoutLength(input: { day: string; time?: string; hours?: number; end?: string; until?: string; private?: string }): { hours: number; trip: Trip | null } {
  if (input.until !== undefined) {
    if (input.end === undefined || input.hours !== undefined) throw new InvalidInputError("a trip takes until and end (when it ended on that day), and works its hours out from them: give no hours");
    const window = input.private === undefined ? null : /^\s*(\d{1,2}:\d{2})\s*-\s*(\d{1,2}:\d{2})\s*$/.exec(input.private);
    if (input.private !== undefined && !window) throw new InvalidInputError("private is a window of each day, such as 00:00-10:00");
    return { hours: 1, trip: { lastDay: input.until, endTime: input.end, privateFrom: window?.[1] ?? PRIVATE_FROM, privateTo: window?.[2] ?? PRIVATE_TO } };
  }
  if (input.private !== undefined) throw new InvalidInputError("private is a trip's: give until and end too");
  if (input.end === undefined) return { hours: input.hours ?? 1, trip: null };
  if (input.hours !== undefined) throw new InvalidInputError("give how long the hangout lasted or when it ended, one of the two");
  return { hours: Math.round((callMinutes(input.day, input.time ?? "", { end: input.end }, "hangout") / 60) * 100) / 100, trip: null };
}

/** `work`, a People edit that throws the archive's errors for what was asked wrong, with those as refusals the agent is told. */
const refusing = <T>(work: () => T): Effect.Effect<T, ToolRefused> =>
  Effect.suspend(() => {
    try {
      return Effect.succeed(work());
    } catch (error) {
      if (error instanceof InvalidInputError || error instanceof NotFoundError) return Effect.fail(new ToolRefused({ message: error.message }));
      throw error;
    }
  });

/** Friend map's tools, over the friend map the module's routes are given. */
export function friendMapAgents(context: ModuleStore & ModuleLive): ModuleAgents {
  const friendMap = friendMapOf(context);
  return {
    about:
      "The owner's people: everyone he has messaged or called on any platform, by name, with their accounts and tags, and the calls and hangouts he has had with them. Identify first, then write: to log a call, (1) find each person with friend_map_people (with the call's `platform`) and take their number; (2) check the account the call goes on (their `callAccount` there); (3) only then log it by number. When a name finds no one, finds several, or someone has no account on the call's app, stop and ask the owner (\"I can't find Ada: add them?\", \"Ada has no Discord account: add one?\", or whether it was someone else) rather than guess; add someone new (friend_map_person_add) or their account (friend_map_account_add) only on his word, then log. A write never lands on someone unidentified or on no account: it is refused.",
    tools: [
      defineTool({
        name: "friend_map_people",
        title: "Who a name names",
        description:
          "Looks a person up by a name as the owner says it (a name, an alias, an account's name or handle; case and accents aside), or by number (#12). Answers the person when the name names one (its whole name, alias or account name, one person on the map), else the candidates; each with their names, tags, whether archived, their accounts (number, platform, display name, whether it carries calls, how many messages, the last one's day) and their calls in all, and `callAccount`: the account a call with them on `platform` goes on (their usual one when no platform is given), or null with `noCallAccount` saying why, when they have none there and a call with them would be refused; and his `note` for them and his `drafts` to them (messages he is writing them), his own words. Never a message of their chats (friend_map_messages lists those by their facts). Their hangouts and calls with his notes on them are friend_map_catch_ups'. Give `platform` (the call's app) to prefer someone with an account there and to see their account on it. The first step before logging a call: log by the number it answers.",
        access: "facts",
        input: { name: Schema.String.check(Schema.isMinLength(1)), platform: Schema.optionalKey(Platform) },
        run: ({ name, platform }) =>
          refusing(() => {
            const app = callApp(platform);
            const lookup = lookupPerson(friendMap.structure, name, accountOn(platform));
            return {
              name,
              found: lookup.found?.id ?? null,
              ...(lookup.found === null ? { why: lookup.why } : {}),
              people: (lookup.found ? [lookup.found] : lookup.candidates).map((p) => personFacts(friendMap, p, app)),
            };
          }),
      }),
      defineTool({
        name: "friend_map_call_add",
        title: "Log a call",
        description:
          "Logs a call the owner had, as he logs one himself, after you have found everyone on it with friend_map_people: with one or more people (their numbers from friend_map_people, #12; a name as he says it works only when it names one person), on a `day`, its start as start_here's \"Times on anything you log\" says (`time`, `untimed`, `told`: never ask him for a start he did not give; with no time given it ended at his message's arrival, so it began its length before), how long it lasted (`minutes`: 25 or \"1:30\") or, from a start he gave, when it ended (`end`: \"01:08\", the next day when not after the start, or \"2026-11-12 01:08\"), on a `platform` (discord, whatsapp, phone, ...) or on `accounts` by number; else on the account each is usually called on. Each is always logged on an account of theirs: someone with no account on the `platform` (or none that carries calls) is refused by name, and nothing is logged; ask the owner which account it was, or whether it was someone else or another app. `involvement` says how involved anyone was, when less than wholly (\"Ada was 10\"). Logs nothing unless every name names one person, and answers who it might be when one does not. Answers the logged call's facts and the changeset that undoes it.",
        access: "write",
        input: {
          people: Schema.Array(Schema.String.check(Schema.isMinLength(1))).check(Schema.isMinLength(1)).annotate({ description: "Who was on the call, each a person number from friend_map_people (#12), or a name as the owner says it that names one person; never the owner." }),
          day: Day,
          time: Schema.optionalKey(Time),
          ...entryTimeFields,
          minutes: Schema.optionalKey(Schema.Union([Schema.Number, Schema.String]).annotate({ description: "How long it lasted: whole minutes (196), or hours and minutes (\"3:16\"). Give this or end." })),
          end: Schema.optionalKey(Schema.String.annotate({ description: "When it ended: \"01:08\" (the next day when not after the start) or \"2026-11-12 01:08\". Give this or minutes." })),
          platform: Schema.optionalKey(Platform),
          accounts: Schema.optionalKey(Schema.Array(Schema.Number).annotate({ description: "Accounts it was on, by number (friend_map_people's), one per person at most." })),
          note: Schema.optionalKey(Schema.String.annotate({ description: "The owner's note on the call, his words, if he gave one." })),
          others: Schema.optionalKey(Schema.Number.annotate({ description: "How many more were on it whom he did not name." })),
          involvement: Schema.optionalKey(Involvement),
          why: Schema.optionalKey(Schema.String.annotate({ description: "The owner's own words asking for it, kept with the change." })),
        },
        scope: (input, at) => ({ op: "call_add", ...scopeOf(input, at, (place) => callMinutes(place.day, place.time ?? "00:00", input) * 60_000), people: input.people.length, ...(input.platform === undefined ? {} : { platform: input.platform }) }),
        run: (input, call) =>
          Effect.gen(function* () {
            const personIds = yield* everyoneNamed(friendMap, input.people, accountOn(input.platform));
            const { people } = friendMap;
            const now = yield* Clock.currentTimeMillis;
            const added = yield* refusing(() => {
              const told = placed(input, now);
              // A call with no time is kept at its date's midnight, on its day alone (told.ts); one at the arrival's time
              // ended then, so it began its length before (entryTime.ts's endingAt; an end needs a start he stated).
              const minutes = callMinutes(told.day, told.time ?? "00:00", input);
              const place = endingAt(told, minutes * 60_000);
              const start = place.time ?? "00:00";
              const involvement = involvementNamed(input.people, personIds, input.involvement);
              const everyone = callPeopleOn(friendMap.db, people, personIds, { accounts: input.accounts, platform: input.platform, involvement });
              const description = `${call.agent}, at the agents' door${input.why ? `: ${input.why}` : ""}`;
              return friendMap.changes.record({ surface: "cli", action: "call add", description }, () => ({
                id: people.addCall(
                  { people: everyone, day: place.day, time: start, minutes, note: input.note ?? "", others: input.others ?? 0 },
                  { basis: place.basis, source: place.timeSource, at: place.toldAt, untimed: place.time === null },
                ),
                place,
              }));
            });
            const { id, place } = added.value;
            const logged = people.manualCalls.loggedCall(id);
            const end = logged.at + logged.durationSeconds * 1000;
            return {
              logged: {
                call: id,
                ...(place.time === null
                  ? { day: place.day, time: null }
                  : { start: `${dayKey(logged.at)} ${timeOfDay(logged.at)}`, end: `${dayKey(end)} ${timeOfDay(end)}` }),
                timeBasis: place.basis,
                ...(place.timeSource === null || place.time === null ? {} : { timeSource: place.timeSource }),
                told: `${dayKey(place.toldAt)} ${timeOfDay(place.toldAt)}`,
                minutes: logged.durationSeconds / 60,
                length: callDuration(logged.durationSeconds),
                people: logged.people.map((p) => ({ person: p.person.id, name: p.person.name, archived: isArchived(friendMap, p.person.id), on: callPlatformName(p.platform), account: p.accountId, involvement: p.involvement })),
                others: people.manualCalls.get(id).others,
                note: logged.note !== "",
              },
              changeset: added.changeset,
              undo: added.changeset === null ? null : `npm run archive -- changes undo ${added.changeset}, or Undo on it in friend map's Changes`,
            };
          }),
      }),
      defineTool({
        name: "friend_map_hangout_add",
        title: "Log a hangout",
        description:
          "Logs a hangout (time in person) the owner had, as `npm run archive -- catch-up add` logs one: with one or more people (names as he says them, or numbers from friend_map_people), on a `day` (today or before), its start as start_here's \"Times on anything you log\" says (`time`, `untimed`, `told`; with no time given it ended at his message's arrival, so it began its hours before), for `hours` (2.5) or until an `end` (\"18:00\", the next day when not after the start, or \"2026-11-12 01:00\"; needs a `time` he gave); `others` is how many more were there whom he did not name (\"Ada plus four\": others 4); `involvement` how involved anyone was, when less than wholly. A trip over several days takes `until` (its last day) and `end` (when it ended that day), and optionally `private` (each day's hours apart, \"00:00-10:00\"); its hours are worked out from those. Logs nothing unless every name names one person, and answers who it might be when one does not. Answers the logged hangout's facts and the changeset that undoes it.",
        access: "write",
        input: {
          people: Schema.Array(Schema.String.check(Schema.isMinLength(1))).check(Schema.isMinLength(1)).annotate({ description: "Who he was with, each a name as the owner says it or a person number (#12); never the owner." }),
          day: Schema.String.check(Schema.isPattern(/^\d{4}-\d{2}-\d{2}$/)).annotate({ description: "The day it started, YYYY-MM-DD, the archive's day in its time zone (06:00 to 06:00: one in the small hours is the evening before's); today or before." }),
          time: Schema.optionalKey(Time),
          ...entryTimeFields,
          hours: Schema.optionalKey(Schema.Number.annotate({ description: "How long it lasted, in hours (2.25). Give this or end; 1 when neither (not with a trip)." })),
          end: Schema.optionalKey(Schema.String.annotate({ description: "When it ended: \"18:00\" (the next day when not after the start) or \"2026-11-12 01:00\"; with `until`, the time it ended on that day. Needs a time he gave." })),
          until: Schema.optionalKey(Schema.String.check(Schema.isPattern(/^\d{4}-\d{2}-\d{2}$/)).annotate({ description: "A trip's last day, YYYY-MM-DD, after `day`; with `end` and `time`." })),
          private: Schema.optionalKey(Schema.String.annotate({ description: "A trip's private window of each day, not counted as time together (\"00:00-10:00\", the default)." })),
          others: Schema.optionalKey(Schema.Number.annotate({ description: "How many more were there whom he did not name." })),
          involvement: Schema.optionalKey(Involvement),
          note: Schema.optionalKey(Schema.String.annotate({ description: "The owner's note on it, his words, if he gave one." })),
          why: Schema.optionalKey(Schema.String.annotate({ description: "The owner's own words asking for it, kept with the change." })),
        },
        scope: (input, at) => ({ op: "hangout_add", ...scopeOf(input, at, (place) => hangoutLength({ ...input, day: place.day, time: place.time ?? undefined }).hours * 3_600_000), people: input.people.length, ...(input.until === undefined ? {} : { until: input.until }) }),
        run: (input, call) =>
          Effect.gen(function* () {
            const personIds = yield* everyoneNamed(friendMap, input.people);
            const { people } = friendMap;
            const now = yield* Clock.currentTimeMillis;
            const added = yield* refusing(() => {
              const told = placed(input, now);
              const description = `${call.agent}, at the agents' door${input.why ? `: ${input.why}` : ""}`;
              const involvement = Object.fromEntries(involvementNamed(input.people, personIds, input.involvement));
              const length = hangoutLength({ ...input, day: told.day, time: told.time ?? undefined });
              // One at the arrival's time ended then, so it began its hours before (entryTime.ts's endingAt).
              const place = endingAt(told, length.hours * 3_600_000);
              const catchUp = { day: place.day, time: place.time, ...length, note: input.note ?? "", personIds, others: input.others ?? 0, involvement };
              return friendMap.changes.record({ surface: "cli", action: "catch-up add", description }, () => ({
                id: people.addCatchUp(catchUp, { basis: place.basis, source: place.timeSource, at: place.toldAt }),
                place,
              }));
            });
            const { id, place } = added.value;
            const logged = people.catchUps.get(id);
            return {
              logged: {
                hangout: logged.id,
                day: calendarDayAt(logged.day, logged.time),
                time: logged.time,
                timeBasis: logged.time === null ? null : place.basis,
                ...(logged.time === null || place.timeSource === null ? {} : { timeSource: place.timeSource }),
                told: `${dayKey(place.toldAt)} ${timeOfDay(place.toldAt)}`,
                hours: logged.hours,
                ...(logged.trip === null ? {} : { trip: logged.trip }),
                people: logged.people.map((p) => ({ person: p.id, name: p.name, archived: isArchived(friendMap, p.id), involvement: p.involvement })),
                others: logged.others,
                note: logged.note !== "",
              },
              changeset: added.changeset,
              undo: added.changeset === null ? null : `npm run archive -- changes undo ${added.changeset}, or Undo on it in friend map's Changes`,
            };
          }),
      }),
      defineTool({
        name: "friend_map_person_add",
        title: "Add someone new",
        description:
          "Adds someone the owner knows offline, with no accounts yet, as `npm run archive -- person new` does: so a call or hangout with someone new can be logged next (by the number this answers). Look them up with friend_map_people first: it refuses, naming them, when someone already has that name or alias, unless `anyway` (a second person who shares the name). Optionally their `location` (one value: \"Brisbane\", \"Paris, France\") and `tags`. Answers the new person's number and the changeset that undoes it.",
        access: "write",
        input: {
          name: Schema.String.check(Schema.isMinLength(1)).annotate({ description: "Their name as the owner says it, whole (\"Ada Example\")." }),
          location: Schema.optionalKey(Schema.String.annotate({ description: "Where they are, as far as the owner knows: an Australian city or state, a country, or \"City, Country\"." })),
          tags: Schema.optionalKey(Schema.Array(Schema.String.check(Schema.isMinLength(1))).annotate({ description: "Tags the owner named for them." })),
          note: Schema.optionalKey(Schema.String.annotate({ description: "The owner's note on them, his words, if he gave one." })),
          anyway: Schema.optionalKey(Schema.Boolean.annotate({ description: "Add them although someone already has that name or alias: only when the owner says it is someone else." })),
          why: Schema.optionalKey(Schema.String.annotate({ description: "The owner's own words asking for it, kept with the change." })),
        },
        scope: ({ location, tags }) => ({ op: "person_new", ...(location === undefined ? {} : { location: true }), tags: tags?.length ?? 0 }),
        run: (input, call) =>
          Effect.gen(function* () {
            const { people, structure } = friendMap;
            const already = input.anyway ? [] : people.sameNamed(input.name);
            if (already.length > 0) {
              const named = already.flatMap((id) => structure.getPerson(id) ?? []).map((p) => `#${p.id} ${p.name}`);
              return yield* new ToolRefused({ message: `nobody added: someone already has the name or alias "${input.name}" (${named.join("; ")}). Log with them by number, or add with anyway when the owner says this is someone else.` });
            }
            const added = yield* refusing(() => {
              const description = `${call.agent}, at the agents' door${input.why ? `: ${input.why}` : ""}`;
              return friendMap.changes.record({ surface: "cli", action: "person new", description }, () =>
                people.add({ name: input.name, location: input.location, tags: input.tags, note: input.note }),
              );
            });
            const person = structure.getPerson(added.value)!;
            return {
              added: { person: person.id, name: person.name, location: person.location ?? null, tags: person.tags, note: input.note !== undefined && input.note.trim() !== "" },
              changeset: added.changeset,
              undo: added.changeset === null ? null : `npm run archive -- changes undo ${added.changeset}, or Undo on it in friend map's Changes`,
            };
          }),
      }),
      defineTool({
        name: "friend_map_account_add",
        title: "Add someone's account",
        description:
          "Adds an account no import has brought yet to someone already here, as `npm run archive -- person account-add` does: only when the owner says so (\"yes, add Ada's Discord\"), after friend_map_call_add or friend_map_people said they have no account on that platform. The person by number (friend_map_people's), the `platform` (phone, facetime, whatsapp, messenger, instagram, signal, telegram, wechat or discord) and the account's `handle` as the owner gives it (a phone number, an email or a username). Refused, naming whose it is, when that account is here already (on someone else, it may be the same person under two records: ask the owner). Answers the account's number, so the call is logged next on it, and the changeset that undoes it.",
        access: "write",
        input: {
          person: Schema.Number.annotate({ description: "The person's number, from friend_map_people." }),
          platform: Platform,
          handle: Schema.String.check(Schema.isMinLength(1)).annotate({ description: "The account as the owner gives it: a phone number (+61 491 570 006), an email or a username." }),
          why: Schema.optionalKey(Schema.String.annotate({ description: "The owner's own words asking for it, kept with the change." })),
        },
        scope: ({ person, platform }) => ({ op: "account_add", person, platform }),
        run: (input, call) =>
          Effect.gen(function* () {
            const { people, structure } = friendMap;
            const added = yield* refusing(() => {
              const description = `${call.agent}, at the agents' door${input.why ? `: ${input.why}` : ""}`;
              return friendMap.changes.record({ surface: "cli", action: "person account-add", description }, () =>
                addAccount(friendMap.db, people, { personId: input.person, platform: input.platform, handle: input.handle }),
              );
            });
            const person = structure.getPerson(input.person)!;
            const account = person.accounts.find((a) => a.id === added.value)!;
            return {
              added: { account: account.id, platform: account.platform, handle: account.handle, person: person.id, name: person.name },
              changeset: added.changeset,
              undo: added.changeset === null ? null : `npm run archive -- changes undo ${added.changeset}, or Undo on it in friend map's Changes`,
            };
          }),
      }),
      defineTool({
        name: "friend_map_catch_ups",
        title: "Hangouts and calls, with his notes",
        description:
          "The owner's hangouts (catch-ups: time in person), latest first, with one `person` (by number, friend_map_people's) or anyone's over some days (`from` and `to`, YYYY-MM-DD, each whole, the archive's days, 06:00 to 06:00, as friend_map_hangout_add takes one: one begun at 00:30 is the evening before's, and answered so; with no person, the last 30 days to today unless given): each one's number, day, start (null when not said), hours, the trip it was over several days, who was there (number, name and how involved, 100 unless less) and how many more unnamed, and his `note` on it, his own words. With a person, their calls too, latest first: each one's day, start, minutes, app, whether it was answered, whether he logged it himself, and his `note` on it. At most `limit` of each (50 unless said), with how many more there were.",
        access: "facts",
        input: {
          person: Schema.optionalKey(Schema.Number.annotate({ description: "The person's number, from friend_map_people." })),
          from: Schema.optionalKey(DayOf("The first day, YYYY-MM-DD.")),
          to: Schema.optionalKey(DayOf("The last day, YYYY-MM-DD; today unless given.")),
          limit: Schema.optionalKey(Schema.Number.annotate({ description: `How many hangouts, and how many calls, at most (${CATCH_UPS_SHOWN} unless said; ${MOST_CATCH_UPS} at most).` })),
        },
        run: ({ person, from, to, limit }) =>
          Effect.gen(function* () {
            // Its days are the archive's (06:00 to 06:00), as friend_map_hangout_add takes one: a hangout begun at 00:30
            // is the evening before's, and is answered so.
            const today = calendarDayOf(yield* Clock.currentTimeMillis);
            const last = to ?? (person === undefined || from !== undefined ? today : undefined);
            const first = from ?? (person === undefined ? addDays(last!, -29) : undefined);
            return yield* refusing(() => {
              if (first !== undefined && last !== undefined && last < first) throw new InvalidInputError("to is before from");
              const found = person === undefined ? null : friendMap.structure.getPerson(person);
              if (person !== undefined && !found) throw new NotFoundError(`no person ${person}: find them with friend_map_people`);
              const most = Math.max(1, Math.min(Math.floor(limit ?? CATCH_UPS_SHOWN), MOST_CATCH_UPS));
              const inRange = (day: string) => (first === undefined || day >= first) && (last === undefined || day <= last);
              // The store keeps a start's date: the small hours ending `last` are the next date's.
              const hangouts = friendMap.people.catchUps
                .list({ ...(person === undefined ? {} : { personId: person }), ...(first === undefined ? {} : { from: first }), ...(last === undefined ? {} : { to: addDays(last, 1) }) })
                .filter((h) => {
                  const begun = calendarDayAt(h.day, h.time);
                  return (last === undefined || begun <= last) && (first === undefined || (h.trip?.lastDay ?? begun) >= first);
                });
              // An untimed call is kept at its date's midnight, which is that date's.
              const callDay = (c: { at: number; untimed?: boolean }) => (c.untimed ? dayKey(c.at) : calendarDayOf(c.at));
              const calls = person === undefined ? [] : callsOf(friendMap.db, person).filter((c) => inRange(callDay(c)));
              return {
                ...(found ? { person: found.id, name: found.name } : {}),
                from: first ?? null,
                to: last ?? null,
                hangouts: hangouts.slice(0, most).map((h) => ({
                  hangout: h.id,
                  day: calendarDayAt(h.day, h.time),
                  time: h.time,
                  hours: h.hours,
                  trip: h.trip === null ? null : { lastDay: h.trip.lastDay, end: h.trip.endTime },
                  people: h.people.map((p) => ({ person: p.id, name: p.name, involvement: p.involvement })),
                  others: h.others,
                  note: h.note,
                })),
                ...(hangouts.length > most ? { moreHangouts: hangouts.length - most } : {}),
                ...(found
                  ? {
                      calls: calls.slice(0, most).map((c) => ({
                        day: callDay(c),
                        time: c.untimed ? null : timeOfDay(c.at),
                        minutes: Math.round(c.durationSeconds / 60),
                        platform: c.platform,
                        answered: c.answered,
                        logged: c.manual,
                        note: c.note,
                      })),
                      ...(calls.length > most ? { moreCalls: calls.length - most } : {}),
                    }
                  : {}),
              };
            });
          }),
      }),
      defineTool({
        name: "friend_map_messages",
        title: "The facts of someone's messages",
        description:
          "The facts of the messages between the owner and one person over some days, oldest first: each message's number, app, chat, sender, time, type, how many characters its text has, the kinds of file it carries and who reacted (each reaction's account and its name). Facts only: never a word of a message, an emoji or a file. His chats are the sensitive tier: use this to see what there is before any read, and to list to the owner the fewest exact messages you need and why; what he names outright or approves is read with friend_map_messages_content, by number. The person by number (friend_map_people's); `from` and `to` as days (YYYY-MM-DD, each the archive's calendar day, 06:00 to 06:00; `to` is `from` unless given); `more` says there were more than `limit`.",
        access: "facts",
        input: {
          person: Schema.Number.annotate({ description: "The person's number, from friend_map_people." }),
          from: DayOf("The first day, YYYY-MM-DD."),
          to: Schema.optionalKey(DayOf("The last day, YYYY-MM-DD; the first day unless given.")),
          limit: Schema.optionalKey(Schema.Number.annotate({ description: `How many at most (${MOST_FACTS} unless less).` })),
        },
        scope: ({ person, from, to }) => ({ op: "friend_map_messages", person, from, to: to ?? from }),
        run: ({ person, from, to, limit }) =>
          refusing(() => {
            const found = friendMap.structure.getPerson(person);
            if (!found) throw new NotFoundError(`no person ${person}: find them with friend_map_people`);
            const last = to ?? from;
            if (last < from) throw new InvalidInputError("to is before from");
            const { messages, more } = messageFacts(friendMap.db, person, calendarDayStart(from), calendarDayStart(addDays(last, 1)), limit);
            return { person, name: found.name, archived: found.archived, from, to: last, messages, more };
          }),
      }),
      defineTool({
        name: "friend_map_messages_content",
        title: "Read the messages he approved",
        description:
          "Reads exactly the messages the owner named outright or approved, by number (friend_map_messages lists them): each one's text, sender, time, chat and the kinds of its files; and, for each reaction he approved (`reactions`, by message and the account that reacted, as friend_map_messages lists them), only its emoji. Nothing more, and nothing at all when any number names nothing in the archive. This is his private chat with someone else, the sensitive tier: call it only for what he named (one chat over some days) or approved from your list of facts, give his own words as `why`, and keep what you read to your answer to him: never a note, a log, your memory or a prompt to another agent. Every call is kept in the archive's trail of content reads with your name, the numbers and his words.",
        access: "content",
        input: {
          messages: Schema.Array(Schema.Number).check(Schema.isMaxLength(MOST_FACTS)).annotate({ description: "The numbers of the messages he named or approved." }),
          reactions: Schema.optionalKey(
            Schema.Array(Schema.Struct({ message: Schema.Number, account: Schema.Number })).check(Schema.isMaxLength(MOST_FACTS)).annotate({ description: "The reactions he approved, each by its message's number and the reacting account's, as friend_map_messages lists them." }),
          ),
        },
        scope: ({ messages, reactions }) => ({
          messages: [...new Set(messages)].sort((a, b) => a - b).join(","),
          ...(reactions === undefined || reactions.length === 0 ? {} : { reactions: reactions.map((r) => `${r.message}:${r.account}`).join(",") }),
        }),
        run: ({ messages, reactions }) =>
          refusing(() => {
            const request = { messages: [...messages], reactions: (reactions ?? []).map((r) => ({ message: r.message, account: r.account })) };
            if (request.messages.length + request.reactions.length === 0) throw new InvalidInputError("nothing read: give the numbers of the messages he approved, or the reactions he approved");
            const numbers = [...request.messages, ...request.reactions.flatMap((r) => [r.message, r.account])];
            if (numbers.some((n) => !Number.isSafeInteger(n) || n < 1)) throw new InvalidInputError("nothing read: a message's or an account's number is a whole number, as friend_map_messages lists it");
            const missing = missingFrom(friendMap.db, request);
            if (missing.length > 0) throw new InvalidInputError(`nothing read: ${missing.join(", ")} ${missing.length === 1 ? "is" : "are"} not in the archive`);
            const read = readApproved(friendMap.db, request);
            return {
              messages: read.messages.map(({ sentAt, attachments, ...message }) => ({ ...message, at: `${dayKey(sentAt)} ${timeOfDay(sentAt)}`, files: attachments })),
              ...(read.reactions.length === 0 ? {} : { reactions: read.reactions }),
            };
          }),
      }),
    ],
  };
}
