// A run's plans (run.ts): what became of each plan of the day, by the precedence the captain agreed on 5 December
// 2026. His word wins: what his journal says of a plan is kept as his word on it, through the plans module's service
// (DayPlans' journalWords, keepPlanWords below: his sentences found word for word, a word read before kept where this
// reading says nothing of its plan and its journal still holds it; kept before the day's plans are placed by their
// words, so his words count there too); a word
// he gave an agent stands beside it, the latest said winning (the plans module's rule). With no word of his, the data
// says: the plans module's rule's `likely` is a plan he went to and `elsewhere` one he missed, both inferred, and a plan
// he slept through (inside a night of his sleep, with no location against it) is one he missed, inferred. A plan with no
// data stays a plan: nothing is asked of it.
//
// What the data infers is kept as the plan's sources here (store.ts), never as his word: the plans module shows his
// word, and the reconcile's day says what it inferred (reconcile_day). A conflict is his word on whether he went
// against the data: he says he went and his phone was elsewhere, or he says he missed it and it says he was there. It
// waits for his answer (settle.ts), which is kept as his word on the plan. A plan whose venue was looked up by its words
// near where he was (the plans module's spots.ts) keeps how as its place's source, so the day review shows why. A plan
// that was the same outing as a hangout he logged is folded into it (outings.ts, keepOutings below), kept as the plan's
// part through the plans module's service, so the calendar draws it inside the hangout's card.
//
// A plan that lasts days (all day, or longer than 12 hours) is asked of his journal and checked on each of its days; it
// has no time for a conflict, a photo or a hangout to be read against, so the rest here is for the others alone.

import { Effect, Option } from "effect";
import { quoteIn, type CalendarRow, type ModuleCalendar } from "life-archive/sdk/server.ts";
import { DayPlans, type CheckedPlan, type JournalPlanWord, type PlanPart } from "../services.ts";
import type { RunCounts } from "../wire.ts";
import { READER } from "./logged.ts";
import type { RunStore } from "./meals.ts";
import { outingsOf } from "./outings.ts";
import type { JournalRead } from "./read.ts";
import { sameEntry, type Fact, type FoundConflict } from "./store.ts";
import { dayWindow } from "./words.ts";

/** Who the plans module says kept a word he pressed in a plan's drawer (DayPlans' CheckedPlan). */
const PRESSED = "page";

/** What the journals read (`journals`; none: his journal's words before stand) say of the day's plans (`asked`, by id). */
export interface PlanWords {
  readonly journals: readonly JournalRead[];
  readonly words: readonly JournalPlanWord[];
  readonly asked: readonly number[];
  readonly counts: { -readonly [K in keyof RunCounts]: RunCounts[K] };
}

/** Keeps what his journals say of the day's plans as his word on them (a run's words kept, `counts.planWords`), when a journal was read. */
export const keepPlanWords = (work: PlanWords): Effect.Effect<void, Error> =>
  Effect.gen(function* () {
    const service = yield* Effect.serviceOption(DayPlans);
    if (Option.isNone(service) || work.journals.length === 0) return;
    const texts = new Map(work.journals.map((journal) => [journal.day, journal.text]));
    yield* service.value.journalWords({ planIds: work.asked, journalDays: [...texts.keys()], words: work.words, holds: (day, quote) => quoteIn(texts.get(day) ?? "", quote) !== null }, READER);
    work.counts.planWords = work.words.length;
  });

/** What the plans of a run work with, and what they add to. */
export interface PlanWork {
  readonly day: string;
  readonly store: Pick<RunStore, "conflictsOn">;
  /** The nights of his sleep about the day, as the calendar holds them. */
  readonly nights: readonly CalendarRow[];
  readonly now: number;
  readonly counts: { -readonly [K in keyof RunCounts]: RunCounts[K] };
  readonly facts: Fact[];
}

/** Whether a night of his sleep holds the whole of `plan`, as it ran (with no data, as planned, or the times he gave). */
const sleptThrough = (plan: CheckedPlan, nights: readonly CalendarRow[]): boolean => nights.some((night) => night.atEnd !== null && night.at <= plan.start && night.atEnd >= plan.end);

/** The evidence a plan's rule gave, as a source: his location history's, or his photographs' (`photos`, by the plan's id: never a `photo`, which names one photo by its id). */
const evidenceSource = (plan: CheckedPlan): "location" | "photos" => (plan.evidence.some((one) => one.source !== "photos") ? "location" : "photos");

/** The plans of the day, checked (after his journal's words on them are kept, keepPlanWords, and they are placed); the conflicts found. */
export const runPlans = (work: PlanWork): Effect.Effect<{ plans: readonly CheckedPlan[]; found: FoundConflict[] }, Error> =>
  Effect.gen(function* () {
    const service = yield* Effect.serviceOption(DayPlans);
    if (Option.isNone(service)) return { plans: [], found: [] };
    const { from, to } = dayWindow(work.day);
    const plans = (yield* service.value.keepChecked(from, to)).filter((plan) => !plan.lastsDays && plan.planned.end <= work.now);
    const answered = work.store.conflictsOn(work.day).filter((one) => one.kind === "plan" && one.answer !== null);
    const found: FoundConflict[] = [];
    for (const plan of plans) {
      const fact = (source: Fact["source"], ref: string, how: string, words: string): void => void work.facts.push({ entry: plan.key, kind: "plan", source, ref, role: "identity", taken: null, how, words });
      // Where it was found by its words, and how: the place's own source.
      if (plan.place?.from === "looked-up") {
        work.facts.push({ entry: plan.key, kind: "plan", source: plan.rule === "likely" ? evidenceSource(plan) : "location", ref: String(plan.id), role: "place", taken: null, how: "looked up", words: `${plan.place.label}: ${plan.place.how}` });
      }
      const word = plan.word;
      if (word !== null) {
        fact(word.source === "journal" ? "journal" : "words", word.journalDay ?? word.keptBy, "said", `${word.went === "yes" ? "went" : "missed"}: ${word.words}`);
        // What he pressed in the plan's drawer he said with the data in front of him: nothing is left to ask.
        const against = word.keptBy !== PRESSED && ((word.went === "yes" && plan.rule === "elsewhere") || (word.went === "no" && plan.rule === "likely"));
        if (against && !answered.some((one) => sameEntry(one.event, plan.key))) {
          found.push({
            kind: "plan", day: work.day, event: plan.key, photos: [], title: plan.title || "Untitled",
            told: { went: word.went, words: word.words, source: word.source, saidAt: word.saidAt, planId: plan.id },
            data: plan.rule === "elsewhere" ? (plan.why ?? "his location history has him elsewhere") : plan.evidence.map((one) => one.words).join("; "),
          });
        }
        continue;
      }
      if (plan.rule === "likely") {
        fact(evidenceSource(plan), String(plan.id), "inferred", `went: ${plan.evidence.map((one) => one.words).join("; ")}`);
        work.counts.inferred++;
      } else if (plan.rule === "elsewhere") {
        fact("location", String(plan.id), "inferred", `missed: ${plan.why ?? "his location history has him elsewhere"}`);
        work.counts.inferred++;
      } else if (sleptThrough(plan, work.nights)) {
        fact("sleep", String(plan.id), "inferred", "missed: he was asleep through it, and his location history says nothing against it");
        work.counts.inferred++;
      }
    }
    work.counts.conflicts += found.length;
    return { plans, found };
  });

/**
 * Folds each of the day's plans (`plans`, checked and kept) that was the same outing as one of the day's hangouts
 * (`spans`: his hangouts and calls as the calendar holds them) into it, the names of a hangout's people its owner's
 * (`calendar`'s peopleNamed): the plans module keeps them parts of those hangouts and of no others (`counts.folded`).
 * Answers the parts kept.
 */
export const keepOutings = (plans: readonly CheckedPlan[], spans: readonly CalendarRow[], calendar: Pick<ModuleCalendar, "peopleNamed">, counts: PlanWork["counts"]): Effect.Effect<readonly PlanPart[], Error> =>
  Effect.gen(function* () {
    const service = yield* Effect.serviceOption(DayPlans);
    if (Option.isNone(service)) return [];
    const parts = outingsOf(plans, spans, (row) => calendar.peopleNamed(row.module, row.people));
    yield* service.value.keepParts(plans.map((plan) => plan.id), parts, READER);
    counts.folded = parts.length;
    return parts;
  });
