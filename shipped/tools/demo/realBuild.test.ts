// A demo built from the modules this repository ships, with every page and a rituals snapshot in place of the made-up
// store (tools/demo/build.ts's --pages all and --real-rituals; snapshot.ts, rituals' `demo.real`), on made-up data
// alone: the "snapshot" here is a made-up store with its habit events taken out, so the build can be told from one over
// the testing data's; and with a made-up owner's workspace (his rail's order, Friend Map's look). Its Journal page has
// its answers, its rituals answers are the snapshot's, its pages are built with the workspace, it carries the mark, and
// the check refuses it, its only finding. Where a build with real data is made and never written is the core's, on a
// made-up module's snapshot (tools/demo/realBuild.test.ts).

import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { Effect } from "effect";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { answerFile, answerKey, databaseFile, DEMO_DATA } from "../../../sdk/demo.ts";
import { demoAddress } from "../../../tools/demo/address.ts";
import { moduleApi } from "../../../sdk/wire.ts";
import { railOrderFile } from "../../../server/viewer/railOrder.ts";
import { buildDemo } from "../../../tools/demo/build.ts";
import { overrideWorkspace, repositoryAspects } from "../../../tools/demo/override.ts";
import { reachOf, REAL_DATA_MARK, realDataOf } from "../../../tools/demo/realData.ts";
import { demoModules, realOf, takeSnapshot, writeMadeUp } from "../../../tools/demo/snapshot.ts";

// The modules' routes and answers as the pages ask them (modules/journal/wire.ts, modules/rituals/wire.ts), as much as
// this test reads: the core never imports a module.
const JOURNAL = moduleApi("journal");
const daysPath = () => `${JOURNAL}/days`;
const dayPath = (day: string) => `${JOURNAL}/days/${day}`;
interface JournalDay {
  day: string;
  sources: Array<{ audio: string | null }>;
}
type RitualsAnswer = { state: "ok"; view: { events: Array<{ habit: string }> } } | { state: "unset" | "failed"; reason: string };

let scratch: string;
let out: string;
let problems: string[];

/** The build's recorded answer to the question at `path`, as the archive's server is asked it: the demo keeps it at its address on the demo's site. */
const answer = <T>(path: string): { status: number; body: T } => JSON.parse(readFileSync(join(out, DEMO_DATA, answerFile(answerKey("GET", new URL(demoAddress(path), "http://demo.invalid")))), "utf8"));

beforeAll(async () => {
  scratch = mkdtempSync(join(tmpdir(), "life-archive-real-build-"));
  const archive = join(scratch, "archive");
  await writeMadeUp("rituals", archive);
  const { store } = realOf("rituals", await demoModules());
  const snapshot = await takeSnapshot(archive, "rituals", store, "2026-03-15");
  const real = { id: "rituals", day: "2026-03-15", snapshot, store };
  // The owner's view settings, as friend map keeps them (its page folder's view-settings.json).
  mkdirSync(join(archive, "modules", "friend-map", "page"), { recursive: true });
  writeFileSync(join(archive, "modules", "friend-map", "page", "view-settings.json"), JSON.stringify({ "web.colour": "#3dff9a", "web.spokes": "14" }));
  // And his rail's order, as the archive keeps its copy.
  writeFileSync(railOrderFile(archive), JSON.stringify({ order: ["fitness", "events", "journal"] }));
  const workspace = await overrideWorkspace(archive, { workspace: ["rail", "friend-map"] }, repositoryAspects(), () => {});
  const db = new DatabaseSync(snapshot);
  db.exec("DELETE FROM habit_events");
  db.close();
  out = join(scratch, "real-build");
  problems = await Effect.runPromise(
    buildDemo({
      out, network: false, keep: false, log: () => {}, archives: [join(scratch, "no-archive")], archive, pages: "all", real: [real],
      workspace,
    }),
  );
}, 300_000);

afterAll(() => rmSync(scratch, { recursive: true, force: true }));

// Every page this repository ships, and the real rituals.
describe("a demo with every page and the real rituals", () => {
  it("switches every page on, the Journal page with every made-up day it lists", () => {
    const settings = answer<{ modules: Record<string, boolean> }>("/api/settings").body;
    for (const id of ["journal", "rituals", "exercise", "health", "inspirations"]) expect(settings.modules[id], id).toBe(true);
    const days = answer<{ days: Array<{ day: string }> }>(daysPath()).body.days;
    expect(days.length).toBeGreaterThan(20);
    for (const { day } of days) expect(answer(dayPath(day)).status, day).toBe(200);
    // The voice journal's recording, a file at its own path, for the page's player.
    const voice = answer<JournalDay>(dayPath(days[0]!.day)).body;
    const recording = `${dayPath(voice.day)}/assets/${voice.sources[0]!.audio!.split("/").map(encodeURIComponent).join("/")}`;
    expect(readFileSync(join(out, decodeURIComponent(demoAddress(recording)).slice(1))).subarray(0, 4).toString()).toBe("RIFF");
  });

  it("answers rituals from the snapshot, not the made-up store", () => {
    const rituals = answer<RitualsAnswer>(moduleApi("rituals")).body;
    expect(rituals.state).toBe("ok");
    // The made-up store times every habit; the snapshot none. The build's server ticks the diary itself from last night's
    // made-up journal while that ritual day is still open (before the 06:00 close), so the diary's are left out.
    if (rituals.state === "ok") expect(rituals.view.events.filter(({ habit }) => habit !== "diary")).toEqual([]);
  });

  it("builds its pages with the owner's workspace: the rail's order, and friend-map's page with his saved view settings", () => {
    const assets = join(out, "assets");
    const code = readdirSync(assets).filter((name) => name.endsWith(".js")).map((name) => readFileSync(join(assets, name), "utf8")).join("\n");
    // As the minifier writes it, the workspace folded into the console's code: its strings in either kind of quotes.
    expect(code.replaceAll("`", '"')).toContain('["fitness","events","journal"]');
    const page = readFileSync(join(out, "pages", "friend-map", "index.html"), "utf8");
    expect(page).toContain('<script type="application/json" id="friend-map-saved-settings">{"web.colour":"#3dff9a","web.spokes":"14"}</script>');
  });

  it("holds every database the real rituals reach, by the names the check compares", async () => {
    for (const name of reachOf(["rituals"], await demoModules())!.databases) expect(existsSync(join(out, DEMO_DATA, databaseFile(name))), name).toBe(true);
  });

  it("carries the mark, and the check refuses it", () => {
    expect(realDataOf(out)).toMatchObject({ real: { rituals: "2026-03-15" }, workspace: ["rail", "friend-map"] });
    // Its only finding: everything else of every page, without the network, passes.
    expect(problems).toEqual([`${REAL_DATA_MARK}: built with real data (the rituals snapshot of 2026-03-15 and the owner's rail, friend-map settings): never publishable`]);
  });
});
