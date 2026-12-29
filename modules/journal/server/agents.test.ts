// The journal's tools at the agents' door (agents.ts), served by the door itself (server/mcp/) over a made-up vault and
// driven by the official MCP client: any key reads a day's journal and, asked, its transcripts' words (journal_read),
// each read kept in the trail with the key's agent and his words when given, and a day with nothing is an answer; a
// facts key is not offered journal_save; a key granted write:journal saves an entry verbatim
// as a raw source of the owner's ritual day with its journal-source-v1 record (after midnight, the evening before),
// answering where it went and never the words; the same entry again replays, and other words under its id are refused.

import { once } from "node:events";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addDays } from "life-archive/sdk/server.ts";
import { MCP_PATH, testingDoor, testingLifeArchive, type TestingLifeArchive } from "life-archive/sdk/testing.ts";
import { madeUpRecording, writeMadeUpVoiceJournal } from "../fixtures/voiceJournal.ts";
import { moment } from "../jobs/voice-journal/recordings.ts";
import journal from "../module.ts";

let root: string;
let life: TestingLifeArchive;
let server: Server;
let url: string;
let keys: ReturnType<typeof testingDoor>["keys"];
let factsKey: string;
let writerKey: string;

const NOW = Date.parse("2026-12-05T01:00:00Z");

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "life-archive-journal-agents-"));
  await writeMadeUpVoiceJournal(root, { now: NOW });
  life = await testingLifeArchive(root, journal);
  const door = testingDoor(life);
  keys = door.keys;
  factsKey = keys.add("tester", [], NOW);
  writerKey = keys.add("rituals-agent", ["write:journal"], NOW);
  server = createServer((req, res) => void door.handler(req, res));
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}${MCP_PATH}`;
}, 60_000);

afterAll(async () => {
  server?.close();
  life?.close();
  await rm(root, { recursive: true, force: true });
});

async function connect(key: string): Promise<Client> {
  const client = new Client({ name: "test", version: "0" }, { versionNegotiation: { mode: "legacy" } });
  await client.connect(new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers: { authorization: `Bearer ${key}` } } }));
  return client;
}

async function call(client: Client, name: string, args: Record<string, unknown>): Promise<{ text: string; isError: boolean }> {
  const result = await client.callTool({ name, arguments: args });
  return { text: (result.content as Array<{ text: string }>).map((c) => c.text).join("\n"), isError: result.isError === true };
}

const raw = (...steps: string[]) => join(root, "Vault", "Journals", "raw", ...steps);
const WORDS = "Made-up words for the journal: a quiet evening, nothing real.";

describe("journal_read", () => {
  it("reads any key a day's journal and its sources, the transcripts' words when asked, each read kept in the trail", async () => {
    const client = await connect(factsKey);
    const recording = madeUpRecording(NOW);
    const day = moment(recording.startedAt).journalDate;
    const plain = JSON.parse((await call(client, "journal_read", { day })).text) as { journal: string; sources: Array<{ kind: string; cited: boolean; recording: boolean; transcripts: Array<Record<string, unknown>> }> };
    expect(plain.journal).toContain("## A slow run, then lunch");
    expect(plain.sources).toHaveLength(1);
    expect(plain.sources[0]).toMatchObject({ cited: true, recording: true });
    expect(plain.sources[0]!.transcripts.length).toBeGreaterThan(0);
    expect(plain.sources[0]!.transcripts.every((t) => !("text" in t))).toBe(true);
    const why = "what did I say about the run?";
    const full = JSON.parse((await call(client, "journal_read", { day, transcripts: true, why })).text) as { sources: Array<{ transcripts: Array<{ text?: string }> }> };
    expect(full.sources[0]!.transcripts.map((t) => t.text).join("\n")).toContain("made-up voice journal");
    const trail = life.archive.contentLog.list({ limit: 10 }).filter((row) => row.what === "journal-day");
    expect(trail.map((row) => [row.surface, row.reader, row.scope, row.why])).toEqual([
      ["mcp", "tester", { day, transcripts: full.sources[0]!.transcripts.length }, why],
      ["mcp", "tester", { day }, null],
    ]);
    // A day with nothing is an answer; a day not on the calendar is refused.
    const empty = addDays(day, -400);
    expect(JSON.parse((await call(client, "journal_read", { day: empty })).text)).toMatchObject({ day: empty, journal: null, sources: [], none: expect.stringContaining(empty) });
    expect(await call(client, "journal_read", { day: "2026-02-31" })).toEqual({ isError: true, text: "nothing read: 2026-02-31 is no day of the calendar" });
    await client.close();
  });
});

describe("journal_save", () => {
  it("is not offered to a facts key", async () => {
    const client = await connect(factsKey);
    expect((await client.listTools()).tools.map((t) => t.name)).not.toContain("journal_save");
    expect((await call(client, "start_here", {})).text).toContain("`journal_save` (a write, needs `write:journal` (or `write`)");
    await client.close();
  });

  it("saves the words verbatim as a raw source of the evening before when sent after midnight, with its record, and never answers them", async () => {
    const client = await connect(writerKey);
    const written = await call(client, "journal_save", {
      text: WORDS, received_at: "2026-11-12T00:40:05+11:00", sent_at: "2026-11-12T00:39:58+11:00", time_basis: "sent_at from the app's message record; received_at is my receipt",
    });
    expect(written.isError).toBe(false);
    const answer = JSON.parse(written.text) as { saved: { day: string; source: string; files: string[]; replayed: boolean }; undo: null };
    expect(answer.saved).toEqual({
      day: "2026-11-11", source: "rituals-agent-20261111T134005Z", replayed: false,
      files: ["raw/2026-11-11/rituals-agent-20261111T134005Z.md", "raw/2026-11-11/rituals-agent-20261111T134005Z.source.json"],
    });
    expect(written.text).not.toContain("quiet evening");
    expect(await readFile(raw("2026-11-11", "rituals-agent-20261111T134005Z.md"), "utf8")).toBe(WORDS);
    expect((await stat(raw("2026-11-11", "rituals-agent-20261111T134005Z.md"))).mode & 0o777).toBe(0o600);
    const record = JSON.parse(await readFile(raw("2026-11-11", "rituals-agent-20261111T134005Z.source.json"), "utf8")) as Record<string, unknown>;
    expect(record).toMatchObject({
      schema: "journal-source-v1", source_id: "rituals-agent-20261111T134005Z", provider: "rituals-agent", channel: "text", verbatim: true,
      sent_at: "2026-11-12T00:39:58+11:00", received_at: "2026-11-12T00:40:05+11:00", logical_ritual_date: "2026-11-11",
      date_basis: "Sent 00:39 on 2026-11-12, before 06:00, so it belongs to ritual day 2026-11-11.", raw_file: "rituals-agent-20261111T134005Z.md", request_ids: null,
    });
    expect(record.raw_sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(keys.calls({ agent: "rituals-agent", last: 1 })[0]).toMatchObject({ tool: "journal_save", access: "write", ok: true, arguments: { op: "journal_save", channel: "text", characters: WORDS.length } });
    expect(JSON.stringify(keys.calls({ agent: "rituals-agent" }))).not.toContain("quiet evening");
    await client.close();
  });

  it("replays the same entry under its message id, and refuses other words under it", async () => {
    const client = await connect(writerKey);
    const entry = { text: WORDS, received_at: "2026-11-10T21:00:00+11:00", time_basis: "my receipt", message_id: "MSG_EXAMPLE_1", channel: "dictation", request_ids: ["MSG_EXAMPLE_1:ritual"] };
    const first = JSON.parse((await call(client, "journal_save", entry)).text) as { saved: { day: string; replayed: boolean } };
    expect(first.saved).toMatchObject({ day: "2026-11-10", replayed: false });
    expect(JSON.parse(await readFile(raw("2026-11-10", "MSG_EXAMPLE_1.source.json"), "utf8"))).toMatchObject({ provider_ref: { message_id: "MSG_EXAMPLE_1" }, channel: "dictation", request_ids: ["MSG_EXAMPLE_1:ritual"] });
    expect(JSON.parse((await call(client, "journal_save", entry)).text)).toMatchObject({ saved: { replayed: true } });
    const other = await call(client, "journal_save", { ...entry, text: "Other made-up words." });
    expect(other).toMatchObject({ isError: true, text: expect.stringMatching(/^nothing saved: raw\/2026-11-10\/MSG_EXAMPLE_1\.md already holds other words/) });
    expect(await readFile(raw("2026-11-10", "MSG_EXAMPLE_1.md"), "utf8")).toBe(WORDS);
    const unsafe = await call(client, "journal_save", { ...entry, message_id: "../escape" });
    expect(unsafe).toMatchObject({ isError: true, text: expect.stringMatching(/a source's id is letters/) });
    await client.close();
  });

  it("refuses an instant or a day not on the calendar, saving nothing", async () => {
    const client = await connect(writerKey);
    const entry = { text: WORDS, received_at: "2026-11-10T21:00:00+11:00", time_basis: "my receipt", message_id: "MSG_EXAMPLE_2" };
    expect(await call(client, "journal_save", { ...entry, received_at: "2026-02-31T21:00:00+11:00" })).toEqual({ isError: true, text: 'nothing saved: received_at is no real instant, "2026-02-31T21:00:00+11:00"' });
    expect(await call(client, "journal_save", { ...entry, sent_at: "2026-11-10T25:00:00+11:00" })).toEqual({ isError: true, text: 'nothing saved: sent_at is no real instant, "2026-11-10T25:00:00+11:00"' });
    expect(await call(client, "journal_save", { ...entry, day: "2026-11-31" })).toEqual({ isError: true, text: "nothing saved: 2026-11-31 is no day of the calendar" });
    await expect(readFile(raw("2026-11-10", "MSG_EXAMPLE_2.md"), "utf8")).rejects.toThrow();
    await client.close();
  });
});
