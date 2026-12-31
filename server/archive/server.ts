// The archive's server's door (server/main.ts): the viewer's routes (/life-archive/..., server/viewer/) and, among them,
// the modules' (/life-archive/api/m/<module>/..., server/modules/loader.ts; the Medical record page's results are the health
// module's, the Fitness page's activities and the maps it draws routes on the exercise module's, the Habits page's Daily and
// Weekly tabs' the rituals module's, friend map's contract and tables friend map's), the paths a module mounts its route
// at besides (sdk/server.ts's `mounts`: friend map's contract at /api/archive, which friend-map's page speaks, its
// page's own API under /life-archive/pages/friend-map/api, the chats a Messages row's drawer opens, the Inspirations page's at
// /life-archive/api/inspirations, where it was while it was the core's, and the AI usage module's usage answer and the
// agents' conversations a drawer opens, /life-archive/api/usage and /life-archive/api/content/llm/..., where they were
// while they were the core's), the pages a module serves in a frame (sdk/server.ts's `page`: friend-map's at
// /life-archive/pages/friend-map/, which comes before the viewer's), the Events page's Sources tab's
// (/life-archive/api/sources, server/sources/http.ts), the Modules page's (/life-archive/api/modules,
// server/viewer/pageSettings.ts's moduleListRoute, answered whether or not the archive opened), the archive's copy of the rail's order
// (/life-archive/api/rail-order, server/viewer/railOrder.ts), the tables' edits (/life-archive/api/edits,
// server/edits/http.ts), a waiting stop's page (/life-archive/stop/<its link's token>, stop.ts), the agents' MCP door
// (/life-archive/mcp, server/mcp/http.ts) and the console's page at its own addresses (/life-archive/ and a step below it, each of its pages: consoleAnswers), and nothing else, to Host names it
// admits.
//
// In this order: the core's own routes first (CORE_ROUTES, a table the dispatch walks), then the modules' mounts, the
// longest first, then their pages (each one step under /life-archive/pages/), then the ground the core shares with them
// (the viewer's read API under /life-archive/api/, the console's pages, and Vite's files under /life-archive/, which the
// modules' pages and mounts sit among). An address whose first step is a word that is neither a page of the console's
// nor one of Vite's folders (an old one, /life-archive/dev/events or /life-archive/main) is 404, never a page: Vite
// would otherwise answer /life-archive/main with viewer/main.tsx, finding a file by its name alone. Any other address
// under /life-archive/ is Vite's to answer, a file or 404. So no module can answer at the core's own addresses,
// whatever it declares: the core's settings, its MCP door, its edits and the rest are the core's before any module is asked. The core's addresses (CORE_ROUTES and
// CORE_TREES, the ones it answers on the shared ground) are reserved too: server/modules/claims.ts reads them, and
// refuses a module that mounts at, over or under one.

import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { guardHosts } from "../allowedHosts.ts";
import { sendJson, type ApiHandler } from "../jsonApi.ts";
import { MCP_PATH } from "../mcp/http.ts";
import { CONSOLE_PATH, isSlug } from "../../viewer/console/address.ts";
import { CORE_PAGES } from "../../viewer/console/corePages.ts";
import { EDITS_API } from "../../viewer/editWire.ts";
import { STOP_PATH } from "../../viewer/stopWire.ts";
import { MODULE_LIST_API } from "../../viewer/modulesWire.ts";
import { SOURCES_API } from "../../viewer/sourcesWire.ts";
import { RAIL_ORDER_API } from "../../viewer/railWire.ts";
import { API_BASE, CALENDAR_DAYS_API, KINDS_API, MODULE_PAGES, MODULES_API, SETTINGS_API, VIEWER_BASE, VITE_TREES } from "../../viewer/wire.ts";

/**
 * The viewer: its read API (server/viewer/http.ts), its page (Vite's middlewares, whose base is VIEWER_BASE) and the
 * modules' routes, answered under MODULES_API beside the read API (server/modules/loader.ts's moduleRoutes).
 */
/** A module's route at a path outside MODULES_API (sdk/server.ts's `mounts`): each request under `path` goes to `handler` whole. */
export interface Mount {
  readonly path: string;
  readonly handler: ApiHandler;
}

/** A page a module serves (sdk/server.ts's `page`), at `path` and under it, its API among the mounts. */
export interface ModulePage {
  readonly path: string;
  readonly page: (req: IncomingMessage, res: ServerResponse) => void;
}

export interface ViewerHandlers {
  api: ApiHandler;
  page: (req: IncomingMessage, res: ServerResponse) => void;
  /** The modules' routes (server/modules/loader.ts), under MODULES_API: each module's at MODULES_API/<id> and under it. */
  modules?: ApiHandler;
  /** The Events page's Sources tab: how each connector syncs (server/sources/http.ts), at SOURCES_API. */
  sources?: ApiHandler;
  /** The archive's copy of the rail's order (server/viewer/railOrder.ts), at RAIL_ORDER_API. */
  railOrder?: ApiHandler;
  /** What the page is told of its archive as it opens (server/viewer/pageSettings.ts), at SETTINGS_API, whether the archive opened or not. */
  settings?: ApiHandler;
  /** Every installed module as the server left it and as it is on disk now (server/viewer/pageSettings.ts's moduleListRoute), at MODULE_LIST_API, whether the archive opened or not. */
  moduleList?: ApiHandler;
  /** The tables' edits (server/edits/http.ts), at EDITS_API and under it. */
  edits?: ApiHandler;
  /** The modules' routes at their mounts (sdk/server.ts's `mounts`), the longest path first. */
  mounts?: readonly Mount[];
  /** The modules' pages (sdk/server.ts's `page`). */
  pages?: readonly ModulePage[];
  /** A stop of the export browser's that waits for its owner (server/archive/stop.ts), below STOP_PATH. */
  stop?: ApiHandler;
  /** The agents' MCP door (server/mcp/http.ts), at MCP_PATH. */
  mcp?: ApiHandler;
  /**
   * The keys of the console's pages beside the core's (CORE_PAGES): each installed module's, as its manifest names them
   * (its package.json's `lifeArchive.pages`), whose addresses the console's page answers (consoleAnswers).
   */
  consolePages?: readonly string[];
}

/** Whether `path` is `at` or under it. */
const under = (path: string, at: string) => path === at || path.startsWith(`${at}/`);

/** The core's own handlers, each answering one of its routes (CORE_ROUTES). */
type CoreHandler = "settings" | "mcp" | "modules" | "moduleList" | "sources" | "railOrder" | "edits" | "stop";

/**
 * One of the core's own routes: its address, what of it it answers (the address `itself` alone, its `tree`, the address
 * and everything under it, or only what is `below` it), and which of ViewerHandlers answers it.
 */
export interface CoreRoute {
  readonly path: string;
  readonly answers: "itself" | "tree" | "below";
  readonly handler: CoreHandler;
}

/**
 * The core's own routes, which the dispatch tries before any module's mount or page, in this order. Each is reserved
 * whole, as a tree, whatever it answers (server/modules/claims.ts): a module may not mount at one, over one or under one.
 */
export const CORE_ROUTES: readonly CoreRoute[] = [
  { path: SETTINGS_API, answers: "itself", handler: "settings" },
  { path: MCP_PATH, answers: "itself", handler: "mcp" },
  { path: MODULES_API, answers: "below", handler: "modules" },
  { path: MODULE_LIST_API, answers: "itself", handler: "moduleList" },
  { path: SOURCES_API, answers: "itself", handler: "sources" },
  { path: RAIL_ORDER_API, answers: "itself", handler: "railOrder" },
  { path: EDITS_API, answers: "tree", handler: "edits" },
  { path: STOP_PATH, answers: "below", handler: "stop" },
];

/**
 * The core's addresses on the ground it shares with the modules, each a tree no module may take: the viewer's read API's
 * own beside the tables (its list of tables, /life-archive/api/kinds, and the calendar's days, server/viewer/http.ts),
 * and Vite's own (VITE_TREES). The console's own pages are held as pages (CORE_PAGES; server/modules/claims.ts holds a
 * page's address with it).
 */
export const CORE_TREES: readonly string[] = [...new Set([KINDS_API, CALENDAR_DAYS_API, ...VITE_TREES.map((tree) => `${VIEWER_BASE}/${tree}`)])];

/**
 * Whether the console's page answers `path`: the console itself (CONSOLE_PATH/), or an address of one of its pages, a
 * step below it, by its key (the core's, viewer/console/corePages.ts, and the modules', `pages`), and any address
 * under that (a view's).
 */
export function consoleAnswers(path: string, pages: readonly string[]): boolean {
  if (path === `${CONSOLE_PATH}/`) return true;
  if (!path.startsWith(`${CONSOLE_PATH}/`)) return false;
  const [key = ""] = path.slice(CONSOLE_PATH.length + 1).split("/");
  return CORE_PAGES.includes(key) || pages.includes(key);
}

/** Whether the core's route `route` answers `path`. */
const answers = (route: CoreRoute, path: string): boolean =>
  route.answers === "itself" ? path === route.path : route.answers === "tree" ? under(path, route.path) : path.startsWith(`${route.path}/`);

/**
 * How long a connection may be silent before the system asks its peer whether it is still there (TCP keep-alive), so
 * a client gone without a word (a phone off the tailnet) is let go of. It stands in for Node's own keep-alive timeout,
 * which this server turns off: that closes a connection idle 6 s (5 s and its 1 s buffer) by a timer, and when the
 * event loop is held up past it with a request already waiting on that connection (the Mac busy: a model loading, a
 * big import), the timer runs before the request is read, so the connection is reset under it and the client sees
 * ECONNRESET for a call it made in good time (an agent's MCP call, 1 December 2026). A client keeps its own idle
 * connections only as long as it likes and closes them itself, which never races its own requests.
 */
export const KEEP_ALIVE_PROBE_MS = 60_000;

/**
 * A server answering the viewer's routes at VIEWER_BASE (the root and VIEWER_BASE itself sent on to VIEWER_BASE/), the
 * console's page at its addresses (consoleAnswers), the modules' mounts and pages: 404 for any other path, and 403 for a Host not localhost or in `hosts` (allowedHosts.ts).
 * The core's own routes are tried first; one this server was given no handler for (a test's) goes on to the shared
 * ground, never to a module.
 */
export function archiveServer({ hosts, viewer }: { hosts: readonly string[]; viewer: ViewerHandlers }): Server {
  const mounts = [...(viewer.mounts ?? [])].sort((a, b) => b.path.length - a.path.length);
  const server = createServer({ keepAlive: true, keepAliveInitialDelay: KEEP_ALIVE_PROBE_MS }, (req, res) => {
    const path = new URL(req.url ?? "/", "http://localhost").pathname;
    const core = CORE_ROUTES.find((route) => answers(route, path));
    const coreHandler = core && viewer[core.handler];
    if (coreHandler) return void coreHandler(req, res);
    if (!core) {
      const mount = mounts.find((m) => under(path, m.path));
      if (mount) return void mount.handler(req, res);
      for (const page of viewer.pages ?? []) {
        if (path === page.path) return void res.writeHead(302, { location: `${page.path}/${new URL(req.url ?? "/", "http://localhost").search}` }).end();
        if (under(path, page.path)) return page.page(req, res);
      }
    }
    if (path.startsWith(`${API_BASE}/`)) return void viewer.api(req, res);
    if (path === "/" || path === VIEWER_BASE) return void res.writeHead(302, { location: `${VIEWER_BASE}/` }).end();
    // The console's page, whichever of its addresses: its html, which reads the place from the address (Vite's appType
    // is "mpa", so no other address gets it).
    if (consoleAnswers(path, viewer.consolePages ?? [])) {
      req.url = `${VIEWER_BASE}/${new URL(req.url ?? "/", "http://localhost").search}`;
      return viewer.page(req, res);
    }
    if (path.startsWith(`${VIEWER_BASE}/`)) {
      const [first = ""] = path.slice(VIEWER_BASE.length + 1).split("/");
      if (!isSlug(first) || VITE_TREES.includes(first)) return viewer.page(req, res);
      return void sendJson(res, 404, { error: `${path} is no page of the archive's: the console's pages are each a step under ${CONSOLE_PATH}/ by their keys, and a module's own page a step under ${MODULE_PAGES}/` });
    }
    sendJson(res, 404, { error: `the archive's server answers only ${VIEWER_BASE}/ and the modules' paths (${[...mounts.map((m) => m.path), ...(viewer.pages ?? []).map((p) => p.path)].join(", ") || "none"})` });
  });
  // An idle connection is the client's to close, never the server's (KEEP_ALIVE_PROBE_MS says why).
  server.keepAliveTimeout = 0;
  guardHosts(server, hosts);
  return server;
}
