// A module's tools behind the agents' real door (server/mcp/http.ts), for a module's test to serve on a port of its own
// and drive with an MCP client, as an agent's client reaches them: one made-up key, no archive, every call kept nowhere.
// testingDoor (sdk/testing.ts) builds the door over a testing archive with the module as loaded; this one takes tools
// made by hand, such as a module's with a made-up stand-in for something live.

import { Context } from "effect";
import type { ApiHandler } from "../jsonApi.ts";
import { mcpDoor, type Door } from "../mcp/http.ts";
import type { AgentTool, ModuleAgents } from "../mcp/tool.ts";

/**
 * The door's handler offering `agents`' tools alone, as module `id`'s, to the key `key` of agent `agent` with `grants`;
 * the services the tools need come from `context`, as the server gives a module's own.
 */
export function toolsDoor<R = never>(
  id: string,
  agents: ModuleAgents<R>,
  { key, agent, grants, context = Context.empty() as Context.Context<R> }: { key: string; agent: string; grants: readonly string[]; context?: Context.Context<R> },
): ApiHandler {
  const door: Door = {
    keys: () => ({ verify: (given: string) => (given === key ? { agent, grants: [...grants] } : null), record: () => {} }) as unknown as ReturnType<Door["keys"]>,
    contentLog: () => ({ record: () => {} }),
    parts: [{ id, about: agents.about, tools: agents.tools as unknown as readonly AgentTool[] }],
    off: [],
    owner: null,
    timeZone: "UTC",
    clock: () => ({ now: "now", today: "2026-01-01" }),
    context: context as Context.Context<never>,
  };
  return mcpDoor(door);
}
