// The journal's service for the other modules (../services.ts's JournalDays, days.ts) over a made-up vault of the
// test's own: a day's journal as it is on disk, each read that finds one kept in the trail as the reader's, and none
// for a day with no journal or an archive with no vault; and the facts of a day's sources, which rituals ticks the
// journal habit by (modules/rituals/server/journalTick.ts), nothing of them kept in the trail.

import { mkdir, mkdtemp, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, expectTypeOf, it } from "vitest";
import { Effect, Fiber, type ModuleLive } from "life-archive/sdk/server.ts";
import { Stream } from "effect";
import { JournalDays, type JournalSourceFacts } from "../services.ts";
import { journalDaysLayer } from "./days.ts";

let root: string;
const reads: Array<{ surface: string; reader: string | null; what: string; scope: unknown }> = [];
const trail = { record: (read: { surface: string; reader: string | null; what: string; scope: unknown }) => { reads.push(read); } } as ModuleLive["contentLog"];
const textOf = (folder: string, day: string) =>
  Effect.runPromise(Effect.gen(function* () { return yield* (yield* JournalDays).text(day, "a-made-up-job"); }).pipe(Effect.provide(journalDaysLayer(folder, trail))));

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "life-archive-journal-days-"));
  await mkdir(join(root, "with", "Vault", "Journals", "raw", "2026-11-04"), { recursive: true });
  await writeFile(join(root, "with", "Vault", "Journals", "2026-11-05.md"), "# A made-up day\n\nSoup for lunch.\n");
});
afterAll(() => rm(root, { recursive: true, force: true }));

describe("the journal's days for another module", () => {
  it("keeps its key and its shape", () => {
    expect(JournalDays.key).toBe("life-archive/JournalDays");
    expectTypeOf<JournalDays["Service"]>().toEqualTypeOf<{
      readonly text: (day: string, reader: string) => Effect.Effect<string | null, Error>;
      readonly writtenAt: (day: string) => Effect.Effect<number | null, Error>;
      readonly sources: (day: string) => Effect.Effect<readonly JournalSourceFacts[], Error>;
      readonly changes: Stream.Stream<string>;
    }>();
  });

  it("answers a day's journal as it is, the read kept in the trail as the reader's; none for a day without one, nothing kept", async () => {
    expect(await textOf(join(root, "with"), "2026-11-05")).toBe("# A made-up day\n\nSoup for lunch.\n");
    expect(reads).toEqual([{ surface: "job", reader: "a-made-up-job", what: "journal-day", scope: { day: "2026-11-05" } }]);
    reads.length = 0;
    expect(await textOf(join(root, "with"), "2026-11-04")).toBeNull();
    expect(await textOf(join(root, "with"), "2026-11-03")).toBeNull();
    expect(await textOf(join(root, "without"), "2026-11-05")).toBeNull();
    expect(reads).toEqual([]);
  });

  it("says when a day's journal was written, reading nothing of it; none for a day without one", async () => {
    const at = Date.UTC(2026, 10, 6, 9, 30);
    await utimes(join(root, "with", "Vault", "Journals", "2026-11-05.md"), at / 1000, at / 1000);
    const writtenOf = (folder: string, day: string) => Effect.runPromise(Effect.gen(function* () { return yield* (yield* JournalDays).writtenAt(day); }).pipe(Effect.provide(journalDaysLayer(folder, trail))));
    expect(await writtenOf(join(root, "with"), "2026-11-05")).toBe(at);
    expect(await writtenOf(join(root, "with"), "2026-11-04")).toBeNull();
    expect(await writtenOf(join(root, "without"), "2026-11-05")).toBeNull();
    expect(reads).toEqual([]);
  });

  it("gives the facts of a day's sources, the earliest first, as their records say them; a record that does not parse by its name alone", async () => {
    const raw = join(root, "with", "Vault", "Journals", "raw", "2026-11-04");
    const record = (fields: Record<string, unknown>) => JSON.stringify({ schema: "journal-source-v1", provider: "apple-voice-memos", channel: "voice-memo", logical_ritual_date: "2026-11-04", continuation_of: null, ...fields });
    await writeFile(join(raw, "0115-voice.source.json"), record({ source_id: "voicememo-made-up-b", sent_at: "2026-11-05T01:15:00+11:00", recording_kind: { kind: "monologue", score: -2 } }));
    await writeFile(join(raw, "1900-voice.source.json"), record({ source_id: "voicememo-made-up-a", sent_at: "2026-11-04T19:00:00+11:00", recording_kind: { kind: "conversation", score: 4 } }));
    await writeFile(join(raw, "made-up-c.source.json"), "{ not json");
    const sourcesOf = (folder: string, day: string) => Effect.runPromise(Effect.gen(function* () { return yield* (yield* JournalDays).sources(day); }).pipe(Effect.provide(journalDaysLayer(folder, trail))));
    const facts = await sourcesOf(join(root, "with"), "2026-11-04");
    expect(facts.map((one) => [one.id, one.sentAt, one.recordingKind])).toEqual([
      ["voicememo-made-up-a", "2026-11-04T19:00:00+11:00", "conversation"],
      ["voicememo-made-up-b", "2026-11-05T01:15:00+11:00", "monologue"],
      ["made-up-c", null, null],
    ]);
    expect(facts[1]).toEqual({ id: "voicememo-made-up-b", schema: "journal-source-v1", channel: "voice-memo", provider: "apple-voice-memos", sentAt: "2026-11-05T01:15:00+11:00", logicalRitualDate: "2026-11-04", continuationOf: null, recordingKind: "monologue" });
    expect(await sourcesOf(join(root, "with"), "2026-11-05")).toEqual([]);
    expect(await sourcesOf(join(root, "without"), "2026-11-04")).toEqual([]);
    expect(reads).toEqual([]);
  });

  it("tells of each day whose journal is written from now on, and of nothing else written in Journals/", async () => {
    // A vault of its own, so no write of another test, just before the watch began, is told of.
    const folder = join(root, "watched");
    const journals = join(folder, "Vault", "Journals");
    await mkdir(journals, { recursive: true });
    const seen = await Effect.runPromise(
      Effect.gen(function* () {
        const days = yield* JournalDays;
        const fiber = yield* Effect.forkChild(days.changes.pipe(Stream.take(1), Stream.runCollect));
        // Written until the watch has begun and seen it: a watch begins a moment after the stream does.
        for (let i = 0; i < 50 && fiber.pollUnsafe() === undefined; i++) {
          yield* Effect.promise(() => writeFile(join(journals, "notes.txt"), `${i}`));
          yield* Effect.promise(() => writeFile(join(journals, "2026-11-07.md"), `# A made-up day ${i}\n`));
          yield* Effect.sleep(40);
        }
        return yield* Fiber.join(fiber);
      }).pipe(Effect.provide(journalDaysLayer(folder, trail))),
    );
    expect([...seen]).toEqual(["2026-11-07"]);
    expect(reads).toEqual([]);
  });
});
