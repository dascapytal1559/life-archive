// The journal habit ticked as a day's journal is filed (journalTick.ts), over a throwaway store of the test's own and a
// made-up journal's sources: a night journal filed with no tick ticks it at the recording's start, the day's check-in
// with it, never from a recorded conversation; a journal of daytime notes alone does not; a day already ticked by hand
// is left as it is; and a later recording, or a continuation, filed after the tick does not move its time. The store is
// made by ritualctl's own process, and each request after is answered in this one (tests/helpers/ritualctlHere.ts).

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Stream } from "effect";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { Effect } from "life-archive/sdk/server.ts";
import { fromLocal, isoformat } from "../src/instants.ts";
import type { JournalDays, JournalSourceFacts } from "../services.ts";
import { ritualctl } from "./agents.ts";
import { journalTicks } from "./journalTick.ts";
import { tickRequestId } from "./requestIds.ts";

vi.mock("./agents.ts", async (original) => {
  const agents = await original<typeof import("./agents.ts")>();
  const { ritualctlOnceMade } = await import("../tests/helpers/ritualctlHere.ts");
  return { ...agents, ritualctl: ritualctlOnceMade(agents.ritualctl) };
});

let root: string;
let folder: string;
const said: string[] = [];

/** An instant at `hour`:`minute` of `date`, local to the store's zone, as a record gives it. */
const at = (date: string, hour: number, minute = 0) => {
  const local = fromLocal(date, hour, minute);
  return isoformat(local.micros, local.offsetSeconds);
};

/** A made-up voice memo's record of ritual day `day`, begun at `sentAt`. */
const memo = (id: string, day: string, sentAt: string, more: Partial<JournalSourceFacts> = {}): JournalSourceFacts => ({
  id, schema: "journal-source-v1", channel: "voice-memo", provider: "apple-voice-memos", sentAt, logicalRitualDate: day, continuationOf: null, recordingKind: "monologue", ...more,
});

/** The journal module, made up: each day's sources as `sources` holds them when asked, and `filed` as the days filed. */
const journal = (sources: Record<string, JournalSourceFacts[]>, filed: string[]): JournalDays["Service"] => ({
  text: () => Effect.succeed(null),
  writtenAt: () => Effect.succeed(null),
  sources: (day) => Effect.succeed(sources[day] ?? []),
  changes: Stream.fromIterable(filed),
});

const run = (sources: Record<string, JournalSourceFacts[]>, filed: string[]) =>
  Effect.runPromise(journalTicks(folder, journal(sources, filed), (line) => said.push(line), 0));

const read = (request: Record<string, unknown>) => Effect.runPromise(ritualctl(folder, request)) as Promise<{ records: Array<Record<string, any>> }>;
const dayOf = async (day: string) => (await read({ op: "rituals", from: day, to: day })).records[0];
const eventsOf = async (day: string) => (await read({ op: "habit_events", from: day, to: day, habit: "diary" })).records;
const sameInstant = (a: string, b: string) => expect(Date.parse(a)).toBe(Date.parse(b));

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "life-archive-rituals-journal-tick-"));
  folder = join(root, "archive");
  // A new installation's store, made at its first habit: the journal habit.
  await Effect.runPromise(
    ritualctl(folder, { op: "habit_add", record: { name: "Diary", measure: "tick", journal: true, since: "2026-11-01" }, request_id: "made-up-setup:habit", source_text: "Keep a diary habit [made up]. Source ID made-up-setup. Received at 2026-11-01T09:00:00Z." }),
  );
}, 60_000);

afterAll(() => rm(root, { recursive: true, force: true }));

describe("the journal habit, ticked as the journal is filed", () => {
  it("ticks a night journal filed with no tick at its recording's start, as its check-in, passing over a conversation recorded first", async () => {
    const day = "2026-11-10";
    const conversation = memo("voicememo-made-up-dinner", day, at(day, 19), { recordingKind: "conversation" });
    const night = memo("voicememo-made-up-night", day, at("2026-11-11", 0, 40));
    await run({ [day]: [conversation, night] }, [day]);
    const record = await dayOf(day);
    expect(record?.diary).toBe(true);
    expect(record?.checkins).toHaveLength(1);
    sameInstant(record!.checkins[0], night.sentAt!);
    const events = await eventsOf(day);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ basis: "data_recorded", time_source: `Voice Memos recording ${night.id}, start ${night.sentAt} (its journal-source-v1 record sent_at)` });
    sameInstant(events[0]!.done_at, night.sentAt!);
    const history = (await read({ op: "history", entity: "rituals", id: day })) as unknown as Array<{ request_id: string; source_text: string }>;
    expect(history.at(-1)!.request_id).toBe(tickRequestId(night));
    expect(history.at(-1)!.source_text).toMatch(/Received at \d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}[+-]\d{2}:\d{2}$/);
  });

  it("leaves a day whose journal holds only daytime notes", async () => {
    const day = "2026-11-11";
    await run({ [day]: [memo("voicememo-made-up-morning", day, at(day, 10)), memo("voicememo-made-up-afternoon", day, at(day, 17, 30))] }, [day]);
    expect((await dayOf(day))?.diary ?? null).toBeNull();
    expect(await eventsOf(day)).toEqual([]);
  });

  it("leaves a day already ticked by hand as it was", async () => {
    const day = "2026-11-12";
    await read({
      op: "ritual_put", date: day, patch: { diary: true }, events: [{ habit: "diary", done_at: at(day, 21), basis: "user_stated" }],
      request_id: "made-up-msg-1:ritual", source_text: `Did my diary at 9 [made up]. Source ID made-up-msg-1. Received at ${at(day, 21, 5)}. 9 resolved to 21:00 on ritual date ${day}.`,
    });
    const before = await dayOf(day);
    await run({ [day]: [memo("voicememo-made-up-late", day, at(day, 22))] }, [day]);
    expect(await dayOf(day)).toEqual(before);
    const events = await eventsOf(day);
    expect(events).toHaveLength(1);
    sameInstant(events[0]!.done_at, at(day, 21));
  });

  it("keeps the first entry's time when a later recording, or a continuation, is filed after it", async () => {
    const day = "2026-11-13";
    const first = memo("voicememo-made-up-first", day, at(day, 21));
    const sources = { [day]: [first] };
    await run(sources, [day]);
    const ticked = await dayOf(day);
    sources[day] = [memo("voicememo-made-up-before", day, at(day, 20, 30), { continuationOf: "voicememo-made-up-earlier" }), first, memo("voicememo-made-up-after", day, at(day, 23, 30))];
    await run(sources, [day, day]);
    expect(await dayOf(day)).toEqual(ticked);
    const events = await eventsOf(day);
    expect(events).toHaveLength(1);
    sameInstant(events[0]!.done_at, first.sentAt!);
    expect(said.filter((line) => line.includes("could not"))).toEqual([]);
  });
});
