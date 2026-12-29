// The site host's exports on the Mac's side (../cuaExports/round.ts with the site host's side, host.ts): a shadow
// export taken beside the archive and only dry-run, never imported; a platform the site host does not make left alone;
// and the gate's list of rounds read. A made-up host and a scratch archive, never the site host or the archive.

import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { copyFile, mkdtemp, readdir, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { afterEach, beforeEach, describe, expect, it } from "@effect/vitest";
import { Effect, Layer } from "effect";
import { ARCHIVE_COMMAND, archiveCommandsLayer, Notifier, RunFailed } from "life-archive/sdk/server.ts";
import { writeInstagramZip } from "../../fixtures/instagram-dyi.ts";
import { openArchive } from "../../server/db.ts";
import { type ExportEvent, type Hosting } from "../cuaExports/plan.ts";
import { RoundHost, exportRound, type ExportSide, readState, SHARED, writeState } from "../cuaExports/round.ts";
import { MAC_STATE } from "../macExports/host.ts";
import { parseRuns } from "./host.ts";

const NOW = Date.parse("2026-11-27T12:00:00+11:00");
const ZIP = "instagram-quinn_madeup-2026-11-27-1.zip";
const STATE = join("platform-exports", ".site-host-exports.json");

let dataDir: string;
let downloads: string;
beforeEach(async () => {
  dataDir = await mkdtemp(join(tmpdir(), "site-host-exports-data-"));
  downloads = await mkdtemp(join(tmpdir(), "site-host-exports-downloads-"));
});
afterEach(async () => {
  await rm(dataDir, { recursive: true, force: true });
  await rm(downloads, { recursive: true, force: true });
});

/** The site host's round folder in memory, its locked downloads a folder here; each round it is asked to start counted in `started`. */
function madeUpHost(folder: Map<string, string>, started: string[] = []) {
  return Layer.succeed(RoundHost, {
    folder: "the site host's round folder",
    read: (name: string) => Effect.succeed(folder.get(name) ?? null),
    write: (name: string, text: string) => Effect.sync(() => void folder.set(name, text)),
    copyOut: (name: string, to: string) => Effect.tryPromise({ try: () => copyFile(join(downloads, name), to), catch: (error) => new RunFailed({ message: (error as Error).message }) }),
    removeDownload: (name: string) => Effect.promise(() => rm(join(downloads, name))),
    runs: Effect.succeed([]),
    startRound: Effect.sync(() => {
      started.push(JSON.parse(folder.get(SHARED.plan) ?? "{}").round);
      return "la-round-round-0123456789ab";
    }),
  });
}

const notesInto = (notes: Map<string, string>) => Layer.succeed(Notifier, { note: (id: string, text: string) => Effect.sync(() => void notes.set(id, text)) });
const lines = (...events: object[]) => events.map((event) => JSON.stringify(event)).join("\n") + "\n";
const SHADOWING: Hosting = { hosts: { instagram: "mac", facebook: "mac", messenger: "mac", discord: "mac" }, shadow: ["instagram"] };

/** The site host's side as the command makes it, with `hosting`, and the owning host's (this Mac's) events those given. */
const side = (hosting: Hosting, macEvents: ExportEvent[] = []): ExportSide => ({
  host: "site-host",
  stateFile: STATE,
  hosting,
  ownerEvents: Effect.succeed(macEvents),
  place: { name: "the site host", screen: "in the made-up view", status: "made-up status", nudge: "made-up nudge", silent: "made-up silence" },
});

describe("the site host's exports", () => {
  it.live("take a shadow's download beside the archive, dry-run its import, import nothing, and keep it apart from the Mac's state", () =>
    Effect.gen(function* () {
      openArchive(join(dataDir, "modules", "friend-map", "archive.sqlite")).close();
      yield* Effect.promise(() => promisify(execFile)(process.execPath, ["--no-warnings", ARCHIVE_COMMAND, "enable", "instagram-dyi", "--data", dataDir]));
      yield* Effect.promise(() => writeInstagramZip(join(downloads, ZIP)));
      const bytes = (yield* Effect.promise(() => stat(join(downloads, ZIP)))).size;
      const sha256 = createHash("sha256").update(yield* Effect.promise(() => readFile(join(downloads, ZIP)))).digest("hex");
      const mac: ExportEvent[] = [{ id: "mac-requested-0001", at: "2026-11-25T19:10:00Z", kind: "requested", platform: "instagram", from: "2026-11-19", to: "2026-11-25" }];
      const folder = new Map<string, string>([[SHARED.events, lines(
        { id: "site-requested-001", at: "2026-11-25T20:00:00Z", kind: "requested", platform: "instagram", from: "2026-11-19", to: "2026-11-25" },
        { id: "site-download-0001", at: "2026-11-27T00:30:00Z", kind: "downloaded", platform: "instagram", files: [{ name: ZIP, bytes, sha256 }] },
        { id: "site-round-000001", at: "2026-11-27T00:40:00Z", kind: "round" },
      )]]);
      const notes = new Map<string, string>();
      const result = yield* exportRound({ dataDir, now: NOW, side: side(SHADOWING, mac) }).pipe(Effect.provide(Layer.mergeAll(madeUpHost(folder), archiveCommandsLayer(dataDir), notesInto(notes))));

      const shadow = join(dataDir, "platform-exports", ".shadow", "site-host", "instagram", "2026-11-27");
      expect(yield* Effect.promise(() => readdir(shadow))).toContain(ZIP);
      expect(existsSync(join(dataDir, "platform-exports", "instagram"))).toBe(false);
      expect(existsSync(join(downloads, ZIP))).toBe(false);
      expect(result.imported).toEqual([expect.objectContaining({ platform: "instagram", ok: true, folder: "platform-exports/.shadow/site-host/instagram/2026-11-27", detail: expect.stringMatching(/^shadow, not imported; a dry run of its import: Messages: [1-9]\d* new/) })]);
      // Nothing was imported, and no backup taken for an import that did not happen.
      expect(existsSync(join(dataDir, "backups"))).toBe(false);
      expect(notes.get("site-host-exports-site-download-0001")).toMatch(/^\[life-archive exports, automated\] Instagram messages: the shadow export the site host downloaded is in platform-exports\/\.shadow\/site-host\/instagram\/2026-11-27 in the archive's folder, not imported: a dry run of its import: Messages: \d+ new/);
      // The site host's own state, apart from the Mac's; and its plan: nothing more for the shadow, nothing of the Mac's platforms.
      expect((yield* Effect.promise(() => readState(dataDir, STATE))).seen).toEqual(["site-requested-001", "site-download-0001", "site-round-000001"]);
      expect((yield* Effect.promise(() => readState(dataDir, MAC_STATE))).seen).toEqual([]);
      expect(JSON.parse(folder.get(SHARED.plan)!).tasks).toEqual([]);
    }),
  );

  it.live("plan nothing while the settings give the site host no platform, and say the host's own words for a stop", () =>
    Effect.gen(function* () {
      const folder = new Map<string, string>([[SHARED.events, lines({ id: "site-stop-000001", at: "2026-11-27T00:10:00Z", kind: "needs-user", platform: "instagram", stop: "sign-in", detail: "Log into Instagram" })]]);
      const notes = new Map<string, string>();
      openArchive(join(dataDir, "modules", "friend-map", "archive.sqlite")).close();
      const hosts: Hosting = { hosts: { instagram: "mac", facebook: "mac", messenger: "mac", discord: "mac" }, shadow: [] };
      yield* exportRound({ dataDir, now: NOW, side: side(hosts) }).pipe(Effect.provide(Layer.mergeAll(madeUpHost(folder), archiveCommandsLayer(dataDir), notesInto(notes))));
      expect(JSON.parse(folder.get(SHARED.plan)!).tasks).toEqual([]);
      expect(notes.get("site-host-exports-site-stop-000001")).toMatch(/the export round on the site host stopped for the captain: it needs to be signed in\. The captain does it in the made-up view, .*`made-up nudge`/);
    }),
  );

  it.live("plan their own platforms as ever when the owning host's events cannot be read, and shadow nothing that run", () =>
    Effect.gen(function* () {
      const folder = new Map<string, string>([[SHARED.events, ""]]);
      const notes = new Map<string, string>();
      const logged: string[] = [];
      openArchive(join(dataDir, "modules", "friend-map", "archive.sqlite")).close();
      const hosts: Hosting = { hosts: { instagram: "site-host", facebook: "mac", messenger: "mac", discord: "mac" }, shadow: ["facebook"] };
      const hung: ExportSide = { ...side(hosts), ownerEvents: Effect.fail(new RunFailed({ message: "the made-up round folder could not be read" })) };
      const result = yield* exportRound({ dataDir, now: NOW, side: hung, log: (line) => logged.push(line) }).pipe(Effect.provide(Layer.mergeAll(madeUpHost(folder), archiveCommandsLayer(dataDir), notesInto(notes))));
      expect(result.plan.tasks.map((task) => task.platform)).toEqual(["instagram"]);
      expect(JSON.parse(folder.get(SHARED.plan)!).tasks.map((task: { platform: string }) => task.platform)).toEqual(["instagram"]);
      expect(logged).toContain("no shadow this run: the owning hosts' events could not be read: the made-up round folder could not be read");
    }),
  );

  it.live("start no daily round on a day their plan has nothing to do, and wait on no round they were not given", () =>
    Effect.gen(function* () {
      openArchive(join(dataDir, "modules", "friend-map", "archive.sqlite")).close();
      yield* Effect.promise(() => writeState(dataDir, { schedule: { at: "06:00", enabled: true, model: "gpt-sample" }, seen: [], imports: [], rounds: [] }, STATE));
      const run = (hosts: Hosting) =>
        Effect.gen(function* () {
          const folder = new Map<string, string>([[SHARED.events, ""], [SHARED.playbook, "made-up playbook"], [SHARED.settings, "{}"]]);
          const notes = new Map<string, string>();
          const logged: string[] = [];
          const started: string[] = [];
          const result = yield* exportRound({ dataDir, now: NOW, side: side(hosts), log: (line) => logged.push(line) }).pipe(Effect.provide(Layer.mergeAll(madeUpHost(folder, started), archiveCommandsLayer(dataDir), notesInto(notes))));
          return { result, notes, logged, started, plan: JSON.parse(folder.get(SHARED.plan)!) };
        });

      const idle = yield* run({ hosts: { instagram: "mac", facebook: "mac", messenger: "mac", discord: "mac" }, shadow: [] });
      expect(idle.started).toEqual([]);
      expect(idle.result.started).toBeNull();
      expect(idle.plan).not.toHaveProperty("round");
      expect(idle.logged).toContain("the day's round is due, but its plan has nothing to do: no round today");
      expect([...idle.notes.keys()]).toEqual([]);
      expect((yield* Effect.promise(() => readState(dataDir, STATE))).rounds).toEqual([]);

      const busy = yield* run({ hosts: { instagram: "site-host", facebook: "mac", messenger: "mac", discord: "mac" }, shadow: [] });
      expect(busy.plan.tasks.map((task: { platform: string }) => task.platform)).toEqual(["instagram"]);
      expect(busy.started).toEqual([busy.plan.round]);
      expect(busy.result.started).toEqual(expect.objectContaining({ why: "daily", round: busy.plan.round }));
    }),
  );

  it("reads the gate's list of rounds: running, ended well, or failed", () => {
    expect(parseRuns("la-round-round-0123456789ab running 0 2026-11-27T00:00:00Z\nla-round-round-ba9876543210 exited 0 2026-11-26T00:00:00Z\nla-round-round-aaaaaaaaaaaa exited 1 2026-11-25T00:00:00Z\nnoise\n")).toEqual([
      { id: "la-round-round-0123456789ab", alive: true, failed: false },
      { id: "la-round-round-ba9876543210", alive: false, failed: false },
      { id: "la-round-round-aaaaaaaaaaaa", alive: false, failed: true },
    ]);
  });
});
