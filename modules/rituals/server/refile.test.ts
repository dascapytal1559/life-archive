// Rituals' re-file of a day whose close moved (refile.ts), over a throwaway store of the test's own and a made-up
// journal: the captain, 24 December 2026, "it's not a static 6 a.m. but it's a tentative 6 a.m. until a sleep tells us
// otherwise". A glass of water he logged at 07:04 on the Saturday, filed on the Saturday by the tentative 06:00, is
// the Friday evening's once his sleep at 07:30 closes the Friday: it moves there through ritualctl, its receipt kept,
// and the Saturday's tick goes with it; fruit at 07:05 stays on the Saturday, as the Friday has fruit answered
// already; a stretch he dated to the Friday at 09:00, while that morning was tentative, stays as he dated it, said; and
// the pre-bed memo at 07:04 ticks the Friday's journal habit. The store is made by ritualctl's own process, as a new
// installation's is, and each request after is answered in this one (tests/helpers/ritualctlHere.ts).

import { writeFile } from "node:fs/promises";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Stream } from "effect";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { Effect } from "life-archive/sdk/server.ts";
import { followDayClosesFile, fromLocal, isoformat } from "../src/instants.ts";
import { JournalDays, type JournalSourceFacts } from "../services.ts";
import { ritualctl } from "./agents.ts";
import { ritualsRefile } from "./refile.ts";
import { tickRequestId } from "./requestIds.ts";

vi.mock("./agents.ts", async (original) => {
  const agents = await original<typeof import("./agents.ts")>();
  const { ritualctlOnceMade } = await import("../tests/helpers/ritualctlHere.ts");
  return { ...agents, ritualctl: ritualctlOnceMade(agents.ritualctl) };
});

const FRIDAY = "2026-11-20";
const SATURDAY = "2026-11-21";
const WEDNESDAY = "2026-11-25";
const THURSDAY = "2026-11-26";

let root: string;
let folder: string;

const at = (date: string, hour: number, minute = 0) => {
  const local = fromLocal(date, hour, minute);
  return isoformat(local.micros, local.offsetSeconds);
};

const read = (request: Record<string, unknown>) => Effect.runPromise(ritualctl(folder, request)) as Promise<{ records: Array<Record<string, any>> }>;
const dayOf = async (day: string) => (await read({ op: "rituals", from: day, to: day })).records[0];
const checkinsOf = (day: Record<string, any> | undefined): number[] => day!.checkins.map((stamp: string) => Date.parse(stamp));
const eventsOf = async (day: string) => (await read({ op: "habit_events", from: day, to: day })).records;

/** The pre-bed memo, as the journal's re-file leaves its record: on the Friday. */
const memo: JournalSourceFacts = {
  id: "voicememo-made-up-pre-bed", schema: "journal-source-v1", channel: "voice-memo", provider: "apple-voice-memos",
  sentAt: at(SATURDAY, 7, 4), logicalRitualDate: FRIDAY, continuationOf: null, recordingKind: "monologue",
};
const journal = Effect.provideService(JournalDays, {
  text: () => Effect.succeed(null),
  writtenAt: () => Effect.succeed(null),
  sources: (day) => Effect.succeed(day === FRIDAY ? [memo] : []),
  changes: Stream.empty,
});

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "life-archive-rituals-refile-"));
  folder = join(root, "archive");
  const source = (id: string) => `Made-up setup. Source ID ${id}. Received at 2026-11-01T09:00:00Z.`;
  for (const [name, more] of [["Diary", { journal: true }], ["Water", {}], ["Fruit", {}], ["Stretch", {}]] as const) {
    await Effect.runPromise(ritualctl(folder, { op: "habit_add", record: { name, measure: "tick", since: "2026-11-01", ...more }, request_id: `made-up-${name}:habit`, source_text: source(`made-up-${name}`) }));
  }
  await read({
    op: "ritual_put", date: FRIDAY, patch: { fruit: false }, events: [],
    request_id: "made-up-msg-1:ritual", source_text: `No fruit today [made up]. Source ID made-up-msg-1. Received at ${at(FRIDAY, 22)}.`,
  });
  await read({
    op: "ritual_put", date: SATURDAY, patch: { water: true, fruit: true },
    events: [{ habit: "water", done_at: at(SATURDAY, 7, 4), basis: "user_stated" }, { habit: "fruit", done_at: at(SATURDAY, 7, 5), basis: "user_stated" }],
    request_id: "made-up-msg-2:ritual", source_text: `Water at 7:04 and fruit at 7:05 [made up]. Source ID made-up-msg-2. Received at ${at(SATURDAY, 7, 6)}.`,
  });
  await read({
    op: "ritual_put", date: FRIDAY, patch: { stretch: true }, events: [{ habit: "stretch", done_at: at(SATURDAY, 9), basis: "user_stated" }],
    request_id: "made-up-msg-4:ritual", source_text: `Friday's stretch, at 9 this morning [made up]. Source ID made-up-msg-4. Received at ${at(SATURDAY, 9, 5)}.`,
  });
  await read({
    op: "ritual_put", date: THURSDAY, patch: { water: true }, events: [{ habit: "water", done_at: at(THURSDAY, 7, 4), basis: "user_stated" }],
    request_id: "made-up-msg-3:ritual", source_text: `Water at 7:04 [made up]. Source ID made-up-msg-3. Received at ${at(THURSDAY, 7, 6)}.`,
  });
  // The Friday closes as he fell asleep at 07:30 on the Saturday, and the Wednesday at 07:30 on the Thursday, as the archive writes them.
  const night = (day: string, asleep: string) => ({ day, at: Date.parse(asleep) + 1, night: { module: "made-up-sleep", origin: "made-up", nativeId: `night-${day}` } });
  await writeFile(join(folder, "day-closes.json"), JSON.stringify({ format: 1, closes: [night(FRIDAY, at(SATURDAY, 7, 30)), night(WEDNESDAY, at(THURSDAY, 7, 30))] }));
  followDayClosesFile(join(folder, "day-closes.json"));
}, 60_000);

afterAll(async () => {
  followDayClosesFile(undefined);
  await rm(root, { recursive: true, force: true });
});

it("moves a doing to the evening the new close puts it in when that evening has it unreported, and leaves one it has", async () => {
  const refile = { day: FRIDAY, from: Date.parse(at(SATURDAY, 6)), to: Date.parse(at(SATURDAY, 7, 30)) + 1 };
  const lines = await Effect.runPromise(ritualsRefile(folder)(refile, false).pipe(journal));
  const dated = expect.stringMatching(/^left stretch's doing at .* on 2026-11-20, as it was dated: the closes now put it in 2026-11-21$/);
  expect(lines).toEqual([
    dated,
    expect.stringMatching(/^would move water's doing at .* from 2026-11-21 to 2026-11-20$/),
    expect.stringMatching(/^left fruit's doing at .* from 2026-11-21 to 2026-11-20: 2026-11-20 has fruit reported already \(answered false\)$/),
    `would tick the journal habit of ${FRIDAY} from ${memo.id}, at its start ${memo.sentAt}`,
  ]);
  expect((await eventsOf(SATURDAY)).map((event) => event.habit).sort()).toEqual(["fruit", "water"]);

  await Effect.runPromise(ritualsRefile(folder)(refile, true).pipe(journal));
  const friday = await eventsOf(FRIDAY);
  expect(friday.map((event) => event.habit).sort()).toEqual(["diary", "stretch", "water"]);
  const water = friday.find((event) => event.habit === "water")!;
  expect([Date.parse(water.done_at), water.basis, Date.parse(water.received_at)]).toEqual([Date.parse(at(SATURDAY, 7, 4)), "user_stated", Date.parse(at(SATURDAY, 7, 6))]);
  expect(await dayOf(FRIDAY)).toMatchObject({ water: true, fruit: false, diary: true });
  expect((await eventsOf(SATURDAY)).map((event) => event.habit)).toEqual(["fruit"]);
  expect(await dayOf(SATURDAY)).toMatchObject({ water: null, fruit: true });

  // Asked again (the server trying once more), it moves nothing more.
  expect(await Effect.runPromise(ritualsRefile(folder)(refile, true).pipe(journal))).toEqual([dated, expect.stringMatching(/^left fruit's doing/)]);
}, 120_000);

// A server stopped between a move's put and its removal: asked again, the put in the new date's audit says the move
// was begun, so it is finished (the event taken off the Thursday and its tick taken back) rather than left as reported.
it("finishes a move cut short after its put, leaving the doing on its new date alone", async () => {
  const doing = (await eventsOf(THURSDAY)).find((event) => event.habit === "water")!;
  await read({
    op: "ritual_put", date: WEDNESDAY, patch: { water: true }, events: [{ habit: "water", done_at: doing.done_at, basis: doing.basis }],
    request_id: `archive-refile-${doing.id}:ritual`, source_text: `A re-file cut short [made up]. Received at ${doing.received_at}`,
  });
  const refile = { day: WEDNESDAY, from: Date.parse(at(THURSDAY, 6)), to: Date.parse(at(THURSDAY, 7, 30)) + 1 };
  expect(await Effect.runPromise(ritualsRefile(folder)(refile, true).pipe(journal))).toEqual([expect.stringMatching(/^finished moving water's doing at .* from 2026-11-26 to 2026-11-25$/)]);
  expect((await eventsOf(WEDNESDAY)).map((event) => event.habit)).toEqual(["water"]);
  expect(await eventsOf(THURSDAY)).toEqual([]);
  expect(await dayOf(THURSDAY)).toMatchObject({ water: null });
}, 120_000);

/** The journal's own tick of `day` from `source`, as the server made it while `day` closed at 06:00: the entry's start is the day's default check-in too. */
const journalTicked = (day: string, source: JournalSourceFacts) => read({
  op: "ritual_put", date: day, patch: { diary: true }, journal_entry_at: source.sentAt, events: [{ habit: "diary", done_at: source.sentAt, basis: "data_recorded", time_source: "Made-up recording" }],
  request_id: tickRequestId(source), source_text: `Made-up tick. Source ID ${source.id}. Received at ${source.sentAt}.`,
});

/** `day`'s re-file from its close at `from` to `to`, its only settled close, with `source` filed on it, or with no journal. */
const reclosed = async (day: string, from: string, to: string, source?: JournalSourceFacts) => {
  await writeFile(join(folder, "day-closes.json"), JSON.stringify({ format: 1, closes: [{ day, at: Date.parse(to), night: { module: "made-up-sleep", origin: "made-up", nativeId: `night-${day}` } }] }));
  followDayClosesFile(join(folder, "day-closes.json"));
  const work = ritualsRefile(folder)({ day, from: Date.parse(from), to: Date.parse(to) }, true);
  return Effect.runPromise(source === undefined ? work : work.pipe(Effect.provideService(JournalDays, {
    text: () => Effect.succeed(null),
    writtenAt: () => Effect.succeed(null),
    sources: (asked) => Effect.succeed(asked === day ? [source] : []),
    changes: Stream.empty,
  })));
};

// A sleep corrected after its first import closes a day before one of its entries, then after it. The second tick from
// that entry was refused, as the first had used its request id, so the day kept no tick and its re-file failed at each
// try (a fault found on 25 December 2026). The check-in the tick gave goes and comes with it: one left behind was at a
// time past the day's close, and kept the day from taking a later entry's.
it("takes the journal's own tick off an entry a new close makes a morning note, rather than ticking the next day with it, and ticks the day from it again once a later close makes it that evening's", async () => {
  // Filed at 05:30 by the tentative 06:00, ticking the Saturday; he had woken at 05:00, so it opens the Sunday.
  const [saturday, sunday] = ["2026-12-05", "2026-12-06"];
  const source = { ...memo, id: "voicememo-made-up-corrected", sentAt: at(sunday, 5, 30), logicalRitualDate: saturday };
  await journalTicked(saturday, source);
  await reclosed(saturday, at(sunday, 6), at(sunday, 5));
  expect((await dayOf(saturday))?.diary ?? null).toBeNull();
  expect((await dayOf(sunday))?.diary ?? null).toBeNull();
  expect([...(await eventsOf(saturday)), ...(await eventsOf(sunday))]).toEqual([]);
  expect(checkinsOf(await dayOf(saturday))).toEqual([]);

  // A later reading has him awake from 05:45, so the entry is the Saturday's again.
  expect(await reclosed(saturday, at(sunday, 5), at(sunday, 5, 45), source)).toEqual([`ticked the journal habit of ${saturday} from ${source.id}, at its start ${source.sentAt}`]);
  expect(await dayOf(saturday)).toMatchObject({ diary: true });
  expect((await eventsOf(saturday)).map((event) => [event.habit, Date.parse(event.done_at)])).toEqual([["diary", Date.parse(source.sentAt)]]);
  expect(checkinsOf(await dayOf(saturday))).toEqual([Date.parse(source.sentAt)]);
}, 120_000);

// HANDOFF.md's "Journal timestamp as a default check-in": a check-in he gave wins over the journal's default, so only
// the default goes. The 21:00 diary he also logged keeps the day ticked.
it("takes back the check-in of the journal's own tick alone, leaving the one he gave and the diary he logged beside it", async () => {
  const [monday, tuesday] = ["2026-12-14", "2026-12-15"];
  const source = { ...memo, id: "voicememo-made-up-beside", sentAt: at(tuesday, 5, 30), logicalRitualDate: monday };
  await journalTicked(monday, source);
  await read({
    op: "ritual_put", date: monday, patch: { diary: true, checkins: [at(monday, 22, 10)] }, events: [{ habit: "diary", done_at: at(monday, 21), basis: "user_stated" }],
    request_id: "made-up-msg-11:ritual", source_text: `Wrote at 9, checking in at 10:10 [made up]. Source ID made-up-msg-11. Received at ${at(monday, 22, 11)}.`,
  });
  expect(checkinsOf(await dayOf(monday))).toEqual([Date.parse(at(monday, 22, 10)), Date.parse(source.sentAt)]);

  expect(await reclosed(monday, at(tuesday, 6), at(tuesday, 5))).toEqual([`took back the journal's tick on ${monday}, a morning note now`]);
  expect(checkinsOf(await dayOf(monday))).toEqual([Date.parse(at(monday, 22, 10))]);
  expect(await dayOf(monday)).toMatchObject({ diary: true });
  expect((await eventsOf(monday)).map((event) => Date.parse(event.done_at))).toEqual([Date.parse(at(monday, 21))]);
}, 120_000);

// The same refusal kept a day queued whose tick he took off himself; the re-file now ends, and the tick stays off.
it("leaves the journal's tick off where he took it off by hand, when that day's close moves", async () => {
  const [tuesday, wednesday] = ["2026-12-08", "2026-12-09"];
  const source = { ...memo, id: "voicememo-made-up-no-diary", sentAt: at(wednesday, 5, 30), logicalRitualDate: tuesday };
  await journalTicked(tuesday, source);
  const [event] = await eventsOf(tuesday);
  const words = `That memo was no diary [made up]. Source ID made-up-msg-10. Received at ${at(wednesday, 5, 50)}.`;
  await read({ op: "habit_event_remove", id: event!.id, expected_revision: event!.revision, reason: "No diary [made up]", request_id: "made-up-msg-10:remove", source_text: words });
  await read({ op: "correct", entity: "rituals", id: tuesday, patch: { diary: null }, expected_revision: (await dayOf(tuesday))!.revision, reason: "No diary [made up]", request_id: "made-up-msg-10:untick", source_text: words });
  expect(await reclosed(tuesday, at(wednesday, 6), at(wednesday, 5, 45), source)).toEqual([]);
  expect(await dayOf(tuesday)).toMatchObject({ diary: null });
}, 120_000);

// A tick is his once its last doing is taken off by hand: he deleted the 10:00 water and kept the Saturday's tick, so a
// close that moves again must not take it for the tick of the doing an earlier re-file moved away beside it.
it("leaves a tick he kept after deleting its doing, when the day before closes again", async () => {
  const [friday, saturday] = ["2026-12-11", "2026-12-12"];
  const closing = async (hour: number, minute: number) => {
    const close = Date.parse(at(saturday, hour, minute)) + 1;
    await writeFile(join(folder, "day-closes.json"), JSON.stringify({ format: 1, closes: [{ day: friday, at: close, night: { module: "made-up-sleep", origin: "made-up", nativeId: `night-${friday}` } }] }));
    followDayClosesFile(join(folder, "day-closes.json"));
    return close;
  };
  await read({
    op: "ritual_put", date: saturday, patch: { water: true },
    events: [{ habit: "water", done_at: at(saturday, 7, 4), basis: "user_stated" }, { habit: "water", done_at: at(saturday, 10), basis: "user_stated" }],
    request_id: "made-up-msg-5:ritual", source_text: `Water at 7:04 and at 10 [made up]. Source ID made-up-msg-5. Received at ${at(saturday, 10, 1)}.`,
  });
  const first = await closing(7, 30);
  expect(await Effect.runPromise(ritualsRefile(folder)({ day: friday, from: Date.parse(at(saturday, 6)), to: first }, true))).toEqual([expect.stringMatching(/^moved water's doing at .* from 2026-12-12 to 2026-12-11$/)]);

  const [later] = await eventsOf(saturday);
  await read({ op: "habit_event_remove", id: later!.id, expected_revision: later!.revision, reason: "Logged by mistake [made up]", request_id: "made-up-msg-6:remove", source_text: `Delete the 10:00 water, keep the day done [made up]. Source ID made-up-msg-6. Received at ${at(saturday, 11)}.` });
  expect(await dayOf(saturday)).toMatchObject({ water: true });

  expect(await Effect.runPromise(ritualsRefile(folder)({ day: friday, from: first, to: await closing(7, 20) }, true))).toEqual([]);
  expect(await dayOf(saturday)).toMatchObject({ water: true });
}, 120_000);

// A server stopped between a move's removal and its untick: the removal says it took the day's last doing, so asked
// again, the tick that doing left behind is taken back.
it("finishes a move cut short after its removal, taking back the tick it left", async () => {
  const [friday, saturday] = ["2026-12-18", "2026-12-19"];
  await read({
    op: "ritual_put", date: saturday, patch: { water: true }, events: [{ habit: "water", done_at: at(saturday, 7, 4), basis: "user_stated" }],
    request_id: "made-up-msg-7:ritual", source_text: `Water at 7:04 [made up]. Source ID made-up-msg-7. Received at ${at(saturday, 7, 6)}.`,
  });
  await writeFile(join(folder, "day-closes.json"), JSON.stringify({ format: 1, closes: [{ day: friday, at: Date.parse(at(saturday, 7, 30)) + 1, night: { module: "made-up-sleep", origin: "made-up", nativeId: `night-${friday}` } }] }));
  followDayClosesFile(join(folder, "day-closes.json"));
  const [doing] = await eventsOf(saturday);
  // The untick's own request id, taken by another write, fails the move there, as a server stopped there would leave it.
  await read({
    op: "ritual_put", date: "2026-12-01", patch: { stretch: false }, events: [],
    request_id: `archive-refile-${doing!.id}:untick`, source_text: `No stretch [made up]. Source ID made-up-msg-8. Received at ${at("2026-12-01", 22)}.`,
  });
  const refile = { day: friday, from: Date.parse(at(saturday, 6)), to: Date.parse(at(saturday, 7, 30)) + 1 };
  await expect(Effect.runPromise(ritualsRefile(folder)(refile, true))).rejects.toThrow("could not move water's doing");
  expect(await eventsOf(saturday)).toEqual([]);
  expect(await dayOf(saturday)).toMatchObject({ water: true });
  expect(await Effect.runPromise(ritualsRefile(folder)(refile, false))).toContain("would take back water's tick on 2026-12-19, its doing moved to 2026-12-18");
}, 120_000);

// The bug: a server stopped after taking the journal's own tick off its entry left the day ticked with no
// entry, as no put on another date said the move was begun. The Saturday's is cut short so; the Sunday's entry he takes
// off himself and keeps the day ticked, which stays his.
it("finishes taking the journal's own tick back when cut short after its removal, and leaves one he kept", async () => {
  const [saturday, sunday] = ["2026-11-28", "2026-11-29"];
  const ticked = async (day: string, doneAt: string) => {
    await read({
      op: "ritual_put", date: day, patch: { diary: true }, events: [{ habit: "diary", done_at: doneAt, basis: "data_recorded", time_source: "Made-up recording" }],
      request_id: `archive-journal-tick-made-up-${day}:ritual`, source_text: `Made-up tick. Source ID made-up-tick-${day}. Received at ${doneAt}.`,
    });
    return (await eventsOf(day)).find((event) => event.habit === "diary")!;
  };
  const cut = await ticked(saturday, at(sunday, 5, 30));
  const his = await ticked(sunday, at(sunday, 22));
  await read({ op: "habit_event_remove", id: cut.id, expected_revision: cut.revision, reason: "A re-file cut short [made up]", request_id: `archive-refile-${cut.id}:remove-last`, source_text: "A re-file cut short [made up]." });
  await read({ op: "habit_event_remove", id: his.id, expected_revision: his.revision, reason: "Not a diary entry [made up]", request_id: "made-up-msg-9:remove", source_text: `That recording was no diary, keep the day done [made up]. Source ID made-up-msg-9. Received at ${at(sunday, 23)}.` });
  await writeFile(join(folder, "day-closes.json"), JSON.stringify({ format: 1, closes: [{ day: saturday, at: Date.parse(at(sunday, 5)) + 1, night: { module: "made-up-sleep", origin: "made-up", nativeId: `night-${saturday}` } }] }));
  followDayClosesFile(join(folder, "day-closes.json"));
  const refile = { day: saturday, from: Date.parse(at(sunday, 6)), to: Date.parse(at(sunday, 5)) + 1 };
  expect(await Effect.runPromise(ritualsRefile(folder)(refile, true))).toEqual([`took back the journal's tick on ${saturday}, a morning note now`]);
  expect(await dayOf(saturday)).toMatchObject({ diary: null });
  expect(await dayOf(sunday)).toMatchObject({ diary: true });
  expect(await Effect.runPromise(ritualsRefile(folder)(refile, true))).toEqual([]);
}, 120_000);
