// What the static demo keeps of the archive's server (docs/demo.md): the server itself, run over a made-up folder (the
// testing data) on a spare port of this machine, and asked every question the demo's pages can ask of a route whose
// questions can all be asked beforehand; each answer kept as it gave it, by its question (sdk/demo.ts's answerKey and
// answerFile), and each file it answers (a map's tile, a kept image) at its own path. Each is kept at its address on
// the demo's site, not the server's (address.ts's demoAddress: /api/settings for /life-archive/api/settings), and so is
// every address an answer gives (a model's file, at /api/m/inventory/models/...). The core's own routes are asked
// here; each module's by its module.ts's `demo` (sdk/server.ts's DemoRecorder). What the pages ask whose questions are
// open (the Events tables' filters, a chat's pages) is answered in the page instead (sdk/demo.ts's live routes).
//
// The server is given nothing of this machine's but the folder (../madeUpServer.ts: a bare environment and no
// .env.local), so no key, host or address of the machine the demo is built on can reach an answer it keeps.

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Data, Effect } from "effect";
import { answerKey, type RecordedAnswer } from "../../sdk/demo.ts";
import { demoAddress } from "./address.ts";
import type { DemoRecorder } from "../../sdk/server.ts";
import { REPO } from "../../server/dataHome.ts";
import { installedModules, FIRST_PARTY_ONLY, type Modules } from "../../server/modules/loader.ts";
import { SETTINGS_FILE, type Settings } from "../../server/settings.ts";
import type { PageChoice } from "../../src/pages.ts";
import { SOURCES_API } from "../../viewer/sourcesWire.ts";
import { MODULE_LIST_API } from "../../viewer/modulesWire.ts";
import { KINDS_API, SETTINGS_API } from "../../viewer/wire.ts";
import { madeUpServer } from "../madeUpServer.ts";

export class RecordFailed extends Data.TaggedError("RecordFailed")<{ readonly message: string }> {}

/** What the server answered, as the demo keeps it: each JSON answer by its question, and each file by its path. */
export interface Recorded {
  answers: Map<string, RecordedAnswer>;
  files: Map<string, Uint8Array>;
}

/** How many questions are asked of the server at once. */
const AT_ONCE = 12;

/** The pages a demo shows when --modules does not name them: the ready ones, or every one; the base alone is --modules none. */
export const DEMO_PAGES = ["ready", "all"] as const satisfies readonly PageChoice[];
export type DemoPages = (typeof DEMO_PAGES)[number];

/** The page switches the demo's server runs with: those a settings.json can name (settings.ts). */
type PageSwitches = Pick<Settings, "pages" | "modules">;

/**
 * Sets the made-up folder's page switches for the demo (src/pages.ts): the testing data's settings say every page, and
 * the demo shows the base and every module marked ready (what a new archive could add; a new archive itself is the
 * base alone), unless `pages` asks for every page (build.ts's --pages all); `on` switches modules on by name whatever their mark (each whose real store a build holds); and
 * `exact`, when given (exactSwitches: build.ts's --modules), replaces every module's switch, so exactly the modules it
 * switches on are, whatever their marks and `pages`. The server, run over it, then says the rest are off, and the
 * console leaves them out as any archive's does. Its switches, as the server reads them.
 */
export function asFreshInstall(folder: string, pages: DemoPages = "all", on: readonly string[] = [], exact?: Readonly<Record<string, boolean>>): PageSwitches {
  const file = join(folder, SETTINGS_FILE);
  const written = (existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {}) as Partial<PageSwitches>;
  const modules = { ...(exact ?? written.modules), ...Object.fromEntries(on.map((id) => [id, true])) };
  writeFileSync(file, `${JSON.stringify({ ...written, pages, modules }, null, 2)}\n`);
  return { pages, modules };
}

/** The modules a demo can hold, by id: the first-party ones in the checkout's own modules/ (never a private one, nor one kept beside the checkout: FIRST_PARTY_ONLY). */
export const demoModuleIds = (root = REPO): string[] => installedModules(root, { [FIRST_PARTY_ONLY]: "1" }).map((module) => module.id);

/** Of those, the base's (src/pages.ts's "base" mark: the Logbook), which every demo holds, as every archive does. */
export const demoBaseIds = (root = REPO): string[] =>
  installedModules(root, { [FIRST_PARTY_ONLY]: "1" }).flatMap((module) => ("mark" in module && module.mark === "base" ? [module.id] : []));

/**
 * settings.json's `modules` for a demo of the base and exactly the modules `only` (build.ts's --modules): each of
 * `installed` (demoModuleIds) but the base's (`base`, demoBaseIds) switched on when named and off when not, so its mark
 * decides nothing; the base's are left to their mark, on, so a module's demo is the base with that module. Throws on a
 * name that is not one of `installed`, saying which are.
 */
export function exactSwitches(only: readonly string[], installed: readonly string[], base: readonly string[] = []): Record<string, boolean> {
  const unknown = only.filter((id) => !installed.includes(id));
  if (unknown.length > 0) throw new Error(`no module ${unknown.map((id) => `"${id}"`).join(", ")} in this repository: a demo can hold ${installed.join(", ")}, or a private module installed here (built in a checkout of its own)`);
  return Object.fromEntries(installed.filter((id) => !base.includes(id)).map((id) => [id, only.includes(id)]));
}

/**
 * How the recorder asks: as the archive's own page does, so a route that answers the archive's own pages alone (a
 * picture's, which asks a browser's own word, Sec-Fetch-Site, that its page is this server's) answers it as it would
 * the page the demo stands for.
 */
const AS_OWN_PAGE = { headers: { "sec-fetch-site": "same-origin" } } as const;

/** The server's answer to `url`; throws when it is the server's own failure (a 5xx), which no demo keeps as an answer. */
async function answered(url: URL): Promise<Response> {
  const response = await fetch(url, AS_OWN_PAGE);
  if (response.status >= 500) throw new Error(`GET ${url.pathname}${url.search} answered ${response.status}: ${(await response.text()).slice(0, 300)}`);
  return response;
}

/**
 * `answer` (a JSON answer of the server's) as the demo keeps it: each string that is an address of the archive's
 * server, the whole string, at its address on the demo's site (demoAddress); everything else as it was.
 */
export function withDemoAddresses(answer: unknown): unknown {
  if (typeof answer === "string") return demoAddress(answer);
  if (Array.isArray(answer)) return answer.map(withDemoAddresses);
  if (answer !== null && typeof answer === "object") return Object.fromEntries(Object.entries(answer).map(([key, value]) => [key, withDemoAddresses(value)]));
  return answer;
}

/** A question of the server's at `url` as the demo's page asks it, on its site (demoAddress). */
const onDemoSite = (url: URL): URL => new URL(`${demoAddress(url.pathname)}${url.search}`, url);

/**
 * The recorder over the server at `base`: each question asked at most AT_ONCE at a time, each answer kept at its
 * address on the demo's site, its addresses those of the demo's site too; what it hands back is the server's own, as it
 * answered, for a module's recorder to ask its next questions by.
 */
export function recorderAt(base: string, folder: string, network: boolean, recorded: Recorded): DemoRecorder {
  let running = 0;
  const waiting: Array<() => void> = [];
  const inTurn = async <T>(work: () => Promise<T>): Promise<T> => {
    if (running >= AT_ONCE) await new Promise<void>((go) => waiting.push(go));
    running++;
    try {
      return await work();
    } finally {
      running--;
      waiting.shift()?.();
    }
  };
  return {
    folder,
    network,
    json: <T>(path: string) =>
      inTurn(async () => {
        const url = new URL(path, base);
        const response = await answered(url);
        const text = await response.text();
        let body: unknown;
        try {
          body = JSON.parse(text);
        } catch {
          throw new Error(`GET ${path} answered ${response.status} with no JSON`);
        }
        recorded.answers.set(answerKey("GET", onDemoSite(url)), { status: response.status, body: withDemoAddresses(body) });
        return body as T;
      }),
    file: (path) =>
      inTurn(async () => {
        const url = new URL(path, base);
        const response = await answered(url);
        if (response.status !== 200) return false;
        recorded.files.set(decodeURIComponent(onDemoSite(url).pathname), new Uint8Array(await response.arrayBuffer()));
        return true;
      }),
  };
}

/**
 * The core's own routes, as the console asks them: its settings, tables and sources (an LLM session's pages are the AI
 * usage module's to keep). With no console (a module's own site, build.ts's --no-console), the settings alone, which
 * every demo page's backend reads for its switches (sdk/demo.ts).
 */
async function recordCore(recorder: DemoRecorder, withConsole: boolean): Promise<void> {
  // The Modules page's answer too: the page is the core's, in the demo's menu as in any console, and the shell reads it for its mark.
  await Promise.all([recorder.json(SETTINGS_API), ...(withConsole ? [recorder.json(KINDS_API), recorder.json(SOURCES_API), recorder.json(MODULE_LIST_API)] : [])]);
}

/**
 * Runs the archive's server over the made-up folder `folder`, whose settings already say which modules are on
 * (asFreshInstall), and records what the demo keeps of it (see the top), the modules' parts by their `demo`: those of
 * `modules`, the modules the server loads over those settings (the build loads them once, with the same switches).
 * `home` (an empty folder) is its HOME, so nothing of this machine's own (its jobs' schedules) is asked; `network` lets
 * a module fetch open data first (a map's tiles, by its `demo.record`); `withConsole` false (a module's own site) keeps
 * of the core's routes only what a page of its own reads (recordCore).
 */
export const recordDemo = (
  folder: string,
  { home, network, log, modules, withConsole }: { home: string; network: boolean; log: (line: string) => void; modules: Modules; withConsole: boolean },
): Effect.Effect<Recorded, RecordFailed> =>
  Effect.scoped(
    Effect.gen(function* () {
      const { base, output } = yield* madeUpServer(folder, home).pipe(Effect.mapError((error) => new RecordFailed({ message: error.message })));
      log(`The archive's server is up over the made-up folder, at ${base}; asking it what the demo keeps.`);
      const recorded: Recorded = { answers: new Map(), files: new Map() };
      const recorder = recorderAt(base, folder, network, recorded);
      // The modules the server loaded (the first-party ones here): one that is off (unfinished, or not among --modules) keeps nothing.
      yield* Effect.tryPromise({
        try: async () => {
          await recordCore(recorder, withConsole);
          for (const module of modules.on) await module.definition.demo?.record(recorder);
        },
        catch: (error) => new RecordFailed({ message: `${(error as Error).message}\n${output().slice(-2000)}` }),
      });
      log(`Kept ${recorded.answers.size} answers and ${recorded.files.size} files.`);
      return recorded;
    }),
  );
