// What a run saw of a day, in one hash: the ids of his photos of the day (or that none were loaded), when the day's and
// the next day's journals were written, the walks his phone recorded on the day and how each stands (walks.ts; worked out as
// they are read, so in no calendar row), what the plans module's rule says now of each plan of the day and which have a
// place still to look for (a plan that had not ended when the day ran, and location that came in after, each change
// what it says: the captain's 9 December 2026), and the calendar's rows of the day from the modules a run reads (what he
// logged, his workouts, his plans and his word on them, his hangouts and calls, his sleep: each row's key, kind, times
// and facts). Worked out as a run ends, after its own writes, so the 06:00 look finds a day changed only when something
// else changed it (a photo added, an entry logged after the journal, a workout synced, a plan ended, location or a walk
// the phone's data showed late), and runs it again then; an unchanged day is marked done with no question to the AI.
// Reads no content: rows carry none, a walk is known by its id and how it stands, and a journal by its file's time alone.

import { createHash } from "node:crypto";
import { Effect, Option } from "effect";
import { addDays, type ModuleCalendar } from "life-archive/sdk/server.ts";
import { DayPlans, JournalDays, PhotoPictures } from "../services.ts";
import { walksRecorded } from "./walks.ts";
import { dayWindow } from "./words.ts";

/** The modules whose rows of a day a run reads. */
export const READ_MODULES: readonly string[] = ["logbook", "exercise", "plans", "friend-map", "sleep"];

/** The hash of what `day` holds now for a run. */
export const fingerprintOf = (day: string, calendar: Pick<ModuleCalendar, "rowsBetween">): Effect.Effect<string> =>
  Effect.gen(function* () {
    const { from, to } = dayWindow(day);
    const photos = yield* Effect.serviceOption(PhotoPictures);
    const shown = Option.isSome(photos) ? yield* photos.value.between(from, to) : null;
    const journals = yield* Effect.serviceOption(JournalDays);
    const written = Option.isSome(journals)
      ? yield* Effect.forEach([day, addDays(day, 1)], (one) => journals.value.writtenAt(one).pipe(Effect.catch(() => Effect.succeed(null))))
      : [];
    const walks = (yield* walksRecorded(from, to)).map((walk) => [walk.id, walk.standing]);
    const plans = yield* Effect.serviceOption(DayPlans);
    const judged = Option.isNone(plans)
      ? []
      : [
          (yield* plans.value.checked(from, to)).map((plan) => [plan.id, plan.rule, plan.why, plan.evidence]),
          (yield* plans.value.unplaced(from, to)).map((plan) => plan.id),
        ];
    const rows = calendar
      .rowsBetween(from, to)
      .filter((row) => READ_MODULES.includes(row.module))
      .map((row) => [row.module, row.origin, row.nativeId, row.kind, row.at, row.atEnd, row.facts]);
    const hash = createHash("sha256");
    hash.update(JSON.stringify([Option.isNone(photos) ? "off" : shown === null ? "unloaded" : shown.filter((photo) => photo.own).map((photo) => photo.id), written, walks, judged, rows]));
    return hash.digest("hex");
  });
