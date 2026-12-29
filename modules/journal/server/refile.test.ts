// The journal's re-file of a day whose close moved (refile.ts), over a made-up vault of the test's own: the captain,
// 24 December 2026, "it's not a static 6 a.m. but it's a tentative 6 a.m. until a sleep tells us otherwise", so a memo
// filed by one close moves, with its transcripts and edit list, to the raw folder of the day the other close puts it
// in, its recording to that day's assets, its record saying so, a source whose day was given by hand stays, and the
// journal's agent is asked to write both
// days' clean entries again. Here a night that closed Saturday at 07:28 is gone (its close back at the tentative
// 06:00), so a 07:04 memo filed on the Saturday's evening is the Sunday's.

import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { Effect, isoAt, Layer, Notifier, wallClock } from "life-archive/sdk/server.ts";
import { fakeNotifier } from "life-archive/sdk/testing.ts";
import { openJournals, readDay } from "./journals.ts";
import { journalRefile } from "./refile.ts";

const SATURDAY = "2026-11-14";
const SUNDAY = "2026-11-15";
const MEMO_AT = wallClock(SUNDAY, "07:04");

let folder: string;
let journals: string;
const notes = new Map<string, string>();

const json = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;

/** The Saturday's raw folder as a close at 07:28 files it: the memo at 07:04, and an entry whose day an agent named. */
async function fileOnSaturday(): Promise<void> {
  const saturday = join(journals, "raw", SATURDAY);
  await mkdir(saturday, { recursive: true });
  await mkdir(join(journals, "assets", SATURDAY, "voice-memos"), { recursive: true });
  await writeFile(join(journals, "assets", SATURDAY, "voice-memos", "20261115-070400-ABCD1234.wav"), "made-up audio");
  await writeFile(join(saturday, "0704-voice-transcript-osw.md"), "# Made-up words\n");
  await writeFile(join(saturday, "0704-voice-transcript-nemotron.md"), "# Made-up words, again\n");
  await writeFile(join(saturday, "0704-voice-edits.md"), "# Made-up edits\n");
  await writeFile(join(saturday, "0704-voice.source.json"), json({
    schema: "journal-source-v1",
    source_id: "voicememo-20261115-070400-ABCD1234",
    channel: "voice-memo",
    sent_at: isoAt(MEMO_AT),
    logical_ritual_date: SATURDAY,
    date_basis: `Recorded 07:04 Sun 15 Nov AEDT, before he went to sleep that morning, so it belongs to ritual day ${SATURDAY}.`,
    raw_file: "0704-voice-transcript-osw.md",
    related_files: ["0704-voice-transcript-nemotron.md", `../../assets/${SATURDAY}/voice-memos/20261115-070400-ABCD1234.wav`],
  }));
  // An entry an agent saved with the day he named: it stays where he put it.
  await writeFile(join(saturday, "made-up-agent-1.md"), "Made-up words he typed.\n");
  await writeFile(join(saturday, "made-up-agent-1.source.json"), json({
    schema: "journal-source-v1",
    source_id: "made-up-agent-1",
    channel: "text",
    sent_at: isoAt(wallClock(SUNDAY, "07:10")),
    logical_ritual_date: SATURDAY,
    date_basis: "The day as given by made-up-agent.",
    raw_file: "made-up-agent-1.md",
    related_files: [],
  }));
}

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), "life-archive-journal-refile-"));
  journals = join(folder, "Vault", "Journals");
  notes.clear();
  await fileOnSaturday();
});

afterEach(() => rm(folder, { recursive: true, force: true }));

it("moves a memo the moved close puts on the other day, with its files, and asks for both days' clean entries again", async () => {
  const refile = { day: SATURDAY, from: wallClock(SUNDAY, "07:28") + 1, to: wallClock(SUNDAY, "06:00") };
  const run = (apply: boolean) => Effect.runPromise(journalRefile(folder, fakeNotifier(notes), () => wallClock("2026-11-16", "09:00"))(refile, apply));

  const said = await run(false);
  expect(said).toEqual([
    expect.stringMatching(/^left raw\/2026-11-14\/made-up-agent-1\.source\.json, begun .*: its day was given by hand/),
    expect.stringMatching(/^would move raw\/2026-11-14\/0704-voice\.source\.json .*with 0704-voice-edits\.md, 0704-voice-transcript-nemotron\.md, 0704-voice-transcript-osw\.md, assets\/2026-11-14\/voice-memos\/20261115-070400-ABCD1234\.wav\) to raw\/2026-11-15\/$/),
    "would ask the journal's agent to write Journals/2026-11-14.md and Journals/2026-11-15.md again",
  ]);
  expect(await readdir(join(journals, "raw", SATURDAY))).toHaveLength(6);
  expect(notes.size).toBe(0);

  await run(true);
  expect((await readdir(join(journals, "raw", SATURDAY))).sort()).toEqual(["made-up-agent-1.md", "made-up-agent-1.source.json"]);
  const sunday = join(journals, "raw", SUNDAY);
  expect((await readdir(sunday)).sort()).toEqual(["0704-voice-edits.md", "0704-voice-transcript-nemotron.md", "0704-voice-transcript-osw.md", "0704-voice.source.json"]);
  const record = JSON.parse(await readFile(join(sunday, "0704-voice.source.json"), "utf8"));
  expect(record.logical_ritual_date).toBe(SUNDAY);
  expect(record.date_basis).toMatch(/^Recorded 07:04 Sun 15 Nov AEDT, so it belongs to ritual day 2026-11-15\. Re-filed from 2026-11-14 on 2026-11-16T09:00:00\+11:00: /);
  // The recording moved with it, so the Journal page plays it on the Sunday and lists nothing loose on the Saturday.
  expect(record.related_files).toEqual(["0704-voice-transcript-nemotron.md", `../../assets/${SUNDAY}/voice-memos/20261115-070400-ABCD1234.wav`]);
  const page = (await openJournals(folder, "Vault"))!;
  expect((await readDay(page, SUNDAY)).sources.map((source) => source.audio)).toEqual(["voice-memos/20261115-070400-ABCD1234.wav"]);
  expect((await readDay(page, SATURDAY)).recordings).toEqual([]);
  expect(notes.size).toBe(1);
  expect([...notes.values()][0]).toContain("Journals/2026-11-14.md and Journals/2026-11-15.md are yours to write again");

  // Asked again (a re-file the server tries once more), it finds nothing more to move.
  expect(await run(true)).toEqual([expect.stringMatching(/^left raw\/2026-11-14\/made-up-agent-1/)]);
});

// The agent writes a day's clean entry again only when it is told, so its note must outlast an inbox that cannot be
// reached, a day that closes again before it is sent, and an inbox that drops a note whose id it had before.
it("never writes over another source's record of the same name, and asks until the agent has a note of each move", async () => {
  const refile = { day: SATURDAY, from: wallClock(SUNDAY, "07:28") + 1, to: wallClock(SUNDAY, "06:00") };
  const sunday = join(journals, "raw", SUNDAY);
  await mkdir(sunday, { recursive: true });
  const held = json({ schema: "journal-source-v1", source_id: "made-up-other", raw_file: "0704-voice.md" });
  await writeFile(join(sunday, "0704-voice.source.json"), held);
  let clock = wallClock("2026-11-16", "09:00");
  const run = (notifier = fakeNotifier(notes), to = refile.to) => Effect.runPromise(journalRefile(folder, notifier, () => (clock += 1000))({ ...refile, to }, true));

  expect((await run()).join("\n")).toContain("could not move");
  expect(await readFile(join(sunday, "0704-voice.source.json"), "utf8")).toBe(held);

  await rm(join(sunday, "0704-voice.source.json"));
  const failing = Layer.succeed(Notifier, { note: () => Effect.fail(new Error("made-up: inbox unreachable")) as never });
  await expect(run(failing)).rejects.toThrow("could not be sent");
  // The night says he woke at 05:30 before the note was sent: nothing more moves, and what moved is still told.
  await run(undefined, wallClock(SUNDAY, "05:30"));
  expect([...notes.values()]).toEqual([expect.stringContaining("0704-voice.source.json moved to raw/2026-11-15/")]);

  // Closed at 07:28 again and then back, the memo moves a second time, by the same two closes.
  await fileOnSaturday();
  await run();
  expect([...notes.values()]).toEqual([1, 2].map(() => expect.stringContaining("0704-voice.source.json moved to raw/2026-11-15/")));
});

// A close that moves again across a source a re-file moved before (an export replacing the connector's copy of the
// night, say): the record's basis ends with that re-file's sentence, and it is still the journal's own, so it moves.
it("moves again a memo an earlier re-file moved, keeping that re-file's words", async () => {
  const file = join(journals, "raw", SATURDAY, "0704-voice.source.json");
  const earlier = " Re-filed from 2026-11-15 on 2026-11-15T13:30:00+11:00: it was filed while the close of 2026-11-14 was Sun 15 Nov 06:00, which that morning's sleep moved to Sun 15 Nov 07:28.";
  const kept = JSON.parse(await readFile(file, "utf8"));
  await writeFile(file, json({ ...kept, date_basis: `${kept.date_basis}${earlier}` }));
  const refile = { day: SATURDAY, from: wallClock(SUNDAY, "07:28") + 1, to: wallClock(SUNDAY, "06:00") };
  await Effect.runPromise(journalRefile(folder, fakeNotifier(notes), () => wallClock("2026-11-16", "09:00"))(refile, true));
  const record = JSON.parse(await readFile(join(journals, "raw", SUNDAY, "0704-voice.source.json"), "utf8"));
  expect(record.logical_ritual_date).toBe(SUNDAY);
  expect(record.date_basis).toMatch(/^Recorded 07:04 Sun 15 Nov AEDT, so it belongs to ritual day 2026-11-15\. Re-filed from 2026-11-15 on 2026-11-15T13:30:00\+11:00: .* Re-filed from 2026-11-14 on 2026-11-16T09:00:00\+11:00: /);
});
