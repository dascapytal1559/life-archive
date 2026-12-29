// The night command (night.ts) on made-up checkouts in temporary folders, a bare repository beside each as its public
// one, two made-up demo sites whose deploys are counted, and a made-up archive's names. The owner's words are its
// intent: "just our nightly push to github after privacy check, and keeping the demo page up to date with our live
// modules". A demo's own build, check and deploy are tools/demo/'s tests' and shipped/tools/demo/'s; what one file's
// scan stops is server/privacyScan/files.test.ts's.

import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { Effect } from "effect";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { installGuardNames, writeGuardArchive } from "../../server/fixtures/guardArchive.ts";
import { STAND_INS } from "../../server/fixtures/madeUpNames.ts";
import { NO_ENV_FILE, REPO } from "../../server/dataHome.ts";
import { SDK_NAME } from "../../src/sdkVersion.ts";
import { MODULES_FOLDER_ENV } from "../../server/modules/installed.ts";
import { FILE_RULES } from "../../server/privacyScan/files.ts";
import { RULES } from "../../server/privacyScan/scan.ts";
import type { SiteRun } from "../demo/siteDeploy.ts";
import { gitEnvironment } from "../gitEnvironment.ts";
import { besideProblem } from "./beside.ts";
import { PICTURES_FILE, pictureUnseen, SUBMODULE } from "./check.ts";
import { askedMode, demoSites, EXIT, firstPush, type NightMode, nightLine, REVIEWED_BRANCH, runNight } from "./night.ts";
import { pushSsh } from "./publicCommit.ts";

/** A name the made-up archive holds, which must never be published or printed. */
const PRIVATE = STAND_INS[0]!;
const KEEPER = { name: "garden-keeper", email: "keeper@example.invalid" };
/** A PNG of one pixel, as any encoder writes it: nothing in it but its pixel. */
const PIXEL = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");

let modules: string;
let archive: string;
beforeAll(async () => {
  const kept = mkdtempSync(join(tmpdir(), "night-names-"));
  [modules, archive] = [join(kept, "modules"), join(kept, "archive")];
  await installGuardNames(modules);
  await writeGuardArchive(archive, { people: [PRIVATE] });
  // The names of the made-up module alone, and none of this machine's git settings, this shell's git variables or the
  // key this installation pushes with.
  vi.stubEnv(NO_ENV_FILE, "1");
  vi.stubEnv("LIFE_ARCHIVE_PUBLIC_KEY", undefined);
  for (const key of Object.keys(process.env).filter((name) => name.startsWith("GIT_"))) vi.stubEnv(key, undefined);
  for (const [key, value] of Object.entries(gitEnvironment({ [MODULES_FOLDER_ENV]: modules }, {}))) vi.stubEnv(key, value);
});
afterAll(() => {
  vi.unstubAllEnvs();
  rmSync(dirname(archive), { recursive: true, force: true });
});

let scratch: string;
let root: string;
let publicRepo: string;
beforeEach(() => {
  scratch = mkdtempSync(join(tmpdir(), "night-"));
  [root, publicRepo] = [join(scratch, "checkout"), join(scratch, "public.git")];
  gitAt(scratch, "init", "-q", "-b", "main", root);
  gitAt(scratch, "init", "-q", "--bare", "-b", "main", publicRepo);
  commit({ [PICTURES_FILE]: "{}\n", "README.md": "# Garden\n" }, "the garden, for its owner alone");
});
afterEach(() => rmSync(scratch, { recursive: true, force: true }));

const gitAt = (folder: string, ...args: string[]): string =>
  execFileSync("git", ["-c", `user.name=${KEEPER.name}`, "-c", `user.email=${KEEPER.email}`, "-c", "protocol.file.allow=always", ...args], { cwd: folder, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const git = (...args: string[]) => gitAt(root, ...args);
const write = (path: string, contents: string | Uint8Array) => (mkdirSync(dirname(join(root, path)), { recursive: true }), writeFileSync(join(root, path), contents));

/** Commits `files` on what is checked out: the commit. */
function commit(files: Record<string, string | Uint8Array>, message = "a day's work"): string {
  for (const [path, contents] of Object.entries(files)) write(path, contents);
  git("add", "-A");
  git("commit", "-q", "-m", message);
  return git("rev-parse", "HEAD");
}

const DAY = new Date("2026-12-08T13:05:00Z");
/** The first push of `commit` to `address`: null, or the step that refused it. */
const first = (commit = git("rev-parse", "HEAD"), address = publicRepo) => Effect.runPromise(firstPush({ root, address, commit, archives: [archive], log: () => {}, now: DAY }));
/** The public repository as its owner set it up: the first push made, then its remote saved. */
const addPublic = async (): Promise<string> => {
  expect(await first()).toBeNull();
  git("remote", "add", "public", publicRepo);
  return publicMain()!;
};
/** The public main's commit, or null before the first. */
const publicMain = (): string | null => gitAt(publicRepo, "for-each-ref", "--format=%(objectname)", "refs/heads/main") || null;
const reviewed = (): string | null => git("for-each-ref", "--format=%(objectname)", `refs/heads/${REVIEWED_BRANCH}`) || null;

/** A made-up demo site: its build's problems, and its deploy, which says its name or fails. */
const site = (name: string, deployed: string[], { problems = [], deployFails = false, sent = [] }: { problems?: string[]; deployFails?: boolean; sent?: string[] } = {}): SiteRun => ({
  site: { name, project: `${name}-demo`, branch: "main", address: `https://${name}-demo.pages.dev` },
  what: `the ${name}'s site`,
  root,
  out: join(scratch, `dist-${name}`),
  archives: [archive],
  log: () => {},
  build: Effect.succeed(problems),
  walk: () => Effect.succeed([]),
  deploy: (_folder, at, message) => (deployFails ? Effect.fail(new Error("the site's host refused it")) : Effect.sync(() => (deployed.push(name), sent.push(at, message), `deployed ${name}`))),
});

/** One run: how it ended, what it said, and the sites it deployed. */
async function night({ mode = "publish", archives = [archive], pond = {}, key, beside = [] }: { mode?: NightMode; archives?: string[]; pond?: Parameters<typeof site>[2]; key?: string; beside?: string[] } = {}) {
  const [said, deployed, sent]: [string[], string[], string[]] = [[], [], []];
  const outcome = await Effect.runPromise(
    runNight({ root, mode, archives, log: (line) => said.push(line), sites: () => [site("garden", deployed, { sent }), site("pond", deployed, { ...pond, sent })], now: DAY, key, beside, checkBeside: (folder) => besideProblem(folder, REPO) }),
  );
  return { outcome, line: nightLine(outcome), said: said.join("\n"), deployed, sent };
}

describe("the night's privacy check", () => {
  it("names each finding by file, line and rule, never the text, from what is committed and not the folder", async () => {
    commit({
      "notes/plan.md": `# Plan\n\nWater the garden with ${PRIVATE}.\n`,
      "notes/pixel.png": PIXEL,
      "server/data.sqlite": "SQLite format 3\0",
    });
    symlinkSync("gone.md", join(root, "notes/link.md"));
    git("add", "-A");
    git("update-index", "--add", "--cacheinfo", `160000,${git("rev-parse", "HEAD")},pond`);
    git("commit", "-q", "-m", "a link to nothing, and a repository inside");
    // The folder says otherwise now: the commit is what would be published.
    write("notes/plan.md", "# Plan\n");
    const { outcome, line, said } = await night({ mode: "check" });
    expect(outcome.step).toBe("check");
    expect(EXIT[outcome.step]).toBe(5);
    const sha = createHash("sha256").update(PIXEL).digest("hex");
    expect(said.split("\n").slice(1)).toEqual([
      `notes/link.md: ${FILE_RULES.link}`,
      `notes/pixel.png: ${pictureUnseen(sha)}`,
      `notes/plan.md:3:23: ${RULES.person}`,
      `pond: ${SUBMODULE}`,
      `server/data.sqlite: ${FILE_RULES.database}`,
    ]);
    expect(line).toContain("5 findings in 5 of 7 tracked files");
    expect(`${said}${line}`).not.toContain(PRIVATE.split(" ")[1]);
  });

  it("passes a picture someone has looked at, by its bytes, and finds it again once it changes", async () => {
    commit({ "pixel.png": PIXEL, [PICTURES_FILE]: `${JSON.stringify({ [createHash("sha256").update(PIXEL).digest("hex")]: "pixel.png: one pixel" })}\n` });
    expect((await night({ mode: "check" })).outcome.step).toBe("done");
    // The same picture in another colour.
    commit({ "pixel.png": Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR42mP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC", "base64") });
    expect((await night({ mode: "check" })).outcome.step).toBe("check");
  });
});

describe("a night with modules kept beside the checkout", () => {
  // A module kept beside is in no commit the night checks, so the night says when the core stops it, and publishes all
  // the same: the publish holds none of its code. Each is compiled by the repository's own checker, against this checkout.
  it("publishes all the same, and its line names the one that would not run", { timeout: 240_000 }, async () => {
    await addPublic();
    const checked = commit({ "beds.md": "Peas.\n" });
    const kept = (id: string, code: string): string => {
      const folder = join(scratch, `life-archive-${id}`);
      mkdirSync(folder);
      writeFileSync(join(folder, "package.json"), JSON.stringify({ name: `life-archive-${id}`, lifeArchive: true }));
      writeFileSync(join(folder, "seasons.ts"), code);
      // Joined, as the join's command leaves a folder: its link to this checkout by the SDK's name.
      mkdirSync(join(folder, "node_modules"));
      symlinkSync(REPO, join(folder, "node_modules", SDK_NAME));
      return folder;
    };
    const { outcome, line, deployed } = await night({ beside: [kept("thicket", "export const seasons: number = 4;\n"), kept("fernery", 'export const fronds: number = "many";\n')] });
    expect(EXIT[outcome.step]).toBe(0);
    expect(deployed).toEqual(["garden", "pond"]);
    expect(gitAt(publicRepo, "rev-parse", "main^{tree}")).toBe(git("rev-parse", `${checked}^{tree}`));
    expect(line).toContain("the fernery module kept beside this checkout would not run on it (compiles here: ");
    expect(line).not.toContain("thicket");
    expect(line).not.toContain(scratch);
  });
});

describe("a night that is refused", () => {
  it("publishes, deploys and moves nothing, whichever step refuses it", async () => {
    await addPublic();
    const last = commit({ "beds.md": "Peas.\n" });
    expect((await night()).outcome.step).toBe("done");
    const [published, sound] = [publicMain(), commit({ "beds.md": "Beans.\n" })];
    const refused = async (step: string, options: Parameters<typeof night>[0] = {}) => {
      const { outcome, line, said, deployed } = await night(options);
      expect(outcome.step).toBe(step);
      // Refused for where it stands before a file is read.
      expect(said === "").toBe(step === "checkout" || options.archives !== undefined);
      expect(line).toContain("nothing left this computer");
      expect([deployed, publicMain(), reviewed()]).toEqual([[], published, last]);
      return line;
    };
    // The names could not be read: no archive named, and one named that is not there.
    expect(await refused("check", { archives: [] })).toContain("no archive's folder is named");
    expect(await refused("check", { archives: [join(scratch, "unmounted")] })).toContain("no private dictionary");
    // The second site's build is wrong: the first, sound, is not deployed either.
    expect(await refused("check", { pond: { problems: ["index.html: a name"] } })).toContain("index.html: a name");
    // A file not committed; a commit main does not hold; one older than the last night's.
    write("beds.md", "Onions.\n");
    await refused("checkout");
    git("checkout", "-q", "--", "beds.md");
    git("checkout", "-q", "--detach");
    commit({ "beds.md": "Carrots.\n" });
    expect(await refused("checkout")).toContain("main does not hold this commit");
    git("checkout", "-q", "main");
    commit({ "beds.md": `Beans for ${PRIVATE}.\n` });
    await refused("check");
    // Mended, the same night goes.
    commit({ "beds.md": "Beans.\n" });
    expect((await night()).outcome.step).toBe("done");
    git("checkout", "-q", "--detach", sound);
    expect((await night()).line).toContain(`older than ${REVIEWED_BRANCH}`);
  });

  it("adds nothing to a public repository whose last commit is by another author", async () => {
    await addPublic();
    commit({ "beds.md": "Beans.\n" });
    const other = join(scratch, "other");
    gitAt(scratch, "clone", "-q", publicRepo, other);
    gitAt(other, "commit", "-q", "--allow-empty", "-m", "someone else's");
    gitAt(other, "push", "-q", "origin", "HEAD:refs/heads/main");
    const theirs = publicMain();
    const { outcome, deployed } = await night();
    expect(outcome.step).toBe("publish");
    expect([deployed, publicMain(), reviewed()]).toEqual([[], theirs, null]);
  });

  // Its rules guard no first push, so an empty public repository would take the private history as gladly.
  it("starts no public repository by itself", async () => {
    git("remote", "add", "public", publicRepo);
    const { outcome, line, deployed } = await night();
    expect(outcome.step).toBe("publish");
    expect(line).toContain("no commit yet");
    expect([deployed, publicMain(), reviewed()]).toEqual([[], null, null]);
  });

  it("pushes nowhere but where it reads, and with a key named only over ssh", async () => {
    const published = await addPublic();
    commit({ "beds.md": "Beans.\n" });
    const other = join(scratch, "other.git");
    gitAt(scratch, "init", "-q", "--bare", "-b", "main", other);
    const refused = async (why: string, key?: string) => {
      const { outcome, line } = await night({ key });
      expect(outcome.step).toBe("publish");
      expect(line).toContain(why);
      expect([publicMain(), gitAt(other, "for-each-ref")]).toEqual([published, ""]);
    };
    git("config", "remote.public.pushurl", other);
    await refused("one and the same address");
    git("config", "--unset", "remote.public.pushurl");
    git("config", `url.${other}.pushInsteadOf`, publicRepo);
    await refused("one and the same address");
    expect(await first()).toMatchObject({ step: "publish", reason: expect.stringContaining("one and the same address") });
    git("config", "--unset", `url.${other}.pushInsteadOf`);
    await refused("not an ssh one", "/keys/public");
  });
});

describe("a night whose .gitignore names a module and leaves it out again", () => {
  // The privacy rule: a module git ignores is private, and no demo may hold what the checked commit does not.
  it("stops at the checkout step, naming the module, with nothing published or deployed", async () => {
    const published = await addPublic();
    commit({ ".gitignore": "/modules/*\n!/modules/pond/\n/modules/pond/\n" });
    write("modules/pond/package.json", "{}\n");
    const { outcome, line, deployed } = await night();
    expect(outcome.step).toBe("checkout");
    expect(line).toContain(".gitignore names pond as first-party and git ignores it all the same");
    expect([deployed, publicMain(), reviewed()]).toEqual([[], published, null]);
  });
});

describe("a night that passes", () => {
  it("adds one public commit a night of exactly the checked files, with nothing of the private history, deploys both sites and moves the branch", async () => {
    const beans = commit({ "beds.md": "Beans.\n" });
    await addPublic();
    expect((await night()).deployed).toEqual(["garden", "pond"]);
    const one = publicMain()!;
    expect(reviewed()).toBe(beans);
    // Its owner's own note on the public commit, which git would send with the next one.
    git("tag", "-a", "v1", "-m", "a private note", one);
    git("config", "push.followTags", "true");
    const second = commit({ "beds.md": "Peas.\n" }, "peas for the owner's birthday");
    const { line } = await night();
    const two = publicMain()!;
    expect(line).toBe(`night at ${second.slice(0, 12)}: checked 3 tracked files, nothing found; added the public commit ${two.slice(0, 12)}; deployed garden to https://garden-demo.pages.dev; deployed pond to https://pond-demo.pages.dev; moved ${REVIEWED_BRANCH}`);
    // The same files again: no commit more.
    commit({ "beds.md": "Peas, late.\n" });
    commit({ "beds.md": "Peas.\n" });
    expect((await night()).outcome.step).toBe("done");
    // All the public repository holds: two commits, each a night's tree, by no one, at the day alone, and no tag.
    const MIDNIGHT = Date.UTC(2026, 11, 8) / 1000;
    expect(gitAt(publicRepo, "for-each-ref", "--format=%(refname)")).toBe("refs/heads/main");
    expect(gitAt(publicRepo, "log", "--date=raw", "--format=%H|%P|%T|%an <%ae>|%cn <%ce>|%ad|%cd|%B", "main").split("\n").filter((said) => said !== "")).toEqual(
      [`${two}|${one}|${git("rev-parse", `${second}^{tree}`)}`, `${one}||${git("rev-parse", `${beans}^{tree}`)}`].map((is) => `${is}|life-archive <night@life-archive.invalid>|life-archive <night@life-archive.invalid>|${MIDNIGHT} +0000|${MIDNIGHT} +0000|Life archive, 2026-12-08`),
    );
    expect(gitAt(publicRepo, "cat-file", "--batch-all-objects", "--batch-check=%(objecttype)").split("\n").filter((type) => type === "commit" || type === "tag")).toEqual(["commit", "commit"]);
  });

  // The privacy rule: nothing personal goes public, and no check reads a commit's subject.
  it("names each deploy by its commit's id, never by its private subject", async () => {
    const at = commit({ "beds.md": "Beans.\n" }, `beans for ${PRIVATE}`);
    expect((await night()).sent).toEqual([at, `demo of commit ${at}`, at, `demo of commit ${at}`]);
  });

  it("deploys and moves the branch with no public repository, and says there is none", async () => {
    const { line, deployed } = await night();
    expect(line).toContain("no remote named public, so no public commit");
    expect([deployed, reviewed()]).toEqual([["garden", "pond"], git("rev-parse", "HEAD")]);
  });

  it("stops before anything leaves when asked to rehearse", async () => {
    const published = await addPublic();
    commit({ "beds.md": "Beans.\n" });
    const { outcome, deployed } = await night({ mode: "dry-run" });
    expect([outcome.step, deployed, publicMain(), reviewed()]).toEqual(["done", [], published, null]);
  });

  it("says what had left when a deploy fails, leaves the branch, and run again finishes with no second public commit", async () => {
    await addPublic();
    commit({ "beds.md": "Beans.\n" });
    const { outcome, line } = await night({ pond: { deployFails: true } });
    const published = publicMain()!;
    expect([outcome.step, reviewed()]).toEqual(["deploy", null]);
    expect(line).toContain(`before it: added the public commit ${published.slice(0, 12)}; deployed garden to https://garden-demo.pages.dev; ${REVIEWED_BRANCH} has not moved`);
    expect((await night()).outcome.step).toBe("done");
    expect([publicMain(), reviewed()]).toEqual([published, git("rev-parse", "HEAD")]);
  });
});

// The owner's words: "public after a clean restart and scan". The first push is theirs to make, once.
describe("the first push", () => {
  it("is made only of files the check passes, saves no remote, and run again takes only itself for done", async () => {
    expect(await first(commit({ "beds.md": `Beans for ${PRIVATE}.\n` }))).toMatchObject({ step: "check" });
    expect(publicMain()).toBeNull();
    const beans = commit({ "beds.md": "Beans.\n" });
    expect(await first(beans, "public")).toMatchObject({ step: "publish", reason: expect.stringContaining("no address") });
    expect(await first(beans)).toBeNull();
    const published = publicMain();
    expect([gitAt(publicRepo, "log", "--format=%P|%T", "main"), git("remote")]).toEqual([`|${git("rev-parse", `${beans}^{tree}`)}`, ""]);
    expect(await first(beans)).toBeNull();
    const peas = commit({ "beds.md": "Peas.\n" });
    expect(await first(peas)).toMatchObject({ step: "publish", reason: expect.stringContaining("has a main already") });
    expect(publicMain()).toBe(published);
    // A later public commit of these very files is no first one either.
    git("remote", "add", "public", publicRepo);
    expect((await night()).outcome.step).toBe("done");
    expect(await first(peas)).toMatchObject({ step: "publish", reason: expect.stringContaining("has a main already") });
  });

  it.skipIf(!existsSync("/usr/bin/ssh"))("signs in with the key its owner named and no other, even when it is not there", () => {
    const { stdout } = spawnSync("/bin/sh", ["-c", `${pushSsh(join(scratch, "the owner's key"))} -G example.invalid`], { encoding: "utf8" });
    expect(stdout.split("\n").filter((line) => /^(identit|batchmode)/.test(line)).sort()).toEqual(["batchmode yes", "identitiesonly yes", "identityagent none", `identityfile ${join(scratch, "the owner's key")}`]);
  });
});

it("deploys the public demo and each tracked module's own site, by its demo-site.json", () => {
  const says = JSON.stringify({ open: "/pages/pond", project: "pond-demo", address: "https://pond-demo.pages.dev" });
  write("modules/pond/demo-site.json", says);
  const sites = demoSites(root, ["modules/pond/demo-site.json", "modules/garden/module.ts", "modules/garden/fixtures/demo-site.json"], { archives: [], log: () => {} });
  expect(sites.map((run) => run.site.name)).toEqual(["life-archive", "pond"]);
});

describe("what the night's command is asked for", () => {
  // Found while proving the command: npm run night --check, its own -- left out, published where a check was asked for.
  it("publishes only when asked for nothing less, and refuses a flag npm kept to itself", () => {
    expect([askedMode([], {}), askedMode(["--check"], {}), askedMode(["--dry-run"], {})]).toEqual(["publish", "check", "dry-run"]);
    expect(askedMode([], { npm_config_check: "true" })).toEqual({ problem: "npm kept --check to itself: write npm run -s night -- --check" });
    expect(askedMode([], { npm_config_dry_run: "true" })).toEqual({ problem: "npm kept --dry-run to itself: write npm run -s night -- --dry-run" });
    const id = "0123456789abcdef0123456789abcdef01234567";
    expect([askedMode(["install", "--dry-run"], {}), askedMode(["--first", "git@example.com:garden.git", "--commit", id], {})]).toEqual(["show-install", { first: "git@example.com:garden.git", commit: id }]);
    expect(askedMode(["install"], { npm_config_dry_run: "true" })).toHaveProperty("problem");
    expect(askedMode([], { npm_config_first: "git@example.com:garden.git" })).toHaveProperty("problem");
    for (const args of [["--chekc"], ["instal"], ["install", "--check"], ["--first", "garden.git"], ["--first", "garden.git", "--commit", "main"], ["--dry-run", "--first", "garden.git", "--commit", id]]) expect(askedMode(args, {})).toHaveProperty("problem");
  });
});
