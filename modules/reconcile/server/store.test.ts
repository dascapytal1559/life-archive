// The day reconcile's store (store.ts) on made-up rows: its schema; a photo attached kept, refused once he took it out,
// and dropped once gone from his library; a day's facts made again each run (or those of some kinds alone) while its
// photos attached stay; its runs, their failures in a row and the later look that found nothing changed; its switch;
// the conflicts he is asked, kept once each as a day is run again, and his answer, and how many wait on each day.

import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { NO_COUNTS } from "../wire.ts";
import { RECONCILE_DATABASE } from "./db.ts";
import { ReconcileStore, type Fact } from "./store.ts";

const DAY = "2026-11-30";
const ENTRY = { module: "logbook", origin: "logbook", nativeId: "entry/7" };
const PLAN = { module: "plans", origin: "plans", nativeId: "plan/3" };
const TOLD = { meal: "dinner" as const, dish: "miso salmon", food: "miso salmon", words: "A made-up dinner of miso salmon.", time: null, entry: null };
const found = (uuids: string[], event: typeof ENTRY | null = null) => ({ kind: "meal" as const, day: DAY, told: TOLD, event, photos: uuids.map((uuid, i) => ({ uuid, taken: 10 + i })), meal: "dinner" as const, title: "Dinner: made-up fish?" });
const run = (at: number, error: string | null = null) => ({ ...NO_COUNTS, day: DAY, at, seconds: 1, fingerprint: "f", journals: "day" as const, pictures: true, unlooked: null, calls: 2, error });

/** A reconcile.sqlite in memory, at the schema. */
function database(): DatabaseSync {
  const db = new DatabaseSync(":memory:");
  for (const step of RECONCILE_DATABASE.migrations) db.exec(step);
  return db;
}

describe("the reconcile's store", () => {
  it("brings a plan's fact his photographs gave, once kept as a photo by the plan's id, to a source of its own, and leaves a photo's as it was", () => {
    const db = new DatabaseSync(":memory:");
    db.exec(RECONCILE_DATABASE.migrations[0]!);
    const add = db.prepare("INSERT INTO source (module, origin, native_id, kind, day, source, ref, role, taken, how, words, at) VALUES (?, ?, ?, ?, ?, 'photo', ?, ?, ?, ?, ?, 1)");
    add.run(PLAN.module, PLAN.origin, PLAN.nativeId, "plan", DAY, "3", "identity", null, "inferred", "went: 3 photos at it");
    add.run(ENTRY.module, ENTRY.origin, ENTRY.nativeId, "meal", DAY, "MADE-UP-PHOTO-1", "attached", 10, "matched", "");
    for (const step of RECONCILE_DATABASE.migrations.slice(1)) db.exec(step);
    const store = new ReconcileStore(db);
    expect(store.photoIds()).toEqual(["MADE-UP-PHOTO-1"]);
    expect(store.sourcesOn(DAY).map((row) => [row.kind, row.source, row.ref])).toEqual([["meal", "photo", "MADE-UP-PHOTO-1"], ["plan", "photos", "3"]]);
  });

  it("keeps a photo attached, refuses one he took out, and drops one gone from his library", () => {
    const store = new ReconcileStore(database());
    expect(store.link({ uuid: "A", kind: "meal", entry: ENTRY, day: DAY, taken: 10, how: "matched" }, 1)).toBe(true);
    expect(store.link({ uuid: "A", kind: "meal", entry: ENTRY, day: DAY, taken: 10, how: "matched" }, 1)).toBe(false);
    expect(store.link({ uuid: "B", kind: "meal", entry: ENTRY, day: DAY, taken: 11, how: "alone" }, 1)).toBe(true);
    const [a] = store.linksOf([ENTRY]);
    expect(store.removeLink(a!.id, 2)).toMatchObject({ uuid: "A" });
    expect(store.keptOut("meal")).toEqual(new Set(["A"]));
    expect(store.link({ uuid: "A", kind: "meal", entry: ENTRY, day: DAY, taken: 10, how: "matched" }, 3)).toBe(false);
    // Kept out of meals alone: a plan may still hold it.
    expect(store.link({ uuid: "A", kind: "plan", entry: PLAN, day: DAY, taken: 10, how: "inside" }, 3)).toBe(true);
    store.dropPhotos(["B"]);
    expect(store.linksOn(DAY).map((link) => [link.uuid, link.kind])).toEqual([["A", "plan"]]);
    expect(store.photoIds()).toEqual(["A"]);
  });

  it("makes a day's facts again each run, its photos attached staying", () => {
    const store = new ReconcileStore(database());
    store.link({ uuid: "A", kind: "meal", entry: ENTRY, day: DAY, taken: 10, how: "matched" }, 1);
    const fact = (words: string): Fact => ({ entry: ENTRY, kind: "meal", source: "journal", ref: DAY, role: "identity", taken: null, how: "said", words });
    store.keepFacts(DAY, [fact("his journal: miso salmon"), { ...fact("the first of 1 photos, 19:05"), source: "photo", ref: "A", role: "time", taken: 10, how: "photos" }], 2);
    expect(store.sourcesOf([ENTRY]).map((row) => [row.source, row.role, row.words])).toEqual([
      ["journal", "identity", "his journal: miso salmon"], ["photo", "attached", ""], ["photo", "time", "the first of 1 photos, 19:05"],
    ]);
    store.keepFacts(DAY, [fact("his journal: salmon")], 3);
    expect(store.sourcesOn(DAY).map((row) => [row.source, row.role, row.words])).toEqual([["journal", "identity", "his journal: salmon"], ["photo", "attached", ""]]);
  });

  it("makes a day's facts of some kinds alone again, its others staying", () => {
    const store = new ReconcileStore(database());
    const meal: Fact = { entry: ENTRY, kind: "meal", source: "journal", ref: DAY, role: "identity", taken: null, how: "said", words: "his journal: miso salmon" };
    const plan = (words: string): Fact => ({ entry: PLAN, kind: "plan", source: "location", ref: "3", role: "identity", taken: null, how: "inferred", words });
    store.keepFacts(DAY, [meal, plan("went: his phone there")], 1);
    store.keepFacts(DAY, [plan("missed: his phone elsewhere")], 2, ["plan"]);
    expect(store.sourcesOn(DAY).map((row) => [row.kind, row.words])).toEqual([["meal", "his journal: miso salmon"], ["plan", "missed: his phone elsewhere"]]);
  });

  it("keeps a day's latest run, counts its failures in a row, and when a later look found nothing changed", () => {
    const store = new ReconcileStore(database());
    store.ran(run(1, "the AI did not answer"));
    store.ran(run(2, "the AI did not answer"));
    expect(store.runOf(DAY)).toMatchObject({ at: 2, failures: 2, error: "the AI did not answer", checkedAt: null });
    store.ran(run(3));
    expect(store.runOf(DAY)).toMatchObject({ at: 3, failures: 0, error: null, journals: "day", pictures: true, calls: 2 });
    store.checked(DAY, 9);
    expect(store.runOf(DAY)?.checkedAt).toBe(9);
    expect(store.runs(5).map((one) => one.day)).toEqual([DAY]);
    expect(store.runOf("2026-12-01")).toBeNull();
  });

  it("keeps the nightly job off until he switches it on", () => {
    const store = new ReconcileStore(database());
    expect(store.nightly()).toBe(false);
    store.setNightly(true);
    expect(store.nightly()).toBe(true);
    store.setNightly(false);
    expect(store.nightly()).toBe(false);
  });
});

describe("the conflicts he is asked", () => {
  it("keeps one once as its day is run again, the same by its meal and photos, lets go one not found again, and keeps one he answered", () => {
    const store = new ReconcileStore(database());
    store.keepConflicts(DAY, ["meal", "plan"], [found(["A", "B"]), found(["C"], ENTRY)], 5);
    const [first, second] = store.conflictsOn(DAY);
    expect(first).toMatchObject({ kind: "meal", day: DAY, told: TOLD, event: null, photos: [{ uuid: "A", taken: 10 }, { uuid: "B", taken: 11 }], meal: "dinner", title: "Dinner: made-up fish?", answer: null, at: 5 });
    expect(second).toMatchObject({ event: ENTRY, photos: [{ uuid: "C", taken: 10 }] });
    store.keepConflicts(DAY, ["meal", "plan"], [found(["B", "D"])], 6);
    expect(store.conflictsOn(DAY).map((one) => [one.id, one.photos.map((photo) => photo.uuid)])).toEqual([[first!.id, ["B", "D"]]]);
    store.answer(first!.id, "two", ENTRY, "Two dinners, a made-up second one.");
    expect(store.conflictAt(first!.id)).toMatchObject({ answer: "two", event: ENTRY, answerWords: "Two dinners, a made-up second one." });
    store.keepConflicts(DAY, ["meal", "plan"], [], 7);
    expect(store.conflictsOn(DAY).map((one) => one.answer)).toEqual(["two"]);
    expect(store.conflictAt(999)).toBeNull();
  });

  it("keeps a plan's conflict with what he said and what the data says", () => {
    const store = new ReconcileStore(database());
    const told = { went: "yes" as const, words: "Went to the made-up talk.", source: "journal" as const, saidAt: 4, planId: 3 };
    store.keepConflicts(DAY, ["meal", "plan"], [{ kind: "plan", day: DAY, event: PLAN, photos: [], title: "Made-up talk", told, data: "his phone 3.2 km away" }], 5);
    expect(store.conflictsOn(DAY)).toEqual([expect.objectContaining({ kind: "plan", event: PLAN, told, title: "Made-up talk", data: "his phone 3.2 km away", answer: null })]);
  });

  it("counts the conflicts still open on each day that has one", () => {
    const store = new ReconcileStore(database());
    store.keepConflicts(DAY, ["meal", "plan"], [found(["A"]), found(["B"], ENTRY)], 5);
    store.keepConflicts("2026-06-01", ["meal", "plan"], [{ ...found(["C"]), day: "2026-06-01" }], 5);
    expect(store.openConflictDays()).toEqual(new Map([[DAY, 2], ["2026-06-01", 1]]));
    for (const one of store.conflictsOn("2026-06-01")) store.answer(one.id, "two", ENTRY);
    store.answer(store.conflictsOn(DAY)[0]!.id, "one", ENTRY);
    expect(store.openConflictDays()).toEqual(new Map([[DAY, 1]]));
  });
});
