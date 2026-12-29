// The demo as npm run build:demo builds it from the modules this repository ships (tools/demo/build.ts, here without
// the network: no map): the console and Friend Map's page, each with the answers it opens with, and Friend Map's archive
// copied; both from one build, so the page loads every file it is made of from the console's assets/, where what they
// share is built once. The demo's check, and the console's build alone, are the core's (tools/demo/check.test.ts), but
// for what the check lets by on a module's word, which is held here over that module's own made-up data.

import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { gunzipSync, gzipSync } from "node:zlib";
import { Effect } from "effect";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { answerFile, answerKey, databaseFile, DEMO_DATA } from "../../../sdk/demo.ts";
import { emptyDictionary } from "../../../server/privacyScan/dictionary.ts";
import { PrivacyScanner } from "../../../server/privacyScan/scan.ts";
import { buildDemo } from "../../../tools/demo/build.ts";
import { checkDemo } from "../../../tools/demo/check.ts";

let scratch: string;
let out: string;

beforeAll(async () => {
  scratch = mkdtempSync(join(tmpdir(), "life-archive-demo-check-"));
  out = join(scratch, "dist-demo");
  // Checked against a folder that is no archive: the test reads nothing of a real one.
  const problems = await Effect.runPromise(buildDemo({ out, network: false, keep: false, log: () => {}, archives: [join(scratch, "no-archive")] }));
  expect(problems).toEqual([]);
}, 300_000);

afterAll(() => rmSync(scratch, { recursive: true, force: true }));

describe("the demo's build", () => {
  it("builds the console and friend-map's page over the demo's backend, with the answers they open with", () => {
    for (const page of ["", "pages/friend-map"]) expect(existsSync(join(out, page, "index.html")), page).toBe(true);
    expect(existsSync(join(out, "pages/friend-map", "404.html"))).toBe(true);
    const keys = JSON.parse(readFileSync(join(out, DEMO_DATA, "answers.json"), "utf8")) as string[];
    for (const path of ["/api/settings", "/api/kinds", "/pages/friend-map/api/archive/contract", "/pages/friend-map/api/archive/relationships", "/pages/friend-map/api/archive/people"]) {
      const key = answerKey("GET", new URL(path, "http://demo.invalid"));
      expect(keys, path).toContain(key);
      expect(JSON.parse(readFileSync(join(out, DEMO_DATA, answerFile(key)), "utf8")).status, path).toBe(200);
    }
    // The demo's settings: no module's own settings (the modules git tracks tell their pages nothing; a private one is
    // not in the build at all).
    const settings = JSON.parse(readFileSync(join(out, DEMO_DATA, answerFile("GET /api/settings")), "utf8")).body;
    // A module may tell its page an address (a vault's, say), and the demo's server has no environment to read it from, so none holds a value.
    expect(Object.values(settings.moduleSettings as Record<string, Record<string, unknown>>).flatMap((own) => Object.values(own)).filter((value) => value !== "")).toEqual([]);
    for (const name of ["calendar.sqlite", "modules/friend-map/archive.sqlite"]) expect(existsSync(join(out, DEMO_DATA, databaseFile(name))), name).toBe(true);
    // The core's own database holds nothing the pages read, so the demo has none.
    expect(existsSync(join(out, DEMO_DATA, databaseFile("core.sqlite")))).toBe(false);
    // A rewrite names the folder: Pages redirects a path ending in /index.html to its folder, so a rewrite to the file fails.
    const redirects = readFileSync(join(out, "_redirects"), "utf8");
    expect(redirects).toContain("/events / 200\n");
    expect(redirects).toContain("/events/* / 200\n");
    expect(redirects).toContain("/friend-map/* / 200\n");
    expect(redirects).not.toContain("index.html");
    expect(redirects).not.toContain("life-archive");
    // One rule a page of the console's, never one over the whole site, whose assets/ Pages would rewrite too.
    expect(redirects).not.toMatch(/^\/\*? /m);
  });

  it("builds friend-map's page with the console, in one build: the page loads every file of its from the console's assets/", () => {
    const html = readFileSync(join(out, "pages/friend-map/index.html"), "utf8");
    // Where it is served and its saved look, which the core writes into its html; the console's html has neither.
    expect(html).toContain('<meta name="life-archive-page-mount" content="/pages/friend-map">');
    expect(html).toContain('id="friend-map-saved-settings"');
    expect(readFileSync(join(out, "index.html"), "utf8")).not.toMatch(/life-archive-page-mount|friend-map-saved-settings/);
    const loads = [...html.matchAll(/<(?:script|link)\b[^>]*?\b(?:src|href)="([^"]+)"/g)].map((found) => found[1]!);
    expect(loads.some((url) => /\/index-[\w-]+\.js$/.test(url)), "its entry").toBe(true);
    for (const url of loads) {
      expect(url, url).toMatch(/^\/assets\/[\w.-]+$/);
      expect(existsSync(join(out, url.slice(1))), url).toBe(true);
    }
    // No folder of built files of its own, and the database engine's WebAssembly built once.
    expect(existsSync(join(out, "pages/friend-map/assets"))).toBe(false);
    expect(readdirSync(join(out, "assets")).filter((file) => file.endsWith(".wasm"))).toHaveLength(1);
    expect(readFileSync(join(out, "_headers"), "utf8")).not.toContain("/pages/friend-map/assets/");
  });
});

describe("the demo's check on a computer whose account is called headless, as a made-up session kind is", () => {
  // The bug: on a Mac with that account, the check stopped every demo, each made-up headless session read as the account.
  it("passes the demo, and still stops the account's name in a home path, in an answer and in another column of the same table", async () => {
    const privacy = { scanner: new PrivacyScanner(emptyDictionary(), { machine: ["headless"] }), archives: [] };
    expect(await checkDemo(out, privacy)).toEqual([]);

    const leaking = join(scratch, "leaking");
    const answer = answerFile("GET /api/settings");
    mkdirSync(dirname(join(leaking, DEMO_DATA, answer)), { recursive: true });
    writeFileSync(join(leaking, DEMO_DATA, answer), JSON.stringify({ status: 200, body: { owner: "headless" } }));
    const usage = databaseFile("modules/ai-usage/ai-usage.sqlite");
    const file = join(scratch, "leaking.sqlite");
    writeFileSync(file, gunzipSync(readFileSync(join(out, DEMO_DATA, usage))));
    const db = new DatabaseSync(file);
    db.exec("UPDATE event SET native_id = 'headless' WHERE id = (SELECT min(id) FROM event WHERE subkind = 'headless')");
    db.exec("UPDATE llm_session SET project = '/Users/headless/pond' WHERE id = (SELECT min(id) FROM llm_session)");
    db.close();
    mkdirSync(dirname(join(leaking, DEMO_DATA, usage)), { recursive: true });
    writeFileSync(join(leaking, DEMO_DATA, usage), gzipSync(readFileSync(file)));

    const data = DEMO_DATA.slice(1);
    const found = (await checkDemo(leaking, privacy)).map((problem) => problem.replace(/:\d+:\d+: /, ": "));
    expect(found.sort()).toEqual([
      `${data}/${answer}: this machine's user or host name`,
      `${data}/${usage} (table event): this machine's user or host name`,
      `${data}/${usage} (table llm_session): this machine's user or host name`,
    ].sort());
  });
});
