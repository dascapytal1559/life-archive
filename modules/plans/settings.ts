// The plans module's own settings, settings.json's `plans` (docs/settings.md's "A module's own settings"; the README
// lists them):
//
//   unprovenFrom  the day from which a plan nothing has confirmed is shown on the calendar as unproven, dotted
//                 (server/standing.ts); before it, such a plan is only a plan, which his calendar's history leaves out.
//                 The captain (5 December 2026): "show it as the dotted unproven event, but only from now on, let's not
//                 litter our history with it". Left out, it is the day the archive first read his calendar: from then on
//                 is "now on" for an archive that never said.
//   backedOnly    the calendars (each by its name or Google's id for it) whose events show only once something of his
//                 backs them: his journal, his photographs, his location, an outing he logged or his own word. An event
//                 nothing backs is left out rather than dotted, whatever unprovenFrom says; `upcoming` says what one
//                 that has not ended does: "hide" (the default) leaves it out too, "dotted" shows it dotted until it
//                 ends. The captain (21 December 2026), of a calendar shared with someone: "can we remove events in my
//                 shared calendar ... unless I confirm (meaning that I have photos or journals or location data to back
//                 it up)". Empty by default; a calendar not named keeps the rule above.
//   placeLookup   the Nominatim a plan's venue is looked up on by its words (server/lookup.ts): its address, or false
//                 for none, so no plan is placed by its words; left out, OpenStreetMap's own.

import type { DatabaseSync } from "node:sqlite";
import { dayKey, moduleSettings, Schema, type Settings } from "life-archive/sdk/server.ts";
import { NOMINATIM } from "./server/lookup.ts";
import type { PlanRows } from "./server/plans.ts";
import { PLANS } from "./wire.ts";

/** A calendar whose events show only once backed, and what its events still to end do. */
const BackedOnlySchema = Schema.Struct({
  calendar: Schema.NonEmptyString,
  upcoming: Schema.optionalKey(Schema.Literals(["hide", "dotted"])),
});

/** settings.json's `plans`: every key optional, each at its default when left out. */
export const PlansSettingsSchema = Schema.Struct({
  unprovenFrom: Schema.optionalKey(Schema.String.check(Schema.isPattern(/^\d{4}-\d{2}-\d{2}$/))),
  backedOnly: Schema.optionalKey(Schema.Array(BackedOnlySchema)),
  placeLookup: Schema.optionalKey(Schema.Union([Schema.Literal(false), Schema.String.check(Schema.isPattern(/^https?:\/\/[^\s]+$/))])),
});

/** The plans module's section of the settings `from` (this process's, unless given). */
export const plansSettings = (from?: Settings): typeof PlansSettingsSchema.Type => moduleSettings(PLANS, PlansSettingsSchema, from);

/**
 * The day (YYYY-MM-DD) from which a plan not confirmed is shown unproven: `plans.unprovenFrom` in `settings`, else the
 * day of the first read of his calendar kept in `db` (its connector's first run), else `today` (none read yet).
 */
export function unprovenFromOf(db: DatabaseSync, settings: typeof PlansSettingsSchema.Type, today: () => number = Date.now): () => string {
  if (settings.unprovenFrom !== undefined) {
    const day = settings.unprovenFrom;
    return () => day;
  }
  return () => {
    const first = (db.prepare("SELECT min(started_at) AS at FROM source").get() as { at: number | null } | undefined)?.at ?? null;
    return dayKey(first ?? today());
  };
}

/** The map a plan's venue is looked up on, by `settings` (this process's, unless given): its address, or null when switched off. */
export const placeLookupOf = (settings: typeof PlansSettingsSchema.Type = plansSettings()): string | null =>
  settings.placeLookup === false ? null : (settings.placeLookup ?? NOMINATIM);

/** The plans of each database as rows (server/plans.ts's PlanRows), by this process's settings, made the first time asked. */
const held = new WeakMap<DatabaseSync, PlanRows>();

/** The plans of the module's database `db` as rows, by this process's settings: what the calendar's rows, the connector's import, the tools and the service read. */
export function planRowsOf(db: DatabaseSync): PlanRows {
  let rows = held.get(db);
  if (!rows) {
    const settings = plansSettings();
    held.set(db, (rows = { db, unprovenFrom: unprovenFromOf(db, settings), backedOnly: settings.backedOnly }));
  }
  return rows;
}
