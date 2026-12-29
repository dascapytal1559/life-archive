// One run of the day reconcile over one of his days (from one close to the next: 06:00, or where that morning's sleep closed it), as the design of 5 December 2026 lays it out:
//
// 1. gather, with no model: the day's photos (never his Hidden album's: the photos module's PhotoPictures; none, as
//    with that module off, where no library can ever be loaded on this machine: library.ts), each he moved to another
//    day in Photos taken out of the events of the day it was on (movedPhotos), the day's and the next day's journals (a morning's journal tells of yesterday), what he logged, his workouts, his plans
//    checked by their rule, his nights of sleep, and his hangouts and calls as calendar rows;
// 2. read his words: one question to the archive's AI over the journals, the plans by number, the meals he logged by
//    number and the walks his phone recorded by number (read.ts), his sentences kept only where found word for word,
//    his journal's words on his plans kept then, and each walk of his phone's his journal tells of confirmed (walks.ts);
//    then the plans no name the plans module knows places, by one question asking which of their words (their title,
//    location, his words on them) name each one's venue, which the plans module looks up near where he was (places.ts);
// 3. look at his photos on this machine's own models alone (look.ts: SigLIP2 and Gemma), each picture from the server's
//    memory; where they cannot run (or his photos were not loaded), no photo is joined or attached, and the meals' conflicts
//    and sources kept before stand; a look that failed fails the run, so the day is run again, and models that are not
//    on this machine are kept as what was missing, the day run again once they are here;
// 4. match and write (meals.ts, plans.ts, attach.ts), through the owning modules' writes alone (the logbook's, the
//    plans module's), never over an edit of his made since its own last write, nor over another agent's but for a
//    time read from his photos (an agent's time, though given on his word, gives way to his first photo); and each
//    plan that was the same outing as a hangout he logged folded into it (outings.ts: the same place or the same people);
// 5. work over his holding list of the day (held.ts): what he told an agent of it, each detail given to the event it is
//    about, now that every event is there, by one question to the AI; one no event is found for is asked of him;
// 6. keep the run: its counts, how many questions it asked, the fingerprint of what it saw, and why it did not finish.
//
// What it reads of his is kept in the trail of content reads as the reconcile's (READER): his journals, the pictures, a
// logged meal's note. A run that fails is kept with its error, so the next trigger (or its retries: schedule.ts) runs
// it again; nothing it wrote before the failure is undone, and a run again finds it there.

import { Clock, Effect, Option } from "effect";
import { addDays, type ModuleCalendar, type ModuleLive } from "life-archive/sdk/server.ts";
import type { EntryKey } from "life-archive/sdk/wire.ts";
import { DayPlans, ExerciseSessions, JournalDays, LogbookEntries, type DayPhoto, type PhotoPictures } from "../services.ts";
import { NO_COUNTS, type HeldDayRun, type JournalsRead, type PlansDayRun, type RunCounts } from "../wire.ts";
import { attach } from "./attach.ts";
import type { DayAi } from "./ai.ts";
import { mealEntries, type Described } from "./described.ts";
import { fingerprintOf } from "./fingerprint.ts";
import { settleMade } from "./gone.ts";
import { photoLibrary } from "./library.ts";
import { READER } from "./logged.ts";
import { placeHeld } from "./held.ts";
import { runMeals, type NewLink, type RunStore } from "./meals.ts";
import { runPlaces } from "./places.ts";
import { keepOutings, keepPlanWords, runPlans } from "./plans.ts";
import type { JournalRead } from "./read.ts";
import type { DayRun, Fact, FoundConflict } from "./store.ts";
import { confirmWalks, walksRecorded } from "./walks.ts";
import { dayWindow } from "./words.ts";

export { READER } from "./logged.ts";

/** The kinds of the calendar's rows a run reads beside the modules' services: his nights, his hangouts and calls. */
export const SLEEP_KIND = "sleep_night";
export const SPAN_KINDS: readonly string[] = ["hangout", "call"];

/** What a run works with. */
export interface RunParts {
  readonly store: RunStore;
  readonly ai: DayAi;
  /** The calendar: whether an event is still there, the rows of a span, and the names of the people a row names. */
  readonly calendar: Pick<ModuleCalendar, "rowsAt" | "rowsBetween" | "peopleNamed">;
  /** Whether it may look at his photos: false when the library was not loaded within the wait (schedule.ts). */
  readonly pictures: boolean;
  /** Told the meals he described for the day, once read (a dry run's). */
  readonly told?: (described: readonly Described[]) => void;
  /** Questions asked so far, counted by the AI's wrapper (ai.ts's counted). */
  readonly asked: { calls: number };
}

type Counts = { -readonly [K in keyof RunCounts]: RunCounts[K] };

const words = (defect: unknown): string => (defect instanceof Error ? defect.message : String(defect));

/** The day's and the next day's journals (a morning's journal tells of yesterday), each read kept in the trail as the reconcile's. */
export const journalsOf = (day: string): Effect.Effect<JournalRead[], Error> =>
  Effect.gen(function* () {
    const journalService = yield* Effect.serviceOption(JournalDays);
    const read: JournalRead[] = [];
    if (Option.isNone(journalService)) return read;
    for (const one of [day, addDays(day, 1)]) {
      const writtenAt = yield* journalService.value.writtenAt(one);
      if (writtenAt === null) continue;
      const text = yield* journalService.value.text(one, READER);
      if (text === null) continue;
      const sources = (yield* journalService.value.sources(one)).map(({ id, sentAt }) => {
        const at = sentAt === null ? NaN : Date.parse(sentAt);
        return { id, sentAt: Number.isNaN(at) ? null : at };
      });
      read.push({ day: one, text, writtenAt, sources });
    }
    return read;
  });

/** Which of the day's journals were read. */
export const journalsRead = (day: string, read: readonly JournalRead[]): JournalsRead =>
  read.length === 2 ? "both" : read[0]?.day === day ? "day" : read.length === 1 ? "next" : "none";

/**
 * The photos he moved to another day in Photos (changed its date) since they joined events of the day they were on:
 * taken out of those events and their facts by the run (dropPhotos), so a photo is in events of its own day alone, and
 * free there for the run of its day. The photos module reports both days of a photo moved (its PhotoPictures' changes),
 * so each runs again, and either run finds it: the new day's (`day`'s photos, `photos`, linked on another day), and the
 * old day's (a photo linked on `day` that the library now shows on another day; one it no longer shows is gone.ts's, and
 * one it shows in no span, his Hidden album's, stays). A meal made from photos alone that it leaves with none is settled
 * as gone.ts settles one (settleMade).
 */
export const movedPhotos = (store: Pick<RunStore, "linksOn" | "linksOfPhotos">, pictures: PhotoPictures["Service"], day: string, photos: readonly DayPhoto[]): Effect.Effect<string[]> =>
  Effect.gen(function* () {
    const here = new Set(photos.map((photo) => photo.id));
    const arrived = store.linksOfPhotos([...here]).filter((link) => link.day !== day).map((link) => link.uuid);
    const strays = new Set(store.linksOn(day).flatMap((link) => (here.has(link.uuid) ? [] : [link.uuid])));
    const left: string[] = [];
    if (strays.size > 0) {
      const { from, to } = dayWindow(day);
      for (const photo of (yield* pictures.between(Number.MIN_SAFE_INTEGER, Number.MAX_SAFE_INTEGER)) ?? []) {
        if (strays.has(photo.id) && (photo.taken < from || photo.taken >= to)) left.push(photo.id);
      }
    }
    return [...new Set([...arrived, ...left])];
  });

/** Runs `day` and keeps what it found; answers the run as kept. */
export const runDay = (parts: RunParts, day: string): Effect.Effect<DayRun> =>
  Effect.gen(function* () {
    const started = yield* Clock.currentTimeMillis;
    const counts: Counts = { ...NO_COUNTS };
    let journals: JournalsRead = "none";
    let pictures = parts.pictures;
    let unlooked: string | null = null;
    const kept = (error: string | null) =>
      Effect.gen(function* () {
        const fingerprint = yield* fingerprintOf(day, parts.calendar).pipe(Effect.catchDefect(() => Effect.succeed("")));
        const run = { day, at: started, seconds: (Date.now() - started) / 1000, ...counts, fingerprint, journals, pictures, unlooked, calls: parts.asked.calls, error };
        parts.store.ran(run);
        return parts.store.runOf(day) ?? { ...run, failures: error === null ? 0 : 1, checkedAt: null };
      });

    const done = yield* Effect.gen(function* () {
      const { from, to } = dayWindow(day);
      const there = (entry: EntryKey) => parts.calendar.rowsAt([{ ...entry }]).length > 0;

      // ---- 1. Gather ----------------------------------------------------------------------------------------------
      const photoService = yield* photoLibrary;
      const shown = Option.isSome(photoService) && parts.pictures ? yield* photoService.value.between(from, to) : null;
      if (Option.isSome(photoService) && shown === null) pictures = false;
      const photos: readonly DayPhoto[] = (shown ?? []).filter((photo) => photo.own);
      counts.photos = photos.length;
      if (Option.isSome(photoService) && shown !== null) {
        const moved = yield* movedPhotos(parts.store, photoService.value, day, photos);
        if (moved.length > 0) {
          parts.store.dropPhotos(moved);
          yield* settleMade(parts.store);
        }
      }
      const readPictures = (ids: readonly string[]) => (Option.isSome(photoService) ? photoService.value.pictures(ids, READER) : Effect.succeed(new Map()));

      const read = yield* journalsOf(day);
      journals = journalsRead(day, read);

      const logbook = yield* Effect.serviceOption(LogbookEntries);
      const entries = Option.isSome(logbook) ? yield* logbook.value.onDays([day], READER) : [];
      const numbered = mealEntries(entries.filter((entry) => parts.store.madeOf(entry.key)?.from !== "photos"), day).map(({ entry }) => entry);
      const sessions = Option.getOrNull(yield* Effect.serviceOption(ExerciseSessions));
      const nights = parts.calendar.rowsBetween(from - 12 * 3_600_000, to, [SLEEP_KIND]);
      const spans = parts.calendar.rowsBetween(from, to, SPAN_KINDS);

      // ---- 2. His words -------------------------------------------------------------------------------------------
      // His plans for the question: those on the day, all-day ones too, read before his journal's words on them are kept.
      const planService = yield* Effect.serviceOption(DayPlans);
      const plansBefore = Option.isSome(planService) ? yield* planService.value.checked(from, to) : [];
      // The walks his phone recorded, the location history's: what his journal's walks are matched to.
      const walks = read.length === 0 ? [] : yield* walksRecorded(from, to);
      const said = read.length === 0 ? { meals: [], plans: [], walks: [] } : yield* parts.ai.read({ day, journals: read, plans: plansBefore, meals: numbered, walks });
      // His journal's words on his plans kept, then the plans no name places placed by their words, his among them (places.ts).
      yield* keepPlanWords({ journals: read, words: said.plans, asked: plansBefore.map((plan) => plan.id), counts });
      yield* runPlaces(day, parts.ai.places);

      // ---- 3 and 4. Look, match and write -------------------------------------------------------------------------
      const links: NewLink[] = [];
      const facts: Fact[] = [];
      // Each walk of his phone's his journal tells of that he is still asked of, confirmed (never one his words alone tell of).
      yield* confirmWalks({ said: said.walks, walks, counts, facts });
      const meals = yield* runMeals({
        day, started, store: parts.store, ai: parts.ai, there, photos, loaded: pictures, pictures: readPictures,
        journal: read.length === 0 ? null : read.map((one) => one.text).join("\n\n"), read: said.meals, numbered, counts, links, facts,
        ...(parts.told ? { told: parts.told } : {}),
      });
      const now = yield* Clock.currentTimeMillis;
      const plans = yield* runPlans({ day, store: parts.store, nights, now, counts, facts });
      // A plan that was a hangout he logged, folded into it (outings.ts).
      yield* keepOutings(plans.plans, spans, parts.calendar, counts);

      // His photos that are no meal's, attached to what he was doing (never a photo held by a meal's conflict).
      const inEvents = new Set([...parts.store.linksOn(day).filter((link) => there(link.entry)).map((link) => link.uuid), ...links.map((link) => link.uuid)]);
      const free = photos.filter((photo) => !meals.mealPhotos.has(photo.id) && !inEvents.has(photo.id));
      const others = attach(day, free, { sessions: sessions ? yield* sessions.between(from, to) : [], plans: plans.plans, spans }, (kind) => parts.store.keptOut(kind));

      // ---- 5. Keep -------------------------------------------------------------------------------------------------
      // Where the models did not look, only the plans' conflicts and sources, and the walks', are the run's to keep.
      const found: FoundConflict[] = [...meals.found, ...plans.found];
      parts.store.inOne(() => {
        for (const link of [...links, ...others]) {
          if (!parts.store.link(link, now)) continue;
          if (link.kind === "meal") counts.joined++;
          else counts.attached++;
        }
        parts.store.keepConflicts(day, meals.looked ? ["meal", "plan"] : ["plan"], found, now);
        parts.store.keepFacts(day, facts, now, meals.looked ? undefined : ["plan", "exercise"]);
      });
      // ---- 6. His holding list -------------------------------------------------------------------------------------
      // Last, over the calendar as all that leaves it, and whether his photos were looked at or not.
      yield* placeHeld({ day, held: parts.store.held, ai: parts.ai, calendar: parts.calendar, journals: read, counts });

      // A look that failed leaves the day not done, so a later run looks again. With the models not on this machine the
      // day is as done as it can be, and runs again once they are (schedule.ts).
      if (meals.unlooked?._tag === "ModelsMissing") unlooked = meals.unlooked.message;
      else if (meals.unlooked !== null) return yield* Effect.fail(new Error(`his photos were not looked at: ${meals.unlooked.message}`));
    }).pipe(
      Effect.as(null),
      Effect.catch((error: { message: string }) => Effect.succeed(error.message)),
      Effect.catchDefect((defect) => Effect.succeed(`the run broke: ${words(defect)}`)),
    );
    return yield* kept(done);
  });

/**
 * Runs the plans of `day` alone: his journals' words on the day's plans kept as his word, the plans no name places
 * placed by their words near where he was, each plan checked and kept with its standing, each that was a hangout he
 * logged folded into it, and its plan sources and conflicts in place of the last run's; nothing of its meals or photos, and no run kept (the day's run, if any, stands). A day with no plan
 * reads nothing, and is left with no plan source or conflict. For the history (the captain, 5 December 2026: "for our history, let's apply the same ... methodology
 * across all history"), over days the nightly job never ran; and, with `journals` false, for a source that came late
 * (schedule.ts): his journals, read already, are left unread, and his word as it stands.
 */
export const runPlansDay = (parts: Pick<RunParts, "store" | "ai" | "calendar" | "asked">, day: string, journals = true): Effect.Effect<PlansDayRun> =>
  Effect.gen(function* () {
    const started = yield* Clock.currentTimeMillis;
    const counts: Counts = { ...NO_COUNTS };
    const run: PlansDayRun = { day, plans: 0, journals: "none", placesAsked: 0, placed: [], unreached: 0, planWords: 0, inferred: 0, conflicts: 0, folded: 0, calls: 0, seconds: 0, error: null };
    const error = yield* Effect.gen(function* () {
      const service = yield* Effect.serviceOption(DayPlans);
      if (Option.isNone(service)) return;
      const { from, to } = dayWindow(day);
      const plansBefore = yield* service.value.checked(from, to);
      run.plans = plansBefore.length;
      const read = plansBefore.length === 0 || !journals ? [] : yield* journalsOf(day);
      run.journals = journalsRead(day, read);
      const said = read.length === 0 ? { plans: [] } : yield* parts.ai.read({ day, journals: read, plans: plansBefore, meals: [], walks: [] });
      yield* keepPlanWords({ journals: read, words: said.plans, asked: plansBefore.map((plan) => plan.id), counts });
      const places = yield* runPlaces(day, parts.ai.places);
      run.placesAsked = places.asked;
      run.placed = [...places.placed];
      run.unreached = places.unreached;
      const now = yield* Clock.currentTimeMillis;
      const facts: Fact[] = [];
      const nights = parts.calendar.rowsBetween(from - 12 * 3_600_000, to, [SLEEP_KIND]);
      const plans = yield* runPlans({ day, store: parts.store, nights, now, counts, facts });
      yield* keepOutings(plans.plans, parts.calendar.rowsBetween(from, to, SPAN_KINDS), parts.calendar, counts);
      parts.store.inOne(() => {
        parts.store.keepConflicts(day, ["plan"], plans.found, now);
        parts.store.keepFacts(day, facts, now, ["plan"]);
      });
    }).pipe(
      Effect.as(null),
      Effect.catch((failed: { message: string }) => Effect.succeed(failed.message)),
      Effect.catchDefect((defect) => Effect.succeed(`the run broke: ${words(defect)}`)),
    );
    return { ...run, planWords: counts.planWords, inferred: counts.inferred, conflicts: counts.conflicts, folded: counts.folded, calls: parts.asked.calls, seconds: ((yield* Clock.currentTimeMillis) - started) / 1000, error };
  });

/**
 * Works over `day`'s holding list alone (held.ts), with his journals' words: for a detail he told after its day ran. No
 * run is kept (the day's run, if any, stands), and a day with no open item reads nothing.
 */
export const runHeldDay = (parts: Pick<RunParts, "store" | "ai" | "calendar" | "asked">, day: string): Effect.Effect<HeldDayRun> =>
  Effect.gen(function* () {
    const started = yield* Clock.currentTimeMillis;
    const counts: Counts = { ...NO_COUNTS };
    const error = yield* Effect.gen(function* () {
      const journals = parts.store.held.open(day).length === 0 ? [] : yield* journalsOf(day);
      yield* placeHeld({ day, held: parts.store.held, ai: parts.ai, calendar: parts.calendar, journals, counts });
    }).pipe(
      Effect.as(null),
      Effect.catch((failed: { message: string }) => Effect.succeed(failed.message)),
      Effect.catchDefect((defect) => Effect.succeed(`it broke: ${words(defect)}`)),
    );
    const { heldJoined, heldMade, heldAsked } = counts;
    return { day, heldJoined, heldMade, heldAsked, calls: parts.asked.calls, seconds: ((yield* Clock.currentTimeMillis) - started) / 1000, error };
  });

/** A run of a day's plans alone in a line for the server's log: its counts, or why it did not finish. Never a word of his or the AI's. */
export function plansRunLine(run: PlansDayRun): string {
  const said = `${run.plans} plans, journals: ${run.journals}, ${run.placesAsked} asked where, ${run.placed.length} placed by their words${run.unreached > 0 ? ` (${run.unreached} not looked up: the map unreachable)` : ""}, ${run.planWords} plan words, ${run.inferred} inferred, ${run.folded} folded into hangouts, ${run.conflicts} conflicts, ${run.calls} AI questions, ${run.seconds.toFixed(1)} s`;
  return run.error === null ? `reconciled the plans of ${run.day}: ${said}` : `the plans of ${run.day} did not finish (${said}): ${run.error}`;
}

/** A run's line for the server's log: its counts, or why it did not finish. Never a word of his or the AI's. */
export function runLine(run: Pick<DayRun, "day" | "error" | "seconds" | "journals" | "pictures" | "unlooked" | "calls"> & RunCounts): string {
  const said = [
    `${run.photos} photos (${!run.pictures ? "not loaded: run without pictures" : run.unlooked === null ? "gathered" : `not looked at: models missing, ${run.unlooked}`})`,
    `journals: ${run.journals}`,
    `${run.meals} meal photos`, `${run.described} meals described`, `${run.joined} joined`, `${run.made} made from his journal`, `${run.alone} from photos alone`,
    `${run.worded} given his words since`, `${run.retimed} retimed`, `${run.corrected} retitled`, `${run.attached} attached to workouts, plans, hangouts and calls`,
    `${run.planWords} plan words`, `${run.inferred} plans inferred`, `${run.folded} folded into hangouts`, `${run.walks} walks confirmed`, `${run.heldJoined} held details joined to events`, `${run.heldMade} made events`, `${run.heldAsked} to ask him`, `${run.conflicts} conflicts to settle`, `${run.calls} AI questions`, `${run.seconds.toFixed(1)} s`,
  ].join(", ");
  return run.error === null ? `reconciled ${run.day}: ${said}` : `the reconcile of ${run.day} did not finish (${said}): ${run.error}`;
}
