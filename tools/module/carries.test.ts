// What a module carries, as its own check holds it (carries.ts), on made-up folders against a made-up life archive
// whose list of first-party modules names the pond and whose LICENSE and Node pin are its own: the pond, one of the
// project's own, with everything; each thing missing or wrong in turn, in its own sentence, its licence held to the
// root's; settings a module has added to, which still take the SDK's; and the heron, a private module, of which no
// licence and no pin are asked, but what it does carry must agree. And this repository's own first-party modules, each
// held to it where it is.

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { REPO } from "../../server/dataHome.ts";
import { absentFirstParty, FIRST_PARTY_FILE, firstPartyModules, firstPartyText, MODULES_DIR } from "../../server/modules/installed.ts";
import { carriedGate } from "./carries.ts";
import { MODULE_TSCONFIG, MODULE_VITEST_CONFIG } from "./link.ts";

const work = mkdtempSync(join(tmpdir(), "life-archive-module-carries-"));
afterAll(() => rmSync(work, { recursive: true, force: true }));

const root = join(work, "life-archive");
const put = (folder: string, files: Record<string, string>): string => {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(folder, path)), { recursive: true });
    writeFileSync(join(folder, path), text);
  }
  return folder;
};
const LICENSE = "MIT License\n\nCopyright (c) a made-up holder\n";
put(root, { ".node-version": "24.1.0\n", [FIRST_PARTY_FILE]: firstPartyText(["pond"]), LICENSE });

const WHOLE = { "package.json": JSON.stringify({ name: "life-archive-pond", version: "0.1.0", license: "MIT" }), LICENSE, ".node-version": "24.1.0\n", "tsconfig.json": MODULE_TSCONFIG, "vitest.config.ts": MODULE_VITEST_CONFIG };
let made = 0;
const pond = (files: Record<string, string | null> = {}): string =>
  put(join(work, `pond-${++made}`), Object.fromEntries(Object.entries({ ...WHOLE, ...files }).filter((entry): entry is [string, string] => entry[1] !== null)));

describe("what a module carries, held by its own check", () => {
  it("is its licence, the Node of the life archive it is checked against, and settings that take the SDK's", () => {
    expect(carriedGate("pond", pond(), root)).toEqual({ pass: true, words: "its licence (LICENSE, MIT), the Node this life archive runs on (.node-version, 24.1.0) and settings that take the SDK's (tsconfig.json, vitest.config.ts)" });
  });

  it("says each thing missing or wrong, of one of the project's own modules", () => {
    const said = (files: Record<string, string | null>): string | undefined => carriedGate("pond", pond(files), root).output;
    expect(said({ LICENSE: null })).toBe("LICENSE is not there, and a first-party module carries the root's LICENSE in its own folder: copy the root's there.");
    expect(said({ LICENSE: "The licence's text.\n" })).toBe("LICENSE is not the root's LICENSE, which every first-party module is under: copy the root's over it.");
    expect(said({ "package.json": JSON.stringify({ name: "life-archive-pond" }) })).toBe('package.json says no licence, and every first-party module is under MIT, its LICENSE: write "license": "MIT" after its "version".');
    expect(said({ "package.json": JSON.stringify({ name: "life-archive-pond", license: "ISC" }) })).toBe('package.json says the licence "ISC", and every first-party module is under MIT, its LICENSE: write "license": "MIT" after its "version".');
    expect(said({ ".node-version": null })).toBe(".node-version is not there: a module says the Node it runs on, which is this life archive's (24.1.0): write that there.");
    expect(said({ ".node-version": "22.0.0\n" })).toBe(".node-version says 22.0.0, and the life archive it is checked against runs on 24.1.0: a module runs on its life archive's Node, so write 24.1.0 there.");
    expect(said({ "tsconfig.json": null })).toMatch(/^tsconfig\.json is not there: a module carries its compiler settings, a few lines that extend life-archive\/sdk\/module\.tsconfig\.json/);
    expect(said({ "tsconfig.json": '{ "compilerOptions": { "strict": true } }\n' })).toMatch(/^tsconfig\.json does not extend life-archive\/sdk\/module\.tsconfig\.json: /);
    expect(said({ "vitest.config.ts": null })).toMatch(/^vitest\.config\.ts is not there: a module carries its test settings, a few lines that import life-archive\/sdk\/testConfig\.ts/);
    expect(said({ "vitest.config.ts": "export default {};\n" })).toMatch(/^vitest\.config\.ts does not import life-archive\/sdk\/testConfig\.ts: /);
    const both = carriedGate("pond", pond({ LICENSE: null, ".node-version": null }), root);
    expect(both).toMatchObject({ pass: false, words: "2 problems" });
    expect(both.output!.split("\n")).toHaveLength(2);
  });

  it("holds its settings to what they take from the SDK, never to the join's own text: a module may add to them", () => {
    const added = pond({
      "tsconfig.json": '{\n  "extends": ["life-archive/sdk/module.tsconfig.json"],\n  "compilerOptions": { "noUnusedLocals": true },\n  "include": ["."]\n}\n',
      "vitest.config.ts": 'import { mergeConfig } from "vitest/config";\nimport { moduleTestConfig } from "life-archive/sdk/testConfig.ts";\n\nexport default mergeConfig(moduleTestConfig(import.meta.dirname), { test: { testTimeout: 20_000 } });\n',
    });
    expect(carriedGate("pond", added, root).pass).toBe(true);
  });

  it("asks no licence and no pin of a private module, and holds what it does carry", () => {
    const heron = (files: Record<string, string | null>) => carriedGate("heron", pond({ "package.json": JSON.stringify({ name: "life-archive-heron" }), LICENSE: null, ".node-version": null, ...files }), root);
    expect(heron({})).toEqual({ pass: true, words: "no licence (asked of this project's own modules alone), no .node-version (asked of this project's own modules alone) and settings that take the SDK's (tsconfig.json, vitest.config.ts)" });
    expect(heron({ LICENSE: "Its own licence.\n" }).output).toBe('its package.json says no licence ("license"), and its LICENSE is there: say the licence that LICENSE is, after its "version".');
    expect(heron({ ".node-version": "22.0.0\n" }).pass).toBe(false);
    expect(heron({ "tsconfig.json": null }).pass).toBe(false);
  });
});

describe("this repository's first-party modules", () => {
  it("each carry their licence, this life archive's Node and settings that take the SDK's, wherever their code is kept", () => {
    // Those in this checkout: none in a copy of the core alone.
    const absent = absentFirstParty();
    for (const id of firstPartyModules().filter((id) => !absent.includes(id))) {
      expect(carriedGate(id, join(REPO, MODULES_DIR, id)), id).toMatchObject({ pass: true, words: expect.stringMatching(/^its licence \(LICENSE, MIT\), the Node this life archive runs on /) });
    }
  });
});
