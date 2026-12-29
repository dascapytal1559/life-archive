// The habit list and the ticks, as the Daily tab changes them (http.ts's POSTs; ../wire.ts's HabitListChange):
// each a request of ritualctl's own (agents.ts's ritualctl), so rituals' rules, revisions, backups and audit stay its
// own. A habit is added with its name and measure (rituals makes its id from the name and asks it from today), renamed,
// moved, given or relieved of a due-by time, stopped (until: its past days stay, later days are not asked) or asked
// again. Its words come from the owner on their own page; the request says so.

import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { Effect, InvalidInputError, UnavailableError, type ModuleContext, type ModuleLive } from "life-archive/sdk/server.ts";
import type { HabitListAnswer, HabitListChange, RitualsHabit } from "../wire.ts";
import { ritualctl } from "./agents.ts";
import { ritualsTicker } from "./edits.ts";
import { ritualsRows } from "./calendar.ts";
import { readRitualsNow, ritualsRoot } from "./view.ts";

const CHANGE_KEYS = ["name", "doing", "position", "due_by", "until"] as const;

/** The list as rituals has it now, each habit with its revision. */
export const listOf = (folder: string) =>
  Effect.map(ritualctl(folder, { op: "habits" }), (answer) => ((answer as { records?: unknown }).records ?? []) as Array<RitualsHabit & { revision: number }>);

/** A change to the list, made, and the list after it; or rituals' refusal in its own words. */
export const changeHabits = ({ folder, calendar }: Pick<ModuleContext & ModuleLive, "folder" | "calendar">, change: unknown): Effect.Effect<HabitListAnswer, InvalidInputError> =>
  Effect.gen(function* () {
    const given = (change ?? {}) as Partial<HabitListChange> & Record<string, unknown>;
    const said = { request_id: `life-archive-habits-${randomUUID().slice(0, 8)}`, source_text: "Changed by the owner in the habit list on the life archive's Daily tab." };
    let request: Record<string, unknown>;
    if (given.op === "add") {
      if (typeof given.name !== "string" || given.name.trim() === "") return yield* new InvalidInputError("a habit needs a name");
      if (given.measure !== "tick" && given.measure !== "seconds") return yield* new InvalidInputError("a habit is ticked, or measured in seconds");
      request = { op: "habit_add", record: { name: given.name.trim(), measure: given.measure, ...(given.due_by ? { due_by: given.due_by } : {}) }, ...said };
    } else if (given.op === "change") {
      const patch = (given.patch ?? {}) as Record<string, unknown>;
      if (typeof given.id !== "string" || !Number.isInteger(given.revision) || Object.keys(patch).length === 0 || Object.keys(patch).some((key) => !(CHANGE_KEYS as readonly string[]).includes(key)))
        return yield* new InvalidInputError(`a change names a habit's id and revision and changes ${CHANGE_KEYS.join(", ")}`);
      request = { op: "correct", entity: "habits", id: given.id, patch, expected_revision: given.revision, reason: "The owner changed the habit list", ...said };
    } else return yield* new InvalidInputError("a change adds a habit or changes one");
    const done = yield* ritualctl(folder, request).pipe(Effect.result);
    if (done._tag === "Failure") return { state: "refused", reason: done.failure.message } satisfies HabitListAnswer;
    yield* Effect.try({
      try: () => {
        const view = readRitualsNow(folder);
        if (view) calendar.replace(ritualsRows(view));
      },
      catch: (error) => error as Error,
    }).pipe(Effect.catch((error) => Effect.logWarning(`rituals: the habit list changed, but the calendar's rows were not refreshed: ${error.message}`)));
    const listed = yield* listOf(folder).pipe(Effect.result);
    if (listed._tag === "Failure") return { state: "saved", reason: `Saved, but the list could not be read after it (${listed.failure.message}). Close and reopen the list to see it.` } satisfies HabitListAnswer;
    return { state: "ok", habits: listed.success } satisfies HabitListAnswer;
  });

/** The list's answer for GET: the habits with their revisions (none in an archive that has never kept rituals), or why rituals could not say. */
export const habitListAnswer = (folder: string): Effect.Effect<HabitListAnswer> =>
  (existsSync(ritualsRoot(folder)) ? listOf(folder) : Effect.succeed([])).pipe(
    Effect.map((habits): HabitListAnswer => ({ state: "ok", habits })),
    Effect.catch((error) => Effect.succeed<HabitListAnswer>({ state: "refused", reason: error.message })),
  );

/** A tick from the tab: `{date, habit, done}`, the tap's moment its time. */
export const tickHabit = (context: Pick<ModuleContext & ModuleLive, "folder" | "calendar">, body: unknown, now: number) =>
  Effect.gen(function* () {
    const given = (body ?? {}) as { date?: unknown; habit?: unknown; done?: unknown };
    if (typeof given.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(given.date) || typeof given.habit !== "string" || typeof given.done !== "boolean")
      return yield* new InvalidInputError("a tick is {date, habit, done}");
    const at = new Date(Math.floor(now / 1000) * 1000).toISOString().replace(".000Z", "Z");
    return yield* ritualsTicker(context)(given.date, given.habit, given.done, at).pipe(
      Effect.catchTag("UnavailableError", (error: UnavailableError) => Effect.fail(new InvalidInputError(error.message))),
    );
  });
