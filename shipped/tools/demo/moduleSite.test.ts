// Friend Map's own site as npm run deploy:friend-map-demo builds, checks and deploys it (tools/demo/moduleSite.ts, on the site modules/friend-map/demo-site.json says):
// Friend Map's page alone, with nothing of the console's, on the made-up crowd alone; checked against an archive's
// private names before it is deployed, and deployed (here, by a stand-in for wrangler) only when the check passed. A
// name the archive holds, in the site or planted in it, is refused, and nothing is deployed.
// Its page's Demo opens the site's own address.
// The run's refusals before its build, its line and its exit codes are the core's (tools/demo/moduleSite.test.ts).

import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { gunzipSync } from "node:zlib";
import { Effect } from "effect";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { isPlaceholderName } from "../../../modules/friend-map/server/names.ts";
import { openArchive } from "../../../modules/friend-map/server/db.ts";
import { PUBLIC_DEMO } from "../../../modules/friend-map/page/src/views.ts";
import { answerFile, answerKey, databaseFile, DEMO_DATA } from "../../../sdk/demo.ts";
import { isMadeUpName, STAND_INS } from "../../../server/fixtures/madeUpNames.ts";
import { privacyOfArchives } from "../../../server/privacyScan/names.ts";
import { checkDemo } from "../../../tools/demo/check.ts";
import { moduleSite, readSite } from "../../../tools/demo/moduleSite.ts";
import { oneAddressWorker, WORKER_FILE } from "../../../tools/demo/oneAddress.ts";
import { DeployCutShort, deploySite, type Outcome } from "../../../tools/demo/siteDeploy.ts";
import { gitEnvironment } from "../../../tools/gitEnvironment.ts";

let scratch: string;
let checkout: string;
let commit: string;
let out: string;
let outcome: Outcome;
const git = (cwd: string, ...args: string[]) =>
  spawnSync("git", ["-c", "core.hooksPath=/dev/null", "-c", "user.name=pond-keeper", "-c", "user.email=keeper@example.invalid", "-c", "commit.gpgsign=false", ...args], { cwd, env: gitEnvironment(), encoding: "utf8" });
const deployed: Array<{ folder: string; commit: string; message: string }> = [];

/** A stand-in for the real archive: friend map's archive in an archive's folder, holding these people alone, as the privacy check reads their names. */
function archiveHolding(name: string, people: readonly string[]): string {
  const folder = join(scratch, name);
  mkdirSync(join(folder, "modules", "friend-map"), { recursive: true });
  const db = openArchive(join(folder, "modules", "friend-map", "archive.sqlite"));
  try {
    for (const person of people) db.prepare("INSERT INTO person (name, name_source, created_at) VALUES (?, 'captain', 0)").run(person);
  } finally {
    db.close();
  }
  return folder;
}

/** The run, as the nightly step runs it but deployed by a stand-in for wrangler that keeps what it was given. */
const run = (into: string, archives: readonly string[]) =>
  Effect.runPromise(
    moduleSite({
      site: readSite("friend-map"),
      root: checkout,
      out: into,
      dryRun: false,
      archives,
      log: () => {},
      deploy: (folder, at, message) => Effect.sync(() => (deployed.push({ folder, commit: at, message }), "✨ Deployment complete! Take a peek over at https://9f8e7d6c.friend-map-demo.pages.dev\n")),
    }),
  );

/** Every file of the built site, by its path from it. */
const files = (dir: string): string[] =>
  readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name).slice(dir.length + 1))
    .sort();

beforeAll(async () => {
  scratch = mkdtempSync(join(tmpdir(), "life-archive-friend-map-site-"));
  // A checkout of its own, clean, for the commit the deploy names (the site is built from this one's code all the same).
  checkout = join(scratch, "checkout");
  mkdirSync(checkout);
  writeFileSync(join(checkout, "pond.txt"), "still\n");
  git(checkout, "init", "-q");
  git(checkout, "add", "-A");
  git(checkout, "commit", "-q", "-m", "the pond");
  commit = git(checkout, "rev-parse", "HEAD").stdout.trim();
  out = join(scratch, "site");
  // An archive whose one private name the made-up crowd does not have.
  outcome = await run(out, [archiveHolding("an-archive", STAND_INS)]);
}, 300_000);

afterAll(() => rmSync(scratch, { recursive: true, force: true }));

describe("Friend Map's own site", () => {
  it("is the one Friend Map's demo-site.json says, opening on the Spider web, as its own demo script does, and the one its page's Demo opens", () => {
    expect(readSite("friend-map")).toMatchObject({ module: "friend-map", open: "/pages/friend-map/spider", project: "friend-map-demo", branch: "main", address: "https://friend-map.dascapytal.com", pagesDev: { answer: "off" } });
    expect(PUBLIC_DEMO).toBe(`${readSite("friend-map").address}/`);
    const { scripts } = JSON.parse(readFileSync(join(import.meta.dirname, "../../../modules/friend-map/package.json"), "utf8")) as { scripts: { demo: string } };
    expect(scripts.demo).toContain(`--open ${readSite("friend-map").open}`);
  });

  it("is built, checked against the archive's names and deployed, naming the commit it was built from", () => {
    // No pages.dev address of the deployment: Friend Map's are switched off.
    expect(outcome).toEqual({ step: "done", commit });
    expect(deployed).toEqual([{ folder: out, commit, message: `demo of commit ${commit}` }]);
  });

  it("is Friend Map's page alone, opening on it, with nothing of the console's", () => {
    const all = files(out);
    expect(all.filter((file) => file.endsWith(".html"))).toEqual(["404.html", "pages/friend-map/404.html", "pages/friend-map/index.html"]);
    expect(all.every((file) => /^(?:_redirects|_headers|_worker\.js|404\.html|demo-data\/.+|pages\/friend-map\/(?:index|404)\.html|assets\/[\w.-]+)$/.test(file)), all.join("\n")).toBe(true);
    // The console's rail, in its page's code or styles: none of it is built.
    for (const file of all.filter((path) => /\.(?:js|css|html)$/.test(path))) expect(readFileSync(join(out, file), "utf8"), file).not.toContain("console__rail");
    // Its root opens the page's Spider web, answered with the page itself, and no address of the console's is rewritten or forwarded.
    expect(readFileSync(join(out, "_redirects"), "utf8")).toBe("/ /pages/friend-map/spider 302\n/pages/friend-map/spider /pages/friend-map/ 200\n");
    const html = readFileSync(join(out, "pages/friend-map/index.html"), "utf8");
    expect(html).toContain('<meta name="life-archive-page-mount" content="/pages/friend-map">');
    for (const [, url] of html.matchAll(/<(?:script|link)\b[^>]*?\b(?:src|href)="([^"]+)"/g)) expect(url, url).toMatch(/^\/assets\/[\w.-]+$/);
    // The page's own database alone: the calendar and the other modules' are the console's.
    expect(all.filter((file) => file.startsWith(`${DEMO_DATA.slice(1)}/db/`))).toEqual([`${DEMO_DATA.slice(1)}/${databaseFile("modules/friend-map/archive.sqlite")}`]);
    // The people it opens with were recorded.
    const listing = JSON.parse(readFileSync(join(out, DEMO_DATA, answerFile(answerKey("GET", new URL("/pages/friend-map/api/archive/people", "http://demo.invalid")))), "utf8"));
    expect(listing.status).toBe(200);
    expect(listing.body.people.length).toBeGreaterThan(20);
  });

  it("is at its domain alone: its project's pages.dev addresses switched off by its _worker.js", () => {
    expect(readFileSync(join(out, WORKER_FILE), "utf8")).toBe(oneAddressWorker({ answer: "off" }));
  });

  it("holds the made-up crowd alone: every person in its database is made up, or a platform's placeholder", () => {
    const file = join(scratch, "archive.sqlite");
    writeFileSync(file, gunzipSync(readFileSync(join(out, DEMO_DATA, databaseFile("modules/friend-map/archive.sqlite")))));
    const db = new DatabaseSync(file, { readOnly: true });
    try {
      const people = db.prepare("SELECT name, is_self FROM person").all() as Array<{ name: string; is_self: number }>;
      expect(people.length).toBeGreaterThan(20);
      expect(people.filter((person) => !person.is_self && !isMadeUpName(person.name) && !isPlaceholderName(person.name)).map((person) => person.name)).toEqual([]);
    } finally {
      db.close();
    }
  });

  it("is refused, and not deployed, when it holds a name the archive holds, built so or planted after", async () => {
    // The archive holds a name the made-up crowd has: as if one of its people were real.
    const listing = JSON.parse(readFileSync(join(out, DEMO_DATA, answerFile(answerKey("GET", new URL("/pages/friend-map/api/archive/people", "http://demo.invalid")))), "utf8"));
    const crowd = (listing.body.people as Array<{ name: string }>).map((person) => person.name).find((name) => isMadeUpName(name) && name.includes(" "))!;
    const knowing = archiveHolding("an-archive-knowing-the-crowd", [crowd]);
    const refused = await run(join(scratch, "refused"), [knowing]);
    expect(refused).toEqual({ step: "check", commit, reason: expect.stringMatching(/^\d+ problems?, the first: .*a real person's name$/) });
    expect(deployed).toHaveLength(1);
    // And in the site as built, a private name planted in the people it opens with.
    const planted = join(scratch, "planted");
    cpSync(out, planted, { recursive: true });
    const people = join(planted, DEMO_DATA, answerFile(answerKey("GET", new URL("/pages/friend-map/api/archive/people", "http://demo.invalid"))));
    writeFileSync(people, JSON.stringify({ ...listing, body: { ...listing.body, people: [...listing.body.people, { ...listing.body.people[0], name: STAND_INS[0] }] } }));
    const archive = join(scratch, "an-archive");
    expect(await checkDemo(out, privacyOfArchives([archive]))).toEqual([]);
    expect((await checkDemo(planted, privacyOfArchives([archive]))).some((problem) => problem.startsWith(`${DEMO_DATA.slice(1)}/answers/`) && problem.endsWith("a real person's name"))).toBe(true);
  }, 300_000);

  it("is not deployed, though built, when what it was built from changed meanwhile, and says a deploy cut short may have deployed", async () => {
    const before = deployed.length;
    const meanwhile = (change: () => void, deploy = (): Effect.Effect<string, Error> => Effect.sync(() => (deployed.push({ folder: "", commit: "", message: "" }), ""))) =>
      Effect.runPromise(deploySite({ site: readSite("friend-map"), what: "a made-up site", root: checkout, out: join(scratch, "none"), dryRun: false, archives: [archiveHolding("another-archive", STAND_INS)], log: () => {}, build: Effect.sync(() => (change(), [])), walk: () => Effect.succeed([]), deploy }));
    expect(await meanwhile(() => writeFileSync(join(checkout, "draft.txt"), "new\n"))).toEqual({ step: "checkout", commit, reason: expect.stringMatching(/^1 file of the checkout is changed or new/) });
    rmSync(join(checkout, "draft.txt"));
    expect(deployed).toHaveLength(before);
    expect(await meanwhile(() => {}, () => Effect.fail(new DeployCutShort({ message: "wrangler did not finish" })))).toEqual({ step: "deploy", commit, reason: "wrangler did not finish", mayHaveDeployed: true });
    const landed = () => (writeFileSync(join(checkout, "later.txt"), "later\n"), void (git(checkout, "add", "-A"), git(checkout, "commit", "-q", "-m", "landed meanwhile")));
    expect(await meanwhile(landed)).toEqual({ step: "checkout", commit, reason: "what it was built from changed while it was built: run it again" });
    expect(deployed).toHaveLength(before);
  });

  it("is not deployed when the walk of its build in a browser finds anything, nor when the walk cannot be made", async () => {
    const before = deployed.length;
    const walked = (walk: () => Effect.Effect<readonly string[], Error>) =>
      Effect.runPromise(deploySite({ site: readSite("friend-map"), what: "a made-up site", root: checkout, out: join(scratch, "none"), dryRun: false, archives: [archiveHolding("a-walked-archive", STAND_INS)], log: () => {}, build: Effect.succeed([]), walk, deploy: () => Effect.die("deployed") }));
    const found = ["the core: /events says \"The archive is unavailable: process is not defined\"", "plans: /plans threw boom"];
    expect(await walked(() => Effect.succeed(found))).toMatchObject({ step: "check", reason: `walked in a browser, 2 problems, the first: ${found[0]}` });
    expect(await walked(() => Effect.fail(new Error("Chrome's headless engine would not start")))).toMatchObject({ step: "check", reason: expect.stringContaining("Chrome's headless engine would not start") });
    expect(deployed).toHaveLength(before);
  });

  it("is refused when the archive's names cannot be read by the check itself, though they could be before the build", async () => {
    const archive = archiveHolding("an-archive-that-goes", STAND_INS);
    const log = (line: string) => void (line.startsWith("Built ") && rmSync(archive, { recursive: true, force: true }));
    const root = join(scratch, "still");
    mkdirSync(root);
    git(root, "init", "-q");
    writeFileSync(join(root, "pond.txt"), "still\n");
    git(root, "add", "-A");
    git(root, "commit", "-q", "-m", "the pond");
    const ended = await Effect.runPromise(moduleSite({ site: readSite("friend-map"), root, out: join(scratch, "unseen"), dryRun: false, archives: [archive], log, deploy: () => Effect.die("deployed") }));
    expect(ended).toMatchObject({ step: "check", reason: expect.stringMatching(/the check cannot read the private names/) });
  }, 300_000);
});
