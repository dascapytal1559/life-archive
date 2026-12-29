// The SDK a module's tests import of the core beyond the rest of the SDK (sdk.test.ts holds a module's other files
// off it): a life archive on a folder of the test's own with the module loaded as the server loads it, so a test
// drives the real paths (the host's imports of the module's connectors, the calendar's pushes, the rebuild and the
// drift check, the module's context with its database, the calendar and the live connectors), the viewer's reads over
// it, and what only a test asks of the core (a connector's events checked, a made-up zip, the Events tabs' no filters), and the agents' door over it (testingDoor).
// Never the real archive: a test names a temporary folder, and vitest's settings keep every path off the real one.

import { join } from "node:path";
import type { AnyModuleDefinition } from "./server.ts";
import { Archive } from "../server/archive/index.ts";
import { CALENDAR_FILE } from "../server/calendar/db.ts";
import { closeReads, openReads } from "../server/viewer/connection.ts";
import { moduleOwners, type ComposedModule } from "../server/modules/compose.ts";
import { moduleReads, moduleTabs } from "../server/modules/loader.ts";
import { tableEditsOf, type TableEdits } from "../server/edits/edits.ts";
import { tabsWith } from "../server/viewer/tabs.ts";
import { moduleDatabaseFile, openModuleDatabase, type ModuleStores } from "../server/modules/store.ts";
import type { Reads } from "../server/viewer/tab.ts";
import { Context as EffectContext } from "effect";
import type { ApiHandler } from "../server/jsonApi.ts";
import { buildDoor } from "../server/mcp/door.ts";
import { mcpDoor } from "../server/mcp/http.ts";
import { McpKeys } from "../server/mcp/keys.ts";
import { ViewerDb } from "../server/viewer/connection.ts";

/** The archive's clock set by a test (src/time.ts), for one that checks a day or a time under another zone or locale. */
export { setClock } from "../src/time.ts";
/** The file that marks an archive's folder as testing data (server/dataHome.ts), for a test of what a module does over one. */
export { TESTING_MARK } from "../server/dataHome.ts";
/** The process's phone country set by a test (server/phoneCountry.ts), for one that reads a local number in another country. */
export { setPhoneCountry } from "../server/phoneCountry.ts";
export { validateCommand, validateEvent, type ConnectorEvent } from "../server/connectors/contract.ts";
export { writeZip } from "../server/connectors/zip.ts";
/** A real restic repository in a test's folder, for what an export's leaving the Mac is checked against. */
export { findRestic, FolderRepository, initRepository, type PasswordStore } from "../server/archive/nasBackup.ts";
// A restic repository for a test, with a cheap key and a made-up password, copied from one made once in the process
// (<folder>/repo, <folder>/password): a test's restic commands then cost a hundredth of what a calibrated key costs. From 4.4.0.
export { copyTestRepository } from "../server/fixtures/resticRepository.ts";
// A made-up export browser for a job's test: a scratch archive's export browser on a free port whose app is not there,
// and a process on its profile that answers as a job's started browser does (a job's flags, DevTools), ending when it
// is asked to close, with its app put there for the job to start its own. From 5.22.0.
export { madeUpBrowser as madeUpExportBrowser, scratchBrowser as scratchExportBrowser } from "../server/fixtures/madeUpBrowser.ts";
export { EXPORTS_TAG, filesDiffer, snapshotExports } from "../server/archive/nasExports.ts";
export { NO_FILTERS } from "../viewer/wire.ts";
export { openModuleDatabase } from "../server/modules/store.ts";
/** What the console's page is told as it opens (what a module's `viewerSettings` told it, read through sdk/viewer.ts's moduleSettings), for a test that runs in Node. A page's own test (jsdom) takes them from sdk/testingDom.ts: this file does not load there. */
export { pageSettings, setPageSettings } from "../viewer/pageSettings.ts";
/** The console's addresses for the Events page (its Calendar) and its Tables, to hold a module's page that links to them to the same addresses. */
export { CALENDAR_PATH, EVENTS_PATH } from "../viewer/console/eventsPaths.ts";

/** A life archive a test opened with a module loaded (testingLifeArchive). */
export interface TestingLifeArchive {
  /** The archive, with its host (the module's connectors among its), its calendar and its live connectors. */
  readonly archive: Archive;
  /** The module as the server has it: what it is given (its database, the calendar, the live connectors), and what its hooks answered. */
  readonly module: ComposedModule;
  /** The viewer's reads over the archive and the calendar, the module's owner among them; closed with the rest. */
  reads(): Reads;
  /** The tables' edits over the archive, as the server makes them (server/edits/): the module's editors, the record, the trail. */
  edits(): TableEdits;
  /** Closes the reads, the archive and the module's database. */
  close(): void;
}

/**
 * Opens a life archive in `dataDir` (a folder of the test's own) with `definition` loaded as the server loads a module:
 * its database opened at modules/<id>/ of the folder, its
 * connectors registered with the host, its rows in the calendar's rebuild, its context built and its hooks called
 * (server/modules/compose.ts). The folder's archive is made when there is none. A module that breaks as it starts (a
 * hook that throws, or answers what the core cannot take) fails the open, saying why, as the server would say it.
 */
export async function testingLifeArchive(dataDir: string, definition: AnyModuleDefinition): Promise<TestingLifeArchive> {
  const folder = join(dataDir, "modules", definition.id);
  const opened = definition.database ? openModuleDatabase(moduleDatabaseFile(dataDir, definition.id, definition.database), definition.database, { folder: dataDir }) : null;
  const db = opened?.db ?? null;
  // Loaded from its definition alone: no manifest read, so no mark, no lines and no pages.
  const stores: ModuleStores = { on: [{ id: definition.id, folder, mark: null, lines: {}, definition, db }], off: [], broken: [] };
  let archive: Archive;
  try {
    archive = await Archive.open(dataDir, { stores, warn: () => {} });
  } catch (error) {
    db?.close();
    throw error;
  }
  const module = archive.modules[0];
  if (!module) {
    archive.close();
    db?.close();
    throw new Error(`the ${definition.id} module broke as it started: ${archive.broken.map((broken) => broken.problem).join("; ")}`);
  }
  let reads: Reads | null = null;
  let edits: TableEdits | null = null;
  return {
    archive,
    module,
    reads: () => (reads ??= openReads(join(dataDir, CALENDAR_FILE), moduleOwners(archive.modules), moduleReads({ on: archive.modules }, dataDir))),
    edits: () => (edits ??= tableEditsOf(archive, tabsWith(moduleTabs({ on: archive.modules, off: [], broken: [] })))),
    close: () => {
      if (reads) closeReads(reads);
      archive.close();
      db?.close();
    },
  };
}

// What friend map's tests (and any module's that serves routes) use of the core's to serve them.
export { aiAnswering, NO_AI, viewerHandler } from "../server/fixtures/routes.ts";
export { AiService, type Ai } from "../server/ai.ts";
export { serve, type ApiHandler } from "../server/jsonApi.ts";
export { fakeNotifier } from "../server/fixtures/notifier.ts";
export { toolsDoor } from "../server/fixtures/toolsDoor.ts";
export { Context } from "effect";
export { ConnectorHost, loadRegistry, type ImportResult } from "../server/connectors/host.ts";
export { openCore } from "../server/archive/coreDb.ts";
export { loadModules, moduleConnectors } from "../server/modules/loader.ts";
export { dryRunImport } from "../server/archive/dryRun.ts";
export { facetsOf, rowsOf, tabOf, tabsWith, volumeOf } from "../server/viewer/tabs.ts";
export type { TableEdits } from "../server/edits/edits.ts";
export { editsHandler } from "../server/fixtures/routes.ts";
export { CalendarPush } from "../server/calendar/push.ts";
export { calendarDays } from "../server/viewer/calendarDays.ts";
export { CALENDAR_FILE } from "../server/calendar/db.ts";
export { EVENTS_DAY_BEGINS } from "../src/calendarDay.ts";
export { rowText } from "../server/calendar/rows.ts";
export { closeReads, openReads } from "../server/viewer/connection.ts";
export { CORE_FILE } from "../server/archive/coreDb.ts";
export { openCalendar } from "../server/calendar/db.ts";
export { testReads, type TestReads } from "../server/fixtures/reads.ts";
export { archiveServer } from "../server/archive/server.ts";
export { moduleTabs, type Modules } from "../server/modules/loader.ts";
export type { CalendarDaysAnswer } from "../viewer/wire.ts";
export { CONTENT_API, CONVERSATION_PAGE } from "../viewer/wire.ts";
export { ConnectorDisabledError, backoffDelay, ImportFailedError } from "../server/connectors/host.ts";
export { createSourcesApi } from "../server/sources/http.ts";
export { cadenceOfPlist, overdueAfterMs, runFacts, runStamp, sourceRows, type HostConnector, type RunFacts, type SourceInputs } from "../server/sources/sources.ts";
export type { SourceRow, SourcesAnswer } from "../viewer/sourcesWire.ts";
export type { Archive } from "../server/archive/index.ts";
export { Changes } from "../server/archive/changes.ts";
export { closeModuleStores, openModuleStores } from "../server/modules/store.ts";
export { CodexService, NOT_INSTALLED, NOT_SIGNED_IN, type CodexServiceOptions } from "../server/codex.ts";
// A watch on one module's tables in the archive's own processes, for a test that runs them (its boundary's).
export { SQLITE_WATCH_PRELOAD, type WatchedCrossing, type WatchOrder } from "../server/fixtures/sqliteWatch.ts";

/**
 * The archive's MCP door (server/mcp/; docs/agents.md) over `life`, as the server builds it with the module's tools:
 * its keys, to add an agent's key with its grants, and its handler, which a test serves on a port of its own at
 * MCP_PATH and drives with the MCP client.
 */
export function testingDoor(life: TestingLifeArchive, owner = "Riley"): { keys: McpKeys; handler: ApiHandler } {
  const door = buildDoor({
    archive: life.archive,
    modules: [life.module],
    off: () => [],
    tabs: tabsWith(moduleTabs({ on: [life.module], off: [], broken: [] })),
    owner,
    context: EffectContext.make(ViewerDb, { reads: () => life.reads() }) as EffectContext.Context<never>,
  });
  return { keys: new McpKeys(life.archive.coreDb), handler: mcpDoor(door) };
}
export { MCP_PATH } from "../server/mcp/http.ts";
// A module installed alone in a modules folder of a test's own, and the environment that names it to the archive's
// processes: for a test whose every line must be its module's own, whichever others sit beside it.
export { installAlone } from "../server/fixtures/alone.ts";
// The core's other commands by their files, for a test that runs one as its owner does, a process of its own on a
// made-up folder: check-data, the archive's server, the testing data's builder and the stand-in for `codex` (the
// archive's own command is sdk/server.ts's ARCHIVE_COMMAND, which a module's job starts too). From 1.21.0.
export { CHECK_DATA_COMMAND, FAKE_CODEX, SERVER_COMMAND, TESTING_DATA_COMMAND } from "../server/commandFiles.ts";
// The archive's own command in the test's process, for a test that runs many: what it printed and its exit status, as a
// process of its own gives them, without starting a Node for each (keep one test of a family that starts it as a process,
// with ARCHIVE_COMMAND). From 4.3.0.
export { runArchive, type CommandRun } from "../server/fixtures/archiveInProcess.ts";
