// A module's own site's run (moduleSite.ts, over siteDeploy.ts's run every demo site's deploy is), on a made-up module's site, up to its build: a checkout with changes not committed, or a check that
// could read no real archive's names, ends the run at its step, with nothing built and nothing deployed; the line a
// scheduled step reports, the exit code of each step, wrangler's arguments, and the deployment found in what it printed.
// The build, the check over it and the deploy after it are shipped/tools/demo/moduleSite.test.ts's, on the site Friend Map says.

import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect } from "effect";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrivacyScanner } from "../../server/privacyScan/scan.ts";
import { emptyDictionary } from "../../server/privacyScan/dictionary.ts";
import { namesRefusal } from "../../server/privacyScan/names.ts";
import { gitEnvironment } from "../gitEnvironment.ts";
import { moduleSite, type ModuleSite, readSite, SITE_FILE } from "./moduleSite.ts";
import { askedFlags, checkoutRefusal, deploymentOf, EXIT, exitedWith, outcomeLine, type Site, stderrTail, WRANGLER, wranglerArgs, wranglerDeploy } from "./siteDeploy.ts";

let scratch: string;
let checkout: string;

const git = (...args: string[]) =>
  spawnSync("git", ["-c", "core.hooksPath=/dev/null", "-c", "user.name=pond-keeper", "-c", "user.email=keeper@example.invalid", "-c", "commit.gpgsign=false", ...args], { cwd: checkout, env: gitEnvironment(), encoding: "utf8" });

beforeAll(() => {
  scratch = mkdtempSync(join(tmpdir(), "life-archive-module-site-"));
  checkout = join(scratch, "checkout");
  mkdirSync(checkout);
  git("init", "-q");
  writeFileSync(join(checkout, "pond.txt"), "still\n");
  git("add", "-A");
  git("commit", "-q", "-m", "the pond");
});

afterAll(() => rmSync(scratch, { recursive: true, force: true }));

/** A made-up module's site. */
const POND: ModuleSite = { name: "pond", module: "pond", open: "/pages/pond", project: "pond-demo", branch: "main", address: "https://pond-demo.pages.dev", out: "/pond-out" };
/** A made-up site at a domain of its own, as the public demo's is. */
const GARDEN: Site = { name: "garden", project: "garden-demo", branch: "main", address: "https://garden.example.org" };

const scanner = new PrivacyScanner(emptyDictionary());

describe("a module's own site", () => {
  it("is deployed only after a check that read a real archive's private names", () => {
    expect(namesRefusal({ scanner, archives: [], unnamed: true })).toMatch(/^no archive's folder is named for this checkout/);
    expect(namesRefusal({ scanner, archives: ["/pond"], note: "no private dictionary (no archive in /pond)" })).toBe("the check cannot read the private names of every archive named: no private dictionary (no archive in /pond)");
    expect(namesRefusal({ scanner, archives: ["/testing"], madeUp: ["/testing"] })).toMatch(/^every archive named is a testing folder/);
    expect(namesRefusal({ scanner, archives: ["/testing", "/pond"], madeUp: ["/testing"] })).toBeNull();
    expect(namesRefusal({ scanner, archives: ["/pond"] })).toBeNull();
  });

  it("is built from a commit: a file changed, or new, and not committed refuses it", () => {
    expect(checkoutRefusal("")).toBeNull();
    expect(checkoutRefusal(" M pond.txt\n")).toBe("1 file of the checkout is changed or new and not committed, and the site is built from a commit: commit them or set them aside");
    expect(checkoutRefusal(" M pond.txt\n?? reeds.txt\n", "the pond's own repository")).toMatch(/^2 files of the pond's own repository are/);
  });

  it("deploys with the pinned wrangler to the project's production branch, naming the commit", () => {
    expect(wranglerArgs(POND, "/site", "1a2b3c", "the pond")).toEqual(["--yes", WRANGLER, "pages", "deploy", "/site", "--project-name", "pond-demo", "--branch", "main", "--commit-hash", "1a2b3c", "--commit-message", "the pond"]);
    expect(deploymentOf(POND, "✨ Deployment complete! Take a peek over at https://9f8e7d6c.pond-demo.pages.dev\n")).toBe("https://9f8e7d6c.pond-demo.pages.dev");
    expect(deploymentOf(POND, "✨ Deployment complete! Take a peek over at https://9f8e7d6c.another-demo.pages.dev\n")).toBeUndefined();
    // Pages' own address of the deployment, whatever domain the site is at.
    expect(deploymentOf({ project: "pond-demo" }, "Take a peek over at https://9f8e7d6c.pond-demo.pages.dev\n")).toBe("https://9f8e7d6c.pond-demo.pages.dev");
    expect(deploymentOf({ project: "pond-demo", pagesDev: { answer: "send", address: "https://pond.example.org" } }, "Take a peek over at https://9f8e7d6c.pond-demo.pages.dev\n")).toBe("https://9f8e7d6c.pond-demo.pages.dev");
    // None for a site whose pages.dev addresses are switched off: that address answers only a 404.
    expect(deploymentOf({ project: "pond-demo", pagesDev: { answer: "off" } }, "Take a peek over at https://9f8e7d6c.pond-demo.pages.dev\n")).toBeUndefined();
  });

  it("ends with one line a scheduled step reports, and an exit code for each step that can fail", () => {
    expect(outcomeLine({ step: "done", commit: "1a2b3c4d5e6f7a8b", deployment: "https://9f8e7d6c.pond-demo.pages.dev" }, { site: POND, dryRun: false, out: "/site" })).toBe(
      "pond demo: deployed 1a2b3c4d5e6f to https://pond-demo.pages.dev (https://9f8e7d6c.pond-demo.pages.dev)",
    );
    expect(outcomeLine({ step: "done", commit: "1a2b3c4d5e6f7a8b" }, { site: POND, dryRun: true, out: "/site" })).toBe("pond demo: built and checked 1a2b3c4d5e6f in /site; not deployed (--dry-run)");
    expect(outcomeLine({ step: "check", commit: "1a2b3c4d5e6f7a8b", reason: "1 problem" }, { site: POND, dryRun: false, out: "/site" })).toBe(
      "pond demo: nothing deployed, the check step failed at 1a2b3c4d5e6f: 1 problem; https://pond-demo.pages.dev keeps its last good site",
    );
    expect(outcomeLine({ step: "deploy", commit: "1a2b3c4d5e6f7a8b", reason: "wrangler did not finish within 10m", mayHaveDeployed: true }, { site: POND, dryRun: false, out: "/site" })).toBe(
      "pond demo: may have deployed 1a2b3c4d5e6f, the deploy step did not finish: wrangler did not finish within 10m; look at https://pond-demo.pages.dev",
    );
    const codes = Object.values(EXIT);
    expect(new Set(codes).size).toBe(codes.length);
    expect(EXIT.done).toBe(0);
    expect(codes).not.toContain(1);
  });

  // Found while proving the night command: npm run deploy:demo --dry-run, npm's own -- left out, deployed the site where a rehearsal was asked for.
  it("is asked for a rehearsal by --dry-run, and refuses a flag npm kept to itself, naming each to write again", () => {
    const asked = (args: string[], env: NodeJS.ProcessEnv) => askedFlags({ "dry-run": { type: "boolean" }, out: { type: "string" } }, { args, env, command: "deploy:pond-demo" });
    expect(asked(["--dry-run", "--out", "/site"], {})).toEqual({ "dry-run": true, out: "/site" });
    expect(() => asked([], { npm_config_dry_run: "true" })).toThrow("npm kept --dry-run to itself: write npm run -s deploy:pond-demo -- --dry-run");
    expect(() => asked([], { npm_config_out: "/site", npm_config_dry_run: "true" })).toThrow("write npm run -s deploy:pond-demo -- --dry-run --out");
  });

  it("says why a deploy failed, whichever address its site is at: the last lines of what npx wrote, anything like a credential cut", async () => {
    // A made-up npx that refuses a release as npm does, with a line that would be a secret were it real.
    const npx = join(scratch, "npx");
    writeFileSync(
      npx,
      `#!/bin/sh
echo "npm error code ETARGET" >&2
echo "npm error notarget No matching version found for ${WRANGLER}." >&2
echo "npm error debug: CLOUDFLARE_API_TOKEN=abcdefghijklmnopqrstuvwxyz0123456789ABCD" >&2
echo "npm error A complete log of this run can be found in: /pond/_logs/debug-0.log" >&2
exit 1
`,
    );
    chmodSync(npx, 0o755);
    for (const site of [GARDEN, POND]) {
      const failure = await Effect.runPromise(wranglerDeploy(site, npx)("/site", "1a2b3c", "the pond").pipe(Effect.flip));
      expect(failure.message).toBe(`npx exited 1: npm error code ETARGET | npm error notarget No matching version found for ${WRANGLER}. | npm error debug: CLOUDFLARE_API_TOKEN [cut] | npm error A complete log of this run can be found in: /pond/_logs/debug-0.log`);
      expect(failure.message).not.toMatch(/abcdefgh/);
      expect(outcomeLine({ step: "deploy", commit: "1a2b3c4d5e6f7a8b", reason: failure.message }, { site, dryRun: false, out: "/site" })).toContain("the deploy step failed at 1a2b3c4d5e6f: npx exited 1: npm error code ETARGET");
    }
    // Only the end of a long output, each line short; a bearer header and a long run of letters cut.
    const noisy = [...Array.from({ length: 20 }, (_, i) => `line ${i}`), `Authorization: Bearer sk_live_${"x".repeat(40)}`, "a".repeat(200)].join("\n");
    const tail = stderrTail(noisy);
    expect(tail.split(" | ")).toHaveLength(5);
    expect(tail).not.toMatch(/line 1[0-4]\b/);
    expect(tail).toContain("Authorization [cut]");
    expect(tail).not.toMatch(/sk_live|a{40}/);
    // A short one too, which no long run of letters gives away.
    expect(stderrTail("Authorization: Bearer pond7\nCLOUDFLARE_API_TOKEN=reed9\nnpm_config_key: moss3")).not.toMatch(/pond7|reed9|moss3/);
    for (const line of ["//registry.example.org/:_authToken=moss3", '{"token":"moss3"}', '{"token": "moss3 reed9"}', "access_key_id=moss3", "Authorization: Basic moss3", "_auth=moss3", "_password = 'moss3'"]) expect(stderrTail(line), line).not.toMatch(/moss3|reed9/);
    expect(tail.length).toBeLessThanOrEqual(600 - "npx exited 1: ".length);
    // What has no stderr, or is not run's own wording, is left as it is.
    expect(exitedWith("npx exited 1", "npx")).toBe("npx exited 1");
    expect(exitedWith("spawn npx ENOENT", "npx")).toBe("spawn npx ENOENT");
    expect(exitedWith("npx was stopped by SIGTERM: one\ntwo", "npx")).toBe("npx was stopped by SIGTERM: one | two");
  });

  it("is the one a module's demo-site.json says, read strictly", () => {
    const root = join(scratch, "installed");
    const write = (text: string) => (mkdirSync(join(root, "modules", "pond"), { recursive: true }), writeFileSync(join(root, "modules", "pond", SITE_FILE), text));
    expect(() => readSite("pond", root)).toThrow(/the pond module has no demo-site.json/);
    write('{ "open": "/pages/pond", "project": "pond-demo", "address": "https://pond-demo.pages.dev" }');
    expect(readSite("pond", root)).toEqual({ name: "pond", module: "pond", open: "/pages/pond", project: "pond-demo", branch: "main", address: "https://pond-demo.pages.dev", out: expect.stringMatching(/dist-pond-demo$/) });
    // At a domain of its own, it says what its pages.dev addresses answer: sent there, or switched off.
    const atDomain = (pagesDev: string) => `{ "open": "/pages/pond", "project": "pond-demo", "address": "https://pond.example.org", "pagesDev": ${pagesDev} }`;
    write(atDomain('"off"'));
    expect(readSite("pond", root)).toMatchObject({ address: "https://pond.example.org", pagesDev: { answer: "off" } });
    write(atDomain('"send"'));
    expect(readSite("pond", root)).toMatchObject({ address: "https://pond.example.org", pagesDev: { answer: "send", address: "https://pond.example.org" } });
    for (const wrong of ['"redirect"', "true", "null"]) {
      write(atDomain(wrong));
      expect(() => readSite("pond", root), wrong).toThrow(/pagesDev is not what the project's \*\.pages\.dev addresses answer.*: "send" or "off"$/);
    }
    write('{ "open": "/pages/pond", "project": "pond-demo", "address": "https://pond.example.org" }');
    expect(() => readSite("pond", root)).toThrow(/pagesDev is not what/);
    // At its pages.dev address there is nothing for it to say.
    write('{ "open": "/pages/pond", "project": "pond-demo", "address": "https://pond-demo.pages.dev", "pagesDev": "off" }');
    expect(() => readSite("pond", root)).toThrow(/pagesDev is said only for a site at a domain of its own/);
    write('{ "open": "pond", "project": "Pond Demo", "address": "http://pond-demo.pages.dev/x", "reeds": 1 }');
    expect(() => readSite("pond", root)).toThrow(/reeds is not a key of it; open is not a page's address.*project is not a Cloudflare Pages project's name; address is not an https address/);
    write("not json");
    expect(() => readSite("pond", root)).toThrow(/is not JSON/);
  });

  it("ends at the step that fails, building nothing and deploying nothing", async () => {
    const out = join(scratch, "out");
    let deployed = 0;
    const deploy = () => Effect.sync(() => (deployed++, ""));
    const runIn = (root: string, archives: readonly string[]) => Effect.runPromise(moduleSite({ site: POND, root, out, dryRun: false, archives, log: () => {}, deploy }));
    const commit = git("rev-parse", "HEAD").stdout.trim();
    // No archive named: the check could not look for its names.
    expect(await runIn(checkout, [])).toEqual({ step: "check", commit, reason: expect.stringMatching(/^no archive's folder is named/) });
    // A tracked file changed: not the commit it would name.
    writeFileSync(join(checkout, "pond.txt"), "rippled\n");
    expect(await runIn(checkout, [])).toEqual({ step: "checkout", commit, reason: expect.stringMatching(/^1 file of the checkout is changed or new and not committed/) });
    git("checkout", "--", "pond.txt");
    // No checkout at all.
    expect(await runIn(join(scratch, "nowhere"), [])).toEqual({ step: "checkout", reason: expect.stringMatching(/^git exited/) });
    expect(deployed).toBe(0);
    expect(existsSync(out)).toBe(false);
  });
});
