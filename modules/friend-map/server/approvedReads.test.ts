// read-messages, the approved read (approvedReads.ts), through the CLI as an agent runs it, on made-up chats.

import { execFile } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { afterEach, beforeEach, expect, it } from "vitest";
import { writeMadeUpChats } from "../fixtures/madeUpChats.ts";
import { openTestArchive } from "../testing/archive.ts";
import { ApprovedReadError, parseApprovedRequest } from "./approvedReads.ts";
import { ARCHIVE_COMMAND } from "life-archive/sdk/server.ts";
import { runArchive } from "life-archive/sdk/testing.ts";


let dataDir: string;

beforeEach(async () => {
  dataDir = await mkdtemp(join(tmpdir(), "friend-map-approved-reads-"));
});

afterEach(async () => {
  await rm(dataDir, { recursive: true, force: true });
});

/** The command as an agent runs it, in a process of its own, naming itself codex. */
async function archiveProcess(...args: string[]): Promise<{ code: number; stdout: string; stderr: string }> {
  const env = { ...process.env, LIFE_ARCHIVE_READER: "codex" };
  try {
    const { stdout, stderr } = await promisify(execFile)(process.execPath, ["--no-warnings", ARCHIVE_COMMAND, ...args, "--data", dataDir], { env });
    return { code: 0, stdout, stderr };
  } catch (error) {
    const { code, stdout, stderr } = error as { code: number; stdout: string; stderr: string };
    return { code, stdout, stderr };
  }
}

/** The same command in this process (the SDK's runArchive), without a Node started for each; the first read starts one. */
const archive = (...args: string[]) => runArchive([...args, "--data", dataDir], { env: { LIFE_ARCHIVE_READER: "codex" } });

it("reads exactly the messages and reactions named, into the trail with the approval; and refuses, reading nothing, anything more", async () => {
  const made = await openTestArchive(dataDir);
  await writeMadeUpChats(dataDir, { db: made.db });
  const reaction = made.db.prepare("SELECT message_id, actor_account_id, emoji FROM reaction ORDER BY message_id LIMIT 1").get() as
    { message_id: number; actor_account_id: number; emoji: string };
  const other = made.db.prepare("SELECT id, text FROM message WHERE type = 'text' AND id != ? ORDER BY id LIMIT 1").get(reaction.message_id) as
    { id: number; text: string };
  const reacted = (made.db.prepare("SELECT text FROM message WHERE id = ?").get(reaction.message_id) as { text: string | null }).text;
  made.close();
  const pair = `${reaction.message_id}:${reaction.actor_account_id}`;
  const approval = "Okay, I explicitly grant permission to these items";

  const read = await archiveProcess("read-messages", String(other.id), String(reaction.message_id), "--reaction", pair, "--why", approval);
  expect(read.code).toBe(0);
  const lines = read.stdout.trimEnd().split("\n");
  expect(lines).toHaveLength(3);
  expect(lines[0]).toMatch(new RegExp(`^#${other.id} .*: ${other.text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`));
  expect(lines[1].startsWith(`#${reaction.message_id} `)).toBe(true);
  if (reacted) expect(lines[1].endsWith(reacted)).toBe(true);
  expect(lines[2]).toMatch(new RegExp(`^reaction on #${reaction.message_id} by .+: ${reaction.emoji}$`));
  // Only the reaction named: the read never shows a message's other reactions.
  expect(read.stdout).not.toContain(`reaction on #${other.id}`);

  // As JSON, the same and nothing more.
  const json = JSON.parse((await archive("read-messages", String(other.id), "--why", approval, "--json")).stdout);
  expect(json).toMatchObject({ messages: [{ id: other.id, text: other.text }], reactions: [] });

  const refused: Array<[string[], RegExp]> = [
    [["read-messages", String(other.id)], /takes --why/],
    [["read-messages", "--why", approval], /takes the ids/],
    [["read-messages", "999999", "--why", approval], /nothing read: message 999999 is not in the archive/],
    [["read-messages", String(other.id), "--reaction", `${other.id}:999999`, "--why", approval], /nothing read: a reaction by account 999999 on message/],
    [["read-messages", "first", "--why", approval], /a message id must be a whole number/],
    [["read-messages", String(other.id), "--limit", "50", "--why", approval], /takes no --limit/],
    [["read-messages", String(other.id), "--redacted", "--why", approval], /takes no --redacted/],
  ];
  for (const [args, error] of refused) {
    const result = await archive(...args);
    expect(result.code, args.join(" ")).toBe(1);
    expect(result.stderr, args.join(" ")).toMatch(error);
    expect(result.stdout, args.join(" ")).toBe("");
  }

  // Two reads in the trail, each with its reader, what it named and the approval; none for anything refused.
  const trail = (await archive("content-log")).stdout.replace(/\d{4}-\d\d-\d\d \d\d:\d\d/g, "<when>");
  expect(trail).toBe([
    `#2  <when>  cli codex  read-messages messages ${other.id}: ${approval}`,
    `#1  <when>  cli codex  read-messages messages ${other.id},${reaction.message_id}, reactions ${pair}: ${approval}`,
    "2 shown, the latest first.",
    "",
  ].join("\n"));
}, 60_000);

it("takes ids and pairs as whole numbers only", () => {
  expect(parseApprovedRequest(["12", "7"], ["12:3"])).toEqual({ messages: [12, 7], reactions: [{ message: 12, account: 3 }] });
  for (const [ids, pairs] of [[["0"], []], [["1.5"], []], [["1"], ["12"]], [["1"], ["12:3:4"]], [[], []]] as Array<[string[], string[]]>) {
    expect(() => parseApprovedRequest(ids, pairs)).toThrow(ApprovedReadError);
  }
});
