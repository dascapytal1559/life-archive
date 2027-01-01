// npm run archive -- <command>, as a function (archiveCommand): cli.ts is its entry from the terminal, and a test runs it
// in its own process (sdk/testing.ts's runArchive), so a command is not a new Node each time.
//
// The archive from the terminal, for the captain and for agents. Run with no command for
// the list: the core's commands (importing, the connectors, the calendar, the backups and the migrations) and each
// module's (sdk/server.ts's `commands`: the inspirations', modules/inspirations/server/cli.ts; friend map's people,
// chats, calls and hangouts, modules/friend-map/server/commands.ts; the folder history's history; the AI usage
// module's event index, `events` and `event-content`), which this hands on with the options it parsed for them (the
// core's and theirs as one, commandOptions.ts), each module's lines in the list among the core's. An import says what
// it counted (connectors/counts.ts: its events and tallies, and between them what its connector's module says of its
// own counts), and takes, beside --settings, the options a module declares as settings of its connectors' imports
// (friend map's --contacts), their lines in the list under `import`. The core's own commands and options are data
// (commandOptions.ts's CORE_COMMANDS and CORE_OPTIONS), which the dispatch, the list and the claims read: a name the
// core has is always the core's command, and a module is handed only a name the core does not have. The modules on
// are judged as the server judges them (server/modules/claims.ts): one that claims what
// the core or an earlier module holds is said once, on standard error, and the command goes on without it.
//
// Every command except `timeline`, `search`, `read-messages` (friend map's) and `event-content` (the AI usage module's)
// prints structure only (names, counts, dates), never content. Those print it: use them only when the captain asks for
// something from his chats or his conversations with agents, or, for read-messages, for exactly the messages he approved. Each such read is kept in the trail of content reads (contentLog.ts; `content-log` shows
// it), with the reader an agent names in LIFE_ARCHIVE_READER and the captain's
// words in --why. With --redacted they print every text as its length, and with --testing a module's command reads a
// testing folder made afresh (that module's made-up data) instead, so its answer's shape can be learned without
// reading content.
//
// Every command that changes what the captain decides is one changeset in a change log (changes.ts: friend map's of
// people, the inspirations module's of them), taken after a checked backup of every database (backups.ts), and says its
// number, so it can be shown and undone.

import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { DatabaseSync } from "node:sqlite";
import { parseArgs } from "node:util";
import { Effect } from "effect";
import { basename, join, resolve } from "node:path";
import type { ConnectorStatus } from "../../src/connectorStatus.ts";
import { dayCloseOf } from "../../src/dayCloses.ts";
import { dayKey, zonePlace } from "../../src/time.ts";
import { countsLines } from "../connectors/counts.ts";
import { archiveFolder, archiveUrl } from "../dataHome.ts";
import { CALENDAR_FILE, CALENDAR_SCHEMA_VERSION } from "../calendar/db.ts";
import type { AbsentRows } from "../calendar/push.ts";
import { queueAsked, refilesOf, refileThrough } from "../calendar/refile.ts";
import { countsText } from "../calendar/sink.ts";
import { createBackup, pruneBackups } from "./backups.ts";
import { importCheck } from "./importRotation.ts";
import { dryRunImport } from "./dryRun.ts";
import { type ContentReadRow, readerFromEnvironment } from "./contentLog.ts";
import { CORE_OPTIONS, isCoreCommand, mergedOptions, type CoreCommand } from "./commandOptions.ts";
import { when } from "./changesCli.ts";
import { MCP_HELP, mcpCommand } from "../mcp/cli.ts";
import { McpKeys } from "../mcp/keys.ts";
import { CORE_FILE, CORE_SCHEMA_VERSION, openCore } from "./coreDb.ts";
import { schemaVersion } from "./db.ts";
import { Archive, unmovedArchive } from "./index.ts";
import { loadModules, moduleCommand, moduleTabs, type LoadedModule, type Modules } from "../modules/loader.ts";
import { editsCommand, EDITS_HELP } from "../edits/cli.ts";
import { tableEditsOf } from "../edits/edits.ts";
import { tabsWith } from "../viewer/tabs.ts";
import { closeModuleStores, moduleDatabaseFile, openModuleStores, type ModuleStores } from "../modules/store.ts";
import { settleClaims } from "../modules/claims.ts";
import { settings, SettingsProblem } from "../settings.ts";

/** Ends the command early with its exit status, from deep inside it (what was process.exit in a script). */
class Stop {
  readonly code: number;
  constructor(code: number) {
    this.code = code;
  }
}

/**
 * The modules the settings leave on, their claims judged as the server judges them (server/modules/claims.ts): one refused is said once on stderr and left out, broken. A settings file that
 * cannot be used stops the command in its own words, and a switch naming no installed module is said so on stderr and
 * switches nothing. With `testing`, every module, so any module's command can answer over its made-up data,
 * whatever the settings leave on.
 */
async function modulesOn(testing: boolean): Promise<Modules> {
  let loaded: Modules;
  try {
    loaded = await loadModules(testing ? { all: true } : { switches: settings().modules, pages: settings().pages });
  } catch (error) {
    if (!(error instanceof SettingsProblem)) throw error;
    console.error(error.message);
    throw new Stop(1);
  }
  const { modules } = settleClaims(loaded);
  for (const refused of modules.broken) if (refused.stage === "claims") console.error(`${refused.problem}, so it is left out.`);
  return modules;
}

/** Each of `broken` but those refused for their claims, which modulesOn has said already. */
const unsaid = <T extends { readonly stage: string }>(broken: readonly T[]): T[] => broken.filter((module) => module.stage !== "claims");

/** The list of commands, for `modules` on: the core's and theirs, and the options of `import` their connectors declare. */
function helpOf(modules: Modules): string {
  const commanding = modules.on.filter((m) => m.definition.commands);
  const importOptions = importOptionsOf(modules);
  /** What the list of commands says of each of the core's own (CORE_COMMANDS), placed in it by HELP; `disable` is said with `enable`. */
  const CORE_HELP: Record<CoreCommand, string> = {
    import: `  import <connector> [source ...]       import an export from its folder, data/platform-exports/<platform>/<export date>/,
                                        unpacked there (exports unpack), since media are read from files, not from inside a zip;
                                        a zip holding no media can be named itself (connectors lists the connectors)
${importOptions.map((option) => `${option.help}\n`).join("")}    --settings <json>                   settings for this import only, over the connector's own, as a JSON object
                                        (its module's README says which it takes)
    --dry-run                           read the source and say what the import would add and change, without
                                        writing to the archive or a module's database (they are only read)`,
    connectors: `  connectors                            each connector, on or off, and its last run; for a live one, what it
                                        needs and how the server's copy is doing`,
    enable: "  enable <connector> / disable <connector>",
    disable: "",
    calendar: `  calendar [--json]                     the calendar (calendar.sqlite, the core's index the Events pages read, which the
                                        archive's parts push into: server/calendar/): how many rows of each kind each
                                        module has, from the first day to the last, and when each module's rows were
                                        last built from its store (a module on with no build mark is built as the
                                        archive opens). Here and in check and rebuild, a module whose build as the
                                        archive opened failed is said, with why, and fails the command
  calendar check [--json]               what a rebuild would change: rows missing, differing or extra, module by
                                        module; none when the pushes have kept it right (exit 1 when any). The rows of
                                        a module not installed in this checkout are said apart, counted, and are no
                                        failure: left as they are. The rebuild it points to
                                        holds the calendar for as long as it takes (below)
  calendar rebuild                      build it again, whole, from the archive: every module's rows made what they
                                        would be had every push been made (nothing of the archive changes), and each
                                        module marked built; the rows of a module not installed in this checkout left
                                        as they are, and a module whose rows cannot be read said, left as it is, and
                                        failing the command. It holds the calendar for as long as each module takes,
                                        one at a time: the server's pushes and content reads
                                        wait up to ten seconds each, the server answering nothing meanwhile, then
                                        fail, and a day's summaries or an index event lost that way come back only
                                        with another rebuild (calendar check shows them). On a large archive, best
                                        run with the server stopped`,
    edits: EDITS_HELP,
    migrate: `  migrate media-warehouse [--apply]     the one-time move of friend map's chat media into its warehouse (modules/friend-map/
                                        media/), with the server and the import jobs stopped. A dry run says what it would
                                        copy; --apply takes a checked backup kept in data/backups-kept/, copies each distinct
                                        file in, re-hashed against its recorded hash, and points the attachments at them in
                                        one transaction. Nothing is deleted: the exports stay until they leave by their checks
  migrate                               bring every database's schema up to date after a checked backup`,
    backup: `  backup <label>                        copy the core's database to data/backups/<date>T<time>-<label>.sqlite
                                        and check it, with a checked copy of each module's database beside it; then
                                        prune, each module's copy with the archive's: over 48 hours old goes,
                                        and of the rest only the newest of each (${zonePlace()}) day stays;
                                        of the before-import-* ones the two newest stay, and an older one
                                        goes once a recent NAS backup is seen to hold its databases (with
                                        no NAS backup set, at 48 hours)
  backup --prune [--dry-run]            prune only; --dry-run lists what would go; exits 1 when the NAS
                                        backup could not be verified, so older before-import-* ones stay`,
    mcp: MCP_HELP,
    refile: `  refile <day> [--apply]                what moved since a day's close moved (its night came in): what began between
                                        where it closed when last filed (a tentative 06:00) and where it closes now,
                                        each module's own words of what it would re-file (the journal's sources, the
                                        rituals' timed ticks, the day reconcile); --apply leaves the re-file to the
                                        running server, which does it within a minute (server/calendar/refile.ts)`,
    "content-log": `  content-log [--limit <n>]             the trail of content reads, the latest first: when, from the cli (and who)
                                        or the app, what, how many times, and why`,
  };

  const HELP = `Usage: npm run archive -- <command> [options]

Structure (names, counts and dates; never message text):
${CORE_HELP.import}
${CORE_HELP.connectors}
${CORE_HELP.enable}
${commanding.map((m) => m.definition.commands!.help?.structure ?? "").filter(Boolean).join("\n")}
${CORE_HELP.calendar}
${CORE_HELP.refile}
${CORE_HELP.edits}
${CORE_HELP.migrate}
${CORE_HELP.backup}

${CORE_HELP.mcp}

Content (prints message text; only when the captain asks for something from his chats):
${commanding.map((m) => m.definition.commands!.help?.content ?? "").filter(Boolean).join("\n")}
    --why <words>                       the captain's words for the job, kept with the read
    --json                              the answer as the app's content routes give it
    --redacted                          every text as its length ("[redacted: 12 characters]"), so its shape can
                                        be learned without reading it (a search is still a read: what matches is content)
    --testing                           the same command over the testing data (npm run testing-data's made-up chats and
                                        people, with photos, a video and a voice note), never the archive; not logged
  Every read but --testing is kept in the trail, with the reader named in $LIFE_ARCHIVE_READER (agents set it).
${CORE_HELP["content-log"]}


Options:
  --data <dir>      the archive's folder (default: $LIFE_ARCHIVE_DATA, from the environment or .env.local;
                    with none named, a command refuses; see server/dataHome.ts)`;
  return HELP;
}

/** Each module's options of `import` that are settings of its connectors' imports (sdk/server.ts's ModuleConnectors' `importOptions`), in the modules' order. */
const importOptionsOf = (modules: Modules) => modules.on.flatMap((m) => Object.entries(m.definition.connectors?.importOptions ?? {}).map(([name, option]) => ({ module: m, name, ...option })));

/** The options the core's own commands read. */
interface CoreValues {
  data?: string; limit?: string; settings?: string; prune?: boolean; "dry-run"?: boolean; why?: string;
  apply?: boolean; into?: string; json?: boolean; redacted?: boolean; kind?: string; last?: string; testing?: boolean; help?: boolean;
}

/** The schema version of the database at `file`, read without opening it for writing; null when there is none. */
function versionOf(file: string): number | null {
  if (!existsSync(file)) return null;
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    return schemaVersion(db);
  } finally {
    db.close();
  }
}

/**
 * `npm run archive -- <argv>`, in this process: what it prints goes to the console, and it resolves to the exit status.
 * The archive's folder is the one the environment names (cli.ts sets it from --data before anything loads, as
 * onDataFlag.ts does; a caller in a process of its own sets LIFE_ARCHIVE_DATA itself), and the settings are this
 * process's (onSettings.ts).
 */
export async function archiveCommand(argv: readonly string[]): Promise<number> {
  try {
    return await commandOf(argv);
  } catch (error) {
    if (error instanceof Stop) return error.code;
    throw error;
  }
}

async function commandOf(argv: readonly string[]): Promise<number> {
  let code = 0;
  // Before the arguments are parsed, since the modules on name options of their own.
  const modules = await modulesOn(argv.includes("--testing"));
  const importOptions = importOptionsOf(modules);
  const HELP = helpOf(modules);

  let options: ReturnType<typeof mergedOptions>;
  try {
    // The core's options and each module's for its commands (sdk/server.ts's `commands`) and its connectors' imports
    // (each a string: its connectors' `importOptions`), parsed together.
    options = mergedOptions(CORE_OPTIONS, modules.on.map((m) => ({
      id: m.id,
      options: { ...m.definition.commands?.options, ...Object.fromEntries(importOptions.filter((option) => option.module === m).map((option) => [option.name, { type: "string" } as const])) },
    })));
  } catch (error) {
    console.error((error as Error).message);
    return 1;
  }
  const { values, positionals } = parseArgs({ args: [...argv], allowPositionals: true, options }) as { values: Record<string, string | boolean | string[] | undefined> & CoreValues; positionals: string[] };
  const [command, ...args] = positionals;
  if (!command || values.help) {
    console.log(HELP);
    return command || values.help ? 0 : 1;
  }

  // Only reads that show content's shape take the testing data (friend map's timeline and search).
  if (values.testing && command !== "timeline" && command !== "search") {
    console.error("--testing is for timeline and search");
    return 1;
  }
  // --testing runs on a temporary folder populated with the command's own module's made-up data (below), and never
  // opens the real archive, nor needs one named.
  const archiveNamed = values.testing ? null : archiveFolder();
  // A command no one has is refused before the archive is opened, which can bring its schema up to date. The modules on
  // name theirs; one broken as the archive opens is said by run() below.
  const commandOwner = isCoreCommand(command) ? null : modules.on.find((m) => m.definition.commands?.names.includes(command));
  if (!isCoreCommand(command) && !commandOwner) {
    console.error(`unknown command ${command}\n\n${HELP}`);
    return 1;
  }
  // Every command's options are parsed together, so one that never reads --dry-run would write for real under it.
  if (values["dry-run"] && command !== "import" && command !== "backup") {
    console.error(`${command} takes no --dry-run, so nothing was done: only import and backup do. A command that takes --apply only says what it would do without it`);
    return 1;
  }
  // The modules the settings leave on are loaded with the archive, their databases open (server/modules/store.ts), so
  // their connectors run, their rows are in the calendar's rebuild and their commands have what they are given.
  const dataDir = archiveNamed ?? (await mkdtemp(join(tmpdir(), "life-archive-testing-")));
  // Nor is a folder that is not there made, as the server makes none: an archive started there would stand in for the
  // real one, moved or not yet in place. A folder that is there and empty is a new archive.
  if (!existsSync(dataDir)) {
    console.error(`There is no archive's folder at ${dataDir}, and none is made here: an archive started there would stand in for the real one. Name the folder the archive is in, or make an empty one to start a new archive.`);
    return 1;
  }
  // Before the archive is opened, since opening it can bring its schema up to date.
  if (command === "backup") {
    try {
      await backup(args.join(" "));
    } catch (error) {
      console.error((error as Error).message);
      code = 1;
    }
    return code;
  }

  async function backup(label: string): Promise<void> {
    const dir = join(dataDir, "backups");
    if (values.prune || values["dry-run"]) {
      if (label) throw new Error("backup --prune takes no label; give one without --prune to take a backup");
      const doomed = await pruneBackups(dir, {
        dryRun: values["dry-run"],
        imports: importCheck(dataDir),
        onHeld: (why, failed) => {
          console.error(why);
          if (failed) code = 1;
        },
      });
      for (const name of doomed) console.log(`${values["dry-run"] ? "Would delete" : "Deleted"} ${join(dir, name)}`);
      console.log(`${doomed.length} ${values["dry-run"] ? "would go" : "deleted"}.`);
      return;
    }
    if (!label) throw new Error("give the backup a label, e.g. backup before-tag-cleanup");
    // The backup is good whatever the rotation finds, and an import waits on it: what is held is said, never a failure.
    const made = await createBackup(dataDir, dir, label, { imports: importCheck(dataDir), onHeld: (why) => console.error(why) });
    console.log(`Backed up to ${made.file} (${(made.bytes / 1024 / 1024).toFixed(1)} MB), integrity ok.`);
    for (const file of made.modules) console.log(`With ${file}, integrity ok.`);
    for (const name of made.pruned) console.log(`Deleted ${join(dir, name)}`);
  }

  if (command === "migrate") {
    try {
      if (args[0] !== undefined) {
        // A module's own one-time move (sdk/server.ts's `oneTimeMoves`), loaded whether its database opens or not: one
        // whose migration waits for the move is broken until it has run.
        const { on } = await loadModules({ all: true });
        const owner = on.find((m) => m.definition.database?.oneTimeMoves?.[args[0]!]);
        if (!owner) throw new Error(`migrate takes nothing${on.flatMap((m) => Object.keys(m.definition.database?.oneTimeMoves ?? {})).map((name) => `, ${name} [--apply]`).join("")}`);
        const database = owner.definition.database!;
        await database.oneTimeMoves![args[0]!]!(moduleDatabaseFile(dataDir, owner.id, database), dataDir, { apply: values.apply ?? false });
      } else {
        await migrateCommand();
      }
    } catch (error) {
      console.error((error as Error).message);
      code = 1;
    }
    return code;
  }

  /**
   * `migrate`: every database's schema brought up to date, after a checked backup when one was behind (any other command
   * would do it too, without one): each that moved said, then what each module says its migrations made of its rows.
   */
  async function migrateCommand(): Promise<void> {
    const unmoved = unmovedArchive(dataDir);
    if (unmoved) throw new Error(unmoved);
    const files = [
      { name: "core", file: join(dataDir, CORE_FILE), version: CORE_SCHEMA_VERSION },
      { name: "calendar", file: join(dataDir, CALENDAR_FILE), version: CALENDAR_SCHEMA_VERSION },
      ...modules.on.flatMap(({ id, definition: { database } }) =>
        (database ? [{ name: id, file: moduleDatabaseFile(dataDir, id, database), version: database.version ?? database.migrations.length }] : [])),
    ];
    const before = new Map(files.map(({ file }) => [file, versionOf(file)]));
    if (files.some(({ file, version }) => (before.get(file) ?? version) < version)) {
      // A folder with a module's database and no core yet has an empty core made first, so the backup holds every file.
      if (!existsSync(join(dataDir, CORE_FILE))) openCore(join(dataDir, CORE_FILE)).close();
      const made = await createBackup(dataDir, join(dataDir, "backups"), "before migrate");
      console.log(`Backed up to ${made.file}, integrity ok.`);
      for (const file of made.modules) console.log(`With ${file}, integrity ok.`);
    }
    const opened = openModuleStores(modules, dataDir);
    try {
      for (const broken of unsaid(opened.broken)) console.log(`The ${broken.id} module is broken, so its database is as it was: ${broken.problem}`);
      (await Archive.open(dataDir, { stores: opened, hooks: ["events", "rowsErased", "nightsSlept"] })).close();
      const moved = files.flatMap(({ name, file }) => {
        const [from, to] = [before.get(file), versionOf(file)];
        return from === to ? [] : [`${name}: schema ${from ?? "none (a new database)"} -> ${to}.`];
      });
      console.log(moved.length ? moved.join("\n") : "Every database was at its code's schema already: nothing to do, so no backup.");
      for (const store of opened.on) if (store.db) for (const line of store.definition.database?.migrated?.(store.db) ?? []) console.log(line);
    } finally {
      closeModuleStores(opened);
    }
  }

  if (command === "import" && values["dry-run"]) {
    try {
      await dryRun(args);
    } catch (error) {
      console.error((error as Error).message);
      code = 1;
    }
    return code;
  }

  /** `import <connector> <source ...> --dry-run`: what the import would do (see dryRun.ts). */
  async function dryRun([connector, ...sources]: string[]): Promise<void> {
    if (!connector) throw new Error("name a connector, e.g. import <connector> <folder> --dry-run (npm run archive -- connectors lists them)");
    const result = await dryRunImport(dataDir, connector, sources.map((source) => resolve(source)), { settings: importSettings(connector) }, modules);
    console.log(`A dry run of ${result.source} with ${result.connector}; the archive was only read.`);
    for (const line of countsLines(result.counts, ownerOf(result.connector)?.definition.connectors?.countsSaid)) console.log(line);
    for (const line of result.said) console.log(line);
  }

  /** The module whose connector `connector` (its id) is, among those on. */
  function ownerOf(connector: string): LoadedModule | undefined {
    return modules.on.find((m) => m.definition.connectors?.connectors.some(({ manifest }) => manifest.id === connector));
  }

  /**
   * An import's own settings for connector `connector` (its id): --settings, with each option of `import` its module
   * declares over it (its `importOptions`: friend map's --contacts); one another module declares stops the import.
   */
  function importSettings(connector: string): Record<string, unknown> {
    let settings: Record<string, unknown> = {};
    if (values.settings !== undefined) {
      try {
        settings = JSON.parse(values.settings) as Record<string, unknown>;
      } catch {
        throw new Error(`--settings takes JSON, e.g. '{"only": "calls"}'`);
      }
      if (typeof settings !== "object" || settings === null || Array.isArray(settings)) throw new Error(`--settings takes a JSON object, e.g. '{"only": "calls"}'`);
    }
    const owner = ownerOf(connector);
    for (const option of importOptions) {
      const value = values[option.name];
      if (typeof value !== "string") continue;
      if (option.module !== owner) throw new Error(`--${option.name} is a setting of the ${option.module.id} module's connectors' imports, and ${connector} is ${owner ? `the ${owner.id} module's` : "none of them"}`);
      settings = { ...settings, ...option.settings(value) };
    }
    return settings;
  }

  // Over --testing, only the command's own module is opened and populated, and no hook is asked: the temporary folder
  // is removed as soon as the read answers, so building other modules' made-up data, the calendar or the days' closes
  // would all be thrown away.
  const opened = values.testing && commandOwner ? { ...modules, on: [commandOwner] } : modules;
  const stores = openModuleStores(opened, dataDir);
  for (const broken of unsaid(stores.broken)) console.error(`Module ${broken.id} is broken, and left out: ${broken.problem}`);
  let archive: Archive;
  try {
    if (values.testing) {
      for (const store of stores.on) await store.definition.fixtures?.write(dataDir, { folder: dataDir, ...(store.db ? { db: store.db } : {}) });
    }
    // A command asks only the hooks it reads (compose.ts's Composing): each module's answers for its calendar rows, its
    // editors for `edits`, what it does with erased rows, as a command may erase one, and its nights, as a command may
    // import some (the days' closes are worked out again after it); its routes, services, tools
    // and work are the server's to ask for, and stay uncalled here; and for `refile` what each would re-file.
    archive = await Archive.open(dataDir, {
      stores,
      hooks: values.testing ? [] : ["events", "rowsErased", "nightsSlept", ...(command === "edits" ? (["edits"] as const) : command === "refile" ? (["refileDay"] as const) : [])],
    });
  } catch (error) {
    console.error((error as Error).message);
    closeModuleStores(stores);
    if (values.testing) await rm(dataDir, { recursive: true, force: true });
    return 1;
  }
  try {
    await run(command, args);
  } catch (error) {
    console.error((error as Error).message);
    code = 1;
  } finally {
    archive.close();
    closeModuleStores(stores);
    if (values.testing) await rm(dataDir, { recursive: true, force: true });
  }

    return code;

  /** A checked backup before a change, named for it; returns its file name. */
  async function backupBefore(action: string): Promise<string> {
    // Two changes in one second would share a name, so the second is numbered.
    for (let n = 1; ; n++) {
      try {
        return basename((await createBackup(dataDir, join(dataDir, "backups"), `before ${action}${n > 1 ? ` ${n}` : ""}`)).file);
      } catch (error) {
        if (n < 9 && /already exists/.test((error as Error).message)) continue;
        throw error;
      }
    }
  }

  async function run(command: string, args: string[]): Promise<void> {
    const { host } = archive;
    const id = (value: string | undefined, what: string) => {
      if (!value || !/^\d+$/.test(value)) throw new Error(`give a ${what} number`);
      return Number(value);
    };
    // The core's own commands first: a module is handed only a name the core does not have.
    if (!isCoreCommand(command)) {
      const handed = moduleCommand(archive.modules, command);
      if (!handed) {
        // Its module was loaded (commandOwner), so it broke as its database or the archive opened.
        const broke = [...stores.broken, ...archive.broken].find((module) => module.id === commandOwner?.id);
        throw new Error(`${command} is a command of the module ${commandOwner?.id}, which is broken and left out${broke ? `: ${broke.problem}` : ""}`);
      }
      code = (await handed.definition.commands!.run(command, args, values, { ...handed.context, backup: backupBefore })) ?? 0;
      return;
    }
    switch (command) {
      case "import": {
        if (!args[0]) throw new Error("name a connector, e.g. import <connector> <folder> (npm run archive -- connectors lists them)");
        let lastShown = 0;
        const connector = host.find(args[0]).id;
        const settings = importSettings(connector);
        const result = await archive.importHistory(args[0], args.slice(1).map((source) => resolve(source)), {
          ...(Object.keys(settings).length > 0 ? { settings } : {}),
          onProgress: ({ done, total, note }) => {
            if (Date.now() - lastShown < 2000 && done !== total) return;
            lastShown = Date.now();
            process.stderr.write(`  ${done}${total ? ` of ${total}` : ""} ${note ?? ""}\n`);
          },
        });
        console.log(`Imported ${result.source} with ${result.connector}.`);
        if (result.previouslyImportedAt) console.log(`(The same file was imported before, on ${dayKey(result.previouslyImportedAt)}.)`);
        for (const line of countsLines(result.counts, ownerOf(result.connector)?.definition.connectors?.countsSaid)) console.log(line);
        // What the connector's module says of it (friend map's: the notes filled from an address book, and the people).
        for (const line of result.said) console.log(line);
        return;
      }
      case "connectors": {
        // A live connector runs inside the server, so its state is the server's to tell.
        const running = await serverConnectors();
        for (const c of await host.statuses()) {
          console.log(`${c.id} (${c.platform ?? "?"}): ${c.status}${c.enabled ? "" : ", switched off"}`);
          if (c.companion) console.log(`  needs ${c.companion} running`);
          if (c.capabilities.sync) {
            const live = running?.find((r) => r.id === c.id)?.live;
            console.log(`  live: ${live ? `${live.state}${live.detail ? ` (${live.detail})` : ""}` : running ? "not run by the server" : `the server does not answer at ${serverUrl()}`}`);
          }
          if (c.lastOkAt) console.log(`  last good run ${dayKey(c.lastOkAt)}`);
          if (c.lastError) console.log(`  last error: ${c.lastError}`);
        }
        return;
      }
      case "enable":
      case "disable": {
        if (!args[0]) throw new Error(`name the connector to ${command}`);
        const connector = await host.setEnabled(args[0], command === "enable");
        console.log(`${connector} is ${command === "enable" ? "on" : "off"} (data/connectors/${connector}.json).`);
        return;
      }
      case "calendar": {
        const what = args[0];
        if (what !== undefined && what !== "check" && what !== "rebuild") throw new Error("calendar takes nothing, check or rebuild");
        // The modules of this checkout, on, off or broken: a module's rows the calendar holds that is none of them are another checkout's, or left by one taken away, and stay as they are.
        const installed = new Set([...modules.on, ...modules.off, ...modules.broken].map((module) => module.id));
        const absentLine = ({ module, rows }: AbsentRows) =>
          `${rows} ${rows === 1 ? "row" : "rows"} of ${module}, a module not installed in this checkout: left as ${rows === 1 ? "it is" : "they are"}`;
        // A module that broke as the archive opened, its rows never built (no mark): out of every command below, so said by
        // each, and failing it, until a start builds it.
        const marks = archive.calendar.built();
        const unbuiltBroken = archive.broken.filter((module) => !marks.has(module.id));
        const sayUnbuiltBroken = () => {
          for (const module of unbuiltBroken) console.log(`${module.id}: broken and not built, so left out: ${module.problem}`);
          if (unbuiltBroken.length > 0) code = 1;
        };
        if (what === "rebuild") {
          // Each module on, on its own: one whose rows cannot be read or kept is said, left as it is with its mark, and fails the command.
          const counts = archive.calendar.rebuild({
            failed: (module, error, unread) => {
              console.log(`${module}: its rows could not be ${unread ? "read" : "kept in the calendar"}, so they are left as they are: ${error.message}`);
              code = 1;
            },
          });
          for (const [module, made] of Object.entries(counts)) console.log(`${module}: ${countsText(made)}`);
          for (const absent of archive.calendar.absent(installed)) console.log(absentLine(absent));
          sayUnbuiltBroken();
          console.log(`Calendar rebuilt from the archive: ${archive.calendar.sink.count()} rows.`);
          return;
        }
        if (what === "check") {
          const drift = archive.calendar.drift(installed);
          const absent = archive.calendar.absent(installed);
          if (values.json) console.log(JSON.stringify({ drift, absent, unbuilt: unbuiltBroken.map(({ id, problem }) => ({ id, problem })) }, null, 2));
          else {
            for (const row of drift) console.log(`${row.module} ${row.kind} ${row.origin} ${row.nativeId}: ${row.change}`);
            for (const rows of absent) console.log(absentLine(rows));
            sayUnbuiltBroken();
            console.log(drift.length === 0 ? `The calendar is what the archive would push${unbuiltBroken.length > 0 ? " of the modules it could build" : ""}: nothing to change.` : `${drift.length} ${drift.length === 1 ? "row" : "rows"} a rebuild would change (npm run archive -- calendar rebuild).`);
          }
          if (drift.length > 0 || unbuiltBroken.length > 0) code = 1;
          return;
        }
        const summary = archive.calendar.sink.summary();
        // When each module's rows were last built from its store, A to Z: every module the calendar keeps a mark of (on,
        // off or not installed), and, as null, every module on or broken that has none.
        const broken = new Map(unbuiltBroken.map((module) => [module.id, module.problem]));
        const built = Object.fromEntries([...new Set([...marks.keys(), ...archive.calendar.unbuilt(), ...broken.keys()])].sort().map((module) => [module, marks.get(module) ?? null]));
        if (values.json) console.log(JSON.stringify({ built, summary }, null, 2));
        else {
          for (const row of summary) console.log(`${row.module} ${row.kind} (${row.shape}): ${row.count}, ${row.firstDay} to ${row.lastDay}`);
          console.log(`${archive.calendar.sink.count()} rows.`);
          for (const [module, at] of Object.entries(built)) {
            if (!broken.has(module)) console.log(`${module}: ${at === null ? "on and not built (npm run archive -- calendar rebuild builds it)" : `built at ${at}`}`);
          }
          sayUnbuiltBroken();
        }
        if (unbuiltBroken.length > 0) code = 1;
        return;
      }
      case "mcp":
        return mcpCommand(new McpKeys(archive.coreDb), args, values as { grant?: string[]; agent?: string; last?: string }, Date.now());
      case "edits":
        return editsCommand(tableEditsOf(archive, tabsWith(moduleTabs({ on: archive.modules }))), args, values, readerFromEnvironment());
      case "content-log": {
        const reads = archive.contentLog.list({ limit: values.limit ? Number(values.limit) : 50 });
        for (const read of reads) console.log(contentReadLine(read));
        console.log(reads.length === 0 ? "No content has been read through timeline, search, read-messages, event-content, the app's content routes or the viewer." : `${reads.length} shown, the latest first.`);
        return;
      }
      case "refile": {
        const day = args[0];
        if (!day || !/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new Error("name the day whose close moved, YYYY-MM-DD: refile <day> [--apply]");
        const refiles = refilesOf(archive.calendarDb, day);
        if (refiles.length === 0) {
          console.log(`${day} closes at ${when(dayCloseOf(day).at)}, where it was filed: nothing to re-file.`);
          return;
        }
        for (const refile of refiles) {
          const between = `${when(Math.min(refile.from, refile.to))} and ${when(Math.max(refile.from, refile.to))}`;
          console.log(`${day} was filed closing at ${when(refile.from)}, and closes at ${when(refile.to)}: what began between ${between} moves.`);
          const said = await Effect.runPromise(refileThrough(archive.modules.map((module) => ({ id: module.id, refileDay: module.answers.refileDay })), refile, false));
          for (const { module, line } of said.lines) console.log(`  ${module}: ${line}`);
          for (const { module, why } of said.failed) console.log(`  ${module}: could not say what it would re-file: ${why}`);
          if (said.lines.length === 0 && said.failed.length === 0) console.log("  No module would re-file anything.");
          if (said.failed.length > 0) code = 1;
        }
        if (values.apply) {
          queueAsked(archive.calendarDb, day, Date.now());
          console.log(`Queued: the running server re-files ${day} within a minute (its log says each line as [refile]).`);
        } else console.log(`A dry run: nothing was changed (--apply has the server re-file it).`);
        return;
      }
      case "backup":
      case "migrate":
        // Answered above, before the archive is opened, as opening it can bring its schema up to date.
        throw new Error(`${command} is answered before the archive is opened`);
      default: {
        // Every one of the core's commands is answered here or above: one added to CORE_COMMANDS alone does not typecheck.
        const unanswered: never = command;
        throw new Error(`the core's command ${String(unanswered)} has no answer`);
      }
    }
  }

  /** One row of the trail: when, how often until when, from where and by whom, what and why. */
  function contentReadLine(read: ContentReadRow): string {
    const often = read.reads > 1 ? ` (${read.reads} times, to ${when(read.lastAt).slice(-5)})` : "";
    const who = read.surface === "cli" || read.surface === "mcp" || read.surface === "job" ? `${read.surface} ${read.reader ?? "(unnamed)"}` : read.surface;
    const scope = Object.entries(read.scope).map(([key, value]) => {
      for (const module of archive.modules) {
        const words = module.db ? module.definition.describeScope?.(module.db, key, value) : null;
        if (words) return words;
      }
      if (key === "words") return JSON.stringify(value);
      return value === true ? key : `${key} ${value}`;
    });
    return `#${read.id}  ${when(read.at)}${often}  ${who}  ${read.what} ${scope.join(", ")}${read.why ? `: ${read.why}` : ""}`;
  }
}

function serverUrl(): string {
  return archiveUrl().replace(/\/+$/, "");
}

/** The connectors as the running server reports them, if it answers. */
async function serverConnectors(): Promise<ConnectorStatus[] | null> {
  try {
    const response = await fetch(`${serverUrl()}/api/archive/connectors`, { signal: AbortSignal.timeout(1500) });
    return response.ok ? ((await response.json()) as ConnectorStatus[]) : null;
  } catch {
    return null;
  }
}

