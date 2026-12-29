// The plans module's service for the other modules (dayPlans.ts, ../services.ts's DayPlans), over the made-up plans:
// the plans of a span checked by the rule, each by its calendar key; what his journal says of some plans kept, and kept
// on while the journal holds it, refused for a plan not asked about or a word with nothing in it; and an answer he gave an agent
// kept as his word. Each word changed shows on the plan's calendar row at once.

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { addDays, calendarDayOf, Clock, dayStart, Effect, Layer, wallClock } from "life-archive/sdk/server.ts";
import { setClock, testingLifeArchive, type TestingLifeArchive } from "life-archive/sdk/testing.ts";
import type { PlansEventEvent } from "../events.ts";
import { firstMadeUpDay, madeUpPlanEvents, stoppedAt, writeMadeUpPlans } from "../fixtures/plans.ts";
import plansModule from "../module.ts";
import { DayPlans, type JournalPlanWord, type JournalReading } from "../services.ts";
import { planRowsOf } from "../settings.ts";
import { PLANS } from "../wire.ts";
import { applyPlans } from "./apply.ts";
import { dayPlansLayer } from "./dayPlans.ts";
import { checksOn } from "./kept.ts";
import { keepWord } from "./words.ts";

setClock({ timeZone: "Australia/Melbourne", locale: "en-AU" });
const NOW = wallClock("2026-12-05", "12:00");
const FIRST = firstMadeUpDay(calendarDayOf(NOW));
const CLOCK = Layer.succeed(Clock.Clock, stoppedAt(NOW));

let root: string;
let life: TestingLifeArchive;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), `${PLANS}-day-plans-`));
  life = await testingLifeArchive(root, plansModule);
  writeMadeUpPlans(life.module.db!, root, NOW);
  life.archive.calendar.rebuild();
});

afterEach(async () => {
  life.close();
  await rm(root, { recursive: true, force: true });
});

const db = () => life.module.db!;
const idOf = (title: string) => (db().prepare("SELECT id FROM plan WHERE title = ?").get(title) as { id: number }).id;
const service = <A, E>(use: (plans: DayPlans["Service"]) => Effect.Effect<A, E>) =>
  Effect.runPromise(Effect.gen(function* () { return yield* use(yield* DayPlans); }).pipe(Effect.provide(Layer.merge(dayPlansLayer(planRowsOf(db()), life.module.context.calendar, null), CLOCK))));
const failure = <A, E>(use: (plans: DayPlans["Service"]) => Effect.Effect<A, E>) => service((plans) => Effect.flip(use(plans)));
const row = (title: string) => life.archive.calendar.sink.rowsOf(PLANS).find((one) => one.facts.title === title)!;
const span = () => ({ from: dayStart(addDays(FIRST, 8)), to: dayStart(addDays(FIRST, 10)) });
const said = (planId: number, went: "yes" | "no", words: string): JournalPlanWord => ({ planId, went, start: null, end: null, words, journalDay: addDays(FIRST, 9), saidAt: wallClock(addDays(FIRST, 9), "21:00") });
/** A reading of the journals of the tenth made-up day and the next, for `planIds`: what it found, and the journals' text now (what it found alone unless said). */
const reading = (planIds: readonly number[], words: readonly JournalPlanWord[], text = words.map((word) => word.words).join(" ")): JournalReading => ({ planIds, journalDays: [addDays(FIRST, 9), addDays(FIRST, 10)], words, holds: (_day, quote) => text.includes(quote) });

describe("the plans module's DayPlans", () => {
  it("answers the plans of a span checked by the rule, in the order they begin, each by its key on the calendar", async () => {
    const plans = await service((one) => one.checked(span().from, span().to));
    expect(plans.map((plan) => [plan.title, plan.key.nativeId === `plan/${plan.id}`, plan.allDay])).toEqual([
      ["Team lunch", true, false], ["Picnic with Ada Sample", true, false], ["Call with Bruno Example", true, false],
      ["Day off", true, true], ["Groceries", true, false], ["Dentist", true, false],
    ]);
    // The made-up agent's word on the call wins over the rule.
    expect(plans.find((plan) => plan.title === "Call with Bruno Example")).toMatchObject({ verdict: "went", word: { went: "yes", source: "agent" } });
  });

  // The captain, 21 December 2026 ("stop the matching from missing events that are backed"): a birthday his journal told
  // of was confirmed by one reading and lost by the next, which said nothing of it though the journal still did.
  it("keeps what his journal says of the plans asked about and shows it on the calendar, a word a later reading misses staying while the journal still holds it", async () => {
    const picnic = idOf("Picnic with Ada Sample");
    const dentist = idOf("Dentist");
    await service((one) => one.journalWords(reading([picnic, dentist], [said(picnic, "yes", "Got to the made-up park around 6:40."), said(dentist, "no", "I slept through the made-up dentist.")]), "reconcile"));
    let plans = await service((one) => one.checked(span().from, span().to));
    expect(plans.find((plan) => plan.id === dentist)).toMatchObject({ verdict: "missed", word: { went: "no", source: "journal", keptBy: "reconcile", journalDay: addDays(FIRST, 9) } });
    expect(row("Dentist").facts).toMatchObject({ went: "no", heard: "I slept through the made-up dentist." });
    // Read again, the dentist passed over though the journal still tells of it: the word stays.
    const park = [said(picnic, "yes", "Got to the made-up park around 6:40.")];
    await service((one) => one.journalWords(reading([picnic, dentist], park, "Got to the made-up park around 6:40. I slept through the made-up dentist."), "reconcile"));
    expect(row("Dentist").facts).toMatchObject({ went: "no" });
    // Read again with the dentist no longer told of: his journal's word on it goes.
    await service((one) => one.journalWords(reading([picnic, dentist], park), "reconcile"));
    plans = await service((one) => one.checked(span().from, span().to));
    expect(plans.find((plan) => plan.id === dentist)!.word).toBeNull();
    expect(row("Dentist").facts.went).toBeUndefined();
    expect(plans.find((plan) => plan.id === picnic)!.word).toMatchObject({ went: "yes", source: "journal" });
  });

  it("refuses a word on a plan not asked about, or one with no words", async () => {
    const picnic = idOf("Picnic with Ada Sample");
    const dentist = idOf("Dentist");
    expect((await failure((one) => one.journalWords(reading([picnic], [said(dentist, "no", "Made-up words.")]), "reconcile"))).message).toMatch(/not among those/);
    expect((await failure((one) => one.journalWords(reading([picnic], [said(picnic, "yes", "  ")]), "reconcile"))).message).toMatch(/verbatim/);
    expect((await service((one) => one.checked(span().from, span().to))).find((plan) => plan.id === picnic)!.word).toBeNull();
  });

  it("keeps his answer to an agent as his word on the plan, the latest said winning", async () => {
    const dentist = idOf("Dentist");
    await service((one) => one.journalWords(reading([dentist], [said(dentist, "no", "I slept through the made-up dentist.")]), "reconcile"));
    await service((one) => one.agentWord({ planId: dentist, went: "yes", words: "I went after all, the made-up dentist ran late.", saidAt: wallClock(addDays(FIRST, 9), "22:00") }, "reconcile"));
    expect((await service((one) => one.checked(span().from, span().to))).find((plan) => plan.id === dentist)).toMatchObject({ verdict: "went", word: { went: "yes", source: "agent" } });
    expect(row("Dentist").facts).toMatchObject({ went: "yes" });
    expect((await failure((one) => one.agentWord({ planId: 99_999, went: "no", words: "Made-up words.", saidAt: 1 }, "reconcile"))).message).toMatch(/no plan 99999/);
  });

  // The captain agreed on 9 December 2026: a word that says when a plan ran counts as went, and the newest he said wins.
  it("takes a later word of only a time as his word that he went, whatever he said before", async () => {
    const dentist = idOf("Dentist");
    await service((one) => one.journalWords(reading([dentist], [said(dentist, "no", "I slept through the made-up dentist.")]), "reconcile"));
    const began = wallClock(addDays(FIRST, 9), "14:10");
    keepWord(db(), { planId: dentist, went: null, start: began, end: null, words: "It began at ten past two.", source: "agent", journalDay: null, saidAt: wallClock(addDays(FIRST, 9), "23:00"), keptBy: "made-up-agent", keptAt: NOW });
    const plan = (await service((one) => one.checked(span().from, span().to))).find((one) => one.id === dentist);
    expect(plan).toMatchObject({ verdict: "went", word: { went: "yes", source: "agent", words: "It began at ten past two.", start: began, end: null } });
  });

  it("takes both times from his latest word that gives a time, never an end an older word gave before a later start", async () => {
    const dentist = idOf("Dentist");
    const day = addDays(FIRST, 9);
    const word = (start: string | null, end: string | null, words: string, saidAt: string) =>
      keepWord(db(), { planId: dentist, went: start !== null && end !== null ? "yes" : null, start: start === null ? null : wallClock(day, start), end: end === null ? null : wallClock(day, end), words, source: "agent", journalDay: null, saidAt: wallClock(day, saidAt), keptBy: "made-up-agent", keptAt: NOW });
    word("14:00", "15:00", "It ran from two to three.", "22:00");
    word("16:00", null, "No, it began at four.", "23:00");
    const plan = (await service((one) => one.checked(span().from, span().to))).find((one) => one.id === dentist);
    expect(plan).toMatchObject({ verdict: "went", start: wallClock(day, "16:00"), word: { went: "yes", words: "It ran from two to three.", start: wallClock(day, "16:00"), end: null } });
  });

  // The captain, 21 December 2026 ("stop the matching from missing events that are backed"): what comes late for a day is
  // looked at again only while a plan of the day still has nothing to back it, however old.
  it("gives the days with a plan ended and nothing to back it, not those all confirmed, said missed or still to come", async () => {
    const [eighth, ninth] = [addDays(FIRST, 8), addDays(FIRST, 9)];
    const unbacked = (days: readonly string[] | null = null) => service((one) => one.unbacked(days));
    // The ninth day's plans: the groceries confirmed, the dentist missed by his phone alone, the day off with nothing.
    expect(await unbacked()).toEqual(expect.arrayContaining([ninth]));
    expect(await unbacked([eighth, ninth])).toEqual([ninth]);
    for (const title of ["Day off", "Dentist"]) await service((one) => one.agentWord({ planId: idOf(title), went: "no", words: "I did not go to the made-up one.", saidAt: NOW }, "made-up-agent"));
    expect(await unbacked([eighth, ninth])).toEqual([]);
  });

  describe("when Google moves a plan (agreed 9 December 2026)", () => {
    const dentistEvent = madeUpPlanEvents(calendarDayOf(NOW)).find((one): one is PlansEventEvent => one.kind === "plans-event" && one.title === "Dentist")!;
    let stamp = dentistEvent.updated;
    const move = (start: number, end: number, title = dentistEvent.title) =>
      applyPlans([{ ...dentistEvent, title, start, end, updated: ++stamp }], db(), { id: 1, platform: "google-calendar", kind: "live", seenAt: NOW, folder: root });
    const dentistNow = async (title = "Dentist") => (await service((one) => one.checked(dayStart(addDays(FIRST, 6)), dayStart(addDays(FIRST, 10))))).find((plan) => plan.title === title)!;

    it("sets his word on it aside on another day, where he may speak of it anew, and has it again when it moves back", async () => {
      const dentist = idOf("Dentist");
      await service((one) => one.journalWords(reading([dentist], [said(dentist, "no", "I slept through the made-up dentist.")]), "reconcile"));
      const there = move(wallClock(addDays(FIRST, 7), "14:00"), wallClock(addDays(FIRST, 7), "15:00"));
      expect((await dentistNow()).word).toBeNull();
      expect(there.rows.find((one) => one.facts.title === "Dentist")!.facts.went).toBeUndefined();
      // The day it moved to read: his journal says nothing of it there, which takes no word of the first day away.
      await service((one) => one.journalWords(reading([dentist], []), "reconcile"));
      move(dentistEvent.start, dentistEvent.end);
      expect(await dentistNow()).toMatchObject({ verdict: "missed", word: { went: "no", words: "I slept through the made-up dentist." } });
    });

    it("keeps his word whole when it is renamed, and that he went when it only changes its time that day, letting go of a time he gave outside the new ones", async () => {
      const dentist = idOf("Dentist");
      const day = addDays(FIRST, 9);
      keepWord(db(), { planId: dentist, went: null, start: wallClock(day, "14:10"), end: wallClock(day, "15:20"), words: "It ran from ten past two to twenty past three.", source: "agent", journalDay: null, saidAt: wallClock(day, "23:00"), keptBy: "made-up-agent", keptAt: NOW });
      move(dentistEvent.start, dentistEvent.end, "Dentist again");
      expect(await dentistNow("Dentist again")).toMatchObject({ verdict: "went", word: { start: wallClock(day, "14:10"), end: wallClock(day, "15:20") } });
      move(wallClock(day, "15:00"), wallClock(day, "16:00"));
      expect(await dentistNow()).toMatchObject({ verdict: "went", word: { went: "yes", start: null, end: wallClock(day, "15:20") } });
    });
  });

  it("keeps the rule's own check of a plan, its why among it, whatever his word says of the plan", async () => {
    const dentist = idOf("Dentist");
    const check = async () => (await service((one) => one.keepChecked(span().from, span().to)), checksOn(db(), [dentist]).get(dentist)!);
    const before = await check();
    expect(before.why).not.toBeNull();
    for (const went of ["yes", "no"] as const) {
      await service((one) => one.journalWords(reading([dentist], [said(dentist, went, "Made-up words of his journal.")]), "reconcile"));
      expect(await check()).toMatchObject({ rule: before.rule, why: before.why });
    }
  });
});

describe("where each plan stands on the calendar", () => {
  it("shows the fixture's checks: the picnic, the call and the groceries confirmed, the dentist missed, the day off unproven", () => {
    const stands = (title: string) => row(title).facts.standing;
    expect([stands("Picnic with Ada Sample"), stands("Call with Bruno Example"), stands("Groceries"), stands("Dentist"), stands("Day off"), stands("Lunch with Bruno Example")])
      .toEqual(["confirmed", "confirmed", "confirmed", "missed", "unproven", "unproven"]);
    expect(row("Picnic with Ada Sample").facts.sources).toBe("calendar,location");
    expect(row("Call with Bruno Example").facts.sources).toBe("calendar,told");
  });

  it("confirms a plan his journal says he went to at once, with no location of his read", async () => {
    const dentist = idOf("Dentist");
    await service((one) => one.journalWords(reading([dentist], [said(dentist, "yes", "Made it to the made-up dentist after all.")]), "reconcile"));
    expect(row("Dentist").facts).toMatchObject({ standing: "confirmed", sources: "calendar,journal" });
  });
});
