// Every module this repository ships ships its own made-up data, covering each of its pages: the captain's rule of 1
// December 2026 ("Every module ships its own made-up data, covering each of its pages; it is the module's testing data
// and the public demo's data. A module without it is not finished."). Its made-up data is its module.ts's `fixtures`,
// which the testing data and every test's made-up archive are written from; the public demo (tools/demo/deploy.ts) is
// built from the same, holding every module, and a page of a module whose answers the demo does not keep, or keeps
// empty, says "not in the demo" where its data should be. So, for every first-party module (.gitignore's; a private
// module is never in the demo, and is none of this file's):
//
//   - it declares its made-up data (`fixtures`);
//   - a module whose page asks its own routes keeps their answers in the demo (its `demo.record`, or its demo.ts
//     answering them in the page);
//   - built as the public demo is (every page, made-up data alone, no network) and walked in a browser with every
//     module switched on (tools/demo/walk.ts: every page and every tab of it, and Friend Map's own page), its rail holds
//     every module's page, and the walk finds nothing wrong: nothing asked that the demo has no answer for, nothing
//     thrown, no live answer failing (the server's code run in the page reaching for what a page has not, such as
//     Node's `process`), and nowhere saying what it asks is not in the demo or that the archive is unavailable.
//
// Each failure names the module. The build's own refusals are the core's (tools/demo/*.test.ts), and the deploy's
// shipped/tools/demo/deploy.test.ts's.

import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect } from "effect";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { REPO } from "../../../server/dataHome.ts";
import { FIRST_PARTY_ONLY, installedModules, loadModules, type LoadedModule } from "../../../server/modules/loader.ts";
import { buildDemo } from "../../../tools/demo/build.ts";
import { demoAddress } from "../../../tools/demo/address.ts";
import { ownPagesIn, walkBuilt } from "../../../tools/demo/walk.ts";
import { firstPartyModules } from "../../../server/modules/installed.ts";

const FIRST_PARTY = firstPartyModules();

/** The module each of the console's pages is, by its page key, from what each module's manifest says (read without loading it). */
const PAGES_OF: ReadonlyMap<string, string> = new Map(
  installedModules(REPO, { [FIRST_PARTY_ONLY]: "1" }).flatMap((module) => ("pages" in module ? (module.pages ?? []).map((page) => [page.key, module.id] as const) : [])),
);

let modules: readonly LoadedModule[];
let scratch: string;
let out: string;

beforeAll(async () => {
  modules = (await loadModules({ all: true, env: { [FIRST_PARTY_ONLY]: "1" } })).on.filter((module) => FIRST_PARTY.includes(module.id));
  scratch = mkdtempSync(join(tmpdir(), "life-archive-demo-every-module-"));
  out = join(scratch, "dist-demo");
  // As the public demo is built, every page, but checked against a folder that is no archive: the test reads nothing of a real one.
  const problems = await Effect.runPromise(buildDemo({ out, network: false, keep: false, log: () => {}, archives: [join(scratch, "no-archive")], pages: "all" }));
  expect(problems).toEqual([]);
}, 400_000);

afterAll(() => {
  rmSync(scratch, { recursive: true, force: true });
});

describe("every first-party module", () => {
  it("ships its made-up data: its module.ts declares its fixtures", () => {
    expect(modules.filter((module) => module.definition.fixtures === undefined).map((module) => `${module.id} declares no made-up data (its module.ts's fixtures)`)).toEqual([]);
  });

  it("keeps the answers its pages ask of its own routes in the demo: a demo.record, or a demo.ts answering them in the page", () => {
    // A module with a page half (its viewer.tsx: a page in the console, or what it draws beside another's) or a page of its own, and routes for it.
    const shown = modules.filter((module) => module.definition.routes !== undefined && (existsSync(join(module.folder, "viewer.tsx")) || module.definition.page !== undefined));
    const lacking = shown.filter((module) => module.definition.demo === undefined && !existsSync(join(module.folder, "demo.ts")));
    expect(lacking.map((module) => `${module.id}'s pages ask its routes, and the demo keeps none of their answers (its module.ts's demo.record, or its demo.ts)`)).toEqual([]);
  });

  it("leaves none of its pages empty in the public demo: walked with every module on, it finds nothing wrong on any page or tab", async () => {
    // Every module switched on, as a visitor ticking them all would.
    const walked = await walkBuilt(out, { console: { on: FIRST_PARTY } });
    // Each page this demo's rail holds: every module's that names one in its manifest.
    const holds = new Set(walked.rail.map((address) => PAGES_OF.get(new URL(address).pathname.slice(1).split("/")[0] ?? "")));
    expect(modules.filter((module) => (module.pages ?? []).length > 0 && !holds.has(module.id)).map((module) => `${module.id}'s page is not in the demo's rail`)).toEqual([]);
    // Each module's page of its own is in the build, so the walk opened it full screen.
    const own = ownPagesIn(out);
    expect(modules.filter((module) => module.definition.page && !own.includes(`${demoAddress(module.definition.page.path)}/`)).map((module) => `${module.id}'s page of its own is not in the demo`)).toEqual([]);
    expect(walked.problems).toEqual([]);
  }, 300_000);

});
