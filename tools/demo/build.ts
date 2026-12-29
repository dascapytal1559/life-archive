// npm run build:demo [-- --out <dir>] [--no-network] [--keep] [--pages ready|all] [--modules <id,...>|none] [--open <place>] [--no-console] [--real-<id> <day>] [--no-override] [--refuse-archive <folder>] [--folder <a module's folder>]:
// the static demo (docs/demo.md), a site of plain files with no server behind it, in dist-demo/ unless --out names
// another (new or emptied first), built for the root of a site of its own. It shows every page this repository ships,
// each module with its made-up data (the public demo's, deploy.ts), or
// with --pages ready the base and the modules marked ready alone, or with --modules the base and exactly the modules it
// names (none: the base alone), whatever their marks. Its root opens the console's Events, or the place --open names: a
// place in the console (<page> or <page>/<view>) or a module's page of its own by its address, full screen. So one build
// makes the archive's demo (the default) and a module's (--modules <id> --open <its place>). --no-console builds the page of its
// own --open names alone, with no console: the site holds that page, its module's made-up database and what it asks,
// and nothing of the console's (a module's own site, moduleSite.ts).
// --real-<id> <day>, for each module that declares real data a demo may hold (sdk/server.ts's `demo.real`: rituals',
// so --real-rituals), puts that module's snapshot of that day (snapshot.ts, npm run snapshot:<id>) in place of its
// made-up store, for a build for this Mac alone (realData.ts): marked,
// refused by the check and announced by serve:demo, and goes to the archive's folder's demo-builds/, never into git.
// Without --real-<id>, this Mac's override (override.ts, demo-override.json in the archive's folder) does the same
// by itself when it is there, unless --no-override, and takes the owner's own settings it names (his rail's
// order, a module's own) besides; the demos built for deploying (deploy.ts) never read it.
// --modules naming a module installed here that is not first-party (a private one, a new one: .gitignore does
// not name it) builds in a checkout of its own that holds it as its own, the core and the base beside it and nothing
// else private (privateModule.ts), of made-up data alone; a build here never holds such a module. --refuse-archive <folder> adds an archive's folder to those the
// demo is checked against (that build is given this checkout's). --folder <folder> is the demo of the one module kept
// in that folder, a folder of its own beside the checkout (tools/module/cli.ts's `demo` gives it): the base and that
// module, built in a checkout of its own as a private module's is, whatever --modules says.
//
//   1. a made-up folder, the testing data's crowd (npm run testing-data -- --crowd), in a temporary folder (for a build
//      with real data, in the archive's folder's demo-builds/, and never kept: --keep is refused for one);
//   2. the archive's server run over it, and asked what the demo keeps of it (record.ts): each answer at
//      demo-data/answers/, each file it answers at its own path, each module's by its `demo.record` (with the network,
//      what one fetches of the open data first);
//   3. its databases copied in, gzipped, at demo-data/db/, for what the pages answer themselves (sdk/demo.ts);
//   4. the console's page and each module's page of its own built over the demo's backend, told the routes it
//      answers, as one build, so what they share is built once (vite.ts);
//   5. what Cloudflare Pages reads beside the files (_redirects, _headers) and the pages' 404s (site.ts);
//   6. the check (check.ts): only what a demo is made of, and nothing of a real archive's; it fails the build.
//
// A module the demo was to hold (by --modules, by the base's mark, or by --pages) that does not load fails the build
// before anything is recorded, each named with the loader's reason: a demo is never "ready" without what it was to show.
// Nor is one meant to be whole built in a checkout that lacks a first-party module (absentRefusal): --pages all refuses
// while any is absent; --modules refuses only a named one.
//
// Nothing of this machine's goes in: the made-up folder alone is read, the server is run with a bare environment, and
// the check scans every file with the archive's private names when this checkout names an archive's folder (none on a
// build server, or in a checkout that names none; in a worktree, the main checkout's archive too), and says so loudly
// when it found none.

import "../../server/onPinnedNode.ts";
import "../../server/onSettings.ts";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { DatabaseSync } from "node:sqlite";
import { gzipSync } from "node:zlib";
import { Effect } from "effect";
import { build } from "vite";
import { answerFile, databaseFile, DEMO_DATA } from "../../sdk/demo.ts";
import { CALENDAR_FILE } from "../../server/calendar/db.ts";
import { run } from "../../server/childProcess.ts";
import { archiveFolder, archivesOf, namedArchiveFolder, NO_ENV_FILE, REPO } from "../../server/dataHome.ts";
import { runMain } from "../../server/effectRuntime.ts";
import { absentFirstParty, absentWords, STAGE_WORDS } from "../../server/modules/installed.ts";
import { loadModules, FIRST_PARTY_ONLY, type BrokenModule } from "../../server/modules/loader.ts";
import { moduleDatabaseFile } from "../../server/modules/store.ts";
import { namesRefusal, privacyOfArchives } from "../../server/privacyScan/names.ts";
import { checkDemo, uncheckedLine, picturesLine, type DemoPicture } from "./check.ts";
import { asFreshInstall, DEMO_PAGES, demoBaseIds, demoModuleIds, exactSwitches, recordDemo, type DemoPages } from "./record.ts";
import type { PagesDev } from "./oneAddress.ts";
import { DEFAULT_OPEN, openingAddress, writeSite } from "./site.ts";
import { demoConfig, demoPage, pageDemoRoot } from "./vite.ts";
import { EVENTS_ASPECT } from "../../viewer/console/eventsPaths.ts";
import { insideGit, REAL_BUILDS_FOLDER, REAL_DATA_MARK, REAL_DATA_NOTICE, realFlag, realIds, realScratches, realScratchPrefix, realBuildOut, realDataWhat, stillBuildingLine, type RealDataMark } from "./realData.ts";
import { demoSource, OVERRIDE_FILE, repositoryAspects, type LocalWorkspace } from "./override.ts";
import { openingDay } from "./openingDay.ts";
// snapshot.ts loads every module to find each one's real data, which a build of made-up data alone has no need of:
// imported only for a real one.
import type { RealData } from "./snapshot.ts";
import { buildPrivate, privateAmong, privateRefusal, REFUSE_ARCHIVE } from "./privateModule.ts";

/** Where the demo is built unless --out names another. */
export const DEMO_OUT = join(REPO, "dist-demo");

/** A made-up database at `file`, as the demo copies it: whole (VACUUM INTO, so no -wal is left out) and gzipped. */
function copyDatabase(file: string, to: string, scratch: string): Promise<void> {
  const copy = join(scratch, `copy-${Math.random().toString(36).slice(2)}.sqlite`);
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    db.exec(`VACUUM INTO '${copy.replaceAll("'", "''")}'`);
  } finally {
    db.close();
  }
  return readFile(copy).then(async (bytes) => {
    await mkdir(dirname(to), { recursive: true });
    await writeFile(to, gzipSync(bytes, { level: 9 }));
    await rm(copy);
  });
}

/** Each module's snapshot's day a build holds, by its id: what its mark says (realData.ts). */
const daysOf = (real: readonly RealData[]): Record<string, string> => Object.fromEntries(real.map(({ id, day }) => [id, day]));

/** What a build with modules' real data or the owner's workspace holds, as its mark says (realData.ts); null for neither. */
const heldBy = (real: readonly RealData[], workspace?: LocalWorkspace): Omit<RealDataMark, "builtAt"> | null =>
  real.length > 0 || workspace ? { notice: REAL_DATA_NOTICE, ...(real.length > 0 ? { real: daysOf(real) } : {}), ...(workspace ? { workspace: workspace.names } : {}) } : null;

/**
 * Why a demo cannot be built when modules it was to hold are broken (`broken`: the loader's, of the modules switched on
 * for it, by --modules, by the base's mark or by --pages), each with the step it stopped at and the loader's reason;
 * null when none is. A module broken is never left out quietly: the demo would say it shows what it does not.
 */
export function brokenRefusal(broken: readonly BrokenModule[]): string | null {
  if (broken.length === 0) return null;
  const each = broken.map((m) => `${m.id}, at ${STAGE_WORDS[m.stage]} (${m.problem})`).join("; ");
  return `the demo was to hold ${broken.length === 1 ? "a module that is" : `${broken.length} modules that are`} broken, so it is not built: ${each}. Mend ${broken.length === 1 ? "it" : "each"} (npm run modules -- check ${broken.map((m) => m.id).join(" ")} says why), then build again`;
}

/**
 * Why a demo meant to be whole is not built in a checkout that lacks the first-party modules `absent`, or null. The
 * demo of every page (--pages all) is every first-party module's, so any absent one refuses it. The demo of the ready
 * pages goes on without one: an absent module's own mark cannot be read, as its manifest is absent with it. A demo of
 * modules named (--modules) is not asked here: it refuses a named one that is not in this repository.
 */
export function absentRefusal(pages: DemoPages, absent: readonly string[]): string | null {
  const words = pages === "all" ? absentWords(absent) : null;
  return words === null ? null : `the demo of every page is not built, as it would go without ${absent.length === 1 ? "one" : "some"} of what it is meant to hold and not say so: ${words}; then build again`;
}

/** The modules --modules names (each given once per list, a list with commas), in order: `none` among them. */
export const namedModules = (lists: readonly string[]): string[] => lists.flatMap((list) => list.split(",")).map((id) => id.trim()).filter(Boolean);

/**
 * --pages and --modules as given (--modules once per list, each a list with commas), as the build takes them: its pages,
 * and when --modules is given, the modules on beside the base (none: none of them). Throws on a choice it refuses,
 * saying what to ask instead: `installed` and `base` are the modules a demo can hold and the base's (record.ts).
 */
export function demoChoices(pages: string | undefined, modules: readonly string[] | undefined, installed: readonly string[], base: readonly string[]): { pages: DemoPages; modules?: string[] } {
  if (pages === "added") throw new Error("--pages added is the base alone: build it with --modules none");
  if (pages !== undefined && !(DEMO_PAGES as readonly string[]).includes(pages)) throw new Error(`--pages takes ${DEMO_PAGES.join(" or ")}, not ${JSON.stringify(pages)}`);
  if (modules === undefined) return { pages: (pages as DemoPages | undefined) ?? "all" };
  const named = namedModules(modules);
  if (named.length === 0) throw new Error(`--modules takes the modules on (${installed.filter((id) => !base.includes(id)).slice(0, 2).join(",") || "their ids, with commas"}), or none for the base alone`);
  if (named.includes("none") && named.length > 1) throw new Error("--modules none is the base alone, never with a module beside it");
  if (pages !== undefined) throw new Error("--modules names every module on, whatever its mark: --pages is for a build without it");
  const only = named[0] === "none" ? [] : named;
  exactSwitches(only, installed, base);
  return { pages: "ready", modules: only };
}

/** Builds the demo into `out` (see the top). */
/** `archives`: the archive folders on this machine the demo may hold nothing of and is checked against (archivesOf). */
/** `pages`: every page this repository ships ("all", the default: the public demo, every module with its made-up data), or the base and every module marked ready ("ready"). */
/** `modules`: the base and exactly these modules on, by id, whatever their marks and `pages` (none: the base alone); left out, `pages` decides. */
/** `open`: the place the site's root opens (site.ts's openingAddress): the console's Events unless named. */
/** `withConsole`: false builds the page of its own `open` names alone (--no-console): no console, no other page, and only that page's module's database. */
/** `real`: modules' real snapshots in place of their made-up stores, for a build never published (snapshot.ts). */
/** `workspace`: the owner's own settings (override.ts), for a build never published: his rail's order, a module's own. */
/** `pagesDev`: for a build deployed to a Pages project with a domain of its own, what its *.pages.dev addresses answer: sent there, or switched off (oneAddress.ts). */
/** `mustSeeNames`: a build to be deployed, whose check must itself have read a real archive's private names: one that did not is a problem (names.ts's namesRefusal). */
/** `archive`: the archive's folder, where a build with real data makes its scratch folder (demo-builds/), never anywhere else; such a build keeps none, and refuses without one. */
export const buildDemo = ({
  out,
  network,
  keep,
  log,
  archives = archivesOf(),
  archive,
  pages = "all",
  modules: only,
  open = DEFAULT_OPEN,
  withConsole = true,
  real = [],
  workspace,
  pagesDev,
  mustSeeNames = false,
}: {
  out: string;
  network: boolean;
  keep: boolean;
  log: (line: string) => void;
  archives?: readonly string[];
  archive?: string;
  pages?: DemoPages;
  modules?: readonly string[];
  open?: string;
  withConsole?: boolean;
  real?: readonly RealData[];
  workspace?: LocalWorkspace;
  pagesDev?: PagesDev;
  mustSeeNames?: boolean;
}) =>
  Effect.gen(function* () {
    if (!withConsole && !open.startsWith("/")) return yield* Effect.fail(new Error(`a demo with no console is a page of its own alone: --open names that page by its address (as /pages/<its page>), not ${JSON.stringify(open)}`));
    const left = only ? real.find(({ id }) => !only.includes(id)) : undefined;
    if (left) return yield* Effect.fail(new Error(`a demo with the real ${left.id} holds ${left.id}: name it among --modules`));
    // Exactly these modules' switches, every other module's off: a name this repository does not have stops it here.
    const exact = only ? yield* Effect.try({ try: () => exactSwitches(only, demoModuleIds(), demoBaseIds()), catch: (error) => error as Error }) : undefined;
    // What a build with real data carries, saying what it holds (realData.ts); none for one of made-up data alone.
    const mark = heldBy(real, workspace);
    if (mark) {
      // Never where git could take it.
      if (insideGit(out)) return yield* Effect.fail(new Error(`a demo with real data is never written inside a git checkout (${out}): build it into the archive's folder, the default`));
      if (keep) return yield* Effect.fail(new Error("a demo with real data keeps no scratch folder: --keep is for a build of made-up data alone"));
      if (archive === undefined) return yield* Effect.fail(new Error("a demo with real data is built in the archive's folder (its demo-builds/), and none was given"));
      log(`WARNING: building with ${realDataWhat({ ...mark, builtAt: "" })}: ${REAL_DATA_NOTICE}`);
    }
    // Where a build with real data makes its scratch folder; one of made-up data alone makes it in the temporary folder.
    const builds = mark && archive !== undefined ? join(archive, REAL_BUILDS_FOLDER) : null;
    const scratch = yield* Effect.promise(async () => {
      if (builds === null) return mkdtemp(join(tmpdir(), "life-archive-demo-"));
      await mkdir(builds, { recursive: true });
      for (const left of realScratches(builds)) {
        if (left.running) log(stillBuildingLine(left));
        else await rm(left.path, { recursive: true, force: true });
      }
      return mkdtemp(realScratchPrefix(builds));
    });
    const folder = join(scratch, "made-up");
    const home = join(scratch, "home");
    yield* Effect.promise(() => mkdir(home));
    // A private module (one .gitignore does not name) is not installed for any of it: its code, name and database stay out.
    const env = { PATH: process.env.PATH, HOME: home, TMPDIR: process.env.TMPDIR, [NO_ENV_FILE]: "1", [FIRST_PARTY_ONLY]: "1" };
    yield* Effect.gen(function* () {
      // Read before the made-up data is, so a build that runs past midnight never opens on a week the data stops short of.
      const opensOn = openingDay(Date.now());
      log(`Making the demo's made-up folder (the testing data's crowd) in ${folder}`);
      yield* run(process.execPath, ["--no-warnings", join(REPO, "server", "fixtures", "testing-data.ts"), folder, "--crowd"], { cwd: REPO, env });
      // The modules switched on by name whatever their mark: each whose real store it holds.
      const on: string[] = [];
      if (real.length > 0) {
        const { placeSnapshot } = yield* Effect.promise(() => import("./snapshot.ts"));
        for (const data of real) {
          yield* Effect.promise(() => placeSnapshot(data, folder));
          on.push(data.id);
          log(`Put the ${data.id} snapshot of ${data.day} in the made-up folder, in place of the made-up store.`);
        }
      }
      if (workspace?.pages.modules?.length) {
        // Each module's own settings of his (its `demo.workspace`: a page's saved look, which it is built with).
        yield* Effect.promise(() => workspace.place(folder));
        log(`Put the owner's own settings of ${workspace.pages.modules.join(", ")} in the made-up folder.`);
      }
      // The modules on in it, as the server it records reads its settings: their answers, their pages.
      const switches = asFreshInstall(folder, pages, on, exact);
      const shown = yield* Effect.promise(() => loadModules({ switches: switches.modules, pages: switches.pages, env }));
      // A module the demo was to hold that does not load fails it, before the minute of recording: a demo without it
      // would say it shows what it does not.
      const broken = brokenRefusal(shown.broken);
      if (broken !== null) return yield* Effect.fail(new Error(broken));
      if (only) log(`Exactly ${only.length ? only.join(", ") : "no module"} on, whatever their marks.`);
      log(`A visitor first finds ${shown.on.map((m) => m.id).join(", ") || "no module"} on.`);
      // Each at its address on the demo's site, built with the console one step under /pages/: a page elsewhere stops the build here, before the minute of recording.
      const heldPages = yield* Effect.try({
        try: () => shown.on.flatMap((m) => (m.definition.page && existsSync(join(pageDemoRoot(m.definition.page), "index.html")) ? [demoPage(m.definition.page, m.id)] : [])),
        catch: (error) => error as Error,
      });
      // Where its root opens, known before the minute of recording and building: a place this build does not have stops it.
      const aspects = [EVENTS_ASPECT, ...shown.on.flatMap((m) => (m.pages ?? []).map((page) => page.key))];
      const opens = yield* Effect.try({ try: () => openingAddress(open, { aspects, pages: heldPages.map((page) => page.path) }), catch: (error) => error as Error });
      // With no console, the page it opens on alone.
      const modulePages = withConsole ? heldPages : heldPages.filter((page) => opens.startsWith(`${page.path}/`));
      const recorded = yield* recordDemo(folder, { home, network, log, modules: shown, withConsole });
      yield* Effect.promise(async () => {
        await rm(out, { recursive: true, force: true });
        await mkdir(out, { recursive: true });
        if (mark) {
          await mkdir(dirname(join(out, REAL_DATA_MARK)), { recursive: true });
          await writeFile(join(out, REAL_DATA_MARK), `${JSON.stringify({ ...mark, builtAt: new Date().toISOString() }, null, 2)}\n`);
        }
        for (const [key, answer] of recorded.answers) {
          const file = join(out, DEMO_DATA, answerFile(key));
          await mkdir(dirname(file), { recursive: true });
          await writeFile(file, JSON.stringify(answer));
        }
        // The questions themselves, for the check and the tests: which answers the demo has.
        await writeFile(join(out, DEMO_DATA, "answers.json"), JSON.stringify([...recorded.answers.keys()].sort()));
        for (const [path, bytes] of recorded.files) {
          const file = join(out, path);
          await mkdir(dirname(file), { recursive: true });
          await writeFile(file, bytes);
        }
      });
      // Every module's database, on in this build or not: the console's demo backend opens each module's tables
      // (viewer/demo/backend.ts's MODULE_DEMOS, every module of the page's list: server/moduleList.ts). With no console,
      // the database of the page's own module alone, which its demo entry reads (friend-map's page/demo/).
      const modules = withConsole ? (yield* Effect.promise(() => loadModules({ all: true, env }))).on : shown.on.filter((m) => modulePages.some((page) => page.id === m.id));
      yield* Effect.promise(async () => {
        // The calendar and each module's: the core's own database holds nothing the demo's pages read.
        const databases = [...(withConsole ? [CALENDAR_FILE] : []), ...modules.flatMap((m) => (m.definition.database ? [moduleDatabaseFile("", m.id, m.definition.database)] : []))];
        for (const name of databases) await copyDatabase(join(folder, name), join(out, DEMO_DATA, databaseFile(name)), scratch);
        log(`Copied the made-up ${databases.join(", ")}.`);
      });
      // Nothing of the made-up folder or of a real archive may be bundled into a page.
      const refused = [folder, ...archives];
      yield* Effect.acquireUseRelease(
        // A production build whatever NODE_ENV this runs under (vitest's "test"), which is how Vite decides: a
        // development one carries each file's path on this machine (vite.ts).
        Effect.sync(() => {
          const was = process.env.NODE_ENV;
          process.env.NODE_ENV = "production";
          return was;
        }),
        () =>
          Effect.promise(async () => {
            // The console and every module page in one build; each told the routes the demo answers: the archive's,
            // and those of every module page it holds.
            await build(demoConfig(out, folder, refused, workspace?.pages ?? {}, modulePages, { withConsole, opensOn }));
          }),
        (was) => Effect.sync(() => (was === undefined ? delete process.env.NODE_ENV : (process.env.NODE_ENV = was))),
      );
      yield* Effect.promise(() => writeSite(out, { pages: modulePages.map((page) => page.path), consolePages: aspects, home: opens, withConsole, pagesDev }));
      const built = withConsole ? `the console and ${modulePages.map((page) => page.path).join(", ") || "no module page"}` : `${modulePages.map((page) => page.path).join(", ")} alone, with no console,`;
      log(`Built ${built} into ${out}, opening on ${opens}.`);
    }).pipe(Effect.ensuring(keep ? Effect.sync(() => log(`Kept the made-up folder: ${folder}`)) : Effect.promise(() => rm(scratch, { recursive: true, force: true }))));
    const privacy = privacyOfArchives(archives);
    if (privacy.note && !privacy.unnamed) log(uncheckedLine(privacy.note));
    const pictures: DemoPicture[] = [];
    const unseen = mustSeeNames ? namesRefusal(privacy) : null;
    const problems = [...(unseen ? [unseen] : []), ...(yield* Effect.promise(() => checkDemo(out, privacy, undefined, pictures)))];
    if (problems.length === 0 && pictures.length > 0) log(picturesLine(pictures));
    return problems;
  });

if (import.meta.main) {
  // A --real-<id> <day> for each module that declares real data a demo may hold (sdk/server.ts's `demo.real`).
  const { demoModules } = await import("./snapshot.ts");
  const realFlags = realIds(await demoModules()).map((id) => [id, realFlag(id)] as const);
  const { values } = parseArgs({
    options: {
      out: { type: "string" },
      "no-network": { type: "boolean" },
      keep: { type: "boolean" },
      pages: { type: "string" },
      modules: { type: "string", multiple: true },
      open: { type: "string" },
      "no-console": { type: "boolean" },
      ...Object.fromEntries(realFlags.map(([, flag]) => [flag, { type: "string" as const }])),
      "no-override": { type: "boolean" },
      [REFUSE_ARCHIVE]: { type: "string", multiple: true },
      folder: { type: "string" },
    },
  });
  // The archives it is checked against: this checkout's, and those a build in a checkout of its own is given (privateModule.ts).
  const archives = [...new Set([...archivesOf(), ...(values[REFUSE_ARCHIVE] ?? []).map((folder) => resolve(folder))])];
  // The one module kept in a folder of its own (--folder), by its id: the module the server would find there (tools/module/folder.ts).
  let folders: Record<string, string> = {};
  if (values.folder !== undefined) {
    try {
      const { soundModuleIn } = await import("../module/folder.ts");
      const kept = soundModuleIn(resolve(values.folder));
      folders = { [kept.id]: kept.folder };
      values.modules = [kept.id];
    } catch (error) {
      console.error((error as Error).message);
      process.exit(2);
    }
  }
  // A module named that is not first-party here, or kept in a folder of its own: built in a checkout of its own, which
  // holds it as its own (privateModule.ts).
  const privates = Object.keys(folders).length > 0 ? Object.keys(folders) : values.modules ? privateAmong(namedModules(values.modules)) : [];
  if (privates.length > 0) {
    const given = values as Record<string, unknown>;
    const refused = privateRefusal(privates, { real: realFlags.flatMap(([id, flag]) => (given[flag] === undefined ? [] : [id])) }, folders);
    let modules: string[];
    try {
      if (refused) throw new Error(refused);
      // What a build of the first-party modules refuses, refused here too, the modules named being among those it can hold.
      modules = demoChoices(values.pages, values.modules, [...demoModuleIds(), ...privates], demoBaseIds()).modules!;
    } catch (error) {
      console.error(`${(error as Error).message}.`);
      process.exit(2);
    }
    const code = await runMain(
      buildPrivate({
        modules,
        privates,
        folders,
        out: resolve(values.out ?? DEMO_OUT),
        ...(values.open !== undefined ? { open: values.open } : {}),
        withConsole: !values["no-console"],
        network: !values["no-network"],
        keep: values.keep ?? false,
        archives,
        log: (line) => console.log(line),
        warn: (line) => console.error(line),
      }),
    );
    process.exit(code ?? 130);
  }
  let choices: ReturnType<typeof demoChoices>;
  try {
    choices = demoChoices(values.pages, values.modules, demoModuleIds(), demoBaseIds());
  } catch (error) {
    console.error(`${(error as Error).message}.`);
    process.exit(2);
  }
  const { pages, modules } = choices;
  if (modules === undefined) {
    const lacking = absentRefusal(pages, absentFirstParty());
    if (lacking !== null) {
      console.error(`${lacking}.`);
      process.exit(2);
    }
  }
  const given = values as Record<string, unknown>;
  const named = Object.fromEntries(realFlags.flatMap(([id, flag]) => (typeof given[flag] === "string" ? [[id, given[flag]]] : [])));
  let real: RealData[] = [];
  let workspace: LocalWorkspace | undefined;
  // The archive's folder: a --real-<id> build needs it named, and says so (dataHome.ts's ArchiveNotNamed); a build of
  // made-up data reads this Mac's override from it where one is named, and none where none is.
  let archive: string | null = null;
  try {
    archive = Object.keys(named).length > 0 ? archiveFolder() : namedArchiveFolder();
    if (archive !== null) ({ real = [], workspace } = await demoSource(archive, { real: named, noOverride: values["no-override"] }, repositoryAspects(), (line) => console.error(line)));
    const held = heldBy(real, workspace);
    if (held && archive !== null && Object.keys(named).length === 0) console.error(`Using this Mac's demo override (${join(archive, OVERRIDE_FILE)}): ${realDataWhat({ ...held, builtAt: "" })}. --no-override builds the made-up demo.`);
  } catch (error) {
    console.error((error as Error).message);
    process.exit(2);
  }
  const held = heldBy(real, workspace);
  const out = resolve(values.out ?? (held && archive !== null ? realBuildOut(archive, daysOf(real)) : DEMO_OUT));
  let unchecked = false;
  const problems = await runMain(
    buildDemo({
      out,
      archives,
      network: !values["no-network"],
      keep: values.keep ?? false,
      pages,
      ...(modules ? { modules } : {}),
      ...(values.open !== undefined ? { open: values.open } : {}),
      withConsole: !values["no-console"],
      real,
      ...(workspace ? { workspace } : {}),
      ...(archive !== null ? { archive } : {}),
      log: (line) => (line.startsWith("WARNING") ? ((unchecked = true), console.error(line)) : console.log(line)),
    }).pipe(Effect.catch((error) => Effect.sync(() => [`the build failed: ${error.message}`]))),
  );
  if (problems === undefined) process.exit(130);
  if (held && !problems.some((problem) => problem.startsWith("the build failed"))) {
    // The check refuses it, as it must; what else it found is for this Mac's eyes alone too.
    for (const problem of problems) console.error(`  (the check) ${problem}`);
    console.error(`\nNOT PUBLISHABLE. ${REAL_DATA_NOTICE}\nBuilt in ${out}, with ${realDataWhat({ ...held, builtAt: "" })}: npm run serve:demo -- --out ${out} to look at it here.`);
    process.exit(0);
  }
  for (const problem of problems) console.error(problem);
  if (problems.length > 0) {
    console.error(`The demo in ${out} is not fit to publish: ${problems.length} problem${problems.length === 1 ? "" : "s"} above.`);
    process.exit(1);
  }
  console.log(`The demo is ready in ${out}${unchecked ? ", checked without the private names of an archive named (the WARNING above)" : ""}: npm run serve:demo to look at it.`);
}
