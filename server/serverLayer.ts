// The archive's server as one Layer (docs/effect.md, "Services and Layers"): everything it opens or runs, each a
// scoped resource, built in the order the server starts and closed in the reverse order as it stops.
//
//   1. its settings: the archive's folder, where it answers, the Host names it admits (dataHome.ts), its owner's
//      (settings.ts, with the sections that moved written back into settings.json), whether it was asked
//      to start without modules (manager/coreOnly.ts), and the modules (modules/loader.ts: those settings.json leaves
//      on, loaded, their declared claims judged,
//      modules/claims.ts, and their databases opened, modules/store.ts; LoadedModules); a switch naming no installed
//      module is said so on stderr and switches nothing
//   2. the backups' prune (backups.ts), as it starts
//   3. the archive, open (OpenArchive; closed last but for the modules' databases, so its WAL is checkpointed and removed),
//      the modules' connectors registered with its host, each module's hooks called once as it opens (modules/compose.ts:
//      a module whose hook throws or answers what the core cannot take is broken whole, and the archive opens all the
//      same), and the running modules' rows in its calendar's rebuild
//   4. the modules running (RunningModules): those the archive composed (or, when it could not open, composed here with
//      what they are lent throwing its error), each one's services built in a scope of its own (modules/running.ts: one
//      that fails as it is built is broken whole, and the archive lets go of it), and the record of the start
//      (modules/record.ts), every installed module as the server left it, which the log's modules line is said from
//   5. the AI service (AiService: Codex, its process stopped)
//   6. the viewer's connections (ViewerDb), the calendar's rows answered for by the running modules' owners
//
// Nothing a module does as it starts stops the server: a module is running whole or broken whole, with the step it
// stopped at and why; one that loaded and then broke answers 503 at its own paths, saying why.
//   7. the HTTP server (archive/server.ts) and Vite in middleware mode for the viewer's page and the modules' own pages
//      (vite.ts, one Vite for all of them), then listening: the modules' routes among the viewer's (MODULES_API/<id>),
//      each with the services below, the tables' edits (edits/http.ts: each handed to its row's owner, the modules'
//      editors), and the agents' MCP door (mcp/http.ts: the core's tools and the modules', with the same services)
//   8. the work the running modules do while the server runs (ModuleWork: rituals' watch on its store, the folder
//      history's watchers, the inspirations' previews, AI tags, the photos' loads), and the re-file of each day whose
//      close moved through them (calendar/refile.ts), begun once the server answers, so
//      what a module's work starts can call back at its routes (the Photos app the photos' load opens); each a fiber
//      stopped as the server stops, before it stops listening and the AI service and the archive close; one that stops
//      before is said, and kept in the record
//   9. the live connectors and the live bridges' lock (Archive.startLive; stopped, and the lock let go)
//
// server/main.ts builds one ManagedRuntime from it, and disposing that runtime (on SIGINT or SIGTERM) closes them.
//
// A start without modules (the archive's folder holds core-only.json, manager/coreOnly.ts: the way back from a module
// that ends the process as it is imported, which no catch reaches) lists every installed module switched on as not loaded and
// imports none, and writes nothing of its own as it starts (the `pages` key an older settings.json is given once, by
// whatever process reads the settings first, pagesUpgrade.ts, is written before the note is read, as on any start):
// no switch or section written back, no backup pruned, no
// module's rows built into the calendar (none is on, so none is unbuilt; each is built at the next start that loads it
// if it has no mark), no module's database opened, so no migration. It still opens the core's database and the calendar (the core's own
// migrations, as any start runs them), serves the console and the agents' door, and runs no live connector and no AI
// service. The log, the console (PageSettings' coreOnly) and start_here say so.

import type { Server, ServerResponse } from "node:http";
import { join } from "node:path";
import { Clock, Context, Data, Deferred, Duration, Effect, Layer } from "effect";
import type { ViteDevServer } from "vite";
import { AiService, configuredAi } from "./ai.ts";
import { admittedHosts } from "./allowedHosts.ts";
import { pruneBackups } from "./archive/backups.ts";
import { importCheck } from "./archive/importRotation.ts";
import { REPOSITORY_PATH } from "./archive/nasBackup.ts";
import { OpenArchive } from "./archive/index.ts";
import { refileWork } from "./calendar/refile.ts";
import { archiveServer } from "./archive/server.ts";
import { stopRoute } from "./archive/stop.ts";
import { archiveFolder, archiveUrl, REPO } from "./dataHome.ts";
import { pageHtml } from "./modulePages.ts";
import { startVite } from "./vite.ts";
import { DEFAULT_OWNER, loadSettings, settings, type Settings, type SettingsProblem } from "./settings.ts";
import { ServiceDownError } from "./errors.ts";
import { buildDoor, offParts } from "./mcp/door.ts";
import { mcpDoor } from "./mcp/http.ts";
import { exportBrowser } from "./exportBrowser/browser.ts";
import { tabsWith } from "./viewer/tabs.ts";
import { handler, sendJson, type ApiHandler } from "./jsonApi.ts";
import { composeModules, moduleHandler, moduleMounts, moduleOwners, moduleViewerSettings, readyModules, type ComposedModule } from "./modules/compose.ts";
import { loadModules, switchedOn, moduleMenuPages, moduleNames, moduleReads, moduleRoutes, moduleSwitches, moduleTabs, modulesLine } from "./modules/loader.ts";
import { claimOrder, Claims, settleClaims } from "./modules/claims.ts";
import { StartRecord } from "./modules/record.ts";
import { buildModuleServices, runModuleWork } from "./modules/running.ts";
import { closeModuleStores, openModuleStores, type ModuleStores } from "./modules/store.ts";
import { sourcesRoute } from "./sources/http.ts";
import { ViewerDb } from "./viewer/connection.ts";
import { tableEditsOf } from "./edits/edits.ts";
import { editsRoute } from "./edits/http.ts";
import { viewerRoute } from "./viewer/http.ts";
import { moduleListRoute, pageSettingsRoute } from "./viewer/pageSettings.ts";
import { coreOnlyFile, coreOnlyStartLine, readCoreOnly, type CoreOnlyAsked } from "./manager/coreOnly.ts";
import { absentLineOf, installedModules, pagesByModule, saidAbsentOrWhy, type BrokenModule, type FoundModule } from "./modules/installed.ts";
import { moduleListAnswer } from "./modules/listAnswer.ts";
import { settingsUnreadableWords } from "./modules/words.ts";
import type { ModuleNeeds } from "../viewer/modulesWire.ts";
import { NO_MODULES } from "./modules/store.ts";
import { railOrderRoute } from "./viewer/railOrder.ts";
import { everySettledClose, movedCloses } from "../src/dayCloses.ts";

/**
 * Where the server keeps the archive and answers, the Host names it admits, the owner's settings (see main.ts), and
 * whether it was asked to start without modules, read once, here, as it starts.
 */
export class ServerSettings extends Context.Service<ServerSettings, {
  readonly folder: string;
  readonly host: string;
  readonly port: number;
  readonly hosts: readonly string[];
  /** The archive's owner's settings (settings.ts). */
  readonly settings: Settings;
  /** Set when the server was asked to start without modules (manager/coreOnly.ts): since when, why, and its note's problem. */
  readonly coreOnly: CoreOnlyAsked | null;
}>()("life-archive/ServerSettings") {
  static readonly layer = Layer.sync(ServerSettings, () => {
    const folder = archiveFolder();
    const coreOnly = readCoreOnly(folder);
    return { folder, host: "127.0.0.1", port: Number(new URL(archiveUrl()).port || 80), hosts: admittedHosts(), settings: settings(), coreOnly };
  });
}

/** The server could not listen where it answers (the port taken, say); the log has said so. */
export class CouldNotListen extends Data.TaggedError("CouldNotListen")<{ readonly message: string }> {}

/**
 * The modules, as the loader found them (modules/loader.ts), their declared claims judged (modules/claims.ts: one that
 * claims what the life archive or an earlier module holds is refused whole, before its database opens), and with their
 * databases open (modules/store.ts): those on loaded, those switched off and those broken listed; and the claims
 * granted, for what their hooks claim as they are composed. Their databases are closed as the server stops, after the archive. What runs of them is
 * RunningModules'.
 */
export class LoadedModules extends Context.Service<LoadedModules, ModuleStores & {
  readonly claims: Claims;
  /** Every module installed, as found, in a start without modules, none of which is imported or opened; none otherwise. */
  readonly notLoaded: ReadonlyArray<FoundModule | BrokenModule>;
  /** Every module installed, exactly as found as the server started, before its claims were judged: what the record of the start keeps of them. */
  readonly found: ReadonlyArray<FoundModule | BrokenModule>;
}>()("life-archive/LoadedModules") {
  /**
   * Loads the modules settings.json leaves on, settles their claims and opens their databases; a switch naming no
   * installed module is said so on stderr and switches nothing. In a start without modules, lists every installed one
   * switched on (their manifests read, nothing of their code) as not loaded, one switched off as off, and loads and opens none.
   */
  static readonly layer = Layer.effect(
    LoadedModules,
    Effect.gen(function* () {
      const { folder, settings, coreOnly } = yield* ServerSettings;
      if (coreOnly) {
        const installed = installedModules();
        const on = (module: FoundModule | BrokenModule) => switchedOn(module, settings.modules, settings.pages);
        return { ...NO_MODULES, off: installed.filter((module) => !on(module)), claims: new Claims(), notLoaded: installed.filter(on), found: installed };
      }
      const loaded = yield* Effect.tryPromise({ try: () => loadModules({ switches: settings.modules, pages: settings.pages }), catch: (error) => error as SettingsProblem });
      const { modules: settled, claims } = settleClaims(loaded);
      const stores = yield* Effect.acquireRelease(
        Effect.sync(() => openModuleStores(settled, folder)),
        (stores) => Effect.sync(() => closeModuleStores(stores)),
      );
      return { ...stores, claims, notLoaded: [], found: [...loaded.on, ...loaded.off, ...loaded.broken] };
    }),
  );
}


/**
 * Backups expire with time, not only when a new one is taken (see archive/backups.ts); a start without modules deletes
 * none. A start never waits on the NAS, so with a NAS backup set the before-import ones rotate only as the next is taken.
 */
const PruneBackups = Layer.effectDiscard(
  Effect.gen(function* () {
    const { folder, coreOnly } = yield* ServerSettings;
    if (coreOnly) return;
    yield* Effect.tryPromise({ try: () => pruneBackups(join(folder, "backups"), { imports: REPOSITORY_PATH ? undefined : importCheck(folder) }), catch: (error) => error as Error }).pipe(
      Effect.match({
        onSuccess: (pruned) => {
          if (pruned.length > 0) console.log(`Deleted ${pruned.length} old archive backups: ${pruned.join(", ")}`);
        },
        onFailure: (error) => console.error("Could not prune the archive backups:", error.message),
      }),
    );
  }),
);

/**
 * If the archive can't be opened (its own database and the calendar), its routes answer 503 and the pages that ask them
 * say so. In a start without modules, every installed module's rows in the calendar are left alone, as a module switched
 * off has them: none is rebuilt, and none is marked built.
 */
const ArchiveLayer = Layer.effect(
  OpenArchive,
  Effect.gen(function* () {
    const { folder } = yield* ServerSettings;
    const stores = yield* LoadedModules;
    // A module that breaks as the archive composes it is said in the modules line (RunningModules), not here as well.
    const opened = yield* OpenArchive.open(folder, {
      stores: { ...stores, off: [...stores.off, ...stores.notLoaded] },
      warn: () => {},
      claims: stores.claims,
    });
    if (opened.archive instanceof Error) console.error("The archive (its own database and the calendar) is not available:", opened.archive.message);
    return opened;
  }),
);

/**
 * The modules running, whole (modules/compose.ts: each one's hooks called once, what they answered kept on it), each
 * with its services built (modules/running.ts), in the modules' order; and the record of the start (modules/record.ts):
 * every installed module as the server left it, running, switched off or broken with its step and reason, and what
 * happened to it since, which the agents' door and the Modules page read. The services the running modules offer one
 * another and the core are provided beside it, so the routes and the work above find them. The modules line in the log
 * is said here, once every module has been judged.
 */
export class RunningModules extends Context.Service<RunningModules, {
  readonly modules: readonly ComposedModule[];
  readonly record: StartRecord;
}>()("life-archive/RunningModules") {
  static readonly layer = Layer.effectContext(
    Effect.gen(function* () {
      const { folder, coreOnly } = yield* ServerSettings;
      const stores = yield* LoadedModules;
      const { archive } = yield* OpenArchive;
      // Composed as the archive opened, or here when it could not open, each module lent what throws its error.
      const { claims } = stores;
      const composed = archive instanceof Error ? composeModules(readyModules(stores, folder, archive), { claims }) : { on: archive.modules, broken: [...archive.broken] };
      // The core's own services are no module's to offer: those built below this layer, which a module's of the same key
      // would stand in for (read from the context as it is here), and those built above it, by their keys.
      const below = yield* Effect.context<never>();
      claims.reserve([...below.mapUnsafe.keys(), RunningModules.key, AiService.key, ViewerDb.key].map((name) => ({ kind: "service", name })));
      const built = yield* buildModuleServices(composed.on, { claims });
      if (!(archive instanceof Error)) for (const broken of built.broken) archive.withdraw(broken);
      const record = new StartRecord({
        on: built.on,
        off: stores.off,
        broken: [...stores.broken, ...composed.broken, ...built.broken],
        notLoaded: stores.notLoaded,
        coreOnly: coreOnly && { since: coreOnly.since, why: coreOnly.why },
        found: stores.found,
      }, yield* Clock.currentTimeMillis);
      console.log(coreOnly ? coreOnlyStartLine(coreOnly, coreOnlyFile(folder), record.notLoaded.map((m) => m.id)) : modulesLine({ on: built.on, off: stores.off, broken: record.broken }));
      // A first-party module that is not in this checkout is neither on, off nor broken: said in a line of its own. A
      // list of them that does not read is said in its place, and the server starts on what is installed all the same.
      const { absent, unread } = saidAbsentOrWhy();
      const said = unread ?? absentLineOf(absent);
      if (said !== null) console.log(said);
      return Context.add(built.services, RunningModules, { modules: built.on, record });
    }),
  );
}

/** What a question to the AI is answered with in a start without modules. */
const NO_AI_WITHOUT_MODULES = "the archive's server was started without modules, so no AI answers: npm run modules -- core-only off, then restart it";

/**
 * The AI service (Codex on the captain's ChatGPT plan), started now and kept running so a question never waits for it to
 * start. A start without modules starts none: every question is answered with why.
 */
const Ai = Layer.effect(
  AiService,
  Effect.gen(function* () {
    const { coreOnly } = yield* ServerSettings;
    if (coreOnly) return { ask: () => Promise.reject(new ServiceDownError(NO_AI_WITHOUT_MODULES)) };
    return yield* configuredAi({ log: (line) => console.log(`[codex] ${line}`) });
  }),
);

/**
 * The viewer reads on connections of its own, read-only and unable to read content (viewer/connection.ts: the calendar
 * and the running modules' databases their tables read), the calendar's rows answered for by the running modules that
 * declare hooks (sdk/server.ts's `events`); every other installed module's rows are left out of its summaries.
 */
const Viewer = Layer.effect(
  ViewerDb,
  Effect.gen(function* () {
    const { folder } = yield* ServerSettings;
    const { archive } = yield* OpenArchive;
    const { modules, record } = yield* RunningModules;
    return yield* ViewerDb.open(archive, folder, moduleOwners(modules), moduleReads({ on: modules }, folder), new Set([...record.off, ...record.broken, ...record.notLoaded].map((m) => m.id)));
  }),
);

/**
 * The work the running modules do while the server runs (sdk/server.ts's `work`: rituals' watch on its store, pushing
 * its rows into the calendar as ritualctl changes it), begun once the server listens, each a fiber of this layer's
 * scope, interrupted as the server stops, before it stops listening and the archive closes; one that stops before is said in the log and kept in the record (running.ts).
 * Beside them, the re-file of each day whose close moved (calendar/refile.ts), asking the modules' `refileDay`.
 */
const ModuleWork = Layer.effectDiscard(
  Effect.gen(function* () {
    const { modules, record } = yield* RunningModules;
    const { archive } = yield* OpenArchive;
    yield* runModuleWork(modules, record, (line) => console.error(line));
    // The re-file of each day whose close moved, through the running modules (calendar/refile.ts), with their services.
    if (!(archive instanceof Error)) {
      yield* Effect.forkScoped(refileWork(archive.calendarDb, modules.map((module) => ({ id: module.id, refileDay: module.answers.refileDay })), (line) => console.log(`[refile] ${line}`)));
    }
  }),
);

/**
 * The HTTP server, answering once Vite has started (or failed to), and the lines saying where. Each request is its
 * route's Effect program, run with the services below this layer (the archive, the AI service, the viewer's
 * connection, the modules' services), never on the ManagedRuntime itself, which refuses to run
 * anything once its disposal has begun: a request while the live connectors stop is still answered. As it stops, it
 * stops listening and ends its connections (each change stream with its page's), then Vite closes (its hot reload's
 * sockets with it), then the server has closed.
 */
const Http = Layer.effectDiscard(
  Effect.gen(function* () {
    const { folder, host, port, hosts, settings } = yield* ServerSettings;
    const { modules, record } = yield* RunningModules;
    // What runs, beside what is switched off and broken, as the page and the tables are told it: a module not loaded
    // in a start without modules is told as one switched off is, so its page half is not loaded.
    const ran = { on: modules, off: [...record.off, ...record.notLoaded], broken: record.broken };
    const tabs = tabsWith(moduleTabs(ran));
    const api = yield* handler(viewerRoute(moduleTabs(ran)));
    // The tables' edits (server/edits/), each handed to its row's owner, kept in the core's record; 503 with no archive.
    const opened = (yield* OpenArchive).archive;
    const edits = yield* handler(editsRoute(opened instanceof Error ? opened : tableEditsOf(opened, tabs)));
    const sources = yield* handler(sourcesRoute(folder));
    // The archive's copy of the rail's order (railOrder.ts), which the console sends as it changes.
    const railOrder = yield* handler(railOrderRoute(folder));
    // A stop of the export browser's (server/archive/stop.ts), its page through the viewer's Vite.
    const stop = yield* handler(stopRoute(exportBrowser(folder).folder, (req, res) => {
      if (vite === null || vite instanceof Error) return sendJson(res, 503, { error: "the page is not available yet" });
      vite.middlewares(req, res);
    }));
    // The agents' MCP door (server/mcp/): the core's tools and the modules', run with the same services as the routes.
    const { archive } = yield* OpenArchive;
    const mcp = mcpDoor(buildDoor({
      archive,
      modules,
      off: () => offParts(record),
      coreOnly: record.coreOnly,
      tabs,
      owner: settings.owner.name === DEFAULT_OWNER ? null : settings.owner.name,
      context: yield* Effect.context<never>(),
    }));
    // Each module's routes, at MODULES_API/<id> and under it, with the same services as the core's.
    const moduleHandlers = new Map<string, ApiHandler>();
    for (const module of modules) {
      const answering = yield* moduleHandler(module);
      if (answering) moduleHandlers.set(module.id, answering);
    }
    // And at the paths outside MODULES_API they mount it at (friend map's contract at /api/archive, its page's API).
    // A module that loaded but broke at its database or its start answers its paths 503, saying why (friend map's
    // contract while the archive's folder is missing); one refused for what it claims answers nothing there.
    const unavailable = record.broken.flatMap(({ id, problem, paths }) =>
      (paths ?? []).map((path) => ({ path, handler: async (_req: unknown, res: ServerResponse) => sendJson(res, 503, { error: `${id} is not available: ${problem}` }) })));
    const mounts = [...moduleMounts(modules).map(({ path, id }) => ({ path, handler: moduleHandlers.get(id)! })), ...unavailable];
    // The pages the modules serve in a frame (friend map's friend-map page), each served by the console's Vite (vite.ts).
    const modulePages = modules.flatMap((m) => (m.definition.page ? [m.definition.page] : []));
    const pageSettings = yield* handler(pageSettingsRoute({
      timeZone: settings.timeZone,
      locale: settings.locale,
      mapLanguage: settings.mapLanguage,
      modules: moduleSwitches(ran),
      moduleNames: moduleNames(ran),
      menuPages: moduleMenuPages(ran),
      moduleSettings: moduleViewerSettings(modules),
      coreOnly: record.coreOnly,
      // The order their claims were granted in, so the page judges their page halves the same way.
      claimOrder: claimOrder(modules).map((module) => module.id),
    }, () => ({ dayCloses: movedCloses(everySettledClose()) })));
    // The Modules page's (viewer/modulesWire.ts): what the server did, beside what is on disk now, read afresh at each
    // request, with the settings it would start with now; settings that cannot be read now are answered as it started.
    const listNow = () => {
      let switchesNow: Settings = settings;
      const problems: ModuleNeeds[] = [];
      try {
        switchesNow = loadSettings(folder, { warn: () => {} });
      } catch (error) {
        // The file's problem stops the next start: until then, the switches it started with, and the page says so.
        problems.push({ kind: "broken", ...settingsUnreadableWords(error as Error) });
      }
      return moduleListAnswer({ record, installed: installedModules(), switches: switchesNow.modules, pages: switchesNow.pages, problems });
    };
    const moduleList = yield* handler(moduleListRoute(listNow));
    // The viewer's page, once Vite has started (below); the archive's routes never wait for it, nor fail with it.
    let vite: ViteDevServer | Error | null = null;
    /** Done once it has stopped listening and its last connection has ended, when it listened at all. */
    let closed: Deferred.Deferred<void> | null = null;
    const server = yield* Effect.acquireRelease(
      Effect.sync(() =>
        archiveServer({
          hosts,
          viewer: {
            mounts,
            // Each page's html at its path and under it, its files under the viewer's page's (modulePages.ts's pageHtml).
            pages: modulePages.map((page) => ({
              path: page.path,
              page: (req, res) => {
                if (vite === null || vite instanceof Error) return sendJson(res, 503, { error: `the page at ${page.path}/ is not available${vite ? `: ${vite.message}` : " yet"}` });
                void pageHtml(vite, page, req, res);
              },
            })),
            api,
            modules: moduleRoutes(moduleHandlers),
            sources,
            railOrder,
            edits,
            stop,
            settings: pageSettings,
            moduleList,
            mcp,
            // The console's pages beside the core's: every installed module's, on, off or broken, as its manifest names
            // them, so an address of a broken one's page opens the console, whose Modules page says why, never a 404.
            // Read from the manifests, as the record keeps nothing of a broken module's pages; one whose manifest
            // cannot be read names none.
            consolePages: Object.values(pagesByModule(installedModules())).flatMap((pages) => pages.map((page) => page.key)),
            page: (req, res) => {
              if (vite === null || vite instanceof Error) return sendJson(res, 503, { error: `the viewer's page is not available${vite ? `: ${vite.message}` : " yet"}` });
              vite.middlewares(req, res);
            },
          },
        }),
      ),
      () => (closed ? Deferred.await(closed) : Effect.void),
    );
    vite = yield* Effect.acquireRelease(
      Effect.promise(() => startVite({ server, hosts, pages: modulePages, folder })),
      (started) => (started instanceof Error ? Effect.void : Effect.promise(() => started.close())),
    );
    yield* Effect.acquireRelease(
      listen(server, port, host).pipe(
        Effect.tapError((error) => Effect.sync(() => console.error(`The archive's server could not start on ${host}:${port}:`, error.message))),
      ),
      () =>
        Effect.sync(() => {
          const done = (closed = Deferred.makeUnsafe<void>());
          server.close(() => Deferred.doneUnsafe(done, Effect.void));
          server.closeAllConnections();
        }),
    );
    console.log(`The archive's server running at http://${host}:${port}/life-archive/${modulePages.map((page) => `, and ${page.path}/`).join("")}`);
    console.log(`Archive directory: ${folder}`);
  }),
);

const listen = (server: Server, port: number, host: string): Effect.Effect<void, CouldNotListen> =>
  Effect.callback<void, CouldNotListen>((resume) => {
    const failed = (error: Error) => resume(Effect.fail(new CouldNotListen({ message: error.message })));
    server.once("error", failed);
    server.listen(port, host, () => {
      server.off("error", failed);
      resume(Effect.void);
    });
  });

/**
 * Live connectors (Telegram through the bridge rig, and the rest): each runs while it is switched on and its companion
 * answers, and otherwise waits quietly, saying so once (see connectors/sync.ts). Stopped first as the server stops.
 */
const Live = Layer.effectDiscard(
  Effect.gen(function* () {
    const { coreOnly } = yield* ServerSettings;
    const { archive } = yield* OpenArchive;
    // A start without modules has no connector to run, and takes no live bridges' lock.
    if (archive instanceof Error || coreOnly) return;
    yield* Effect.acquireRelease(
      Effect.sync(() => archive.startLive((line) => console.log(`[live] ${line}`))),
      () => Effect.promise(() => archive.stopLive()),
    );
  }),
);

/** The server: each layer below is built before the ones above it, and closed after them. */
export const serverLayer = Live.pipe(
  Layer.provideMerge(ModuleWork),
  Layer.provideMerge(Http),
  Layer.provideMerge(Viewer),
  Layer.provideMerge(Ai),
  Layer.provideMerge(RunningModules.layer),
  Layer.provideMerge(ArchiveLayer),
  Layer.provideMerge(PruneBackups),
  Layer.provideMerge(LoadedModules.layer),
  Layer.provideMerge(ServerSettings.layer),
);
