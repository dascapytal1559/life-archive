// The once-only backfill of workout times (schema version 13): a workout logged before its time had fields of its own
// may state it in its words ("started 15:30", "19:30 to 21:30", "23:15 (11:15pm) Wed to 01:35 (1:35am) Thu", "ended
// about 18:24"). `bin/ritualctl --backfill-workout-times` lists what it would give each untimed workout, and each one an
// earlier run of it timed, and with `--apply` gives it through rituals' own `correct` (backed up, revision-guarded,
// audited, its request id stable so a rerun replays), its source text quoting the words it was read from.
//
// A time is his wall clock: a stated clock time is the latest one at or before when he reported it (the receipt of the
// message whose words first said it, as its history keeps it, else when those words were written; never after the
// close of the ritual date it was logged on, nor now), so "started 05:30" told at 07:00 is that morning, and the
// workout's ritual date follows from that instant (00:00 to 05:59 the evening before's), moving it when it was logged
// on another. A "7:30" with no am or pm is whichever came last. A time the logging agent marked as its own inference
// ("end inferred 15:50") is never his: a stated start or end beside it is his (basis user_stated) and the inference is
// dropped. A workout whose words state no time of his takes when he reported it, within its ritual day
// (message_received, as a report that says nothing of when does), from the first of: his messages' receipts; the times
// its words say he logged it ("logged 23:10" is when he logged it, not when he trained); the life-log agent's writes of
// his reports, which it makes as he reports (when its first was made that day); for a workout imported from an older
// log, his evening check-in there. One such time is its end; several, the last its end, and its start the end less the
// duration its words state, which wins over their span, else the first only for a session logged as he went (gym, or
// marked in progress); with none, unknown, as no wall clock exists for it. Only what is not a time at all is left untimed and listed, with why: two starts that disagree,
// or a span at odds with the duration it states (or over 8 hours with none: lap times, paces, typos), as is a
// correction rituals refuses, the rest still given theirs. It prints ids, dates, times and reasons, never the words.
// It ran once, before 18 November 2026.
import { Effect, Result, type FileSystem } from "effect";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { call, type ClientError } from "./localClient.ts";
import { openStore } from "./store.ts";
import { microsOf } from "./habitEvents.ts";
import { minutesOf } from "./workouts.ts";
import { addDays, fromLocal, isoformatLocal, localParts, type Micros, MICROS_PER_SECOND, nowMicros, ritualDate, ritualDayStart, ZONE_PLACE } from "./instants.ts";
import { ROOT } from "./root.ts";

/** One clock time as written: "15:30", "11:15pm", "7am", "midnight". */
const CLOCK = String.raw`(?:midnight|\d{1,2}:\d{2}(?:\s*(?:am|pm)\b)?|\d{1,2}\s*(?:am|pm)\b)`;
/** A 12-hour echo of a time just written, "(11:15pm)", which says nothing new. */
const ECHO = String.raw`(?:\s*\([^()]{0,12}\))?`;
/** Words between a verb and its clock: "at", "about", "around", "~". */
const LEAD = String.raw`(?:at\s+|about\s+|around\s+|~\s*)?`;
/** A range: a start, words such as a weekday and date (no clock), then its end. */
const RANGE = new RegExp(String.raw`(?<!\d)(${CLOCK})${ECHO}([^:;\n]{0,40}?)\s+(?:to|until|–|-)\s+(${CLOCK})${ECHO}`, "gi");
const START = new RegExp(String.raw`\b(?:started|starting|began)\s+${LEAD}(${CLOCK})`, "gi");
const END = new RegExp(String.raw`\b(?:ended|finished)\s+${LEAD}(${CLOCK})`, "gi");
/** A time the logging agent worked out itself ("start inferred about 18:09", "end inferred 15:50"): not his words. */
const INFERRED = new RegExp(String.raw`\b(?:start|end)(?:ed)?\s+inferred\s+${LEAD}(${CLOCK})`, "gi");

/**
 * The minutes after midnight a clock time as written may mean, or null when it is no time of day: one reading, or
 * two for a single-digit hour with no am or pm ("7:30", morning or evening; a 24-hour clock writes 07:30).
 */
export const clockMinutes = (written: string): ReadonlyArray<number> | null => {
  const clock = written.trim().toLowerCase();
  if (clock === "midnight") return [0];
  const match = /^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/.exec(clock);
  if (!match) return null;
  const [, h, m = "0", half] = match as unknown as [string, string, string | undefined, string | undefined];
  const hour = Number(h);
  const minute = Number(m);
  if (minute > 59) return null;
  if (half) return hour < 1 || hour > 12 ? null : [((hour % 12) + (half === "pm" ? 12 : 0)) * 60 + minute];
  if (hour > 23) return null;
  return h.length === 1 && hour >= 1 ? [hour * 60 + minute, (hour + 12) * 60 + minute] : [hour * 60 + minute];
};

const MINUTE = 60 * MICROS_PER_SECOND;
const DAY = 24 * 60 * MINUTE;

/** Every instant within a few days of `around` whose local clock reads one of `readings`. */
const occurrences = (readings: ReadonlyArray<number>, around: Micros): Array<Micros> => {
  const day = localParts(around).date;
  return [-2, -1, 0, 1, 2].flatMap((shift) => readings.map((r) => fromLocal(addDays(day, shift), Math.floor(r / 60), r % 60).micros));
};

/** The latest instant at or before `anchor` whose local clock reads one of `readings`: when it was, told at `anchor`. */
export const latestAtOrBefore = (readings: ReadonlyArray<number>, anchor: Micros): Micros =>
  Math.max(...occurrences(readings, anchor).filter((at) => at <= anchor));

/** The first instant after `after` whose local clock reads one of `readings`: an end, after its start. */
export const firstAfter = (readings: ReadonlyArray<number>, after: Micros): Micros =>
  Math.min(...occurrences(readings, after).filter((at) => at > after));

/** What a workout's words say of its time, each clock resolved against when it was told: his start and end, his words, and the agent's own inferences. */
export interface StatedTime {
  readonly start: Micros | null;
  readonly end: Micros | null;
  readonly words: ReadonlyArray<string>;
  readonly inferred: ReadonlyArray<string>;
}

/** The longest span read from clock times alone, when the words state no duration to check it against. */
const LONGEST_UNCHECKED = 8 * 60;

/** Whether a span read from clock times disagrees with the duration the words state (beyond a half hour and a quarter of it). */
const disagrees = (span: number, stated: number): boolean => Math.abs(span - stated) > Math.max(30, stated / 4);

/**
 * The time a workout's `details` state, or why none is read: a range ("19:30 to 21:30"), a start ("started 15:30"),
 * an end ("ended about 18:24"), each clock the latest at or before `toldAt` of the words it is in, an end the first
 * after its start; and the agent's inferences, set aside (both null when it states neither). Unclear when its only
 * clock is no time of day, two statements disagree, or its start to its end disagrees with the one duration it states
 * (or, stating none, runs over 8 hours): lap times, paces and typos read as a span are listed, not guessed.
 */
export const statedTime = (details: string, toldAt: (words: string) => Micros): StatedTime | { readonly unclear: string } => {
  const starts = new Set<Micros>();
  const endsSaid: Array<{ readings: ReadonlyArray<number>; words: string }> = [];
  const rangeEnds = new Set<Micros>();
  const words: Array<string> = [];
  let unplaced = false;
  const place = (written: string): ReadonlyArray<number> | null => {
    const readings = clockMinutes(written);
    if (readings === null) unplaced = true;
    return readings;
  };
  for (const match of details.matchAll(RANGE)) {
    const [whole, from, , to] = match as unknown as [string, string, string, string];
    const begins = place(from);
    const ends = place(to);
    if (begins === null || ends === null) continue;
    const start = latestAtOrBefore(begins, toldAt(whole.trim()));
    starts.add(start);
    rangeEnds.add(firstAfter(ends, start));
    words.push(whole.trim());
  }
  for (const match of details.matchAll(START)) {
    const readings = place((match as unknown as [string, string])[1]);
    if (readings === null) continue;
    starts.add(latestAtOrBefore(readings, toldAt(match[0].trim())));
    words.push(match[0].trim());
  }
  for (const match of details.matchAll(END)) {
    const readings = place((match as unknown as [string, string])[1]);
    if (readings === null) continue;
    endsSaid.push({ readings, words: match[0].trim() });
    words.push(match[0].trim());
  }
  const inferred = [...details.matchAll(INFERRED)].map((match) => match[0].trim());
  if (starts.size > 1) return { unclear: "its words give more than one start" };
  const start = starts.size === 1 ? [...starts][0]! : null;
  const ends = new Set([
    ...rangeEnds,
    ...endsSaid.map(({ readings, words: said }) => (start === null ? latestAtOrBefore(readings, toldAt(said)) : firstAfter(readings, start))),
  ]);
  if (ends.size > 1) return { unclear: "its words give more than one end" };
  const end = ends.size === 1 ? [...ends][0]! : null;
  if (start === null && end === null)
    return unplaced && inferred.length === 0 ? { unclear: "a clock time it states is no time of day" } : { start, end, words, inferred };
  if (start !== null && end !== null) {
    const span = (end - start) / MINUTE;
    if (span > 24 * 60) return { unclear: "its end is more than a day after its start" };
    const stated = minutesOf(details);
    if (stated !== null && disagrees(span, stated)) return { unclear: "its start to its end disagrees with the duration it states" };
    if (stated === null && span > LONGEST_UNCHECKED) return { unclear: `its start to its end is over ${LONGEST_UNCHECKED / 60} hours and it states no duration` };
  }
  return { start, end, words, inferred };
};

/** One change of a workout as rituals' history keeps it. */
export interface Change {
  readonly id: number;
  readonly action: string;
  readonly request_id: string;
  readonly recorded_at: string;
  readonly source_text: string;
  readonly after_json: string | null;
}

/** A receipt as source texts have written it: "Received at 2026-10-03T12:00:00Z", "received 2026-10-18T00:27+11:00", "received 2026-11-02 01:22" (local). */
const RECEIPT = /\breceived\b(?:\s+at)?\s*:?\s*(?:[a-z]+\s+){0,2}?(\d{4}-\d{2}-\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?\s*(Z|[+-]\d{2}:\d{2})?/gi;

/** The latest message receipt a source text names, or null. */
export const receiptIn = (sourceText: string): Micros | null => {
  const found = [...sourceText.matchAll(RECEIPT)].flatMap((m) => {
    const [, date, hour, minute, second = "00", zone] = m as unknown as [string, string, string, string, string | undefined, string | undefined];
    if (zone === undefined) return [fromLocal(date, Number(hour), Number(minute)).micros + Number(second) * MICROS_PER_SECOND];
    const at = microsOf(`${date}T${hour}:${minute}:${second}${zone}`);
    return Result.isSuccess(at) ? [at.success] : [];
  });
  return found.length > 0 ? Math.max(...found) : null;
};

/** Where a workout with no stated time takes its wall clock from (plan's order). */
export type ReportTime = "receipt" | "logged" | "written" | "check-in";

/**
 * The times a workout's words say he logged it ("logged 23:10", "logged 2026-09-28 20:55"): when he reported it, not
 * when he trained. A clock with no date is the latest at or before the close of its ritual date (`closes`).
 */
export const loggedIn = (details: string, closes: Micros): Array<Micros> =>
  [...details.matchAll(/\blogged\s+(?:(\d{4}-\d{2}-\d{2})\s+)?(\d{2}:\d{2})\b/gi)].flatMap((m) => {
    const [, day, clock] = m as unknown as [string, string | undefined, string];
    const readings = clockMinutes(clock);
    if (readings === null) return [];
    if (day === undefined) return [latestAtOrBefore(readings, closes)];
    return [fromLocal(day, Math.floor(readings[0]! / 60), readings[0]! % 60).micros];
  });

/** Australian zone names an older log writes its times in. */
const ZONES: Record<string, string> = { AEST: "+10:00", AEDT: "+11:00", ACST: "+09:30", ACDT: "+10:30", AWST: "+08:00" };

/**
 * When an older log's evening check-in for ritual date `date` showed up ("Showed up: 2026-08-25 01:01 AEST", or with no
 * date, "Showed up: 22:55 AEST", the latest at or before that date's close), or null. Reads that line alone.
 */
export const checkInIn = (text: string, date: string): Micros | null => {
  const m = /Showed up:\s*(?:(\d{4}-\d{2}-\d{2})\s+)?(\d{1,2}):(\d{2})\s*(AEST|AEDT|ACST|ACDT|AWST|[+-]\d{2}:\d{2})?/.exec(text);
  if (!m) return null;
  const [, day, hour, minute, zone] = m as unknown as [string, string | undefined, string, string, string | undefined];
  const closes = ritualDayStart(addDays(date, 1)).micros - MICROS_PER_SECOND;
  const offset = zone === undefined ? undefined : (ZONES[zone] ?? zone);
  const at = (on: string) =>
    offset === undefined
      ? fromLocal(on, Number(hour), Number(minute)).micros
      : Result.getOrNull(microsOf(`${on}T${hour.padStart(2, "0")}:${minute}:00${offset}`));
  if (day !== undefined) return at(day);
  const candidates = [date, addDays(date, 1)].flatMap((on) => at(on) ?? []).filter((instant) => instant <= closes);
  return candidates.length > 0 ? Math.max(...candidates) : null;
};

export const BACKFILL_ID = "backfill-workout-times";
const isBackfill = (change: Change): boolean => change.request_id.startsWith(`${BACKFILL_ID}:`);

/** The details a change left, if it wrote any. */
const detailsAfter = (change: Change): string | null => {
  const details = change.after_json === null ? null : (JSON.parse(change.after_json) as Record<string, unknown>).details;
  return typeof details === "string" ? details : null;
};

/** The timing a workout is given: its ritual date, its instants and how they are known. */
export interface Timing {
  readonly date: string;
  readonly started_at: Micros | null;
  readonly ended_at: Micros | null;
  readonly basis: "user_stated" | "message_received" | "unknown";
}

/** What the backfill makes of one workout. */
export type Planned =
  | {
      readonly id: string;
      readonly date: string;
      readonly type: string;
      readonly title: string | null;
      readonly revision: number;
      readonly was: string | null;
      readonly to: Timing;
      readonly words: ReadonlyArray<string>;
      readonly inferred: ReadonlyArray<string>;
      readonly reported: ReadonlyArray<Micros>;
      /** The minutes its words state, when they set its start back from its last receipt. */
      readonly lasted: number | null;
      /** Where a time not stated in its words comes from. */
      readonly by: ReportTime;
    }
  | { readonly id: string; readonly date: string; readonly unclear: string };

/**
 * The backfill's plan for every untimed workout (basis null) and every one an earlier run timed and nothing has
 * changed since: its timing, or why it is left as it is. One already as planned is left out.
 */
export const plan = (
  workouts: ReadonlyArray<Record<string, unknown>>,
  histories: ReadonlyMap<string, ReadonlyArray<Change>>,
  now: Micros,
  checkIns: ReadonlyMap<string, Micros> = new Map(),
): Array<Planned> =>
  workouts.flatMap((w): Array<Planned> => {
    const id = w.id as string;
    const date = w.date as string;
    const history = histories.get(id) ?? [];
    const was = (w.basis ?? null) as string | null;
    if (was !== null && !(history.length > 0 && isBackfill(history.at(-1)!))) return [];
    const reports = history.filter((change) => !isBackfill(change));
    // The change whose words first said `words`: when he reported it.
    const reportOf = (words: string) => reports.find((change) => detailsAfter(change)?.includes(words) ?? false);
    const closes = ritualDayStart(addDays(date, 1)).micros - MICROS_PER_SECOND;
    const reported: Array<Micros> = [];
    const toldAt = (words: string): Micros => {
      const report = reportOf(words);
      const at = report ? (receiptIn(report.source_text) ?? Result.getOrNull(microsOf(report.recorded_at))) : null;
      const anchor = Math.min(at ?? closes, closes, now);
      reported.push(anchor);
      return anchor;
    };
    const said = statedTime(w.details as string, toldAt);
    if ("unclear" in said) return was === null ? [{ id, date, unclear: said.unclear }] : [];
    let to: Timing;
    let lastedBy: number | null = null;
    let reportedBy: ReportTime = "receipt";
    if (said.start !== null || said.end !== null) {
      to = { date: ritualDate((said.start ?? said.end)!), started_at: said.start, ended_at: said.end, basis: "user_stated" };
    } else {
      // No time of his (at most the agent's inference): its time is his reports' receipts within its day, one its end,
      // several (logged set by set) its end the last and its start the first, or the end less the duration its words
      // state, which wins over the receipts' span; with none there, no wall clock exists for it.
      const opens = ritualDayStart(date).micros;
      const inDay = (instants: ReadonlyArray<Micros>) => [...new Set(instants)].filter((at) => at >= opens && at <= closes && at <= now).toSorted((a, b) => a - b);
      // His wall clock, the first source that gives one within its day: his messages' receipts; the times its words say
      // he logged it; the life-log agent's writes of his reports, which it makes as he reports (when its first was made
      // that day); or, for a workout imported from an older log, his evening check-in there.
      const written = reports.filter((change) => change.action !== "import").map((change) => Result.getOrNull(microsOf(change.recorded_at)));
      const writes = written.length > 0 && written[0] !== null && inDay([written[0]]).length > 0 ? written.flatMap((at) => (at === null ? [] : [at - (at % MICROS_PER_SECOND)])) : [];
      const imported = history[0]?.action === "import" ? checkIns.get(date) : undefined;
      const [source, receipts] = (
        [
          ["receipt", inDay(reports.flatMap((change) => receiptIn(change.source_text) ?? []))],
          ["logged", inDay(loggedIn(w.details as string, closes))],
          ["written", inDay(writes)],
          ["check-in", inDay(imported === undefined ? [] : [imported])],
        ] as const
      ).find(([, found]) => found.length > 0) ?? ["receipt", []];
      reportedBy = source;
      const lasted = minutesOf(w.details as string);
      const end = receipts.at(-1);
      // Only a session logged as he went (a gym session, or one marked in progress) starts at its first report; a run,
      // ride or walk told over several messages has a start only from the duration its words state.
      const asHeWent = /^gym\b/i.test(w.type as string) || /\bin progress\b/i.test(w.details as string);
      const start =
        end === undefined || receipts.length < 2 ? null : lasted !== null ? end - Math.round(lasted * MINUTE) : asHeWent ? receipts[0]! : null;
      to =
        end === undefined
          ? { date, started_at: null, ended_at: null, basis: "unknown" }
          : { date: ritualDate(start ?? end), started_at: start, ended_at: end, basis: "message_received" };
      lastedBy = start !== null && lasted !== null ? lasted : null;
    }
    const stored = (field: string) => (w[field] === null || w[field] === undefined ? null : Result.getOrNull(microsOf(w[field] as string)));
    if (to.date === date && to.basis === was && to.started_at === stored("started_at") && to.ended_at === stored("ended_at")) return [];
    return [{ id, date, type: w.type as string, title: (w.title ?? null) as string | null, revision: w.revision as number, was, to, words: said.words, inferred: said.inferred, reported, lasted: lastedBy, by: reportedBy }];
  });

const local = (at: Micros | null): string | null => (at === null ? null : isoformatLocal(at));

const REPORT_TIMES: Record<ReportTime, string> = {
  receipt: "his messages' receipts",
  logged: "the times its words say he logged it",
  written: "the life-log agent's writes of his reports, which it makes as he reports (no receipt kept)",
  "check-in": "his evening check-in in the older log it was imported from (no receipt kept)",
};

/** The correction that gives a planned workout its time, through rituals' own correct. */
export const correction = (planned: Extract<Planned, { to: unknown }>) => {
  const { to } = planned;
  const quoted = (words: ReadonlyArray<string>) => words.map((w) => `"${w}"`).join("; ");
  const told = [...new Set(planned.reported.map(local))].join(", ");
  const how =
    to.basis === "user_stated"
      ? `which say: ${quoted(planned.words)}. Each clock time is the latest at or before when he reported it (${told}), ${ZONE_PLACE} time, and its ritual date follows from that instant, 00:00 to 05:59 being the evening before's: started_at ${local(to.started_at) ?? "not stated"}, ended_at ${local(to.ended_at) ?? "not stated"}.${planned.inferred.length > 0 ? ` The logging agent's own inference (${quoted(planned.inferred)}) is not his and is not kept.` : ""}`
      : `which state no time of his own${planned.inferred.length > 0 ? ` (only the logging agent's inference, ${quoted(planned.inferred)}, not his words)` : ""}, so ${
          to.basis === "unknown"
            ? "with no wall clock of his reports within its ritual day (no receipt, no time its words say he logged it, no write of his report that day, no check-in of an older log), its time is unknown."
            : `its time is when he reported it, as when he says nothing of when, from ${REPORT_TIMES[planned.by]}, each taken as its receipt: ${
                to.started_at === null
                  ? `ended_at. Received at ${local(to.ended_at)}.`
                  : planned.lasted !== null
                    ? `ended_at the last, Received at ${local(to.ended_at)}; started_at that less the ${planned.lasted} minutes its words state, ${local(to.started_at)}.`
                    : `logged as he went, started_at the first, Received at ${local(to.started_at)}; ended_at the last, Received at ${local(to.ended_at)}.`
              }`
        }`;
  const request = {
    op: "correct",
    entity: "workouts",
    id: planned.id,
    patch: { ...(to.date === planned.date ? {} : { date: to.date }), started_at: local(to.started_at), ended_at: local(to.ended_at), basis: to.basis },
    expected_revision: planned.revision,
    reason: "Backfill: the time its details state, as his wall clock when he reported it, in its own fields (schema version 13)",
    source_text: `Backfill of workout times from this workout's own details, ${how}`,
  };
  // Named by its content: the same correction again is answered as before, a different one (the workout read otherwise since) is a request of its own.
  const content = createHash("sha256").update(JSON.stringify(request)).digest("hex").slice(0, 16);
  return { ...request, request_id: `${BACKFILL_ID}:wall-clock:${planned.id}:${content}` };
};

/**
 * `bin/ritualctl --backfill-workout-times [--apply]`: every untimed workout, and every one an earlier run timed, with
 * the timing its words give, or why none is read; with `apply`, each corrected, one rituals refuses listed with its
 * reason. Prints no words.
 */
export const backfillWorkoutTimes = (apply: boolean, root: string = ROOT): Effect.Effect<unknown, ClientError, FileSystem.FileSystem> =>
  Effect.gen(function* () {
    const now = yield* nowMicros;
    const today = ritualDate(now);
    const read = (yield* call({ op: "workouts", from: addDays(today, -3650), to: today }, root)) as { records: Array<Record<string, unknown>> };
    const histories = new Map<string, ReadonlyArray<Change>>();
    for (const w of read.records) histories.set(w.id as string, (yield* call({ op: "history", entity: "workouts", id: w.id }, root)) as Array<Change>);
    // An older log's evening check-ins, read for the time each showed up and nothing else of them.
    const checkIns = yield* Effect.scoped(
      Effect.gen(function* () {
        const store = yield* openStore(join(root, "data"));
        const rows = yield* store.sql<{ date: string; text: string }>`SELECT date,text FROM legacy_checkpoints WHERE checkpoint='evening'`;
        return new Map(rows.flatMap((row) => {
          const at = checkInIn(row.text, row.date);
          return at === null ? [] : [[row.date, at] as const];
        }));
      }),
    );
    const planned = plan(read.records, histories, now, checkIns);
    const timed: Array<Record<string, unknown>> = [];
    const untimed: Array<{ id: string; date: string; why: string }> = [];
    for (const one of planned) {
      if ("unclear" in one) {
        untimed.push({ id: one.id, date: one.date, why: one.unclear });
        continue;
      }
      const result = apply
        ? yield* call(correction(one), root).pipe(
            Effect.map((done) => done as Record<string, unknown>),
            Effect.catchTag("RequiresReview", (refused) => Effect.succeed({ refused: refused.message })),
          )
        : null;
      if (result && "refused" in result) untimed.push({ id: one.id, date: one.date, why: `rituals refused its correction: ${result.refused}` });
      else
        timed.push({
          id: one.id,
          date: one.date,
          type: one.type,
          title: one.title,
          ...(one.to.date === one.date ? {} : { moves_to: one.to.date }),
          started_at: local(one.to.started_at),
          ended_at: local(one.to.ended_at),
          basis: one.to.basis,
          ...(one.to.basis === "message_received" ? { from: one.by } : {}),
          was: one.was,
          ...(result ? { revision: result.revision, replayed: result.replayed } : {}),
        });
    }
    return { applied: apply, timed, left_untimed: untimed, already_timed: read.records.length - planned.length };
  });
