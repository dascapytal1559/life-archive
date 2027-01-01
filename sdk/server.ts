// The SDK a module's server half imports, and nothing else of the core's (sdk.test.ts holds every module to it): how a
// module declares itself (defineModule), the pieces a route is made of and the errors it answers (server/jsonApi.ts,
// server/errors.ts), the maker of a service one module offers another (server/modules/serviceKey.ts), the calendar's row and the tabs of
// events, and the helpers a module needs of the core's. Everything here is the core's own code: what was one
// module's own went home with it (friend map's contract and rules, modules/friend-map/), and sdk.test.ts holds the
// SDK to importing nothing of a module's. The core finds a module from the one list of them
// (server/modules/installed.ts: each folder under the checkout's modules/, and each module kept in a folder of its own
// beside the checkout), which the loader follows (server/modules/loader.ts), and a module names the SDK by its name,
// this file as life-archive/sdk/server.ts (the path to it from a module under modules/, ../../sdk/server.ts, is still
// good);
// docs/modules.md says how a module is laid out, switched and tested. A module's page half imports sdk/viewer.ts, what
// both halves share (the addresses, the time and the core's shapes a page shows) sdk/wire.ts, its connectors' processes
// sdk/connector.ts, its commands (its cli.ts, run by `npm run module -- <id>`) sdk/command.ts first, and its tests sdk/testing.ts besides.
//
// What a module may declare is what the first modules needed: health, a route, a service it offers, its made-up
// fixtures and its privacy lines; exercise, the first with a database of its own (which the core opens and keeps,
// server/modules/store.ts), connectors (which the core's host runs, handing each import's checked events to the
// module's `apply` in a transaction of its database, then pushing the calendar rows it returns), rows in the calendar
// with the two hooks the Events pages ask their owner through, and a table the Events page lists; the journal, jobs
// of its own outside the server (modules/journal/jobs/), which take what the core's jobs share (server/jobs.ts: the
// lock, the launchd agent and the launcher named after its job that it starts), the notifier (server/notifier/notifier.ts:
// Infinitary's inbox where its command is configured, else this Mac's notifications) and the transcribers
// (server/voiceTools.ts); friend map, the AI service (server/ai.ts: Codex where a model is named, else none); and rituals, whose store is its own code's and written outside the server: its own work
// while the server runs (`work`), pushing its rows itself (`calendar.replace`), and what the NAS backup takes of its
// folder (`backup`); and rituals and exercise, the first with tools for agents at the archive's MCP door (`agents`,
// each tool made by defineTool; docs/agents.md).

import type { DatabaseSync } from "node:sqlite";
import type { Effect, Layer } from "effect";
import type { ImportCounts } from "../server/connectors/counts.ts";
import type { EventOwner } from "../server/calendar/owners.ts";
import type { CalendarRow, RowKey } from "../server/calendar/rows.ts";
import type { EntryWhere } from "../server/calendar/where.ts";
import type { PushCounts } from "../server/calendar/sink.ts";
import type { ConnectorManifest, EventCheck, HandedEvent, OwnEvent } from "../server/connectors/contract.ts";
import type { RouteError } from "../server/errors.ts";
import type { Route } from "../server/jsonApi.ts";
import type { Tab } from "../server/viewer/tab.ts";
import type { PageSpec } from "../server/modulePages.ts";
import type { ConnectorStatus, LiveState } from "../src/connectorStatus.ts";
import type { ContentLog } from "../server/archive/contentLog.ts";
import type { SyncRunner } from "../server/connectors/sync.ts";
import type { ExportFeed, JobFeed } from "../server/sources/sources.ts";
import type { ModuleAgents } from "../server/mcp/tool.ts";
import type { TableEditor } from "../server/edits/editor.ts";
import type { CalendarKind } from "../viewer/console/calendar/kind.ts";
import type { Settings } from "../server/settings.ts";
import type { DayRefile, NightSlept } from "../src/dayCloses.ts";

export { Clock, Context, Effect, Layer, Option, Fiber } from "effect";
export { ForbiddenError, InvalidInputError, NotFoundError, ServiceDownError, UnavailableError, type RouteError } from "../server/errors.ts";
export { answering, fromOwnPage, readJson, sendJson, serve, type ApiHandler, type Route, readBody } from "../server/jsonApi.ts";
export { whileArchiveOpen } from "../server/volume/onVolume.ts";
export { archiveFolder, envSetting, jobNode, jobPath, pathSetting, REPO, ARCHIVE_FOLDER_HEADER, sameFolder, archiveUrl, isTestingFolder, tailnetOrigin } from "../server/dataHome.ts";
export { admittedHosts } from "../server/allowedHosts.ts";
export { CORE_FILE } from "../server/archive/coreDb.ts";
export { moduleSettingsOf as moduleSettings, settings, settingsPath, SettingsProblem, type Settings } from "../server/settings.ts";
// Changing settings.json from a module's own command, whole or not at all (server/manager/archiveFiles.ts). From 5.62.0.
export { changeSettings } from "../server/manager/archiveFiles.ts";
export { buildJobLauncher, installLaunchAgent, launchdPlist, launcherPath, LAUNCHER_ENV, localTime, LOG_FOLDER, noticeOnceADay, removeLaunchAgent, runArchiveFolder, takeLock, ArchiveCommands, archiveCommandsLayer, type ScheduledRun } from "../server/jobs.ts";
// The archive's own command by its file, for a module's test that starts it as a process of its own: what ArchiveCommands
// runs, by its full path, so a module names it the same wherever its own folder is. A job runs it through ArchiveCommands,
// which starts an import in the foreground. From 1.21.0.
export { ARCHIVE_COMMAND } from "../server/commandFiles.ts";
export { Notifier, notifierLayer, notify } from "../server/notifier/notifier.ts";
export { type Ai, AiService, type Question } from "../server/ai.ts";
export { liveVoiceTools, type NemotronOptions, TranscribeFailed, VoiceTools, type Transcript } from "../server/voiceTools.ts";
// A big local model's turn on the machine's heavy-run lock, held while it is loaded (server/modelTurn.ts). From 5.4.0.
export { modelsLock, modelTurn, TurnNotTaken, type TurnOptions } from "../server/modelTurn.ts";
export { NEMOTRON_MAX_SECONDS, PIECE_SECONDS, type SpeakerSegment, type Speakers, speakerWords, turnsMarkdown } from "../server/voicePieces.ts";
export { getMeta, overwriting, transaction, type Db, bumpMeta, schemaVersion, setMeta, readOnlyAddress } from "../server/archive/db.ts";
export { emptyCounts, type ImportCounts, type EventCounts } from "../server/connectors/counts.ts";
export { EXPORTS_FOLDER } from "../server/archive/mediaPaths.ts";
// A run's own work folder in the archive's folder, those stopped runs left cleared (server/workFolder.ts). From 5.29.0.
export { openWorkFolder } from "../server/workFolder.ts";
// A service one module offers and another asks for (server/modules/serviceKey.ts): the offerer declares it, its shape
// and its tag, in its own files; the asker keeps its own copy of the shape and makes the same tag with the same key.
// The core names none of them.
export { serviceKey, type ServiceKey } from "../server/modules/serviceKey.ts";
// What a module gives the privacy check of its own private names (its guardNames.ts, found by its place;
// server/privacyScan/moduleNames.ts): the shapes alone, as types, since that file is loaded by the privacy check alone
// and must bring none of the core with it.
export type { Dictionary } from "../server/privacyScan/scan.ts";
export type { GuardNames, GuardNamesPart } from "../server/privacyScan/moduleNames.ts";
export { CROWD_SELF, CROWD_FIRST, CROWD_LAST } from "../server/fixtures/madeUpNames.ts";
export { atomicWrite, isMissingFile, writeOnce } from "../server/files.ts";
export { parseRange, sendRanged } from "../server/byteRanges.ts";
export { hashedPath, type InPlaceMedia, keepByHash, type KeepMedia, LIVE_FOLDER, MediaLedger, type MediaType, keepInPlace, mediaTypeOf, type StoredMedia, unpackFirst } from "../server/connectors/media.ts";
// A tag a module's own page gets in its html's head (its declaration's `page.head`; server/modulePages.ts).
export type { PageHeadTag } from "../server/modulePages.ts";
// A module's own database as the core opens it (server/modules/store.ts), for a command of the module's that writes it
// outside the server: its file in the archive's folder, and the open that brings its schema up to date and, once, takes
// its rows over.
export { moduleDatabaseFile, moduleFolder, openModuleDatabase } from "../server/modules/store.ts";
export { run, spawnScoped, RunFailed } from "../server/childProcess.ts";
// The Keychain, for a module's secrets (a sign-in's refresh token, an OAuth client): the core's one door to it, which
// refuses off macOS; a module never calls `security` itself (server/keychain.ts).
export { keychainStore, memoryStore, SecretStoreError, type SecretStore } from "../server/keychain.ts";
// The same door for a secret kept as plain text, and where this archive keeps its sign-ins, for a sentence. From 5.56.0,
// as is tailnetOrigin.
export { secretTexts, signInsPlace, type SecretTexts } from "../server/keychain.ts";
export { phoneOrigin } from "../server/hostNames.ts";
// A one-time card typed into the checkout tab of the export browser while an agent's session holds it, by the site host bridge's checks (docs/site-host.md's "The card fill"). From 5.25.0.
export { CardFillRefused, fillCard, type CardBox, type CardFilled, type CardRule, type OneTimeCard } from "../server/siteHost/cardFill.ts";
export { runMain, runPromise, runBackground } from "../server/effectRuntime.ts";
// A wait for a time by the wall clock, which a machine asleep does not make late (server/sleepUntil.ts). From 5.26.0.
export { sleepFor, sleepUntil, WAKE_STEP_MS } from "../server/sleepUntil.ts";
// How long a module's work waits for his photos to be loaded (the photos module's load of his library) before it goes on
// without them: one wait for every module that waits on them. From 5.30.0.
export const PHOTOS_WAIT_MS = 30 * 60_000;
export { ZipFile, zipBytes, type ZipInput, type ZipEntry, writeZip } from "../server/connectors/zip.ts";
export { acceptLanguage, addDays, dayKey, dayStart, isoAt, LOCALE, TIME_ZONE, timeOfDay, wallClock, wallClockNear, daysBetween, isDay, isMonth, monthDays, monthKey, monthRange, zonePlace, relativeDay, durationText } from "../src/time.ts";
export { decodeEntities } from "../server/html.ts";
// What the browser's tab says on every page of the archive, a connector's own sign-in page among them. From 5.32.0.
export { ARCHIVE_TITLE } from "../server/tabTitle.ts";
export { dateText, timeText } from "../viewer/format.ts";
export { dayOf, only, MOST_FACET_VALUES, type Page, type Reads, type Tab, type VolumeAsk, chartBuckets, edgesJson, namesOf, peopleOf, volumeAnswer, withEach } from "../server/viewer/tab.ts";
export { sourceTab, type SourceRow, type ChoiceFilter } from "../server/viewer/sourceTab.ts";
export { countsText, type PushCounts } from "../server/calendar/sink.ts";
export type { EventOwner, OwnerDetail } from "../server/calendar/owners.ts";
export type { CalendarRow } from "../server/calendar/rows.ts";
export type { EntryWhere } from "../server/calendar/where.ts";
// What a module's own kinds of event are declared with (ModuleConnectors' `kinds`): an event of one, and its check, and
// the core's field checkers a check is written with, each naming the field wrong and never quoting its value; and what
// its `apply` is handed of an import (HandedEvent: its own events and the envelope's tallies).
export { type EventCheck, type HandedEvent, type OwnEvent, absolute, bool, contentFree, count, day, oneOf, optional, ordered, text, time } from "../server/connectors/contract.ts";
export { CONTENT_TOOL, defineTool, ToolRefused, WithImages, type AgentTool, type ModuleAgents, type ToolCall } from "../server/mcp/tool.ts";
export { endingAt, entryTimeFields, placedOnDay, placedScope, placeEntry, statedTime, toldAtOf, type EntryTime, type Placed, type TimeBasis } from "../server/mcp/entryTime.ts";
export { TIME_BASES } from "../server/calendar/rows.ts";
export { Schema } from "effect";
export type { CalendarEvent, CalendarKind, DayNames, KindCards, KindOption, KindOptions, KindTotal } from "../viewer/console/calendar/kind.ts";
export { quoted, type BrokenReference, type ChangeDescriber, type ChangeReader, type LoggedChange, type UndoConflict, type UndoRefusal, Changes, KEEP_DAYS, UndoConflictError } from "../server/archive/changes.ts";
export { type FieldChange, type PersonChange, type ChangesetInfo } from "../src/changeLog.ts";
export { parseBackupName, sameBackup, checkedCopy, nasCopies, writeBackupNote } from "../server/archive/backups.ts";
export { quietLooks } from "../server/modules/quietLooks.ts";
export { CHANGE_LOG_TABLES, type Row as LoggedRow, type TableSpec } from "../server/archive/changeTables.ts";
export { type Added, type Applied, type EditFailure, type EditMeta, type EditRow, type OwnTableRows, type TableEditor, type Undone, undoneInLog } from "../server/edits/editor.ts";
export { instantOf, NOTE_MOST, wallParts, wallText } from "../server/edits/values.ts";
export { EDITS_API, type EditChoice, type EditDone, type EditField, type EditOption, type OptionsAnswer, type EditsAnswer, type EditState, type EditValue, type FieldState, type LocksAnswer, type OwnRows, type RowValues } from "../viewer/editWire.ts";
export { contentReadsOf, type ReadScope, readerFromEnvironment, type ContentReadRow } from "../server/archive/contentLog.ts";
export { EventOrderError } from "../server/connectors/eventOrder.ts";
export { phoneCountry } from "../server/phoneCountry.ts";
export { type CommandChecks, type CommandOutcome, type ConnectorCommand, type ConnectorEvent, type ConnectorManifest, type Emit, type HistoryOptions, type ObtainStep, type SyncOptions } from "../server/connectors/contract.ts";
export { type ConnectorHost, ImportFailedError, type ImportResult, loadRegistry } from "../server/connectors/host.ts";
export { expandHome, jsonLines } from "../server/connectors/lines.ts";
export { agentGivenPath } from "../server/privacy/agentPaths.ts";
export { settled, type Change as FolderChange, type Changes as FolderChanges } from "../server/connectors/settled.ts";
export { NotConnectedError } from "../server/connectors/sync.ts";
export { moduleApi, CONTENT_API, CONVERSATION_PAGE, type Cell, type ContentLink, type ContentText, type DetailField, type FacetValue, type FacetsAnswer, type Filters, type Grain, type KindSpec, type KindsAnswer, type LinkCell, type PageCell, type Row, type RowDetail, type RowsAnswer, type ViewLink, type VolumeAnswer } from "../viewer/wire.ts";
export { viewerReads } from "../server/viewer/connection.ts";
export { type BucketEdge } from "../server/viewer/buckets.ts";
export { Memo } from "../server/viewer/memo.ts";
export { type ConnectorStatus, type LiveState } from "../src/connectorStatus.ts";
export { writtenTag } from "../src/tags.ts";
// A model's quote of his writing kept only as his text has it, word for word (src/quote.ts). From 5.17.0.
export { QUOTE_SPAN_MOST, quoteIn } from "../src/quote.ts";
// A moment kept as its date and clock time read as the Events calendar's day it is in, and back. From 5.34.0.
export { calendarDateOf, calendarDayAt, calendarDayOf, calendarDayStart } from "../src/calendarDay.ts";
export { changesCommand, changesetLine, printChangeset, when } from "../server/archive/changesCli.ts";
// The core's locks and SQLite copy its passes outside the server hold and make: a lock held for a pass's scope (the
// warehouse's, the transcripts'), whether a lock's holder is still running (the conversations' copies), and a database's
// checked copy (VACUUM INTO and its integrity checked, as the backups make them; the transcripts' stores).
export { KEEP_DAILY, nasLine, openNasRestic, readNasStatus, Restic, type Snapshot, TRANSCRIPTS_TAG, holdLock } from "../server/archive/nasBackup.ts";
export { bringBackExport, type ExportFile, hashedFiles, keptSnapshotOf, type LeftExport, newestKeptSnapshot, readLeftExport, readLeftExports, removeExport, restoreExport, snapshotFileHash, writeLeftExport } from "../server/archive/nasExports.ts";
export { redactText } from "../server/archive/redact.ts";
export { combineNotes, freeText, normalizeNote, normalizeTag } from "../server/archive/textFields.ts";
export { type ExportFeed, type JobFeed } from "../server/sources/sources.ts";
export { isAlive } from "../server/alive.ts";
export { THIS_MACHINE } from "../server/machine.ts";

// The site host (docs/site-host.md): a session with the Linux machine a module's visits to social sites run on, ssh's
// arguments for it, the lock an export round's files come home in, and the vault's hand-over of a site's sealed login
// with how each sign-in ended. From 5.54.0, as are the exports below to the mail's.
export { BROWSER_CALL_MS, type Look, SiteHostFailed, type SiteSession, siteSession, sshArgs } from "../server/siteHost/session.ts";
export { newLockKeys, unlockFile } from "../server/siteHost/remote/lock.ts";
export { fillAnswer as loginFillAnswer, handOver as handOverLogin, localBridgeKeyFile, recordAnswer as recordLoginAnswer } from "../server/siteHost/vault.ts";
export { signInOnThisMachine } from "../server/siteHost/signInDoor.ts";
// A browser tab read by its semantic outline, the logins handed to a round's bridge, and the tools a round is given in
// place of a browser of its own.
export { Tab as BrowserTab } from "../server/siteHost/remote/browser.ts";
export { handedLogins, type LoginSource } from "../server/siteHost/remote/login.ts";
export { hashed as hashedDownloads, ROUND_FILES, type RoundBridge, roundBridge, type BridgeOptions as RoundBridgeOptions, type RoundRules } from "../server/siteHost/remote/bridgeCore.ts";
// The export browser (docs/data.md's "Exports on this Mac"), taken under its hold for one job at a time, and a form on
// a site driven in a tab of it.
export { endpointOf as exportBrowserEndpoint, type ExportBrowser, exportBrowser, openByHand as openExportBrowserByHand } from "../server/exportBrowser/browser.ts";
export { prepareStorage as prepareExportBrowserStorage } from "../server/exportBrowser/storage.ts";
export { takeExportBrowser } from "../server/exportBrowser/hold.ts";
export { SESSION_MINUTES as AGENT_SESSION_MINUTES } from "../server/exportBrowser/agents.ts";
export { clientsOf as exportBrowserClients } from "../server/exportBrowser/clients.ts";
export { drivePage as driveExportBrowserPage, type PageDriver, type RobotBox } from "../server/exportBrowser/driver.ts";
// What only the browser's owner can give (a code, a puzzle), asked of them on their phone while the job that holds the
// browser waits, and what a page a round stopped at asks. From 5.57.0.
export { ownerStop as exportBrowserOwnerStop, type OwnerStop as ExportBrowserStop, type OwnerStopEnd as ExportBrowserStopEnd, type StopSite as ExportBrowserStopSite } from "../server/exportBrowser/ownerStop.ts";
export { stopLook as exportBrowserStopLook } from "../server/exportBrowser/ownersSignIn.ts";
export type { OwnersAsk } from "../server/siteHost/remote/ownerAsks.ts";
export { tickBox as tickExportBrowserBox } from "../server/exportBrowser/tick.ts";
// The owner's iPhone over its cable (docs/iphone.md): whether it is unlocked, and the exit code of a command that is
// due but found it locked.
export { phoneUnlocked } from "../server/iphone/device.ts";
export { PHONE_LOCKED_EXIT } from "../server/iphone/onCable.ts";
// The owner's email, asked of mail-axi with the caller's own key (server/mailAxi.ts).
export { type Mail, MAIL_KEY, mailAxi, MailFailed, type MailFound, MASKED_LINK } from "../server/mailAxi.ts";

// The SDK's version, its major (on its way out: a module names no major), and the name a module imports it by (src/sdkVersion.ts).
export { SDK_MAJOR, SDK_NAME, SDK_VERSION } from "../src/sdkVersion.ts";

/** What every module is given as the core loads it. */
export interface ModuleContext {
  /** The archive's folder (server/dataHome.ts): a module keeps its files in there, in a folder of its own (modules/<id>/). */
  readonly folder: string;
}

/** What a module with a database of its own (ModuleDefinition's `database`) is given besides: that database, open. */
export interface ModuleStore extends ModuleContext {
  /** Its database, open, its schema up to date (server/modules/store.ts); the core closes it as the server stops. */
  readonly db: DatabaseSync;
}

/**
 * The core's calendar as a module reaches it, for the rows pushed in its name (server/calendar/sink.ts; docs/events.md's "The
 * calendar"): what its imports bring is pushed for it, from what `apply` answers (ModuleConnectors); a module whose
 * store is written outside the server pushes its rows itself (`replace`: rituals, whose store ritualctl writes). While
 * the archive, and the calendar with it, could not be opened, it throws the archive's error.
 */
export interface ModuleCalendar {
  /** Adds or brings up to date these rows of the module's, leaving its others as they are. What it did. */
  push(rows: readonly CalendarRow[]): PushCounts;
  /**
   * Makes the module's rows these and no others, in one transaction: each added, brought up to date or left as it is,
   * and the rest forgotten; with `scope`, only the rest of those kinds (and those days) are forgotten (friend map's
   * calls, or a day's summaries). What it did.
   */
  replace(rows: readonly CalendarRow[], scope?: { readonly kinds?: readonly string[]; readonly days?: readonly string[] }): PushCounts;
  /**
   * Takes rows out for good, in one transaction, their bytes overwritten and the WAL checkpointed: a delete leaves nothing
   * behind. The core's record of the tables' edits of those rows is blanked with them (each edit kept only as that it
   * was, marked erased, with no Undo), so a row forgotten here is not meant to come back: one to push again later is
   * taken out by `replace`.
   */
  forget(keys: readonly Pick<RowKey, "origin" | "nativeId">[]): void;
  /**
   * The calendar's rows under `keys`, any module's, as they stand now (a key is a row's module, origin and the source's
   * own id, as the agents' calendar_day gives it for each row: its `entry`), in the keys' order, a key with no row left
   * out: for a module that keeps something of another's rows by their keys (a photo attached to one), to know the row
   * is there and when it is. Rows carry no content, so this reads none.
   */
  rowsAt(keys: readonly RowKey[]): CalendarRow[];
  /**
   * The calendar's moments, any module's, of the kinds `kinds` (every kind when left out) that overlap [from, to) (ms),
   * by when each began: for a module that reads what else happened over a span (the day reconcile's nights of sleep,
   * calls and hangouts). Rows carry no content, so this reads none. From 5.19.0.
   */
  rowsBetween(from: number, to: number, kinds?: readonly string[]): CalendarRow[];
  /**
   * The names of the people `ids` a row of the module `module` names (its `people`, in that module's own ids), as that
   * module names them on the calendar (friend map's: a person's first alias, else their name), an id it names none of
   * left out, and none at all of a module that is off or names nobody: for a module that reads another's rows and says
   * or matches who was at them (the day reconcile: a plan whose title names someone at a hangout, and the event a detail
   * he told is about). Names are personal (docs/privacy.md): any agent holding a key he made may read them, cloud
   * models included, and they never go public. From 5.24.0.
   */
  peopleNamed(module: string, ids: readonly number[]): Record<number, string>;
  /**
   * Sets where each entry (any module's row, by its key) happened to `where`, or takes it off (null), as this module's:
   * the calendar's copy of the places a module keeps (server/calendar/where.ts, the places module's Where), which every
   * reader of the calendar reads an entry's Where from (calendar_day's rows). Kept by the key, not the row, so a rebuild
   * keeps it, and a row forgotten for good takes its place with it. One provider of places at a time: the last module to
   * set an entry's place has it, and a reader reads only those of a module that is on; taking one off takes off only
   * this module's. From 5.35.0.
   */
  setWhere(places: ReadonlyArray<{ readonly key: RowKey; readonly where: EntryWhere | null }>): void;
  /** Makes this module's copy of places (setWhere) these and no others, in one transaction: what it keeps, copied whole as it starts. From 5.35.0. */
  replaceWhere(places: ReadonlyArray<{ readonly key: RowKey; readonly where: EntryWhere }>): void;
}

/** The connectors' host as a module reaches it (server/connectors/host.ts): what each connector is doing, and the live ones that can send. */
export interface ModuleHost {
  /** Every connector (each a module's), on or off, with its last run and, for a live one, how it is doing. */
  statuses(): Promise<ConnectorStatus[]>;
  /** The live connectors that can send, each with its platform and how it is doing. */
  sendingPlatforms(): Array<{ platform: string; connector: string; state: LiveState }>;
  /** Every connector's manifest (each a module's). */
  manifests(): ConnectorManifest[];
  /** The live connector that sends on `platform` while it runs, or null. */
  sender(platform: string): ConnectorSender | null;
}

/** A live connector a send is handed to (server/connectors/sync.ts's SyncRunner). */
export type ConnectorSender = Pick<SyncRunner, "command" | "state" | "describe" | "entry">;

/** What the running archive lends a module's routes, services and hooks. */
export interface ModuleLive {
  readonly calendar: ModuleCalendar;
  /** The connectors' host. Throws the archive's error while the archive is not open. */
  readonly host: ModuleHost;
  /** The trail of content reads (server/archive/contentLog.ts), the core's: every read of the module's content goes in it. */
  readonly contentLog: Pick<ContentLog, "record">;
  /**
   * Runs `work` with the live sync of every connector of `platforms` stopped, and starts again each that was running,
   * with its settings as they are then (server/connectors/host.ts): so no pass under way writes while `work` changes
   * what that sync keeps. Throws the archive's error while the archive is not open.
   */
  readonly pausingLive: <T>(platforms: readonly string[], work: () => Promise<T>) => Promise<T>;
}

/** A module's database, which the core opens and keeps (server/modules/store.ts). */
export interface ModuleDatabase {
  /** Its file's name, kept in modules/<id>/ of the archive's folder ("exercise.sqlite"). */
  readonly file: string;
  /** Each moves the schema one version forward, run in order with the archive's runner; never edit one that has shipped, add one. A `meta` table is the core's, there before them. */
  readonly migrations: readonly string[];
  /**
   * For a database whose schema its own runner brings up (friend map's archive, with migrations of its own since
   * before it was a module): opens the file at `file` in the archive's folder `folder` and brings it up to date, in
   * place of `migrations`, which it leaves empty. A database it will not open (one not yet where it belongs) it throws
   * for, and the module is broken.
   */
  readonly open?: (file: string, folder: string) => DatabaseSync;
  /** For one that opens itself (`open`): the schema version its open brings it to, so `migrate` knows it is behind. */
  readonly version?: number;
  /**
   * The read-only connection the viewer's tables read the database on (sdk/server.ts's `tabs`, Reads' `modules`):
   * by default read-only and query_only; friend map's also unable to read content, as its SQL runner is.
   */
  readonly reads?: (file: string) => DatabaseSync;
  /**
   * For a dry run of an import of `platform` (server/archive/dryRun.ts): the copy in memory of the database at `file`
   * the import is applied to, in place of a copy of every row (friend map's: only the platform's records, none of
   * their content).
   */
  readonly dryRun?: (file: string, folder: string, platform: string) => DatabaseSync;
  /**
   * What `npm run archive -- migrate` says of the database once it is up to date, after the schema's own line: what
   * its migrations made of the rows (friend map's: what became of Met and Lives), each a line.
   */
  readonly migrated?: (db: DatabaseSync) => string[];
  /**
   * One-time moves of the module's data the core runs by name, before the database is opened
   * (`npm run archive -- migrate <name> [--apply]`): for a schema step that needs files moved first, which its migration
   * refuses to take until they are (friend map's media warehouse). Each runs on the database's file in the archive's
   * folder, a dry run unless `apply`, and says what it does as it goes.
   */
  readonly oneTimeMoves?: { readonly [name: string]: (file: string, folder: string, options: { apply: boolean }) => Promise<void> };
}

/** One import, or one batch of a live sync, as the host applies it. */
export interface AppliedSource {
  /** Its row in the module's `source` table, which the host keeps. */
  readonly id: number;
  readonly platform: string;
  /** What kind of source it is: an export, an app's database, or a live connector's batch. */
  readonly kind: "export" | "app-db" | "live";
  /** When its events were read. */
  readonly seenAt: number;
  /** The archive's folder, which a copy's file is kept relative to when it is inside it. */
  readonly folder: string;
  /** A dry run's: applied to a copy in memory, with no file kept, so what it names is not looked for on disk. */
  readonly rehearsal?: boolean;
}

/**
 * A module's connectors, which the core's host runs (server/connectors/host.ts). `Own` is the kinds of event its
 * connectors write beside the envelope's (server/connectors/contract.ts), each declared with its check in `kinds` (none
 * by default): its `apply` is handed those and the envelope's tallies, so it reads its own by their kind (friend map's
 * chats; the made-up garden's rain readings, server/fixtures/garden/readings.ts). `Counts` is what its `apply` counts of an import beyond what every import counts
 * (server/connectors/counts.ts's ImportCounts: its events by kind and its tallies), none by default:
 * friend map's chats, accounts, messages and calls. A module declares them as `ModuleConnectors<Own, Counts>`, which
 * its `connectors` takes.
 */
export interface ModuleConnectors<Own extends OwnEvent = never, Counts extends object = Record<never, never>> {
  /** Each connector: its manifest, and the file the host runs in a process of its own (`main`, absolute; sdk/connector.ts). */
  readonly connectors: ReadonlyArray<{ readonly manifest: ConnectorManifest; readonly main: string }>;
  /**
   * The kinds of event its connectors may write beside the envelope's, each with its check, which the host runs on every
   * event of the kind one of this module's connectors writes (never another module's): what is wrong with the event as
   * the connector wrote it, in words naming the field and never quoting a value, or null (as the core's field checkers,
   * which this file hands on, say it). A kind the envelope has (`tally`, `progress`, `checkpoint`, `state`,
   * `send-result`) breaks the module at load (server/modules/loader.ts).
   */
  readonly kinds?: { readonly [K in Own["kind"]]: EventCheck };
  /**
   * Applies one import's (or one batch's) checked events to the module's database, inside the host's transaction of it:
   * the counts for the import's record (emptyCounts, and its own beside them), kept as it answers them (a live run's,
   * its batches' added up: every number at any depth), and the calendar rows of what it added or changed, which the
   * core pushes once the transaction has committed. With `replace` (5.3.0), the rows are instead every row of the
   * module's within that scope, as ModuleCalendar's `replace` takes them (of those kinds, and with `days` those days'
   * summaries), and the module's others there are forgotten: for a module whose import can take a row away (sleep's
   * nights, two of which a session joins). The module's database holds the host's `source` and `connector_state`
   * tables (CONNECTOR_TABLES among its migrations).
   */
  readonly apply: (
    events: Iterable<HandedEvent<Own>>,
    db: DatabaseSync,
    source: AppliedSource,
  ) => { counts: ImportCounts<Counts>; rows: readonly CalendarRow[]; replace?: { readonly kinds?: readonly string[]; readonly days?: readonly string[] }; afterCommit?: () => void };
  /**
   * What an import (or its dry run) says of its own counts, a line each, after the core's lines for its events by kind
   * and before those for its tallies (friend map's messages, accounts and chats, calls, reactions and attachments). It is
   * handed the counts its `apply` answered for the import, as the import's record keeps them. Left out, an import says
   * only the core's lines.
   */
  countsSaid?(counts: ImportCounts<Counts>): readonly string[];
  /**
   * Options of `npm run archive -- import` (and its dry run) that are settings of an import of one of its connectors,
   * by name (friend map's `contacts`, `--contacts <address book>`): what the option's value makes of the import's
   * settings, over `--settings`, and the lines the command list says of it under `import`, as it prints them. Each is a
   * string option, parsed with the archive's own; one given for another module's connector stops the import.
   */
  readonly importOptions?: { readonly [name: string]: { readonly settings: (value: string) => Record<string, unknown>; readonly help: string } };
  /** Why connector `connector`'s history import cannot run now (friend map's: a Messenger chat still under its old key), or null. */
  readonly before?: (connector: string, db: DatabaseSync) => string | null;
  /** After a history import of one of its connectors: what it does then (friend map's people rules), and the lines the import command says of it. */
  readonly afterImport?: (result: { connector: string; platform: string; sourceId: number }, settings: Record<string, unknown>, db: DatabaseSync) => Promise<readonly string[]>;
  /** What else a dry run's import `sourceId` into the copy `db` would do, in lines (friend map's: the calls it would add). */
  readonly dryRunSaid?: (db: DatabaseSync, sourceId: number) => readonly string[];
  /** As this process takes the live connectors on (the live bridges' lock), and as it stops them, given the module's database. */
  readonly live?: { readonly onOwn?: (db: DatabaseSync) => void; readonly stop?: (db: DatabaseSync) => Promise<void> };
  /** Settings every connector of the module runs with beyond its file's (the tombstones of what was deleted), read as it starts. */
  readonly settings?: (db: DatabaseSync) => Record<string, unknown>;
  /**
   * What the module holds now that each connector first brought, for the Sources tab: how many of each kind of thing,
   * which the tab lists the most first, those as many in the order given.
   */
  readonly brought: (db: DatabaseSync) => ReadonlyArray<{ readonly connector: string; readonly kind: string; readonly count: number }>;
  /**
   * The words for one and for many of a kind `brought` counts, by kind, which the Sources tab says its count with ("1
   * message", "12 messages"); a kind with none it says by the kind's own word ("rain-reading").
   */
  readonly broughtNouns?: { readonly [kind: string]: { readonly one: string; readonly many: string } };
  /**
   * What the module holds that still waits for its own work, by connector, for the Sources tab, read afresh each time it
   * is asked (so it is a count cheap to make): how many of a thing, with its words for one and for many ("email whose
   * attachments wait to be read"). A thing with none is left out, and the tab says nothing of it (5.14.0).
   */
  readonly waitingWork?: (db: DatabaseSync) => ReadonlyArray<{ readonly connector: string; readonly count: number; readonly one: string; readonly many: string }>;
  /**
   * Where its connectors that keep copies of their sources' files keep them (a manifest's `keepsCopies`: the agents'
   * session files), given the archive's folder: a folder of the module's own, each platform's in a folder under it.
   * Left out, modules/<id>/copies.
   */
  readonly copies?: (folder: string) => string;
  /**
   * Where its connectors keep the media they copy (HistoryOptions' `mediaDir`), when the module has a store of its own
   * (friend map's media warehouse), given the archive's folder. Left out, data/platform-exports.
   */
  readonly mediaFolder?: (folder: string) => string;
  /**
   * Before a history import's transaction, holding no lock on the database, with the import's checked events: what the
   * module keeps of the files they name, so its `apply` writes rows only for files it holds. A throw fails the import,
   * leaving the database as it was. Not run for a dry run or a live batch (whose connector stores as it reads).
   */
  readonly keepFiles?: (events: Iterable<HandedEvent<Own>>, db: DatabaseSync, source: AppliedSource) => Promise<void>;
  /**
   * After `keepFiles` and before a history import's transaction, holding no lock on the database: what tells which of
   * the import's events the database already holds whole, for a module whose connector reads its source whole each time
   * (friend map's Messages), so its `apply` holds the lock only for what is new (5.61.0). `holds` is asked of each
   * event in order, writing nothing; one it says true of is never handed to `apply`, so it says true only when applying
   * it would change nothing, whatever the import's events before it do. `counts` is what it counted of those, read
   * after the last and added to what `apply` answers. Asked for a dry run too; not for a live batch.
   */
  readonly alreadyHeld?: (db: DatabaseSync, source: AppliedSource) => { holds(event: HandedEvent<Own>): boolean; readonly counts: ImportCounts<Counts> };
}

/**
 * The `source` and `connector_state` tables the host keeps a module's imports in (server/archive/db.ts has the archive's
 * own, the same): a module with connectors puts this among its migrations.
 */
export const CONNECTOR_TABLES = `
  CREATE TABLE source (
    id INTEGER PRIMARY KEY,
    platform TEXT NOT NULL,
    connector TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('export', 'app-db', 'live')),
    label TEXT NOT NULL,
    content_sha256 TEXT,
    started_at INTEGER NOT NULL,
    finished_at INTEGER,
    status TEXT NOT NULL CHECK (status IN ('running', 'ok', 'failed')),
    counts_json TEXT,
    error TEXT
  );
  CREATE TABLE connector_state (
    connector TEXT PRIMARY KEY,
    status TEXT NOT NULL CHECK (status IN ('idle', 'running', 'error')),
    last_run_at INTEGER,
    last_ok_at INTEGER,
    last_error TEXT,
    last_error_at INTEGER,
    failures INTEGER NOT NULL DEFAULT 0,
    retry_after INTEGER,
    cursor_json TEXT
  );
`;

/**
 * A module's answers for the rows pushed in its name (server/calendar/owners.ts; docs/events.md's "The calendar"): the two hooks
 * the Events pages ask the owner of a row through, and every row it would push now, for the calendar's rebuild and the
 * drift check (`npm run archive -- calendar check`).
 */
export interface ModuleEvents extends EventOwner {
  /** Every calendar row the module's store holds now, as they are pushed. */
  rows(): CalendarRow[];
}

/**
 * A module's lines of the privacy policy (server/privacy/policy.ts's tiers), written into docs/privacy.md with the
 * core's. Its data is open unless it identifies or locates a person (personal) or the captain named it sensitive: a
 * module lists under `sensitive` only what he named.
 */
export interface ModulePrivacy {
  /** The sensitive tier: what of its data the captain named sensitive (his messages with other people, his Hidden album's pictures), and every copy that holds it. */
  readonly sensitive?: readonly string[];
  /** What holds its sensitive data to the rule. */
  readonly sensitiveGuards?: readonly string[];
  /** The personal tier: what of its data identifies or locates a person (real names, other people's accounts and contact details, the owner's email addresses, street addresses). */
  readonly personal?: readonly string[];
  /** The open-to-public tier's held back: the owner's own writing and his medical records and results, which agents read, no commit holds and nothing public shows unless he picks a piece. */
  readonly heldBack?: readonly string[];
  /** The rest of its open data: the index of what happened, names of things, times, counts and measurements. */
  readonly open?: readonly string[];
  /** What holds its personal and open-to-public data where they belong (what reads them, what is logged, what it never sends or pushes). */
  readonly guards?: readonly string[];
}

/** A module's made-up data, for `npm run testing-data` (server/fixtures/testing-data.ts) and the tests; never anyone's. */
export interface ModuleFixtures<S extends ModuleContext> {
  /** What it writes, in a few words, for the command's summary: "made-up health results, for the Medical record page". */
  readonly what: string;
  /**
   * Writes it into the testing folder `dataDir`, and for a module with a database into that (`store.db`); with `crowd`
   * (`npm run testing-data -- --crowd` or `--long`), a made-up crowd for the map views where the module has one. `months`
   * (`--months=3`, with `--crowd`) asks for a crowd that goes back only that far: a module whose crowd is long writes
   * its last months alone, and any other may leave it.
   */
  readonly write: (dataDir: string, store: S, options?: { readonly crowd?: "crowd" | "long"; readonly months?: number | undefined }) => Promise<void>;
  /**
   * What it writes once every module's made-up data is in (5.41.0), through the services the modules offer, built as the
   * server builds them and read as its work reads them (`Effect.serviceOption`): the location history's walks, kept as
   * the exercise module's workouts, as its work keeps them once the server runs. `npm run testing-data` runs it, after
   * every module's `write`, with the testing folder's archive open, before it builds the calendar.
   */
  readonly settle?: (store: S) => Effect.Effect<void, Error>;
}

/**
 * Something a module installs outside the server and the archive's folder (its ModuleDefinition's `outside`), said so it
 * is known without the module's own command line (SDK 1.5.0; nothing in the core undoes
 * it): a launchd agent and each of its `files`, the launcher it runs, say (each a file, never a folder, absolute or from
 * the home folder with ~/), or a thing only the person can undo (a Full Disk Access entry, a Keychain item, a phone
 * Shortcut).
 */
export type OutsideThing =
  | { readonly kind: "launchd"; readonly label: string; readonly files?: readonly string[] }
  | { readonly kind: "by-hand"; readonly what: string };

/**
 * What a module's module.ts declares, as its default export, through defineModule. `S` is what it is given: the archive's
 * folder, and its database when it declares one. `Own` is the services its own Layer offers, which its routes may
 * yield; another module's service, or the core's, a route asks for optionally (Effect.serviceOption), so it lives
 * without it when that module is off. `Events` and `Counts` are its connectors' own kinds of event and what an import
 * of theirs counts of its own (ModuleConnectors), none by default: carried so that what a module declares keeps them.
 */
export interface ModuleDefinition<S extends ModuleContext = ModuleContext, Own = never, Events extends OwnEvent = never, Counts extends object = Record<never, never>> {
  /** Its slug: the name of its folder under modules/, or, for a module kept in a folder of its own beside the checkout, what its package.json's name gives (server/modules/installed.ts). */
  readonly id: string;
  /**
   * Read by nothing since 5.7.0, and going at contract 6: a module names no major of the SDK. Its manifest states the
   * lowest version it runs on (`lifeArchive.sdk`, `>=5.7.0`), and one written for another major is refused
   * (docs/modules.md's "The SDK's version").
   * A module written before 5.7.0 may still say the major it was written for.
   */
  readonly sdk?: number;
  /** Its own database, which the core opens for it. */
  readonly database?: ModuleDatabase;
  /** Its connectors, which the core's host runs, their imports applied to its database. */
  readonly connectors?: ModuleConnectors<Events, Counts>;
  /** What it answers at MODULES_API/<id> and under it: one route, an Effect program per request (server/jsonApi.ts). */
  readonly routes?: (context: S & ModuleLive) => Route<RouteError, Own>;
  /** The services it offers the other modules, as a Layer: each a tag made by serviceKey (another module asks for it by the same key), or one of its own. */
  readonly services?: (context: S & ModuleLive) => Layer.Layer<Own>;
  /** Its answers for the rows pushed in its name into the calendar, and every row that would be pushed now. */
  readonly events?: (context: S & ModuleLive) => ModuleEvents;
  /**
   * Its own work while the server runs, begun once the server answers at its routes, in a fiber of the server's
   * scope, interrupted as the server stops, with the services its own Layer offers: rituals' watch on its store, which
   * ritualctl writes outside the server, pushing its rows into the calendar as it changes; the inspirations' previews.
   */
  readonly work?: (context: S & ModuleLive) => Effect.Effect<void, never, Own>;
  /**
   * What it does when rows of the calendar are erased for good (ModuleCalendar's forget, by any module, itself
   * included): for a module that keeps something of rows by their keys (an entry's place, a photo or link attached to
   * one), so it takes its own of those keys out, and a later row given the same key inherits none of it. By the
   * captain's rule of 18 November 2026, an erased entry leaves only a trace that it was. Called once as the module starts;
   * what it answers is called with the keys erased, within the calendar's write, after their rows are gone and before
   * it commits: what it throws undoes the erase, and the erasing module's forget throws it, so the erase can be tried
   * again whole. It writes nothing to the calendar, and is asked by every process that may erase. From 5.48.0.
   */
  readonly rowsErased?: (context: S & ModuleLive) => (keys: readonly RowKey[]) => void;
  /**
   * The owner's nights, for a module that keeps them: each night's main sleep (when he fell asleep and woke, a doze at
   * either end left out) and how long he slept, keyed as its row in the calendar, never a nap. The core reads them to
   * settle when each day closes (src/dayCloses.ts): a day closes at a tentative 06:00 the next morning until that
   * morning's night is in. Called once as the module starts, answering a function the core calls whenever the closes
   * are worked out again: as the archive opens and after each of its imports, in every process that imports. What it
   * throws leaves the closes as they were. From 5.51.0.
   */
  readonly nightsSlept?: (context: S & ModuleLive) => () => readonly NightSlept[];
  /**
   * For a module that files by the calendar's days itself (a raw folder named for its day, a tick kept on its date):
   * re-files what began between a day's old close and its new one (DayRefile: the earlier of `from` and `to` up to the
   * later), each thing onto the day its start is in now, through the module's own write path, when `apply`; else only
   * says what it would. Answers what it did or would do, a line each, in words a person reads; fails for what it could
   * not do, and is asked again later, so a re-file asked twice does nothing more. Called once as the module starts,
   * answering a function the server calls for each day whose close moved (server/calendar/refile.ts), one at a time in
   * the modules' order, and `npm run archive -- refile <day>` calls with `apply` false. From 5.52.0.
   */
  readonly refileDay?: (context: S & ModuleLive) => (refile: DayRefile, apply: boolean) => Effect.Effect<readonly string[], Error>;
  /** Its tables (server/viewer/sourceTab.ts over its own rows of the calendar, each naming this module as its `module`), each listed in the Events page's Tables after the core's. */
  readonly tabs?: readonly Tab[];
  /**
   * Its answers for editing its tables' rows (server/edits/editor.ts; docs/modules.md's "Editing a table"): an editor for
   * each table of its that declares fields to edit (sourceTab's `edits`), which writes each edit through its own path,
   * keeps a change to an imported row as a correction beside it, and pushes the row into the calendar.
   */
  readonly edits?: (context: S & ModuleLive) => readonly TableEditor[];
  /**
   * What it offers agents at the archive's MCP door (server/mcp/; docs/agents.md): what it holds, in a sentence or two
   * for start_here, and its tools (defineTool), each named with the module's id first and needing facts, content or a
   * write; given what its routes are given, and run with the same services.
   */
  readonly agents?: (context: S & ModuleLive) => ModuleAgents<Own>;
  /**
   * What its page half is told as the console opens (GET /life-archive/api/settings, PageSettings' `moduleSettings`, read
   * there through sdk/viewer.ts's moduleSettings): plain JSON, asked once as the server starts, and only while it is on.
   * A private module's addresses and links, say, which its own settings hold and no file of the core's names.
   */
  readonly viewerSettings?: () => unknown;
  readonly fixtures?: ModuleFixtures<S>;
  readonly privacy?: ModulePrivacy;
  /**
   * What the NAS backup takes of the module's folder in the archive's folder beyond a database the core opens
   * (`database`, which it takes as a checked copy by itself, as it does any other .sqlite straight in that folder;
   * server/archive/nasBackup.ts): the SQLite databases the module keeps itself, each sent as a checked copy at its own
   * path in the snapshot, never as the live file, and the files and folders left out (its own backups; a database made
   * again at will, `words.sqlite*` with its journals), each relative to modules/<id>/ and read as a glob; and folders of
   * its outside that one kept elsewhere (`keptElsewhere`). The backups on the Mac (server/archive/backups.ts) copy every
   * .sqlite straight in that folder but those `exclude` leaves out.
   */
  readonly backup?: {
    readonly databases: readonly string[];
    readonly exclude?: readonly string[];
    /**
     * Folders of its own kept for ever: each relative to modules/<id>/, taken by the NAS backup, at its path from the archive's folder, in the snapshot it never
     * forgets as well as the night's own (the LLM transcripts, which their tools delete).
     */
    readonly forever?: readonly string[];
    /**
     * Folders of its own in the archive's folder outside modules/<id>/ that are kept elsewhere, and so left out of the
     * snapshot whether the module is switched on or off: each relative to the archive's folder, read from the settings
     * the backup is given (the owner's photos of a hive, say, which live in a cloud drive and are linked from there).
     */
    readonly keptElsewhere?: (settings: Settings) => readonly string[];
    /**
     * Folders of its own in the archive's folder outside modules/<id>/ that hold files on their way in, until the
     * module takes them into its own store (friend map's Mac's copies, with the attachments staged beside Messages'):
     * each relative to the archive's folder, left out of the night's snapshot and, under platform-exports/, kept for
     * good in the exports' snapshot, as each may be the only copy until its import succeeds. The module writes, reads
     * or clears a staged folder only while it holds the lock beside it (`<folder>.lock`, the SDK's takeLock), which the
     * backup holds while it reads the folder; on a night the module holds it, the folder waits for the next.
     */
    readonly staged?: readonly string[];
    /**
     * Files of its own in the archive's folder outside modules/<id>/ that are there only for a moment (a job's lock, a
     * file written whole beside the one it replaces): each relative to the archive's folder, left out of the night's
     * snapshot whether the module is switched on or off, as restic fails on a file that is gone when it reads it.
     */
    readonly passing?: readonly string[];
  };
  /**
   * Its work before the nightly backup's snapshot (`npm run nas-backup`), so the snapshot holds what it brings in: run
   * in the backup's own process, not the server's, given what the module is given without the running archive (its
   * folder, and its database open), in the modules' order. It says what it did through `run.log` and handles its own
   * steps' failures (one that fails whole is logged as an error, and the snapshot is still made). With `run.dryRun` it
   * writes nothing and says what it would do.
   */
  readonly nightly?: (context: S, run: NightlyRun) => Effect.Effect<void, Error>;
  /**
   * The kinds of event it adds to the Events calendar, the half its server shares with its page
   * (viewer/console/calendar/kind.ts): what the agents' door's day tool places a day's cards and says its totals by.
   * The same declarations, with what draws them, are its page half's (sdk/viewer.ts's `calendar`).
   */
  readonly calendar?: readonly CalendarKind[];
  /**
   * Paths outside MODULES_API its route answers too, as they come (friend map's contract at /api/archive and under its
   * page's path, and the conversations a Messages row's drawer opens; the Inspirations page's at /life-archive/api/inspirations,
   * its address before it was a module): each request to one, or under it, goes to its route whole.
   */
  readonly mounts?: readonly string[];
  /**
   * A page of its own, which the console shows in a frame (friend map's: friend-map's page): its address (`path`, one
   * step under MODULE_PAGES, sdk/wire.ts, at a slug, as /life-archive/pages/friend-map, and refused anywhere else since
   * 3.0.0, so it never shares an address with a page of the console's; the page served under it and its routes under
   * `path`/api, a mount), its root (an index.html in it), and
   * `head`, the tags its html's head gets (each a `PageHeadTag`), given the archive's folder, asked afresh for each page
   * served and once as the demo builds it (friend map's saved view settings; 1.2.0, in place of the Vite plugins it was
   * served with). The core writes them into the page's html, served and built, after its own tag saying where the page
   * is served (<meta name="life-archive-page-mount" content="/life-archive/pages/friend-map">: its path), which the
   * page reads its own address from. Served in the server's
   * process by the console's own Vite, one for the console and every page (server/vite.ts: the core answers the page's
   * html at `path`, its own files at their path under the console's base, server/modulePages.ts), and, with a demo
   * entry, built into the demo with the console, as entries of one build, at its address on the demo's site, its `path`
   * with /life-archive taken off (tools/demo/vite.ts's demoPage). `reads` names the module's own files outside the root that the
   * page loads besides (each a file or a folder, as an absolute path): what its two halves share (friend map's
   * contract, which its server answers and its page renders). sdk.test.ts holds a page's imports to its root, these and the core's files it may reach
   * (server/modulePages.ts's PAGE_READS): a rule of what it imports, not of what the Vite serves.
   */
  readonly page?: PageSpec;
  /**
   * Its commands, which `npm run archive -- <name>` hands on: each name it answers, the options they take (node:util's
   * parseArgs config, parsed with the core's own), what the command list says of them (lines among the structure
   * commands', and among the content commands'), and how it runs one, with the arguments after its name: a number it gives
   * is the command's exit code, for a script that asks (0 when it gives none; one that throws exits 1).
   */
  readonly commands?: {
    readonly names: readonly string[];
    readonly options?: Readonly<Record<string, { readonly type: "string" | "boolean"; readonly multiple?: boolean; readonly short?: string }>>;
    readonly help?: { readonly structure: string; readonly content?: string };
    readonly run: (command: string, args: readonly string[], values: Record<string, unknown>, context: S & ModuleLive & CommandLive) => Promise<number | void>;
  };
  /**
   * The documents `npm run docs` writes from its code (tools/docs/docs.ts), each by its file from the repository's root.
   * One under the module's own place (`modules/<its id>/…`) is written in the module's folder, wherever that is kept.
   */
  readonly documents?: ReadonlyArray<{ readonly file: string; readonly text: () => string }>;
  /** What the Events page's Sources tab says of its connectors' scheduled jobs on this Mac (server/sources/sources.ts). */
  readonly sources?: { readonly jobs?: readonly JobFeed[]; readonly exports?: readonly ExportFeed[] };
  /**
   * What it installs outside the server and the archive's folder (each an OutsideThing: its launchd agents with their
   * files, and what only the person can undo), as data the core reads, so that removing it undoes them, or says them,
   * without its own command line. Declared here, not in its manifest, which an older core would refuse for a key it
   * does not know; the loader refuses a module whose list is not of that shape.
   */
  readonly outside?: readonly OutsideThing[];
  /** Problems in its data, each a line, for `npm run check-data` (given its database, read-only, and the archive's folder). */
  readonly checkData?: (db: DatabaseSync, folder: string) => readonly string[];
  /**
   * The words for one part of a content read's scope in the trail (`npm run archive -- content-log`), when the part is
   * its own (friend map's `person`: "person 2 Ada Sample"); null for one it does not know.
   */
  readonly describeScope?: (db: DatabaseSync, key: string, value: unknown) => string | null;
  /**
   * Its part of the static demo's build (docs/demo.md; tools/demo/record.ts): which of its routes' answers the demo
   * keeps, asked of the archive's server running over the made-up testing data. Its half in the page, what the demo
   * answers live, is its demo.ts (sdk/demo.ts). `workspace`: its owner's own settings a demo built on his Mac takes when
   * his override names the module's id in its "workspace" (docs/demo.md's "This Mac's override",
   * tools/demo/override.ts): it copies them from his archive's folder `archive` into the made-up folder `folder`
   * before the demo is recorded and its pages built (friend map's view settings, its Spider web's colour among them).
   * `real`: its real data a demo built on his Mac alone may hold in place of the made-up data, when he asks
   * (docs/demo.md's "Real data, for this Mac only"; tools/demo/snapshot.ts). `dependsOn`: what of its own answers
   * another module's real data reaches, through each service of that module's it asks (tools/demo/realData.ts).
   */
  readonly demo?: {
    readonly record: (recorder: DemoRecorder) => Promise<void>;
    readonly workspace?: (archive: string, folder: string) => Promise<void>;
    readonly real?: DemoRealData;
    readonly dependsOn?: readonly DemoDependence[];
  };
}

/**
 * A module's real data, which a demo built for its owner's Mac alone may hold in place of its made-up data (its
 * `demo.real`): the build is marked, kept in the archive's folder and refused by the demo's check (tools/demo/realData.ts).
 */
export interface DemoRealData {
  /**
   * Its store: a SQLite file of its folder in the archive's folder, from modules/<id>/. Its snapshot is SQLite's own
   * backup of it through a read-only connection (the store is never opened for writing), kept in the archive's folder;
   * a build puts the snapshot at the same place in its made-up folder, in place of the made-up store, before the server
   * it records runs over it.
   */
  readonly store: string;
  /** What of its own a build with it holds real. */
  readonly reaches: DemoReach;
  /**
   * The services it offers (each its tag, made by serviceKey) that hand its real data on to the modules that ask for
   * them: what of their answers it reaches is theirs to say (their `demo.dependsOn`).
   */
  readonly services?: readonly DemoService[];
}

/** A service by its tag, made by serviceKey: its key is its identity, so an asker's copy names the offerer's. */
export interface DemoService {
  readonly key: import("../server/modules/serviceKey.ts").ServiceKey;
}

/**
 * What of a module's own real data reaches in a demo build: what of such a build the demo's check compares with the
 * archive's files, as the archive's, rather than taking it for the made-up data's.
 */
export interface DemoReach {
  /** Its own database (`database`), as the build copies it. */
  readonly database?: boolean;
  /** Its tables (`tabs`): their rows, charts, filters and drawers, as the Events page's Tables asks them. */
  readonly tables?: boolean;
  /** The calendar: its rows there, so the calendar's database and its days. */
  readonly calendar?: boolean;
  /** Its routes' answers: each a path the pages ask, its answer and every one under it. */
  readonly questions?: readonly string[];
  /**
   * Of the answers under `under`, only those `paths` names (each a path asked) from the build's recorded answer to
   * `answer` (its status and JSON, as the server gave it): the pages of the activities logged in Rituals among every
   * activity's. Every one under it when `paths` gives null (no such answer that reads).
   */
  readonly listed?: { readonly under: string; readonly answer: string; readonly paths: (recorded: unknown) => readonly string[] | null };
}

/** What of a module's own another module's real data reaches, through `service`, which it asks for (its `demo.dependsOn`). */
export interface DemoDependence extends DemoReach {
  readonly service: DemoService;
}

/** What a module's nightly work is run with (sdk/server.ts's `nightly`). */
export interface NightlyRun {
  /** A line for the backup's log, which stamps it with its time. */
  readonly log: (line: string) => void;
  /** A dry run: say what would be done, and write nothing. */
  readonly dryRun: boolean;
}

/** What a module's `demo.record` asks the server through, as the demo is built (tools/demo/record.ts). */
export interface DemoRecorder {
  /** The made-up folder the server runs over. */
  readonly folder: string;
  /**
   * Whether the build may fetch open data from the web into the made-up folder before asking (the exercise module's map
   * and terrain of the demo's area): false for a build that must not reach the network (the tests).
   */
  readonly network: boolean;
  /** The server's answer to a GET of `path` (with its query), kept for the demo as it answered it; its JSON. Throws on an answer that is the server's own failure (a 5xx). */
  json<T = unknown>(path: string): Promise<T>;
  /** A file the server answers at `path` (a map's tile), kept at its own path in the demo; false when it had none there. Throws on a 5xx. */
  file(path: string): Promise<boolean>;
}

/** What a module's command is lent besides (sdk/server.ts's `commands`). */
export interface CommandLive {
  /** A checked backup of every database before a change (server/archive/backups.ts): the name of the archive's copy. */
  readonly backup: (label: string) => Promise<string>;
}

/**
 * A module's declaration as the core holds it, whatever it was given and offers (server/modules/loader.ts). A module
 * that offers no services offers `never`, which `any` does not take in (a Layer's output is contravariant), so it is
 * named apart.
 */
export type AnyModuleDefinition = ModuleDefinition<any, any> | ModuleDefinition<any, never>;

/**
 * A module's declaration: `export default defineModule({...})` in its module.ts; with `database`, it is given its database
 * too. What its connectors declare (their own kinds of event and counts) is kept in the declaration it answers.
 */
export function defineModule<Own = never, Events extends OwnEvent = never, Counts extends object = Record<never, never>>(definition: ModuleDefinition<ModuleStore, Own, Events, Counts> & { readonly database: ModuleDatabase }): ModuleDefinition<ModuleStore, Own, Events, Counts>;
export function defineModule<Own = never, Events extends OwnEvent = never, Counts extends object = Record<never, never>>(definition: ModuleDefinition<ModuleContext, Own, Events, Counts> & { readonly database?: undefined }): ModuleDefinition<ModuleContext, Own, Events, Counts>;
export function defineModule(definition: AnyModuleDefinition): AnyModuleDefinition {
  return definition;
}
