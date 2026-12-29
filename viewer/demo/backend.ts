// The console's half of the static demo's backend (sdk/demo.ts; docs/demo.md): the routes it answers live in the page
// with the server's own code over the made-up databases the build copied (the calendar and each module's), where the
// questions are open:
//
//   the Events tables and calendar   server/viewer/http.ts's viewerAnswers, over every module's tables (each module's
//                                    demo.ts, from the page's list of modules), with their owners, and the calendar leaving out the
//                                    modules switched off, as the server does
//   the settings, the tables' list,  the server's recorded answers, as a server with the modules the visitor has on
//   the sources and the Modules page would give them (switches.ts): the build records them with every module the demo
//                                    holds on, and a module switched off is taken out of each
//
// and each module's own live routes (friend map's chat a Messages row opens, the Inspirations page's reads, an LLM
// session's pages the AI usage module answers from the pages the server recorded). Everything else is a recorded
// answer: the server recorded them as a fresh install's with the modules the demo holds on (src/pages.ts;
// tools/demo/record.ts). A module the visitor switched off answers nothing, live or recorded, as the server answers a
// module switched off (server/modules/loader.ts): 404.

/// <reference path="../moduleList.d.ts" />
import { demos } from "virtual:life-archive/module-demos";
import type { EventOwner } from "../../server/calendar/owners.ts";
import { NotFoundError } from "../../server/errors.ts";
import { viewerReads } from "../../server/viewer/connection.ts";
import { viewerAnswers } from "../../server/viewer/http.ts";
import type { Reads } from "../../server/viewer/tab.ts";
import type { DemoContext, LiveRoute, ModuleDemo } from "../../sdk/demo.ts";
import { MODULE_LIST_API, type ModulesAnswer } from "../modulesWire.ts";
import { SOURCES_API, type SourcesAnswer } from "../sourcesWire.ts";
import { API_BASE, CALENDAR_DAYS_API, KINDS_API, MODULES_API, SETTINGS_API, type KindsAnswer, type PageSettings } from "../wire.ts";
import { heldIn, keepSwitches, onNow, switchedKinds, switchedModules, switchedSettings, switchedSources, switchesOf } from "./switches.ts";

/** The made-up folder's own database, as the build copies it: the calendar (the modules' are each module's). */
export const CALENDAR_DATABASE = "calendar.sqlite";

/** Each installed module's half of the demo, by id: the page's list of modules, made from the server's own as the page is compiled (server/moduleList.ts's MODULE_DEMOS). */
export const MODULE_DEMOS: ReadonlyMap<string, ModuleDemo> = new Map(Object.entries(demos));

/** The modules the demo holds, which of them are on now (switches.ts), and the settings a server with those on would answer. */
interface Switched {
  readonly held: readonly string[];
  readonly on: ReadonlySet<string>;
  readonly settings: PageSettings;
}

/** The demo's switches as the page opened, worked out once: the console reads which modules are on as it opens, and a tick reloads it. */
function switchedOf(context: DemoContext): () => Promise<Switched> {
  let switched: Promise<Switched> | null = null;
  const work = async (): Promise<Switched> => {
    const recorded = await context.recorded(SETTINGS_API);
    if (!recorded) throw new Error("the demo has no recorded settings, so which modules it holds is not known");
    const settings = recorded.body as PageSettings;
    const held = heldIn(settings);
    const on = onNow(held);
    keepSwitches(switchesOf(settings, on));
    return { held, on, settings: switchedSettings(settings, on) };
  };
  return () => (switched ??= work());
}

/** The modules off in the demo, by id: those its settings, as switched, do not say are on (viewer/wire.ts's PageSettings), as the server's Reads' `off`. */
function offIn({ settings: { modules } }: Switched): Set<string> {
  return new Set([...MODULE_DEMOS.keys(), ...Object.keys(modules)].filter((id) => modules[id] !== true));
}

/** A recorded answer of `path`, as `change` makes it a server's with the modules on now: the recorded one where it is no 200 (passed on as recorded). */
function switchedAnswer<T>(context: DemoContext, switched: () => Promise<Switched>, path: string, change: (recorded: T, now: Switched) => T): LiveRoute {
  return {
    matches: (url) => url.pathname === path,
    answer: async () => {
      const recorded = await context.recorded(path);
      if (!recorded || recorded.status !== 200) return undefined;
      return change(recorded.body as T, await switched());
    },
  };
}

/** The viewer's reads over the made-up databases, made once: tab.ts's Reads, as server/viewer/connection.ts opens them. */
function readsOf(context: DemoContext, switched: () => Promise<Switched>): () => Promise<Reads> {
  let reads: Promise<Reads> | null = null;
  const open = async (): Promise<Reads> => {
    const calendar = viewerReads((await context.database(CALENDAR_DATABASE)).sync);
    const modules = new Map<string, import("node:sqlite").DatabaseSync>();
    const owners = new Map<string, EventOwner>();
    for (const [id, demo] of MODULE_DEMOS) {
      // Every module's the demo holds, on or off (the visitor's switches only leave rows out): one that fails fails every
      // read of the calendar and the tables, whichever module is on, and the page says only why, so the module is named.
      const named = async <T>(what: string, make: () => Promise<T>): Promise<T> => {
        try {
          return await make();
        } catch (error) {
          throw new Error(`the ${id} module's demo could not make its ${what}: ${error instanceof Error ? error.message : String(error)}`, { cause: error });
        }
      };
      const { tablesRead, owner } = demo;
      if (tablesRead) modules.set(id, viewerReads(await named("tables' connection", () => tablesRead(context))));
      if (owner) owners.set(id, await named("calendar rows", () => owner(context)));
    }
    return { calendar, modules, owners, off: offIn(await switched()) };
  };
  return () => (reads ??= open());
}

/** The module a path under MODULES_API names (/life-archive/api/m/rituals/dashboard is "rituals"), else null. */
const moduleOfPath = (pathname: string): string | null => (pathname.startsWith(`${MODULES_API}/`) ? pathname.slice(MODULES_API.length + 1).split("/")[0]! : null);

/**
 * The modules' own routes: each module's live routes (its demo.ts's), and every question under a module's MODULES_API
 * path, which the recorded answers hold, answered only while the visitor has the module on; one held and switched off
 * is answered 404, as the server answers it, live or recorded.
 */
function moduleRoutes(switched: () => Promise<Switched>): LiveRoute {
  const own = [...MODULE_DEMOS].flatMap(([id, demo]) => (demo.routes ?? []).map((route) => ({ id, route })));
  return {
    matches: (url) => moduleOfPath(url.pathname) !== null || own.some(({ route }) => route.matches(url)),
    answer: async (url, context) => {
      const first = own.find(({ route }) => route.matches(url));
      const { held, on } = await switched();
      for (const id of [moduleOfPath(url.pathname), first?.id]) {
        if (id && held.includes(id) && !on.has(id)) throw new NotFoundError(`no module ${id} answers here`);
      }
      return first?.route.answer(url, context);
    },
  };
}

/** Every table's route (rows, volume, facets, a row). */
const TABLE_ROUTE = /^\/[a-z-]+\/(rows|volume|facets|row)$/;

/** The console's live routes over `context`'s databases. */
export function consoleRoutes(context: DemoContext): LiveRoute[] {
  const switched = switchedOf(context);
  const reads = readsOf(context, switched);
  const answer = viewerAnswers([...MODULE_DEMOS.values()].flatMap((demo) => demo.tabs ?? []));
  return [
    switchedAnswer<PageSettings>(context, switched, SETTINGS_API, (_recorded, { settings }) => settings),
    switchedAnswer<KindsAnswer>(context, switched, KINDS_API, (recorded, { on, held }) => switchedKinds(recorded, on, held)),
    switchedAnswer<SourcesAnswer>(context, switched, SOURCES_API, (recorded, { on, held }) => switchedSources(recorded, on, held)),
    switchedAnswer<ModulesAnswer>(context, switched, MODULE_LIST_API, (recorded, { on, held }) => switchedModules(recorded, on, held)),
    {
      matches: (url) => url.pathname === CALENDAR_DAYS_API || TABLE_ROUTE.test(url.pathname.slice(API_BASE.length)),
      answer: async (url) => answer(await reads(), url),
    },
    moduleRoutes(switched),
  ];
}
