// The day reconcile's server half (sdk/server.ts's defineModule): once his journal for a day is filed, and at 06:00 as
// a backstop, each of his days (from one close to the next: 06:00, or where that morning's sleep closed it) is worked over (server/run.ts) by the design of 5 December 2026: his
// photos joined to the events they show (meals, workouts, plans, hangouts, calls), the meals his journal tells of filed,
// every meal timed by its first photo, his journal's word on his plans kept and what his location and sleep say of the
// rest, what he told an agent of the day (his holding list) given to the events it is about, and what disagrees or has
// no event asked of him. The archive's AI (the SDK's AiService) reads his words; his photos are looked
// at on this machine alone, by SigLIP2 and Gemma (server/look.ts, server/models.ts), never by the archive's AI;
// everything else is plain rules. It reads and writes through the owning modules' services alone (services.ts: the
// journal's, the logbook's, the exercise module's, the photos module's, the plans module's), each optional: a day runs
// with whatever is on.
//
//   database   reconcile.sqlite (server/db.ts): its runs, every event's sources, what it made, the photos he took out,
//              the conflicts and his answers, his holding list
//   routes     the Events page's Reconcile and an event's sources, his answers, and the command's (server/http.ts)
//   agents     reconcile_day and reconcile_settle (server/agents.ts), and his holding list's: reconcile_hold, reconcile_held,
//              reconcile_held_change and reconcile_held_remove (server/heldAgents.ts)
//   work       its triggers while the server runs (server/schedule.ts): his journal filed, the 06:00 backstop, late
//              photos, the start-up catch-up, a detail told of a day that ran, a source that came late for a plan, a day
//              whose close moved (refileDay, the core's re-file, telling it), each only while the nightly job is on (off until he switches it on,
//              `npm run module -- reconcile nightly on`); and the photos gone from his library taken out at each load
//   fixtures   the testing data's marker, with the nightly job on: the made-up day run with stand-ins for the AI
//              (fixtures/madeUpDay.ts)
//   demo       the answers its pages ask of that made-up day's run, kept for the static demo (server/demoRecord.ts)
//
// Its command is cli.ts (`npm run module -- reconcile`); README.md says what the module is.

import type { DatabaseSync } from "node:sqlite";
import { addDays, AiService, calendarDayOf, defineModule, Effect, Option, type Ai, type ModuleLive } from "life-archive/sdk/server.ts";
import { isMadeUp, madeUpDayAi, writeMadeUpDay } from "./fixtures/madeUpDay.ts";
import { reconcileAgents } from "./server/agents.ts";
import { RECONCILE_DATABASE } from "./server/db.ts";
import { recordReconcile } from "./server/demoRecord.ts";
import { fingerprintOf } from "./server/fingerprint.ts";
import { ReconcileHere } from "./server/here.ts";
import { reconcileRoute } from "./server/http.ts";
import { localLook } from "./server/look.ts";
import { localModels, lookSetup } from "./server/models.ts";
import { RECONCILE_PRIVACY } from "./server/privacy.ts";
import { runLine } from "./server/run.ts";
import { closeMoved, hangoutsText, nightlyWork, photoPlacesLoaded, photosLoaded, tellMoved } from "./server/schedule.ts";
import { ReconcileStore } from "./server/store.ts";
import { DayPlans, JournalDays, PhotoPictures } from "./services.ts";
import { RECONCILE } from "./wire.ts";

const log = (line: string) => console.log(`[reconcile] ${line}`);

/** The look at his photos on this machine's models, found again at each look. */
const look = localLook(() => localModels(lookSetup()));

/** The reconcile of the database this server opened, made the first time a route, a tool or the work asks for it. */
let held: { db: DatabaseSync; here: ReconcileHere } | null = null;
const hereOf = (db: DatabaseSync, calendar: ModuleLive["calendar"]) => (ai: Ai): ReconcileHere => {
  if (held?.db !== db) held = { db, here: new ReconcileHere(db, ai, look, calendar, log) };
  return held.here;
};

export default defineModule({
  id: RECONCILE,
  database: RECONCILE_DATABASE,
  routes: ({ db, calendar }) => reconcileRoute(hereOf(db, calendar), calendar),
  agents: ({ db, calendar }) => reconcileAgents(hereOf(db, calendar), calendar),
  work: ({ db, folder, calendar }) =>
    Effect.gen(function* () {
      const here = hereOf(db, calendar)(yield* AiService);
      const photos = yield* Effect.serviceOption(PhotoPictures);
      const journal = yield* Effect.serviceOption(JournalDays);
      const plans = yield* Effect.serviceOption(DayPlans);
      // Over a testing folder (its marker says so), the stand-ins in place of the AI, and the made-up day run as the
      // server starts, once the photos module has painted its photographs.
      if (yield* Effect.promise(() => isMadeUp(folder))) {
        here.standIn(madeUpDayAi);
        if (Option.isSome(photos)) {
          for (let tries = 0; tries < 60 && (yield* photos.value.between(0, 1)) === null; tries++) yield* Effect.sleep(500);
        }
        log(runLine(yield* here.over(addDays(calendarDayOf(Date.now()), -1))));
      } else {
        const missing = lookSetup().missing;
        if (missing !== null) log(`his photos cannot be looked at on this machine, so a run leaves them unjoined, and each such day runs again once they can: ${missing}`);
        if (Option.isSome(photos) && !(yield* photos.value.canLoad)) log("no Photos library can be loaded on this machine (it is not a Mac), so each day runs as with the photos module off: done without his pictures, waiting for none");
      }
      if (!here.store.nightly()) log("the nightly job is off: days run by hand alone (`npm run module -- reconcile day <day>`) until `npm run module -- reconcile nightly on`");
      yield* nightlyWork({
        runs: here.runs,
        store: here.store,
        log,
        fingerprint: (day) => fingerprintOf(day, calendar),
        photosLoaded,
        photoPlacesLoaded,
        modelsHere: () => lookSetup().missing === null,
        ...(Option.isSome(journal) ? { journals: journal.value.changes } : {}),
        moved: closeMoved,
        ...(Option.isSome(photos) ? { photoLoads: photos.value.changes } : {}),
        gone: () => Effect.asVoid(here.gone()),
        held: { changes: here.heldChanges, waiting: () => here.store.held.daysWaiting(), over: (day) => here.heldOver(day) },
        ...(Option.isSome(plans)
          ? { late: { located: plans.value.located, unbacked: plans.value.unbacked, hangouts: (day) => hangoutsText(day, calendar), over: (day, journals) => here.plansOver(day, journals) } }
          : {}),
      });
    }),
  // A day whose close moved: it and the next run again, each that ran, by the nightly job (server/schedule.ts's trigger 7).
  refileDay: ({ db }) => (refile, apply) =>
    Effect.sync(() => {
      const store = new ReconcileStore(db);
      const days = [refile.day, addDays(refile.day, 1)].filter((day) => store.runOf(day) !== null);
      if (days.length === 0) return [];
      if (!store.nightly()) return [`${days.join(" and ")} ran by ${days.length === 1 ? "its" : "their"} old span; the nightly job is off, so run ${days.length === 1 ? "it" : "them"} again by hand (npm run module -- reconcile day <day>)`];
      if (!apply) return [`would run the day reconcile of ${days.join(" and ")} again, once quiet`];
      for (const day of days) tellMoved(day);
      return [`the day reconcile of ${days.join(" and ")} runs again once quiet`];
    }),
  fixtures: {
    what: "the made-up day's marker, with the nightly job on: the reconcile run over the photos module's made-up day with stand-ins for the AI",
    write: async (dataDir, { db }) => writeMadeUpDay(dataDir, db),
  },
  privacy: RECONCILE_PRIVACY,
  // The static demo keeps what its Reconcile and an event's drawer ask of the made-up day's run (docs/demo.md).
  demo: { record: recordReconcile },
});
