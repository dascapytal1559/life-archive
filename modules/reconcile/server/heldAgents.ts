// His holding list's tools at the archive's MCP door (docs/agents.md), beside the day reconcile's own (agents.ts):
//
//   reconcile_hold         write  keeps a detail he told of his day, in his words, until the event it is about holds it
//   reconcile_held         facts  what is on the list, and what left it for an event of a day
//   reconcile_held_change  write  his change to a detail, or his word on which event it is about
//   reconcile_held_remove  write  takes a detail off for good
//
// Each write carries the asker's own id for it and is made once, however often it is asked (heldStore.ts). Each is made at
// once, whatever run is under way: a run places only an item still as it read it. The call log keeps an item's number and
// day, never his words. A detail's time follows the archive's one rule (the SDK's placeEntry), as anything he logs does.

import {
  AiService, calendarDayAt, calendarDayOf, Clock, defineTool, Effect, entryTimeFields, InvalidInputError, isDay, isoAt, Option, placeEntry, Schema, statedTime, timeOfDay, ToolRefused, type AgentTool, type Ai, type ModuleCalendar,
} from "life-archive/sdk/server.ts";
import type { EntryKey } from "life-archive/sdk/wire.ts";
import { LogbookEntries } from "../services.ts";
import type { ReconcileHere } from "./here.ts";
import { HeldRefused, type HeldItem, type HeldSaid, type HeldStore } from "./heldStore.ts";
import { READER } from "./logged.ts";
import { eventNow } from "./shown.ts";

const RequestId = Schema.String.check(Schema.isMinLength(1)).annotate({
  description: "Your own id for this change (his message's id, with a suffix for each detail when it holds several). A call you are not sure went through is made again with the same id and the same fields: it is made once.",
});
const ItemNumber = Schema.Number.annotate({ description: "The item's number, as reconcile_hold or reconcile_held answers it." });
const Words = (what: string) => Schema.String.check(Schema.isPattern(/\S/)).annotate({ description: what });
const About = Schema.String.annotate({ description: 'The event it is about, as he named it ("the dentist"), when he named one; left out when he did not. Never your own guess.' });
const Time = statedTime(/^([01]?\d|2[0-3]):[0-5]\d$/, "When the detail happened");
const Entry = Schema.Struct({
  module: Schema.String.check(Schema.isMinLength(1)),
  origin: Schema.String.check(Schema.isMinLength(1)),
  native_id: Schema.String.check(Schema.isMinLength(1)),
}).annotate({ description: "An entry of the calendar by its key, exactly as calendar_day gives it for the row (its `entry`: module, origin and native_id)." });

/** What a detail's time is placed from, as a tool takes it. */
interface Told { readonly day: string; readonly time?: string | undefined; readonly untimed?: boolean | undefined; readonly told?: string | undefined }

/** The day, the time and how it is known of a detail told of `input`, by the archive's one rule. Throws HeldRefused for a day still to come. */
function placedAt({ day, time, untimed, told }: Told, now: number): Pick<HeldSaid, "day" | "time" | "timeBasis" | "toldAt"> {
  if (!isDay(day)) throw new HeldRefused(`${day} is not a day, YYYY-MM-DD`);
  if (day > calendarDayOf(now)) throw new HeldRefused(`${day} is still to come: the list holds what happened; something planned goes on his calendar`);
  const placed = placeEntry({ day, ...(time === undefined ? {} : { time: time === "" ? time : time.padStart(5, "0") }), ...(untimed === undefined ? {} : { untimed }), ...(told === undefined ? {} : { told }) }, now);
  return { day: calendarDayAt(placed.day, placed.time), time: placed.time, timeBasis: placed.basis === "data_recorded" ? null : placed.basis, toldAt: Math.floor(placed.toldAt / 1000) * 1000 };
}

/** `work`, what it refuses said to the agent. */
const refusing = <T>(work: () => T): Effect.Effect<T, ToolRefused> =>
  Effect.suspend(() => {
    try {
      return Effect.succeed(work());
    } catch (error) {
      if (error instanceof HeldRefused || error instanceof InvalidInputError) return Effect.fail(new ToolRefused({ message: error.message }));
      throw error;
    }
  });

/**
 * The event `was` was made into, taken out of the logbook again now that the item is another event's or gone: while nobody
 * has changed it and no other detail is with it. Answers what became of it, or null for an item that made none.
 */
const unmade = (held: HeldStore, was: HeldItem | null): Effect.Effect<"erased" | "kept" | "gone" | null> =>
  Effect.gen(function* () {
    if (was?.placed?.how !== "made") return null;
    if (held.placedOf(was.placed.entry).length > 0) return "kept" as const;
    const logbook = yield* Effect.serviceOption(LogbookEntries);
    return Option.isSome(logbook) ? yield* logbook.value.eraseUnchanged(was.placed.entry, READER) : ("kept" as const);
  });

/** An open item as a question to him, in a line: what he said and when, and what may become of it. */
export function askedOf(item: HeldItem): string {
  const on = calendarDayOf(item.toldAt);
  const of = on === item.day ? "" : ` of ${item.day}`;
  const about = item.about === "" ? "" : ` (about ${item.about})`;
  const why = item.eventGone ? "The event it was with is gone." : "No event of that day is clearly the one.";
  return `On ${on} at ${timeOfDay(item.toldAt)} he said${of}${about}: "${item.words}" ${why} Which event is it about? Or is it an event of its own, or should it come off the list?`;
}

/** The holding list's tools over the reconcile of the archive's folder (`here`, given the archive's AI). */
export function heldAgents(here: (ai: Ai) => ReconcileHere, calendar: Pick<ModuleCalendar, "rowsAt">): AgentTool<AiService>[] {
  const own = Effect.map(AiService, (ai) => here(ai));

  /** An item as an agent reads it. */
  const shown = (item: HeldItem) => ({
    item: item.id,
    words: item.words,
    ...(item.about === "" ? {} : { about: item.about }),
    day: item.day,
    ...(item.time === null ? {} : { time: item.time }),
    ...(item.timeBasis === "message_received" ? { timeTold: true } : {}),
    told: isoAt(item.toldAt),
    toldTo: item.heldBy,
    ...(item.placed === null ? { open: true, lookedAt: item.lookedAt === null ? null : isoAt(item.lookedAt) } : { open: false, event: eventShown(item.placed) }),
  });
  const eventShown = (placed: NonNullable<HeldItem["placed"]>) => {
    const now = eventNow(calendar, placed.entry);
    return { what: now.label, at: now.at === null ? null : isoAt(now.at), how: placed.how, entry: { module: placed.entry.module, origin: placed.entry.origin, native_id: placed.entry.nativeId } };
  };
  /** A write's answer: the item as it is now, or that it is off the list. */
  const answered = ({ id, item, again }: { id: number; item: HeldItem | null; again: boolean }) => ({ ...(item === null ? { item: id, off: true } : shown(item)), ...(again ? { again: true } : {}) });

  return [
    defineTool({
      name: "reconcile_hold",
      title: "Keep a detail of his day for the reconcile",
      description: [
        "Keeps a detail he told you of his day on his holding list, in his words exactly, for the day reconcile to give to the event it is about: how the appointment went, what someone said at lunch, a thing that happened with no event of its own yet.",
        "Never a symptom or how his body felt or feels (a headache, a sore knee), whatever event it came at: that is filed at once with logbook_add, kind medical_reporting, his words verbatim, and kept off his calendar.",
        "Keep it at once, without asking, one call to each detail: a meal, a hangout, a call, a workout, a habit or a plan's change still goes to its own tool straight away, and only what is left over goes here.",
        "The evening's reconcile adds each to its event, or makes the event of his words when the day has none, and takes it off the list; what it cannot place stays and reconcile_day asks him about it.",
        "Its time goes by start_here's \"Times on anything you log\" (`time`, `untimed`, `told`). Answers the item as kept, with its number (reconcile_held_remove takes it off).",
      ].join(" "),
      access: "write",
      input: {
        request_id: RequestId,
        words: Words("His words, verbatim: the part of his message that is this detail, with nothing of yours added or tidied."),
        about: Schema.optionalKey(About),
        day: Schema.optionalKey(Schema.String.annotate({ description: "The day it is of, YYYY-MM-DD, the archive's day (from one close to the next: 06:00, or where that morning's sleep closed it); his message's own day when left out." })),
        time: Schema.optionalKey(Time),
        untimed: entryTimeFields.untimed,
        told: entryTimeFields.told,
      },
      scope: (input) => ({ op: "reconcile_hold", ...(input.day === undefined ? {} : { day: input.day }), ...(input.time === undefined ? {} : { time: input.time }) }),
      run: (input, call) =>
        Effect.gen(function* () {
          const reconcile = yield* own;
          const now = yield* Clock.currentTimeMillis;
          const { request_id, ...asks } = input;
          const kept = yield* refusing(() => {
            const told = input.told === undefined ? now : Date.parse(input.told);
            const said: HeldSaid = { words: input.words.trim(), about: input.about?.trim() ?? "", ...placedAt({ day: input.day ?? calendarDayOf(Number.isNaN(told) ? now : told), time: input.time, untimed: input.untimed, told: input.told }, now) };
            return reconcile.store.held.hold({ id: request_id, asks: ["hold", asks] }, said, call.agent, now);
          });
          if (!kept.again && kept.item !== null) reconcile.heldChanged(kept.item.day);
          return answered(kept);
        }),
    }),
    defineTool({
      name: "reconcile_held",
      title: "What is on his holding list",
      description: [
        "His holding list: each detail he told of his day that no event holds yet, whatever its day, the earliest first, with its `item` number, his `words`, what it is `about` when he named it, its `day` and `time` (`timeTold` when that is only when he told it) and when a run last looked for its event (`lookedAt`, null for not yet).",
        "A symptom among them never becomes an event. An earlier try may have filed it, so look first with logbook_read, kind medical_reporting, `from` the day before the date in its `told` and `to` that date (a small-hours one may be on either), for a report with exactly its `words` as the note and the same `told`. Only when there is none, file it with logbook_add, kind medical_reporting (his `words` verbatim as its note, and its `told`), and read it back with logbook_read. Once the report is there, take it off with reconcile_held_remove.",
        "With `day`, also `placed`: the details of that day that left the list, each with the event that holds it now (`event`: what it is, when, its `entry` in the calendar, and `how`: joined to it, made of his words, or said by him).",
      ].join(" "),
      access: "facts",
      input: { day: Schema.optionalKey(Schema.String.annotate({ description: "A day, YYYY-MM-DD (the archive's day, from one close to the next: 06:00, or where that morning's sleep closed it), to see what left the list for its events too." })) },
      run: (input) =>
        Effect.gen(function* () {
          const { store } = yield* own;
          if (input.day !== undefined && !isDay(input.day)) return yield* new ToolRefused({ message: "day is a day, YYYY-MM-DD" });
          return { open: store.held.open().map(shown), ...(input.day === undefined ? {} : { day: input.day, placed: store.held.placed(input.day).map(shown) }) };
        }),
    }),
    defineTool({
      name: "reconcile_held_change",
      title: "Change a detail on his holding list",
      description: [
        "Changes a detail on his holding list at his word, by its number: give only what changes (`words`, `about`, `day`, `time`, `untimed`, `told`, as reconcile_hold takes them; an empty `about` or `time` clears it). It is looked at again by the next run.",
        "Or give `entry` alone, when he says which event it is about: it goes to that event at once. That also moves one the reconcile gave to the wrong event; an event it had made of the detail's words goes then (`made`: erased, or kept when someone has changed it since or another detail is with it). For one he says is an event of its own, log that with logbook_add and give its entry here.",
        "Answers the item as it is now, and `was`, as it was before.",
      ].join(" "),
      access: "write",
      input: {
        request_id: RequestId,
        item: ItemNumber,
        words: Schema.optionalKey(Words("The detail in his words, verbatim, in place of those it had.")),
        about: Schema.optionalKey(About),
        day: Schema.optionalKey(Schema.String.annotate({ description: "The day it is of, YYYY-MM-DD, the archive's day (from one close to the next: 06:00, or where that morning's sleep closed it)." })),
        time: Schema.optionalKey(Schema.String.check(Schema.isPattern(/^(([01]?\d|2[0-3]):[0-5]\d)?$/)).annotate({ description: "When it happened, 24-hour HH:MM, as he said it (before 06:00, the small hours ending `day`); \"\" for no time he said." })),
        untimed: entryTimeFields.untimed,
        told: entryTimeFields.told,
        entry: Schema.optionalKey(Entry),
      },
      scope: (input) => ({ op: "reconcile_held_change", item: input.item, ...(input.day === undefined ? {} : { day: input.day }), ...(input.entry === undefined ? {} : { module: input.entry.module, origin: input.entry.origin, native_id: input.entry.native_id }) }),
      run: (input) =>
        Effect.gen(function* () {
          const reconcile = yield* own;
          const { held } = reconcile.store;
          const now = yield* Clock.currentTimeMillis;
          const { request_id, entry, ...asks } = input;
          const changes = Object.keys(asks).filter((key) => key !== "item");
          if ((entry === undefined) === (changes.length === 0)) return yield* new ToolRefused({ message: "give what changes, or `entry` alone for the event it is about" });
          const was = held.at(input.item);
          const before = was === null ? null : shown(was);
          if (entry !== undefined) {
            const key: EntryKey = { module: entry.module, origin: entry.origin, nativeId: entry.native_id };
            const kept = yield* refusing(() => {
              if (calendar.rowsAt([{ ...key }]).length === 0) throw new HeldRefused("no event of the calendar has that entry: give it as calendar_day does");
              return held.say({ id: request_id, asks: ["say", input.item, key] }, input.item, key, now);
            });
            const made = kept.again ? null : yield* unmade(held, was);
            return { ...answered(kept), ...(kept.again ? {} : { was: before }), ...(made === null ? {} : { made }) };
          }
          const kept = yield* refusing(() =>
            held.change({ id: request_id, asks: ["change", asks] }, input.item, () => {
              const item = was!;
              const moved = input.day !== undefined || input.time !== undefined || input.untimed !== undefined || input.told !== undefined;
              // What he does not change of its time stays: a time he stated, or that it has none.
              const time = input.time ?? (item.timeBasis === "user_stated" && input.untimed !== true ? item.time! : undefined);
              const untimed = input.untimed ?? (item.time === null && input.time === undefined);
              return {
                words: input.words?.trim() ?? item.words, about: input.about?.trim() ?? item.about,
                ...(moved ? placedAt({ day: input.day ?? item.day, time, untimed, told: input.told ?? isoAt(item.toldAt) }, now) : { day: item.day, time: item.time, timeBasis: item.timeBasis, toldAt: item.toldAt }),
              };
            }, now));
          if (!kept.again && kept.item !== null) reconcile.heldChanged(kept.item.day);
          return { ...answered(kept), ...(kept.again ? {} : { was: before }) };
        }),
    }),
    defineTool({
      name: "reconcile_held_remove",
      title: "Take a detail off his holding list",
      description:
        "Takes a detail off his holding list for good, at his word, or once a symptom among them is filed as a medical report (logbook_add, kind medical_reporting) and read back the same, by its number: his words are erased, not kept anywhere. One an event holds already goes from that event's sources; an event the reconcile had made of it goes too (`made`: erased, or kept when someone has changed it since or another detail is with it: logbook_remove takes it out then).",
      access: "write",
      input: { request_id: RequestId, item: ItemNumber },
      scope: (input) => ({ op: "reconcile_held_remove", item: input.item }),
      run: (input) =>
        Effect.gen(function* () {
          const { held } = (yield* own).store;
          const now = yield* Clock.currentTimeMillis;
          const was = held.at(input.item);
          const gone = yield* refusing(() => held.remove({ id: input.request_id, asks: ["remove", input.item] }, input.item, now));
          const made = gone.again ? null : yield* unmade(held, was);
          return { ...answered(gone), ...(made === null ? {} : { made }) };
        }),
    }),
  ];
}

/** What of his holding list waits for his answer, for reconcile_day: each open item of the days to `last` a run looked at, as a question, and how many are still to be looked at. */
export function heldAsked(held: HeldStore, last: string): { asks: Array<{ item: number; day: string; question: string }>; waiting: number } {
  const open = held.open();
  return {
    asks: open.filter((item) => item.lookedAt !== null && item.day <= last).map((item) => ({ item: item.id, day: item.day, question: askedOf(item) })),
    waiting: open.filter((item) => item.lookedAt === null).length,
  };
}
