// What the type check checks (typecheck.ts), on made-up checkouts: the root's project alone where there is no shipped/
// (a copy of the core alone), shipped/'s too where every first-party module is here, and the root's alone with one line said
// where one is absent, kept beside the checkout or not; and this repository's own two
// projects, as its package.json's script runs them.

import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { REPO } from "../../server/dataHome.ts";
import { FIRST_PARTY_FILE, firstPartyText } from "../../server/modules/installed.ts";
import { typecheckPlan } from "./typecheck.ts";

const work = mkdtempSync(join(tmpdir(), "life-archive-typecheck-plan-"));
afterAll(() => rmSync(work, { recursive: true, force: true }));

let made = 0;
/** A made-up checkout holding `files`, each as written. */
function checkout(files: Record<string, string>): string {
  const root = join(work, `checkout-${++made}`);
  for (const [path, text] of Object.entries({ "tsconfig.json": "{}", ...files })) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return root;
}

const MANIFEST = JSON.stringify({ name: "made-up", lifeArchive: true });

describe("what the type check checks", () => {
  it("is the root's project alone, with nothing said, where there is no shipped/: a copy of the core alone", () => {
    expect(typecheckPlan(checkout({ [FIRST_PARTY_FILE]: firstPartyText(["pond"]), "modules/pond/package.json": MANIFEST }))).toEqual({ projects: ["tsconfig.json"], unchecked: null });
    expect(typecheckPlan(checkout({}))).toEqual({ projects: ["tsconfig.json"], unchecked: null });
  });

  it("is shipped/'s project too where every first-party module is in modules/", () => {
    const root = checkout({ "shipped/tsconfig.json": "{}", [FIRST_PARTY_FILE]: firstPartyText(["orchard", "pond"]), "modules/orchard/package.json": MANIFEST, "modules/pond/package.json": MANIFEST });
    expect(typecheckPlan(root)).toEqual({ projects: ["tsconfig.json", "shipped/tsconfig.json"], unchecked: null });
  });

  it("is the root's alone where a first-party module is absent, with one line that says shipped/ was not checked, which are absent", () => {
    const root = checkout({ "shipped/tsconfig.json": "{}", [FIRST_PARTY_FILE]: firstPartyText(["orchard", "pond", "shed"]), "modules/pond/package.json": MANIFEST });
    expect(typecheckPlan(root)).toEqual({
      projects: ["tsconfig.json"],
      unchecked: "shipped/ was not type-checked: it is the tests of every first-party module together, and orchard and shed are first-party modules (.gitignore) not in this checkout's modules/.",
    });
  });

  it("is the root's alone where a first-party module is kept beside the checkout and not in modules/, as shipped/ imports each module's files by their path there", () => {
    const root = checkout({ "shipped/tsconfig.json": "{}", [FIRST_PARTY_FILE]: firstPartyText(["orchard", "pond"]), "modules/pond/package.json": MANIFEST });
    checkout({ "package.json": JSON.stringify({ name: "life-archive-orchard", lifeArchive: true }) });
    expect(typecheckPlan(root)).toEqual({
      projects: ["tsconfig.json"],
      unchecked: "shipped/ was not type-checked: it is the tests of every first-party module together, and orchard is a first-party module (.gitignore) not in this checkout's modules/.",
    });
  });
});

describe("this repository's type check", () => {
  it("is the script its package.json names, over the root's project, which leaves shipped/ to a project of its own that extends it", () => {
    const scripts = (JSON.parse(readFileSync(join(REPO, "package.json"), "utf8")) as { scripts: Record<string, string> }).scripts;
    expect(scripts.typecheck).toBe("node --no-warnings tools/checks/typecheck.ts");
    const root = JSON.parse(readFileSync(join(REPO, "tsconfig.json"), "utf8")) as { include: string[] };
    expect(root.include).not.toContain("shipped");
    // In a copy of the core alone there is no shipped/, and so no project of its own.
    const plan = typecheckPlan();
    expect(plan.projects[0]).toBe("tsconfig.json");
    if (plan.projects.length > 1) expect(JSON.parse(readFileSync(join(REPO, plan.projects[1]!), "utf8"))).toMatchObject({ extends: "../tsconfig.json", include: ["."] });
  });
});
