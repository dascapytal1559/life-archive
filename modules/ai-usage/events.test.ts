// The module's own checks of its kinds of event (events.ts), as the core's host runs them on what one of its connectors
// writes (validateEvent, given the module's kinds): for made-up events of each kind, good ones taken and one bad in each
// way a check can refuse, refused in its words. The words reach an import's log; they are those the core's contract
// said of the three kinds before they moved here.

import { describe, expect, it } from "vitest";
import { validateEvent } from "life-archive/sdk/testing.ts";
import { AI_USAGE_KINDS } from "./events.ts";

const DEVICE = { kind: "device", key: "computer:sample-mac", name: "sample-mac", deviceKind: "computer" };

const SESSION = {
  kind: "llm-session", id: "made-up-1", entrypoint: "cli", project: "/home/sample/Projects/garden-planner",
  file: "/home/sample/data/llm/claude-code/made-up-1.jsonl", startedAt: 1_000, endedAt: 9_000, bytes: 400,
};

const PROMPT = { kind: "llm-turn", id: "p1", session: "made-up-1", role: "prompt", at: 1_000, chars: 12, line: 1, offset: 0, length: 100 };
const REPLY = { ...PROMPT, id: "p1-reply", role: "reply", answers: "human", replyTo: "p1", at: 5_000, endAt: 9_000, chars: 40, line: 2, offset: 100, length: 300 };

/** Made-up events the checks pass. */
const GOOD: ReadonlyArray<Record<string, unknown>> = [
  DEVICE,
  { ...DEVICE, deviceKind: "phone" },
  { ...DEVICE, deviceKind: "other", name: "tablet" },
  SESSION,
  { ...SESSION, device: "computer:sample-mac", version: "2.1.0", model: "claude-opus-5-5", endedAt: 1_000 },
  // A bot's name stands for the project of an agent that runs in none.
  { ...SESSION, entrypoint: "chat", project: "pebble" },
  PROMPT,
  { ...PROMPT, marker: "wake-up", model: "claude-opus-5-5", images: 2 },
  REPLY,
  { ...REPLY, replyTo: undefined, answers: "task-notification", toolCalls: 3, endAt: 5_000 },
  { ...REPLY, endAt: undefined, offset: 0, length: 0, chars: 0 },
];

/** Made-up events the checks refuse, one for each way each check can. */
const BAD: ReadonlyArray<readonly [Record<string, unknown>, string]> = [
  // device
  [{ ...DEVICE, key: undefined }, "(device) key must be a non-empty string"],
  [{ ...DEVICE, key: "" }, "(device) key must be a non-empty string"],
  [{ ...DEVICE, name: 7 }, "(device) name must be a non-empty string"],
  [{ ...DEVICE, deviceKind: "watch" }, "(device) deviceKind must be one of computer, phone, other"],
  [{ ...DEVICE, deviceKind: undefined }, "(device) deviceKind must be one of computer, phone, other"],
  [{ kind: "device" }, "(device) key must be a non-empty string"],
  // llm-session
  [{ ...SESSION, text: "made-up words" }, "(llm-session) must carry no text or raw record, only where the content is"],
  [{ ...SESSION, raw: {} }, "(llm-session) must carry no text or raw record, only where the content is"],
  [{ ...SESSION, id: "" }, "(llm-session) id must be a non-empty string"],
  [{ ...SESSION, entrypoint: 1 }, "(llm-session) entrypoint must be a non-empty string"],
  [{ ...SESSION, device: "" }, "(llm-session) device must be a non-empty string"],
  [{ ...SESSION, project: undefined }, "(llm-session) project must be a non-empty string"],
  [{ ...SESSION, file: "made-up-1.jsonl" }, "(llm-session) file must be an absolute path"],
  [{ ...SESSION, file: 1 }, "(llm-session) file must be an absolute path"],
  [{ ...SESSION, version: "" }, "(llm-session) version must be a non-empty string"],
  [{ ...SESSION, model: 5 }, "(llm-session) model must be a non-empty string"],
  [{ ...SESSION, startedAt: 1.5 }, "(llm-session) startedAt must be milliseconds since the epoch"],
  [{ ...SESSION, startedAt: "1000" }, "(llm-session) startedAt must be milliseconds since the epoch"],
  [{ ...SESSION, endedAt: undefined }, "(llm-session) endedAt must be milliseconds since the epoch"],
  [{ ...SESSION, startedAt: 9_001 }, "(llm-session) startedAt must not be after endedAt"],
  [{ ...SESSION, bytes: -1 }, "(llm-session) bytes must be a whole number"],
  [{ ...SESSION, bytes: undefined }, "(llm-session) bytes must be a whole number"],
  [{ kind: "llm-session" }, "(llm-session) id must be a non-empty string"],
  // llm-turn
  [{ ...PROMPT, text: "made-up words" }, "(llm-turn) must carry no text or raw record, only where the content is"],
  [{ ...REPLY, raw: { said: "made-up words" } }, "(llm-turn) must carry no text or raw record, only where the content is"],
  [{ ...PROMPT, id: undefined }, "(llm-turn) id must be a non-empty string"],
  [{ ...PROMPT, session: "" }, "(llm-turn) session must be a non-empty string"],
  [{ ...PROMPT, role: "system" }, "(llm-turn) role must be one of prompt, reply"],
  [{ ...REPLY, answers: undefined }, "(llm-turn) answers must be a non-empty string"],
  [{ ...REPLY, answers: "" }, "(llm-turn) answers must be a non-empty string"],
  [{ ...PROMPT, answers: "human" }, "(llm-turn) answers is only for a reply"],
  [{ ...REPLY, replyTo: "" }, "(llm-turn) replyTo must be a non-empty string"],
  [{ ...PROMPT, replyTo: "p0" }, "(llm-turn) replyTo is only for a reply"],
  [{ ...PROMPT, at: undefined }, "(llm-turn) at must be milliseconds since the epoch"],
  [{ ...PROMPT, at: Number.MAX_SAFE_INTEGER + 2 }, "(llm-turn) at must be milliseconds since the epoch"],
  [{ ...REPLY, endAt: "9000" }, "(llm-turn) endAt must be milliseconds since the epoch"],
  [{ ...REPLY, endAt: 4_999 }, "(llm-turn) at must not be after endAt"],
  [{ ...PROMPT, model: "" }, "(llm-turn) model must be a non-empty string"],
  [{ ...PROMPT, chars: -3 }, "(llm-turn) chars must be a whole number"],
  [{ ...PROMPT, chars: undefined }, "(llm-turn) chars must be a whole number"],
  [{ ...PROMPT, images: 0.5 }, "(llm-turn) images must be a whole number"],
  [{ ...REPLY, toolCalls: -1 }, "(llm-turn) toolCalls must be a whole number"],
  [{ ...PROMPT, line: undefined }, "(llm-turn) line must be a whole number"],
  [{ ...PROMPT, line: 0 }, "(llm-turn) line counts from 1"],
  [{ ...PROMPT, line: 1.5 }, "(llm-turn) line must be a whole number"],
  [{ ...PROMPT, offset: -1 }, "(llm-turn) offset must be a whole number"],
  [{ ...PROMPT, length: undefined }, "(llm-turn) length must be a whole number"],
  [{ kind: "llm-turn" }, "(llm-turn) id must be a non-empty string"],
  // Two things wrong at once: the first in the check's order is the one said.
  [{ ...PROMPT, id: "", line: 0, text: "made-up words" }, "(llm-turn) must carry no text or raw record, only where the content is"],
  [{ ...SESSION, file: "relative.jsonl", bytes: -1, startedAt: 9_001 }, "(llm-session) file must be an absolute path"],
];

/** The event as JSON reads it: a field left undefined above is absent, as a connector's line would have it. */
const asWritten = (event: Record<string, unknown>): Record<string, unknown> => JSON.parse(JSON.stringify(event)) as Record<string, unknown>;

describe("the module's checks of its kinds", () => {
  it("are the module's for exactly its three kinds", () => {
    expect(Object.keys(AI_USAGE_KINDS).sort()).toEqual(["device", "llm-session", "llm-turn"]);
  });

  it("pass each good one", () => {
    for (const event of GOOD.map(asWritten)) expect(validateEvent(event, AI_USAGE_KINDS), JSON.stringify(event)).toEqual({ event });
  });

  it("refuse each bad one in its words", () => {
    for (const [event, words] of BAD) expect(validateEvent(asWritten(event), AI_USAGE_KINDS), JSON.stringify(event)).toEqual({ error: words });
  });

  it("are refused above in every way they can refuse", () => {
    const said = BAD.map(([, words]) => words);
    expect(new Set(said)).toEqual(new Set([
      "(device) key must be a non-empty string",
      "(device) name must be a non-empty string",
      "(device) deviceKind must be one of computer, phone, other",
      "(llm-session) must carry no text or raw record, only where the content is",
      "(llm-session) id must be a non-empty string",
      "(llm-session) entrypoint must be a non-empty string",
      "(llm-session) device must be a non-empty string",
      "(llm-session) project must be a non-empty string",
      "(llm-session) file must be an absolute path",
      "(llm-session) version must be a non-empty string",
      "(llm-session) model must be a non-empty string",
      "(llm-session) startedAt must be milliseconds since the epoch",
      "(llm-session) endedAt must be milliseconds since the epoch",
      "(llm-session) startedAt must not be after endedAt",
      "(llm-session) bytes must be a whole number",
      "(llm-turn) must carry no text or raw record, only where the content is",
      "(llm-turn) id must be a non-empty string",
      "(llm-turn) session must be a non-empty string",
      "(llm-turn) role must be one of prompt, reply",
      "(llm-turn) answers must be a non-empty string",
      "(llm-turn) answers is only for a reply",
      "(llm-turn) replyTo must be a non-empty string",
      "(llm-turn) replyTo is only for a reply",
      "(llm-turn) at must be milliseconds since the epoch",
      "(llm-turn) endAt must be milliseconds since the epoch",
      "(llm-turn) at must not be after endAt",
      "(llm-turn) model must be a non-empty string",
      "(llm-turn) chars must be a whole number",
      "(llm-turn) images must be a whole number",
      "(llm-turn) toolCalls must be a whole number",
      "(llm-turn) line must be a whole number",
      "(llm-turn) line counts from 1",
      "(llm-turn) offset must be a whole number",
      "(llm-turn) length must be a whole number",
    ]));
  });
});
