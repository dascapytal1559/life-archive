// The names of every tool at the agents' door, the core's and those of the modules this repository ships, every one on
// together, held to the rule a guard in front of an agent reads them by (server/mcp/tool.ts's toolKindProblem,
// docs/agents.md's "Telling tools apart"): a content tool's name ends in `_content`, a tool that takes something out of
// the archive ends in `_remove`, and no other's does. A name cannot say what a tool does, so each write tool is placed
// here by hand, by what it does: one that removes, one whose effect outside the archive cannot be taken back, or one
// that does neither; a new one fails this test until its author places it. The rule itself is the core's
// server/mcp/tool.test.ts's, on made-up names. Over the door itself (tools/list, as an MCP client reads it), each
// tool's hints are checked against where it is placed here, never against the rule the door makes them by: a write is
// no read-only one, and destructiveHint is true for each that removes or cannot be taken back, and for none other.

import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { Context } from "effect";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Archive } from "../../../server/archive/index.ts";
import { buildDoor } from "../../../server/mcp/door.ts";
import { MCP_PATH, mcpDoor } from "../../../server/mcp/http.ts";
import { McpKeys } from "../../../server/mcp/keys.ts";
import { toolKindProblem, type AgentTool } from "../../../server/mcp/tool.ts";
import { loadModules } from "../../../server/modules/loader.ts";
import { closeModuleStores, openModuleStores, type ModuleStores } from "../../../server/modules/store.ts";
import { firstPartyModules } from "../../../server/modules/installed.ts";

const FIRST_PARTY = firstPartyModules();

/** The content tools: the reads of the sensitive tier, each for a key granted `content`. */
const CONTENT = ["friend_map_messages_content", "photos_pictures_content"];

/** The write tools that take something out of the archive: a record, the owner's words or a file. */
const REMOVES = ["rituals_remove", "logbook_remove", "media_remove", "entry_photos_remove", "entry_photos_caption_remove", "entry_links_remove", "places_remove", "plans_place_remove", "plans_word_remove", "plans_event_remove", "inventory_remove", "inventory_picture_remove", "reconcile_held_remove"];

/** The write tools that take nothing out of the archive, but whose effect outside it cannot be taken back. */
const IRREVERSIBLE = ["purchases_cancel"];

/** The write tools that take nothing out, and whose effect can be taken back: they add, or change what they keep with what it was (a record of edits, a history, the old value answered as the undo). */
const KEEPS = [
  "rituals_write",
  "inspirations_save", "inspirations_fetch", "inspirations_describe", "inspirations_download",
  "friend_map_call_add", "friend_map_hangout_add", "friend_map_person_add", "friend_map_account_add",
  "journal_save",
  "health_measurement_add", "health_document_file", "health_results_add", "health_treatment_add",
  "location_history_counts", "location_history_rode", "location_history_stop_name",
  "logbook_add", "logbook_edit", "logbook_undo",
  "media_log",
  "entry_photos_attach", "entry_photos_caption",
  "entry_links_attach",
  "places_set",
  "plans_place_teach", "plans_word", "plans_event_add",
  "reconcile_settle", "reconcile_hold", "reconcile_held_change",
  "inventory_add", "inventory_update", "inventory_setup", "inventory_picture",
  "purchases_propose", "purchases_pay", "purchases_file",
];

let root: string;
let stores: ModuleStores;
let archive: Archive;

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "life-archive-tool-kinds-"));
  const shipped = new Set(FIRST_PARTY);
  const { on, off, broken } = await loadModules({ all: true, warn: () => {} });
  expect(broken.filter((module) => shipped.has(module.id))).toEqual([]);
  stores = openModuleStores({ on: on.filter((module) => shipped.has(module.id)), off, broken: [] }, root);
  archive = await Archive.open(root, { stores, warn: () => {} });
}, 120_000);

afterAll(async () => {
  archive?.close();
  if (stores) closeModuleStores(stores);
  await rm(root, { recursive: true, force: true });
});

/** Every tool the door offers with every shipped module on: the core's, then each module's, as the server builds it. */
function everyTool(): AgentTool[] {
  return shippedDoor().parts.flatMap((part) => part.tools);
}

/** The door with every shipped module on, as the server builds it. */
function shippedDoor() {
  expect(archive.broken).toEqual([]);
  expect(archive.modules.map((module) => module.id).toSorted()).toEqual([...FIRST_PARTY].toSorted());
  return buildDoor({ archive, modules: archive.modules, off: () => [], tabs: [], owner: null, context: Context.empty() as Context.Context<never> });
}

describe("the names of the tools at the agents' door", () => {
  it(`say their kind: a content tool's ends in _content, one that takes something out ends in _remove, and none other's`, () => {
    const tools = everyTool();
    expect(tools.flatMap((tool) => {
      const problem = toolKindProblem(tool);
      return problem === null ? [] : [problem];
    })).toEqual([]);
    expect(tools.filter((tool) => tool.access === "content").map((tool) => tool.name)).toEqual(CONTENT);
  }, 60_000);

  it(`place every write tool by what it does: one that takes something out named _remove, and none other`, () => {
    const writes = everyTool().filter((tool) => tool.access === "write").map((tool) => tool.name);
    expect(writes.toSorted()).toEqual([...REMOVES, ...IRREVERSIBLE, ...KEEPS].toSorted());
    expect(REMOVES.filter((name) => !name.endsWith("_remove"))).toEqual([]);
    expect([...IRREVERSIBLE, ...KEEPS].filter((name) => name.endsWith("_remove"))).toEqual([]);
  }, 60_000);

  it(`tell an MCP client by its hints what each does: a write is no read-only one, and destructiveHint is true for those that take something out or cannot be taken back, and none other`, async () => {
    const key = new McpKeys(archive.coreDb).add("tool-kinds", ["write", "content"], Date.now());
    const handler = mcpDoor(shippedDoor());
    const server = createServer((req, res) => void handler(req, res));
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const client = new Client({ name: "tool-kinds", version: "0" });
    try {
      const url = new URL(`http://127.0.0.1:${(server.address() as AddressInfo).port}${MCP_PATH}`);
      await client.connect(new StreamableHTTPClientTransport(url, { requestInit: { headers: { authorization: `Bearer ${key}` } } }));
      const listed = (await client.listTools()).tools;
      expect(listed.map((tool) => tool.name)).toEqual(expect.arrayContaining([...REMOVES, ...IRREVERSIBLE, ...KEEPS, ...CONTENT]));
      // `call_tool` dispatches to any granted tool, so it is annotated writable and destructive too.
      const writes = new Set([...REMOVES, ...IRREVERSIBLE, ...KEEPS, "call_tool"]);
      const destructive = new Set([...REMOVES, ...IRREVERSIBLE, "call_tool"]);
      const hints = (tool: (typeof listed)[number]) => ({ name: tool.name, readOnly: tool.annotations?.readOnlyHint, destructive: tool.annotations?.destructiveHint });
      expect(listed.map(hints)).toEqual(listed.map((tool) => ({ name: tool.name, readOnly: !writes.has(tool.name), destructive: destructive.has(tool.name) })));
    } finally {
      await client.close();
      server.close();
    }
  }, 60_000);
});
