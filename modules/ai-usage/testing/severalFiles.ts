// A made-up home with agent sessions kept in more than one file, as their tools leave them and the warehouse reads
// them: a Codex session gone on with in a further rollout, and a Claude Code one that two of its accounts each have.
// Every word is made up.

import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { Effect } from "effect";
import type { TestingLifeArchive } from "life-archive/sdk/testing.ts";
import { otherComputer } from "../server/otherComputers.ts";
import { captureTranscripts } from "../server/transcripts.ts";
import { otherComputersSources, warehouseSources } from "../server/warehouse/sources.ts";
import { importWarehouse } from "../server/warehouse/warehouse.ts";

export const WORKSHOP = "/home/sample/Projects/workshop";

/** What was said a minute: the owner's words, or an agent's, with the command it ran before them. */
export type Said = [minute: number, who: "owner" | "agent", text: string, ran?: string];

/** The Codex session's id, and its further rollout's own. */
export const THREAD = "019e2000-1000-7000-8000-000000000001";
export const FURTHER = "019e2000-2000-7000-8000-000000000002";

/** The two accounts' folders of Claude Code sessions, in the home. */
export const OWN = join(".claude", "projects");
export const OTHER = join("profiles", "work", "projects");

const at = (minute: number) => new Date(Date.UTC(2026, 10, 3, 9, minute)).toISOString();

const write = (path: string, lines: unknown[]) => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, lines.map((line) => `${JSON.stringify(line)}\n`).join(""));
};

/** The home, in `dir`. */
export function severalFilesHome(dir: string) {
  const home = join(dir, "home");
  const claudeFile = (projects: string) => join(home, projects, "-home-sample-Projects-workshop", "shared.jsonl");
  return {
    home,
    claudeFile,
    /** A rollout of the Codex session THREAD: its first, or a further one of its own id, which Codex puts in its name alone. */
    rollout: (further: string | null, ...said: Said[]) =>
      write(join(home, ".codex", "sessions", "2026", "11", "03", `rollout-2026-11-03T09-${further ? "30" : "00"}-00-${THREAD}${further ? `_${further}` : ""}.jsonl`), [
        { timestamp: at(said[0]![0]), type: "session_meta", payload: { id: THREAD, timestamp: at(0), cwd: WORKSHOP, originator: "codex-tui", cli_version: "0.160.0", source: "cli" } },
        ...said.flatMap(([minute, who, text, ran]) => [
          ...(ran ? [{ timestamp: at(minute), type: "response_item", payload: { type: "function_call", name: "shell", arguments: JSON.stringify({ command: ["bash", "-lc", ran] }), call_id: `c${minute}` } }] : []),
          { timestamp: at(minute), type: "response_item", payload: { type: "message", role: who === "owner" ? "user" : "assistant", content: [{ type: who === "owner" ? "input_text" : "output_text", text }] } },
        ]),
      ]),
    /** The Claude Code session "shared" as the account whose folder is `projects` has it. */
    claude: (projects: string, ...said: Said[]) =>
      write(claudeFile(projects), said.map(([minute, who, text, ran]) => ({
        isSidechain: false, cwd: WORKSHOP, sessionId: "shared", entrypoint: "cli", version: "2.1.300", timestamp: at(minute), uuid: `shared-e${minute}`,
        ...(who === "owner"
          ? { type: "user", origin: { kind: "human" }, promptSource: "typed", message: { role: "user", content: text } }
          : { type: "assistant", message: { id: `m${minute}`, model: "claude-opus-5-5", role: "assistant", content: [...(ran ? [{ type: "tool_use", id: `t${minute}`, name: "Bash", input: { command: ran } }] : []), { type: "text", text }] } }),
      }))),
    /** The warehouse's pass over the home into `life`. */
    pass: (life: TestingLifeArchive) =>
      Effect.runPromise(importWarehouse({
        db: life.module.db!, dataDir: life.module.context.folder, sources: warehouseSources(home, join(home, "profiles")), connector: { roots: [], projects: [] }, lockDir: join(dir, "lock"),
      })),
    /** The home's Codex sessions taken into `life` as another computer's (`import --from`), the home then gone, and the warehouse's pass over them. */
    takenFromAnotherComputer: async (life: TestingLifeArchive) => {
      const dataDir = life.module.context.folder;
      await Effect.runPromise(captureTranscripts({ dataDir, sources: [otherComputer("codex", "garden-server", join(home, ".codex")).source], unrecorded: true, minFreeBytes: 0 }));
      rmSync(home, { recursive: true });
      await Effect.runPromise(importWarehouse({ db: life.module.db!, dataDir, sources: otherComputersSources(dataDir), connector: { roots: [], projects: [] }, lockDir: join(dir, "lock") }));
    },
  };
}
