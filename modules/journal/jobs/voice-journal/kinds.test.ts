import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { Effect, Layer } from "effect";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type Speakers, VoiceTools } from "life-archive/sdk/server.ts";
import { DEFAULT_KINDS } from "./kind.ts";
import { type KindLine, recordingKinds } from "./kinds.ts";

// Made-up recordings: Voice Memos' names and index, bytes that are not audio, and a made-up diarizer.
const WALK = "20261105 020550-AAAA1111.m4a";
const CLASS = "20261104 190732-BBBB2222.m4a";
const GONE = "20261103 120000-CCCC3333.m4a";

let folder = "";
beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), "voice-kinds-"));
  for (const name of [WALK, CLASS, GONE]) await writeFile(join(folder, name), `made-up audio of ${name}`);
  const db = new DatabaseSync(join(folder, "CloudRecordings.db"));
  db.exec("CREATE TABLE ZCLOUDRECORDING (Z_PK INTEGER PRIMARY KEY, ZDATE TIMESTAMP, ZDURATION FLOAT, ZEVICTIONDATE TIMESTAMP, ZCUSTOMLABEL VARCHAR, ZENCRYPTEDTITLE VARCHAR, ZPATH VARCHAR)");
  const insert = db.prepare("INSERT INTO ZCLOUDRECORDING (ZDATE, ZDURATION, ZEVICTIONDATE, ZENCRYPTEDTITLE, ZPATH) VALUES (?, ?, ?, ?, ?)");
  const coreData = (iso: string) => Date.parse(iso) / 1000 - 978_307_200;
  insert.run(coreData("2026-11-04T15:05:50Z"), 1768, null, "Example Park 4", WALK);
  insert.run(coreData("2026-11-04T08:07:32Z"), 7248, null, "Community Hall 2", CLASS);
  insert.run(coreData("2026-11-03T01:00:00Z"), 60, coreData("2026-11-03T02:00:00Z"), "Sample St", GONE);
  db.close();
});
afterEach(() => rm(folder, { recursive: true, force: true }));

const said: Record<string, Speakers> = {
  [WALK]: [{ start: 0, end: 1700, speaker: 1 }],
  [CLASS]: [{ start: 0, end: 5000, speaker: 1 }, { start: 5000, end: 7248, speaker: 2 }],
};

function kinds(names?: string[]) {
  const lines: KindLine[] = [];
  const diarized: string[] = [];
  const tools = Layer.succeed(VoiceTools, {
    probeSeconds: () => Effect.succeed(null),
    osw: () => Effect.die("not used"),
    nemotronMissing: null,
    diarize: (file: string) => Effect.sync(() => (diarized.push(file), said[file.split("/").at(-1)!] ?? { none: "made up" })),
    nemotron: () => Effect.die("not used"),
  });
  return Effect.runPromise(
    recordingKinds({ recordings: folder, kinds: DEFAULT_KINDS, print: (line) => lines.push(line), ...(names ? { names } : {}) }).pipe(Effect.provide(tools)),
  ).then(() => ({ lines, diarized }));
}

describe("npm run module -- journal kinds", () => {
  it("says what kind each recording Voice Memos keeps would be taken for, reading the originals and writing nothing", async () => {
    const before = (await readdir(folder)).sort();
    const { lines, diarized } = await kinds();
    // The deleted one is left out; the others in the order of their names.
    expect(lines.map((l) => [l.file, l.title, l.seconds, l.kind])).toEqual([
      [CLASS, "Community Hall 2", 7248, "conversation"],
      [WALK, "Example Park 4", 1768, "monologue"],
    ]);
    expect(lines[0]!.speakers).toEqual({ count: 2, otherSeconds: 2248, talkSeconds: 7248 });
    expect(lines[0]!.started).toBe("2026-11-04T19:07:32+11:00");
    expect(diarized).toEqual([join(folder, CLASS), join(folder, WALK)]);
    expect((await readdir(folder)).sort()).toEqual(before);
  });

  it("takes only the recordings named", async () => {
    expect((await kinds([WALK])).lines.map((l) => l.file)).toEqual([WALK]);
  });
});
