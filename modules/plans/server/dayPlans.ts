// The plans module's service for the other modules (../services.ts's DayPlans): the plans over a span checked by the
// rule (checks.ts: his location history and his photographs against each, his word winning), as plans_to_confirm reads
// them, each by its row's key on the calendar; and his word on a plan kept by another module: what his journal says of
// some plans (the day reconcile reads his journal, modules/reconcile/), made those words and no others, and an answer he
// gave an agent to a question the reconcile asked (a plan his word and his location disagree on). Each word changed is
// pushed into the calendar, so the plan shows it at once, as is each plan whose check says something new (checks.ts's
// checkAndKeep). And the plans whose place no name it knows says, and the venues the words the reconcile's AI took
// from each name, looked up on a map near where he was through it (spots.ts, venues.ts, lookup.ts). And the plans that
// are part of another event of his, the same outing as a hangout he logged, as the reconcile found them (parts.ts). And
// the days whose plans a source that came late may back (unbacked.ts).

import type { DatabaseSync } from "node:sqlite";
import { Stream } from "effect";
import { addDays, Clock, Effect, Layer, Option, transaction, type ModuleCalendar } from "life-archive/sdk/server.ts";
import { DayPlans, LocationNear, type CheckedPlan, type JournalReading } from "../services.ts";
import { PLANS } from "../wire.ts";
import { checkAndKeep, checkedBetween, type HeardCheck } from "./checks.ts";
import { daysOf, lastsDays } from "./days.ts";
import { planNumbered, rowsOf, type PlanRows } from "./plans.ts";
import type { PlaceMap } from "./lookup.ts";
import { keepParts } from "./parts.ts";
import { lookUpVenues, unplacedBetween } from "./spots.ts";
import { unbackedDays } from "./unbacked.ts";
import { forgetWord, journalWordsOn, keepWord, unkeepable, type Word } from "./words.ts";

/** A plan as another module reads it: when it ran (times.ts), the plan's own times apart. */
const toldOf = ({ plan, place, verdict, rule, why, evidence, line, word, ran }: HeardCheck): CheckedPlan => ({
  key: { module: PLANS, origin: PLANS, nativeId: `plan/${plan.id}` },
  id: plan.id,
  title: plan.title,
  location: plan.location,
  start: ran.start,
  end: ran.end,
  timesFrom: { start: ran.startFrom, end: ran.endFrom },
  planned: { start: plan.start, end: plan.end },
  allDay: plan.allDay !== null,
  days: daysOf(plan),
  lastsDays: lastsDays(plan),
  verdict,
  rule,
  why,
  line,
  place: place === null ? null : { label: place.label, lat: place.lat, lng: place.lng, radiusM: place.radiusM, from: place.from === "looked-up" ? "looked-up" : place.from.startsWith("taught") ? "taught" : "named", how: place.how },
  evidence: evidence.map(({ source, from, to, count, words }) => ({ source, from, to, count, words })),
  word: word === null ? null : { went: word.went, start: word.start, end: word.end, words: word.words, source: word.source, journalDay: word.journalDay, keptBy: word.keptBy, saidAt: word.saidAt },
});

/** What his journals said before of the plans `read` asked about that it takes back; a word set aside (words.ts's moved) is none of its. */
function takenBack(db: DatabaseSync, { planIds, journalDays, words, holds }: JournalReading): Word[] {
  return journalWordsOn(db, planIds).filter((was) => {
    const plan = planNumbered(db, was.planId)!;
    const day = was.journalDay!;
    const { first, last } = daysOf(plan);
    const isOfPlan = day >= first && day <= addDays(last, 1);
    const found = words.find((word) => word.planId === was.planId);
    // A plan that lasts days is asked about on each: what another of its days' journals said of it stands.
    const replaced = found !== undefined && (lastsDays(plan) ? found.journalDay === day : journalDays.includes(day));
    return !isOfPlan || replaced || (journalDays.includes(day) && !holds(day, was.words));
  });
}

/**
 * The service over the module's plans as rows (`rows`: its database), each word and check changed pushed into
 * `calendar`, a plan's venue looked up on `map` (null: the lookup is off).
 */
export const dayPlansLayer = (rows: PlanRows, calendar: Pick<ModuleCalendar, "push">, map: PlaceMap | null): Layer.Layer<DayPlans> => {
  const { db } = rows;
  return Layer.succeed(DayPlans, {
    checked: (from, to, would) =>
      Effect.gen(function* () {
        const now = yield* Clock.currentTimeMillis;
        const said = would && {
          without: new Set(takenBack(db, would.read).map((word) => word.id)),
          words: would.read.words.map((word) => ({ ...word, source: "journal" as const, keptBy: would.keptBy, keptAt: now })),
        };
        return (yield* checkedBetween(db, from, to, now, said)).map(toldOf);
      }),
    keepChecked: (from, to) => checkAndKeep(rows, calendar, from, to).pipe(Effect.map((checked) => checked.map(toldOf))),
    journalWords: (read, keptBy) =>
      Effect.gen(function* () {
        const now = yield* Clock.currentTimeMillis;
        const { words } = read;
        const asked = new Set(read.planIds);
        for (const word of words) {
          if (!asked.has(word.planId)) return yield* Effect.fail(new Error(`plan ${word.planId} was not among those whose words are made these`));
          const refused = unkeepable(word);
          if (refused !== null) return yield* Effect.fail(new Error(refused));
        }
        const changed = transaction(db, () => {
          const gone = takenBack(db, read);
          for (const was of gone) forgetWord(db, was.id);
          for (const word of words) keepWord(db, { ...word, source: "journal", keptBy, keptAt: now });
          return [...new Set([...gone, ...words].map((word) => word.planId))];
        });
        if (changed.length > 0) calendar.push(rowsOf(rows, changed));
      }),
    agentWord: (word, keptBy) =>
      Effect.gen(function* () {
        const now = yield* Clock.currentTimeMillis;
        const refused = unkeepable({ ...word, start: null, end: null });
        if (refused !== null) return yield* Effect.fail(new Error(refused));
        if (db.prepare("SELECT 1 FROM plan WHERE id = ?").get(word.planId) === undefined) return yield* Effect.fail(new Error(`no plan ${word.planId}`));
        keepWord(db, { planId: word.planId, went: word.went, start: null, end: null, words: word.words, source: "agent", journalDay: null, saidAt: word.saidAt, keptBy, keptAt: now });
        calendar.push(rowsOf(rows, [word.planId]));
      }),
    // With the lookup off there is nothing to look up, so nothing is asked for its words.
    unplaced: (from, to) => (map === null ? Effect.succeed([]) : unplacedBetween(db, from, to)),
    lookUp: (named, keptBy) => lookUpVenues(rows, calendar, map, named, keptBy),
    keepParts: (planIds, parts, keptBy) =>
      Effect.gen(function* () {
        const now = yield* Clock.currentTimeMillis;
        const changed = yield* Effect.try({ try: () => keepParts(db, planIds, parts, keptBy, now), catch: (error) => (error instanceof Error ? error : new Error(String(error))) });
        if (changed.length > 0) calendar.push(rowsOf(rows, changed));
      }),
    unbacked: (days) => Clock.currentTimeMillis.pipe(Effect.map((now) => unbackedDays(rows, now, days))),
    located: Stream.unwrap(Effect.serviceOption(LocationNear).pipe(Effect.map((location) => (Option.isSome(location) ? location.value.changes : Stream.empty)))),
  });
};
