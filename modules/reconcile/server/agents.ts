// The day reconcile's tools at the archive's MCP door (docs/agents.md):
//
//   reconcile_day     facts  how the reconcile of some days went: for each, whether it ran, when, which journals it
//                            read, whether it saw his photos, why it did not finish, whether the day is done, its counts,
//                            and the conflicts that wait for his answer (what he said, what the data says, the two
//                            answers), and the details of his holding list no event was found for, each a question; what the morning briefing's not-reconciled line and its questions come from
//   reconcile_settle  write  his answer to a conflict, as he gave it to the agent, with his words: made at once
//                            (settle.ts), as the Events page's Reconcile makes it
//
// and his holding list's four (heldAgents.ts): reconcile_hold, reconcile_held, reconcile_held_change, reconcile_held_remove.
//
// The events it filed are his events, read through the tools of the modules that keep them (the logbook's, the plans
// module's); a photo's picture, sensitive, through photos_pictures_content alone, once he approves it. Nothing here shows a picture.

import { addDays, AiService, calendarDayOf, Clock, defineTool, type Ai, Effect, isDay, isoAt, Schema, ToolRefused, type AgentTool, type ModuleAgents, type ModuleCalendar } from "life-archive/sdk/server.ts";
import type { ConflictAnswer } from "../wire.ts";
import type { ReconcileHere } from "./here.ts";
import { heldAgents, heldAsked } from "./heldAgents.ts";
import type { RunUnderWay } from "./schedule.ts";
import { ANSWERS, NotSettled, settle } from "./settle.ts";
import { conflictShown, eventNow, runShown } from "./shown.ts";

/** The most days one call reads. */
export const MOST_DAYS = 14;

const Day = (what: string) => Schema.String.annotate({ description: `${what}: a day, YYYY-MM-DD (the archive's day, from one close to the next: 06:00, or where that morning's sleep closed it).` });

/** The module's tools over the reconcile of the archive's folder (`here`, given the archive's AI). */
export function reconcileAgents(here: (ai: Ai) => ReconcileHere, calendar: Pick<ModuleCalendar, "rowsAt">): ModuleAgents<AiService> {
  const label = (entry: Parameters<typeof eventNow>[1]) => eventNow(calendar, entry).label;
  const tools: AgentTool<AiService>[] = [
    defineTool({
      name: "reconcile_day",
      title: "How the day reconcile went",
      description: [
        `How the day reconcile went over the archive days from \`from\` to \`to\` (both YYYY-MM-DD, at most ${MOST_DAYS} days; yesterday when neither is given), oldest first.`,
        "The reconcile runs once his journal for a day is filed, and at 06:00 as the day closes when it did not or the day changed since: it joins his photos to the events they show (meals, workouts, plans, hangouts, calls), files the meals his journal tells of, times each event by its first photo, keeps his journal's word on his plans, infers from his location and sleep which plans he went to or missed, and gives each detail of his holding list (reconcile_hold) to the event it is about.",
        "Each day with `ran` (false when it has not run), and when it has: `at` (when it began), `journals` (none, day, next or both: the day's journal, and the next morning's, which tells of yesterday), `pictures` (false when his photos were not loaded and it ran without them), `unlooked` (what was missing when the photo models were not on the archive's machine and his photos were not looked at; it runs again once they are; else null), `error` (why it did not finish, or null), `done` (a run after the day closed finished, or nothing changed since), its counts, and `conflicts`: each with its `conflict` number, `kind` (meal or plan), `said` (what he said), `data` (what the data says), `answers` (the two answers he may give, with their words) and `photos` (their ids in Photos: to see one, ask him to approve it, then photos_pictures_content).",
        "Beside the days, `held`: his holding list's details no event was found for, of those days and any before, in `asks`, each with its `item` number, its day and a `question` for him; and how many wait to be looked at (`waiting`). They come back until he settles them.",
        "Say a day that is not done in the briefing; ask him each conflict in a line, with its two answers, and give his answer to reconcile_settle; ask him each held question the same way, and give his answer to reconcile_held_change (the event it is about) or reconcile_held_remove. One that tells of a symptom is not asked: as reconcile_held says, look for a medical report with its exact words and `told` first, file one only when there is none, and take it off once the report is read back.",
      ].join(" "),
      access: "facts",
      input: {
        from: Schema.optionalKey(Day("The first day")),
        to: Schema.optionalKey(Day("The last day (from's day when left out)")),
      },
      scope: (input) => ({ from: input.from, to: input.to }),
      run: (input) =>
        Effect.gen(function* () {
          const own = here(yield* AiService);
          const now = yield* Clock.currentTimeMillis;
          const first = input.from ?? input.to ?? addDays(calendarDayOf(now), -1);
          const last = input.to ?? first;
          if (!isDay(first) || !isDay(last)) return yield* new ToolRefused({ message: "from and to are days, YYYY-MM-DD" });
          if (last < first) return yield* new ToolRefused({ message: `to (${last}) is before from (${first})` });
          if (addDays(first, MOST_DAYS - 1) < last) return yield* new ToolRefused({ message: `at most ${MOST_DAYS} days: ask for them in parts` });
          const days = [];
          for (let day = first; day <= last; day = addDays(day, 1)) {
            const run = own.store.runOf(day);
            const conflicts = own.store.conflictsOn(day).filter((one) => one.answer === null).map((one) => {
              const { photos, ...shown } = conflictShown(one, label, () => null, "him");
              return { conflict: one.id, ...shown, photos: photos.map((photo) => ({ id: photo.id, taken: isoAt(photo.taken) })) };
            });
            if (run === null) days.push({ day, ran: false, conflicts });
            else {
              const { day: _day, at, ...shown } = runShown(run);
              days.push({ day, ran: true, at: isoAt(at), ...shown, conflicts });
            }
          }
          return { nightly: own.store.nightly(), days, held: heldAsked(own.store.held, last) };
        }),
    }),
    defineTool({
      name: "reconcile_settle",
      title: "Settle a conflict of the day reconcile",
      description: [
        "Makes his answer to a conflict reconcile_day gave, as he gave it to you, at once.",
        'A meal\'s conflict is answered `one` (the photos are of the meal he described: they join it) or `two` (they are a meal of their own, logged from them); a plan\'s `went` or `missed`, kept as his word on the plan, which wins over his location from then on.',
        "Give his `words` with it, verbatim, when he said more than the answer. Answers the conflict's day and what was answered; a conflict answered already is refused.",
      ].join(" "),
      access: "write",
      input: {
        conflict: Schema.Number.annotate({ description: "The conflict's number, from reconcile_day." }),
        answer: Schema.Literals(["one", "two", "went", "missed"]),
        words: Schema.optionalKey(Schema.String.annotate({ description: "His words with his answer, verbatim." })),
      },
      // The call log keeps the conflict and the answer, never his words.
      scope: (input) => ({ conflict: input.conflict, answer: input.answer }),
      run: (input) =>
        Effect.gen(function* () {
          const own = here(yield* AiService);
          const conflict = own.store.conflictAt(input.conflict);
          if (!conflict) return yield* new ToolRefused({ message: `no conflict ${input.conflict}` });
          const answer = input.answer as ConflictAnswer;
          if (!ANSWERS[conflict.kind].includes(answer)) return yield* new ToolRefused({ message: `a ${conflict.kind}'s conflict is answered ${ANSWERS[conflict.kind].join(" or ")}` });
          const words = input.words?.trim() ? input.words.trim() : null;
          yield* own.runs
            .soon(settle(own.store, conflict.id, answer, words, (entry) => calendar.rowsAt([{ ...entry }]).length > 0))
            .pipe(Effect.catch((error: NotSettled | RunUnderWay) => Effect.fail(new ToolRefused({ message: error.message }))));
          return { conflict: conflict.id, day: conflict.day, kind: conflict.kind, answered: answer };
        }),
    }),
    ...heldAgents(here, calendar),
  ];
  return {
    about: "The day reconcile: once his journal is filed (and at 06:00 as a backstop), each of his days is worked over: his photos joined to the events they show, the meals his journal tells of filed, events timed by their first photo, his plans settled by his words and his data, and what disagrees asked of him (reconcile_day, reconcile_settle). And his holding list: any detail of his day he tells you that no other tool takes is kept in his words at once (reconcile_hold), and the reconcile gives each to the event it is about; a symptom he tells of goes to logbook_add (kind medical_reporting) instead.",
    tools,
  };
}
