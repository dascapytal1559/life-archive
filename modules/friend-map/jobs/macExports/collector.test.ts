// The Mac's exports on the collector's side (../cuaExports/round.ts with the Mac's side, over host.ts's round folder):
// the plan holds only the platforms the settings give this Mac, a day with nothing to do starts no round, and a day's
// round is started apart (its supervisor a stub here). The command itself is run once, on a made-up `infinitary-axi`. A scratch archive and folders, never the archive.

import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { afterEach, beforeEach, describe, expect, it } from "@effect/vitest";
import { Effect, Layer } from "effect";
import { archiveCommandsLayer, exportBrowser, Notifier } from "life-archive/sdk/server.ts";
import { openArchive } from "../../server/db.ts";
import type { Hosting } from "../cuaExports/plan.ts";
import { exportRound, type ExportSide, readState, SHARED, writeState } from "../cuaExports/round.ts";
import { SITE_HOST_STATE } from "../siteHostExports/host.ts";
import { MAC_STATE, macEvents, macLayer, readRuns, roundFolder, SCRIPT } from "./host.ts";

const NOW = Date.parse("2026-11-30T12:00:00+11:00");

let dataDir: string;
beforeEach(async () => {
  dataDir = await mkdtemp(join(tmpdir(), "mac-exports-collector-"));
  openArchive(join(dataDir, "modules", "friend-map", "archive.sqlite")).close();
});
afterEach(() => rm(dataDir, { recursive: true, force: true }));

const side = (hosting: Hosting): ExportSide => ({
  host: "mac",
  stateFile: MAC_STATE,
  hosting,
  ownerEvents: Effect.succeed([]),
  place: { name: "this Mac's export browser", screen: "in the made-up export browser", status: "made-up status", nudge: "made-up nudge", silent: "made-up silence" },
});

describe("the Mac's exports", () => {
  it.live("plan only this Mac's platforms, start no round on a day with nothing to do, and start the day's round apart when there is", () =>
    Effect.gen(function* () {
      yield* Effect.promise(() => writeState(dataDir, { schedule: { at: "06:00", enabled: true, model: "made-up-model" }, seen: [], imports: [], rounds: [] }, MAC_STATE));
      yield* Effect.promise(async () => {
        await mkdir(roundFolder(dataDir), { recursive: true });
        await writeFile(join(roundFolder(dataDir), SHARED.playbook), "made-up playbook");
        await writeFile(join(roundFolder(dataDir), SHARED.settings), "{}");
      });
      const started: string[] = [];
      const run = (hosting: Hosting) =>
        Effect.gen(function* () {
          const logged: string[] = [];
          const notes = new Map<string, string>();
          const layer = Layer.mergeAll(
            macLayer(dataDir, exportBrowser(dataDir, { app: "/made-up/Chrome Beta.app" }), async (id) => (started.push(id), 4242)),
            archiveCommandsLayer(dataDir),
            Layer.succeed(Notifier, { note: (id: string, text: string) => Effect.sync(() => void notes.set(id, text)) }),
          );
          const result = yield* exportRound({ dataDir, now: NOW, side: side(hosting), log: (line) => logged.push(line) }).pipe(Effect.provide(layer));
          return { result, logged, plan: JSON.parse(yield* Effect.promise(() => readFile(join(roundFolder(dataDir), SHARED.plan), "utf8"))) };
        });

      const idle = yield* run({ hosts: { instagram: "site-host", facebook: "site-host", messenger: "site-host", discord: "site-host" }, shadow: [] });
      expect(idle.plan.tasks).toEqual([]);
      expect(idle.result.started).toBeNull();
      expect(idle.logged).toContain("the day's round is due, but its plan has nothing to do: no round today");

      const busy = yield* run({ hosts: { instagram: "mac", facebook: "mac", messenger: "site-host", discord: "site-host" }, shadow: [] });
      expect(busy.plan.tasks.map((task: { platform: string; do: string }) => `${task.do} ${task.platform}`)).toEqual(["request instagram", "request facebook"]);
      expect(busy.result.started).toEqual(expect.objectContaining({ why: "daily", round: busy.plan.round }));
      expect(started).toEqual([busy.result.started!.run]);
      expect((yield* Effect.promise(() => readRuns(roundFolder(dataDir)))).map((record) => record.pid)).toEqual([4242]);
      expect((yield* Effect.promise(() => readState(dataDir, MAC_STATE))).rounds).toHaveLength(1);
      // The site host's state is left alone.
      expect((yield* Effect.promise(() => readState(dataDir, SITE_HOST_STATE))).rounds).toEqual([]);
    }),
  );

  // The captain's ask of 30 December 2026, after a run that had done all its work failed on one slow note.
  it("finish a run whose note is not taken, keep the note, and send it again under its id on the next run", async () => {
    await writeState(dataDir, { schedule: { at: "06:00", enabled: false, model: "made-up-model" }, seen: [], imports: [], rounds: [] }, MAC_STATE);
    await mkdir(roundFolder(dataDir), { recursive: true });
    await writeFile(join(roundFolder(dataDir), SHARED.playbook), "made-up playbook");
    await writeFile(join(roundFolder(dataDir), SHARED.settings), "{}");
    await writeFile(join(roundFolder(dataDir), SHARED.events), `${JSON.stringify({ id: "event-requested-1", at: "2026-11-29T19:05:00Z", kind: "requested", platform: "instagram", from: "2026-11-22", to: "2026-11-29" })}\n`);
    const axi = join(dataDir, "infinitary-axi");
    const noted = join(dataDir, "noted");
    // Each call's request id and words, a line each; it takes a note only once `taking` is there.
    await writeFile(axi, `#!/bin/sh\nprintf '%s\\n' "$6" "$8" >> "${noted}"\ntest -e "${join(dataDir, "taking")}"\n`, { mode: 0o755 });
    // A run that fails exits 1, which rejects here.
    const run = () => promisify(execFile)(process.execPath, ["--no-warnings", SCRIPT, "run"], { env: { ...process.env, LIFE_ARCHIVE_DATA: dataDir, INFINITARY_AXI: axi } });

    const first = await run();
    expect(first.stdout).toContain("1 new event, 0 imports");
    const kept = await readState(dataDir, MAC_STATE);
    expect(kept.seen).toEqual(["event-requested-1"]);
    expect(kept.unsent?.map(({ id }) => id)).toEqual(["mac-exports-event-requested-1"]);
    expect(kept.outage).toBeUndefined();

    await writeFile(join(dataDir, "taking"), "");
    await run();
    const [id, words, ...again] = (await readFile(noted, "utf8")).trimEnd().split("\n");
    expect(id).toBe("mac-exports-event-requested-1");
    expect(words).toContain("Instagram");
    expect(again).toEqual([id, words]);
    expect((await readState(dataDir, MAC_STATE)).unsent).toBeUndefined();
  }, 60_000);

  it("hand the site host's shadow their events, checked, once set up, and none before", async () => {
    await mkdir(roundFolder(dataDir), { recursive: true });
    const lines = [
      { id: "mac-requested-0001", at: "2026-11-25T19:10:00Z", kind: "requested", platform: "instagram", from: "2026-11-19", to: "2026-11-25" },
      { id: "mac-made-up-0002", at: "2026-11-25T19:20:00Z", kind: "not-a-kind" },
    ].map((line) => JSON.stringify(line)).join("\n");
    await writeFile(join(roundFolder(dataDir), SHARED.events), `${lines}\n`);
    expect(await macEvents(dataDir)).toEqual([]);
    await writeState(dataDir, { schedule: { at: "06:00", enabled: false, model: "made-up-model" }, seen: [], imports: [], rounds: [] }, MAC_STATE);
    expect((await macEvents(dataDir)).map((event) => event.id)).toEqual(["mac-requested-0001"]);
  });
});
