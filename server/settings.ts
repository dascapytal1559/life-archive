// The archive's owner's settings: everything about one person's archive that is not code, so the code holds nothing of
// theirs. Two files, both outside what git keeps (docs/settings.md lists every key and its default):
//
//   .env.local                   addresses and paths on this machine, read by envSetting (dataHome.ts); .env.example
//                                lists every key
//   settings.json                in the archive's folder, for the values with a shape: read here, once, against the schema
//                                below, which holds every default. It travels with the archive and its backups.
//
// A stranger's copy runs with no settings.json at all, on the defaults. A file that is there and wrong stops the process
// with what is wrong, a key no setting has among it, since a value misspelled would otherwise show a default without a
// word. A module keeps its own settings in settings.json too, under its id (`"garden": {...}` for a module garden): the core
// takes a key it does not know that names an installed module as that module's, and the module reads it against its own
// schema, as strictly (moduleSettingsOf); a key settings.json no longer takes is refused, saying where it goes (retiredSettings.ts). LIFE_ARCHIVE_SETTINGS names another file to read instead (the tests name
// the made-up settings: testing-data/settings.json with each module's own section, fixtures/testingSettings.ts).
//
// `settings()` is the running process's settings, read once. onSettings.ts, imported early by each entry point, applies
// the ones the plain code needs before anything else loads (the clock in src/time.ts, the phone country in names.ts).

import { readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { Data, Effect, Schema } from "effect";
import { archiveFolder, namedArchiveFolder, pathSetting, REPO } from "./dataHome.ts";
import { isMissingFile } from "./files.ts";
import { departure, departureWords, type Departure } from "./manager/departed.ts";
import { firstPartyModules, installedModules, isModuleId } from "./modules/installed.ts";
import { PAGE_CHOICES } from "../src/pages.ts";
import { HELD_CORE_SECTIONS, isRetiredKey, retiredKeyProblem } from "./retiredSettings.ts";
import { upgradePages } from "./pagesUpgrade.ts";

/** The settings' file, in the archive's folder. */
export const SETTINGS_FILE = "settings.json";

/** `self`, or `fallback` when its key is left out. */
const orElse = <S extends Schema.Constraint>(self: S, fallback: () => S["Encoded"]) => Schema.withDecodingDefaultKey<S>(Effect.sync(fallback))(self);

const Names = Schema.Array(Schema.String);

/** A folder backed up beside the archive's: its path (~/ is the home folder), what is left out of it, a database in it. */
const BackupFolder = Schema.Struct({
  folder: Schema.String,
  exclude: orElse(Names, () => []),
  database: Schema.optionalKey(Schema.String),
});

/** The owner's name when settings.json sets none. */
export const DEFAULT_OWNER = "Me";

const SettingsSchema = Schema.Struct({
  /** The IANA zone the archive's days are reckoned in: the machine's unless said, and fixed once an archive is built (db.ts). */
  timeZone: orElse(Schema.String, () => Intl.DateTimeFormat().resolvedOptions().timeZone),
  /** The BCP 47 locale numbers and dates are written in: the machine's unless said. */
  locale: orElse(Schema.String, () => Intl.DateTimeFormat().resolvedOptions().locale),
  /** The language the maps' place names are drawn in (a language code Protomaps' basemaps name places in: "en", "de", "zh-Hans"): English unless said. */
  mapLanguage: orElse(Schema.String.check(Schema.isPattern(/^[a-z]{2,3}(?:-[A-Za-z]{2,4})?$/)), () => "en"),
  /** The country calling code a local number (0 and nine digits) is read in, "61"; left as written unless said. */
  phoneCountry: orElse(Schema.NullOr(Schema.String.check(Schema.isPattern(/^\d{1,3}$/))), () => null),
  owner: orElse(Schema.Struct({
    /** The owner's name, as the agents' start_here names the archive ("Riley's life archive"); DEFAULT_OWNER when unset, which names nobody. */
    name: orElse(Schema.String, () => DEFAULT_OWNER),
  }), () => ({})),
  nasBackup: orElse(Schema.Struct({
    /** The ssh hosts (~/.ssh/config) the NAS is tried at, in order. */
    hosts: orElse(Names, () => ["nas"]),
    /** The restic repository on the NAS, from its user's home; unset, there is no NAS backup. */
    repository: orElse(Schema.NullOr(Schema.String), () => null),
    /** Folders backed up beside the archive's. */
    folders: orElse(Schema.Array(BackupFolder), () => []),
  }), () => ({})),
  exportBrowser: orElse(Schema.Struct({
    /**
     * The export browser's app (exportBrowser/browser.ts; docs/data.md's "Exports on this Mac"): on macOS its .app, else
     * its program. Unset, the first Chrome Beta found: /Applications's, then the owner's own Applications'.
     */
    app: orElse(Schema.NullOr(Schema.String), () => null),
    /** Its DevTools port, on 127.0.0.1 alone, while a job holds it: a job's and the holder's, never handed to an agent. */
    port: orElse(Schema.Number.check(Schema.isInt(), Schema.isBetween({ minimum: 1024, maximum: 65535 })), () => 4657),
    /**
     * The agents' door to it, on 127.0.0.1 alone, while an agent's session holds it (exportBrowser/door.ts): the port an
     * agent is handed, which the session's holder relays to DevTools and shuts while the vault types a sign-in.
     */
    doorPort: orElse(Schema.Number.check(Schema.isInt(), Schema.isBetween({ minimum: 1024, maximum: 65535 })), () => 4658),
  }), () => ({})),
  siteHost: orElse(Schema.Struct({
    /**
     * The ssh alias (~/.ssh/config) of the site host's logged-out visits (siteHost/, docs/site-host.md): the Linux
     * machine a module's visits to social sites run on, in containers thrown away after each, rather than on this Mac.
     * Its key may run the host's gate and nothing else. Unset, there is no site host.
     */
    visits: orElse(Schema.NullOr(Schema.String.check(Schema.isPattern(/^[A-Za-z0-9._@-]+$/))), () => null),
    /**
     * The ssh alias of the site host's signed-in set (docs/site-host.md's "The signed-in set"): the browser there that
     * stays signed in to the sites its owner signed in to, reached through a bridge that types a site's saved login
     * where it is for. Its key may run the signed-in gate and nothing else. Unset, there is none.
     */
    signedIn: orElse(Schema.NullOr(Schema.String.check(Schema.isPattern(/^[A-Za-z0-9._@-]+$/))), () => null),
    /**
     * The vault's logins (siteHost/vault.ts; docs/site-host.md's "The vault"), by site: where each may be typed (its
     * origins, the websites it is approved for, and, to tighten it, only the pages `pages` lists; a PIN's, also its
     * dialog; sealed with it at save-login, so a later change here takes effect only when the login is saved again),
     * its sign-in page for `sign-in <site>`, the jobs it is handed to on standing approval, how many hand-overs a day,
     * and which bridge types it, so whose key it is sealed to: "site-host", the site host's bridges, or "local", a
     * bridge on this machine (friend map's exports on this Mac).
     */
    logins: orElse(Schema.Record(Schema.String.check(Schema.isPattern(/^[a-z0-9][a-z0-9-]{0,40}$/)), Schema.Struct({
      kind: orElse(Schema.Literals(["password", "pin"]), () => "password" as const),
      origins: Schema.Array(Schema.String.check(Schema.isPattern(/^https:\/\/[^/]+$/))),
      pages: orElse(Names, () => []),
      dialog: Schema.optionalKey(Schema.String),
      signIn: Schema.optionalKey(Schema.String.check(Schema.isPattern(/^https:\/\//))),
      jobs: orElse(Names, () => []),
      dailyLimit: orElse(Schema.Number.check(Schema.isInt(), Schema.isBetween({ minimum: 1, maximum: 100 })), () => 10),
      bridge: orElse(Schema.Literals(["site-host", "local"]), () => "site-host" as const),
    })), () => ({})),
  }), () => ({})),
  iphone: orElse(Schema.Struct({
    /**
     * The modules' commands the iPhone's cable trigger runs, in order, when the owner's iPhone is plugged into this Mac,
     * and again as it is unlocked or left there (server/iphone/onCable.ts; docs/iphone.md's "On the cable"): each the words after `npm run module --`
     * (["friend-map", "iphone-topup"]), which decide for themselves whether anything is due. None unless said.
     */
    onCable: orElse(Schema.Array(Schema.Array(Schema.String.check(Schema.isPattern(/^[A-Za-z0-9._-][A-Za-z0-9._:=-]*$/))).check(Schema.isMinLength(2))), () => []),
  }), () => ({})),
  /** What a module not switched by name follows (src/pages.ts): "added", the base alone; "ready", the base and every ready module; or "all", every module. */
  pages: orElse(Schema.Literals(PAGE_CHOICES), () => "added" as const),
  /** Each module's switch, by id ({"health": false}); a module not named follows `pages` and its mark, and one named must be installed (server/modules/loader.ts). */
  modules: orElse(Schema.Record(Schema.String, Schema.Boolean), () => ({})),
});

/** The core's keys of settings.json: any other must name an installed module, and is that module's own. */
const CORE_KEYS: ReadonlySet<string> = new Set(Object.keys(SettingsSchema.fields));

/**
 * Whether `key` is a top-level key of settings.json the core reads as its own: a setting of the core's or a key it no
 * longer takes, which it refuses (retiredSettings.ts). A module whose id were one could never have a section of its
 * own, so `new` makes none of that id.
 */
export const isCoreSettingsKey = (key: string): boolean => CORE_KEYS.has(key) || isRetiredKey(key);

export type Settings = typeof SettingsSchema.Type & {
  /**
   * Each installed module's own settings, by its id: the top-level key settings.json names it by, as written, which the
   * module reads against its own schema (moduleSettingsOf; docs/settings.md's "A module's own settings").
   */
  readonly moduleSettings: Readonly<Record<string, unknown>>;
};

/** A settings file that cannot be used, in words: it stops the process rather than run on defaults its owner did not choose. */
export class SettingsProblem extends Data.TaggedError("SettingsProblem")<{ readonly message: string }> {}

/** Whether `path` is a folder: not when it is missing, a file, or cannot be looked at. */
function isFolder(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

/** The file LIFE_ARCHIVE_SETTINGS names (the environment, then .env.local), from the repository; null when it names none. */
function namedSettingsFile(options: { root?: string; env?: NodeJS.ProcessEnv }): string | null {
  const named = pathSetting("LIFE_ARCHIVE_SETTINGS", options);
  return named ? resolve(options.root ?? REPO, named) : null;
}

/** Where the settings of the archive kept at `folder` are read from: LIFE_ARCHIVE_SETTINGS's file, else its settings.json. */
function settingsFile(folder: string, options: { root?: string; env?: NodeJS.ProcessEnv }): { file: string; named: boolean } {
  const named = namedSettingsFile(options);
  return named === null ? { file: join(folder, SETTINGS_FILE), named: false } : { file: named, named: true };
}

/**
 * The commit that took the module `id` out of the checkout at `root` (departed.ts), or null. A machine without git, or a
 * checkout folder git cannot be run in, gives null too: the refusal it words is a refusal still, in its plainer words.
 */
function departedOrNull(id: string, root: string): Departure | null {
  try {
    return departure(id, root);
  } catch {
    return null;
  }
}

/**
 * The settings of the archive kept at `folder`, every key not named at its default; SettingsProblem when its file cannot
 * be used; with no archive's folder (null), the file LIFE_ARCHIVE_SETTINGS names, else the defaults alone. What is read
 * and left as written (a section of a module this checkout does not have) is said through `warn` (standard error unless
 * given): a reader that reads them again and again, as the Modules page's route does, leaves that to the process's first
 * read (settings()).
 */
export function loadSettings(folder: string | null, options: { root?: string; env?: NodeJS.ProcessEnv; warn?: (line: string) => void } = {}): Settings {
  // No archive's folder has no settings.json of its own: what is read is never an archive's own file, to be moved as read.
  const { file: read, named } = folder === null ? { file: namedSettingsFile(options), named: true } : settingsFile(folder, options);
  // What the messages below call it: with no file at all, the defaults.
  const file = read ?? "the defaults";
  let text = "{}";
  try {
    if (read !== null) text = readFileSync(read, "utf8");
  } catch (error) {
    if (named || !isMissingFile(error)) throw new SettingsProblem({ message: `${file} could not be read: ${(error as Error).message}` });
  }
  let written: unknown;
  try {
    written = JSON.parse(text);
  } catch (error) {
    throw new SettingsProblem({ message: `${file} is not JSON: ${(error as Error).message}` });
  }
  // A key the core does not know that names an installed module is that module's own, for it to check; any other is
  // left for the schema to refuse, so a key misspelled still stops the process.
  const moduleSettings: Record<string, unknown> = {};
  if (typeof written === "object" && written !== null && !Array.isArray(written)) {
    const own = written as Record<string, unknown>;
    const installed = installedModules(options.root ?? REPO, options.env).map((m) => m.id);
    // A key settings.json no longer takes stops it, saying where its setting goes.
    const retired = retiredKeyProblem(own);
    if (retired) throw new SettingsProblem({ message: `${file} is not what docs/settings.md describes: ${retired}` });
    // settings.json is every checkout's: a section of a module another checkout has is left to it, named as the file
    // writes it. Three signs tell such a section from a misspelt setting of the core's: `modules` switches it; one of
    // the core's old sections went into it (HELD_CORE_SECTIONS, retiredSettings.ts); or the archive's folder holds that
    // module's data, a folder modules/<key>/ there (store.ts's MODULES_FOLDER), which is plain proof and names nobody.
    // With no archive's folder (a file LIFE_ARCHIVE_SETTINGS names alone) there is no folder to hold it.
    const switched = own.modules;
    const moduleOf = (key: string) =>
      HELD_CORE_SECTIONS.has(key) ||
      (typeof switched === "object" && switched !== null && !Array.isArray(switched) && Object.hasOwn(switched, key)) ||
      (folder !== null && isModuleId(key) && isFolder(join(folder, "modules", key)));
    const core: Record<string, unknown> = {};
    const ignored: string[] = [];
    for (const [key, value] of Object.entries(own)) {
      if (CORE_KEYS.has(key)) core[key] = value;
      else if (installed.includes(key)) moduleSettings[key] = value;
      else if (moduleOf(key)) ignored.push(`"${key}"`);
      else {
        // A section that outlived its module's data (deleted by hand):
        // this checkout's history says the module left, so the refusal says how to clear it. Asked only here, as it runs
        // git; only of a module's id, which departure() puts in a pattern; and never of one the first-party list names now,
        // which is only not fetched, though its files' deletion from the repository reads as a departure (departed.ts).
        const root = options.root ?? REPO;
        const departed = isModuleId(key) && !firstPartyModules(root).includes(key) ? departedOrNull(key, root) : null;
        if (departed !== null) {
          const kept = folder === null ? "" : " The archive keeps no data of it, so nothing reads the section.";
          throw new SettingsProblem({ message: `${file} is not what docs/settings.md describes: "${key}" is the settings section of a module that left: ${departureWords(key, departed)}.${kept} Take "${key}" out of ${file}, keeping its words elsewhere if they may be wanted again.` });
        }
        const have = installed.length === 0 ? "none is installed" : `the installed modules are ${installed.join(", ")}`;
        throw new SettingsProblem({ message: `${file} is not what docs/settings.md describes: "${key}" is no setting of the core's, and no module ${key} is installed (${have})` });
      }
    }
    if (ignored.length > 0) (options.warn ?? console.error)(`${file}: ${ignored.join(", ")} ${ignored.length === 1 ? "is a setting" : "are settings"} of a module this checkout does not have, so ${ignored.length === 1 ? "it is" : "they are"} left as written and not read here (docs/settings.md)`);
    written = core;
  }
  let settings: Settings;
  try {
    settings = { ...Schema.decodeUnknownSync(SettingsSchema)(written, { onExcessProperty: "error" }), moduleSettings };
  } catch (error) {
    throw new SettingsProblem({ message: `${file} is not what docs/settings.md describes: ${(error as Error).message}` });
  }
  try {
    new Intl.DateTimeFormat(settings.locale, { timeZone: settings.timeZone });
  } catch (error) {
    throw new SettingsProblem({ message: `${file}: ${(error as Error).message}` });
  }
  return settings;
}

/**
 * The module `id`'s own settings in `from` (this process's, unless given), read against its `schema`, as strictly as the
 * core's: a key the schema does not know is refused, so a misspelt one never leaves a default standing without a word.
 * Its section left out is `{}`, every key at its default. SettingsProblem when the section is not what the schema says.
 */
export function moduleSettingsOf<S extends Schema.Decoder<unknown>>(id: string, schema: S, from: Settings = settings()): S["Type"] {
  try {
    return Schema.decodeUnknownSync(schema)(from.moduleSettings[id] ?? {}, { onExcessProperty: "error" });
  } catch (error) {
    throw new SettingsProblem({ message: `the settings' "${id}", the ${id} module's own, is not what its README describes: ${(error as Error).message}` });
  }
}

/** The file this process's settings are read from: LIFE_ARCHIVE_SETTINGS's, else settings.json in the archive's folder (for a command that rewrites it, as a module's migration of its own keys does). */
export const settingsPath = (): string => settingsFile(archiveFolder(), {}).file;

let read: Settings | undefined;

/**
 * This process's settings: its archive's, read once, after the upgrades of what is on by default (pagesUpgrade.ts) of
 * its own settings.json, whichever file they are read from (a file LIFE_ARCHIVE_SETTINGS names is never written). With
 * no archive's folder named (dataHome.ts), the file LIFE_ARCHIVE_SETTINGS names, else
 * the defaults, and no folder upgraded: so what needs the settings alone (the documents, the demo's build, the checks)
 * runs in any checkout, and what needs the archive refuses where it asks for its folder.
 */
export const settings = (): Settings => {
  if (read) return read;
  const folder = namedArchiveFolder();
  if (folder === null) return (read = loadSettings(null));
  upgradePages(folder, join(folder, SETTINGS_FILE));
  return (read = loadSettings(folder));
};

