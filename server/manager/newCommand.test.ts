// `npm run modules -- new <id>`, run for real from end to end (new.ts, cli.ts), in a copy of the core of this checkout
// (tools/checks/coreAlone.ts's copyCore: a checkout of its own, the template among its core, with an empty modules/),
// on made-up archives' folders: the module it makes passes the manager's check, loads, writes its made-up data into a
// testing folder, puts its rows on the calendar, answers in its table and passes its own test, there, and no file of it
// holds the template's id; and each refusal says why in a line, with nothing written. Nothing of this checkout's own
// modules or settings is touched.

import { spawnSync, type SpawnSyncReturns } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { copyCore } from "../../tools/checks/coreAlone.ts";
import { TEMPLATE_ID, templateFiles } from "./new.ts";

let copy: string;
let work: string;

/** The environment every process here runs with: a made-up archive's folder, an address nothing answers at, and the caller's PATH for git and nothing else of this process's. */
const envFor = (folder: string) => ({ LIFE_ARCHIVE_DATA: folder, LIFE_ARCHIVE_URL: "http://127.0.0.1:1", LIFE_ARCHIVE_NO_ENV_FILE: "1", PATH: process.env.PATH ?? "", HOME: work });

/** `args` run with this Node in the copy, on the archive in `folder`. */
const node = (folder: string, args: string[], timeout = 120_000): SpawnSyncReturns<string> =>
  spawnSync(process.execPath, ["--no-warnings", ...args], { cwd: copy, encoding: "utf8", input: "", timeout, env: envFor(folder) });

/** The module manager's command in the copy. */
const run = (folder: string, ...args: string[]) => node(folder, [join(copy, "server/manager/cli.ts"), ...args]);

/** A made-up archive's folder with no settings yet. */
function archive(name: string): string {
  const folder = join(work, name);
  mkdirSync(folder);
  writeFileSync(join(folder, "settings.json"), "{}\n");
  return folder;
}

/** What the copy's loader makes of its modules, and how many rows module `id`'s table answers over the testing folder `data`'s calendar. */
function loadedAndTable(folder: string, id: string, data: string): { on: string[]; broken: unknown[]; total: number } {
  const code = `
    const { loadModules } = await import(${JSON.stringify(join(copy, "server/modules/loader.ts"))});
    const { openReads, closeReads } = await import(${JSON.stringify(join(copy, "server/viewer/connection.ts"))});
    const { rowsOf, tabOf } = await import(${JSON.stringify(join(copy, "server/viewer/tabs.ts"))});
    const { NO_FILTERS } = await import(${JSON.stringify(join(copy, "viewer/wire.ts"))});
    const modules = await loadModules({ all: true });
    const module = modules.on.find((m) => m.id === ${JSON.stringify(id)});
    const reads = openReads(${JSON.stringify(join(data, "calendar.sqlite"))});
    const answer = rowsOf(reads, tabOf(module.definition.tabs, ${JSON.stringify(id)}), NO_FILTERS, { offset: 0, limit: 10, sort: "when", direction: "desc", after: null });
    closeReads(reads);
    console.log(JSON.stringify({ on: modules.on.map((m) => m.id), broken: modules.broken, total: answer.total }));`;
  const ran = node(folder, ["--input-type=module", "-e", code]);
  expect(ran.stderr).toBe("");
  return JSON.parse(ran.stdout) as { on: string[]; broken: unknown[]; total: number };
}

beforeAll(() => {
  copy = copyCore();
  work = mkdtempSync(join(tmpdir(), "life-archive-module-new-command-"));
}, 180_000);

afterAll(() => {
  for (const folder of [copy, work]) if (folder) rmSync(folder, { recursive: true, force: true });
});

describe("npm run modules -- new", () => {
  it("makes a module that passes the check, loads, shows its made-up data on the calendar and in its table, and passes its own test, with no trace of the template", () => {
    const folder = archive("made");
    const made = run(folder, "new", "bird-log");
    expect(made.stderr).toBe("");
    expect(made.status).toBe(0);
    expect(made.stdout).toMatch(/^Made Bird log \(bird-log\) in modules\/bird-log\/, from the template in templates\/module\/:$/m);
    expect(made.stdout).toMatch(/^ {2}server\/entries\.ts +its database/m);
    const module = join(copy, "modules", "bird-log");
    const traces = templateFiles(module).filter((path) => new RegExp(TEMPLATE_ID, "i").test(path) || new RegExp(TEMPLATE_ID, "i").test(readFileSync(join(module, path), "utf8")));
    expect(traces).toEqual([]);
    // Nothing in the archive's folder: no switch.
    expect(readdirSync(folder)).toEqual(["settings.json"]);
    expect(readFileSync(join(folder, "settings.json"), "utf8")).toBe("{}\n");

    const checked = run(folder, "check", "bird-log");
    expect(checked.stdout).toMatch(/^ {2}says it runs here {2}yes: /m);
    expect(checked.stdout).toMatch(/^ {2}compiles here {6}yes: /m);
    expect(checked.status).toBe(0);

    const data = join(work, "testing");
    const testing = node(folder, [join(copy, "server/fixtures/testing-data.ts"), data]);
    expect(testing.stderr).not.toMatch(/broken/);
    expect(testing.stdout).toMatch(/^With Bird log's made-up entries\.$/m);
    expect(testing.status).toBe(0);
    const calendar = new DatabaseSync(`file:${join(data, "calendar.sqlite")}?immutable=1`, { readOnly: true });
    try {
      expect(calendar.prepare("SELECT kind, count(*) AS rows FROM event WHERE module = 'bird-log' GROUP BY kind").all()).toEqual([{ kind: "bird_log_entry", rows: 3 }]);
    } finally {
      calendar.close();
    }
    expect(loadedAndTable(folder, "bird-log", data)).toEqual({ on: ["bird-log"], broken: [], total: 3 });

    const own = spawnSync(join(copy, "node_modules", ".bin", "vitest"), ["run", "modules/bird-log"], { cwd: copy, encoding: "utf8", timeout: 120_000, env: { ...envFor(folder), NO_COLOR: "1" } });
    expect(own.stdout).toMatch(/Tests +2 passed \(2\)/);
    expect(own.status).toBe(0);
  }, 300_000);

  it("refuses an id it cannot take, in a line, with nothing written", () => {
    const folder = archive("refused");
    mkdirSync(join(copy, "modules", "moss"));
    const before = readdirSync(join(copy, "modules")).toSorted();
    for (const [id, words] of [
      ["Moss", "is no module's id"],
      ["pages", "is a key of the archive's own settings"],
      ["check", "is one of the module manager's own words"],
      ["moss", "A module moss is in this checkout already"],
    ] as const) {
      const ran = run(folder, "new", id);
      expect(ran.stderr).toContain(words);
      expect(ran.stderr.trimEnd().split("\n")).toHaveLength(1);
      expect(ran.stdout).toBe("");
      expect(ran.status).toBe(1);
    }
    for (const [args, words] of [[["new"], "new takes one module's id."], [["new", "a", "b"], "new takes one module's id."], [["new", "tide-log", "--soon"], "new takes no --soon."], [["new", "tide-log", "--name"], "--name needs the words."]] as const) {
      const ran = run(folder, ...args);
      expect(ran.stderr).toContain(`${words}\nnpm run modules -- list`);
      expect(ran.status).toBe(1);
    }
    expect(readdirSync(join(copy, "modules")).toSorted()).toEqual(before);
    expect(readdirSync(folder).toSorted()).toEqual(["settings.json"]);
  }, 120_000);
});
