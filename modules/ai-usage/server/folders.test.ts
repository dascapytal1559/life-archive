// What the NAS backup keeps of the module for ever (module.ts's `backup.forever`): its three folders in the
// module's folder, the transcripts (transcripts/), its copies of the agents' conversations (llm/) and the records its tags
// are worked out from, once T3 or FirstMate has deleted its own the only copy (records/). What its passes hold while
// they run (staging/) is left out of the backup, and so is the word index (words.sqlite), made again from the copies; the
// calls' words (calls.sqlite), a deleted call's only record, go in it. And how the index names a session's file:
// by its copies folder's name, found in the module's folder.

import { join } from "node:path";
import { describe, expect, it } from "vitest";
import aiUsage from "../module.ts";
import { copiesFolder, LLM_FOLDER, RECORDS_FOLDER, sessionFileAt, STAGING, storedSessionFile, TRANSCRIPTS_FOLDER, transcriptsFolder, transcriptsStaging } from "./folders.ts";

const DATA = "/made-up/archive";

describe("the folders the module keeps", () => {
  it("are its transcripts, its copies of the conversations and the saved records, kept for ever, its staging and word index left out, its calls' words taken", () => {
    expect(aiUsage.backup!.forever).toEqual([TRANSCRIPTS_FOLDER, LLM_FOLDER, RECORDS_FOLDER]);
    // Its passes' staging, and the word index, made again from the copies at will.
    expect(aiUsage.backup!.exclude).toEqual([STAGING, "words.sqlite*"]);
    // Undeclared, the core's own rule for modules' databases would leave it out unsaid (server/archive/nasKept.ts).
    expect(aiUsage.backup!.databases).toEqual(["calls.sqlite"]);
  });

  it("are each in the module's folder, the transcripts' pass staging there too", () => {
    expect(transcriptsFolder(DATA)).toBe(join(DATA, "modules", "ai-usage", "transcripts"));
    expect(copiesFolder(DATA)).toBe(join(DATA, "modules", "ai-usage", "llm"));
    expect(transcriptsStaging(DATA)).toBe(join(DATA, "modules", "ai-usage", "staging", "transcripts"));
  });

  it("name a session's file by its copies folder's name, and find it in the module's folder; another by its path from the archive's folder, or its full path", () => {
    const copy = join(copiesFolder(DATA), "claude-code", "project", "session.jsonl");
    expect(storedSessionFile(copy, DATA)).toBe("llm/claude-code/project/session.jsonl");
    expect(sessionFileAt("llm/claude-code/project/session.jsonl", DATA)).toBe(copy);
    expect(storedSessionFile(join(DATA, "elsewhere", "s.jsonl"), DATA)).toBe("elsewhere/s.jsonl");
    expect(sessionFileAt("elsewhere/s.jsonl", DATA)).toBe(join(DATA, "elsewhere", "s.jsonl"));
    expect(storedSessionFile("/outside/s.jsonl", DATA)).toBe("/outside/s.jsonl");
  });
});
