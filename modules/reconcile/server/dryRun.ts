// The day reconcile as a dry run (`npm run module -- reconcile day <D> --dry-run`): the same run (run.ts's runDay),
// its questions to the AI and every rule, with its writes caught instead of made: no logbook entry is added, retimed or
// corrected, no word on a plan is kept, no photo is attached, no source, conflict or run is kept. What it answers is
// what the run would do (wire.ts's DayPlan): each event it would file or change, with its time, how that time is known
// and where it was read, its sources and how sure it would be; the conflicts it would ask him; and what it would leave
// alone (a meal he described that no photo would join, a plan with no data). Its reads are real reads, kept in the
// trail as the reconcile's (the day's pictures, his journals, a logged meal's note).
//
// Each correction and erasure of an entry is asked of the logbook with nothing written (LogbookEntries' wouldCorrect and
// wouldErase), by the same checks a run's write passes, so one an edit of his or another agent's keeps is shown kept,
// as a run keeps it; one of an entry the run would itself add is made. An entry it would add is placed by the archive's
// one rule (the SDK's placeEntry), as the logbook places one. Each plan is read as it would stand were this reading of
// his journals kept: the plans module's own rule says which words it takes back and which of his words wins (DayPlans'
// checked, with that reading). A walk of his phone's it would confirm is caught
// before the location history is asked (WalksAndRides' confirm), and shown as one it would confirm.
//
// His holding list is read as it is and left so: each detail is shown at the event it would go to, and one no event is
// found for is among what it would ask him.
//
// For a backfill: a day at a time, or a range (http.ts), so he reads what it would file before it files it.

import { Effect, Option } from "effect";
import { addDays, calendarDayAt, InvalidInputError, placeEntry, timeOfDay, wallClock } from "life-archive/sdk/server.ts";
import type { EntryKey } from "life-archive/sdk/wire.ts";
import { DayPlans, LogbookEntries, PhotoPictures, WalksAndRides, type CheckedPlan, type JournalReading, type LoggedEntry, type PlanPart, type ToldWalk } from "../services.ts";
import type { DayPlan, EventKind, PlannedEvent } from "../wire.ts";
import { confidenceOf } from "./conflicts.ts";
import type { Described } from "./described.ts";
import type { RunHeld } from "./held.ts";
import { askedOf } from "./heldAgents.ts";
import type { HeldHow, HeldItem } from "./heldStore.ts";
import type { NewLink, RunStore } from "./meals.ts";
import { READER, runDay, type RunParts } from "./run.ts";
import { rowEventKind } from "./rows.ts";
import { conflictShown, eventNow } from "./shown.ts";
import { keyText, sameEntry, type DayRun, type Fact, type FoundConflict, type Link, type LinkHow, type Made } from "./store.ts";
import { walkEntry } from "./walks.ts";
import { dayWindow, mealTitle } from "./words.ts";

/** The origin a would-be entry's key carries, so no key of a dry run is ever taken for one the logbook holds. */
export const WOULD = "dry-run";

/** What a dry run caught. */
interface Caught {
  readonly added: LoggedEntry[];
  /** Where each entry it would add read its time (the add's timeSource), by entry. */
  readonly timeSources: Map<string, string>;
  readonly made: Made[];
  readonly links: NewLink[];
  /** The corrections it would make, by entry: a new label and note, a new time. */
  readonly corrected: Map<string, { what?: string; note?: string; at?: { day: string; time: string; timeSource: string } }>;
  /** The meals whose photos it would say match his words, and those it would move to a meal he logged (from, to). */
  readonly matched: Set<string>;
  readonly moved: Array<{ from: EntryKey; to: EntryKey }>;
  /** The entries it would erase, by their keys' text. */
  readonly erased: Map<string, EntryKey>;
  /** The reading of his journals it would keep the words on plans of; null before one. */
  planReading: JournalReading | null;
  /** The plans of the day as the run checked them last. */
  plans: readonly CheckedPlan[];
  /** The plans it would fold into a hangout he logged, the same outing. */
  parts: readonly PlanPart[];
  conflicts: readonly FoundConflict[];
  facts: readonly Fact[];
  described: readonly Described[];
  run: DayRun | null;
  /** The walks of his phone's it would confirm. */
  readonly walks: ToldWalk[];
  /** The details of his holding list it would give to an event, and those it would ask him of. */
  readonly held: Array<{ readonly item: HeldItem; readonly entry: EntryKey; readonly how: HeldHow }>;
  readonly heldAsked: HeldItem[];
}

/** His holding list, read as it is, its writes caught. An item whose event is gone is shown as it stands: what a run would do of it first is not. */
const catchingHeld = (held: RunHeld, caught: Caught): RunHeld => ({
  at: (id) => held.at(id),
  open: (day) => held.open(day),
  placed: (day) => held.placed(day),
  place: (item, entry, how) => (caught.held.push({ item, entry, how }), true),
  looked: (item) => (caught.heldAsked.push(item), true),
  reopen: () => undefined,
  drop: () => undefined,
});

/** The store, read as it is, its writes caught: a link is one it would make (not his kept out, not there already). */
function catchingStore(store: RunStore, caught: Caught): RunStore {
  // The entries it would forget it made (erased, or his now), read as not made until it would make them again.
  const forgotten = new Set<string>();
  const madeOf = (entry: EntryKey): Made | null =>
    forgotten.has(keyText(entry)) ? null : (caught.made.findLast((one) => sameEntry(one.entry, entry)) ?? store.madeOf(entry));
  // The photos it would take out of their events (moved to another day: run.ts's movedPhotos), read as out.
  const dropped = new Set<string>();
  const kept = (links: Link[]) => links.filter((link) => !dropped.has(link.uuid));
  return {
    held: catchingHeld(store.held, caught),
    linksOn: (day) => kept(store.linksOn(day)),
    linksOf: (entries) => kept(store.linksOf(entries)),
    linksOfPhotos: (uuids) => kept(store.linksOfPhotos(uuids)),
    dropPhotos: (uuids) => { for (const uuid of uuids) dropped.add(uuid); },
    // The meals made from photos alone that hold no photo now, or would hold none once those it would take out are.
    madeEmpty: () => {
      const left = new Map(store.linksOfPhotos([...dropped]).map((link) => [keyText(link.entry), link.entry]));
      const emptied = [...left.values()].flatMap((entry) => {
        const made = madeOf(entry);
        return made?.from === "photos" && kept(store.linksOf([entry])).length === 0 ? [made] : [];
      });
      return [...store.madeEmpty().filter((made) => madeOf(made.entry) !== null), ...emptied];
    },
    keptOut: (kind) => store.keptOut(kind),
    conflictsOn: (day) => store.conflictsOn(day),
    runOf: (day) => caught.run ?? store.runOf(day),
    ran: (run) => void (caught.run = { ...run, failures: 0, checkedAt: null }),
    made: (made) => {
      forgotten.delete(keyText(made.entry));
      caught.made.push(made);
    },
    isMade: (entry) => madeOf(entry) !== null,
    madeOf,
    forgetMade: (entry) => void forgotten.add(keyText(entry)),
    setHow: (entry, how) => void (how === "matched" && caught.matched.add(keyText(entry))),
    moveLinks: (from, to) => void caught.moved.push({ from, to }),
    keepConflicts: (_day, _kinds, found) => void (caught.conflicts = found),
    keepFacts: (_day, facts) => void (caught.facts = facts),
    inOne: (work) => work(),
    link: (link) => {
      if (store.keptOut(link.kind).has(link.uuid)) return false;
      if (kept(store.linksOn(link.day)).some((one) => one.uuid === link.uuid && sameEntry(one.entry, link.entry))) return false;
      if (caught.links.some((one) => one.uuid === link.uuid && sameEntry(one.entry, link.entry))) return false;
      caught.links.push(link);
      return true;
    },
  };
}

/**
 * The logbook, read as it is with the entries the run would add among it, its writes caught: each correction and
 * erasure asked of the logbook with nothing written, and caught when it would be made.
 */
function catchingLogbook(logbook: LogbookEntries["Service"], caught: Caught, now: number): LogbookEntries["Service"] {
  // An entry it would add has no edit and is the reconcile's: each correction or erasure of it is made.
  const wouldErase: LogbookEntries["Service"]["wouldErase"] = (key, by) => (key.origin === WOULD ? Effect.succeed("erased" as const) : logbook.wouldErase(key, by));
  const wouldCorrect: LogbookEntries["Service"]["wouldCorrect"] = (key, change, by) => (key.origin === WOULD ? Effect.succeed("corrected" as const) : logbook.wouldCorrect(key, change, by));
  return {
    onDays: (days, reader) =>
      logbook.onDays(days, reader).pipe(Effect.map((entries) => [...entries.filter((entry) => !caught.erased.has(keyText(entry.key))), ...caught.added.filter((entry) => days.includes(entry.day))])),
    add: (entry) =>
      Effect.try({
        try: () => {
          const { timeSource, told } = entry;
          const placed = placeEntry({ day: entry.day, time: entry.time, untimed: entry.time === null && told?.isTime !== true, ...(told === undefined ? {} : { told: told.at }), ...(timeSource === undefined ? {} : { timeSource }) }, now);
          const would: LoggedEntry = {
            key: { module: "logbook", origin: WOULD, nativeId: `would/${caught.added.length + 1}` },
            // Told of as the logbook tells of its entries: its day the archive's, and the instant its date and time make.
            kind: entry.kind, what: entry.what, day: calendarDayAt(placed.day, placed.time), time: placed.time, at: placed.time === null ? null : wallClock(placed.day, placed.time), timeBasis: placed.basis, toldAt: placed.toldAt, note: entry.note,
          };
          caught.added.push(would);
          if (placed.timeSource !== null) caught.timeSources.set(keyText(would.key), placed.timeSource);
          return would;
        },
        catch: (error) => {
          if (error instanceof InvalidInputError) return new Error(`the logbook kept no entry: ${error.message}`);
          throw error;
        },
      }),
    wouldErase,
    wouldCorrect,
    eraseUnchanged: (key, by) =>
      wouldErase(key, by).pipe(
        Effect.map((answer) => {
          if (answer === "erased") caught.erased.set(keyText(key), key);
          return answer;
        }),
      ),
    correctUnchanged: (key, change, by) =>
      wouldCorrect(key, change, by.by).pipe(
        Effect.map((answer) => {
          const id = keyText(key);
          if (answer === "corrected") caught.corrected.set(id, { ...caught.corrected.get(id), ...change });
          return answer;
        }),
      ),
  };
}

/**
 * The plans module, read as it would stand were his journal's words kept (its own rule for which of his words wins),
 * those words caught and not kept, nor its checks, the words the run would look its plans' venues up by answered as
 * found, the map not asked and nothing kept, and the plans it would fold into a hangout caught.
 */
function catchingPlans(plans: DayPlans["Service"], caught: Caught): DayPlans["Service"] {
  const caughtPlans: Omit<DayPlans["Service"], "keepChecked"> = {
    checked: (from, to) =>
      plans.checked(from, to, caught.planReading === null ? undefined : { read: caught.planReading, keptBy: READER }).pipe(Effect.tap((found) => Effect.sync(() => void (caught.plans = found)))),
    journalWords: (read) =>
      Effect.sync(() => {
        caught.planReading = read;
      }),
    agentWord: () => Effect.void,
    unplaced: (from, to) => plans.unplaced(from, to),
    // The words it would look up, as the venues it would place them at: the map is not asked, and nothing is kept.
    lookUp: (named) => Effect.sync(() => ({ placed: named.flatMap((one) => (one.venue.trim() === "" ? [] : [{ planId: one.planId, label: one.venue.trim(), how: "would be looked up" }])), unreached: 0 })),
    // The plans it would fold into a hangout, caught: nothing is kept.
    keepParts: (_ids, parts) => Effect.sync(() => void (caught.parts = parts)),
    unbacked: plans.unbacked,
    located: plans.located,
  };
  return { ...caughtPlans, keepChecked: caughtPlans.checked };
}

/** The location history's walks, read as they are, a confirmation caught: one he is still asked of would be confirmed, any other stays as it stands. */
function catchingWalks(walks: WalksAndRides["Service"], caught: Caught): WalksAndRides["Service"] {
  const seen = new Map<string, ToldWalk>();
  return {
    walks: (from, to) => walks.walks(from, to).pipe(Effect.tap((found) => Effect.sync(() => { for (const walk of found) seen.set(walk.id, walk); }))),
    confirm: (id) =>
      Effect.sync(() => {
        const walk = seen.get(id);
        if (walk?.standing !== "asked") return false;
        caught.walks.push(walk);
        return true;
      }),
    say: () => Effect.succeed({ refused: "a dry run says nothing of a walk" }),
  };
}

/** HH:MM of an instant, in the archive's zone. */
const clock = (at: number | null): string | null => (at === null ? null : timeOfDay(at));

/** The run over `day` as a dry run: what it would do, and nothing done. */
export const planDay = (parts: RunParts, day: string): Effect.Effect<DayPlan> =>
  Effect.gen(function* () {
    const now = Date.now();
    const caught: Caught = {
      added: [], timeSources: new Map(), made: [], links: [], corrected: new Map(), matched: new Set(), moved: [], erased: new Map(), planReading: null,
      plans: [], parts: [], conflicts: [], facts: [], described: [], run: null, walks: [], held: [], heldAsked: [],
    };
    const logbook = yield* Effect.serviceOption(LogbookEntries);
    const plans = yield* Effect.serviceOption(DayPlans);
    const photos = yield* Effect.serviceOption(PhotoPictures);
    const walks = yield* Effect.serviceOption(WalksAndRides);
    let run = runDay({ ...parts, store: catchingStore(parts.store, caught), told: (described) => (caught.described = described) }, day);
    if (Option.isSome(logbook)) run = run.pipe(Effect.provideService(LogbookEntries, catchingLogbook(logbook.value, caught, now)));
    if (Option.isSome(plans)) run = run.pipe(Effect.provideService(DayPlans, catchingPlans(plans.value, caught)));
    if (Option.isSome(walks)) run = run.pipe(Effect.provideService(WalksAndRides, catchingWalks(walks.value, caught)));
    const ran = yield* run;

    // Where his pages fetch each photo's small picture.
    const thumbs = new Map<string, string>();
    if (Option.isSome(photos)) {
      const { from, to } = dayWindow(day);
      for (const photo of (yield* photos.value.between(from, to)) ?? []) thumbs.set(photo.id, photo.thumb);
    }
    const thumb = (id: string) => thumbs.get(id) ?? null;
    const added = new Map(caught.added.map((entry) => [keyText(entry.key), entry]));
    const label = (entry: EntryKey) => added.get(keyText(entry))?.what ?? eventNow(parts.calendar, entry).label;

    const events = new Map<string, PlannedEvent>();
    /** The event at `entry` as the plan shows it, made once. */
    const eventAt = (kind: EventKind | "other", entry: EntryKey): PlannedEvent => {
      const id = keyText(entry);
      const was = events.get(id);
      if (was) return was;
      const would = added.get(id);
      const corrected = caught.corrected.get(id);
      const standing = would ? null : eventNow(parts.calendar, entry);
      const event: PlannedEvent = {
        kind,
        entry: would ? null : entry,
        does: would ? ["make"] : [],
        title: corrected?.what ?? (would ? would.what : standing!.label),
        time: corrected?.at?.time ?? (would ? would.time : clock(standing!.at)),
        basis: corrected?.at ? "data_recorded" : (would?.timeBasis ?? null),
        timeSource: corrected?.at?.timeSource ?? (caught.timeSources.get(id) ?? null),
        note: corrected?.note ?? (would ? would.note : null),
        confidence: null,
        sources: [],
      };
      if (!would && corrected?.at) event.does.push("retime");
      if (!would && (corrected?.what !== undefined || corrected?.note !== undefined)) event.does.push("correct");
      events.set(id, event);
      return event;
    };
    const does = (event: PlannedEvent, what: PlannedEvent["does"][number]) => void (event.does.includes(what) || event.does.push(what));

    // The walks of his phone's it would confirm, by his journal's words: a workout it would have the exercise module keep.
    for (const walk of caught.walks) {
      events.set(keyText(walkEntry(walk.id)), {
        kind: "exercise", entry: null, does: ["confirm"], title: walk.meters === null ? "Walk" : `Walk, ${(walk.meters / 1000).toFixed(1)} km`, time: clock(walk.start), basis: "data_recorded",
        timeSource: `location history: the phone's walking motion ${walk.id}, ${clock(walk.start)} to ${clock(walk.end)}`,
        note: null, confidence: "words", sources: [],
      });
    }

    // The photos it would attach, or move to a meal he logged.
    for (const link of caught.links) {
      const event = eventAt(link.kind, link.entry);
      does(event, "attach");
      event.sources.push({ source: "photo", role: "attached", how: link.how, taken: link.taken, words: `a photo of ${clock(link.taken)}` });
    }
    for (const { from, to } of caught.moved) {
      const event = eventAt("meal", to);
      does(event, "attach");
      for (const link of parts.store.linksOf([from])) event.sources.push({ source: "photo", role: "attached", how: "matched", taken: link.taken, words: `a photo of ${clock(link.taken)}, from "${label(from)}", which goes` });
    }
    // The corrections of entries it would make no link to (a retitle by his later words, a meal of photos alone given his words).
    for (const id of caught.corrected.keys()) {
      const entry = [...parts.store.linksOn(day), ...caught.links].find((one) => keyText(one.entry) === id)?.entry ?? caught.facts.find((one) => keyText(one.entry) === id)?.entry;
      if (entry && !added.has(id)) eventAt("meal", entry);
    }
    // Its facts: his words, a time from photos, what the data infers of a plan.
    for (const fact of caught.facts) {
      const event = eventAt(fact.kind, fact.entry);
      if (fact.kind === "plan" && fact.role !== "place") does(event, fact.how === "said" ? "word" : "infer");
      event.sources.push({ source: fact.source, role: fact.role, how: fact.how, taken: fact.taken, words: fact.words });
    }
    // The details of his holding list it would give to them, and those it would ask him of.
    for (const { item, entry, how } of caught.held) {
      const kind = added.has(keyText(entry)) ? (added.get(keyText(entry))!.kind === "meal" ? "meal" : "other") : rowEventKind(parts.calendar.rowsAt([{ ...entry }])[0]);
      const event = eventAt(kind, entry);
      if (how !== "made") does(event, "hold");
      event.sources.push({ source: "words", role: "identity", how: "held", taken: null, words: `"${item.words}"` });
    }
    // How sure: a meal by how its photos joined it; a plan by his word or the data's.
    const conflicted = new Set(caught.conflicts.flatMap((one) => (one.event === null ? [] : [keyText(one.event)])));
    for (const [id, event] of events) {
      if (conflicted.has(id)) event.confidence = "conflict";
      else if (event.kind === "meal") {
        const hows: LinkHow[] = [
          ...event.sources.filter((one) => one.role === "attached").map((one) => one.how as LinkHow),
          ...(event.entry && !caught.matched.has(id) ? parts.store.linksOf([event.entry]).map((link) => link.how) : ["matched" as const].filter(() => caught.matched.has(id))),
        ];
        event.confidence = confidenceOf(hows, false);
      } else if (event.kind === "plan") event.confidence = event.does.includes("word") ? "words" : "inferred";
    }

    // What it would leave alone: the meals he described that no photo would join, and the plans with no data.
    const leftAlone: string[] = [];
    const holds = (entry: EntryKey) => caught.links.some((link) => sameEntry(link.entry, entry)) || caught.moved.some((one) => sameEntry(one.to, entry)) || parts.store.linksOf([entry]).some((link) => link.kind === "meal");
    const fromJournal = [...caught.added.filter((entry) => caught.made.some((made) => made.from === "journal" && sameEntry(made.entry, entry.key))), ...[...caught.corrected.values()].filter((one) => one.note !== undefined)];
    const conflictAt = (meal: Described) => caught.conflicts.some((one) => one.kind === "meal" && one.told.meal === meal.meal && one.told.words === meal.words);
    for (const meal of caught.described) {
      if (conflictAt(meal)) continue;
      const joined = meal.entry ? holds(meal.entry) : fromJournal.some((one) => one.what === mealTitle(meal.meal, meal.dish, true) && one.note === meal.words);
      if (!joined) leftAlone.push(`${meal.meal} (${meal.dish || meal.food || "no dish named"}, ${meal.entry ? "he logged it" : "his journal"}): no photo of it, so it is left as he told it`);
    }
    // The entries it would erase: a meal it made of a kind it may no longer log, or one of photos alone his own takes the place of.
    const erased = [...caught.erased.values()].filter((entry) => entry.origin !== WOULD).map((entry) => {
      const standing = eventNow(parts.calendar, entry);
      return `"${standing.label}" at ${clock(standing.at) ?? "no time"}, a meal it made`;
    });
    // The plans it would fold into a hangout he logged.
    const folded: string[] = [];
    for (const part of caught.parts) {
      const plan = caught.plans.find((one) => one.id === part.planId);
      if (plan === undefined) continue;
      does(eventAt("plan", plan.key), "fold");
      folded.push(`${plan.title || "Untitled"} at ${clock(plan.planned.start)}: part of ${part.what} (${part.why})`);
    }
    for (const plan of caught.plans) {
      if (plan.lastsDays || plan.planned.end > now || events.has(keyText(plan.key))) continue;
      leftAlone.push(`${plan.title || "Untitled"} at ${clock(plan.planned.start)}: no word of his and no data, so it stays a plan`);
    }

    // As the Events page lists a day: by when on it (the small hours after its evening last but for those with no time).
    const { from: dayFrom } = dayWindow(day);
    const instantOf = (time: string | null): number => {
      if (time === null) return Number.MAX_SAFE_INTEGER;
      const at = wallClock(day, time);
      return at < dayFrom ? wallClock(addDays(day, 1), time) : at;
    };
    const listed = [...events.values()].map((event) => ({ ...event, sources: [...event.sources].sort((a, b) => (a.taken ?? 0) - (b.taken ?? 0)) }));
    listed.sort((a, b) => instantOf(a.time) - instantOf(b.time));
    const { day: _day, at: _at, fingerprint: _fingerprint, failures: _failures, checkedAt: _checkedAt, ...counts } = caught.run ?? ran;
    return { day, counts, events: listed, conflicts: caught.conflicts.map((one) => conflictShown(one, label, thumb, "him")), asks: caught.heldAsked.map(askedOf), leftAlone, folded, erased };
  });

