// The crowd's made-up journal weeks (crowdJournal.ts): a believable spread of days before the voice journal's, the
// same every time, and the Journal page lists them; and its demo part (server/demoRecord.ts) asks for every day, raw
// file and recording the page can open.

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addDays } from "life-archive/sdk/server.ts";
import { vaultFolder } from "../settings.ts";
import type { DemoRecorder } from "life-archive/sdk/server.ts";
import { recordJournal } from "../server/demoRecord.ts";
import { listDays, openJournals, readDay, readRaw } from "../server/journals.ts";
import { assetPath, dayPath, daysPath, rawPath } from "../wire.ts";
import { CROWD_JOURNAL_DAYS, crowdDay } from "./crowdJournal.ts";
import { writeMadeUpVoiceJournal } from "./voiceJournal.ts";

let scratch: string;

beforeAll(async () => {
  scratch = mkdtempSync(join(tmpdir(), "journal-crowd-"));
  await writeMadeUpVoiceJournal(join(scratch, "plain"));
  await writeMadeUpVoiceJournal(join(scratch, "crowd"), { crowd: "crowd" });
});

afterAll(() => rmSync(scratch, { recursive: true, force: true }));

const journalsOf = async (name: string) => (await openJournals(join(scratch, name), vaultFolder()))!;

describe("the crowd's journal", () => {
  it("adds weeks of days written by hand to the voice journal's two, about four in seven", async () => {
    expect((await listDays(await journalsOf("plain"))).days).toHaveLength(2);
    const { days } = await listDays(await journalsOf("crowd"));
    expect(days.length).toBeGreaterThan(CROWD_JOURNAL_DAYS / 2);
    expect(days.length).toBeLessThan(CROWD_JOURNAL_DAYS * 0.7);
    // The voice journal's day is still the latest, with its source; the rest are written by hand.
    expect(days[0]!.memos).toBe(1);
    expect(days.slice(1).every((day) => day.memos === 0 && day.bytes !== null)).toBe(true);
    // Never two blank days in a row.
    for (let i = 1; i < days.length; i++) expect(addDays(days[i]!.day, 2) >= days[i - 1]!.day, days[i]!.day).toBe(true);
  });

  it("writes the same day the same way, an H1 of its date and made-up words", () => {
    const day = crowdDay("2026-03-02", 3);
    expect(day).toBe(crowdDay("2026-03-02", 3));
    expect(day).toMatch(/^# \w+ 2026-03-02\n/);
    expect(crowdDay("2026-03-02", 6)).toBeNull();
  });
});

describe("the journal's part of the demo", () => {
  it("asks for the days, every day, every raw file a day names and every recording", async () => {
    const journals = await journalsOf("crowd");
    const asked: string[] = [];
    const files: string[] = [];
    const recorder: DemoRecorder = {
      folder: join(scratch, "crowd"),
      network: false,
      json: async <T>(path: string) => {
        asked.push(path);
        const [, day, , file] = path.slice(daysPath().length).split("/");
        if (path === daysPath()) return (await listDays(journals)) as T;
        if (file === undefined) return (await readDay(journals, day!)) as T;
        return (await readRaw(journals, day!, decodeURIComponent(file))) as T;
      },
      file: async (path) => (files.push(path), true),
    };
    await recordJournal(recorder);
    const { days } = await listDays(journals);
    for (const { day } of days) expect(asked).toContain(dayPath(day));
    const voice = await readDay(journals, days[0]!.day);
    const source = voice.sources[0]!;
    for (const file of [...source.transcripts.map((t) => t.file), source.edits!]) expect(asked).toContain(rawPath(voice.day, file));
    expect(files).toEqual([assetPath(voice.day, source.audio!)]);
  });
});
