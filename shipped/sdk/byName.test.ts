// Every module this repository ships imports the SDK by its name (`life-archive/sdk/server.ts`, from SDK 1.20.0), never
// by the path to it from where the module sits (`../../sdk/server.ts`): so its code reads the same in modules/ and in
// a folder of its own beside a checkout, which is what lets a module be checked on its own and moved to a repository
// of its own. The path stays good (the made-up garden keeps it, and a private module
// may), so sdk/sdk.test.ts, which judges every installed module, takes both; the shipped set is held
// to the name here. The template a new module starts from is held to it in server/manager/new.test.ts.

import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { REPO } from "../../server/dataHome.ts";
import { firstPartyModules, installedModules } from "../../server/modules/installed.ts";
import { sdkImports } from "../../server/fixtures/sdkImports.ts";

const FIRST_PARTY = firstPartyModules();

describe("the modules this repository ships", () => {
  const shipped = new Set(FIRST_PARTY);
  const modules = installedModules().filter((module) => shipped.has(module.id));

  it("each import the SDK by its name, in every file that imports it, and none by the path", () => {
    expect(modules.map((module) => module.id)).toEqual([...shipped].sort());
    // Each module's files read once, for both.
    const takes = modules.map((module) => ({ id: module.id, ...sdkImports(module.folder, join(REPO, "sdk")) }));
    const byPath = takes.flatMap(({ placed }) => placed.map((file) => `${relative(REPO, file)} imports the SDK by the path to it: write its name (life-archive/sdk/…), as every module this repository ships does`));
    expect(byPath).toEqual([]);
    for (const { id, named } of takes) expect(named.length, id).toBeGreaterThan(0);
  });
});
