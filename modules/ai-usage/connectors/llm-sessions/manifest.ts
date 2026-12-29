import type { ConnectorManifest } from "life-archive/sdk/connector.ts";

export const manifest: ConnectorManifest = {
  id: "llm-sessions",
  label: "Claude Code sessions",
  platform: "claude-code",
  cadence: { as: "files-change" },
  sourceKind: "app-db",
  capabilities: { history: true, sync: true, send: false },
  needs: [],
  keepsCopies: true,
  description:
    "The captain's conversations with an LLM, from Claude Code's session files on this Mac (~/.claude/projects, and each Claude Code profile's in CLAUDE_PROFILES_DIR), each " +
    "copied into the archive (its llm/claude-code folder) and read there, live within seconds of a change: only the projects " +
    "named in its settings (the archive's ai-usage.llmSessions.projects unless said), only sessions someone was at, for the event index, never their text",
  defaultSource: "~/.claude/projects",
};
