// The WalksAndRides service the location history offers (../services.ts): the walks his phone's motion shows over a span
// and how each stands, one he is still asked of confirmed as a walk, and his word on a walk or ride kept and written.
// The day reconcile asks for it (modules/reconcile/): it confirms a walk he is asked of on a day when his journal for that
// day says he walked, and never makes one, so a walk is never logged without the phone's data behind it. The exercise
// module asks for it where he says in the Workouts table's drawer what a walk or ride counts as (modules/exercise/).

import type { DatabaseSync } from "node:sqlite";
import { Clock, Effect, Layer } from "life-archive/sdk/server.ts";
import { WalksAndRides } from "../services.ts";
import { isWalkId } from "./outings.ts";
import { loggedOver, loggedSpan, recordNamed, walksAndRides } from "./walksAndRides.ts";
import { sayAndWrite } from "./writer.ts";

/** The service over the module's database `db`. */
export const walksService = (db: DatabaseSync): WalksAndRides["Service"] => ({
  walks: (from, to) =>
    Effect.gen(function* () {
      const logged = yield* loggedOver(loggedSpan(from, to));
      return walksAndRides(db, yield* Clock.currentTimeMillis, from, to, logged)
        .filter((one) => isWalkId(one.id) && one.family === "walk")
        .map(({ id, start, end, meters, standing }) => ({ id, start, end, meters, standing }));
    }).pipe(Effect.catchTag("UnavailableError", () => Effect.succeed([]))),
  confirm: (id) =>
    Effect.gen(function* () {
      const walk = yield* recordNamed(db, yield* Clock.currentTimeMillis, id);
      if (walk?.standing !== "asked") return false;
      yield* sayAndWrite(db, [id], "walk");
      return true;
    }).pipe(Effect.catchTags({ NotFoundError: () => Effect.succeed(false), UnavailableError: () => Effect.succeed(false) })),
  say: (id, word, unless) =>
    sayAndWrite(db, [id], word, unless).pipe(
      Effect.map(([change]) => ({ before: change!.before, after: change!.after })),
      Effect.catchTags({ NotFoundError: (error) => Effect.succeed({ refused: error.message }), UnavailableError: (error) => Effect.succeed({ refused: error.message }) }),
    ),
});

/** The service's layer over the module's database `db`. */
export const walksLayer = (db: DatabaseSync): Layer.Layer<WalksAndRides> => Layer.succeed(WalksAndRides, walksService(db));
