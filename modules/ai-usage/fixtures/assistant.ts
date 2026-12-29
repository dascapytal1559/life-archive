// A household assistant's made-up conversations for the testing data's crowd (npm run testing-data -- <folder> --crowd),
// so looking back (server/words/) has an earlier exchange to find: two nights ago, just after midnight, the captain
// asked which pram folds smallest and the assistant answered in full; yesterday morning, a session of its own on
// something else. Written as Claude Code's session files in the archive's copies, in the assistant's folder, and read by the
// llm-sessions connector's own reader, as crowdEvents.ts writes the crowd's. Every word is made up.

import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { addDays, dayKey, wallClock } from "life-archive/sdk/server.ts";
import { claudeCode, projectFolder } from "../connectors/llm-sessions/read.ts";
import type { AiUsageEvent } from "../events.ts";
import { copiesFolder } from "../server/folders.ts";

/** The assistant's folder: the one the testing settings name as its own conversations (testing-data/settings.json). */
export const ASSISTANT_PROJECT = "/home/sample/Projects/assistant";

/** What was said, by day before today and time. */
const SESSIONS: Array<{ id: string; daysAgo: number; turns: Array<[time: string, prompt: string, reply: string]> }> = [
  {
    id: "00000000-0000-4000-8000-0000000a0001",
    daysAgo: 2,
    turns: [
      ["00:07", "Which prams fold the smallest? Our car boot is tiny.", [
        "Three fold small enough for a small boot:",
        "",
        "1. The fold-flat travel pram: folds to about the size of a cabin bag, one hand, 6.5 kg.",
        "2. The city compact: a little bigger folded, but a full-size seat and a bigger basket.",
        "3. The jogger lite: folds flat but long, so measure the boot first.",
        "",
        "My suggestion is the fold-flat travel pram: it is the only one that fits a small boot with the shopping beside it.",
      ].join("\n")],
      ["00:12", "Does it lie flat for a newborn?", "Yes: its seat lies fully flat from birth, and a newborn insert comes with it."],
    ],
  },
  {
    id: "00000000-0000-4000-8000-0000000a0002",
    daysAgo: 1,
    turns: [["08:30", "Remind me to book the car service next week.", "Noted: I will remind you on Monday morning to book the car service."]],
  },
];

/** The assistant's sessions, written into the archive's copies under `dataDir`, and their events as the connector reads them, on the crowd's made-up device. */
export async function assistantLlm(dataDir: string, today = dayKey(Date.now())): Promise<AiUsageEvent[]> {
  const events: AiUsageEvent[] = [];
  let n = 0;
  for (const { id, daysAgo, turns } of SESSIONS) {
    const day = addDays(today, -daysAgo);
    const lines = turns.flatMap(([time, prompt, reply]) => {
      const at = wallClock(day, time);
      const base = (ms: number) => ({ parentUuid: null, isSidechain: false, userType: "external", cwd: ASSISTANT_PROJECT, sessionId: id, version: "2.1.0", entrypoint: "cli", timestamp: new Date(ms).toISOString() });
      return [
        { ...base(at), type: "user", uuid: `a-${n++}`, origin: { kind: "human" }, message: { role: "user", content: prompt } },
        { ...base(at + 6_000), type: "assistant", uuid: `a-${n++}`, message: { model: "claude-opus-5-5", id: `msg-a-${n}`, type: "message", role: "assistant", content: [{ type: "text", text: reply }] } },
      ];
    });
    const file = join(copiesFolder(dataDir), "claude-code", projectFolder(ASSISTANT_PROJECT), `${id}.jsonl`);
    await mkdir(dirname(file), { recursive: true });
    const content = lines.map((line) => `${JSON.stringify(line)}\n`).join("");
    await writeFile(file, content);
    const read = await claudeCode.read(file, Buffer.from(content), { path: file, project: ASSISTANT_PROJECT, copies: projectFolder(ASSISTANT_PROJECT) }, () => {});
    if (typeof read === "string" || "refused" in read) throw new Error(`the made-up session ${id} was not read: ${typeof read === "string" ? read : read.refused}`);
    for (const session of read) events.push({ ...session.event, device: "computer:sample-mac" }, ...session.turns);
  }
  return events;
}
