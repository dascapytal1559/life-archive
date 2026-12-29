// The demo as npm run build:demo builds it (build.ts, here without the network: no map) passes its own check
// (check.ts, which the build runs last: the build below finds no problem), and the check stops what must never be published: a name the private dictionary holds, in a recorded
// answer or a copied database ("Zelda Privateer" plays the real person, as in the privacy scan's tests), a real-looking email,
// a file a demo is not made of, a file the archive's folder holds byte for byte, and a picture carrying text (a plain
// one is named for a person to look at). A testing folder's names are made up, and not looked for. Also: the console is built, with
// the answers it opens with. A shipped module's page in the build (friend map's) is shipped/tools/demo/check.test.ts's.

import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { gzipSync } from "node:zlib";
import { Effect } from "effect";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { answerFile, answerKey, databaseFile, DEMO_DATA, demoApiPaths } from "../../sdk/demo.ts";
import { demoAddress } from "./address.ts";
import { TESTING_MARK } from "../../server/dataHome.ts";
import { gardenersFile, installGuardNames, writeGuardArchive } from "../../server/fixtures/guardArchive.ts";
import { emptyDictionary, termsFile } from "../../server/privacyScan/dictionary.ts";
import { privacyOfArchives } from "../../server/privacyScan/names.ts";
import { PrivacyScanner } from "../../server/privacyScan/scan.ts";
import { MODULES_FOLDER_ENV } from "../../server/modules/installed.ts";
import { buildDemo } from "./build.ts";
import { serveDemo } from "./serve.ts";
import { checkDemo, kindOf, modulePagesOf, picturesLine, UNNAMED_REFUSAL, type DemoPicture } from "./check.ts";
import type { DemoModule } from "./realData.ts";

// Stands in for Chrome replacing a file between the check's listing of a folder and its reading of it: the file named
// is removed as it is read.
const vanishing = vi.hoisted(() => ({ file: "" }));
vi.mock("node:fs/promises", async (importActual) => {
  const actual = await importActual<typeof import("node:fs/promises")>();
  const readFile = async (...args: Parameters<typeof actual.readFile>) => {
    if (args[0] === vanishing.file) await actual.rm(vanishing.file);
    return actual.readFile(...args);
  };
  return { ...actual, readFile };
});

let scratch: string;
let out: string;

const clean = { scanner: new PrivacyScanner(emptyDictionary()), archives: [] };
const PLAYS_REAL = "Zelda Privateer";

/** A copy of the built demo to plant things in. */
function copyOfDemo(name: string): string {
  const copy = join(scratch, name);
  rmSync(copy, { recursive: true, force: true });
  mkdirSync(join(copy, DEMO_DATA, "answers"), { recursive: true });
  for (const path of ["_headers", "_redirects", "404.html", `${DEMO_DATA.slice(1)}/answers.json`]) copyFileSync(join(out, path), join(copy, path));
  return copy;
}

beforeAll(async () => {
  scratch = mkdtempSync(join(tmpdir(), "life-archive-demo-check-"));
  out = join(scratch, "dist-demo");
  // Checked against a folder that is no archive: the test reads nothing of a real one.
  const problems = await Effect.runPromise(buildDemo({ out, network: false, keep: false, log: () => {}, archives: [join(scratch, "no-archive")] }));
  expect(problems).toEqual([]);
}, 300_000);

afterAll(() => rmSync(scratch, { recursive: true, force: true }));

describe("the demo's build", () => {
  it("builds the console over the demo's backend, with the answers it opens with", () => {
    expect(existsSync(join(out, "index.html"))).toBe(true);
    // Nothing of the demo's is under /life-archive: every address is at the site's root.
    expect(existsSync(join(out, "life-archive"))).toBe(false);
    const keys = JSON.parse(readFileSync(join(out, DEMO_DATA, "answers.json"), "utf8")) as string[];
    expect(keys.filter((key) => key.includes("/life-archive"))).toEqual([]);
    for (const path of ["/api/settings", "/api/kinds"]) {
      const key = answerKey("GET", new URL(path, "http://demo.invalid"));
      expect(keys, path).toContain(key);
      expect(JSON.parse(readFileSync(join(out, DEMO_DATA, answerFile(key)), "utf8")).status, path).toBe(200);
    }
    // The demo's settings: no module's own settings (the first-party modules tell their pages nothing; a private one is
    // not in the build at all).
    const settings = JSON.parse(readFileSync(join(out, DEMO_DATA, answerFile("GET /api/settings")), "utf8")).body;
    // A module may tell its page an address (a vault's, say), and the demo's server has no environment to read it from, so none holds a value.
    expect(Object.values(settings.moduleSettings as Record<string, Record<string, unknown>>).flatMap((own) => Object.values(own)).filter((value) => value !== "")).toEqual([]);
    expect(existsSync(join(out, DEMO_DATA, databaseFile("calendar.sqlite")))).toBe(true);
    // The core's own database holds nothing the pages read, so the demo has none.
    expect(existsSync(join(out, DEMO_DATA, databaseFile("core.sqlite")))).toBe(false);
    // A rewrite names the folder: Pages redirects a path ending in /index.html to its folder, so a rewrite to the file fails.
    const redirects = readFileSync(join(out, "_redirects"), "utf8");
    expect(redirects).toContain("/events / 200\n");
    expect(redirects).toContain("/events/* / 200\n");
    expect(redirects).not.toContain("index.html");
    expect(redirects).not.toContain("life-archive");
    // The root is the console, which opens its home itself: no rule for it, so no rewrite's target redirects.
    expect(redirects).not.toMatch(/^\/ /m);
    // One rule a page of the console's, never one over the whole site, whose assets/ Pages would rewrite too.
    expect(redirects).not.toMatch(/^\/\* /m);
  });

  it("opens the console at the root, and answers an address that is no page of the demo's, every old one under /life-archive among them, with the root's 404", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const server = await serveDemo(out, 0);
    try {
      const at = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
      const notInDemo = readFileSync(join(out, "404.html"), "utf8");
      const consolePage = readFileSync(join(out, "index.html"), "utf8");
      expect(await (await fetch(`${at}/`)).text()).toBe(consolePage);
      for (const path of ["/life-archive/dev/events", "/life-archive/main", "/life-archive/events", "/life-archive/", "/life-archive/api/settings", "/pages/nope"]) {
        const answer = await fetch(`${at}${path}`);
        expect(answer.status, path).toBe(404);
        expect(await answer.text(), path).toBe(notInDemo);
      }
      for (const path of ["/events", "/events/tables"]) {
        const events = await fetch(`${at}${path}`);
        expect(events.status, path).toBe(200);
        expect(await events.text(), path).toBe(consolePage);
      }
    } finally {
      server.close();
      vi.restoreAllMocks();
    }
  });
});

describe("the demo's check", () => {
  it("knows a demo's files from anything else", () => {
    expect(kindOf("index.html")).toBe("page");
    for (const site of ["_redirects", "_headers", "404.html", "_worker.js"]) expect(kindOf(site), site).toBe("site");
    expect(kindOf("assets/app-1a2b.js")).toBe("page");
    expect(kindOf("pages/garden/index.html")).toBe("page");
    expect(kindOf("pages/garden/404.html")).toBe("page");
    // Every page's built files are the one build's, in assets/ at the root.
    expect(kindOf("pages/garden/assets/main-1a2b.js")).toBeNull();
    expect(kindOf("garden/index.html")).toBeNull();
    expect(kindOf("pages/garden/deeper/index.html")).toBeNull();
    // Nothing is under /life-archive any more.
    expect(kindOf("life-archive/index.html")).toBeNull();
    expect(kindOf("life-archive/assets/app-1a2b.js")).toBeNull();
    expect(kindOf("demo-data/answers/0123456789abcd.json")).toBe("answer");
    expect(kindOf("demo-data/db/core.sqlite.gz")).toBe("database");
    expect(kindOf("api/m/pond/map/sample-city/15/1/2.mvt")).toBe("served");
    expect(kindOf("life-archive/api/m/pond/map/sample-city/15/1/2.mvt")).toBeNull();
    // Under a module's page's routes only where the build holds that page (its index.html), as the build's pages ask them.
    expect(kindOf("pages/garden/api/beds/1.png")).toBeNull();
    const pages = modulePagesOf(["index.html", "pages/garden/index.html", "assets/main-1a2b.js", "api/m/x/index.html"]);
    expect(pages).toEqual(["/pages/garden"]);
    expect(kindOf("pages/garden/api/beds/1.png", demoApiPaths(pages))).toBe("served");
    for (const path of ["demo-data/db/core.sqlite", "core.sqlite", "api/x.sqlite-wal", "server.log", "notes.txt", ".env.local", "api/.env.local"]) expect(kindOf(path), path).toBeNull();
  });

  it("refuses the demo when no archive's folder is named at all, and passes it when one is, a folder with no archive in it too", async () => {
    // A worktree of a bare repository names none: its check found no archive, and must not pass the demo unchecked.
    // A copy of a few of the demo's files: the whole demo takes seconds to check, and a busy machine many times that.
    const copy = copyOfDemo("unnamed");
    expect(await checkDemo(copy, privacyOfArchives([]))).toEqual([UNNAMED_REFUSAL]);
    // A folder named, even one that holds no archive's names, is checked against what it holds, as before.
    expect(await checkDemo(copy, privacyOfArchives([join(scratch, "no-archive")]))).toEqual([]);
    const empty = join(scratch, "empty-folder");
    mkdirSync(empty);
    expect(await checkDemo(copy, privacyOfArchives([empty]))).toEqual([]);
  });

  it("compares a testing folder's files as any archive's: one the demo holds too is stopped", async () => {
    const testing = join(scratch, "testing-with-a-demo-file");
    mkdirSync(testing);
    writeFileSync(join(testing, TESTING_MARK), "{}\n");
    const copy = copyOfDemo("beside-testing");
    expect(await checkDemo(copy, privacyOfArchives([testing]))).toEqual([]);
    copyFileSync(join(out, "_headers"), join(testing, "made-up.bin"));
    expect(await checkDemo(copy, privacyOfArchives([testing]))).toEqual(["_headers: the same bytes as a file in the archive's folder"]);
  });

  it("keeps the note of every named archive that gives no names, whatever the others gave, naming it, and scans with the names of those that gave them", async () => {
    const modules = join(scratch, "names-modules");
    await installGuardNames(modules);
    const [testing, real, unmounted] = [join(scratch, "testing-folder"), join(scratch, "names-archive"), join(scratch, "unmounted-archive")];
    mkdirSync(testing, { recursive: true });
    await writeGuardArchive(real, { people: [PLAYS_REAL] });
    vi.stubEnv(MODULES_FOLDER_ENV, modules);
    try {
      expect(privacyOfArchives([real]).note).toBeUndefined();
      const both = privacyOfArchives([testing, real]);
      expect(both.note).toMatch(/^no private dictionary \(no archive in .*testing-folder\)/);
      expect(both.scanner.scan(`Met ${PLAYS_REAL} today`).length).toBeGreaterThan(0);
      expect(privacyOfArchives([testing]).note).toMatch(/^no private dictionary \(no archive in .*testing-folder\)/);
      const missing = privacyOfArchives([real, unmounted]);
      expect(missing.note).toMatch(/^no private dictionary \(no archive in .*unmounted-archive\)/);
      expect(missing.scanner.scan(`Met ${PLAYS_REAL} today`).length).toBeGreaterThan(0);
      writeFileSync(gardenersFile(real), "not json");
      expect(() => privacyOfArchives([testing, real])).toThrow();
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("reads a testing folder's names as made up, not looked for, saying which folders those are, and still looks for a real archive's", async () => {
    const modules = join(scratch, "testing-mark-modules");
    await installGuardNames(modules);
    const [marked, real] = [join(scratch, "marked-testing"), join(scratch, "marked-real")];
    await writeGuardArchive(marked, { people: [PLAYS_REAL] });
    writeFileSync(join(marked, TESTING_MARK), "{}\n");
    await writeGuardArchive(real, { people: [PLAYS_REAL] });
    vi.stubEnv(MODULES_FOLDER_ENV, modules);
    try {
      const testing = privacyOfArchives([marked]);
      expect(testing.note).toBeUndefined();
      expect(testing.madeUp).toEqual([marked]);
      expect(testing.scanner.scan(`Met ${PLAYS_REAL} today`)).toEqual([]);
      // The shapes are still looked for.
      expect(testing.scanner.scan(`write to ${["ada.sample", "post.zz"].join("@")}`).length).toBe(1);
      const both = privacyOfArchives([marked, real]);
      expect(both.madeUp).toEqual([marked]);
      expect(both.scanner.scan(`Met ${PLAYS_REAL} today`).length).toBeGreaterThan(0);
      expect(privacyOfArchives([real]).madeUp).toBeUndefined();
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("judges its pictures by the publisher's rules: one carrying text, or no picture at all, stopped; a plain one, embedded too, named for a person", async () => {
    const chunk = (type: string, data: Buffer) => {
      const length = Buffer.alloc(4);
      length.writeUInt32BE(data.length);
      return Buffer.concat([length, Buffer.from(type, "latin1"), data, Buffer.alloc(4)]);
    };
    const png = (...extra: Buffer[]) => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", Buffer.alloc(13)), ...extra, chunk("IDAT", Buffer.from([1, 2, 3])), chunk("IEND", Buffer.alloc(0))]);
    const tagged = png(chunk("tEXt", Buffer.from("Author\0made-up", "latin1")));
    const copy = copyOfDemo("pictures");
    const assets = join(copy, "assets");
    mkdirSync(assets, { recursive: true });
    writeFileSync(join(assets, "shot-1a2b.png"), png());
    writeFileSync(join(assets, "tagged-1a2b.png"), tagged);
    writeFileSync(join(assets, "fake-1a2b.png"), "not a picture\n");
    writeFileSync(join(assets, "app-1a2b.js"), `const a = "data:image/png;base64,${png().toString("base64")}";\nconst b = "data:image/png;base64,${tagged.toString("base64")}";\n`);
    const pictures: DemoPicture[] = [];
    const problems = await checkDemo(copy, clean, undefined, pictures);
    expect(problems.sort()).toEqual([
      "assets/app-1a2b.js:2:12: a picture carrying more than its pixels (text, EXIF, XMP, a profile or credentials), which can say where and by whom it was made: strip it, in a picture embedded as a data: address",
      "assets/fake-1a2b.png: a file that is neither text nor a PNG, JPEG or WebP picture, so the scan cannot read it",
      "assets/tagged-1a2b.png: a picture carrying more than its pixels (text, EXIF, XMP, a profile or credentials), which can say where and by whom it was made: strip it",
    ]);
    expect(pictures.map((picture) => picture.name)).toEqual(["assets/app-1a2b.js@1:12", "assets/shot-1a2b.png"]);
    expect(pictures[0]!.decoded?.bytes.equals(png())).toBe(true);
    expect(picturesLine(pictures)).toBe("2 pictures not read, for a person to look at: assets/app-1a2b.js@1:12, assets/shot-1a2b.png (one named <file>@<line>:<column> is embedded there as a data: address).");
    // A folder of many (a made-up library's small pictures) is named once, with how many it holds.
    const many: DemoPicture[] = [...Array.from({ length: 21 }, (_, slot) => ({ name: `api/m/pond/thumb/${slot}` })), { name: "assets/shot-1a2b.png" }];
    expect(picturesLine(many)).toBe("22 pictures not read, for a person to look at: api/m/pond/thumb/* (21), assets/shot-1a2b.png.");
  });

  it("stops an IP address in a picture embedded in compiled code, though it passes over the same digits in the code itself", async () => {
    const copy = copyOfDemo("embedded-digits");
    const assets = join(copy, "assets");
    mkdirSync(assets, { recursive: true });
    const address = ["45.76", "12.201"].join(".");
    const svg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg"><title>served from ${address}</title></svg>`).toString("base64");
    writeFileSync(join(assets, "app-9c9c.css"), `/* ${address} */\n.a { background: url(data:image/svg+xml;base64,${svg}); }\n`);
    const problems = await checkDemo(copy, clean);
    expect(problems.filter((problem) => problem.startsWith("assets/app-9c9c.css:"))).toEqual([expect.stringMatching(/^assets\/app-9c9c\.css:2:\d+: an IP address, in a picture embedded as a data: address$/)]);
  });

  it("scans with every archive named, a term only the second holds stopped though the first is read too", async () => {
    const [first, second] = [join(scratch, "archive-one"), join(scratch, "archive-two")];
    mkdirSync(first, { recursive: true });
    mkdirSync(dirname(termsFile(second)), { recursive: true });
    writeFileSync(termsFile(second), JSON.stringify({ terms: ["Quillmarsh"] }));
    const copy = copyOfDemo("second-archive");
    const planted = answerFile("GET /api/m/garden/visitors/2");
    writeFileSync(join(copy, DEMO_DATA, planted), JSON.stringify({ status: 200, body: { place: "Quillmarsh" } }));
    const problems = await checkDemo(copy, privacyOfArchives([first, second]));
    expect(problems.some((problem) => problem.startsWith(`${DEMO_DATA.slice(1)}/${planted}`))).toBe(true);
    expect(await checkDemo(copy, privacyOfArchives([first]))).toEqual([]);
  });

  it("stops a name the private dictionary holds wherever it is", async () => {
    const copy = copyOfDemo("planted");
    writeFileSync(join(copy, DEMO_DATA, answerFile("GET /api/m/garden/visitors/1")), JSON.stringify({ status: 200, body: { name: PLAYS_REAL } }));
    // And in a copied database (a made-up garden's, its visitors made up): someone's name.
    const db = join(scratch, "garden.sqlite");
    const garden = new DatabaseSync(db);
    garden.exec("CREATE TABLE visitor (id INTEGER PRIMARY KEY, name TEXT)");
    for (const name of ["Dana Lee", "Kit Ng"]) garden.prepare("INSERT INTO visitor (name) VALUES (?)").run(name);
    garden.prepare("UPDATE visitor SET name = ? WHERE id = (SELECT min(id) FROM visitor)").run(PLAYS_REAL);
    garden.close();
    mkdirSync(join(copy, DEMO_DATA, "db", "modules", "garden"), { recursive: true });
    writeFileSync(join(copy, DEMO_DATA, databaseFile("modules/garden/garden.sqlite")), gzipSync(readFileSync(db)));
    const dictionary = { ...emptyDictionary(), person_names: [PLAYS_REAL] };
    const problems = await checkDemo(copy, { scanner: new PrivacyScanner(dictionary), archives: [] });
    expect(problems.some((p) => p.startsWith(`${DEMO_DATA.slice(1)}/answers/`) && p.endsWith("a real person's name"))).toBe(true);
    expect(problems.some((p) => p.includes("garden.sqlite.gz (table visitor)") && p.endsWith("a real person's name"))).toBe(true);
    // Without the dictionary the same name is a name like any other.
    expect(await checkDemo(copy, clean)).toEqual([]);
  });

  it("stops a real-looking email, a file a demo is not made of, and a file the archive's folder holds", async () => {
    const copy = copyOfDemo("strays");
    writeFileSync(join(copy, DEMO_DATA, answerFile("GET /api/settings")), JSON.stringify({ status: 200, body: { owner: ["ada.sample", "post.zz"].join("@") } }));
    writeFileSync(join(copy, "core.sqlite"), "");
    writeFileSync(join(copy, "server.log"), "");
    const archive = join(scratch, "an-archive");
    mkdirSync(join(archive, "platform-exports"), { recursive: true });
    copyFileSync(join(out, "_headers"), join(archive, "platform-exports", "renamed.bin"));
    const problems = await checkDemo(copy, { ...clean, archives: [archive] });
    expect(problems.filter((p) => p.endsWith("email address"))).toEqual([`${DEMO_DATA.slice(1)}/${answerFile("GET /api/settings")}:1:32: a real-looking email address`]);
    expect(problems).toContain("core.sqlite: not a file a demo is made of");
    expect(problems).toContain("server.log: not a file a demo is made of");
    expect(problems).toContain("_headers: the same bytes as a file in the archive's folder");
  });

  // The deploy of 29 December 2026 was refused on a browser profile's MANIFEST that Chrome replaced during the check.
  it("passes over a file that leaves the archive's folder while it is compared, and still compares the rest", async () => {
    const copy = copyOfDemo("vanishing");
    const archive = join(scratch, "an-archive-in-use");
    const profile = join(archive, "export-browser", "profile");
    mkdirSync(profile, { recursive: true });
    vanishing.file = join(profile, "MANIFEST-000142");
    // Each is a size the demo holds, so each is read.
    copyFileSync(join(out, "404.html"), vanishing.file);
    copyFileSync(join(out, "_headers"), join(profile, "kept"));
    const problems = await checkDemo(copy, { ...clean, archives: [archive] });
    expect(existsSync(vanishing.file)).toBe(false);
    expect(problems).toEqual(["_headers: the same bytes as a file in the archive's folder"]);
  });

  it("takes the demo's own files in the archive's folder for none of the archive's: the build checked", async () => {
    const archive = join(scratch, "an-archive-with-builds");
    const inside = copyOfDemo("an-archive-with-builds/elsewhere/build");
    expect(await checkDemo(inside, { ...clean, archives: [archive] })).toEqual([]);
    const outside = copyOfDemo("a-new-preview");
    expect((await checkDemo(outside, { ...clean, archives: [archive] })).sort()).toEqual(
      ["_headers", "_redirects", "404.html", `${DEMO_DATA.slice(1)}/answers.json`].map((path) => `${path}: the same bytes as a file in the archive's folder`).sort(),
    );
    rmSync(inside, { recursive: true, force: true });
    expect(await checkDemo(outside, { ...clean, archives: [archive] })).toEqual([]);
  });

  it("takes a real build's made-up files for the demo's own, but what its module's real data reaches in it for the archive's", async () => {
    const archive = join(scratch, "an-archive-with-real-builds");
    const at = (name: string) => join(DEMO_DATA.slice(1), databaseFile(name));
    // A question as a module declares it (the archive's server's), filed at its address on the demo's site.
    const question = (path: string) => answerKey("GET", new URL(demoAddress(path), "http://demo.invalid"));
    // A made-up garden whose real beds a build may hold, handed on through its harvest to an orchard, which lists the
    // trees it reaches (those the garden fed) in its trees answer; the shed's database, made-up data in every build.
    const TREES = "/life-archive/api/m/orchard/trees";
    const harvest = { key: "life-archive/GardenHarvest" } as const;
    const record = async () => {};
    const modules: DemoModule[] = [
      { id: "garden", definition: { demo: { record, real: { store: "garden.sqlite", reaches: { questions: ["/life-archive/api/m/garden"], calendar: true }, services: [harvest] } } } },
      {
        id: "orchard",
        definition: {
          demo: {
            record,
            dependsOn: [{ service: harvest, questions: [TREES], listed: { under: TREES, answer: TREES, paths: (recorded) => ((recorded as { body?: { trees?: Array<{ id: string; fed: unknown }> } } | null)?.body?.trees ?? []).filter((tree) => tree.fed !== null).flatMap((tree) => [`${TREES}/${tree.id}`, `${TREES}/${tree.id}/rings`]) } }],
          },
        },
      },
    ];
    const settings = question("/life-archive/api/settings");
    const trees = question(TREES);
    const reached = [question("/life-archive/api/m/garden"), trees, question("/life-archive/api/calendar/days?from=2026-03-09&to=2026-03-16")];
    // A made-up tree, the same in any build, and a tree the garden fed, the real build's own.
    const plain = "made-up tree 1";
    const fed = "fed-tree-2026-03-14";
    const madeUp = [question(`${TREES}/${encodeURIComponent(plain)}`), question(`${TREES}/${encodeURIComponent(plain)}/rings`)];
    const fedOwn = question(`${TREES}/${fed}`);
    // Every tree's rings with nothing to show answer alike, a fed tree's in a real build too: the made-up data's bytes.
    const fedRings = question(`${TREES}/${fed}/rings`);
    const noRings = JSON.stringify({ status: 409, body: { error: "stand-in for: no rings counted" } });
    const writeMadeUp = (copy: string) => {
      writeFileSync(join(copy, DEMO_DATA, answerFile(madeUp[0]!)), JSON.stringify({ status: 200, body: { id: plain, said: "stand-in for a made-up tree" } }));
      writeFileSync(join(copy, DEMO_DATA, answerFile(madeUp[1]!)), noRings);
    };
    const shed = join(scratch, "shed.sqlite");
    const shedDb = new DatabaseSync(shed);
    shedDb.prepare("CREATE TABLE tool (name TEXT)").run();
    shedDb.prepare("INSERT INTO tool VALUES (?)").run("stand-in for a made-up tool");
    shedDb.close();
    const withShed = (copy: string) => {
      mkdirSync(join(copy, DEMO_DATA, "db", "modules", "shed"), { recursive: true });
      writeFileSync(join(copy, at("modules/shed/shed.sqlite")), gzipSync(readFileSync(shed)));
      copyFileSync(join(out, DEMO_DATA, answerFile(settings)), join(copy, DEMO_DATA, answerFile(settings)));
      writeMadeUp(copy);
    };
    const build = (name: string, mark: object) => {
      const copy = copyOfDemo(name);
      withShed(copy);
      const calendar = join(scratch, `${name.replaceAll("/", "-")}-calendar.sqlite`);
      const db = new DatabaseSync(calendar);
      db.prepare("CREATE TABLE event (title TEXT)").run();
      db.prepare("INSERT INTO event VALUES (?)").run(`stand-in for a bed of ${name}`);
      db.close();
      writeFileSync(join(copy, at("calendar.sqlite")), gzipSync(readFileSync(calendar)));
      writeFileSync(join(copy, DEMO_DATA, "real-data.json"), JSON.stringify({ notice: "real", ...mark, builtAt: "2026-03-15T08:00:00Z" }));
      writeFileSync(join(copy, DEMO_DATA, "answers.json"), JSON.stringify([settings, ...reached, ...madeUp, fedOwn, fedRings]));
      for (const key of [...reached, fedOwn]) writeFileSync(join(copy, DEMO_DATA, answerFile(key)), JSON.stringify({ status: 200, body: { said: `stand-in for ${key} with the real beds of ${name}` } }));
      writeFileSync(join(copy, DEMO_DATA, answerFile(fedRings)), noRings);
      const listed = [{ id: plain, fed: null }, { id: fed, fed: { bed: `stand-in for a bed of ${name}` } }];
      writeFileSync(join(copy, DEMO_DATA, answerFile(trees)), JSON.stringify({ status: 200, body: { trees: listed, said: name } }));
      return copy;
    };
    const real = build("an-archive-with-real-builds/demo-builds/real-garden-2026-03-15", { real: { garden: "2026-03-15" } });
    build("an-archive-with-real-builds/demo-builds/workspace", { workspace: ["rail"] });
    const checked = copyOfDemo("a-build-beside-real-ones");
    withShed(checked);
    const check = () => checkDemo(checked, { ...clean, archives: [archive] }, async () => modules);
    // The made-up databases and answers both builds hold, byte for byte, are the made-up data's: a made-up tree's page and
    // rings too, though a fed tree's rings in the real build are the same bytes.
    expect(await check()).toEqual([]);
    const leaked = [at("calendar.sqlite"), join(DEMO_DATA.slice(1), answerFile(trees)), join(DEMO_DATA.slice(1), answerFile(fedOwn))];
    for (const file of leaked) copyFileSync(join(real, file), join(checked, file));
    expect((await check()).sort()).toEqual(leaked.map((file) => `${file}: the same bytes as a file in the archive's folder`).sort());
    // A build whose mark names a module that declares no real data here: every file of it is the archive's, the same
    // bytes as the checked build's own pages' too.
    for (const file of leaked) rmSync(join(checked, file));
    build("an-archive-with-real-builds/demo-builds/real-gone-2026-03-15", { real: { gone: "2026-03-15" } });
    expect(await check()).toContain("_headers: the same bytes as a file in the archive's folder");
  });

  it("stops while a build with real data is running, or has left its working folder in the archive's folder", async () => {
    const archive = join(scratch, "an-archive-with-scratch-folders");
    const gone = spawnSync(process.execPath, ["-e", ""]).pid!;
    const left = join(archive, "demo-builds", `.scratch-${gone}-a1b2c3`);
    const running = join(archive, "demo-builds", `.scratch-${process.pid}-d4e5f6`);
    for (const folder of [left, running]) mkdirSync(join(folder, "made-up"), { recursive: true });
    const checked = copyOfDemo("a-build-beside-scratch-folders");
    expect((await checkDemo(checked, { ...clean, archives: [archive] })).sort()).toEqual([
      `${left}: the working folder of a build with real data, left by one that did not finish: remove it, or build with real data again, which removes it`,
      `${running}: process ${process.pid} looks like it is still building with real data (if it is not a demo build, remove ${running}): check again once it is done`,
    ].sort());
    for (const folder of [left, running]) rmSync(folder, { recursive: true, force: true });
    expect(await checkDemo(checked, { ...clean, archives: [archive] })).toEqual([]);
  });
});
