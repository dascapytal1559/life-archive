// Friend map's server half (sdk/server.ts's defineModule): the social layer. Its database is the archive
// (server/db.ts: modules/friend-map/archive.sqlite in the archive's folder, its people, chats, calls and hangouts, with
// migrations of its own since before it was a module); its twelve chat connectors (connectors/), which the core's host
// runs, the kinds of event they write declared with their checks (events.ts), their imports applied to that database
// (server/write.ts) and the calendar pushed after (server/calendarPush.ts);
// its routes (server/routes.ts: friend-map's contract at /api/archive, its page's own small API and scoring under
// /life-archive/pages/friend-map/api, and the conversations a Messages row's drawer opens); the service it offers the other modules (services.ts: when the captain sent a message, server/sentMessages.ts); friend-map's page, served by the
// core under /life-archive/pages/friend-map/ (page/, this project's own since friend-map-frontend was folded in); its answers for its calendar rows (server/calendarRows.ts), and its
// kinds on the Events calendar (calendarKinds.ts, `calendar`: Messages, Calls and Hangouts, first to third, what the agents' door's calendar_day says a day by); its
// tables (server/tabs/: Messages, Calls, Hangouts, People and Tags), which the Events page's Tables lists, and its
// editors for the Calls and Hangouts (server/tableEdits.ts) and for People and Tags (server/peopleEdits.ts); its commands (`npm run archive -- person ...`, server/commands.ts); its tools for agents at the archive's MCP door (server/agents.ts: a person by name, and a call logged); its data's checks for `npm run check-data`;
// its made-up chats for the testing data (fixtures/); and its lines of the privacy policy (server/privacy.ts). The core
// finds this file by its place (server/modules/loader.ts). Its page half is viewer.tsx, its command cli.ts
// (`npm run module -- friend-map <word>`, for its jobs and its two tools on the Mac); README.md says what it is.

import { existsSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { type AiService, defineModule, Effect, type Layer, type ModuleConnectors, moduleSettings, notifierLayer, viewerReads } from "life-archive/sdk/server.ts";
import { friendMapAgents } from "./server/agents.ts";
import { CALLS as CALLS_KIND, HANGOUTS as HANGOUTS_KIND, MESSAGES as MESSAGES_KIND } from "./calendarKinds.ts";
import { CONNECTORS } from "./connectors/connectors.ts";
import { FRIEND_MAP_KINDS, type FriendMapEvent } from "./events.ts";
import { beforeImport } from "./server/beforeImport.ts";
import { everyRow } from "./server/calendarPush.ts";
import { friendMapOwner } from "./server/calendarRows.ts";
import { bridgeReleaseWatch } from "./server/bridgeReleases.ts";
import { checkFriendMap } from "./server/checkData.ts";
import { personName } from "./server/personName.ts";
import { FRIEND_MAP_COMMANDS, FRIEND_MAP_HELP, FRIEND_MAP_IMPORT_OPTIONS, FRIEND_MAP_OPTIONS, friendMapCommand } from "./server/commands.ts";
import type { CliValues } from "./server/cli/context.ts";
import { openArchive, SCHEMA_VERSION } from "./server/db.ts";
import { dryRunCopy, dryRunLines } from "./server/dryRun.ts";
import { migratedLines } from "./server/migrated.ts";
import { friendMapOf, friendMapOver } from "./server/friendMap.ts";
import { platformsMarkdown } from "./server/platformsDoc.ts";
import { FRIEND_MAP_PRIVACY } from "./server/privacy.ts";
import { PAGE_PATH, pageFolder, savedSettingsHead } from "./server/page/savedSettingsPlugin.ts";
import { FRIEND_MAP_MOUNTS, friendMapRoute } from "./server/routes.ts";
import { sentMessagesLayer } from "./server/sentMessages.ts";
import { openForQuery } from "./server/sqlRead.ts";
import { BROUGHT_NOUNS, broughtChats } from "./server/brought.ts";
import { chatCountsSaid, type ChatCounts } from "./server/counts.ts";
import { recordFriendMap } from "./server/demoRecord.ts";
import { takeFriendMapWorkspace } from "./server/demoWorkspace.ts";
import { CALLS } from "./server/tabs/callsTab.ts";
import { HANGOUTS } from "./server/tabs/hangoutsTab.ts";
import { MESSAGES } from "./server/tabs/messagesTab.ts";
import { PEOPLE } from "./server/tabs/peopleTab.ts";
import { TAGS } from "./server/tabs/tagsTab.ts";
import { peopleEditors } from "./server/peopleEdits.ts";
import { friendMapEditors } from "./server/tableEdits.ts";
import type { SentMessages } from "./services.ts";
import { keepAttachedFiles } from "./server/mediaIntake.ts";
import { MEDIA_MOVE, runMediaMove } from "./server/mediaMove.ts";
import { INCOMING_FOLDER, MEDIA_FOLDER, mediaFolder } from "./mediaStore.ts";
import { mediaNightly } from "./server/mediaNightly.ts";
import { MAC_COPIES } from "./server/fileRanks.ts";
import { applyChats, chatsHeld } from "./server/write.ts";
import { writeMadeUpChats } from "./fixtures/madeUpChats.ts";
import { FRIEND_MAP_EXPORTS, FRIEND_MAP_JOBS } from "./jobs/sources.ts";
import { FriendMapSettings } from "./jobs/cuaExports/hosting.ts";
import { PASSING as MAC_IMPORTS_PASSING } from "./jobs/macImports/round.ts";
import { FRIEND_MAP, type FriendMapViewerSettings } from "./wire.ts";

/** The archive's file, in the module's folder of the archive's folder. */
export const ARCHIVE_FILE = "archive.sqlite";

/**
 * Its connectors, with the kinds of event they write (events.ts), each read by its own type as their imports are applied
 * (server/write.ts), and what an import counts of its chats and says of them (server/counts.ts).
 */
const FRIEND_MAP_CONNECTORS: ModuleConnectors<FriendMapEvent, ChatCounts> = {
  connectors: CONNECTORS,
  kinds: FRIEND_MAP_KINDS,
  mediaFolder,
  // The files first, holding no lock on the database, so a row never names a file that is not there.
  keepFiles: async (events, db, source) => void (await keepAttachedFiles(events, db, source)),
  alreadyHeld: chatsHeld,
  apply: (events, db, source) => applyChats(events, db, source, (touched, counts, live) => friendMapOver(db).afterApply(touched, counts, live)),
  countsSaid: chatCountsSaid,
  importOptions: FRIEND_MAP_IMPORT_OPTIONS,
  brought: broughtChats,
  broughtNouns: BROUGHT_NOUNS,
  before: beforeImport,
  dryRunSaid: dryRunLines,
  afterImport: (result, settings, db) => friendMapOver(db).afterImport(result.connector, settings),
  live: {
    onOwn: (db) => friendMapOver(db).recoverSends(),
    stop: (db) => friendMapOver(db).stopRules(),
  },
};

export default defineModule({
  id: "friend-map",
  database: {
    file: ARCHIVE_FILE,
    migrations: [],
    // An archive still at the folder's root, from before friend map was a module, was moved here once, by code this
    // code no longer has: the module is broken rather than start a new one beside it.
    open: (file, folder) => {
      if (!existsSync(file) && existsSync(join(folder, ARCHIVE_FILE))) {
        throw new Error(`the archive is still at ${join(folder, ARCHIVE_FILE)}, from before friend map was a module, and this code no longer moves one: the life archive's code from before 25 November 2026 does (its npm run archive -- migrate friend-map-module), and git keeps it`);
      }
      return openArchive(file, { dataDir: folder });
    },
    reads: (file) => viewerReads(openForQuery(file, { heapLimit: false })),
    dryRun: dryRunCopy,
    version: SCHEMA_VERSION,
    migrated: migratedLines,
    oneTimeMoves: {
      [MEDIA_MOVE]: (file, folder, { apply }) => runMediaMove(file, folder, { apply }),
    },
  },
  connectors: FRIEND_MAP_CONNECTORS,
  work: ({ folder }) => {
    const log = (line: string) => console.log(`[friend-map] ${line}`);
    return bridgeReleaseWatch(folder, log).pipe(Effect.provide(notifierLayer(log, "Life archive bridge rig")));
  },
  // Its own service; AiService, which its routes yield too, is the core's, in the server's Layer beside it.
  services: ({ db }) => sentMessagesLayer(db) as Layer.Layer<AiService | SentMessages>,
  routes: (context) => friendMapRoute(friendMapOf(context)),
  mounts: FRIEND_MAP_MOUNTS,
  page: {
    path: PAGE_PATH,
    root: fileURLToPath(new URL("./page/", import.meta.url)),
    // What the page loads of the module's outside its own folder: the contract its server answers and it renders
    // (contract.ts, with the calls' part), and the rule a person's picture and colour are drawn by (identicon.ts).
    reads: ["./contract.ts", "./contractCalls.ts", "./identicon.ts"].map((file) => fileURLToPath(new URL(file, import.meta.url))),
    // Its html's head: your saved view settings, which the page opens with.
    head: (folder) => savedSettingsHead(pageFolder(folder)),
  },
  events: (context) => {
    const friendMap = friendMapOf(context);
    return { ...friendMapOwner(friendMap.db), rows: () => everyRow(friendMap.db) };
  },
  calendar: [MESSAGES_KIND, CALLS_KIND, HANGOUTS_KIND],
  viewerSettings: (): FriendMapViewerSettings => ({ ...moduleSettings(FRIEND_MAP, FriendMapSettings).calendar }),
  tabs: [MESSAGES, CALLS, HANGOUTS, PEOPLE, TAGS],
  agents: (context) => friendMapAgents(context),
  edits: (context) => [...friendMapEditors(friendMapOf(context)), ...peopleEditors(friendMapOf(context))],
  commands: {
    names: FRIEND_MAP_COMMANDS,
    options: FRIEND_MAP_OPTIONS,
    help: FRIEND_MAP_HELP,
    run: (command, args, values, context) => friendMapCommand(friendMapOf(context), command, args, values as CliValues, context),
  },
  sources: { jobs: FRIEND_MAP_JOBS, exports: FRIEND_MAP_EXPORTS },
  // The warehouse never changes, so its never-forgotten snapshot costs its file list; a file lost here comes back by its hash.
  // The Mac's job's rolling copies, Messages' with the attachments staged beside it, which may be their only copy until
  // imported (Messages in iCloud removes the Mac's originals): the exports' snapshot keeps them for good, taken under the
  // lock beside each, which the job holds whenever it writes, imports from or clears them (macImports/round.ts's step 3),
  // and the night's leaves them out. Nor does it take what the job writes for a moment in the archive's folder: its lock,
  // its state's next version and its copies' hidden names. A round's sealed logins (jobs/macExports/bridge.ts's HANDED),
  // on disk while it runs, never go.
  backup: {
    databases: [],
    exclude: [`${MEDIA_FOLDER}/${INCOMING_FOLDER}`, "mac-exports/handed.json"],
    forever: [MEDIA_FOLDER],
    staged: MAC_COPIES,
    passing: MAC_IMPORTS_PASSING,
  },
  nightly: ({ db, folder }, run) => mediaNightly(db, folder, run),
  checkData: checkFriendMap,
  describeScope: (db, key, value) => (key === "person" ? `person ${value} ${personName(db, Number(value)) ?? "(gone)"}` : null),
  fixtures: { what: "made-up chats, people, calls and hangouts", write: writeMadeUpChats },
  privacy: FRIEND_MAP_PRIVACY,
  documents: [{ file: "modules/friend-map/docs/platforms.md", text: platformsMarkdown }],
  demo: { record: recordFriendMap, workspace: takeFriendMapWorkspace },
});
