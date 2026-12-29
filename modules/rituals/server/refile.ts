// Rituals' re-file of a day whose close moved (sdk/server.ts's `refileDay`, the core's server/calendar/refile.ts): a
// timed habit event of the day or the next that began between the old close and the new one was dated by the old one,
// so it is moved to the date it is in now (src/instants.ts's ritualDate, from the closes' file), through ritualctl's
// audited writes, when that date has the habit unreported (no answer, no event of it): the doing put on that date with
// its time, basis, time_source and receipt kept (a ritual_put whose events carry it), the event taken off the date it
// was on (habit_event_remove), and that date's tick of the habit taken back (a `correct` to null) once no event of it
// is left there. One whose new date has the habit reported already, by hand or otherwise, is left where it is and said,
// as is a seconds habit with a doing on either side of the close (its day's seconds are one answer). Each write's
// request id is made from the event's (archive-refile-<event id>:ritual, :remove or :remove-last, :untick), so a move cut
// short after its put is known by the put in its new date's audit (`history`) when asked again, and finished: the event
// taken off the date it was on, and that date's tick taken back when the event was its last doing of the habit
// (:remove-last). Beside another doing (:remove) the tick was never the event's alone, so it is not taken back later,
// when that other doing is deleted by hand and the tick kept: it is his. The journal's own tick, taken off an entry that
// is a morning note now, has no put on another date to be known by: one cut short after its removal is known by the tick
// itself in its date's audit, whose request names the event removed (eventIdOf). The default check-in that tick gave the
// day is taken back first (:checkin), while the event is still there to be found by a re-file asked again; a check-in
// from any other write stays. A write that fails fails the re-file, after the rest of it ran, so the core asks it again
// (server/calendar/refile.ts).
//
// Then the journal habit of both dates is ticked again as their journal is (journalTick.ts's tickDay): a pre-bed memo
// at 07:04 the close now puts in the evening before ticks it there.

import { existsSync } from "node:fs";
import { Effect, Option, Result } from "effect";
import { eventIdOf, microsOf } from "../src/habitEvents.ts";
import { addDays, fromLocal, isoformatLocal, MICROS_PER_SECOND, nowMicros, ritualDate, type Micros } from "../src/instants.ts";
import { JournalDays } from "../services.ts";
import { ritualctl } from "./agents.ts";
import { EVENING_FROM_HOUR, tickDay } from "./journalTick.ts";
import { refileRequestId, TICK_REQUEST } from "./requestIds.ts";
import { storeFile } from "./view.ts";

/** A day whose close moved, as the core asks a module to re-file it (sdk/server.ts's `refileDay`): ms. */
interface DayRefile {
  readonly day: string;
  readonly from: number;
  readonly to: number;
}

type Row = Record<string, unknown>;

const recordsOf = (answer: unknown): Row[] => (Array.isArray(answer) ? (answer as Row[]) : (((answer as { records?: unknown })?.records as Row[] | undefined) ?? []));

/** A day's check-ins in the record a change of it kept (before_json, after_json): none where there was no record. */
const checkinsIn = (json: unknown): readonly string[] => (typeof json === "string" ? ((JSON.parse(json) as { checkins?: readonly string[] }).checkins ?? []) : []);

/** The event a re-file's put moved, from the put's request id. */
const PUT = /^archive-refile-(.+):ritual$/;

/** An event as `habit_events` lists it, with its instant. */
interface Doing {
  readonly id: string;
  readonly date: string;
  readonly habit: string;
  readonly done_at: string;
  readonly basis: string;
  readonly time_source: string | null;
  readonly received_at: string | null;
  readonly revision: number;
  readonly at: Micros;
}

const doingOf = (row: Row): Doing | null => {
  if (typeof row.done_at !== "string") return null;
  const at = microsOf(row.done_at);
  if (!Result.isSuccess(at)) return null;
  return {
    id: String(row.id),
    date: String(row.date),
    habit: String(row.habit),
    done_at: row.done_at,
    basis: String(row.basis),
    time_source: typeof row.time_source === "string" ? row.time_source : null,
    received_at: typeof row.received_at === "string" ? row.received_at : null,
    revision: Number(row.revision),
    at: at.success,
  };
};

/** What the re-file's writes say they are, ending with the receipt the doing was told at, so the store keeps it as its received_at. */
const sourceText = (refile: DayRefile, doing: Doing, from: string, to: string): string =>
  `The life archive re-files ${doing.habit}'s doing at ${doing.done_at} (event ${doing.id}) from ritual date ${from} to ${to}: ` +
  `it was dated while ${refile.day} closed at ${isoformatLocal(refile.from * 1000)}, and that morning's sleep closed it at ${isoformatLocal(refile.to * 1000)}, ` +
  `so the doing is in ${to}. Its time, basis and time source are kept as first recorded.` +
  (doing.received_at === null ? " Its receipt was not kept." : ` Received at ${doing.received_at}`);

/** The journal's own tick of `day`, whose entry a new close makes the next day's morning note, as the re-file says it. */
const morningNote = (day: string): string => `the journal's tick on ${day}, a morning note now`;

/** What the writes that take it back say they are. */
const morningNoteText = (habit: string, day: string, doneAt: string): string =>
  `The life archive takes back ${habit}'s tick on ritual date ${day}: its entry at ${doneAt} is a morning note now that that morning's sleep closed ${day}.`;

/**
 * Rituals' re-file over the archive kept at `folder`: written when `apply`, else only said. Nothing while the archive
 * has no rituals store.
 */
export const ritualsRefile = (folder: string) =>
  (refile: DayRefile, apply: boolean): Effect.Effect<readonly string[], Error> =>
    Effect.gen(function* () {
      if (!existsSync(storeFile(folder))) return [];
      const lines: string[] = [];
      const [low, high] = [Math.min(refile.from, refile.to) * 1000, Math.max(refile.from, refile.to) * 1000];
      const days = [refile.day, addDays(refile.day, 1)];
      const habits = new Map(recordsOf(yield* ritualctl(folder, { op: "habits" })).map((habit) => [String(habit.id), habit]));
      const read = Effect.gen(function* () {
        const events = recordsOf(yield* ritualctl(folder, { op: "habit_events", from: days[0], to: days[1] }));
        const rituals = new Map(recordsOf(yield* ritualctl(folder, { op: "rituals", from: days[0], to: days[1] })).map((day) => [String(day.date), day]));
        return { events, rituals };
      });
      let now = yield* read;
      const failed: string[] = [];
      /** Runs `writes` to `doing`, said as `done` once done; a failure is kept for the end, and the re-file goes on. */
      const write = (doing: string, done: string, writes: Effect.Effect<unknown, Error>) =>
        writes.pipe(
          Effect.match({
            onFailure: (error) => void failed.push(`could not ${doing}: ${error.message}`),
            onSuccess: () => void lines.push(done),
          }),
        );
      /** Takes the tick of `habit` on `date` back once no event of it is left there, after the move of the event `id`. */
      const untick = (id: string, habit: string, field: string, date: string, to: string, text: string) =>
        Effect.gen(function* () {
          const day = recordsOf(yield* ritualctl(folder, { op: "rituals", from: date, to: date }))[0];
          const left = recordsOf(yield* ritualctl(folder, { op: "habit_events", from: date, to: date, habit }));
          if (day === undefined || day[field] === null || left.length > 0) return;
          yield* ritualctl(folder, {
            op: "correct",
            entity: "rituals",
            id: date,
            patch: { [field]: null },
            expected_revision: Number(day.revision),
            reason: `Its one doing of ${habit} re-filed to ${to}`,
            request_id: refileRequestId(id, "untick"),
            source_text: text,
          });
        });
      const removeAndUntick = (doing: Doing, field: string, to: string, text: string) =>
        Effect.gen(function* () {
          const beside = recordsOf(yield* ritualctl(folder, { op: "habit_events", from: doing.date, to: doing.date, habit: doing.habit })).some((row) => row.id !== doing.id);
          yield* ritualctl(folder, {
            op: "habit_event_remove",
            id: doing.id,
            expected_revision: doing.revision,
            reason: `Re-filed to ${to}, where that morning's sleep closed ${refile.day}`,
            request_id: refileRequestId(doing.id, beside ? "remove" : "remove-last"),
            source_text: text,
          });
          if (!beside) yield* untick(doing.id, doing.habit, field, doing.date, to, text);
        });

      /** Takes back the check-in the journal's own tick `doing` gave its date: one its request was the last to add. */
      const takeCheckinBack = (doing: Doing, to: string, text: string) =>
        Effect.gen(function* () {
          const day = recordsOf(yield* ritualctl(folder, { op: "rituals", from: doing.date, to: doing.date }))[0];
          if (day === undefined) return;
          const changes = recordsOf(yield* ritualctl(folder, { op: "history", entity: "rituals", id: doing.date }));
          const checkins = day.checkins as readonly string[];
          const kept = checkins.filter((at) => {
            const added = changes.findLast((change) => checkinsIn(change.after_json).includes(at) && !checkinsIn(change.before_json).includes(at));
            return added === undefined || eventIdOf(String(added.request_id), 0) !== doing.id;
          });
          if (kept.length === checkins.length) return;
          yield* ritualctl(folder, {
            op: "correct",
            entity: "rituals",
            id: doing.date,
            patch: { checkins: kept },
            expected_revision: Number(day.revision),
            reason: `The default check-in of a journal entry re-filed to ${to}`,
            request_id: refileRequestId(doing.id, "checkin"),
            source_text: text,
          });
        });

      // A move asked before and cut short: its put is in its new date's audit, by the event it moved.
      const audits = new Map<string, Row[]>();
      for (const day of days) audits.set(day, recordsOf(yield* ritualctl(folder, { op: "history", entity: "rituals", id: day })));
      const requests = new Set([...audits.values()].flat().map((change) => String(change.request_id)));
      const begun = new Map<string, string>();
      for (const [day, changes] of audits) for (const change of changes) {
        const id = PUT.exec(String(change.request_id))?.[1];
        if (id !== undefined) begun.set(id, day);
      }
      /**
       * Takes back the tick the event `id` left when a re-file cut short took it off its date as its last doing: the
       * event's own audit says which habit and date (and its time), which `saying` puts in words. Nothing when it was not
       * taken off so (his own removal, say, whose tick he kept), or when its tick was taken back already.
       */
      const finishUntick = (id: string, saying: (habit: string, from: string, doneAt: string) => { readonly said: string; readonly to: string; readonly text: string }) =>
        Effect.gen(function* () {
          if (requests.has(refileRequestId(id, "untick"))) return;
          const removed = recordsOf(yield* ritualctl(folder, { op: "history", entity: "habit_events", id })).find((change) => change.request_id === refileRequestId(id, "remove-last"));
          const was = removed && typeof removed.before_json === "string" ? (JSON.parse(removed.before_json) as Row) : null;
          const habit = was === null ? undefined : habits.get(String(was.habit));
          if (was === null || habit === undefined || !days.includes(String(was.date))) return;
          const field = String(habit.field);
          const from = String(was.date);
          if (now.rituals.get(from)?.[field] === null || now.events.some((event) => event.date === from && event.habit === was.habit)) return;
          const { said, to, text } = saying(String(was.habit), from, String(was.done_at));
          if (!apply) lines.push(`would take back ${said}`);
          else yield* write(`take back ${said}`, `took back ${said}`, untick(id, String(was.habit), field, from, to, text));
        });
      for (const [id, to] of begun) {
        const row = now.events.find((event) => event.id === id);
        const doing = row === undefined ? null : doingOf(row);
        if (doing !== null && doing.date !== to) {
          // Put on its new date, still on the old one.
          const habit = habits.get(doing.habit);
          if (habit === undefined) continue;
          const said = `${doing.habit}'s doing at ${isoformatLocal(doing.at)} from ${doing.date} to ${to}`;
          if (!apply) lines.push(`would finish moving ${said}`);
          else yield* write(`finish moving ${said}`, `finished moving ${said}`, removeAndUntick(doing, String(habit.field), to, sourceText(refile, doing, doing.date, to)));
        } else if (row === undefined) {
          yield* finishUntick(id, (habit, from) => ({
            said: `${habit}'s tick on ${from}, its doing moved to ${to}`,
            to,
            text: `The life archive takes back ${habit}'s tick on ritual date ${from}: its one doing (event ${id}) was re-filed to ${to}, where that morning's sleep closed ${refile.day}.`,
          }));
        }
      }
      // The journal's own ticks: one event each (journalTick.ts's tickRequest), gone where its removal was cut short.
      for (const request of requests) {
        if (!request.startsWith(TICK_REQUEST)) continue;
        const id = eventIdOf(request, 0);
        if (now.events.some((event) => event.id === id)) continue;
        yield* finishUntick(id, (habit, from, doneAt) => ({ said: morningNote(from), to: addDays(from, 1), text: morningNoteText(habit, from, doneAt) }));
      }
      if (apply && lines.length + failed.length > 0) now = yield* read;

      const moving = now.events.flatMap((row) => {
        const doing = doingOf(row);
        if (doing === null || begun.has(doing.id)) return [];
        const to = ritualDate(doing.at);
        if (to === doing.date) return [];
        if (doing.at < low || doing.at >= high || !days.includes(to)) {
          // Dated by him to a day its close no longer holds (a time he stated for the evening before, up to 12:00 while
          // that morning was tentative): his date stands, said for whoever reads the log to raise with him.
          lines.push(`left ${doing.habit}'s doing at ${isoformatLocal(doing.at)} on ${doing.date}, as it was dated: the closes now put it in ${to}`);
          return [];
        }
        return [{ doing, to }];
      });
      for (const { doing, to } of moving) {
        const habit = habits.get(doing.habit);
        const said = `${doing.habit}'s doing at ${isoformatLocal(doing.at)} from ${doing.date} to ${to}`;
        if (habit === undefined) continue;
        const field = String(habit.field);
        // The journal's own tick counts an evening entry alone (journalTick.ts): one the closes now make a morning
        // note is taken off, not carried to the next day, whose own evening decides its tick below.
        if (habit.journal === true && doing.at < fromLocal(to, EVENING_FROM_HOUR).micros) {
          const writes = recordsOf(yield* ritualctl(folder, { op: "history", entity: "habit_events", id: doing.id }));
          if (writes.some((change) => String(change.request_id).startsWith(TICK_REQUEST))) {
            const said = morningNote(doing.date);
            if (!apply) lines.push(`would take back ${said}`);
            else {
              const text = morningNoteText(doing.habit, doing.date, doing.done_at);
              yield* write(`take back ${said}`, `took back ${said}`, Effect.andThen(takeCheckinBack(doing, to, text), removeAndUntick(doing, field, to, text)));
              now = yield* read;
            }
            continue;
          }
        }
        const here = now.events.filter((row) => row.date === doing.date && row.habit === doing.habit);
        if (!here.some((row) => row.id === doing.id)) continue;
        const there = now.events.filter((row) => row.date === to && row.habit === doing.habit);
        const answered = now.rituals.get(to)?.[field] ?? null;
        if (answered !== null || there.length > 0) {
          lines.push(`left ${said}: ${to} has ${doing.habit} reported already (${there.length > 0 ? `${there.length} doing${there.length === 1 ? "" : "s"} of it` : `answered ${JSON.stringify(answered)}`})`);
          continue;
        }
        const seconds = habit.measure === "seconds";
        if (seconds && here.length > 1) {
          lines.push(`left ${said}: ${doing.habit} is held in seconds, one answer for the day, and ${doing.date} has ${here.length} doings of it`);
          continue;
        }
        const value = seconds ? now.rituals.get(doing.date)?.[field] : true;
        if (typeof value !== "number" && value !== true) {
          lines.push(`left ${said}: ${doing.date} has no seconds of ${doing.habit} to move with it`);
          continue;
        }
        if (!apply) {
          lines.push(`would move ${said}`);
          continue;
        }
        const text = sourceText(refile, doing, doing.date, to);
        yield* write(
          `move ${said}`,
          `moved ${said}`,
          Effect.gen(function* () {
            yield* ritualctl(folder, {
              op: "ritual_put",
              date: to,
              patch: { [field]: value },
              events: [{ habit: doing.habit, done_at: doing.done_at, basis: doing.basis, ...(doing.time_source === null ? {} : { time_source: doing.time_source }) }],
              request_id: refileRequestId(doing.id, "ritual"),
              source_text: text,
            });
            yield* removeAndUntick(doing, field, to, text);
          }),
        );
        // The days as this move left them, for the next.
        now = yield* read;
      }
      // The journal habit of both dates, as their journals are now.
      const journal = yield* Effect.serviceOption(JournalDays);
      if (Option.isNone(journal)) {
        // A command has no journal service: the server's re-file looks.
        if (!apply) lines.push(`would look at the journal habit of ${days.join(" and ")} again, as their journals are then`);
        return yield* finished(lines, failed);
      }
      const seen = Math.floor((yield* nowMicros) / MICROS_PER_SECOND) * MICROS_PER_SECOND;
      for (const day of days) {
        const outcome = yield* tickDay(folder, journal.value.sources, day, seen, apply);
        if (outcome.state === "ticked" || outcome.state === "would tick") lines.push(`${outcome.state === "ticked" ? "ticked" : "would tick"} the journal habit of ${day} from ${outcome.source}, at its start ${outcome.at}`);
      }
      return yield* finished(lines, failed);
    });

/** The re-file's lines, or, when a write of it failed, its failure, saying each line and each failure, so the core asks it again. */
const finished = (lines: readonly string[], failed: readonly string[]): Effect.Effect<readonly string[], Error> =>
  failed.length === 0 ? Effect.succeed(lines) : Effect.fail(new Error([...lines, ...failed].join("; ")));
