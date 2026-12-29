// The demo of a module that is not first-party (docs/demo.md's "One module's demo"): a private module's, or a new
// one's that `npm run modules -- new` made, which .gitignore does not name, built for its owner on his machine. A
// build in this checkout holds only the first-party modules (build.ts sets FIRST_PARTY_ONLY, and vite.ts's
// firstPartyOnly keeps the rest out of the pages), which is what keeps a private module's code, name and data out of a
// build anyone may see, and that rule is left as it is.
// So such a demo is built elsewhere: in a checkout of its own in a temporary folder (tools/checks/coreAlone.ts's
// copyCore, as module-alone's), holding the core, the base's modules and exactly the modules named, each committed
// there and named in that checkout's own .gitignore, a module git does not track here taken from its folder (its
// own .gitignore honoured, its packages lent, not copied). There every module present is first-party and nothing else
// private is present: not another private module, not the archive's .env.local, not its settings (the build reads the
// made-up ones), so the build there runs as any build of the first-party modules, its check unchanged, against this
// checkout's archives too; and since the private names
// the check scans for are read by the modules that keep them (friend map's people), which that checkout may lack, the
// demo is checked once more here, by this checkout's modules, before it is called ready. It is of made-up data alone,
// and says before it builds, and again when it is done, that it holds the module's code and
// made-up data, so publishing it publishes them.
//
// The demo of a module kept in a folder of its own beside the checkout (build.ts's --folder, which
// tools/module/cli.ts's `demo` gives) is built the same way, first-party or not: a build here holds no module kept
// beside the checkout, since the one build cannot take a page's files from outside its root. Its files are taken from
// its folder, wherever that is, as the module of its id in that checkout (coreAlone.ts's copyCore's `kept`).

import { spawn } from "node:child_process";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { Effect } from "effect";
import { spawnScoped } from "../../server/childProcess.ts";
import { namedArchiveFolder, REPO } from "../../server/dataHome.ts";
import { testingSettingsFile } from "../../server/fixtures/testingSettings.ts";
import { FIRST_PARTY_ONLY, firstPartyModules } from "../../server/modules/installed.ts";
import { copyCore, copyEnvironment, installedIds } from "../checks/coreAlone.ts";
import { type ArchivePrivacy, privacyOfArchives } from "../../server/privacyScan/names.ts";
import { checkDemo, uncheckedLine, picturesLine, type DemoPicture } from "./check.ts";
import { demoBaseIds } from "./record.ts";

/**
 * build.ts's option naming an archive's folder the demo may hold nothing of, beside its own checkout's (archivesOf):
 * a build in a checkout of its own is given those of the checkout it came from, so it is checked against the same
 * archives (from a linked worktree, the main checkout's too). It only adds to what is checked.
 */
export const REFUSE_ARCHIVE = "refuse-archive";

/**
 * Of the modules `named`, those installed in the checkout at `root` that are not first-party there (installedIds,
 * firstPartyModules): the private ones. A first-party module is part of the ordinary build.
 */
export function privateAmong(named: readonly string[], root = REPO): string[] {
  const installed = installedIds(root);
  const firstParty = firstPartyModules(root);
  return [...new Set(named.filter((id) => installed.includes(id) && !firstParty.includes(id)))];
}

/** What such modules are, after their names: "which is not a first-party module here". */
const NOT_FIRST_PARTY = (ids: readonly string[]): string => (ids.length === 1 ? "which is not a first-party module here" : "which are not first-party modules here");

const listed = (ids: readonly string[]): string => (ids.length < 2 ? ids.join("") : `${ids.slice(0, -1).join(", ")} and ${ids.at(-1)}`);

/**
 * What the modules `privates` are, after their names: not first-party here, or, where each is kept in a folder of its
 * own (`folders`, by id), kept there.
 */
function whatTheyAre(privates: readonly string[], folders: Readonly<Record<string, string>>): string {
  const kept = privates.filter((id) => id in folders);
  if (kept.length === 0 || kept.length < privates.length) return NOT_FIRST_PARTY(privates);
  return `kept in ${kept.length === 1 ? "a folder of its own" : "folders of their own"} (${kept.map((id) => folders[id]).join(", ")})`;
}

/**
 * Why a demo of the modules `privates` (they are not first-party here, or are kept in folders of their own: `folders`)
 * cannot be built as asked, or null: never with real data (it is the module's own demo, of made-up data).
 */
export function privateRefusal(privates: readonly string[], { real }: { real: readonly string[] }, folders: Readonly<Record<string, string>> = {}): string | null {
  const which = `a demo of ${listed(privates)}, ${whatTheyAre(privates, folders)},`;
  if (real.length > 0) return `${which} is of made-up data alone: ${real.map((id) => `--real-${id}`).join(", ")} is for a build of the first-party modules`;
  return null;
}

/**
 * The lines said before such a build and after it: what it holds, and what publishing it does. `folders` are the
 * folders of those kept in folders of their own, by id: such a module is said by where it is kept.
 */
export const privateNotice = (privates: readonly string[], folders: Readonly<Record<string, string>> = {}): string =>
  `This demo holds the code and the made-up data of ${listed(privates)}, ${whatTheyAre(privates, folders)}: publishing it publishes them.`;

/**
 * Builds the demo of the base and exactly `modules` (some of them not first-party in the checkout at `root`:
 * `privates`, or kept in folders of their own, `folders`, by id) into `out`, in a checkout of its own (see the top), and removes that checkout however it ends. `open`,
 * `withConsole`, `network` and `keep` are build.ts's; `archives` the archives' folders the checkout at `root` is checked against
 * (archivesOf), and `privacy` the scan it is checked with again here (privacyOfArchives over them unless given). What
 * the build there says is handed to `log`, and what it says on its standard error to `warn`. Its exit code: 0 when the
 * demo is built and passed both checks.
 */
export const buildPrivate = ({
  root = REPO,
  modules,
  privates,
  folders = {},
  out,
  open,
  withConsole = true,
  network,
  keep,
  archives,
  privacy,
  log,
  warn,
}: {
  root?: string;
  modules: readonly string[];
  privates: readonly string[];
  folders?: Readonly<Record<string, string>>;
  out: string;
  open?: string;
  withConsole?: boolean;
  network: boolean;
  keep: boolean;
  archives: readonly string[];
  privacy?: ArchivePrivacy;
  log: (line: string) => void;
  warn: (line: string) => void;
}): Effect.Effect<number> =>
  Effect.scoped(
    Effect.gen(function* () {
      const ids = [...new Set([...demoBaseIds(root), ...modules])];
      log(privateNotice(privates, folders));
      const copy = yield* Effect.acquireRelease(
        Effect.sync(() => copyCore(root, ids, folders)),
        (copy) => Effect.sync(() => rmSync(copy, { recursive: true, force: true })),
      );
      log(`Building it in a checkout of its own, ${copy}, holding the core, ${ids.join(", ")} and nothing else, all committed there.`);
      const args = [
        "--no-warnings",
        join(copy, "tools", "demo", "build.ts"),
        "--modules",
        modules.join(","),
        "--out",
        out,
        // Made-up data alone: this Mac's override (real data, the owner's own settings) is never read for it.
        "--no-override",
        ...(open === undefined ? [] : ["--open", open]),
        ...(withConsole ? [] : ["--no-console"]),
        ...(network ? [] : ["--no-network"]),
        ...(keep ? ["--keep"] : []),
        ...archives.flatMap((archive) => [`--${REFUSE_ARCHIVE}`, archive]),
      ];
      // The archive's folder named, as the copy has no .env.local, for the check's private names (none where the checkout
      // at `root` names none: the build there is then checked without them, and says so); the made-up settings in place
      // of the archive's, which name modules the copy does not have; and no modules folder but the copy's own.
      const archive = namedArchiveFolder({ root });
      const env: NodeJS.ProcessEnv = { ...copyEnvironment(), ...(archive === null ? {} : { LIFE_ARCHIVE_DATA: archive }), LIFE_ARCHIVE_SETTINGS: testingSettingsFile(copy) };
      delete env[FIRST_PARTY_ONLY];
      const build = yield* spawnScoped(() => spawn(process.execPath, args, { cwd: copy, env, stdio: ["ignore", "pipe", "pipe"] }));
      createInterface({ input: build.child.stdout! }).on("line", log);
      createInterface({ input: build.child.stderr! }).on("line", warn);
      const { code } = yield* build.exited;
      if (code !== 0) return code ?? 1;
      // The archive's private names (the people's) are known to the modules that keep them (each one's guardNames.ts),
      // which that checkout may not have: so the demo is checked again here, as a build here would be.
      log("Checking it again here, with the private names this checkout's modules know, as a build here is checked.");
      const scan = privacy ?? privacyOfArchives(archives);
      if (scan.note && !scan.unnamed) warn(uncheckedLine(scan.note));
      const pictures: DemoPicture[] = [];
      const problems = yield* Effect.promise(() => checkDemo(out, scan, undefined, pictures));
      for (const problem of problems) warn(problem);
      if (problems.length > 0) {
        warn(`The demo in ${out} is not fit to publish: ${problems.length} problem${problems.length === 1 ? "" : "s"} above.`);
        return 1;
      }
      if (pictures.length > 0) log(picturesLine(pictures));
      log(`${privateNotice(privates, folders)} It is in ${out}.`);
      return 0;
    }),
  );
