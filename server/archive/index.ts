// The life archive's core as one object, for an archive's folder:
//
//   core.sqlite               the core's own database (coreDb.ts): the live bridges' lock, the agents' keys at the MCP
//                             door and the tables' edits (and, read by nothing, the tables its parts kept there before
//                             they were modules: the conversations with agents', the inspirations')
//   calendar.sqlite           the calendar (server/calendar/db.ts): the core's index of what happened, which the
//                             modules push into (server/calendar/push.ts) and the Events pages read, and the trail of
//                             content reads; each module's rows built from its store when it has no built mark
//   platform-exports/         every platform's exports, whose media stay in place, and live media by content hash
//   connectors/<id>.json      each connector's on/off switch and settings
//   modules/<id>/             each module's own files, its database among them (server/modules/store.ts), which the
//                             caller opens before the archive and hands it (`stores`): the host runs the modules'
//                             connectors into them, and the calendar is rebuilt from them (friend map's people,
//                             chats, calls and hangouts are modules/friend-map/archive.sqlite; the conversations with
//                             agents, the AI usage module's)
//
// As it opens, the modules it is handed are composed (server/modules/compose.ts): each module's hooks called once, with
// what the archive lends it (its calendar, the host, the trail), and a module whose hook throws or answers what the core
// cannot take is broken whole: its connectors withdrawn from the host, its rows left in the calendar as they are (as a
// module switched off has them), and nothing of it in `modules`. So is one whose rows cannot be read as they are built
// (one module at a time, the rest built all the same), and it keeps no built mark. The archive opens whatever a module
// does, and nothing after its modules are composed stops it opening (a module whose rows could not be built is built
// at the next start), so its modules are composed once; the modules that broke as it opened are its `broken`, each
// said once on standard error unless the caller says them itself.
//
// Where the Events calendar's days part follows the modules' nights (server/calendar/dayCloses.ts): worked out as it
// opens, before any module's rows are built, and again after each import of a module that hands nights; when a day's
// close moved, those modules' rows are built again, since a night's day is read by the closes (its row's `night`).
//
// The server keeps one open (OpenArchive, closed as the server stops).

import { existsSync } from "node:fs";
import { join } from "node:path";
import { Context, Effect, type Scope } from "effect";
import type { ModuleCalendar, ModuleLive } from "../../sdk/server.ts";
import { ConnectorHost, ImportFailedError, type ImportResult, type LiveOptions } from "../connectors/host.ts";
import { importRefused } from "../dataHome.ts";
import { CALENDAR_FILE, openCalendar, type CalendarDb } from "../calendar/db.ts";
import type { RowKey } from "../calendar/rows.ts";
import { CalendarPush, heldPastWait } from "../calendar/push.ts";
import { keptCloses, settleDayCloses, watchedCloses, writeClosesFile } from "../calendar/dayCloses.ts";
import { EventSink } from "../calendar/sink.ts";
import { WhereCopy } from "../calendar/where.ts";
import { EditLog } from "../edits/log.ts";
import type { EventOwner } from "../calendar/owners.ts";
import { composeModules, moduleOwners, moduleRows, readyModules, type Composing, type ComposedModule } from "../modules/compose.ts";
import { STAGE_WORDS, type BrokenModule } from "../modules/installed.ts";
import { moduleConnectors, moduleLedgers } from "../modules/loader.ts";
import { modulePaths, NO_MODULES, type ModuleStores } from "../modules/store.ts";
import { CORE_FILE, CORE_PARTIAL, openCore, PRE_MODULE_MOVE } from "./coreDb.ts";
import { ContentLog } from "./contentLog.ts";
import { overwriting, setMeta, transaction, type Db } from "./db.ts";
import { setDayCloses, watchDayCloses } from "../../src/dayCloses.ts";

/** How an archive is opened (Archive.open): the modules it is handed, where a module that breaks is said, and the claims they are composed by. */
type OpenOptions = { stores?: ModuleStores; warn?: (line: string) => void } & Composing;

/** The live bridges' lock's timings (see connectors/liveLock.ts); for tests. */
type LiveTimings = Pick<LiveOptions, "checkEveryMs" | "heartbeatEveryMs" | "staleAfterMs">;

export class Archive {
  /** The core's own database (coreDb.ts), open beside the calendar and closed with it: the live bridges' lock, the agents' keys, the tables' edits. */
  readonly coreDb: Db;
  /** The calendar's file (server/calendar/db.ts), open beside the core's database and closed with it. */
  readonly calendarDb: CalendarDb;
  /** The calendar's pushes and rebuild (server/calendar/push.ts): what the modules push into it, and its rebuild from them. */
  readonly calendar: CalendarPush;
  /** The trail of content reads, which the content commands and routes write (contentLog.ts). */
  readonly contentLog: ContentLog;
  readonly host: ConnectorHost;
  private running: ComposedModule[];
  private readonly brokenHere: BrokenModule[];

  private constructor(coreDb: Db, calendarDb: CalendarDb, sink: EventSink, host: ConnectorHost, contentLog: ContentLog, modules: readonly ComposedModule[], broken: readonly BrokenModule[], off: ReadonlySet<string>) {
    this.coreDb = coreDb;
    this.calendarDb = calendarDb;
    this.calendar = new CalendarPush(calendarDb, moduleRows(modules), off, sink);
    this.running = [...modules];
    this.brokenHere = [...broken];
    this.host = host;
    this.contentLog = contentLog;
  }

  /** The modules running with the archive, each with what it is given (its store, the calendar, the live connectors) and what its hooks answered. */
  get modules(): readonly ComposedModule[] {
    return this.running;
  }

  /** The modules loaded and opened that broke as the archive opened them (at "hooks"), or after (withdraw). */
  get broken(): readonly BrokenModule[] {
    return this.brokenHere;
  }

  /**
   * Lets go of a module that broke after the archive composed it (the server's, as its services are built: running.ts):
   * its connectors withdrawn from the host, its rows in the calendar left as they are and out of the rebuild and the
   * check, and it is no longer among `modules`. Before the live connectors start.
   */
  withdraw(broken: BrokenModule): void {
    this.running = this.running.filter((module) => module.id !== broken.id);
    this.brokenHere.push(broken);
    this.host.withdraw(new Set([broken.id]));
    this.calendar.withdraw(broken.id);
  }

  /** A push to the calendar that fails (a bug, or a write held past its ten seconds) is said, and stops nothing: a later push of the same rows or a rebuild repairs it (calendar/push.ts says which). */
  pushCalendar(when: string, push: () => void): void {
    pushSafely(when, push);
  }

  /** Starts the sync connectors (see connectors/sync.ts) for the server, each module told as this process takes them on. */
  startLive(log?: (line: string) => void, lock: LiveTimings = {}): void {
    this.host.startLive({
      ...lock,
      log,
      // Only once this process runs the live bridges: a send still going out from another process is not unfinished (friend map's).
      onOwn: () => {
        for (const module of this.modules) if (module.db) module.definition.connectors?.live?.onOwn?.(module.db);
      },
    });
  }

  /** Stops the sync connectors, and what each module does after their batches (friend map's rules). */
  async stopLive(): Promise<void> {
    await Promise.all(this.modules.map((module) => (module.db ? module.definition.connectors?.live?.stop?.(module.db) : undefined)));
    await this.host.stopLive();
  }

  /**
   * Opens the core in the archive's folder `dataDir`: its database and the calendar. Each module on whose rows the
   * calendar holds no built mark (server/calendar/push.ts) is built now, from its store, and that is said on stderr,
   * which the server's log takes; a module off, broken or not loaded keeps its mark or its lack of one for the start
   * that loads it. `stores` are the modules the caller loaded and opened (server/modules/store.ts; none unless
   * given): the host runs their connectors, the calendar is rebuilt from their rows, and each is handed the calendar,
   * the host and the trail (sdk/server.ts's ModuleLive) and composed (server/modules/compose.ts), what its hooks claim
   * granted through `claims` (those the modules' declarations were settled by, server/modules/claims.ts; the life
   * archive's own alone when not given) in claimOrder. A module that breaks as it is composed is left out
   * whole and said through `warn` (standard error unless given), in one line each; the archive opens all the same.
   */
  static async open(dataDir: string, { stores = NO_MODULES, warn = console.error, claims, hooks }: OpenOptions = {}): Promise<Archive> {
    const unmoved = unmovedArchive(dataDir);
    if (unmoved) throw new Error(unmoved);
    const coreDb = openCore(join(dataDir, CORE_FILE));
    let calendarDb: CalendarDb | null = null;
    try {
      const calendar = openCalendar(join(dataDir, CALENDAR_FILE));
      calendarDb = calendar;
      const sink = new EventSink(calendar);
      const contentLog = new ContentLog(calendarDb);
      const host = new ConnectorHost({
        db: coreDb, dataDir, registry: moduleConnectors(stores),
        ledgers: moduleLedgers(stores, dataDir, (module, rows, replace) => {
          pushSafely(`after ${module}'s import`, () => (replace ? sink.replace(module, rows, replace) : sink.push(module, rows)));
          imported(module);
        }),
      });
      // After a module's import, once its rows are pushed: the days' closes again, when it hands nights.
      let imported = (_module: string) => {};
      // The calendar's owners among the modules, as they are composed: what a module asks the names of another's people of (peopleNamed).
      let owners: ReadonlyMap<string, Pick<EventOwner, "labelPeople">> = new Map();
      const named = (module: string, ids: readonly number[]) => owners.get(module)?.labelPeople(ids) ?? {};
      // The modules on, as they are once composed and as a withdrawal leaves them: each told of every erase (sdk/server.ts's `rowsErased`).
      let on: () => readonly ComposedModule[] = () => [];
      const erased = (keys: readonly RowKey[]) => {
        for (const module of on()) module.answers.rowsErased?.(keys);
      };
      const lend = (id: string): ModuleLive => ({
        calendar: moduleCalendar(sink, calendar, id, new EditLog(coreDb), named, erased),
        pausingLive: (platforms, work) => host.pausingLive(platforms, work),
        host,
        contentLog,
      });
      // Each module's hooks, called once with what it is lent; one that breaks lets go of the host's hold on its connectors.
      const composed = composeModules(readyModules(stores, dataDir, lend), { ...(claims ? { claims } : {}), ...(hooks ? { hooks } : {}) });
      owners = moduleOwners(composed.on);
      host.withdraw(new Set(composed.broken.map((module) => module.id)));
      for (const broken of composed.broken) warn(brokenLine(broken));
      const off = new Set([...stores.off, ...stores.broken, ...composed.broken].map((module) => module.id));
      const archive = new Archive(coreDb, calendarDb, sink, host, contentLog, composed.on, composed.broken, off);
      // The modules switched off on purpose (settings.json's `modules`), not broken: the closes their nights settled go with them.
      const switchedOff = new Set(stores.off.map((module) => module.id));
      on = () => archive.modules;
      // An open that asks no module for its nights (`hooks` without nightsSlept, as testing-data's) knows none, so it
      // keeps the closes as the calendar has them: settled from no nights they would all go tentative, and once the
      // calendar holds SETTLED_MARK the next open that reads the nights would queue every close for its re-file.
      const nightsAsked = hooks === undefined || hooks.includes("nightsSlept");
      imported = (module) => {
        if (nightsAsked && archive.modules.some((m) => m.id === module && m.answers.nightsSlept)) settleDays(archive, switchedOff);
      };
      if (nightsAsked) settleDays(archive, switchedOff, new Set(archive.calendar.unbuilt()));
      else setDayCloses(keptCloses(calendar));
      watchDayCloses(watchedCloses(calendar));
      // Every module on with no built mark is rebuilt from its store, each on its own: one new to the calendar (a new
      // calendar, a module just added), one off or broken when a migration took every mark away. One whose rows cannot
      // be read, or that the calendar refuses, is broken; one whose rows the calendar could not keep only because
      // another write held it past its wait is said and stays on. Either is built again as the archive next opens: it
      // keeps no mark.
      const unbuilt = archive.calendar.unbuilt();
      if (unbuilt.length > 0) {
        console.error(`Building the calendar's rows of ${unbuilt.join(", ")} from ${unbuilt.length === 1 ? "its store" : "their stores"}…`);
        const unread: BrokenModule[] = [];
        try {
          archive.calendar.rebuild({
            modules: unbuilt,
            failed: (id, error, rowsUnread) => {
              if (!rowsUnread && heldPastWait(error)) return void console.error(`The calendar could not keep ${id}'s rows, which are built as the archive next opens:`, error.message);
              const module = composed.on.find((m) => m.id === id)!;
              const problem = `its events' rows could not be ${rowsUnread ? "read for" : "kept in"} the calendar: ${error.message}`;
              unread.push({ id, folder: module.folder, stage: "hooks", problem, paths: modulePaths(module.definition) });
            },
          });
        } catch (error) {
          console.error("The calendar could not be built whole, and what it lacks is built at the next start:", (error as Error).message);
        }
        for (const broken of unread) {
          archive.withdraw(broken);
          claims?.release(broken.id);
          warn(brokenLine(broken));
        }
      }
      return archive;
    } catch (error) {
      calendarDb?.close();
      coreDb.close();
      throw error;
    }
  }

  /**
   * Imports with a connector, then lets the connector's module do what it does after one (friend map's people rules,
   * and the notes filled from an address book): the result, and the lines the module says of it.
   */
  async importHistory(...args: Parameters<ConnectorHost["importHistory"]>): Promise<ImportResult & { said: readonly string[] }> {
    // Every real history import comes through here (a dry run does not: archive/dryRun.ts); none into a testing folder.
    const refused = importRefused(this.host.dataDir);
    if (refused) throw new ImportFailedError(refused);
    const result = await this.host.importHistory(...args);
    const owner = this.modules.find((module) => module.definition.connectors?.connectors.some((c) => c.manifest.id === result.connector));
    const said = (owner?.db && (await owner.definition.connectors?.afterImport?.(result, args[2]?.settings ?? {}, owner.db))) || [];
    return { ...result, said };
  }

  close(): void {
    watchDayCloses(null);
    for (const module of this.modules) if (module.db) void module.definition.connectors?.live?.stop?.(module.db);
    this.calendarDb.close();
    this.coreDb.close();
  }
}

/**
 * Why the archive's folder `dataDir` cannot be opened, or null: an archive.sqlite at its root is from before friend map
 * was a module (a backup restored from before 21 November 2026, say), and core.sqlite.partial (CORE_PARTIAL) the core
 * an interrupted move into the module left; this code moves neither (coreDb.ts's PRE_MODULE_MOVE), and opens neither, so a new
 * empty core never stands in beside it.
 */
export function unmovedArchive(dataDir: string): string | null {
  if (existsSync(join(dataDir, CORE_PARTIAL))) {
    return `the move of friend map's archive into its module was interrupted (the core's database is still at ${join(dataDir, CORE_PARTIAL)}), and ${PRE_MODULE_MOVE}`;
  }
  if (!existsSync(join(dataDir, "archive.sqlite"))) return null;
  return `the archive at ${join(dataDir, "archive.sqlite")} is from before friend map was a module, and ${PRE_MODULE_MOVE}`;
}

/** A module broken as the archive opened it, said in one line for a command's standard error. */
export const brokenLine = (module: BrokenModule): string => `Module ${module.id} is broken, at ${STAGE_WORDS[module.stage]}, and left out: ${module.problem}`;

/**
 * Works out where the days part again from `archive`'s modules' nights (server/calendar/dayCloses.ts; a close settled by a
 * module neither running nor in `switchedOff` is kept), and builds again
 * the rows that read them, but those of `building`, which are built anyway: when a day's close changed, those of every
 * module that hands nights (a night's row says the day it is filed on); when one moved to another instant, every
 * module's, since a module's day summaries are built over the days' spans (friend-map's chats, ai-usage's tokens,
 * location-history's day). A close moves off 06:00 only on a morning he was still up then or woke before it, so the
 * whole rebuild is rare; a night that spans 06:00 settles its close where it was, building only the nights' rows.
 * What fails is said, and stops nothing: the closes and rows stay as they were, for the next import or start.
 */
function settleDays(archive: Archive, switchedOff: ReadonlySet<string>, building: ReadonlySet<string> = new Set()): void {
  try {
    const settled = settleDayCloses(archive.calendarDb, archive.modules.map((module) => ({ id: module.id, nightsSlept: module.answers.nightsSlept })), console.error, Date.now(), switchedOff);
    writeClosesFile(archive.host.dataDir, keptCloses(archive.calendarDb));
    const reads = (module: ComposedModule) => settled.moved.length > 0 || (settled.changed.length > 0 && module.answers.nightsSlept !== undefined);
    const again = archive.modules.filter((module) => reads(module) && !building.has(module.id)).map((module) => module.id);
    if (again.length > 0) archive.calendar.rebuild({ modules: again });
  } catch (error) {
    console.error("Where the days part could not be worked out again, so they part as they did:", (error as Error).message);
  }
}

/** A push to the calendar that fails is said, and stops nothing: a later push of the same rows or a rebuild repairs it. */
function pushSafely(when: string, push: () => void): void {
  try {
    push();
  } catch (error) {
    console.error(`The calendar could not be pushed ${when}:`, (error as Error).message);
  }
}

/**
 * The calendar as a module reaches it (sdk/server.ts's ModuleCalendar): the sink over `calendar`, its module id bound.
 * Its forget is for good, and takes the rows out of the core's record of the tables' edits as well (`record`, in
 * core.sqlite, which no module reaches): within one write of the calendar, taken first, the rows forgotten, then their
 * values blanked in the record, each of their edits marked erased (server/edits/log.ts's erase), so a module that takes
 * a row out for good has nothing more to remember. A calendar held past its wait by another write, or a delete that
 * fails, throws before the record is touched, and a record that cannot be blanked (core.sqlite held) throws before the
 * calendar commits, its delete rolled back: either way the rows and their record stay as they were, and the forget can
 * be tried again. Last within that write, the modules that keep something of rows by their keys take theirs out (`rowsErased`:
 * the composed modules' `rowsErased`, sdk/server.ts), so one that throws undoes the erase as well, said by the forget
 * throwing. The names of another module's people are its owner's (`named`: the composed modules' labelPeople).
 */
export function moduleCalendar(
  sink: EventSink, calendar: CalendarDb, module: string, record: Pick<EditLog, "erase">, named: (module: string, ids: readonly number[]) => Record<number, string> = () => ({}),
  erased: (keys: readonly RowKey[]) => void = () => {},
): ModuleCalendar {
  return {
    push: (rows) => sink.push(module, rows),
    replace: (rows, scope) => sink.replace(module, rows, scope),
    rowsAt: (keys) => sink.rowsAt(keys),
    rowsBetween: (from, to, kinds) => sink.rowsBetween(from, to, kinds),
    peopleNamed: (owner, ids) => (ids.length === 0 ? {} : named(owner, ids)),
    setWhere: (places) => new WhereCopy(calendar).set(module, places),
    replaceWhere: (places) => new WhereCopy(calendar).replace(module, places),
    forget: (keys) => {
      if (keys.length === 0) return;
      overwriting(calendar, () =>
        transaction(calendar, () => {
          sink.forget(module, keys);
          new WhereCopy(calendar).forget(module, keys);
          record.erase(module, keys);
          erased(keys.map((key) => ({ module, origin: key.origin, nativeId: key.nativeId })));
        }),
      );
    },
  };
}

/**
 * The archive the server keeps open (server/serverLayer.ts), or why it could not be opened: its routes then answer
 * 503 and the pages say so. Opened as the server starts, and closed as it stops, after everything that uses it.
 */
export class OpenArchive extends Context.Service<OpenArchive, { readonly archive: Archive | Error }>()("life-archive/OpenArchive") {
  /**
   * The archive in `dataDir` for as long as the scope lasts. A missing folder is never made: an archive started there
   * would stand in for the real one, moved or not yet in place.
   */
  static readonly open = (dataDir: string, options: OpenOptions = {}): Effect.Effect<OpenArchive["Service"], never, Scope.Scope> =>
    Effect.acquireRelease(
      Effect.promise(async () => {
        try {
          if (!existsSync(dataDir)) throw new Error(`there is no archive's folder at ${dataDir}`);
          return { archive: await Archive.open(dataDir, options) };
        } catch (error) {
          return { archive: error instanceof Error ? error : new Error(String(error)) };
        }
      }),
      ({ archive }) =>
        Effect.sync(() => {
          if (!(archive instanceof Error)) archive.close();
        }),
    );
}
