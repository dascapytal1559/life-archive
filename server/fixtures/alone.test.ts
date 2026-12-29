// A module installed alone (alone.ts): the folder it is installed in is named by the id the server gives it, for a
// module in the checkout's modules/ and for one kept in a folder of its own that is not named by its id.

import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { REPO } from "../dataHome.ts";
import { MODULES_FOLDER_ENV } from "../modules/installed.ts";
import { aloneId, installAlone } from "./alone.ts";

const PLACE = realpathSync(mkdtempSync(join(tmpdir(), "life-archive-alone-")));
afterAll(() => rmSync(PLACE, { recursive: true, force: true }));

/** A made-up module's folder under `PLACE`, named `folder`, whose package.json is `manifest`. */
function module(folder: string, manifest: Record<string, unknown>): string {
  const own = join(PLACE, folder);
  mkdirSync(own, { recursive: true });
  writeFileSync(join(own, "package.json"), JSON.stringify(manifest));
  writeFileSync(join(own, "module.ts"), "export default {};\n");
  return own;
}

describe("a module installed alone", () => {
  it("takes the id the server gives it: its folder's name in the checkout's modules/, else what its package.json's name gives", async () => {
    // A folder in this checkout's modules/ need not be there to be named: the rule is its place.
    expect(await aloneId(join(REPO, "modules", "herb-bed"))).toBe("herb-bed");
    expect(await aloneId(join(REPO, "modules", "herb-bed/"))).toBe("herb-bed");
    expect(await aloneId(module("clones/life-archive-pond", { name: "life-archive-pond", lifeArchive: true }))).toBe("pond");
    expect(await aloneId(module("clones/somewhere", { name: "@orchard/life-archive-herb-bed", lifeArchive: true }))).toBe("herb-bed");
    // A name that gives no id, or none at all, leaves the folder's name.
    expect(await aloneId(module("clones/pond-two", { name: "pond_two", lifeArchive: true }))).toBe("pond-two");
    expect(await aloneId(module("clones/orchard", { lifeArchive: true }))).toBe("orchard");
  });

  it("is installed in a folder of that id, with its own package.json and a module.ts that is its own, and names the folder to the archive's processes", async () => {
    const own = module("kept/life-archive-pond", { name: "life-archive-pond", lifeArchive: true });
    const modules = join(PLACE, "installed");
    expect(await installAlone(modules, own)).toEqual({ [MODULES_FOLDER_ENV]: modules });
    expect(readdirSync(modules)).toEqual(["pond"]);
    expect(readFileSync(join(modules, "pond", "package.json"), "utf8")).toBe(readFileSync(join(own, "package.json"), "utf8"));
    expect(readFileSync(join(modules, "pond", "module.ts"), "utf8")).toBe(`export { default } from ${JSON.stringify(pathToFileURL(join(own, "module.ts")).href)};\n`);
  });
});
