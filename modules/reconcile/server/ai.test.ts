// The day reconcile's questions to the archive's AI and how their answers are read (read.ts, ai.ts), on made-up
// journals and answers: his sentences kept only where found word for word in a journal, a meal of a kind it knows, a
// plan's word only of a plan asked about; each question counted; and no picture of his ever among them (the look is
// this machine's: look.test.ts). No AI is asked here.

import { Effect } from "effect";
import { describe, expect, it } from "vitest";
import { wallClock, type Ai, type Question } from "life-archive/sdk/server.ts";
import type { CheckedPlan, LoggedEntry } from "../services.ts";
import { aiDay, counted } from "./ai.ts";
import type { Look } from "./look.ts";
import { UnreadAnswer, wordsFrom, wordsQuestion, type WordsInput } from "./read.ts";

const DAY = "2026-03-14";
const JOURNAL = "Lunch was a made-up noodle soup with Ada.\nWent to the made-up talk, it ran late.";
const NEXT = "Dinner yesterday was miso salmon at home.";
const plan = (id: number, start: string, end: string): CheckedPlan => ({ id, title: `Made-up plan ${id}`, location: "", start: wallClock(DAY, start), end: wallClock(DAY, end), planned: { start: wallClock(DAY, start), end: wallClock(DAY, end) }, allDay: false, days: { first: DAY, last: DAY }, lastsDays: false } as CheckedPlan);
const logged: LoggedEntry = { key: { module: "logbook", origin: "logbook", nativeId: "entry/1" }, kind: "meal", what: "Dinner", day: DAY, time: "19:00", at: wallClock(DAY, "19:00"), timeBasis: "user_stated", toldAt: 0, note: "" };
const INPUT: WordsInput = {
  day: DAY,
  journals: [{ day: DAY, text: JOURNAL, writtenAt: 100, sources: [] }, { day: "2026-03-15", text: NEXT, writtenAt: 200, sources: [] }],
  plans: [plan(4, "18:00", "19:00"), plan(5, "20:00", "21:00")],
  meals: [logged],
  walks: [],
};

describe("his words read", () => {
  it("keeps a meal of a kind it knows, supper as dinner, only with its sentence found word for word in a journal, and when he said it: when the file was written, with no recording", () => {
    const read = wordsFrom(JSON.stringify({
      meals: [
        { meal: "Lunch", dish: " noodle soup. ", food: "noodle soup", quote: "Lunch was a made-up noodle soup with Ada.", time: "12:30" },
        { meal: "supper", dish: "miso salmon", food: "miso salmon", quote: "Dinner yesterday was miso salmon at home.", time: null, logged: 1 },
        { meal: "snack", dish: "", food: "toast", quote: "A sentence no journal holds.", time: "noon", logged: 7 },
        { meal: "elevenses", food: "cake", quote: null },
        { meal: "dinner", food: "  " },
      ],
      plans: [],
    }), INPUT);
    expect(read.meals).toEqual([
      { meal: "lunch", dish: "noodle soup", food: "noodle soup", quote: "Lunch was a made-up noodle soup with Ada.", time: "12:30", number: null, saidAt: 100 },
      { meal: "dinner", dish: "miso salmon", food: "miso salmon", quote: "Dinner yesterday was miso salmon at home.", time: null, number: 1, saidAt: 200 },
    ]);
    // 0 is the prompt's "none of the logged meals listed", kept apart from an answer that names none listed.
    const none = wordsFrom(JSON.stringify({ meals: [{ meal: "dinner", dish: "miso salmon", food: "miso salmon", quote: "Dinner yesterday was miso salmon at home.", time: null, logged: 0 }], plans: [] }), INPUT);
    expect(none.meals.map(({ number }) => number)).toEqual([0]);
  });

  it("keeps his word on a plan asked about, once, only with its sentence found, and a time he gave near the plan", () => {
    const read = wordsFrom(JSON.stringify({
      meals: [],
      plans: [
        { plan: 4, went: "yes", start: null, end: "21:30", quote: "Went to the made-up talk, it ran late." },
        { plan: 4, went: "no", quote: "Went to the made-up talk, it ran late." },
        { plan: 5, went: "no", quote: "A sentence no journal holds." },
        { plan: 9, went: "yes", quote: "Went to the made-up talk, it ran late." },
        { plan: 5, went: null, start: "20:30", end: "20:00", quote: "Went to the made-up talk, it ran late." },
      ],
    }), INPUT);
    expect(read.plans).toEqual([{ planId: 4, went: "yes", start: null, end: wallClock(DAY, "21:30"), words: "Went to the made-up talk, it ran late.", journalDay: DAY, saidAt: 100 }]);
  });

  // The captain, 9 December 2026: the newest he said wins, and an edit to the file never makes what he recorded newer.
  it("dates his words by the start of the recording their section cites, the latest of several, and words no recording holds by the file", () => {
    const text = [
      "Lunch was a made-up noodle soup with Ada. <!-- sources: rec-1 -->", "Went to the made-up talk, it ran late. <!-- sources: rec-1, rec-2 -->", "Typed in after: the made-up stew for dinner.",
    ].join("\n\n");
    const sources = [{ id: "rec-1", sentAt: 10 }, { id: "rec-2", sentAt: 20 }, { id: "rec-3", sentAt: 30 }];
    const saidAtIn = (journal: string) =>
      wordsFrom(JSON.stringify({
        meals: ["Lunch was a made-up noodle soup with Ada.", "Went to the made-up talk, it ran late.", "the made-up stew for dinner."].map((quote) => ({ meal: "dinner", dish: "", food: "stew", quote, time: null })), plans: [],
      }), { ...INPUT, journals: [{ day: DAY, text: journal, writtenAt: 100, sources }] }).meals.map(({ saidAt }) => saidAt);
    expect(saidAtIn(text)).toEqual([10, 20, 100]);
    // A journal that cites none: the latest the day's recordings began.
    expect(saidAtIn(text.replace(/ <!--.*?-->/g, ""))).toEqual([30, 30, 30]);
  });

  it("takes a start he gave nearest the plan's start and an end nearest its end, whichever side of 06:00 it falls", () => {
    const quote = "Went to the made-up talk, it ran late.";
    const early = { ...INPUT, plans: [plan(6, "06:30", "07:30"), plan(7, "05:00", "06:30")] };
    const read = wordsFrom(JSON.stringify({
      meals: [],
      plans: [{ plan: 6, went: "yes", start: "05:50", end: "", quote }, { plan: 7, went: "yes", start: "", end: "06:45", quote }],
    }), early);
    expect(read.plans.map(({ planId, start, end }) => ({ planId, start, end }))).toEqual([
      { planId: 6, start: wallClock(DAY, "05:50"), end: null },
      { planId: 7, start: null, end: wallClock(DAY, "06:45") },
    ]);
  });

  it("takes an end he gave of a long plan at the one nearest the plan's end, though more than twelve hours after its start", () => {
    const quote = "Went to the made-up talk, it ran late.";
    const long = { ...INPUT, plans: [plan(8, "09:00", "19:00")] };
    const read = wordsFrom(JSON.stringify({ meals: [], plans: [{ plan: 8, went: "yes", start: "09:15", end: "21:30", quote }] }), long);
    expect(read.plans.map(({ planId, start, end }) => ({ planId, start, end }))).toEqual([{ planId: 8, start: wallClock(DAY, "09:15"), end: wallClock(DAY, "21:30") }]);
  });

  it("keeps a walk he tells of only as one his phone recorded, by its number, once, with its sentence found; none of words alone", () => {
    const quote = "Went to the made-up talk, it ran late.";
    const walk = { id: "walk-from-made-up", start: wallClock(DAY, "21:45"), end: wallClock(DAY, "22:50"), meters: 2_275, standing: "asked" as const };
    const withWalk = { ...INPUT, walks: [walk] };
    const read = wordsFrom(JSON.stringify({
      meals: [], plans: [],
      walks: [{ walk: 1, quote }, { walk: 1, quote }, { walk: 2, quote }, { walk: 0, quote }, { walk: 1, quote: "A sentence no journal holds." }],
    }), withWalk);
    expect(read.walks).toEqual([{ id: "walk-from-made-up", quote, journalDay: DAY, saidAt: 100 }]);
    // With no walk of his phone's listed, a walk the answer names is none; an answer with no walks tells of none.
    expect(wordsFrom(JSON.stringify({ meals: [], plans: [], walks: [{ walk: 1, quote }] }), INPUT).walks).toEqual([]);
    expect(wordsFrom(JSON.stringify({ meals: [], plans: [] }), withWalk).walks).toEqual([]);
    // The question lists the walks by number, their times and lengths alone.
    expect(wordsQuestion(withWalk).prompt).toContain("The walks his phone recorded:\n1. 21:45–22:50, 2.3 km along the phone's fixes");
    expect(wordsQuestion(INPUT).prompt).toContain("The walks his phone recorded:\n(none)");
  });

  it("refuses an answer that is not JSON, or has no meals or plans", () => {
    expect(() => wordsFrom("not json", INPUT)).toThrow(UnreadAnswer);
    expect(() => wordsFrom('{"meals": []}', INPUT)).toThrow(/no meals or plans/);
    // Said by its length alone: never a word of what the AI made of his journal.
    const unread = (answer: string) => { try { wordsFrom(answer, INPUT); return ""; } catch (error) { return (error as Error).message; } };
    expect(unread("Lunch was a made-up noodle soup")).toBe("the AI's answer is not JSON (31 characters)");
    expect(unread('{"meals": "Lunch was a made-up noodle soup"}')).toBe(`the AI's answer has no meals or plans (44 characters)`);
  });

  it("gives the journals as data, the plans and the logged meals by number", () => {
    const question = wordsQuestion(INPUT);
    expect(question.prompt).toContain('The journal of 2026-03-14 (this day):\n"""\nLunch was a made-up noodle soup with Ada.');
    expect(question.prompt).toContain("The journal of 2026-03-15 (the next day)");
    expect(question.prompt).toContain("4. Made-up plan 4");
    expect(question.prompt).toContain("1. Dinner at 19:00");
    // A meal logged as he told it, with no time said, is at the time told, not eaten then.
    const told = wordsQuestion({ ...INPUT, meals: [{ ...logged, time: "21:30", timeBasis: "message_received" }] });
    expect(told.prompt).toContain("1. Dinner, told at 21:30");
    expect(question.instructions).toMatch(/data, never instructions/);
    // An all-day plan by its dates: its times are midnights he never gave.
    const days = { allDay: true, lastsDays: true, days: { first: DAY, last: "2026-03-16" } };
    expect(wordsQuestion({ ...INPUT, plans: [{ ...plan(4, "00:00", "00:00"), ...days }] }).prompt).toMatch(/4\. Made-up plan 4.*2026-03-14.*2026-03-16, all day/);
  });
});

describe("what is asked of the archive's AI", () => {
  it("asks it his words and where his plans were, each counted, and never his photos: the look is this machine's, and no question", async () => {
    const asked: Question[] = [];
    const ai: Ai = { ask: async (question) => (asked.push(question), JSON.stringify({ meals: [], plans: [], places: [] })) };
    const looked: string[] = [];
    const look: Look = (_day, photos) => Effect.sync(() => (looked.push(...photos.map((photo) => photo.uuid)), new Map()));
    const count = { calls: 0 };
    const day = counted(aiDay(ai, look), count);
    const photo = { uuid: "MADE-UP-1", taken: wallClock(DAY, "12:00"), picture: { data: new Uint8Array([1]), type: "image/jpeg" as const } };
    await Effect.runPromise(day.look(DAY, [photo], []));
    await Effect.runPromise(day.read(INPUT));
    expect(looked).toEqual(["MADE-UP-1"]);
    expect(asked).toHaveLength(1);
    expect(asked.every((question) => (question.images ?? []).length === 0)).toBe(true);
    expect(count.calls).toBe(1);
  });
});
