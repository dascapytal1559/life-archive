// The day reconcile of the archive's folder a server opened: its store (store.ts), its one-at-a-time runner
// (schedule.ts's Runs) over the archive's AI and this machine's look at his photos (ai.ts, look.ts) or the stand-ins a testing folder's made-up day is run with
// (../fixtures/madeUpDay.ts), its dry run (dryRun.ts), and before each run and at each load the photos gone from his
// library taken out (gone.ts) and those of a workout gone from the calendar moved to the one that covers their time
// (exercise.ts's followWorkouts); a look that breaks changes nothing more and is said in the log.

import type { DatabaseSync } from "node:sqlite";
import { Effect, Queue, Stream } from "effect";
import type { Ai, ModuleCalendar } from "life-archive/sdk/server.ts";
import type { DayPlan, HeldDayRun, PlansDayRun } from "../wire.ts";
import { aiDay, counted, type DayAi } from "./ai.ts";
import type { Look } from "./look.ts";
import { planDay } from "./dryRun.ts";
import { followWorkouts } from "./exercise.ts";
import { dropGone, goneLine, type GoneReport } from "./gone.ts";
import { heldRunLine } from "./held.ts";
import { plansRunLine, runDay, runHeldDay, runPlansDay } from "./run.ts";
import { Runs } from "./schedule.ts";
import { ReconcileStore, type DayRun } from "./store.ts";

export class ReconcileHere {
  readonly store: ReconcileStore;
  readonly runs: Runs;
  /** Each day a detail of his holding list is told of, or changed, while the stream runs: what works that day's list over (schedule.ts). */
  readonly heldChanges: Stream.Stream<string> = Stream.callback<string>((queue) =>
    Effect.acquireRelease(
      Effect.sync(() => {
        const listener = (day: string) => void Queue.offerUnsafe(queue, day);
        this.heldListeners.add(listener);
        return listener;
      }),
      (listener) => Effect.sync(() => void this.heldListeners.delete(listener)),
    ),
  );
  private readonly heldListeners = new Set<(day: string) => void>();
  private readonly calendar: Pick<ModuleCalendar, "rowsAt" | "rowsBetween" | "peopleNamed">;
  private readonly log: (line: string) => void;
  private ai: DayAi;

  constructor(db: DatabaseSync, ai: Ai, look: Look, calendar: Pick<ModuleCalendar, "rowsAt" | "rowsBetween" | "peopleNamed">, log: (line: string) => void) {
    this.store = new ReconcileStore(db);
    this.calendar = calendar;
    this.log = log;
    this.ai = aiDay(ai, look);
    this.runs = new Runs((day, pictures) => Effect.suspend(() => Effect.andThen(this.settlePhotos(false), runDay(this.parts(pictures), day))));
  }

  private parts(pictures: boolean) {
    const asked = { calls: 0 };
    return { store: this.store, ai: counted(this.ai, asked), calendar: this.calendar, pictures, asked };
  }

  /** The photos gone from his library taken out of their events (with `force`, past the guard against a library read wrong), and those of a workout gone moved to the one covering their time; each said in the log. */
  private settlePhotos(force: boolean): Effect.Effect<GoneReport | null> {
    const follow = Effect.suspend(() => followWorkouts(this.store, (entry) => this.calendar.rowsAt([entry]).length > 0)).pipe(
      Effect.tap((moved) => Effect.sync(() => { if (moved > 0) this.log(`photos of a workout gone from the calendar: ${moved} moved to the workout covering their time`); })),
      Effect.catchDefect((defect) => Effect.sync(() => this.log(`the look for photos of a workout gone broke: ${defect instanceof Error ? defect.message : String(defect)}`))),
    );
    return dropGone(this.store, force).pipe(
      Effect.catchDefect((defect) => Effect.succeed({ skipped: `the look broke: ${defect instanceof Error ? defect.message : String(defect)}` })),
      Effect.tap((report) =>
        Effect.sync(() => {
          const line = goneLine(report);
          if (line !== null) this.log(line);
        }),
      ),
      Effect.tap(follow),
    );
  }

  /** The run over `day` now, once any under way has ended. */
  over(day: string, pictures = true): Effect.Effect<DayRun> {
    return this.runs.over(day, pictures);
  }

  /**
   * The run of `day`'s plans alone now (run.ts's runPlansDay), once any under way has ended; said in the log by its
   * counts. Without his `journals`, for a source that came late, it is said only when it asked, placed or folded
   * something: as the server starts every day with a plan nothing backs is looked at so.
   */
  plansOver(day: string, journals = true): Effect.Effect<PlansDayRun> {
    return this.runs.alone(
      Effect.suspend(() => runPlansDay(this.parts(false), day, journals)).pipe(Effect.tap((run) => Effect.sync(() => { if (journals || run.error !== null || run.calls + run.placed.length + run.folded > 0) this.log(plansRunLine(run)); }))),
    );
  }

  /** Says his holding list of `day` changed. */
  heldChanged(day: string): void {
    for (const listener of this.heldListeners) listener(day);
  }

  /** `day`'s holding list worked over now (run.ts's runHeldDay), once any run under way has ended; said in the log by its counts, when it had an item to work on. */
  heldOver(day: string): Effect.Effect<HeldDayRun> {
    return this.runs.alone(
      Effect.suspend(() => runHeldDay(this.parts(false), day)).pipe(
        Effect.tap((run) => Effect.sync(() => { if (run.error !== null || run.heldJoined + run.heldMade + run.heldAsked > 0) this.log(heldRunLine(run)); })),
      ),
    );
  }

  /** What a run would do over `day`, nothing done (dryRun.ts): no photos gone taken out first, no run kept. */
  dryRun(day: string): Effect.Effect<DayPlan> {
    return this.runs.alone(Effect.suspend(() => planDay(this.parts(true), day)));
  }

  /** The photos gone taken out, once any run under way has ended: at each load, and by hand. */
  gone(force = false): Effect.Effect<GoneReport | null> {
    return this.runs.alone(this.settlePhotos(force));
  }

  /** Runs with `ai` in place of the archive's (a testing folder's stand-ins). */
  standIn(ai: DayAi): void {
    this.ai = ai;
  }
}
