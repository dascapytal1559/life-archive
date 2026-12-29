// A session kept in more than one file, opened as its page's route opens it (http.ts, over content.ts and sessionFiles.ts),
// on a made-up home (../testing/severalFiles.ts) the warehouse reads as its pass does. The intent is the ask this was
// made for: opening the conversation shows every prompt and reply of such a session, in the order they were said.

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect } from "effect";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CONTENT_API } from "life-archive/sdk/server.ts";
import { testingLifeArchive, type TestingLifeArchive } from "life-archive/sdk/testing.ts";
import aiUsage from "../module.ts";
import { served, type Served } from "../testing/served.ts";
import { FURTHER, OTHER, OWN, type Said, severalFilesHome } from "../testing/severalFiles.ts";
import type { SessionPage } from "../wire.ts";
import { captureTranscripts } from "./transcripts.ts";

let dir: string;
let home: ReturnType<typeof severalFilesHome>;
let life: TestingLifeArchive;
let server: Served;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "life-archive-session-files-"));
  home = severalFilesHome(dir);
  life = await testingLifeArchive(join(dir, "data"), aiUsage);
  server = await served(life);
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await server.close();
  life.close();
  await rm(dir, { recursive: true, force: true });
});

/** The conversation opened at the session, or at the turn said at `minute`. */
const opened = async (minute?: number) => {
  const { id } = life.module.db!.prepare("SELECT id FROM event WHERE CASE WHEN ?1 IS NULL THEN detail = 'llm_session' ELSE detail = 'llm_turn' AND at = ?1 END")
    .get(minute === undefined ? null : Date.UTC(2026, 10, 3, 9, minute)) as { id: number };
  const page = await server.get<SessionPage>(`${CONTENT_API}/llm/${id}/session`);
  expect(page.status, JSON.stringify(page.body)).toBe(200);
  return { ...page.body, event: id, said: page.body.turns.map(({ role, parts }) => [role, ...parts.map((part) => (part.type === "text" ? part.text : `${part.name}: ${part.input}`))]) };
};

const SHARED: Said[] = [[1, "owner", "Which screws for the cot frame?"], [2, "agent", "30 mm wood screws."]];
const LONGER: Said[] = [...SHARED, [3, "owner", "And for the shelf?"], [4, "agent", "Brass cup hooks.", "ls hooks"]];
const ALL = [["prompt", "Which screws for the cot frame?"], ["reply", "30 mm wood screws."], ["prompt", "And for the shelf?"], ["reply", "Bash: ls hooks", "Brass cup hooks."]];

describe("the conversation of a session in several files", () => {
  it("opens whole when the index names the shorter of a Claude Code session's two files", async () => {
    home.claude(OWN, ...LONGER);
    await home.pass(life);
    home.claude(OTHER, ...SHARED);
    await home.pass(life);
    expect(life.module.db!.prepare("SELECT file FROM llm_session").all()).toEqual([{ file: expect.stringContaining(OTHER) }]);
    expect((await opened()).said).toEqual(ALL);
  });

  it("opens whole from the archive's copy once Claude Code has deleted the longer file", async () => {
    // Where the archive looks for the tools' own folders.
    vi.stubEnv("HOME", home.home);
    home.claude(OWN, ...LONGER);
    await home.pass(life);
    home.claude(OTHER, ...SHARED);
    await home.pass(life);
    const source = { name: "claude-code", about: "Claude Code", root: join(home.home, ".claude"), take: ["projects"] };
    await Effect.runPromise(captureTranscripts({ dataDir: life.module.context.folder, sources: [source], minFreeBytes: 0 }));
    await rm(home.claudeFile(OWN));
    expect((await opened()).said).toEqual(ALL);
  });

  it("opens a Codex session's rollouts one after the other, and at a turn of the further one, a little before it", async () => {
    // The further one's lines are at the first one's places.
    home.rollout(null, [1, "owner", "Which oil for the lathe?"], [2, "agent", "Linseed, thinly."], [3, "owner", "And the kiln door?"], [4, "agent", "Graphite, never oil.", "ls kiln"]);
    home.rollout(FURTHER, [31, "owner", "How long does the varnish dry?"], [32, "agent", "A day between coats."]);
    await home.pass(life);
    const said = [
      ["prompt", "Which oil for the lathe?"], ["reply", "Linseed, thinly."],
      ["prompt", "And the kiln door?"], ["reply", 'shell: {"command":["bash","-lc","ls kiln"]}', "Graphite, never oil."],
      ["prompt", "How long does the varnish dry?"], ["reply", "A day between coats."],
    ];
    expect((await opened()).said).toEqual(said);
    const varnish = await opened(31);
    expect(varnish).toMatchObject({ total: 6, offset: 2, focus: varnish.event, said: said.slice(2) });
  });

  it("opens whole when it was taken from another computer, whose files are in the archive alone", async () => {
    home.rollout(null, [1, "owner", "Which oil for the lathe?"], [2, "agent", "Linseed, thinly."]);
    home.rollout(FURTHER, [31, "owner", "How long does the varnish dry?"], [32, "agent", "A day between coats."]);
    await home.takenFromAnotherComputer(life);
    expect((await opened()).said).toEqual([
      ["prompt", "Which oil for the lathe?"], ["reply", "Linseed, thinly."], ["prompt", "How long does the varnish dry?"], ["reply", "A day between coats."],
    ]);
  });
});
