// His holding list (heldStore.ts, held.ts, heldAgents.ts) on a made-up day, with stand-ins for the AI and the logbook
// (../testing/standIns.ts): a detail he told joins the event it is about or makes it, in his words; nothing he told is
// lost, whatever fails or is erased, and nothing is filed twice, whatever is run or asked again. The AI's own question is
// held by what is kept of its answer (heldFrom): never an event not listed, nor a title that is not his words.

import { Context, Layer } from "effect";
import { describe, expect, it } from "vitest";
import { Effect, isoAt, timeOfDay, wallClock, type CalendarRow } from "life-archive/sdk/server.ts";
import { AiService, NO_AI } from "life-archive/sdk/testing.ts";
import { LogbookEntries, type LoggedEntry } from "../services.ts";
import { spanRow, standInAi, standInCalendar, standInLogbook, storeOf } from "../testing/standIns.ts";
import { reconcileAgents } from "./agents.ts";
import { AiFailed, counted, type DayAi } from "./ai.ts";
import { planDay } from "./dryRun.ts";
import type { ReconcileHere } from "./here.ts";
import { heldFrom, type HeldAnswer, type HeldInput } from "./heldQuestion.ts";
import { runDay } from "./run.ts";

const DAY = "2026-11-14";
const at = (time: string) => wallClock(DAY, time);
const told = (time: string) => `${new Date(at(time)).toISOString().slice(0, 19)}Z`;
/** A hangout of the day with a made-up friend. */
const HANGOUT = spanRow("hangout", "friend-map", "58", at("18:00"), at("20:00"), [4]);

/** A made-up day with `rows` and what he `logged` on its calendar, its tools as an agent calls them, and its runs. */
function dayOf({ logged = [] as LoggedEntry[], rows = [HANGOUT], held = (() => null) as (input: HeldInput, at: number) => HeldAnswer, ai = undefined as DayAi | undefined } = {}) {
  const store = storeOf();
  const logbook = standInLogbook(logged);
  const base = standInCalendar({ rows, entries: logbook.entries, people: { 4: "Ada Sample" } });
  const erased = new Set<string>();
  const entryRow = (entry: LoggedEntry): CalendarRow => ({
    ...spanRow("logbook_entry", "logbook", entry.key.nativeId, entry.at ?? wallClock(entry.day, "00:00"), null), day: entry.day, subkind: entry.kind === "entry" ? null : entry.kind,
    facts: { what: entry.what, timed: entry.time !== null }, toldAt: entry.toldAt, ...(entry.timeBasis === null ? {} : { timeBasis: entry.timeBasis }),
  });
  const onCalendar = () => [...rows.filter((row) => !erased.has(row.nativeId)), ...logbook.entries.map(entryRow)];
  const calendar = {
    ...base,
    rowsAt: (keys: readonly { module: string; nativeId: string }[]) => onCalendar().filter((row) => keys.some((key) => key.module === row.module && key.nativeId === row.nativeId)),
    rowsBetween: (from: number, to: number, kinds?: readonly string[]) => onCalendar().filter((row) => row.at < to && (row.atEnd ?? row.at) >= from && (kinds === undefined || kinds.includes(row.kind))),
  };
  const standIn = standInAi({ held });
  const parts = () => {
    const asked = { calls: 0 };
    return { store, ai: counted(ai ?? standIn.ai, asked), calendar, pictures: true, asked };
  };
  const layer = logbook.layer as Layer.Layer<never>;
  const services = Context.make(AiService, NO_AI).pipe(Context.add(LogbookEntries, logbook.service)) as Context.Context<never>;
  const tools = reconcileAgents(() => ({ store, heldChanged: () => undefined }) as unknown as ReconcileHere, calendar).tools;
  const call = async (name: string, input: Record<string, unknown>) =>
    (await Effect.runPromise((tools.find((tool) => tool.name === name)!.run as unknown as (input: unknown, call: unknown) => Effect.Effect<unknown, Error, never>)(input, { agent: "made-up-agent", grants: [] }).pipe(Effect.provide(services)))) as Record<string, never>;
  let ids = 0;
  return {
    store, logbook, asked: standIn.asked, call, erase: (nativeId: string) => void erased.add(nativeId),
    tell: (words: string, when = "20:30", more: Record<string, unknown> = {}) => call("reconcile_hold", { request_id: `made-up-${++ids}`, words, told: told(when), ...more }),
    run: () => Effect.runPromise(runDay(parts(), DAY).pipe(Effect.provide(layer))),
    plan: () => Effect.runPromise(planDay(parts(), DAY).pipe(Effect.provide(layer))),
    asks: async (to = DAY) => ((await call("reconcile_day", { from: to, to })) as unknown as { held: { asks: Array<{ item: number; question: string }>; waiting: number } }).held,
    words: () => [...store.held.open(), ...store.held.placed()].map((item) => item.words).sort(),
  };
}

const entry = (nativeId: string, what: string, time: string | null, extra: Partial<LoggedEntry> = {}): LoggedEntry => ({
  key: { module: "logbook", origin: "logbook", nativeId }, kind: "entry", what, day: DAY, time, at: time === null ? null : at(time), timeBasis: time === null ? null : "user_stated", toldAt: 1, note: "", ...extra,
});

const make = (title: string, kind: "entry" | "coffee" | "meal" = "entry"): HeldAnswer => ({ make: kind, title });

describe("a run over his holding list", () => {
  it("gives a detail to the event it is about, whatever its kind, his words that event's source", async () => {
    const day = dayOf({ held: ({ events }) => ({ event: events.findIndex((event) => event.label === "Hangout with Ada Sample") }) });
    await day.tell("Ada has found a made-up flat near the river.");
    expect(await day.run()).toMatchObject({ error: null, heldJoined: 1, heldMade: 0, heldAsked: 0 });
    expect(day.logbook.added).toEqual([]);
    expect(day.store.held.open()).toEqual([]);
    expect(day.store.held.placedOf({ module: "friend-map", origin: "friend-map", nativeId: "58" }).map((item) => [item.words, item.placed.how])).toEqual([["Ada has found a made-up flat near the river.", "joined"]]);
  });

  it("makes the event of his words where the day has none, at the time he gave or told it, and one event of two details of it", async () => {
    const day = dayOf({ held: ({ items }, i) => (items[i]!.words.includes("dentist") ? make("dentist") : items[i]!.words.includes("fish") ? { with: items.findIndex((item) => item.words.includes("dentist")) } : make("pho", "meal")) });
    await day.tell("The dentist said no made-up cavities.", "15:40");
    await day.tell("They have a fish tank there.", "16:00");
    await day.tell("Had pho for lunch.", "16:05", { time: "12:30" });
    expect(await day.run()).toMatchObject({ heldJoined: 1, heldMade: 2, heldAsked: 0 });
    expect(day.logbook.entries.map((one) => [one.kind, one.what, one.time, one.timeBasis, one.toldAt, one.note])).toEqual([
      ["entry", "Dentist", "15:40", "message_received", at("15:40"), "The dentist said no made-up cavities."],
      ["meal", "Lunch: pho", "12:30", "user_stated", at("16:05"), "Had pho for lunch."],
    ]);
  });

  it("leaves one it cannot place on the list and asks him of it each day, until he says", async () => {
    const day = dayOf();
    const { item } = await day.tell("It was the blue one after all.", "15:40", { about: "the thing" });
    expect(await day.asks()).toEqual({ asks: [], waiting: 1 });
    expect(await day.run()).toMatchObject({ error: null, heldAsked: 1 });
    expect(await day.asks("2026-11-13")).toEqual({ asks: [], waiting: 0 });
    const later = await day.asks("2026-11-20");
    expect(later).toEqual({ asks: [{ item, day: DAY, question: expect.stringContaining('"It was the blue one after all."') }], waiting: 0 });
    await day.call("reconcile_held_change", { request_id: "his-answer", item, entry: { module: "friend-map", origin: "friend-map", native_id: "58" } });
    expect(await day.asks("2026-11-20")).toEqual({ asks: [], waiting: 0 });
    expect(day.words()).toEqual(["It was the blue one after all."]);
  });

  it("keeps every detail as it was when the AI fails, and files each once when run again, and again", async () => {
    let fails = true;
    const { ai } = standInAi({ held: () => make("dentist") });
    const day = dayOf({ ai: { ...ai, held: (input) => (fails ? Effect.fail(new AiFailed({ message: "the AI did not answer in time" })) : ai.held(input)) } });
    await day.tell("The dentist said no made-up cavities.");
    expect(await day.run()).toMatchObject({ error: "the AI did not answer in time" });
    expect([day.store.held.open(DAY)[0]!.lookedAt, day.logbook.added.length]).toEqual([null, 0]);
    fails = false;
    expect(await day.run()).toMatchObject({ error: null, heldMade: 1 });
    expect(await day.run()).toMatchObject({ error: null, heldMade: 0, heldJoined: 0 });
    expect(day.logbook.entries.map((one) => one.what)).toEqual(["Dentist"]);
  });

  it("makes no second event of one filed already: by a run stopped before it could say so, by an agent, or while the AI was asked", async () => {
    const words = "The dentist said no made-up cavities.";
    const stopped = dayOf({ logged: [entry("entry/30", "Dentist", "15:40", { note: words, toldAt: at("15:40") })], held: () => make("dentist") });
    await stopped.tell(words, "15:40");
    expect(await stopped.run()).toMatchObject({ heldJoined: 1, heldMade: 0 });
    expect(stopped.asked.filter((one) => one.kind === "held")).toEqual([]);

    const day = dayOf({ held: (): HeldAnswer => {
      day.logbook.entries.push(entry("entry/31", "Haircut", "14:00"));
      return make("haircut");
    } });
    await day.tell("Got a haircut, they cut it too short.");
    expect(await day.run()).toMatchObject({ heldJoined: 1, heldMade: 0 });
    expect([stopped.logbook.added, day.logbook.added]).toEqual([[], []]);
  });

  it("puts a detail back on the list when the event it joined is gone, without making that event again, and drops the words of an event he erased that was made of them", async () => {
    const day = dayOf({ held: ({ items, events }, i) => (items[i]!.words.includes("flat") ? (events.some((one) => one.kind === "hangout") ? { event: events.findIndex((one) => one.kind === "hangout") } : make("flat")) : make("dentist")) });
    await day.tell("Ada has found a made-up flat.");
    await day.tell("The dentist said no made-up cavities.");
    await day.run();
    day.erase("58");
    day.logbook.entries.length = 0;
    expect(await day.run()).toMatchObject({ error: null, heldMade: 0, heldAsked: 1 });
    expect([day.words(), day.logbook.entries]).toEqual([["Ada has found a made-up flat."], []]);
    expect((await day.asks()).asks[0]!.question).toContain("The event it was with is gone");
  });

  // The logbook's entries may be kept off the calendar and put back (the captain, 28 December 2026: "for medical reporting we don't show on calendar").
  it("leaves the words with an entry kept off the calendar, joined to it or what it was made of, for when it is put back", async () => {
    const day = dayOf({ logged: [entry("entry/30", "Walk by the river", "10:00")], held: ({ items, events }, i) => (items[i]!.words.includes("river") ? { event: events.findIndex((one) => one.label === "Walk by the river") } : make("dentist")) });
    await day.tell("The river was high.");
    await day.tell("The dentist said no made-up cavities.");
    expect(await day.run()).toMatchObject({ heldJoined: 1, heldMade: 1 });
    const placed = day.store.held.placed();
    const back = placed.map((item) => day.logbook.keepOff(item.placed.entry.nativeId));
    expect(await day.run()).toMatchObject({ error: null, heldMade: 0, heldAsked: 0 });
    expect([day.store.held.open(), day.store.held.placed()]).toEqual([[], placed]);
    for (const put of back) put();
    await day.run();
    expect([day.store.held.placed(), day.logbook.added.length]).toEqual([placed, 1]);
  });

  it("says in a dry run what it would do with each, and does none of it", async () => {
    const day = dayOf({ held: ({ items }, i) => (items[i]!.words.includes("flat") ? { event: 0 } : items[i]!.words.includes("dentist") ? make("dentist") : null) });
    for (const words of ["Ada has found a made-up flat.", "The dentist said no made-up cavities.", "It was the blue one."]) await day.tell(words);
    const before = day.store.held.open();
    const plan = await day.plan();
    expect(plan.events.map((event) => [event.kind, event.title, event.does, event.sources.map((one) => one.words)])).toEqual([
      ["hangout", "Hangout", ["hold"], ['"Ada has found a made-up flat."']],
      ["other", "Dentist", ["make"], ['"The dentist said no made-up cavities."']],
    ]);
    expect(plan.asks).toEqual([expect.stringContaining("It was the blue one.")]);
    expect([day.store.held.open(), day.logbook.added]).toEqual([before, []]);
  });
});

describe("an event of his holding list with no time of its own", () => {
  const row = (kind: string, module: string, nativeId: string, facts: CalendarRow["facts"], more: Partial<CalendarRow> = {}): CalendarRow =>
    ({ ...spanRow(kind, module, nativeId, at("00:00"), null), day: DAY, facts, ...more });
  // Each with no time, marked as its module marks it.
  const untimed = [
    row("plans_event", "plans", "1", { title: "Made-up fair", allDay: true }),
    row("call", "friend-map", "2", { untimed: true }, { toldAt: 1 }),
    row("hangout", "friend-map", "3", { time: null }, { toldAt: 1 }),
    row("logbook_entry", "logbook", "4", { what: "Made-up errand", timed: false }, { toldAt: 1 }),
    row("film", "media", "5", { timed: false }),
    row("workout", "exercise", "6", { sport: "RUNNING" }, { origin: "rituals" }),
    row("ritual_habit", "rituals", "7", { name: "Stretch", tick: true }, { subkind: "unknown" }),
  ];
  // Each with a time and no word of how it is known: logged before the archive kept that.
  const timed = [
    row("hangout", "friend-map", "8", { time: "18:00" }, { at: at("18:00"), toldAt: 1 }),
    row("call", "friend-map", "9", {}, { at: at("19:00"), toldAt: 1 }),
    row("film", "media", "10", { timed: true }, { at: at("20:00"), toldAt: 1 }),
  ];

  it("is told to an agent and in a dry run as having none, and one with a time and no word of how it is known keeps it", async () => {
    const rows = [...untimed, ...timed];
    const day = dayOf({ rows, held: (_input, i) => ({ event: i }) });
    for (const [i] of rows.entries()) await day.tell(`Made-up detail ${i + 1}.`);
    const times = Object.fromEntries([...untimed.map((one) => [one.nativeId, null]), ["8", at("18:00")], ["9", at("19:00")], ["10", at("20:00")]]) as Record<string, number | null>;
    const told = (as: (ms: number) => string) => Object.fromEntries(Object.entries(times).map(([id, ms]) => [id, ms === null ? null : as(ms)]));
    expect(Object.fromEntries((await day.plan()).events.map((event) => [event.entry!.nativeId, event.time]))).toEqual(told(timeOfDay));
    await day.run();
    const listed = (await day.call("reconcile_held", { day: DAY })) as unknown as { placed: Array<{ event: { at: string | null; entry: { native_id: string } } }> };
    expect(Object.fromEntries(listed.placed.map((item) => [item.event.entry.native_id, item.event.at]))).toEqual(told(isoAt));
  });
});

describe("what an agent asks of his holding list", () => {
  it("is made once by its request's id, and never brings back what he took off", async () => {
    const day = dayOf();
    const asked = { request_id: "message-1", words: "The dentist has a fish tank.", told: told("15:40") };
    const { item } = await day.call("reconcile_hold", asked);
    expect(await day.call("reconcile_hold", asked)).toMatchObject({ item, again: true });
    await expect(day.call("reconcile_hold", { ...asked, words: "Something else." })).rejects.toThrow(/used before for something else/);
    expect(day.words()).toEqual(["The dentist has a fish tank."]);
    await day.call("reconcile_held_remove", { request_id: "message-2", item });
    expect(await day.call("reconcile_hold", asked)).toEqual({ item, off: true, again: true });
    expect(day.words()).toEqual([]);
  });

  it("moves a detail placed wrongly to the event he says, taking out the one made of it", async () => {
    const day = dayOf({ held: () => make("flat") });
    const { item } = await day.tell("Ada has found a made-up flat.");
    await day.run();
    expect(await day.call("reconcile_held_change", { request_id: "his-word", item, entry: { module: "friend-map", origin: "friend-map", native_id: "58" } })).toMatchObject({ made: "erased", event: { how: "said" } });
    expect([day.logbook.entries, day.words()]).toEqual([[], ["Ada has found a made-up flat."]]);
  });
});

describe("the AI's answer over his holding list", () => {
  it("is kept only for an event listed, or a title found word for word in what he said", () => {
    const day = dayOf();
    const item = (words: string, about = "") => ({ ...day.store.held.hold({ id: words, asks: words }, { words, about, day: DAY, time: null, timeBasis: null, toldAt: 1 }, "made-up-agent", 1).item! });
    const input: HeldInput = { day: DAY, journals: [], events: [{ label: "Hangout", kind: "hangout", at: null }], items: [item("Got a haircut."), item("They were late.", "the plumber"), item("It hurt."), item("It was fine."), item("The chair was cold.")] };
    const answer = JSON.stringify({ details: [
      { detail: 1, event: 0, make: "entry", title: "Haircut" }, { detail: 2, event: 0, make: "entry", title: "plumber" },
      { detail: 3, event: 0, make: "entry", title: "Dentist appointment" }, { detail: 4, event: 2, make: "none", title: "" },
      { detail: 5, event: 0, make: "none", title: "", with: 1 },
    ] });
    expect(heldFrom(answer, input)).toEqual([make("haircut"), make("plumber"), null, null, { with: 0 }]);
  });
});
