// The public demo's refusing deploy (deploy.ts, npm run deploy:demo), up to its build: where it goes, and a checkout
// lacking a first-party module refused, each named; and the run ending
// at the step that fails before anything is built or deployed (a checkout with changes not committed, a check that could
// read no real archive's private names). A build that carries the real-data mark is refused by realData.ts's
// realDataRefusal, which realData.test.ts holds; the run's steps, its line and its exit codes are siteDeploy.ts's, held
// by moduleSite.test.ts. The demo built from the modules this repository ships, and what it holds, are
// shipped/tools/demo/deploy.test.ts's.

import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect } from "effect";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { gitEnvironment } from "../gitEnvironment.ts";
import { absentRefusal, deployPublicDemo, PUBLIC_DEMO } from "./deploy.ts";
import { deploymentOf, deploySite, MIN_RELEASE_AGE_DAYS, outcomeLine, WRANGLER, WRANGLER_PIN, wranglerArgs, wranglerDeploy } from "./siteDeploy.ts";

let scratch: string;
let checkout: string;

const git = (...args: string[]) =>
  spawnSync("git", ["-c", "core.hooksPath=/dev/null", "-c", "user.name=pond-keeper", "-c", "user.email=keeper@example.invalid", "-c", "commit.gpgsign=false", ...args], { cwd: checkout, env: gitEnvironment(), encoding: "utf8" });

beforeAll(() => {
  scratch = mkdtempSync(join(tmpdir(), "life-archive-public-demo-"));
  checkout = join(scratch, "checkout");
  mkdirSync(checkout);
  git("init", "-q");
  writeFileSync(join(checkout, "pond.txt"), "still\n");
  git("add", "-A");
  git("commit", "-q", "-m", "the pond");
});

afterAll(() => rmSync(scratch, { recursive: true, force: true }));

describe("the pinned wrangler", () => {
  it("is, by the date written beside its version, old enough for this Mac's npm (min-release-age), or npx refuses it and nothing deploys", () => {
    const publishedAt = Date.parse(WRANGLER_PIN.published);
    expect(publishedAt).not.toBeNaN();
    const ageDays = (Date.now() - publishedAt) / 86_400_000;
    expect(ageDays, `${WRANGLER} was published ${WRANGLER_PIN.published}, less than ${MIN_RELEASE_AGE_DAYS} days ago: pin the newest release older than that (npm view wrangler time --json)`).toBeGreaterThanOrEqual(MIN_RELEASE_AGE_DAYS);
  });
});

describe("the public demo", () => {
  it("is deployed to life-archive-demo's production branch, main, at its own domain, with the pinned wrangler", () => {
    expect(PUBLIC_DEMO).toMatchObject({ project: "life-archive-demo", branch: "main", address: "https://life-archive.dascapytal.com" });
    expect(PUBLIC_DEMO.out).toMatch(/dist-life-archive-demo$/);
    expect(wranglerArgs(PUBLIC_DEMO, "/site", "1a2b3c", "the pond").slice(2, 9)).toEqual(["pages", "deploy", "/site", "--project-name", "life-archive-demo", "--branch", "main"]);
    expect(outcomeLine({ step: "build", commit: "1a2b3c4d5e6f7a8b", reason: "no" }, { site: PUBLIC_DEMO, dryRun: false, out: "/site" })).toBe(
      "life-archive demo: nothing deployed, the build step failed at 1a2b3c4d5e6f: no; https://life-archive.dascapytal.com keeps its last good site",
    );
    // Deployed: its domain, and the deployment's own address on Pages (which sends to the domain, oneAddress.ts).
    const done = { step: "done", commit: "1a2b3c4d5e6f7a8b", deployment: deploymentOf(PUBLIC_DEMO, "Take a peek over at https://9f8e7d6c.life-archive-demo.pages.dev\n") } as const;
    expect(outcomeLine(done, { site: PUBLIC_DEMO, dryRun: false, out: "/site" })).toBe("life-archive demo: deployed 1a2b3c4d5e6f to https://life-archive.dascapytal.com (https://9f8e7d6c.life-archive-demo.pages.dev)");
  });

  it("says why its deploy failed, as a module's own site does (moduleSite.test.ts): the last lines of what npx wrote, a credential cut", async () => {
    mkdirSync(join(scratch, "refusing"), { recursive: true });
    const npx = join(scratch, "refusing", "npx");
    writeFileSync(npx, `#!/bin/sh\necho "npm error code ETARGET" >&2\necho "npm error debug: CLOUDFLARE_API_TOKEN=abcdefghijklmnopqrstuvwxyz0123456789ABCD" >&2\nexit 1\n`, { mode: 0o755 });
    const failure = await Effect.runPromise(wranglerDeploy(PUBLIC_DEMO, npx)("/site", "1a2b3c", "the pond").pipe(Effect.flip));
    expect(failure.message).toBe("npx exited 1: npm error code ETARGET | npm error debug: CLOUDFLARE_API_TOKEN [cut]");
    expect(outcomeLine({ step: "deploy", commit: "1a2b3c4d5e6f7a8b", reason: failure.message }, { site: PUBLIC_DEMO, dryRun: false, out: "/site" })).toContain("the deploy step failed at 1a2b3c4d5e6f: npx exited 1: npm error code ETARGET");
  });

  it("is not built in a checkout that lacks a first-party module: each absent one is named", () => {
    expect(absentRefusal([])).toBeNull();
    expect(absentRefusal(["shed"])).toBe("the public demo holds every first-party module, and would go without one and not say so: shed is a first-party module (.gitignore) not in this checkout's modules/; then build again");
    expect(absentRefusal(["pond", "shed"])).toMatch(/would go without some and not say so: pond and shed are first-party modules/);
  });

  it("ends at the step that fails, building nothing and deploying nothing", async () => {
    const out = join(scratch, "out");
    let deployed = 0;
    const deploy = () => Effect.sync(() => (deployed++, ""));
    const runIn = (root: string, archives: readonly string[]) => Effect.runPromise(deployPublicDemo({ root, out, dryRun: false, archives, log: () => {}, deploy }));
    const commit = git("rev-parse", "HEAD").stdout.trim();
    // No archive named: the check could not look for its names.
    expect(await runIn(checkout, [])).toEqual({ step: "check", commit, reason: expect.stringMatching(/^no archive's folder is named/) });
    // A tracked file changed: not the commit it would name.
    writeFileSync(join(checkout, "pond.txt"), "rippled\n");
    expect(await runIn(checkout, [])).toEqual({ step: "checkout", commit, reason: expect.stringMatching(/^1 file of the checkout is changed or new and not committed/) });
    git("checkout", "--", "pond.txt");
    // A file no commit holds, which a build would take in all the same.
    writeFileSync(join(checkout, "reeds.txt"), "new\n");
    expect(await runIn(checkout, [])).toEqual({ step: "checkout", commit, reason: expect.stringMatching(/^1 file of the checkout is changed or new/) });
    rmSync(join(checkout, "reeds.txt"));
    expect(deployed).toBe(0);
    expect(existsSync(out)).toBe(false);
  });
});
