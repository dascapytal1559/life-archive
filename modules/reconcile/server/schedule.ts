// When the day reconcile runs (the design of 5 December 2026, "The trigger"). Each is a real event; nothing polls:
//
// 1. his journal filed: a write to Journals/<D>.md (the journal module's watch), once quiet JOURNAL_QUIET_MS, runs day
//    D; and day D-1 too when its last run is less than RECENT_MS old, since a morning's journal tells of yesterday;
// 2. the 06:00 backstop: as day D closes, D and each other day of the last CATCH_UP_DAYS not done runs if it has no
//    run, its last run failed or ran without pictures, and each day of them, done or not, whose inputs changed since its
//    run (fingerprint.ts: photos added, an entry logged after the journal, a workout synced, a plan ended since, location
//    that came in late); an unchanged day is marked done with no question to the AI. It waits on nothing else: a catch-up
//    still running at 06:00 does not keep the day that closed from its backstop, and a day either finished meanwhile is
//    not run again;
// 3. late photos: a load that gains photos on a day that ran (iCloud was slow) runs that day again once quiet
//    JOURNAL_QUIET_MS (the photos module's PhotoPictures' changes), and each load that changes the library takes the
//    photos he deleted out of their events (gone.ts);
// 4. the server starting: each of the last CATCH_UP_DAYS days not done runs, unless done by the time its turn comes; here
//    and at 06:00, so does every day his photos were not looked at on, once the photo models are on this machine: until
//    then that is how the machine stands, so such a day is done and never tried again (the captain, 9 December 2026);
// 5. a detail told to his holding list (held.ts) of a day that already ran, once quiet JOURNAL_QUIET_MS: that day's list
//    alone is worked over, not the day again; and as the server starts and at 06:00, the list of each day with a detail no
//    run has looked at. A day whose run is still to come (none yet, of today or the last CATCH_UP_DAYS) waits for it;
// 6. a source that came late for a day's plans, however old the day (the captain, 21 December 2026: an event of a
//    calendar he shares is shown only once his journal, photos or location back it, so one whose photos or Timeline
//    come months after must come back by itself): photos of a day that never ran, location history of a closed day
//    (an export, a phone that was away), a hangout logged, changed or deleted, looked for every HANGOUTS_LOOK_MS; once
//    quiet JOURNAL_QUIET_MS the plans alone of each such day that still has one with nothing to back it are looked at
//    again, his journals left unread. As the server starts, every such day, for what came while it was down. And his
//    journal of the next day, filed when the day's own run is no longer recent, has the day's plans read against it;
// 7. a day whose close moved, once quiet JOURNAL_QUIET_MS: when that morning's sleep came in and the day ended at
//    another instant than the one it ran by (the core's re-file, the module's `refileDay`: closeMoved), that day and the
//    next run again, each that has a run, as each holds what began between the two closes on the other side now;
// 8. by hand: `npm run module -- reconcile day <D>` (http.ts), whether the nightly job is on or not.
//
// The first seven run only while the nightly job is on (store.ts's nightly: off until he switches it on with
// `npm run module -- reconcile nightly on`), read at each trigger, so a switch needs no restart. One run at a time
// (Runs), whoever asks; his answers wait behind a run under way at most ANSWER_WAIT_MS (Runs' soon), since a run may wait
// hours for this machine's models. A run waits for his photos to be loaded, at most PHOTOS_WAIT_MS, then runs without
// pictures and says so in its run; where no library can ever be loaded on this machine (off a Mac: library.ts) it waits
// for none and runs as with the photos module off. A run that fails is kept with its error and run again RETRY_MS
// later, RETRIES times, then at the next trigger. Each run is said in the server's log by its counts alone, or why it
// did not finish, and a trigger that breaks (its store unreadable a while) is said there too, the others going on. Each
// wait (the backstop's, a retry's, a journal's or a late photo's quiet) is by the wall clock (the SDK's sleepUntil), so
// a Mac asleep overnight does not make the 06:00 backstop hours late. The server stopping cuts a run under way short,
// whatever it waits on: it keeps no run, so its day is caught up as the server starts again.

import { Clock, Effect, FiberMap, FiberSet, Option, Queue, Semaphore, Stream } from "effect";
import { addDays, calendarDayOf, calendarDayStart, PHOTOS_WAIT_MS, sleepFor, sleepUntil, type ModuleCalendar } from "life-archive/sdk/server.ts";
import type { HeldDayRun, PlansDayRun } from "../wire.ts";
import { photoLibrary, photoPlacesLibrary } from "./library.ts";
import type { DayRun, ReconcileStore } from "./store.ts";
import { runLine } from "./run.ts";
import { dayWindow } from "./words.ts";

/** How long a day's journal is left quiet before its day runs: a filing writes it more than once. */
export const JOURNAL_QUIET_MS = 10 * 60_000;
/** How recent a day's last run is for the next day's journal to run it again. */
export const RECENT_MS = 36 * 3_600_000;
/** How many days back the server looks as it starts, and the 06:00 backstop for a failed run. */
export const CATCH_UP_DAYS = 7;
/** How long between looks for the photos to be loaded. */
const PHOTOS_LOOK_MS = 30_000;
/** How long after a failed run it runs again, and how many times. */
export const RETRY_MS = 15 * 60_000;
export const RETRIES = 3;
/** How long his answer (a conflict settled, a meal left with no photo settled) waits for a run under way to end, and how often it looks. */
export const ANSWER_WAIT_MS = 60_000;
const ANSWER_LOOK_MS = 1000;
/** How often the days with a plan nothing backs are looked at for a hangout logged since: the calendar says nothing of a row as it comes. */
export const HANGOUTS_LOOK_MS = 10 * 60_000;

/** Why an answer was not made: a run of the day reconcile was still under way when its wait ended. */
export class RunUnderWay extends Error {
  constructor() {
    super("a run of the day reconcile is under way: answer again in a few minutes");
  }
}

/** One run at a time over `run`, whoever asks, and nothing else that writes the store while one runs. */
export class Runs {
  private readonly one = Semaphore.makeUnsafe(1);
  private readonly run: (day: string, pictures: boolean) => Effect.Effect<DayRun>;

  constructor(run: (day: string, pictures: boolean) => Effect.Effect<DayRun>) {
    this.run = run;
  }

  /** The run over `day`, once any under way has ended. */
  over(day: string, pictures = true): Effect.Effect<DayRun> {
    return this.alone(this.run(day, pictures));
  }

  /** The run over `day`, once any under way has ended, unless `done` says the day needs none by then: null then. */
  overUnless(day: string, pictures: boolean, done: () => boolean): Effect.Effect<DayRun | null> {
    return this.alone(Effect.suspend(() => (done() ? Effect.succeed(null) : this.run(day, pictures))));
  }

  /** `work` (the photos gone taken out, gone.ts; a dry run), once any run under way has ended, and none begun meanwhile. */
  alone<A, E = never>(work: Effect.Effect<A, E>): Effect.Effect<A, E> {
    return this.one.withPermits(1)(work);
  }

  /**
   * `work` (his answer to a conflict, settle.ts; a meal left with no photo settled, gone.ts) as `alone` runs it, once no
   * run is under way, looking at most `wait` ms (ANSWER_WAIT_MS unless a test's); fails RunUnderWay when one still is.
   */
  soon<A, E = never>(work: Effect.Effect<A, E>, wait = ANSWER_WAIT_MS): Effect.Effect<A, E | RunUnderWay> {
    const one = this.one;
    return Effect.gen(function* () {
      const until = (yield* Clock.currentTimeMillis) + wait;
      for (;;) {
        const done = yield* one.withPermitsIfAvailable(1)(work);
        if (Option.isSome(done)) return done.value;
        if ((yield* Clock.currentTimeMillis) >= until) return yield* Effect.fail(new RunUnderWay());
        yield* Effect.sleep(ANSWER_LOOK_MS);
      }
    });
  }
}

/** Whether `run` is its day done: it finished with no error and with his pictures, and began after the day closed, or a later look found nothing changed. One whose photos no model here could look at is as done as this machine can have it. */
export function dayDone(run: DayRun): boolean {
  const closed = dayWindow(run.day).to;
  return run.error === null && run.pictures && (run.at >= closed || (run.checkedAt !== null && run.checkedAt >= closed));
}

/** The last CATCH_UP_DAYS days closed by `now`, the earliest first. */
const lastDays = (now: number): string[] => Array.from({ length: CATCH_UP_DAYS }, (_, at) => addDays(calendarDayOf(now), at - CATCH_UP_DAYS));

/** The days the server runs as it starts: those of the last CATCH_UP_DAYS closed by `now` that are not done, the earliest first. */
export const catchUpDays = (store: Pick<ReconcileStore, "runOf">, now: number): string[] =>
  lastDays(now).filter((day) => {
    const run = store.runOf(day);
    return run === null || !dayDone(run);
  });

export interface TriggerDeps {
  readonly runs: Runs;
  readonly store: Pick<ReconcileStore, "runOf" | "nightly" | "checked" | "unlooked">;
  readonly log: (line: string) => void;
  /** What `day` holds now (fingerprint.ts). */
  readonly fingerprint: (day: string) => Effect.Effect<string>;
  /** Whether his photos are loaded now (true with the photos module off, or no library loadable on this machine: there is nothing to wait for). */
  readonly photosLoaded: () => Effect.Effect<boolean>;
  /** Whether his photos' places are loaded now (plan-only checks wait on PhotoPlaces so they never wake lazy thumbnail loading). */
  readonly photoPlacesLoaded?: () => Effect.Effect<boolean>;
  /** Whether the photo models are on this machine now (models.ts's lookSetup). */
  readonly modelsHere: () => boolean;
  /** Each day whose journal is written (the journal module's watch), with the journal on. */
  readonly journals?: Stream.Stream<string>;
  /** Each day whose span the re-file of a moved close changed (closeMoved's). */
  readonly moved?: Stream.Stream<string>;
  /** Each load that changes his library: the days it gained photos of his own on (none for one that only took some away), with the photos module on. */
  readonly photoLoads?: Stream.Stream<readonly string[]>;
  /** The photos gone from his library taken out of their events. */
  readonly gone: () => Effect.Effect<void>;
  /** His holding list: each day a detail of is told or changed, the days with one no run has looked at, and a day's list worked over alone (here.ts's heldOver). */
  readonly held?: { readonly changes: Stream.Stream<string>; readonly waiting: () => readonly string[]; readonly over: (day: string) => Effect.Effect<HeldDayRun> };
  /** The plans a source that came late may back (the plans module's DayPlans), with the plans on. */
  readonly late?: {
    /** The archive days his location history gains something of, as it comes. */
    readonly located: Stream.Stream<readonly string[]>;
    /** The days to look at again, of those given (null: of all): each has a plan that ended with nothing to back it. */
    readonly unbacked: (days: readonly string[] | null) => Effect.Effect<readonly string[]>;
    /** The hangouts of `day` as the calendar has them, as one text. */
    readonly hangouts: (day: string) => string;
    /** A day's plans alone looked at again, his journals read again or not (here.ts's plansOver). */
    readonly over: (day: string, journals: boolean) => Effect.Effect<PlansDayRun>;
  };
  readonly now?: () => number;
  /** How long a written journal or a late photo is left quiet (JOURNAL_QUIET_MS unless a test's). */
  readonly quiet?: number;
}

const words = (defect: unknown): string => (defect instanceof Error ? defect.message : String(defect));

/** Whether his photos are loaded now (true with the photos module off, or no library loadable on this machine: there is nothing to wait for). */
export const photosLoaded = (): Effect.Effect<boolean> =>
  photoLibrary.pipe(
    Effect.flatMap((photos) => (Option.isSome(photos) ? photos.value.between(0, 1).pipe(Effect.map((shown) => shown !== null)) : Effect.succeed(true))),
  );

/** Whether his photos' places are loaded now (facts alone, never waking lazy thumbnail loading). */
export const photoPlacesLoaded = (): Effect.Effect<boolean> =>
  photoPlacesLibrary.pipe(
    Effect.flatMap((places) => (Option.isSome(places) ? places.value.between(0, 1).pipe(Effect.map((shown) => shown !== null)) : Effect.succeed(true))),
  );

/** The hangouts of `day` on `calendar` as one text: which, when and with whom, by number. */
export const hangoutsText = (day: string, calendar: Pick<ModuleCalendar, "rowsBetween">): string => {
  const { from, to } = dayWindow(day);
  return JSON.stringify(calendar.rowsBetween(from, to, ["hangout"]).map((row) => [row.origin, row.nativeId, row.at, row.atEnd, row.people]));
};

/** Waits for his photos to be loaded (`loaded`), at most PHOTOS_WAIT_MS by `now`; whether they are. */
export const waitForPhotos = (loaded: () => Effect.Effect<boolean>, now: () => number = Date.now): Effect.Effect<boolean> =>
  Effect.gen(function* () {
    const until = now() + PHOTOS_WAIT_MS;
    for (;;) {
      if (yield* loaded()) return true;
      if (now() >= until) return false;
      yield* Effect.sleep(PHOTOS_LOOK_MS);
    }
  });

/** Who hears of a day whose close moved (tellMoved), in this process: each running nightly job. */
const movedListeners = new Set<(day: string) => void>();

/** Tells each running nightly job that `day`'s span changed: its close, or the day before's, moved (module.ts's `refileDay`). */
export const tellMoved = (day: string): void => {
  for (const listener of movedListeners) listener(day);
};

/** The days tellMoved tells while the stream runs: TriggerDeps' `moved`. */
export const closeMoved: Stream.Stream<string> = Stream.callback<string>((queue) =>
  Effect.acquireRelease(
    Effect.sync(() => {
      const listener = (day: string) => void Queue.offerUnsafe(queue, day);
      movedListeners.add(listener);
      return listener;
    }),
    (listener) => Effect.sync(() => movedListeners.delete(listener)),
  ),
);

/** The nightly job while the server runs: each trigger (1 to 7 above) while it is on. Never fails, and a trigger that breaks stops none of the others. */
export const nightlyWork = (deps: TriggerDeps): Effect.Effect<void> =>
  Effect.scoped(
    Effect.gen(function* () {
      const now = deps.now ?? Date.now;
      const quiet = deps.quiet ?? JOURNAL_QUIET_MS;
      const later = yield* FiberMap.make<string>();

      /** `work` with a defect said in the log as `what`'s, and nothing more: the trigger it is part of goes on. */
      const said = (what: string) => (work: Effect.Effect<void>): Effect.Effect<void> =>
        work.pipe(Effect.catchDefect((defect) => Effect.sync(() => deps.log(`${what} broke: ${words(defect)}`))));

      /** Whether `day`'s last run has it done. */
      const done = (day: string) => () => {
        const last = deps.store.runOf(day);
        return last !== null && dayDone(last);
      };

      /** Whether `day` ran again since its run `last`, and is done. */
      const doneSince = (day: string, last: DayRun) => () => deps.store.runOf(day)?.at !== last.at && done(day)();

      /** Each day his photos were not looked at on, run again once the models are here. */
      const nowLookable = Effect.suspend(() =>
        Effect.forEach(deps.modelsHere() ? deps.store.unlooked() : [], (day) => trigger(day, "the photo models are here now", () => deps.store.runOf(day)?.unlooked === null), { discard: true }),
      );

      /** Whether `day`'s last run finished with no error. */
      const finished = (day: string) => () => deps.store.runOf(day)?.error === null;

      /**
       * Runs `day` for `why`, said in the log, unless `over` says by the time its turn comes that another trigger ran it
       * as it needed meanwhile; a failed run is run again RETRY_MS later, RETRIES times, unless one ran it with no error first.
       */
      const trigger = (day: string, why: string, over: () => boolean = () => false): Effect.Effect<void> =>
        Effect.gen(function* () {
          if (!deps.store.nightly()) return;
          const loaded = yield* waitForPhotos(deps.photosLoaded, now);
          const run = yield* deps.runs.overUnless(day, loaded, over);
          if (run === null) return;
          deps.log(`${runLine(run)} (${why})`);
          if (run.error !== null && run.failures <= RETRIES) {
            yield* FiberMap.run(later, `${day}#${run.failures}`, sleepFor(RETRY_MS).pipe(Effect.andThen(trigger(day, `try ${run.failures + 1} after a failure`, finished(day)))));
          }
        }).pipe(said(`the reconcile of ${day}`));

      // 5. His holding list of a day, unless its run, still to come, will work it over; one that failed tried again as a run is.
      const list = (day: string, tries = 0): Effect.Effect<void> =>
        Effect.gen(function* () {
          if (!deps.held || !deps.store.nightly() || !deps.held.waiting().includes(day)) return;
          if (deps.store.runOf(day) === null && day >= addDays(calendarDayOf(now()), -CATCH_UP_DAYS)) return;
          const run = yield* deps.held.over(day);
          if (run.error !== null && tries < RETRIES) yield* FiberMap.run(later, `held:${day}#${tries}`, sleepFor(RETRY_MS).pipe(Effect.andThen(list(day, tries + 1))));
        }).pipe(said(`the holding list of ${day}`));
      const lists = Effect.suspend(() => Effect.forEach(deps.held?.waiting() ?? [], (day) => list(day), { discard: true }));

      // 6. The plans alone of a day again; one that failed tried again as a run is.
      const plansAgain = (day: string, journals: boolean, tries = 0): Effect.Effect<void> =>
        Effect.gen(function* () {
          if (!deps.late || !deps.store.nightly()) return;
          const run = yield* deps.late.over(day, journals);
          if (run.error !== null && tries < RETRIES) yield* FiberMap.run(later, `plans:${day}#${tries}`, sleepFor(RETRY_MS).pipe(Effect.andThen(plansAgain(day, journals, tries + 1))));
        }).pipe(said(`the plans of ${day}`));
      /** Whether `day`'s own run, still to come, will look at its plans. */
      const toRun = (day: string): boolean => day >= calendarDayOf(now()) || (deps.store.runOf(day) === null && day >= addDays(calendarDayOf(now()), -CATCH_UP_DAYS));
      /** The plans of `days` (null: of every day) with nothing to back them, looked at again once his photos' places are loaded. */
      const lookAgain = (days: readonly string[] | null): Effect.Effect<void> =>
        Effect.gen(function* () {
          if (!deps.late || !deps.store.nightly()) return;
          yield* waitForPhotos(deps.photoPlacesLoaded ?? deps.photosLoaded, now);
          const looked = (yield* deps.late.unbacked(days)).filter((day) => !toRun(day));
          for (const day of looked) yield* plansAgain(day, false);
          if (looked.length === 0) return;
          const left = new Set(yield* deps.late.unbacked(looked));
          deps.log(`looked again at the plans of ${looked.length} days that had one nothing backs: ${looked.filter((day) => !left.has(day)).length} have none now`);
        }).pipe(said("the look at plans a late source may back"));

      // 4. The server starting.
      const startUp = Effect.gen(function* () {
        for (const day of catchUpDays(deps.store, now())) yield* trigger(day, "caught up as the server started", done(day));
        yield* nowLookable;
        yield* lists;
        yield* lookAgain(null);
      }).pipe(said("the catch-up as the server started"));

      // 2. The 06:00 backstop, each morning: the day that closed and each other of the last days not done, or changed since it ran.
      const mornings = Effect.gen(function* () {
        for (;;) {
          yield* sleepUntil(calendarDayStart(addDays(calendarDayOf(now()), 1)));
          yield* Effect.gen(function* () {
            if (!deps.store.nightly()) return;
            for (const day of lastDays(now())) {
              const run = deps.store.runOf(day);
              if (run === null) yield* trigger(day, "it has no run yet", done(day));
              else if (run.error !== null) yield* trigger(day, "its last run failed", done(day));
              else if (!run.pictures) yield* trigger(day, "its last run was without pictures", done(day));
              else if ((yield* deps.fingerprint(day)) !== run.fingerprint) yield* trigger(day, "changed since its last run", doneSince(day, run));
              else deps.store.checked(day, now());
            }
            yield* nowLookable;
            yield* lists;
          }).pipe(said("the 06:00 backstop"));
        }
      });

      // The quiet wait of a written journal or a late photo is keyed, so a write within it starts it again; once it ends,
      // the run is handed to `running`, which a later write does not cut but closing the scope (the server stopping)
      // does: a run cut short keeps no run, and the next start catches its day up.
      const waiting = yield* FiberMap.make<string>();
      const running = yield* FiberSet.make();
      const afterQuiet = (key: string, work: Effect.Effect<void>) =>
        FiberMap.run(waiting, key, sleepFor(quiet).pipe(Effect.andThen(FiberSet.run(running, work)), Effect.asVoid));

      // 6. The days a source came late for, gathered until quiet. A day still open is left out: the phone sends it all day long, and its run is to come.
      const lateDays = new Set<string>();
      const late = (days: readonly string[]) =>
        Effect.gen(function* () {
          const closed = days.filter((day) => day < calendarDayOf(now()));
          if (!deps.late || closed.length === 0) return;
          for (const day of closed) lateDays.add(day);
          yield* afterQuiet("late", Effect.suspend(() => {
            const gathered = [...lateDays];
            lateDays.clear();
            return lookAgain(gathered);
          }));
        });
      const located = deps.late ? deps.late.located.pipe(Stream.runForEach(late)) : Effect.void;
      const hangouts = Effect.gen(function* () {
        const seen = new Map<string, string>();
        for (;;) {
          yield* Effect.gen(function* () {
            if (!deps.late || !deps.store.nightly()) return;
            const changed: string[] = [];
            for (const day of yield* deps.late.unbacked(null)) {
              const held = deps.late.hangouts(day);
              if (seen.has(day) && seen.get(day) !== held) changed.push(day);
              seen.set(day, held);
            }
            yield* late(changed);
          }).pipe(said("the look for hangouts logged late"));
          yield* sleepFor(HANGOUTS_LOOK_MS);
        }
      });

      // 1. His journal filed.
      const journals = deps.journals
        ? deps.journals.pipe(
            Stream.runForEach((day) =>
              afterQuiet(`journal:${day}`, Effect.gen(function* () {
                yield* trigger(day, "his journal was filed");
                const before = addDays(day, -1);
                const run = deps.store.runOf(before);
                if (run !== null && now() - run.at < RECENT_MS) yield* trigger(before, "the next day's journal was filed");
                else if (deps.late && !toRun(before) && (yield* deps.late.unbacked([before])).length > 0) yield* plansAgain(before, true);
              }).pipe(said(`the journal of ${day} filed`))),
            ),
          )
        : Effect.void;

      // 7. A day whose close moved: each that ran, run again once quiet, by its span as it is now, unless another trigger
      // ran it since (the journal's re-file tells its days as journals filed, trigger 1, as it tells the move).
      const moved = deps.moved
        ? deps.moved.pipe(
            Stream.runForEach((day) => {
              const run = deps.store.runOf(day);
              return run === null ? Effect.void : afterQuiet(`moved:${day}`, trigger(day, "its close moved", doneSince(day, run)));
            }),
          )
        : Effect.void;

      // 3. A load of his library: the photos he deleted taken out, and each day it gained photos on that ran, run again.
      const loads = deps.photoLoads
        ? deps.photoLoads.pipe(
            Stream.runForEach((days) =>
              Effect.gen(function* () {
                yield* deps.gone();
                for (const day of days) {
                  if (deps.store.runOf(day) === null) continue;
                  yield* afterQuiet(`photos:${day}`, trigger(day, "photos of it came in late"));
                }
                yield* late(days.filter((day) => deps.store.runOf(day) === null));
              }).pipe(said("a load of his photos")),
            ),
          )
        : Effect.void;

      // 5. A detail told to his holding list, or changed on it.
      const told = deps.held ? deps.held.changes.pipe(Stream.runForEach((day) => afterQuiet(`held:${day}`, list(day)))) : Effect.void;

      yield* Effect.all([startUp, mornings, journals, moved, loads, told, located, ...(deps.late ? [hangouts] : [])], { concurrency: "unbounded", discard: true });
    }),
  );
