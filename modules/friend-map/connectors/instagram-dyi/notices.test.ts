// Instagram's reaction notices (../reactionNotices.ts) as the importer meets them, in the made-up chat of
// fixtures/instagramNotices.ts.

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { NOTICES, writeNoticesExport } from "../../fixtures/instagramNotices.ts";
import { SELF } from "../../fixtures/messenger.ts";
import { readMetaDyi } from "../metaDyi.ts";
import { INSTAGRAM } from "./read.ts";
import type { EmittedEvent } from "../../events.ts";

const { ada, sunday } = NOTICES;
let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "friend-map-instagram-notices-"));
  await writeNoticesExport(dir);
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

async function read(reactionNotices: boolean) {
  const events: EmittedEvent[] = [];
  await readMetaDyi({ ...INSTAGRAM, reactionNotices }, { sources: [dir], config: { selfName: SELF }, mediaDir: join(dir, "media"), emit: async (e) => void events.push(e) });
  const of = <K extends EmittedEvent["kind"]>(kind: K) => events.filter((e): e is Extract<EmittedEvent, { kind: K }> => e.kind === kind);
  return { of, tallies: Object.fromEntries(of("tally").map((t) => [t.name, t.count])) };
}

it("drops the notices that repeat a reaction, keeps the one with none as a system line, and leaves the rest alone", async () => {
  const { of, tallies } = await read(true);
  const messages = of("message");
  expect(messages.map((m) => [m.text, m.type, m.sender]).sort()).toEqual([
    ["Climbing on Sunday?", "text", SELF],
    ["Reacted 😮 to your message ", "system", ada],
    ["Rope is packed", "text", SELF],
    ["See you at the gym at 6pm!!", "text", ada],
  ]);
  // Both reactions stay on the messages they react to.
  const textOf = new Map(messages.map((m) => [m.id, m.text]));
  expect(of("reaction").map((r) => [textOf.get(r.message), r.actor, r.emoji, r.addedAt ?? null]).sort()).toEqual([
    ["Climbing on Sunday?", ada, "🎉", sunday + 60_000],
    ["Rope is packed", ada, "❤", null],
    ["See you at the gym at 6pm!!", ada, "😮", null],
  ]);
  expect(tallies).toMatchObject({
    "reaction notices dropped, their reaction kept on its message": 2,
    "reaction notices with no reaction to pair with, kept as system lines": 1,
  });
});

it("gives every message it keeps the id it had before notices were known", async () => {
  const before = new Map((await read(false)).of("message").map((m) => [m.text, m.id]));
  for (const message of (await read(true)).of("message")) expect(message.id).toBe(before.get(message.text));
});
