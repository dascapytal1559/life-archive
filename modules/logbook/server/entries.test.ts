// The logbook's service for the other modules (../services.ts's LogbookEntries, entries.ts) over a made-up archive of
// the test's own: a day's entries, with their notes kept in the trail as the reader's, and a new
// entry kept as the tools keep one, placed by the one rule (a time he said, else none on its day) and on the calendar;
// an entry corrected for its asker, its words while nobody else has edited it since the asker last wrote them, its time
// while he has not by hand (an agent's edit gives way to his recorded data); an entry erased again for its asker only
// while nobody has changed it; and each answered the same with nothing written, for a dry run.

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, expectTypeOf, it } from "vitest";
import { Context, Effect, serviceKey, timeOfDay, wallClock, type ModuleLive } from "life-archive/sdk/server.ts";
import { testingLifeArchive, type TestingLifeArchive } from "life-archive/sdk/testing.ts";
import logbookModule from "../module.ts";
import { LogbookEntries, type LoggedCorrection, type LoggedEntry, type NewLoggedEntry } from "../services.ts";
import { logbookEntriesLayer } from "./entries.ts";
import { Logbook, OWNER, type EntryFields } from "./logbook.ts";
import type { EntryKey } from "life-archive/sdk/wire.ts";

let root: string;
let life: TestingLifeArchive;
const reads: Array<{ surface: string; reader: string | null; what: string; scope: unknown }> = [];

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "life-archive-logbook-entries-"));
  life = await testingLifeArchive(root, logbookModule);
  reads.length = 0;
});

afterEach(async () => {
  life.close();
  await rm(root, { recursive: true, force: true });
});

const service = () =>
  Effect.runSync(
    Effect.gen(function* () {
      return yield* LogbookEntries;
    }).pipe(Effect.provide(logbookEntriesLayer(life.module.db!, life.module.context.calendar, { record: (read) => { reads.push(read); } } as ModuleLive["contentLog"]))),
  );

describe("the logbook's entries for another module", () => {
  it("keeps its key, so another module's tag of the same key is the same service, and its shape", () => {
    expect(LogbookEntries.key).toBe("life-archive/LogbookEntries");
    class Other extends serviceKey<Other, unknown>()("life-archive/LogbookEntries") {}
    const offered = { made: "up" };
    expect(Context.get(Context.make(Other as Context.Key<unknown, unknown>, offered), LogbookEntries as Context.Key<unknown, unknown>)).toEqual(offered);
    expectTypeOf<LogbookEntries["Service"]>().toEqualTypeOf<{
      readonly onDays: (days: readonly string[], reader: string) => Effect.Effect<readonly LoggedEntry[]>;
      readonly add: (entry: NewLoggedEntry, by: { readonly by: string; readonly why: string }) => Effect.Effect<LoggedEntry, Error>;
      readonly eraseUnchanged: (key: EntryKey, by: string) => Effect.Effect<"erased" | "kept" | "gone">;
      readonly wouldErase: (key: EntryKey, by: string) => Effect.Effect<"erased" | "kept" | "gone">;
      readonly correctUnchanged: (key: EntryKey, change: LoggedCorrection, by: { readonly by: string; readonly why: string }) => Effect.Effect<"corrected" | "kept" | "gone">;
      readonly wouldCorrect: (key: EntryKey, change: LoggedCorrection, by: string) => Effect.Effect<"corrected" | "kept" | "gone">;
    }>();
  });

  it("answers the entries begun on the days asked, the archive's, each with its day, time and instant, their notes kept in the trail as the reader's, and nothing kept for a day with no note", () => {
    const logbook = new Logbook(life.module.db!);
    const now = Date.now();
    logbook.add({ kind: "meal", what: "Dinner", day: "2026-11-05", time: null, endDay: null, endTime: null, note: "A made-up note: soup.", loggedBy: "test", why: null, now });
    logbook.add({ what: "Weekend away alone", day: "2026-11-04", time: null, endDay: "2026-11-06", endTime: null, note: "", loggedBy: "test", why: null, now });
    // Kept as the 6th's 00:40: the small hours after the 5th's evening, so the 5th's.
    logbook.add({ kind: "meal", what: "Snack", day: "2026-11-06", time: "00:40", endDay: null, endTime: null, note: "", loggedBy: "test", why: null, now });
    logbook.add({ kind: "coffee", what: "Coffee", day: "2026-11-06", time: "08:10", endDay: null, endTime: null, note: "", loggedBy: "test", why: null, now });
    const entries = Effect.runSync(service().onDays(["2026-11-05"], "a-made-up-job"));
    expect(entries.map(({ kind, what, day, time, at, note }) => ({ kind, what, day, time, at, note }))).toEqual([
      { kind: "meal", what: "Dinner", day: "2026-11-05", time: null, at: null, note: "A made-up note: soup." },
      { kind: "meal", what: "Snack", day: "2026-11-05", time: "00:40", at: wallClock("2026-11-06", "00:40"), note: "" },
    ]);
    expect(entries[0]!.key).toEqual({ module: "logbook", origin: "logbook", nativeId: "entry/1" });
    expect(reads).toEqual([{ surface: "job", reader: "a-made-up-job", what: "logbook-note", scope: { entries: "1" } }]);
    reads.length = 0;
    expect(Effect.runSync(service().onDays(["2026-11-06"], "a-made-up-job")).map((one) => one.what)).toEqual(["Coffee"]);
    expect(reads).toEqual([]);
  });

  it("keeps a new entry of the kind asked as the tools do: no time of its own when none is given, a stated one as said, when he told it kept, on the calendar under its kind", () => {
    const untimed = Effect.runSync(service().add({ kind: "meal", what: "Dinner", day: "2026-11-05", time: null, note: "A made-up sentence of his." }, { by: "a-made-up-job", why: "made-up words" }));
    expect(untimed).toMatchObject({ kind: "meal", what: "Dinner", day: "2026-11-05", time: null, note: "A made-up sentence of his." });
    expect(new Logbook(life.module.db!).get(1)).toMatchObject({ kind: "meal", timeBasis: null, loggedBy: "a-made-up-job", why: "made-up words" });
    expect(life.archive.calendarDb.prepare("SELECT subkind FROM event WHERE native_id = 'entry/1'").get()).toEqual({ subkind: "meal" });
    // A time in the small hours is the night after the day's date, as logbook_add places it, and is told of on the day asked.
    const late = Effect.runSync(service().add({ kind: "meal", what: "Snack", day: "2026-11-05", time: "00:30", note: "" }, { by: "a-made-up-job", why: "made-up words" }));
    expect(late).toMatchObject({ day: "2026-11-05", time: "00:30", at: wallClock("2026-11-06", "00:30") });
    expect(new Logbook(life.module.db!).get(2)).toMatchObject({ day: "2026-11-06", time: "00:30", timeBasis: "user_stated" });
    expect(life.archive.calendarDb.prepare("SELECT count(*) AS n FROM event WHERE module = 'logbook'").get()).toEqual({ n: 2 });
    // When he told it kept as such, and as its time when he said none (a detail of his holding list, which the day reconcile finds again by it).
    const told = { at: "2026-11-05T15:40:07+11:00", isTime: true }, toldAt = Date.parse(told.at);
    const told1 = Effect.runSync(service().add({ kind: "entry", what: "Dentist", day: "2026-11-05", time: null, told, note: "" }, { by: "a-made-up-job", why: "made-up words" }));
    expect(told1).toMatchObject({ time: timeOfDay(toldAt), timeBasis: "message_received", toldAt });
    const told2 = Effect.runSync(service().add({ kind: "entry", what: "Haircut", day: "2026-11-05", time: "14:00", told: { ...told, isTime: false }, note: "" }, { by: "a-made-up-job", why: "made-up words" }));
    expect(told2).toMatchObject({ time: "14:00", timeBasis: "user_stated", toldAt });
    const refused = Effect.runSync(Effect.flip(service().add({ kind: "entry", what: " ", day: "2026-11-05", time: null, note: "" }, { by: "a-made-up-job", why: "made-up words" })));
    expect(refused.message).toMatch(/^the logbook kept no entry: /);
  });

  it("erases an entry for its asker only while it is as the asker logged it: never one another logged, nor one edited since", () => {
    const by = "a-made-up-job";
    const asked = (what: string) => Effect.runSync(service().add({ kind: "meal", what, day: "2026-11-05", time: "19:00", note: "" }, { by, why: "made-up words" }));
    const [kept, edited, theirs] = [asked("Dinner"), asked("Lunch"), Effect.runSync(service().add({ kind: "meal", what: "Snack", day: "2026-11-05", time: null, note: "" }, { by: "owner", why: "made-up words" }))];
    new Logbook(life.module.db!).edit(2, { kind: "meal", what: "Lunch: made-up soup", day: "2026-11-05", time: "19:00", endDay: null, endTime: null, timeBasis: "user_stated", timeSource: null, note: "", episodes: null }, { editedBy: "owner", why: null, now: Date.now() });
    expect(Effect.runSync(service().eraseUnchanged(kept.key, by))).toBe("erased");
    expect(Effect.runSync(service().eraseUnchanged(edited.key, by))).toBe("kept");
    expect(Effect.runSync(service().eraseUnchanged(theirs.key, by))).toBe("kept");
    expect(Effect.runSync(service().eraseUnchanged(kept.key, by))).toBe("gone");
    expect(Effect.runSync(service().eraseUnchanged({ module: "exercise", origin: "polar", nativeId: "entry/2" }, by))).toBe("gone");
    expect(new Logbook(life.module.db!).get(1)).toBeNull();
    expect(life.archive.calendarDb.prepare("SELECT native_id FROM event WHERE module = 'logbook' ORDER BY native_id").all().map((row) => (row as { native_id: string }).native_id)).toEqual(["entry/2", "entry/3"]);
  });

  it("corrects an entry's words for its asker while nobody but the asker has edited it since the asker last wrote them, one another logged among them", () => {
    const by = "a-made-up-job";
    const logbook = () => new Logbook(life.module.db!);
    const asked = (what: string) => Effect.runSync(service().add({ kind: "meal", what, day: "2026-11-05", time: "19:00", note: "" }, { by, why: "made-up words" }));
    const [mine, edited] = [asked("Dinner: made-up soup?"), asked("Lunch")];
    logbook().edit(2, { ...fieldsOf(2), what: "Lunch: made-up soup" }, { editedBy: OWNER, why: null, now: Date.now() });
    const asking = { by, why: "made-up words" };
    const change = { what: "Dinner: made-up ramen", note: "A made-up sentence of his." };
    expect(Effect.runSync(service().correctUnchanged(mine.key, change, asking))).toBe("corrected");
    expect(logbook().get(1)).toMatchObject({ what: "Dinner: made-up ramen", note: "A made-up sentence of his.", time: "19:00", loggedBy: by });
    expect(life.archive.calendarDb.prepare("SELECT json_extract(facts, '$.what') AS what FROM event WHERE native_id = 'entry/1'").get()).toEqual({ what: "Dinner: made-up ramen" });
    // The same change again is no change, and done; one edited by another since is kept as it is.
    expect(Effect.runSync(service().correctUnchanged(mine.key, change, asking))).toBe("corrected");
    expect(Effect.runSync(service().correctUnchanged(edited.key, change, asking))).toBe("kept");
    expect(Effect.runSync(service().correctUnchanged({ module: "logbook", origin: "logbook", nativeId: "entry/99" }, change, asking))).toBe("gone");
    // Its own entry, changed only by itself, is still as its asker logged it.
    expect(Effect.runSync(service().eraseUnchanged(mine.key, by))).toBe("erased");
  });

  it("retimes an entry to a time read from his recorded data over an agent's edit made on his word, never over his own by hand, and never clears the agent's hold on its words", () => {
    const by = "a-made-up-job";
    const agent = "a-made-up-agent";
    const logbook = () => new Logbook(life.module.db!);
    const theirs = (what: string) => Effect.runSync(service().add({ kind: "meal", what, day: "2026-11-05", time: "19:00", note: "" }, { by: agent, why: "made-up words" }));
    const [logged, timed, his] = [theirs("Dinner: made-up fish"), theirs("Dinner"), theirs("Lunch")];
    // The agent times one by his word ("use this photo's time"), and gives it his words as its note; he edits another's time by hand.
    logbook().edit(2, { ...fieldsOf(2), note: "A made-up sentence of his." }, { editedBy: agent, why: "made-up words of his", now: Date.now() });
    logbook().edit(2, { ...fieldsOf(2), time: "19:59", timeBasis: "user_stated" }, { editedBy: agent, why: "made-up words of his", now: Date.now() });
    logbook().edit(3, { ...fieldsOf(3), time: "12:30", timeBasis: "user_stated" }, { editedBy: OWNER, why: null, now: Date.now() });
    const asking = { by, why: "made-up words" };
    const at = { day: "2026-11-05", time: "19:54", timeSource: "photos: first of 4, 2026-11-05 19:54" };
    // One another logged and nobody edited is retimed; one an agent timed is retimed too, his own by hand is not.
    expect(Effect.runSync(service().correctUnchanged(logged.key, { at }, asking))).toBe("corrected");
    expect(logbook().get(1)).toMatchObject({ what: "Dinner: made-up fish", time: "19:54", timeBasis: "data_recorded", timeSource: at.timeSource, loggedBy: agent });
    expect(Effect.runSync(service().correctUnchanged(timed.key, { at }, asking))).toBe("corrected");
    expect(logbook().get(2)).toMatchObject({ what: "Dinner", note: "A made-up sentence of his.", time: "19:54", timeBasis: "data_recorded", timeSource: at.timeSource });
    expect(Effect.runSync(service().correctUnchanged(his.key, { at: { ...at, time: "12:41" } }, asking))).toBe("kept");
    expect(logbook().get(3)).toMatchObject({ time: "12:30", timeBasis: "user_stated" });
    // The retime is a write of its time alone: the agent's words still keep its title and note from the asker.
    expect(Effect.runSync(service().correctUnchanged(timed.key, { what: "Dinner: made-up salmon" }, asking))).toBe("kept");
    expect(Effect.runSync(service().correctUnchanged(timed.key, { what: "Dinner: made-up salmon", at }, asking))).toBe("kept");
    expect(logbook().get(2)).toMatchObject({ what: "Dinner", note: "A made-up sentence of his." });
    // An agent's later time gives way again; his own by hand after the asker's write keeps it, as any edit of his does.
    logbook().edit(2, { ...fieldsOf(2), time: "20:10", timeBasis: "user_stated", timeSource: null }, { editedBy: agent, why: null, now: Date.now() });
    expect(Effect.runSync(service().correctUnchanged(timed.key, { at }, asking))).toBe("corrected");
    logbook().edit(1, { ...fieldsOf(1), note: "A made-up note of his own." }, { editedBy: OWNER, why: null, now: Date.now() });
    expect(Effect.runSync(service().correctUnchanged(logged.key, { at: { ...at, time: "19:50" } }, asking))).toBe("kept");
    expect(logbook().get(1)).toMatchObject({ time: "19:54" });
  });

  it("retimes an entry to a time on the archive's day asked, the small hours after its evening on the next date, there both ways", () => {
    const by = "a-made-up-job";
    const late = Effect.runSync(service().add({ kind: "meal", what: "Dinner", day: "2026-11-05", time: "23:40", note: "" }, { by, why: "made-up words" }));
    const asking = { by, why: "made-up words" };
    // A photo of it at 00:15 after the evening of the 5th: asked for on the 5th, kept on the 6th's 00:15.
    const after = { day: "2026-11-05", time: "00:15", timeSource: "photos: first of 2, 2026-11-06 00:15" };
    expect(Effect.runSync(service().wouldCorrect(late.key, { at: after }, by))).toBe("corrected");
    expect(Effect.runSync(service().correctUnchanged(late.key, { at: after }, asking))).toBe("corrected");
    expect(new Logbook(life.module.db!).get(1)).toMatchObject({ day: "2026-11-06", time: "00:15", timeBasis: "data_recorded" });
    expect(Effect.runSync(service().onDays(["2026-11-05"], by)).map(({ day, time, at }) => ({ day, time, at }))).toEqual([{ day: "2026-11-05", time: "00:15", at: wallClock("2026-11-06", "00:15") }]);
    expect(life.archive.calendarDb.prepare("SELECT at FROM event WHERE native_id = 'entry/1'").get()).toEqual({ at: wallClock("2026-11-06", "00:15") });
    // Back to the evening, on the same day.
    expect(Effect.runSync(service().correctUnchanged(late.key, { at: { ...after, time: "23:50", timeSource: "photos: first of 2, 2026-11-05 23:50" } }, asking))).toBe("corrected");
    expect(new Logbook(life.module.db!).get(1)).toMatchObject({ day: "2026-11-05", time: "23:50" });
  });

  it("keeps an entry he logged himself by hand as his own write: neither retitled nor retimed, answered so with nothing written too", () => {
    const by = "a-made-up-job";
    const logbook = () => new Logbook(life.module.db!);
    const his = Effect.runSync(service().add({ kind: "meal", what: "Dinner", day: "2026-11-05", time: "19:00", note: "" }, { by: OWNER, why: "made-up words" }));
    const theirs = Effect.runSync(service().add({ kind: "meal", what: "Dinner", day: "2026-11-05", time: "19:00", note: "" }, { by: "a-made-up-agent", why: "made-up words" }));
    const asking = { by, why: "made-up words" };
    const at = { day: "2026-11-05", time: "19:54", timeSource: "photos: first of 4, 2026-11-05 19:54" };
    for (const change of [{ what: "Dinner: made-up ramen" }, { at }, { what: "Dinner: made-up ramen", at }] as LoggedCorrection[]) {
      expect(Effect.runSync(service().wouldCorrect(his.key, change, by))).toBe("kept");
      expect(Effect.runSync(service().correctUnchanged(his.key, change, asking))).toBe("kept");
    }
    expect(logbook().get(1)).toMatchObject({ what: "Dinner", time: "19:00", timeBasis: "user_stated", loggedBy: OWNER });
    // One an agent logged and nobody edited is still corrected.
    expect(Effect.runSync(service().correctUnchanged(theirs.key, { what: "Dinner: made-up ramen", at }, asking))).toBe("corrected");
    expect(logbook().get(2)).toMatchObject({ what: "Dinner: made-up ramen", time: "19:54" });
  });

  it("answers what a correction or an erasure would come to with nothing written, as the write itself answers", () => {
    const by = "a-made-up-job";
    const agent = "a-made-up-agent";
    const logbook = () => new Logbook(life.module.db!);
    const add = (what: string, who: string) => Effect.runSync(service().add({ kind: "meal", what, day: "2026-11-05", time: "19:00", note: "" }, { by: who, why: "made-up words" }));
    const [mine, timed, his, theirs] = [add("Dinner: made-up soup?", by), add("Dinner", agent), add("Lunch", by), add("Snack", agent)];
    logbook().edit(2, { ...fieldsOf(2), time: "19:59", timeBasis: "user_stated" }, { editedBy: agent, why: "made-up words of his", now: Date.now() });
    logbook().edit(3, { ...fieldsOf(3), what: "Lunch: made-up soup" }, { editedBy: OWNER, why: null, now: Date.now() });
    const at = { day: "2026-11-05", time: "19:54", timeSource: "photos: first of 4, 2026-11-05 19:54" };
    const cases: Array<[EntryKey, LoggedCorrection]> = [
      [mine.key, { what: "Dinner: made-up ramen" }], [mine.key, { what: "Dinner: made-up ramen" }], [mine.key, { at: { ...at, day: "2099-01-01" } }],
      [timed.key, { at }], [timed.key, { what: "Dinner: made-up salmon" }], [his.key, { at }], [his.key, { note: "A made-up note." }],
      [{ module: "logbook", origin: "logbook", nativeId: "entry/99" }, { at }],
    ];
    const edits = () => life.module.db!.prepare("SELECT count(*) AS n FROM entry_edit").get();
    const corrections = cases.map(([key, change]) => {
      const before = edits();
      const would = Effect.runSync(service().wouldCorrect(key, change, by));
      expect(edits()).toEqual(before);
      return [would, Effect.runSync(service().correctUnchanged(key, change, { by, why: "made-up words" }))];
    });
    // Made, made again (so already), a day to come refused, an agent's time given way, its words kept, his own kept twice, none.
    const answers = ["corrected", "corrected", "kept", "corrected", "kept", "kept", "kept", "gone"];
    expect(corrections).toEqual(answers.map((answer) => [answer, answer]));
    const erasures = [theirs.key, his.key, mine.key, mine.key].map((key) => {
      const before = logbook().all().length;
      const would = Effect.runSync(service().wouldErase(key, by));
      expect(logbook().all()).toHaveLength(before);
      return [would, Effect.runSync(service().eraseUnchanged(key, by))];
    });
    // Another's, one he edited, its own, and that one gone.
    expect(erasures).toEqual(["kept", "kept", "erased", "gone"].map((answer) => [answer, answer]));
  });
});

/** Entry `id`'s fields as the logbook keeps them now, for an edit of the test's own. */
function fieldsOf(id: number): EntryFields {
  const { kind, what, day, time, endDay, endTime, timeBasis, timeSource, note, episodes } = new Logbook(life.module.db!).get(id)!;
  return { kind, what, day, time, endDay, endTime, timeBasis, timeSource, note, episodes };
}
