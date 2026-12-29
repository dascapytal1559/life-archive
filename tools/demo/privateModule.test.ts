// The demo of a module that is not first-party (privateModule.ts), on made-up modules alone (madeUpModule.ts): in a
// checkout of the core whose modules/ holds three private ones, which its .gitignore does not name and so its git
// ignores, the marsh, the bittern and the heron, the marsh's demo
// is built in a checkout of its own, says first what publishing it publishes, passes the demo's check, opens on the
// marsh's tab and holds the marsh, and not one file of it names the others beside it; that checkout is gone after. The
// base demo, built in the same checkout as any build of the first-party modules, holds no file that names any of them. And the
// heron, whose tab names someone the private dictionary holds ("Zelda Privateer" plays the real person, as in
// check.test.ts), passes the check in its own checkout, which has none of the modules that know the private names, and
// is stopped by the check made again here. What refuses such a demo (a mount, real data) is said before anything is
// built. Every build runs as a git hook would run it, with GIT_DIR naming the checkout's own repository, which the
// copy's build reads nothing of.

import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { gunzipSync } from "node:zlib";
import { Effect } from "effect";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { REPO } from "../../server/dataHome.ts";
import { emptyDictionary } from "../../server/privacyScan/dictionary.ts";
import { PrivacyScanner } from "../../server/privacyScan/scan.ts";
import { testingSettingsFile } from "../../server/fixtures/testingSettings.ts";
import { copyCore } from "../checks/coreAlone.ts";
import { writeMadeUpModule } from "./madeUpModule.ts";
import { buildPrivate, privateAmong, privateNotice, privateRefusal } from "./privateModule.ts";

let scratch: string;
let source: string;
let marshCode: number;
let baseCode: number;
let heronCode: number;
const logged: string[] = [];
const warned: string[] = [];
const baseSaid: string[] = [];
const heronSaid: string[] = [];
const heronWarned: string[] = [];
const PLAYS_REAL = "Zelda Privateer";

/** Every file under `dir`, by its path from it, with its text (a gzipped database's unzipped). */
function texts(dir: string): Array<{ path: string; text: string }> {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => {
      const file = join(entry.parentPath, entry.name);
      const bytes = readFileSync(file);
      return { path: relative(dir, file), text: (file.endsWith(".gz") ? gunzipSync(bytes) : bytes).toString("latin1") };
    });
}

/** The files of the demo at `dir` whose path or text names the module `id`, as a word. */
const naming = (dir: string, id: string): string[] => texts(dir).filter(({ path, text }) => new RegExp(`\\b${id}\\b`, "i").test(`${path}\n${text}`)).map(({ path }) => path);

/** Runs build.ts of the checkout at `root` with `args`, as npm run build:demo does there; its exit code. */
const buildIn = (root: string, args: readonly string[], env: NodeJS.ProcessEnv): Promise<number> =>
  new Promise((resolve) => {
    const child = spawn(process.execPath, ["--no-warnings", join(root, "tools", "demo", "build.ts"), ...args], { cwd: root, env, stdio: ["ignore", "pipe", "pipe"] });
    child.stdout.on("data", (chunk) => baseSaid.push(String(chunk)));
    child.stderr.on("data", (chunk) => baseSaid.push(String(chunk)));
    child.on("close", (code) => resolve(code ?? 1));
  });

beforeAll(async () => {
  scratch = mkdtempSync(join(tmpdir(), "life-archive-untracked-demo-"));
  // The core alone, a git repository of its own, and three private modules in its modules/, which its .gitignore does not name.
  source = copyCore(REPO);
  for (const id of ["marsh", "bittern"]) writeMadeUpModule(join(source, "modules"), id);
  writeMadeUpModule(join(source, "modules"), "heron", `${PLAYS_REAL} feeds the fish.`);
  const noArchive = join(scratch, "no-archive");
  // As a git hook runs it: GIT_DIR names the checkout's own repository, which the copy's build must not read.
  process.env.GIT_DIR = join(source, ".git");
  try {
    [marshCode, baseCode, heronCode] = await Promise.all([
      Effect.runPromise(
        buildPrivate({
          root: source,
          modules: ["marsh"],
          privates: ["marsh"],
          out: join(scratch, "marsh"),
          open: "events/marsh",
          network: false,
          keep: false,
          archives: [noArchive],
          log: (line) => logged.push(line),
          warn: (line) => warned.push(line),
        }),
      ),
      // The base demo, as a build of the first-party modules is made in that checkout.
      buildIn(source, ["--modules", "none", "--no-network", "--no-override", "--out", join(scratch, "base")], { ...process.env, LIFE_ARCHIVE_DATA: noArchive, LIFE_ARCHIVE_SETTINGS: testingSettingsFile(source) }),
      // Checked here with the dictionary this checkout's modules would read from an archive that holds the name.
      Effect.runPromise(
        buildPrivate({
          root: source,
          modules: ["heron"],
          privates: ["heron"],
          out: join(scratch, "heron"),
          network: false,
          keep: false,
          archives: [noArchive],
          privacy: { scanner: new PrivacyScanner({ ...emptyDictionary(), person_names: [PLAYS_REAL] }), archives: [] },
          log: (line) => heronSaid.push(line),
          warn: (line) => heronWarned.push(line),
        }),
      ),
    ]);
  } finally {
    delete process.env.GIT_DIR;
  }
}, 600_000);

afterAll(() => {
  for (const folder of [scratch, source]) if (folder) rmSync(folder, { recursive: true, force: true });
});

describe("the demo of a module that is not first-party", () => {
  it("is of the modules named that are installed and not first-party, whatever git tracks", () => {
    expect(privateAmong(["marsh", "bittern", "nowhere"], source)).toEqual(["marsh", "bittern"]);
    expect(privateAmong(["heron", "heron"], source)).toEqual(["heron"]);
    expect(privateAmong(["nowhere", "none"], source)).toEqual([]);
  });

  it("is never built with real data", () => {
    expect(privateRefusal(["marsh", "bittern"], { real: ["garden"] })).toBe("a demo of marsh and bittern, which are not first-party modules here, is of made-up data alone: --real-garden is for a build of the first-party modules");
    expect(privateRefusal(["marsh"], { real: [] })).toBeNull();
    // A module kept in a folder of its own is said by where it is kept, first-party or not.
    expect(privateNotice(["marsh"], { marsh: "/made-up/life-archive-marsh" })).toBe("This demo holds the code and the made-up data of marsh, kept in a folder of its own (/made-up/life-archive-marsh): publishing it publishes them.");
    expect(privateRefusal(["marsh"], { real: ["marsh"] }, { marsh: "/made-up/life-archive-marsh" })).toMatch(/^a demo of marsh, kept in a folder of its own \(\/made-up\/life-archive-marsh\), is of made-up data alone/);
    expect(privateNotice(["marsh"])).toBe("This demo holds the code and the made-up data of marsh, which is not a first-party module here: publishing it publishes them.");
  });

  it("says what publishing it publishes, then builds it in a checkout of its own, which is gone after", () => {
    expect(marshCode, [...logged, ...warned].join("\n")).toBe(0);
    expect(logged[0]).toBe(privateNotice(["marsh"]));
    expect(logged[0]).toBe("This demo holds the code and the made-up data of marsh, which is not a first-party module here: publishing it publishes them.");
    const copy = /^Building it in a checkout of its own, (.+), holding the core, marsh and nothing else, all committed there\.$/.exec(logged[1]!)?.[1];
    expect(copy).toBeDefined();
    expect(existsSync(copy!)).toBe(false);
    expect(logged.some((line) => line.startsWith("The demo is ready in "))).toBe(true);
    // Checked once more by this checkout's modules, which know the private names that checkout's may not.
    expect(logged.at(-2)).toBe("Checking it again here, with the private names this checkout's modules know, as a build here is checked.");
    expect(logged.at(-1)).toBe(`${privateNotice(["marsh"])} It is in ${join(scratch, "marsh")}.`);
  });

  it("passes the demo's check, opens on the module's place and holds it", () => {
    const out = join(scratch, "marsh");
    // Its check ran (without an archive's private names: the test reads none, and it said so) and found nothing.
    expect(warned.some((line) => line.startsWith("WARNING: the demo was checked without the private names of an archive named"))).toBe(true);
    expect(warned.filter((line) => /not fit to publish|the build failed/.test(line))).toEqual([]);
    expect(logged.some((line) => line.startsWith(`The demo is ready in ${out}`))).toBe(true);
    expect(readFileSync(join(out, "_redirects"), "utf8").split("\n")[0]).toMatch(/^\/ \S*\/events\/marsh 302$/);
    expect(existsSync(join(out, "demo-data", "db", "modules", "marsh", "marsh.sqlite.gz"))).toBe(true);
    // Its page half is in the console's code.
    expect(naming(out, "marsh").some((path) => path.startsWith("assets/"))).toBe(true);
  });

  it("holds not one file that names the other private modules beside it", () => {
    expect(naming(join(scratch, "marsh"), "bittern")).toEqual([]);
    expect(naming(join(scratch, "marsh"), "heron")).toEqual([]);
  });

  it("is stopped by the check made again here when it names someone the private dictionary holds, which its own checkout's check could not know", () => {
    // Its own checkout's check passed it: no module there knows the private names.
    expect(heronSaid.some((line) => line.startsWith("The demo is ready in "))).toBe(true);
    expect(heronCode).toBe(1);
    // Found in the tab's code, said by where and by which rule, never what.
    const found = heronWarned.filter((line) => /^assets\/.+: a real person's name$/.test(line));
    expect(found.length).toBeGreaterThan(0);
    expect(heronWarned.join("\n")).not.toContain(PLAYS_REAL);
    expect(heronWarned.at(-1)).toBe(`The demo in ${join(scratch, "heron")} is not fit to publish: ${found.length} problem${found.length === 1 ? "" : "s"} above.`);
    // And it is never said to be ready.
    expect(heronSaid.at(-1)).toBe("Checking it again here, with the private names this checkout's modules know, as a build here is checked.");
  });

  it("leaves the base demo built beside them as it was: no file of it names any", () => {
    expect(baseCode, baseSaid.join("")).toBe(0);
    expect(existsSync(join(scratch, "base", "index.html"))).toBe(true);
    expect(baseSaid.join("")).toMatch(/Exactly no module on/);
    expect(naming(join(scratch, "base"), "marsh")).toEqual([]);
    expect(naming(join(scratch, "base"), "bittern")).toEqual([]);
    expect(naming(join(scratch, "base"), "heron")).toEqual([]);
  });
});
