// The word index over a session kept in more than one file (sync.ts), on a made-up home (../../testing/severalFiles.ts)
// the warehouse reads as its pass does. The intent is the owner's ask: every prompt and reply of such a session is found
// by its words, whichever of its files holds it, and none that may quote his messages with other people is.

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { testingLifeArchive, type TestingLifeArchive } from "life-archive/sdk/testing.ts";
import aiUsage from "../../module.ts";
import { FURTHER, OTHER, OWN, type Said, severalFilesHome } from "../../testing/severalFiles.ts";
import { CHATS_LEFT_OUT } from "./chatReads.ts";
import { openWords, wordsFile } from "./db.ts";
import { readSaid, searchSaid } from "./search.ts";
import { syncWords } from "./sync.ts";

const CHATS = "npm run archive -- timeline 3";

let dir: string;
let home: ReturnType<typeof severalFilesHome>;
let life: TestingLifeArchive;
let words: DatabaseSync;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "life-archive-several-files-"));
  home = severalFilesHome(dir);
  life = await testingLifeArchive(join(dir, "data"), aiUsage);
  words = openWords(wordsFile(life.module.context.folder));
});

afterEach(async () => {
  words.close();
  life.close();
  await rm(dir, { recursive: true, force: true });
});

/** The warehouse's pass over the home, then the word index's full sync, as the night runs them. */
const pass = async () => {
  await home.pass(life);
  return syncWords(life.module.db!, words, life.module.context.folder, { kept: () => new Map(), trail: () => [] });
};
const said = () => (words.prepare("SELECT coalesce(text, unread) AS said FROM said ORDER BY position").all() as Array<{ said: string }>).map((row) => row.said);
const found = (topic: string) => searchSaid(words, { words: topic, folders: null, before: Date.now(), limit: 5 })!.hits;

describe("the words of a session in several files", () => {
  it("are found whichever of its Codex rollouts holds them, each turn beside the ones said before and after it", async () => {
    // The further one's lines are at the first one's places, its reply on the line of the first one's too.
    home.rollout(null, [1, "owner", "Which oil for the lathe?"], [2, "agent", "Linseed, thinly."], [3, "owner", "And the kiln door?"], [4, "agent", "Graphite, never oil."]);
    home.rollout(FURTHER, [31, "owner", "How long does the varnish dry?"], [32, "agent", "A day between coats."]);
    await pass();
    expect(found("linseed").map((hit) => hit.role)).toEqual(["reply"]);
    expect(found("coats").map((hit) => hit.role)).toEqual(["reply"]);
    const [varnish] = found("varnish");
    expect(readSaid(words, varnish!.turn, 1)!.turns.map((turn) => turn.text)).toEqual(["Graphite, never oil.", "How long does the varnish dry?", "A day between coats."]);
    // It goes on in its first rollout's order, and a sync with nothing new reads nothing again.
    expect(said()).toEqual(["Which oil for the lathe?", "Linseed, thinly.", "And the kiln door?", "Graphite, never oil.", "How long does the varnish dry?", "A day between coats."]);
    expect(await pass()).toMatchObject({ read: 0, removed: 0 });
  });

  it("are found in the longer of a Claude Code session's two files when the index names the shorter", async () => {
    const shared: Said[] = [[1, "owner", "Which screws for the cot frame?"], [2, "agent", "30 mm wood screws."]];
    home.claude(OWN, ...shared, [3, "owner", "And for the shelf?"], [4, "agent", "Brass cup hooks."]);
    await pass();
    home.claude(OTHER, ...shared);
    await pass();
    expect(life.module.db!.prepare("SELECT file FROM llm_session").all()).toEqual([{ file: expect.stringContaining(OTHER) }]);
    expect(said()).toEqual(["Which screws for the cot frame?", "30 mm wood screws.", "And for the shelf?", "Brass cup hooks."]);
  });

  it("are found in both rollouts of a session taken from another computer, whose files are in the archive alone", async () => {
    home.rollout(null, [1, "owner", "Which oil for the lathe?"], [2, "agent", "Linseed, thinly."]);
    home.rollout(FURTHER, [31, "owner", "How long does the varnish dry?"], [32, "agent", "A day between coats."]);
    await home.takenFromAnotherComputer(life);
    syncWords(life.module.db!, words, life.module.context.folder, { trail: () => [] });
    expect(said()).toEqual(["Which oil for the lathe?", "Linseed, thinly.", "How long does the varnish dry?", "A day between coats."]);
  });

  it("leave out the reply after one that read his chats, when a further rollout has it", async () => {
    home.rollout(null, [1, "owner", "Which oil for the lathe?"], [2, "agent", "Linseed, thinly."], [3, "owner", "What did we plan?"], [4, "agent", "Ada said the pond at noon.", CHATS]);
    home.rollout(FURTHER, [31, "owner", "Is that far?"], [32, "agent", "The pond is as Ada said."], [33, "owner", "Oil the gate?"], [34, "agent", "Yes, lightly."]);
    await pass();
    expect(said()).toEqual(["Which oil for the lathe?", "Linseed, thinly.", CHATS_LEFT_OUT, CHATS_LEFT_OUT, "Is that far?", CHATS_LEFT_OUT, "Oil the gate?", "Yes, lightly."]);
  });

  it("leave out the reply after one that read his chats in each of two files that go on from it their own way", async () => {
    const shared: Said[] = [[1, "owner", "What did we plan?"], [2, "agent", "Ada said the pond at noon.", CHATS]];
    home.claude(OWN, ...shared, [3, "owner", "Is that far?"], [4, "agent", "The pond is as Ada said."]);
    home.claude(OTHER, ...shared, [5, "owner", "Who else comes?"], [6, "agent", "Ada named nobody else."], [7, "owner", "Oil the gate?"], [8, "agent", "Yes, lightly."]);
    await pass();
    expect(said()).toEqual([CHATS_LEFT_OUT, CHATS_LEFT_OUT, "Is that far?", CHATS_LEFT_OUT, "Who else comes?", CHATS_LEFT_OUT, "Oil the gate?", "Yes, lightly."]);
  });
});
