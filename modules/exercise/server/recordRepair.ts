// Fitness's one-time repair of what the core's record of edits still holds of the workouts deleted before a delete
// took it with it. A workout corrected on the Workouts table is in the core's record of edits (its sport, start, end
// and distance, before and after); a delete forgets every copy's key in the calendar it was lent (delete.ts), and that
// forget now blanks the record of those copies too (sdk/server.ts's ModuleCalendar). A delete made before it did left
// the record as it was. So, once, as the module is composed (module.ts's `events`, which every start that
// opens the archive asks), the keys of every copy a tombstone names (deletedWorkouts.ts: a copy's source and the
// source's own id for it, which are its key in the calendar and the record) are forgotten again, which blanks what the
// record holds of them and leaves the calendar as it is (they are no longer in it). Behind a flag in the module's own
// meta, set once it is done. It never stops the module: one that fails (the archive not open, its database busy) is
// said on standard error, and tried again at the next start.

import { getMeta, setMeta, type ModuleLive, type ModuleStore } from "life-archive/sdk/server.ts";

/** The module's meta key saying the repair is done, and when (ms). */
export const RECORD_REPAIRED = "deleted_record_blanked";

/** The repair, unless it has been done: the tombstones' keys forgotten, then the flag set. */
export function blankDeletedRecordOnce({ db, calendar }: Pick<ModuleStore, "db"> & Pick<ModuleLive, "calendar">, now = Date.now()): void {
  try {
    if (getMeta(db, RECORD_REPAIRED) !== null) return;
    const keys = (db.prepare("SELECT origin, native_id FROM deleted_workout ORDER BY origin, native_id").all() as Array<{ origin: string; native_id: string }>)
      .map((row) => ({ origin: row.origin, nativeId: row.native_id }));
    if (keys.length > 0) calendar.forget(keys);
    setMeta(db, RECORD_REPAIRED, String(now));
  } catch (error) {
    console.error(
      `Fitness could not yet blank what the core's record of edits keeps of the workouts deleted before it blanked them (${error instanceof Error ? error.message : String(error)}): it tries again at the next start.`,
    );
  }
}
