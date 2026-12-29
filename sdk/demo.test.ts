// The demo's backend in the page (demo.ts): how a question is keyed and filed, what the page's fetch answers (a change
// refused, a live route, a route error with its status, a recorded answer, a file at its own path, nothing), and the
// page's SQLite as node:sqlite has it for the server's code.

import initSqlJs from "sql.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NotFoundError } from "../server/errors.ts";
import { answerFile, answerKey, DEMO_API, DEMO_DATA, DemoDatabase, installDemoBackend, NOT_IN_DEMO, READ_ONLY, type LiveRoute } from "./demo.ts";

describe("a question's key and file", () => {
  it("is the same however its query is written", () => {
    const a = answerKey("get", new URL("http://x/pages/orchard/api/archive/people?tag=b&tag=a&q=1"));
    expect(a).toBe("GET /pages/orchard/api/archive/people?q=1&tag=a&tag=b");
    expect(answerKey("GET", new URL("http://x/pages/orchard/api/archive/people?q=1&tag=b&tag=a"))).toBe(a);
    expect(answerFile(a)).toMatch(/^answers\/[0-9a-f]{14}\.json$/);
    expect(answerFile(a)).toBe(answerFile(a));
    expect(answerFile(a)).not.toBe(answerFile("GET /pages/orchard/api/archive/people"));
  });
});

describe("the archive's routes on the demo's site", () => {
  it("are at its root", () => {
    expect(DEMO_API).toBe("/api/");
  });
});

describe("the page's fetch in the demo", () => {
  const files = new Map<string, Response>();
  beforeEach(() => {
    files.clear();
    vi.stubGlobal("location", new URL("http://demo.invalid/"));
    vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
      const url = new URL(input instanceof Request ? input.url : String(input), "http://demo.invalid");
      return files.get(url.pathname)?.clone() ?? new Response("<!doctype html>", { status: 404, headers: { "content-type": "text/html" } });
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  const routes: LiveRoute[] = [
    { matches: (url) => url.pathname === "/api/live", answer: async (url) => ({ live: url.searchParams.get("n") }) },
    { matches: (url) => url.pathname === "/api/gone", answer: async () => { throw new NotFoundError("no such thing"); } },
    { matches: (url) => url.pathname === "/api/kept", answer: async () => undefined },
  ];
  const json = async (response: Response) => [response.status, await response.json()];

  it("refuses every change, answers live routes and their errors, then what was recorded, then files, then nothing", async () => {
    installDemoBackend(() => routes, async () => { throw new Error("no database is opened"); });
    files.set(`${DEMO_DATA}/${answerFile("GET /api/kept")}`, Response.json({ status: 200, body: { kept: true } }));
    files.set(`${DEMO_DATA}/${answerFile("GET /api/missing?id=1")}`, Response.json({ status: 409, body: { error: "recorded refusal" } }));
    files.set("/api/m/pond/map/a/1/0/0.mvt", new Response("tile", { headers: { "content-type": "application/octet-stream" } }));
    files.set("/assets/app.js", new Response("code"));
    expect(await json(await fetch("/api/m/garden/beds/1/note", { method: "PUT", body: "{}" }))).toEqual([403, { error: READ_ONLY }]);
    expect(await json(await fetch("/api/live?n=2"))).toEqual([200, { live: "2" }]);
    expect(await json(await fetch("/api/gone"))).toEqual([404, { error: "no such thing" }]);
    expect(await json(await fetch("/api/kept"))).toEqual([200, { kept: true }]);
    expect(await json(await fetch("/api/missing?id=1"))).toEqual([409, { error: "recorded refusal" }]);
    expect(await (await fetch("/api/m/pond/map/a/1/0/0.mvt")).text()).toBe("tile");
    expect(await json(await fetch("/api/nothing"))).toEqual([404, { error: NOT_IN_DEMO }]);
    // The page's own files are fetched as they were, whatever they are; so is a module page's route where the build
    // told the page of no such page (here, told nothing: the archive's routes alone).
    expect(await (await fetch("/assets/app.js")).text()).toBe("code");
    expect((await fetch("/pages/garden/api/beds")).headers.get("content-type")).toBe("text/html");
  });

  it("answers nothing of a module page's routes, live or recorded, while the visitor has its module switched off", async () => {
    // As the demo's build tells its pages: their addresses at the site's root (viewer/wire.ts's VIEWER_BASE).
    vi.stubEnv("LIFE_ARCHIVE_BASE", "");
    vi.stubEnv("LIFE_ARCHIVE_DEMO_API", JSON.stringify({ "/pages/orchard/api/": "orchard", "/pages/garden/api/": "garden" }));
    const ticks = new Map([["life-archive:demo-modules", JSON.stringify({ orchard: false })]]);
    vi.stubGlobal("localStorage", { getItem: (key: string) => ticks.get(key) ?? null, setItem: () => {}, removeItem: () => {} });
    try {
      vi.resetModules();
      const demo = await import("./demo.ts");
      files.set(`${DEMO_DATA}/${answerFile("GET /api/settings")}`, Response.json({ status: 200, body: { modules: { orchard: true, garden: true } } }));
      for (const id of ["orchard", "garden"]) files.set(`${DEMO_DATA}/${answerFile(`GET /pages/${id}/api/archive/people`)}`, Response.json({ status: 200, body: { people: id } }));
      demo.installDemoBackend(
        () => ["orchard", "garden"].map((id) => ({ matches: (url: URL) => url.pathname === `/pages/${id}/api/live`, answer: async () => ({ live: id }) })),
        async () => { throw new Error("no database is opened"); },
      );
      expect(await json(await fetch("/pages/orchard/api/archive/people"))).toEqual([404, { error: "no module orchard answers here" }]);
      expect(await json(await fetch("/pages/orchard/api/live"))).toEqual([404, { error: "no module orchard answers here" }]);
      expect(await json(await fetch("/pages/garden/api/archive/people"))).toEqual([200, { people: "garden" }]);
      expect(await json(await fetch("/pages/garden/api/live"))).toEqual([200, { live: "garden" }]);
    } finally {
      vi.unstubAllEnvs();
      vi.resetModules();
    }
  });
});

describe("a module page held by the demo", () => {
  const files = new Map<string, Response>();
  const json = async (response: Response) => [response.status, await response.json()];
  let settingsAsked = 0;
  beforeEach(() => {
    files.clear();
    settingsAsked = 0;
    vi.stubGlobal("location", new URL("http://demo.invalid/"));
    vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
      const url = new URL(input instanceof Request ? input.url : String(input), "http://demo.invalid");
      if (url.pathname === `${DEMO_DATA}/${answerFile("GET /api/settings")}` && settingsAsked++ === 0) throw new TypeError("the network went away");
      return files.get(url.pathname)?.clone() ?? new Response("<!doctype html>", { status: 404, headers: { "content-type": "text/html" } });
    });
    vi.stubGlobal("localStorage", { getItem: (key: string) => (key === "life-archive:demo-modules" ? JSON.stringify({ apiary: false }) : null), setItem: () => {}, removeItem: () => {} });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it("is switched off by its module's id wherever its page's path puts it, and a settings read that failed is asked again", async () => {
    // As the demo's build tells its pages: their addresses at the site's root (viewer/wire.ts's VIEWER_BASE).
    vi.stubEnv("LIFE_ARCHIVE_BASE", "");
    vi.stubEnv("LIFE_ARCHIVE_DEMO_API", JSON.stringify({ "/pages/bees/api/": "apiary" }));
    vi.resetModules();
    const demo = await import("./demo.ts");
    files.set(`${DEMO_DATA}/${answerFile("GET /api/settings")}`, Response.json({ status: 200, body: { modules: { apiary: true } } }));
    files.set(`${DEMO_DATA}/${answerFile("GET /pages/bees/api/hives")}`, Response.json({ status: 200, body: { hives: 3 } }));
    demo.installDemoBackend(() => [], async () => { throw new Error("no database is opened"); });
    await expect(fetch("/pages/bees/api/hives")).rejects.toThrow("the network went away");
    expect(await json(await fetch("/pages/bees/api/hives"))).toEqual([404, { error: "no module apiary answers here" }]);
  });
});

describe("the page's SQLite", () => {
  it("binds, returns and calls as node:sqlite does for the server's code", async () => {
    const SQL = await initSqlJs();
    const db = new DemoDatabase(new SQL.Database()).sync;
    db.exec("CREATE TABLE t (id INTEGER, name TEXT); INSERT INTO t VALUES (1, 'a'), (2, 'b'), (3, NULL)");
    db.function("twice", { deterministic: true }, (n) => Number(n) * 2);
    expect(db.prepare("SELECT id, twice(id) AS t FROM t WHERE id > ? ORDER BY id").all(1)).toEqual([{ id: 2, t: 4 }, { id: 3, t: 6 }]);
    expect(db.prepare("SELECT name FROM t WHERE id = :id").get({ id: 2 })).toEqual({ name: "b" });
    expect(db.prepare("SELECT name FROM t WHERE id = ?").get(9)).toBeUndefined();
    const arrays = db.prepare("SELECT id, name FROM t ORDER BY id");
    arrays.setReturnArrays(true);
    expect(arrays.all()).toEqual([[1, "a"], [2, "b"], [3, null]]);
    expect(db.prepare("SELECT '[4,5]' ->> 1 AS v").get()).toEqual({ v: 5 });
  });
});
