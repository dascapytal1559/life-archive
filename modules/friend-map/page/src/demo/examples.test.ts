// The Query bar's examples in a demo (examples.ts), over the made-up crowd as the demo's build makes it (the testing
// data's crowd, ../../../fixtures/madeUpChats.ts) and asked as the demo's page asks them: through the page's own client
// (archiveHttp.ts) over a backend answering as the archive's server answers, serving what the demo's handshake serves
// (DEMO_CAPABILITIES: no `query`, so the page runs each in its own copy of the language, over the people and the map
// the server listed, and the titles of the group chats it names). Each runs, so it names only tags, values and group
// chats the crowd has (one naming anything else is refused, saying so), and shows someone under Hide as it starts.

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { DEMO_CAPABILITIES } from "../../../demo.ts";
import { writeMadeUpChats } from "../../../fixtures/madeUpChats.ts";
import { openArchive } from "../../../server/db.ts";
import { archiveContract } from "../../../server/http.ts";
import { People } from "../../../server/people.ts";
import { ArchiveStructure } from "../../../server/structure.ts";
import { httpArchive } from "../archiveHttp.ts";
import { offers, takeContract } from "../contract/handshake.ts";
import { hiddenTags } from "../demos/hideChoices.ts";
import { EXAMPLES } from "./examples.ts";

// The whole crowd, as the demo's page has it: made as the file loads, not in the hook, whose limit would measure how busy
// the machine is.
const dataDir = await mkdtemp(join(tmpdir(), "friend-map-demo-examples-"));
const db = openArchive(join(dataDir, "archive.sqlite"));
try {
  await writeMadeUpChats(dataDir, { db }, { crowd: "crowd" });
} catch (error) {
  db.close();
  await rm(dataDir, { recursive: true, force: true });
  throw error;
}
/** Every path the page asked of the backend, under /api/archive. */
const asked: string[] = [];

beforeAll(() => {
  const structure = new ArchiveStructure(db, new People(db));
  const contract = archiveContract();
  takeContract({ ...contract, capabilities: contract.capabilities.filter((c) => (DEMO_CAPABILITIES as readonly string[]).includes(c)) });
  // The server's answers to what the page asks (http.ts's routes), as the demo's build recorded them.
  const answer = (path: string): unknown => {
    if (path === "/people") return structure.listPeople();
    if (path === "/relationships") return structure.relationships(Date.now(), new Set());
    const group = /^\/groups\/(\d+)$/.exec(path);
    return group ? structure.group(Number(group[1])) : undefined;
  };
  vi.stubGlobal("fetch", async (url: string) => {
    const path = url.replace(/^\/api\/archive/, "");
    asked.push(path);
    const body = answer(path);
    return body === undefined
      ? new Response(JSON.stringify({ error: "not in the demo" }), { status: 404 })
      : new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
  });
});

afterAll(async () => {
  vi.unstubAllGlobals();
  db.close();
  await rm(dataDir, { recursive: true, force: true });
});

describe("the Query bar's examples in a demo", () => {
  it("are seven or so, each its own query", () => {
    expect(EXAMPLES.length).toBeGreaterThanOrEqual(6);
    expect(EXAMPLES.length).toBeLessThanOrEqual(9);
    expect(new Set(EXAMPLES.map((example) => example.query)).size).toBe(EXAMPLES.length);
  });

  it("are run in the page, as the demo's handshake serves no queries", () => {
    expect(offers("query")).toBe(false);
    expect(offers("panel")).toBe(true);
  });

  for (const example of EXAMPLES) {
    it(`"${example.transcript}": ${example.query} names only what the crowd has, and shows someone`, async () => {
      asked.splice(0);
      const result = await httpArchive.query(example.query, hiddenTags({}));
      expect(result.ids.length).toBeGreaterThan(0);
      expect(result.shown).toBeGreaterThan(0);
      expect(asked.some((path) => path.startsWith("/query"))).toBe(false);
    });
  }

  it("refuses a group chat, tag or value the crowd has not, so the cases above are not let through by a query matching on nothing", async () => {
    for (const query of ['group:"Climbing crew"', "location:sydney", "climbing"]) {
      await expect(httpArchive.query(query, hiddenTags({}))).rejects.toThrow(/there is no|nobody/);
    }
  });

  it("asks the group chats' titles only of a query naming one by its title", async () => {
    const titles = async (query: string) => {
      asked.splice(0);
      // Whether it runs is beside the point (group:#1 may be no group chat): only what it asked.
      await httpArchive.query(query, hiddenTags({})).catch(() => undefined);
      return asked.filter((path) => path.startsWith("/groups/")).length;
    };
    expect(await titles("platform:phone")).toBe(0);
    expect(await titles("NOT group:#1")).toBe(0);
    expect(await titles("platform:phone AND NOT group:family")).toBeGreaterThan(0);
  });
});
