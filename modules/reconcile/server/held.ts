// His holding list worked over for a day (the captain, 12 December 2026: "Does Albert have a holding list that I can tell
// him [...] details about events throughout the day, and then [...] process in the evening can take his holding list,
// integrate it, and clear the holding list so that it's like, clean loop"): each open item of the day given to the event it is about,
// whatever its kind, or made the event itself, from his words, where the day has none. Last in a run (run.ts), once his
// meals, walks and plans are on the calendar, so a detail joins what his photos, his journal or an agent filed and never
// makes a second of it; and on its own (runHeldDay), for a detail told after its day ran.
//
// 1. An item whose event is gone is put right first (settleGone): the words an event was made of go with it when he
//    erased it, as the rest of it did; words that had only joined it are his still, and open again. An
//    entry he keeps off the calendar now (the logbook's medical reports) is not gone: its words stay with it, shown on
//    no page (http.ts), and are its event's again if it is put back.
// 2. An entry of the day whose note is the item's very words, told at the same moment, is that item's event already (an
//    agent filed it too, or a run was stopped between the two writes): it holds the item, and nothing is asked.
// 3. The archive's AI is asked about the rest in one question (heldQuestion.ts). What it answers is read against the day
//    as it is then: an event gone meanwhile holds nothing, and a new one is made only when no event of the day has its
//    title, or is the same meal, at about its time; else it joins that one.
// 4. A new event is an entry of the logbook, titled in his words, at the item's own time as that is known, when he told
//    it kept, his whole words its note. It is his own word, so the list of meals the reconcile may log by itself
//    (words.ts's MAY_LOG) does not hold here. None is made again of words whose event he erased.
// 5. An item no event was found for stays open, kept as looked at, and is asked of him (reconcile_day). One whose question
//    failed was not looked at: it stays as it was, for the next run.
//
// Each item is placed by one write of its own, right after the write that made its event and never cut off from it
// (logged.ts's whole), so a run that stops anywhere leaves every other item open, and a run again makes nothing twice.

import { Clock, Effect, Option } from "effect";
import { calendarDateOf, dayStart, isoAt, wallClock, type ModuleCalendar } from "life-archive/sdk/server.ts";
import type { EntryKey } from "life-archive/sdk/wire.ts";
import { LogbookEntries } from "../services.ts";
import type { HeldDayRun, RunCounts } from "../wire.ts";
import type { AiFailed, DayAi } from "./ai.ts";
import type { HeldAnswer, HeldEvent } from "./heldQuestion.ts";
import type { HeldItem, HeldStore } from "./heldStore.ts";
import { READER, whole } from "./logged.ts";
import type { JournalRead } from "./read.ts";
import { rowKindWords, rowLabel, rowUntimed } from "./rows.ts";
import { keyText, sameEntry } from "./store.ts";
import { dayWindow, dishWords, mealOfLabel, mealTitle } from "./words.ts";

/** What of the list a run reads and writes: the list itself, or a dry run's, which catches the writes (dryRun.ts). */
export type RunHeld = Pick<HeldStore, "at" | "open" | "placed" | "place" | "looked" | "reopen" | "drop">;

type HeldCalendar = Pick<ModuleCalendar, "rowsAt" | "rowsBetween" | "peopleNamed">;

/** The module whose rows are his work with the agents: what he told one is never a detail of those. */
const AGENTS = "ai-usage";

/** The logbook's module, whose meals are his own. */
export const LOGBOOK = "logbook";

/** The most events a day's question lists. */
export const EVENTS_MOST = 200;

/** How far a time he stated may be from an event's for the two to be one thing. */
const SAME_TIME_MS = 60 * 60_000;

/** An event of the day, as the question lists it and as an item is given to it. */
export interface DayEvent extends HeldEvent {
  readonly entry: EntryKey;
  /** Its title alone. */
  readonly title: string;
}

/**
 * The events of `day` a detail of his may be about, the earliest first: every moment of the calendar that day, of any
 * module, but his sessions with the agents and a plan that is part of another event (that event holds it); each by its title
 * and the people in it by name.
 */
export function dayEvents(calendar: HeldCalendar, day: string): DayEvent[] {
  const { from, to } = dayWindow(day);
  const rows = calendar.rowsBetween(dayStart(day), to).filter((row) => {
    if (row.shape !== "moment" || row.module === AGENTS || typeof row.facts.partModule === "string") return false;
    return rowUntimed(row) ? row.day === day : row.at >= from || (row.atEnd !== null && row.atEnd > from);
  });
  const named = new Map<string, Record<number, string>>();
  for (const module of new Set(rows.map((row) => row.module))) {
    named.set(module, calendar.peopleNamed(module, [...new Set(rows.filter((row) => row.module === module).flatMap((row) => row.people))]));
  }
  return rows.sort((a, b) => a.at - b.at).slice(0, EVENTS_MOST).map((row) => {
    const title = rowLabel(row);
    const people = row.people.flatMap((id) => named.get(row.module)?.[id] ?? []);
    return {
      entry: { module: row.module, origin: row.origin, nativeId: row.nativeId }, title,
      label: people.length === 0 ? title : `${title} with ${people.join(", ")}`, kind: rowKindWords(row), at: rowUntimed(row) ? null : row.at,
    };
  });
}

/** The instant he stated for `item`, or null when he stated none. */
const statedAt = (item: HeldItem): number | null => (item.timeBasis === "user_stated" ? wallClock(calendarDateOf(item.day, item.time!), item.time!) : null);

const plain = (title: string): string => title.replace(/\s+/g, " ").trim().toLowerCase();

/**
 * Whether `event` is the event titled `title` that `item` would be made into: the same title, or a meal he logged that is
 * the same meal of the day (a snack aside: a day has many), and not at another time than the one he stated.
 */
function sameEvent(event: DayEvent, title: string, item: HeldItem): boolean {
  const meal = mealOfLabel(title);
  const same = plain(event.title) === plain(title) || (meal !== null && meal !== "snack" && event.entry.module === LOGBOOK && event.kind === "meal" && mealOfLabel(event.title) === meal);
  const at = statedAt(item);
  return same && (at === null || event.at === null || Math.abs(event.at - at) <= SAME_TIME_MS);
}

const capital = (words: string): string => `${words.charAt(0).toUpperCase()}${words.slice(1)}`;

/** The title of the event `answer` makes of `item`, in his words: a meal's by the meal he named and its dish; null for a meal he named neither of. */
function titleOf(answer: Extract<HeldAnswer, { make: unknown }>, item: HeldItem): string | null {
  if (answer.make !== "meal") return capital(answer.title);
  const meal = mealOfLabel(`${item.words}\n${item.about}`);
  const dish = dishWords(answer.title);
  if (meal !== null) return mealTitle(meal, mealOfLabel(dish) === null ? dish : "", true);
  return dish === "" ? null : capital(dish);
}

/** Puts right each item whose event is gone (1, above). With the logbook off, one of its entries' is left for a run when it is on: it alone says which are gone. */
const settleGone = (held: RunHeld, calendar: HeldCalendar): Effect.Effect<void> =>
  Effect.gen(function* () {
    const placed = held.placed();
    const there = new Set(calendar.rowsAt(placed.map((item) => ({ ...item.placed.entry }))).map((row) => keyText(row)));
    const logbook = yield* Effect.serviceOption(LogbookEntries);
    const erased: number[] = [];
    for (const item of placed) {
      if (there.has(keyText(item.placed.entry))) continue;
      if (item.placed.entry.module === LOGBOOK && (Option.isNone(logbook) || (yield* logbook.value.wouldErase(item.placed.entry, READER)) !== "gone")) continue;
      if (item.placed.how === "made") erased.push(item.id);
      else held.reopen(item.id);
    }
    held.drop(erased);
  });

/** What working over the list needs. */
export interface HeldWork {
  readonly day: string;
  readonly held: RunHeld;
  readonly ai: Pick<DayAi, "held">;
  readonly calendar: HeldCalendar;
  readonly journals: readonly JournalRead[];
  readonly counts: Pick<{ -readonly [K in keyof RunCounts]: RunCounts[K] }, "heldJoined" | "heldMade" | "heldAsked">;
}

/** Gives each open item of `day` its event; one it finds none for stays open, to be asked of him. Fails when the AI did not answer, every item it was asked of as it was. */
export const placeHeld = ({ day, held, ai, calendar, journals, counts }: HeldWork): Effect.Effect<void, AiFailed> =>
  Effect.gen(function* () {
    yield* settleGone(held, calendar);
    const open = held.open(day);
    if (open.length === 0) return;
    const logbook = Option.getOrNull(yield* Effect.serviceOption(LogbookEntries));
    const entries = logbook === null ? [] : yield* logbook.onDays([day], READER);
    const items: HeldItem[] = [];
    for (const item of open) {
      const filed = entries.find((entry) => entry.note === item.words && Math.floor(entry.toldAt / 1000) * 1000 === item.toldAt);
      if (filed === undefined) items.push(item);
      else if (held.place(item, filed.key, "made", yield* Clock.currentTimeMillis)) counts.heldJoined++;
    }
    if (items.length === 0) return;

    const listed = dayEvents(calendar, day);
    const answers = yield* ai.held({ day, items, events: listed, journals });
    // The day as it is now that the AI has answered, with what this makes as it goes.
    const events = dayEvents(calendar, day);
    // Where each detail went, for those about the same event as another, which go last.
    const went = new Map<number, EntryKey>();
    const last = (at: number) => (answers[at] !== null && "with" in answers[at]! ? 1 : 0);
    for (const [at, item] of [...items.entries()].sort(([a], [b]) => last(a) - last(b))) {
      const now = yield* Clock.currentTimeMillis;
      const answer = answers[at] ?? null;
      const title = answer !== null && "make" in answer ? titleOf(answer, item) : null;
      const to =
        answer === null ? null
        : "event" in answer ? (events.find((event) => sameEntry(event.entry, listed[answer.event]?.entry ?? null))?.entry ?? null)
        : "with" in answer ? (went.get(answer.with) ?? null)
        : title === null ? null
        : (events.find((event) => sameEvent(event, title, item))?.entry ?? null);
      if (to !== null) {
        went.set(at, to);
        if (held.place(item, to, "joined", now)) counts.heldJoined++;
        continue;
      }
      if (logbook !== null && answer !== null && "make" in answer && title !== null && !item.eventGone && held.at(item.id)?.changedAt === item.changedAt) {
        const made = yield* whole(Effect.gen(function* () {
          const entry = yield* logbook.add(
            { kind: answer.make, what: title, day: item.day, time: item.timeBasis === "user_stated" ? item.time : null, told: { at: isoAt(item.toldAt), isTime: item.timeBasis === "message_received" }, note: item.words },
            { by: READER, why: "he told of it, and no event of the day was it: his holding list" },
          );
          if (held.place(item, entry.key, "made", now)) {
            counts.heldMade++;
            return entry;
          }
          // Changed or taken off in the same moment: the event made of what it said goes again.
          yield* logbook.eraseUnchanged(entry.key, READER);
          return null;
          // An entry the logbook refuses (a time still to come, say) is none: he is asked.
        }).pipe(Effect.catch(() => Effect.succeed(null))));
        if (made !== null) {
          went.set(at, made.key);
          events.push({ entry: made.key, title: made.what, label: made.what, kind: made.kind, at: made.at });
          continue;
        }
      }
      if (held.looked(item, now)) counts.heldAsked++;
    }
  });

/** A run over a day's holding list alone in a line for the server's log: its counts, or why it did not finish. Never a word of his. */
export function heldRunLine(run: HeldDayRun): string {
  const said = `${run.heldJoined} joined to events, ${run.heldMade} made events, ${run.heldAsked} to ask him, ${run.calls} AI questions, ${run.seconds.toFixed(1)} s`;
  return run.error === null ? `worked over the holding list of ${run.day}: ${said}` : `the holding list of ${run.day} was not worked over (${said}): ${run.error}`;
}
