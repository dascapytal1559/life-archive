// The second gate (typecheck.ts) on made-up modules written into a temporary folder, each importing the real SDK by its
// absolute path, as a module under modules/ imports it by a relative one: one that compiles, one that imports a name the
// SDK does not have, and a package that does not compile in a module's own node_modules.
// Each run of TypeScript takes about half a second, so there are few.

import { mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { REPO } from "../dataHome.ts";
import { typecheck } from "./typecheck.ts";

const SDK = JSON.stringify(join(REPO, "sdk", "server.ts"));

/** Where the made-up modules are written, its real path, as TypeScript prints it. */
const PLACE = realpathSync(mkdtempSync(join(tmpdir(), "typecheck-test-")));

/** Writes `text` to `path` under PLACE, its folders made; the file's absolute path. */
function write(path: string, text: string): string {
  const file = join(PLACE, path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
  return file;
}

/** A module that compiles: the least defineModule asks, and a package in its own node_modules that does not compile. */
const POND = write("pond/module.ts", `import { defineModule } from ${SDK};\n\nexport default defineModule({ id: "pond" });\n`);
write("pond/node_modules/silt/package.json", JSON.stringify({ name: "silt", version: "1.0.0", types: "index.ts" }));
const SILT = write("pond/node_modules/silt/index.ts", `export const depth: number = "deep";\n`);

/** A module that imports a name the SDK does not have. */
const HERB_BED = write("herb-bed/module.ts", `import { defineModule, gardenHose } from ${SDK};\n\nexport const hose = gardenHose;\nexport default defineModule({ id: "herb-bed" });\n`);

/** A module whose definition is not the SDK's shape. */
write("fern-bank/module.ts", `import { defineModule } from ${SDK};\n\nexport default defineModule({ id: 6 });\n`);

/** A file's path as TypeScript, run from the checkout's root, prints it. */
const printed = (file: string) => relative(REPO, file);

afterEach(() => {
  vi.unstubAllEnvs();
});

afterAll(() => {
  rmSync(PLACE, { recursive: true, force: true });
});

describe("typecheck", () => {
  it("passes a module that compiles against this core, saying nothing", () => {
    const result = typecheck({ include: [join(PLACE, "pond")] });
    expect(result).toMatchObject({ ok: true, output: "" });
    expect(result.seconds).toBeGreaterThan(0);
  });

  it("fails a module that imports a name the SDK does not have, naming the file, from the checkout's root, and the name", () => {
    const result = typecheck({ include: [join(PLACE, "herb-bed")] });
    expect(result.ok).toBe(false);
    expect(result.output).toContain(`${printed(HERB_BED)}(1,24): error TS2305:`);
    expect(result.output).toContain("gardenHose");
  });

  it("fails a module whose definition is not the SDK's shape", () => {
    const result = typecheck({ include: [join(PLACE, "fern-bank")] });
    expect(result.ok).toBe(false);
    expect(result.output).toContain(printed(join(PLACE, "fern-bank", "module.ts")));
    expect(result.output).toContain("Type 'number' is not assignable to type 'string'");
  });

  it("checks no package installed in a module's own node_modules, though it does not compile", () => {
    // The package's file, checked alone (`files` alone, one file), fails; the module it sits in passed above.
    const result = typecheck({ files: [SILT] });
    expect(result.ok).toBe(false);
    expect(result.output).toContain(`${printed(SILT)}(1,14): error TS2322:`);
  });

  it("checks `files` alone, a single file", () => {
    expect(typecheck({ files: [POND] })).toMatchObject({ ok: true, output: "" });
  });

  it("takes paths from `root`", () => {
    // Nothing to run: a path from the checkout's root that is not there is refused before TypeScript starts.
    expect(() => typecheck({ include: ["modules/no-such-module"] })).toThrow(`cannot typecheck ${join(REPO, "modules", "no-such-module")}: it is not there`);
  });

  it("removes its temporary folder, pass or fail", () => {
    const temporary = mkdtempSync(join(PLACE, "tmp-"));
    vi.stubEnv("TMPDIR", temporary);
    expect(typecheck({ include: [join(PLACE, "pond")] }).ok).toBe(true);
    expect(readdirSync(temporary)).toEqual([]);
    expect(typecheck({ include: [join(PLACE, "herb-bed")] }).ok).toBe(false);
    expect(readdirSync(temporary)).toEqual([]);
    // And that is where it makes it: with nowhere to make it, it cannot start.
    vi.stubEnv("TMPDIR", join(temporary, "gone"));
    expect(() => typecheck({ include: [join(PLACE, "pond")] })).toThrow(/life-archive-typecheck-/);
  });

  it("refuses to answer, rather than fail the code, where TypeScript is not installed, and says to run npm ci", () => {
    const bare = mkdtempSync(join(PLACE, "bare-"));
    expect(() => typecheck({ root: bare, include: [join(PLACE, "pond")] })).toThrow(/TypeScript is not installed in .*: run npm ci there/);
  });

  it("refuses nothing to check", () => {
    expect(() => typecheck({})).toThrow("nothing to typecheck");
  });
});
