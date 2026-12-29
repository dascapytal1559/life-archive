// The public demo as npm run deploy:demo builds it (tools/demo/deploy.ts) from the modules this repository ships, on
// made-up data alone, beside a made-up archive that has an override asking for its real rituals and a snapshot told apart
// from the made-up store (its habit events taken out): it holds every module, none labelled, is kept at its domain alone,
// and neither takes the override's data nor carries the real-data mark. Its refusals before the build are the core's
// (tools/demo/deploy.test.ts), and every module's pages in it shipped/tools/demo/everyModule.test.ts's.

import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { Effect } from "effect";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { answerFile, answerKey, DEMO_DATA } from "../../../sdk/demo.ts";
import { demoAddress } from "../../../tools/demo/address.ts";
import { moduleApi } from "../../../sdk/wire.ts";
import { buildPublicDemo } from "../../../tools/demo/deploy.ts";
import { demoModuleIds } from "../../../tools/demo/record.ts";
import { oneAddressWorker, WORKER_FILE } from "../../../tools/demo/oneAddress.ts";
import { OVERRIDE_FILE } from "../../../tools/demo/override.ts";
import { realDataOf } from "../../../tools/demo/realData.ts";
import { demoModules, realOf, takeSnapshot, today, writeMadeUp } from "../../../tools/demo/snapshot.ts";

type RitualsAnswer = { state: "ok"; view: { events: unknown[] } } | { state: "unset" | "failed"; reason: string };

let scratch: string;
let out: string;
let problems: readonly string[];
const said: string[] = [];

/** The recorded answer to the question at `path`, as the archive's server is asked it: the demo keeps it at its address on the demo's site. */
const answer = <T>(out: string, path: string): { status: number; body: T } =>
  JSON.parse(readFileSync(join(out, DEMO_DATA, answerFile(answerKey("GET", new URL(demoAddress(path), "http://demo.invalid")))), "utf8"));

beforeAll(async () => {
  scratch = mkdtempSync(join(tmpdir(), "life-archive-demo-deploy-"));
  const archive = join(scratch, "archive");
  await writeMadeUp("rituals", archive);
  // The override asks for the real rituals, and today's snapshot is there to take, told apart by its empty habit events.
  writeFileSync(join(archive, OVERRIDE_FILE), JSON.stringify({ real: { rituals: "today" } }));
  const db = new DatabaseSync(await takeSnapshot(archive, "rituals", realOf("rituals", await demoModules()).store, today()));
  db.exec("DELETE FROM habit_events");
  db.close();
  // This Mac's archive is the made-up one with the override, so a deploy build that read it would take its rituals.
  vi.stubEnv("LIFE_ARCHIVE_DATA", archive);
  out = join(scratch, "dist-life-archive-demo");
  problems = await Effect.runPromise(buildPublicDemo({ out, log: (line) => said.push(line), archives: [archive] }));
}, 600_000);

afterAll(() => {
  vi.unstubAllEnvs();
  rmSync(scratch, { recursive: true, force: true });
});

// The public demo is of the repository as shipped, every module it ships in it.
describe("the public demo", () => {
  it("holds every module this repository ships, ready or not, none labelled, and a visitor first finds every one on", () => {
    const modules = answer<{ modules: Record<string, boolean> }>(out, "/api/settings").body.modules;
    expect(said.filter((line) => /in progress/i.test(line))).toEqual([]);
    // Every module on is every module the demo holds, on in the settings it recorded (viewer/demo/switches.ts's onNow).
    expect(demoModuleIds().filter((id) => modules[id] !== true)).toEqual([]);
  });

  it("is kept at its domain: its pages.dev addresses sent there by its _worker.js", () => {
    expect(readFileSync(join(out, WORKER_FILE), "utf8")).toBe(oneAddressWorker({ answer: "send", address: "https://life-archive.dascapytal.com" }));
  });

  it("passes the check, with no real data though the archive's override asks for it", () => {
    expect(problems).toEqual([]);
    expect(realDataOf(out)).toBeNull();
    // Its rituals are the made-up store's, with its habit events, not the snapshot's.
    const rituals = answer<RitualsAnswer>(out, moduleApi("rituals")).body;
    expect(rituals.state).toBe("ok");
    if (rituals.state === "ok") expect(rituals.view.events.length).toBeGreaterThan(0);
  });
});
