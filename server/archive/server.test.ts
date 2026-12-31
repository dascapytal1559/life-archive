// The archive's server's door (server.ts), with a stand-in for the archive's routes: only /api/archive/, only to Host
// names it admits; the order it tries its handlers in, the core's own routes before any module's mount; and a module's
// page and its API under the archive's own path, on the made-up garden's addresses.

import { once } from "node:events";
import { readdirSync } from "node:fs";
import { mkdir, mkdtemp, rm, symlink } from "node:fs/promises";
import { request, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sendJson } from "../jsonApi.ts";
import { archiveServer, CORE_ROUTES, CORE_TREES, type ViewerHandlers } from "./server.ts";
import { VITE_TREES } from "../../viewer/wire.ts";

let root: string;
let server: Server;
let port: number;

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "life-archive-server-"));
  await mkdir(join(root, "archive"));
  await symlink(join(root, "archive"), join(root, "linked"));
  server = archiveServer({ hosts: ["mac.tailnet.example"], viewer: { api: async (req, res) => sendJson(res, 200, { url: req.url }), page: (req, res) => sendJson(res, 200, { page: req.url }), mounts: [{ path: "/api/archive", handler: async (req, res) => sendJson(res, 200, { url: req.url }) }] } });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  port = (server.address() as AddressInfo).port;
});

afterAll(async () => {
  await new Promise((resolve) => server.close(resolve));
  await rm(root, { recursive: true, force: true });
});

/** GET `path` with these headers (Host localhost unless given): the status and the body. */
function get(path: string, headers: Record<string, string> = {}): Promise<{ status: number; body: string; location?: string }> {
  return new Promise((resolve, reject) => {
    const out = request({ host: "127.0.0.1", port, path, headers: { host: `localhost:${port}`, ...headers } }, (res) => {
      let body = "";
      res.on("data", (chunk) => (body += chunk));
      res.on("end", () => resolve({ status: res.statusCode!, body, ...(res.headers.location ? { location: res.headers.location } : {}) }));
    });
    out.on("error", reject);
    out.end();
  });
}


describe("the archive's server", () => {
  it("answers the archive's routes, and 404 for anything else", async () => {
    expect(await get("/api/archive/people?q=1")).toEqual({ status: 200, body: '{"url":"/api/archive/people?q=1"}' });
    // A mount answers its own path as well as everything under it (the Inspirations page asks /life-archive/api/inspirations itself).
    expect(await get("/api/archive")).toEqual({ status: 200, body: '{"url":"/api/archive"}' });
    expect((await get("/api/archived")).status).toBe(404);
    expect((await get("/")).status).toBe(302);
    expect((await get("/elsewhere")).status).toBe(404);
    expect((await get("/api/settings")).status).toBe(404);
  });

  it("answers localhost and the names it was given, and refuses any other Host", async () => {
    expect((await get("/api/archive/people", { host: "mac.tailnet.example" })).status).toBe(200);
    expect((await get("/api/archive/people", { host: "rebound.example" })).status).toBe(403);
  });

  it("leaves an idle connection open for its client to close, never timing it out under a request it has not read yet", async () => {
    expect(server.keepAliveTimeout).toBe(0);
    const headers = await new Promise<IncomingMessage["headers"]>((resolve, reject) => {
      const out = request({ host: "127.0.0.1", port, path: "/api/archive", headers: { host: `localhost:${port}`, connection: "keep-alive" } }, (res) => {
        res.resume();
        res.on("end", () => resolve(res.headers));
      });
      out.on("error", reject);
      out.end();
    });
    // Kept alive, with no deadline told to the client: a client that kept it past one would race the server's close.
    expect(headers.connection).toBe("keep-alive");
    expect(headers["keep-alive"]).toBeUndefined();
  });

  it("answers the console's page at its pages' addresses, its query kept, and hands every other address to Vite as it came", async () => {
    // The console's html, at its root and at each of its pages and their views: the core's own and the modules'.
    for (const path of ["/life-archive/", "/life-archive/events", "/life-archive/events/tables", "/life-archive/modules"]) {
      expect(await get(path), path).toEqual({ status: 200, body: '{"page":"/life-archive/"}' });
    }
    expect(await get("/life-archive/events/tables?table=calls&q=a%20b")).toEqual({ status: 200, body: '{"page":"/life-archive/?table=calls&q=a%20b"}' });
    // A word under the archive's path that is no page of the console's and none of Vite's folders is 404: the console's
    // former /life-archive/dev, the main preview's /life-archive/main (which Vite would answer with viewer/main.tsx).
    for (const path of ["/life-archive/dev", "/life-archive/dev/events", "/life-archive/main", "/life-archive/eventsy", "/life-archive/pages"]) {
      expect((await get(path)).status, path).toBe(404);
    }
    // Anything else under it is Vite's as it came: its files by their paths, its folders (/life-archive/console/... is
    // viewer/console/, a 404 from Vite for no file there), and a name that is no word.
    for (const path of ["/life-archive/console/health", "/life-archive/console/Console.tsx", "/life-archive/main.tsx", "/life-archive/@vite/client", "/life-archive/__vite_ping"]) {
      expect(await get(path), path).toEqual({ status: 200, body: JSON.stringify({ page: path }) });
    }
  });
});

describe("the order of the dispatch", () => {
  // Every handler the server takes, each answering its own name, so what answers an address can be read off the answer.
  const named = (name: string) => async (_req: IncomingMessage, res: ServerResponse) => sendJson(res, 200, { by: name });
  const viewer = (mounts: readonly string[], pages: readonly string[] = [], consolePages: readonly string[] = []): ViewerHandlers => ({
    api: named("api"),
    page: (req, res) => sendJson(res, 200, { by: req.url === "/life-archive/" ? "console" : "page" }),
    modules: named("modules"),
    sources: named("sources"),
    railOrder: named("railOrder"),
    settings: named("settings"),
    edits: named("edits"),
    mcp: named("mcp"),
    stop: named("stop"),
    consolePages,
    mounts: mounts.map((path) => ({ path, handler: named(`mount ${path}`) })),
    pages: pages.map((path) => ({ path, page: (_req, res) => sendJson(res, 200, { by: `module page ${path}` }) })),
  });
  let servers: Server[] = [];
  afterAll(() => Promise.all(servers.map((s) => new Promise((resolve) => s.close(resolve)))));
  /** A server over `handlers`, and what answers each path asked of it: the handler's name, or the status and where it sends on. */
  async function answering(handlers: ViewerHandlers): Promise<(path: string) => Promise<string>> {
    const at = archiveServer({ hosts: [], viewer: handlers });
    servers = [...servers, at];
    at.listen(0, "127.0.0.1");
    await once(at, "listening");
    const base = `http://127.0.0.1:${(at.address() as AddressInfo).port}`;
    return async (path) => {
      const answer = await fetch(`${base}${path}`, { redirect: "manual" });
      if (answer.status === 302) return `302 ${answer.headers.get("location")}`;
      if (answer.status !== 200) return `${answer.status}`;
      return ((await answer.json()) as { by: string }).by;
    };
  }

  it("answers every address it answered before with the same handler, the modules' mounts and pages among them", async () => {
    const ask = await answering(viewer(["/api/archive", "/life-archive/api/content/notes", "/life-archive/pages/garden/api"], ["/life-archive/pages/garden"], ["garden"]));
    const expected: Record<string, string> = {
      "/life-archive/api/settings": "settings",
      "/life-archive/stop/made-up-token/state": "stop",
      "/life-archive/mcp": "mcp",
      "/life-archive/api/m/garden": "modules",
      "/life-archive/api/m/garden/waterings/3/note": "modules",
      "/life-archive/api/m": "api",
      "/life-archive/api/sources": "sources",
      "/life-archive/api/rail-order": "railOrder",
      "/life-archive/api/edits": "edits",
      "/life-archive/api/edits/locks": "edits",
      "/api/archive": "mount /api/archive",
      "/api/archive/people": "mount /api/archive",
      "/life-archive/api/content/notes/7": "mount /life-archive/api/content/notes",
      "/life-archive/pages/garden/api/people": "mount /life-archive/pages/garden/api",
      "/life-archive/pages/garden/spider": "module page /life-archive/pages/garden",
      "/life-archive/pages/garden": "302 /life-archive/pages/garden/",
      "/life-archive/api/kinds": "api",
      "/life-archive/api/calendar/days": "api",
      "/life-archive/api/garden/rows": "api",
      "/life-archive/api/settings/more": "api",
      "/life-archive/": "console",
      "/life-archive/events": "console",
      "/life-archive/modules": "console",
      "/life-archive/garden": "console",
      "/life-archive/garden/records": "console",
      "/life-archive/dev/garden": "404",
      "/life-archive/console/garden": "page",
      "/life-archive/pages": "404",
      "/life-archive/@fs/made-up/main.tsx": "page",
      "/life-archive/mcpx": "404",
      "/life-archive": "302 /life-archive/",
      "/": "302 /life-archive/",
      "/elsewhere": "404",
    };
    const answered: Record<string, string> = {};
    for (const path of Object.keys(expected)) answered[path] = await ask(path);
    expect(answered).toEqual(expected);
  });

  it("answers the core's own routes before any mount over them: a module never answers the settings, the agents' door or the read API", async () => {
    const ask = await answering(viewer(["/life-archive/api/settings", "/life-archive/mcp", "/life-archive/api"], ["/life-archive/api/sources"]));
    expect(await ask("/life-archive/api/settings")).toBe("settings");
    expect(await ask("/life-archive/mcp")).toBe("mcp");
    expect(await ask("/life-archive/api/sources")).toBe("sources");
    expect(await ask("/life-archive/api/m/garden")).toBe("modules");
    // What no core route answers is the mount's, as it mounted there: claims.ts refuses such a module before it is mounted.
    expect(await ask("/life-archive/api/kinds")).toBe("mount /life-archive/api");
  });

  it("never hands a core route it was given no handler for to a module: it goes on to the shared ground", async () => {
    const { settings: _, ...rest } = viewer(["/life-archive/api/settings"]);
    const ask = await answering(rest);
    expect(await ask("/life-archive/api/settings")).toBe("api");
  });

  it("knows each of the core's routes, and each folder Vite serves the page's code from, as the core's own", () => {
    expect(CORE_ROUTES.map((route) => route.handler).sort()).toEqual(["edits", "mcp", "moduleList", "modules", "railOrder", "settings", "sources", "stop"]);
    const folders = readdirSync(fileURLToPath(new URL("../../viewer/", import.meta.url)), { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name);
    for (const folder of folders) expect(VITE_TREES, `viewer/${folder}/ is served by Vite at /life-archive/${folder}/`).toContain(folder);
    for (const tree of VITE_TREES) expect(CORE_TREES).toContain(`/life-archive/${tree}`);
  });
});

describe("a module's page under the archive's own path", () => {
  // A module's, as a module declares one (sdk/server.ts's `page`), here the made-up garden's: the page at
  // /life-archive/pages/garden/ and its own API a mount under it, both ahead of the viewer's page, which answers the rest of
  // /life-archive/.
  let paged: Server;
  let pagedPort: number;

  beforeAll(async () => {
    paged = archiveServer({
      hosts: [],
      viewer: {
        api: async (req, res) => sendJson(res, 200, { api: req.url }),
        page: (req, res) => sendJson(res, 200, { page: req.url }),
        mounts: [{ path: "/life-archive/pages/garden/api", handler: async (req, res) => sendJson(res, 200, { mount: req.url }) }],
        pages: [{ path: "/life-archive/pages/garden", page: (req, res) => sendJson(res, 200, { modulePage: req.url }) }],
      },
    });
    paged.listen(0, "127.0.0.1");
    await once(paged, "listening");
    pagedPort = (paged.address() as AddressInfo).port;
  });

  afterAll(() => new Promise((resolve) => paged.close(resolve)));

  const ask = (path: string) => fetch(`http://127.0.0.1:${pagedPort}${path}`, { redirect: "manual" });

  it("serves the page and its API there, and nothing at /garden/ outside the archive's path", async () => {
    expect(await (await ask("/life-archive/pages/garden/spider")).json()).toEqual({ modulePage: "/life-archive/pages/garden/spider" });
    expect(await (await ask("/life-archive/pages/garden/api/archive/people")).json()).toEqual({ mount: "/life-archive/pages/garden/api/archive/people" });
    const bare = await ask("/life-archive/pages/garden?theme=dark");
    expect(bare.status).toBe(302);
    expect(bare.headers.get("location")).toBe("/life-archive/pages/garden/?theme=dark");
    for (const old of ["/garden", "/garden/", "/garden/spider", "/garden/api/archive/people"]) expect((await ask(old)).status, old).toBe(404);
  });
});
