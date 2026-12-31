import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { copyFile, mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { afterEach, beforeEach, describe, expect, it } from "@effect/vitest";
import { Effect, Layer } from "effect";
import { writeInstagramZip } from "../../fixtures/instagram-dyi.ts";
import { exportFiles as messengerExportFiles } from "../../fixtures/messenger.ts";
import { ArchiveCommands, archiveCommandsLayer, Notifier, RunFailed, writeZip, ARCHIVE_COMMAND } from "life-archive/sdk/server.ts";
import { openArchive } from "../../server/db.ts";
import { sendUnsent } from "./notes.ts";
import { ALL_ON_MAC, type ExportEvent } from "./plan.ts";
import { type AgentRun, COLLECT_LOCK, exportFolder, exportRound, type ExportSide, nudgeRound, readState, roundDue, roundFinished, RoundHost, type RoundStart, type Schedule, SHARED, writeState } from "./round.ts";

// The collector, run with a made-up side that makes every platform (this Mac's, as the hosting with no settings has
// it): a scratch archive, a round folder in memory and downloads in a scratch folder, never the archive or a host.

// 2026-10-21, midday in Melbourne.
const NOW = Date.parse("2026-10-21T12:00:00+11:00");
const ZIP = "instagram-ada_sample-2026-10-21-1.zip";

let dataDir: string;
let downloads: string;

beforeEach(async () => {
  dataDir = await mkdtemp(join(tmpdir(), "exports-collector-data-"));
  downloads = await mkdtemp(join(tmpdir(), "exports-collector-downloads-"));
});

afterEach(async () => {
  await rm(dataDir, { recursive: true, force: true });
  await rm(downloads, { recursive: true, force: true });
});

/** The side the runs collect for: this Mac's, every platform its own, in a made-up state file. */
const STATE = join("platform-exports", ".made-up-exports.json");
const SIDE: ExportSide = {
  host: "mac",
  stateFile: STATE,
  hosting: ALL_ON_MAC,
  ownerEvents: Effect.succeed([]),
  place: { name: "this Mac's export browser", screen: "in the made-up export browser", status: "made-up status", nudge: "made-up nudge", silent: "made-up silence" },
};

/** What setup puts in the round folder, there unless a test takes them away. */
const SET_UP = new Map<string, string>([[SHARED.playbook, "# A made-up playbook\n"], [SHARED.settings, '{ "rehearse": false }\n']]);

/**
 * The host: its round folder in memory (with setup's files, unless `setUp` is false), its downloads a folder here, its
 * runs a list that a round joins.
 */
function fakeHost(volume: Map<string, string>, writes: string[] = [], runs: AgentRun[] = [], { setUp = true } = {}) {
  return Layer.succeed(RoundHost, {
    folder: "made-up/mac-exports",
    read: (name: string) => Effect.succeed(volume.get(name) ?? (setUp ? SET_UP.get(name) : undefined) ?? null),
    write: (name: string, text: string) => Effect.sync(() => void (volume.set(name, text), writes.push(name))),
    copyOut: (name: string, to: string) =>
      Effect.tryPromise({ try: () => copyFile(join(downloads, name), to), catch: (error) => new RunFailed({ message: (error as Error).message }) }),
    removeDownload: (name: string) => Effect.promise(() => rm(join(downloads, name))),
    runs: Effect.sync(() => [...runs]),
    startRound: Effect.sync(() => {
      const id = `run-sample-${runs.length + 1}`;
      runs.push({ id, alive: true, failed: false });
      return id;
    }),
  });
}

const DAILY: Schedule = { at: "10:00", enabled: true, model: "gpt-sample" };

/** Infinitary's inbox, which takes a note with an id it has had once only. */
function fakeNotifier(notes: Map<string, string>) {
  return Layer.succeed(Notifier, { note: (id: string, text: string) => Effect.sync(() => void (notes.has(id) || notes.set(id, text))) });
}

/** Archive commands that must not run. */
const noArchive = Layer.succeed(ArchiveCommands, {
  coversTo: Effect.succeed({}),
  archive: (args: string[]) => Effect.die(`archive ${args.join(" ")} should not run`),
  checkData: Effect.die("check-data should not run"),
});

const sha256 = async (file: string) => createHash("sha256").update(await readFile(file)).digest("hex");
const events = (...lines: object[]) => lines.map((line) => JSON.stringify(line)).join("\n") + "\n";

describe("exportRound", () => {
  it.live("notes each new event once, takes a downloaded export into the archive's folder, imports it, and plans the next round", () =>
    Effect.gen(function* () {
      // A scratch archive that imports Instagram, and a made-up Instagram download on the host.
      openArchive(join(dataDir, "modules", "friend-map", "archive.sqlite")).close();
      yield* Effect.promise(() => promisify(execFile)(process.execPath, ["--no-warnings", ARCHIVE_COMMAND, "enable", "instagram-dyi", "--data", dataDir]));
      yield* Effect.promise(() => writeInstagramZip(join(downloads, ZIP)));
      const file = { name: ZIP, bytes: (yield* Effect.promise(() => stat(join(downloads, ZIP)))).size, sha256: yield* Effect.promise(() => sha256(join(downloads, ZIP))) };
      const volume = new Map<string, string>([[SHARED.events, events(
        { id: "event-requested-1", at: "2026-10-20T23:00:00Z", kind: "requested", platform: "instagram", from: "2026-10-13", to: "2026-10-21" },
        { id: "event-stop-0001", at: "2026-10-20T23:05:00Z", kind: "needs-user", platform: "facebook", stop: "password", detail: "the dialog after Start export" },
        { id: "event-downloaded", at: "2026-10-21T00:30:00Z", kind: "downloaded", platform: "instagram", files: [file] },
        { id: "event-round-0001", at: "2026-10-21T00:40:00Z", kind: "round" },
      )]]);
      const writes: string[] = [];
      const notes = new Map<string, string>();
      const layer = Layer.mergeAll(fakeHost(volume, writes), archiveCommandsLayer(dataDir), fakeNotifier(notes));

      const result = yield* exportRound({ dataDir, now: NOW, side: SIDE }).pipe(Effect.provide(layer));

      expect([...notes.keys()]).toEqual(["mac-exports-event-requested-1", "mac-exports-event-stop-0001", "mac-exports-event-downloaded"]);
      expect(notes.get("mac-exports-event-stop-0001")).toMatch(/Facebook Messenger: the export round on this Mac's export browser stopped at a password box the vault's login was not typed into/);
      expect(notes.get("mac-exports-event-downloaded")).toMatch(
        /^\[life-archive exports, automated\] Instagram messages: the export this Mac's export browser downloaded is imported, from platform-exports\/instagram\/2026-10-21 \(a backup was taken first\)\. Messages: [1-9]\d* new\. check-data /,
      );
      // The download is in its export folder, checked and unpacked, and gone from the host.
      const folder = join(dataDir, "platform-exports", "instagram", "2026-10-21");
      expect(yield* Effect.promise(() => sha256(join(folder, ZIP)))).toBe(file.sha256);
      expect(yield* Effect.promise(() => readdir(folder))).toContain("your_instagram_activity");
      expect(existsSync(join(downloads, ZIP))).toBe(false);
      expect(result.imported).toEqual([expect.objectContaining({ platform: "instagram", folder: "platform-exports/instagram/2026-10-21", ok: true, detail: expect.stringMatching(/^Messages: \d+ new/) })]);
      expect((yield* Effect.promise(() => readdir(join(dataDir, "backups")))).some((name) => name.endsWith("-before-import-instagram-dyi.sqlite"))).toBe(true);
      // Next: Instagram a week after its request; Facebook, Messenger and Discord now (never imported, so All time for Facebook).
      expect(JSON.parse(volume.get(SHARED.plan)!)).toEqual({
        today: "2026-10-21",
        tasks: [{ platform: "facebook", do: "request", from: null, to: "2026-10-20" }, { platform: "messenger", do: "request" }, { platform: "discord", do: "request" }],
        next: [{ platform: "instagram", on: "2026-10-28" }],
      });

      // A second run finds nothing new: no note, no import, and the plan, unchanged, is not written again.
      const again = yield* exportRound({ dataDir, now: NOW + 15 * 60_000, side: SIDE }).pipe(Effect.provide(layer));
      expect(again.handled).toEqual([]);
      expect(notes.size).toBe(3);
      expect(writes).toEqual([SHARED.plan]);
      const state = yield* Effect.promise(() => readState(dataDir, STATE));
      expect(state.seen).toEqual(["event-requested-1", "event-stop-0001", "event-downloaded", "event-round-0001"]);
      expect(state.imports).toHaveLength(1);
    }), 120_000);

  it.live("takes Messenger's encrypted chats into their own folder beside Facebook's export of that day, unpacked, and imports them", () =>
    Effect.gen(function* () {
      openArchive(join(dataDir, "modules", "friend-map", "archive.sqlite")).close();
      yield* Effect.promise(() => promisify(execFile)(process.execPath, ["--no-warnings", ARCHIVE_COMMAND, "enable", "messenger-export", "--data", dataDir]));
      // Facebook's export of the same day is in platform-exports/messenger/2026-10-21 already.
      const facebook = join(dataDir, "platform-exports", "messenger", "2026-10-21");
      yield* Effect.promise(async () => {
        await mkdir(facebook, { recursive: true });
        await writeFile(join(facebook, "facebook-ada_sample-2026-10-21-1.zip"), "a made-up export");
      });
      yield* Effect.promise(() => writeZip(join(downloads, "messages.zip"), messengerExportFiles()));
      const zip = join(downloads, "messages.zip");
      const file = { name: "messages.zip", bytes: (yield* Effect.promise(() => stat(zip))).size, sha256: yield* Effect.promise(() => sha256(zip)) };
      const volume = new Map<string, string>([[SHARED.events, events(
        { id: "event-requested-m", at: "2026-10-20T23:00:00Z", kind: "requested", platform: "messenger" },
        { id: "event-downloaded-m", at: "2026-10-20T23:20:00Z", kind: "downloaded", platform: "messenger", files: [file] },
      )]]);
      const notes = new Map<string, string>();
      const result = yield* exportRound({ dataDir, now: NOW, side: SIDE }).pipe(Effect.provide(Layer.mergeAll(fakeHost(volume), archiveCommandsLayer(dataDir), fakeNotifier(notes))));

      expect(result.imported).toEqual([expect.objectContaining({ platform: "messenger", folder: "platform-exports/messenger/2026-10-21-2", ok: true, detail: expect.stringMatching(/^Messages: [1-9]\d* new/) })]);
      const folder = join(dataDir, "platform-exports", "messenger", "2026-10-21-2");
      expect((yield* Effect.promise(() => readdir(folder))).sort()).toEqual(expect.arrayContaining(["messages.zip", "media"]));
      expect(existsSync(zip)).toBe(false);
      // Its request is not news: firstmate hears of the import.
      expect([...notes.keys()]).toEqual(["mac-exports-event-downloaded-m"]);
      expect(notes.get("mac-exports-event-downloaded-m")).toMatch(/^\[life-archive exports, automated\] Messenger's encrypted chats: the export this Mac's export browser downloaded is imported, from platform-exports\/messenger\/2026-10-21-2/);
    }), 120_000);

  it.live("leaves a download whose copy is not the round's on the host, says so once, and tries it again next run", () =>
    Effect.gen(function* () {
      yield* Effect.promise(() => writeInstagramZip(join(downloads, ZIP)));
      const volume = new Map<string, string>([[SHARED.events, events(
        { id: "event-downloaded", at: "2026-10-21T00:30:00Z", kind: "downloaded", platform: "instagram", files: [{ name: ZIP, bytes: 10, sha256: "0".repeat(64) }] },
      )]]);
      const notes = new Map<string, string>();
      const layer = Layer.mergeAll(fakeHost(volume), noArchive, fakeNotifier(notes));
      const lines: string[] = [];
      for (const minutes of [0, 15]) {
        const result = yield* exportRound({ dataDir, now: NOW + minutes * 60_000, log: (line) => lines.push(line), side: SIDE }).pipe(Effect.provide(layer));
        expect(result.handled).toEqual([]);
      }
      expect([...notes.keys()]).toEqual(["mac-exports-event-downloaded-not-taken"]);
      expect(lines).toContain(`instagram: ${ZIP} copied out of this Mac's export browser is not the file the round downloaded (its SHA-256 differs)`);
      expect(existsSync(join(downloads, ZIP))).toBe(true);
      expect(yield* Effect.promise(() => readdir(join(dataDir, "platform-exports", "instagram", "2026-10-21")))).toEqual([]);
      expect((yield* Effect.promise(() => readState(dataDir, STATE))).seen).toEqual([]);
    }));

  // One stop is told of once, however often its note could not be sent.
  it.live("tells of a stop that ended unfinished at the next run when its note could not be sent, by the same id, and never again", () =>
    Effect.gen(function* () {
      const stop = { at: "2026-10-21T00:30:00Z", kind: "needs-user", platform: "discord", stop: "code", asked: true };
      const volume = new Map<string, string>([[SHARED.events, events({ ...stop, id: "event-stop-0001" }, { ...stop, id: "event-stop-0002", unfinished: true })]]);
      const tried: string[] = [];
      let down = true;
      const notifier = Layer.succeed(Notifier, { note: (id: string) => Effect.suspend(() => (tried.push(id), down ? Effect.fail(new RunFailed({ message: "the inbox does not answer" })) : Effect.void)) });
      // As each run of the job does (mac-exports.ts): the notes kept from before, then what the round said.
      const run = (minutes: number) => {
        const now = NOW + minutes * 60_000;
        return Effect.andThen(sendUnsent({ dataDir, stateFile: STATE, now }), exportRound({ dataDir, now, side: SIDE })).pipe(Effect.provide(Layer.mergeAll(fakeHost(volume), noArchive, notifier)));
      };
      const kept = () => Effect.promise(() => readState(dataDir, STATE)).pipe(Effect.map(({ unsent }) => unsent?.map(({ id }) => id)));
      yield* run(0);
      expect(yield* kept()).toEqual(["mac-exports-event-stop-0002"]);
      down = false;
      yield* run(15);
      expect(yield* kept()).toBeUndefined();
      yield* run(30);
      expect(tried).toEqual(["mac-exports-event-stop-0002", "mac-exports-event-stop-0002"]);
    }));

  it.live("takes nothing in while another collector holds the exports' lock, says nothing to firstmate, and takes it next run", () =>
    Effect.gen(function* () {
      yield* Effect.promise(() => writeInstagramZip(join(downloads, ZIP)));
      const file = { name: ZIP, bytes: (yield* Effect.promise(() => stat(join(downloads, ZIP)))).size, sha256: yield* Effect.promise(() => sha256(join(downloads, ZIP))) };
      const volume = new Map<string, string>([[SHARED.events, events({ id: "event-downloaded", at: "2026-10-21T00:30:00Z", kind: "downloaded", platform: "instagram", files: [file] })]]);
      // The other host's collector, a live process not this one, holds the lock.
      yield* Effect.promise(async () => {
        await mkdir(join(dataDir, COLLECT_LOCK), { recursive: true });
        await writeFile(join(dataDir, COLLECT_LOCK, "lock"), String(process.ppid));
      });
      const notes = new Map<string, string>();
      const lines: string[] = [];
      const result = yield* exportRound({ dataDir, now: NOW, log: (line) => lines.push(line), side: SIDE }).pipe(Effect.provide(Layer.mergeAll(fakeHost(volume), noArchive, fakeNotifier(notes))));
      expect(result.handled).toEqual([]);
      expect([...notes.keys()]).toEqual([]);
      expect(lines).toContain("instagram: another collector is taking an export in; the next run takes this one");
      expect(existsSync(join(downloads, ZIP))).toBe(true);
      expect(existsSync(join(dataDir, "platform-exports", "instagram"))).toBe(false);
      expect((yield* Effect.promise(() => readState(dataDir, STATE))).seen).toEqual([]);
    }));

  it.live("never writes over another export's file of the same name: a folder is this export's only when each file there is its own", () =>
    Effect.gen(function* () {
      const day = join(dataDir, "platform-exports", "discord", "2026-10-21");
      yield* Effect.promise(async () => {
        await mkdir(day, { recursive: true });
        await writeFile(join(day, "package.zip"), "an earlier made-up package");
      });
      const earlier = yield* Effect.promise(() => sha256(join(day, "package.zip")));
      const pick = (hash: string) => Effect.promise(() => exportFolder(dataDir, "discord", "2026-10-21", [{ name: "package.zip", sha256: hash }]));
      expect(yield* pick("f".repeat(64))).toBe(`${day}-2`);
      expect(yield* pick(earlier)).toBe(day);
      // A run cut short left only this export's part-file: the folder is still this one's.
      yield* Effect.promise(() => mkdir(`${day}-2`, { recursive: true }).then(() => writeFile(join(`${day}-2`, "package.zip.part"), "half")));
      expect(yield* pick("f".repeat(64))).toBe(`${day}-2`);
    }));

  it.live("tells firstmate, once a day, when the rounds started have reported no round for two days while the schedule is on", () =>
    Effect.gen(function* () {
      const quietSince = { run: "run-quiet", at: "2026-10-19T00:00:00.000Z", why: "daily" as const };
      yield* Effect.promise(() => writeState(dataDir, { schedule: DAILY, seen: [], imports: [], rounds: [quietSince] }, STATE));
      const volume = new Map<string, string>([[SHARED.events, events({ id: "event-round-0001", at: "2026-10-18T23:00:00Z", kind: "round" })]]);
      const notes = new Map<string, string>();
      const layer = Layer.mergeAll(fakeHost(volume), noArchive, fakeNotifier(notes));
      yield* exportRound({ dataDir, now: Date.parse("2026-10-20T12:00:00+11:00"), side: SIDE }).pipe(Effect.provide(layer));
      expect(notes.size).toBe(0);
      yield* exportRound({ dataDir, now: NOW, side: SIDE }).pipe(Effect.provide(layer));
      yield* exportRound({ dataDir, now: NOW + 15 * 60_000, side: SIDE }).pipe(Effect.provide(layer));
      expect([...notes.entries()].filter(([id]) => id.includes("-silent-"))).toEqual([["mac-exports-silent-2026-10-21", "[life-archive exports, automated] the export rounds on this Mac's export browser have not reported a round since 2026-10-19: made-up silence. `made-up status` in the life archive tells which."]]);
      // Not while the schedule is off: then no round is expected.
      yield* Effect.promise(async () => writeState(dataDir, { ...(await readState(dataDir, STATE)), schedule: { ...DAILY, enabled: false } }, STATE));
      const quiet = new Map<string, string>();
      yield* exportRound({ dataDir, now: NOW + 86_400_000, side: SIDE }).pipe(Effect.provide(Layer.mergeAll(fakeHost(volume), noArchive, fakeNotifier(quiet))));
      expect(quiet.size).toBe(0);
    }));

  it.live("refuses a line that is not an event, and acts on the rest", () =>
    Effect.gen(function* () {
      const volume = new Map<string, string>([[SHARED.events, `not json\n${events({ id: "event-round-0001", at: "2026-10-21T00:00:00Z", kind: "round" })}`]]);
      const lines: string[] = [];
      const result = yield* exportRound({ dataDir, now: NOW, log: (line) => lines.push(line), dryRun: true, side: SIDE }).pipe(Effect.provide(Layer.mergeAll(fakeHost(volume), noArchive, fakeNotifier(new Map()))));
      expect(result.refused).toEqual([{ line: 1, why: "not JSON" }]);
      expect(lines[0]).toBe("events.jsonl line 1 refused: not JSON");
      // A dry run writes nothing: no plan, no state.
      expect(volume.has(SHARED.plan)).toBe(false);
      expect(existsSync(join(dataDir, STATE))).toBe(false);
    }));

  it.live("starts the day's round once its time has come, once a day, and not while one is still running", () =>
    Effect.gen(function* () {
      yield* Effect.promise(() => writeState(dataDir, { schedule: DAILY, seen: [], imports: [], rounds: [] }, STATE));
      const volume = new Map<string, string>();
      const runs: AgentRun[] = [{ id: "run-older", alive: true, failed: false }];
      const layer = Layer.mergeAll(fakeHost(volume, [], runs), noArchive, fakeNotifier(new Map()));
      const at = (time: string) => Date.parse(`2026-10-21T${time}:00+11:00`);
      // Before ten, nothing; at ten, a round is still running from before, so none yet; once it has ended, one starts.
      expect((yield* exportRound({ dataDir, now: at("09:45"), side: SIDE }).pipe(Effect.provide(layer))).started).toBeNull();
      expect((yield* exportRound({ dataDir, now: at("10:00"), side: SIDE }).pipe(Effect.provide(layer))).started).toBeNull();
      runs[0].alive = false;
      const started = (yield* exportRound({ dataDir, now: at("10:15"), side: SIDE }).pipe(Effect.provide(layer))).started;
      expect(started).toEqual({ run: "run-sample-2", at: new Date(at("10:15")).toISOString(), why: "daily", round: expect.stringMatching(/^round-[0-9a-f]{12}$/) });
      // The plan the round reads names it, for its bridge to put in each of its events; later plans keep naming it.
      expect(JSON.parse(volume.get(SHARED.plan)!).round).toBe(started!.round);
      runs[1].alive = false;
      expect((yield* exportRound({ dataDir, now: at("10:30"), side: SIDE }).pipe(Effect.provide(layer))).started).toBeNull();
      expect(JSON.parse(volume.get(SHARED.plan)!).round).toBe(started!.round);
      expect((yield* Effect.promise(() => readState(dataDir, STATE))).rounds).toEqual([started]);
    }));

  it.live("tells of a round that ended without its own round event, though a later round reported its end", () =>
    Effect.gen(function* () {
      const rounds = [
        { run: "run-missed", at: "2026-10-19T23:00:00.000Z", why: "daily" as const, round: "round-00000000a1" },
        { run: "run-finished", at: "2026-10-20T23:00:00.000Z", why: "daily" as const, round: "round-00000000b2" },
      ];
      yield* Effect.promise(() => writeState(dataDir, { schedule: { ...DAILY, enabled: false }, seen: [], imports: [], rounds }, STATE));
      const volume = new Map<string, string>([[SHARED.events, events(
        { id: "event-pending-0001", at: "2026-10-19T23:10:00Z", kind: "pending", platform: "discord", round: "round-00000000a1" },
        { id: "event-round-0002", at: "2026-10-20T23:20:00Z", kind: "round", round: "round-00000000b2" },
      )]]);
      const runs: AgentRun[] = [{ id: "run-missed", alive: false, failed: false }, { id: "run-finished", alive: false, failed: false }];
      const notes = new Map<string, string>();
      yield* exportRound({ dataDir, now: NOW, side: SIDE }).pipe(Effect.provide(Layer.mergeAll(fakeHost(volume, [], runs), noArchive, fakeNotifier(notes))));
      expect([...notes.keys()]).toEqual(["mac-exports-run-missed-ended"]);
      expect(notes.get("mac-exports-run-missed-ended")).toMatch(/export round on this Mac.s export browser started 2026-10-20 10:00 ended without reporting its end/);
    }));
  it.live("tells firstmate once when a round's run failed or ended without reporting its end", () =>
    Effect.gen(function* () {
      const rounds = [
        { run: "run-failed", at: "2026-10-20T23:00:00.000Z", why: "daily" as const },
        { run: "run-finished", at: "2026-10-20T23:30:00.000Z", why: "nudge" as const },
        { run: "run-unfinished", at: "2026-10-21T00:00:00.000Z", why: "nudge" as const },
        { run: "run-working", at: "2026-10-21T00:10:00.000Z", why: "nudge" as const },
      ];
      yield* Effect.promise(() => writeState(dataDir, { schedule: { ...DAILY, enabled: false }, seen: [], imports: [], rounds }, STATE));
      const volume = new Map<string, string>([[SHARED.events, events({ id: "event-round-0001", at: "2026-10-20T23:50:00Z", kind: "round" })]]);
      const runs: AgentRun[] = [
        { id: "run-failed", alive: false, failed: true },
        { id: "run-finished", alive: false, failed: false },
        { id: "run-unfinished", alive: false, failed: false },
        { id: "run-working", alive: true, failed: false },
      ];
      const notes = new Map<string, string>();
      const layer = Layer.mergeAll(fakeHost(volume, [], runs), noArchive, fakeNotifier(notes));
      yield* exportRound({ dataDir, now: NOW, side: SIDE }).pipe(Effect.provide(layer));
      yield* exportRound({ dataDir, now: NOW + 15 * 60_000, side: SIDE }).pipe(Effect.provide(layer));
      expect([...notes.keys()]).toEqual(["mac-exports-run-failed-ended", "mac-exports-run-unfinished-ended"]);
      expect(notes.get("mac-exports-run-failed-ended")).toMatch(/export round on this Mac.s export browser started 2026-10-21 10:00 failed before it finished \(its run failed: its model may not have started\)/);
      expect(notes.get("mac-exports-run-unfinished-ended")).toMatch(/export round on this Mac.s export browser started 2026-10-21 11:00 ended without reporting its end/);
    }));

  it.live("stops, touching nothing, when the round folder has lost the files earlier runs left there", () =>
    Effect.gen(function* () {
      // Set up, with an event handled and a round that reported its end: then the folder comes back empty (moved, say).
      const before = { schedule: DAILY, seen: ["event-round-0001"], imports: [], rounds: [{ run: "run-earlier", at: "2026-10-20T23:00:00.000Z", why: "daily" as const }] };
      yield* Effect.promise(() => writeState(dataDir, before, STATE));
      const runs: AgentRun[] = [{ id: "run-earlier", alive: false, failed: false }];
      const writes: string[] = [];
      const notes = new Map<string, string>();
      const empty = Layer.mergeAll(fakeHost(new Map(), writes, runs, { setUp: false }), noArchive, fakeNotifier(notes));
      const lost = yield* Effect.flip(exportRound({ dataDir, now: NOW, side: SIDE }).pipe(Effect.provide(empty)));
      expect(lost._tag).toBe("FolderLost");
      expect(lost.message).toBe("the round folder, made-up/mac-exports/, has no PLAYBOOK.md, settings.json, events.jsonl, though setup put its files there and 1 of the rounds' events were handled from it: it is not the folder the rounds have used, so nothing was read from it or written to it.");
      // No plan from nothing, no note that the earlier round never reported, no silence noted, no round started.
      expect(writes).toEqual([]);
      expect(notes.size).toBe(0);
      expect(runs).toHaveLength(1);
      expect(yield* Effect.promise(() => readState(dataDir, STATE))).toEqual(before);

      // Setup's files there but the events gone: the same, naming only the events.
      const noEvents = Layer.mergeAll(fakeHost(new Map(), writes, runs), noArchive, fakeNotifier(notes));
      expect((yield* Effect.flip(exportRound({ dataDir, now: NOW, side: SIDE }).pipe(Effect.provide(noEvents)))).message).toMatch(/, has no events\.jsonl, though setup put its files there and 1 of the rounds' events/);
      expect(writes).toEqual([]);

      // A new installation's empty folder is no loss: its first run plans from nothing.
      yield* Effect.promise(() => rm(join(dataDir, "platform-exports"), { recursive: true }));
      yield* exportRound({ dataDir, now: NOW, side: SIDE }).pipe(Effect.provide(empty));
      expect(writes).toEqual([SHARED.plan]);
    }));
});

describe("roundFinished", () => {
  const round = { run: "run-sample-1", at: "2026-10-20T23:00:00.000Z", why: "daily" as const, round: "round-00000000a1" };
  const end = (at: string, id?: string): ExportEvent => ({ id: `event-${at.slice(11, 19).replaceAll(":", "")}`, at, kind: "round", ...(id ? { round: id } : {}) });

  it("is a round event of the round's own id, never another round's, whenever it was written", () => {
    expect(roundFinished(round, [end("2026-10-20T23:30:00.000Z", "round-00000000a1")])).toBe(true);
    expect(roundFinished(round, [end("2026-10-21T23:30:00.000Z", "round-00000000b2")])).toBe(false);
    const pending: ExportEvent = { id: "event-pending-1", at: "2026-10-20T23:30:00.000Z", kind: "pending", platform: "discord", round: "round-00000000a1" };
    expect(roundFinished(round, [pending])).toBe(false);
  });

  it("keeps the old rule, any round event since its start, for a round or an event from before rounds had ids", () => {
    // An event written before rounds had ids has none.
    expect(roundFinished(round, [end("2026-10-20T23:30:00.000Z")])).toBe(true);
    expect(roundFinished(round, [end("2026-10-20T22:59:00.000Z")])).toBe(false);
    const { round: _, ...older } = round;
    expect(roundFinished(older, [end("2026-10-21T23:30:00.000Z", "round-00000000b2")])).toBe(true);
    expect(roundFinished(older, [end("2026-10-20T22:30:00.000Z", "round-00000000b2")])).toBe(false);
  });
});

describe("nudgeRound", () => {
  it.live("puts a new round's id into the last plan, starts the round and keeps it, and refuses while one runs or before any plan", () =>
    Effect.gen(function* () {
      const plan = { today: "2026-10-21", tasks: [{ platform: "discord", do: "check", requested: "2026-10-20" }], next: [], round: "round-00000000a1" };
      const volume = new Map<string, string>();
      const runs: AgentRun[] = [];
      const layer = fakeHost(volume, [], runs);
      const options = { dataDir, now: NOW, side: SIDE };
      expect((yield* Effect.flip(nudgeRound(options).pipe(Effect.provide(layer)))).message).toBe("there is no plan yet: the next run writes one, then nudge");

      volume.set(SHARED.plan, `${JSON.stringify(plan, null, 2)}\n`);
      const started = yield* nudgeRound(options).pipe(Effect.provide(layer));
      expect(started).toEqual({ run: "run-sample-1", at: new Date(NOW).toISOString(), why: "nudge", round: expect.stringMatching(/^round-[0-9a-f]{12}$/) });
      expect(started.round).not.toBe(plan.round);
      expect(JSON.parse(volume.get(SHARED.plan)!)).toEqual({ ...plan, round: started.round });
      expect((yield* Effect.promise(() => readState(dataDir, STATE))).rounds).toEqual([started]);

      expect((yield* Effect.flip(nudgeRound(options).pipe(Effect.provide(layer)))).message).toMatch(/^a round is still running \(run-sample-1\)/);
      expect(runs).toHaveLength(1);
    }));

  it.live("started while a run is under way, keeps its round in the plan and in the state that run writes after", () =>
    Effect.gen(function* () {
      const earlier: RoundStart = { run: "run-earlier", at: "2026-10-20T23:00:00.000Z", why: "daily", round: "round-00000000a1" };
      yield* Effect.promise(() => writeState(dataDir, { schedule: { ...DAILY, enabled: false }, seen: ["event-round-0001"], imports: [], rounds: [earlier] }, STATE));
      const plan = { today: "2026-10-21", tasks: [], next: [], round: earlier.round };
      const volume = new Map<string, string>([
        [SHARED.plan, `${JSON.stringify(plan, null, 2)}\n`],
        [SHARED.events, events(
          { id: "event-round-0001", at: "2026-10-20T23:30:00Z", kind: "round", round: earlier.round },
          { id: "event-requested-1", at: "2026-10-21T00:10:00Z", kind: "requested", platform: "instagram", from: "2026-10-13", to: "2026-10-21" },
        )],
      ]);
      const runs: AgentRun[] = [{ id: "run-earlier", alive: false, failed: false }];
      const host = fakeHost(volume, [], runs);
      // The captain nudges while the run is handling the new event, after it has read the state.
      let nudged: RoundStart | null = null;
      const notifier = Layer.succeed(Notifier, {
        note: () => Effect.gen(function* () {
          nudged ??= yield* nudgeRound({ dataDir, now: NOW, side: SIDE }).pipe(Effect.provide(host), Effect.orDie);
        }),
      });

      const result = yield* exportRound({ dataDir, now: NOW + 60_000, side: SIDE }).pipe(Effect.provide(Layer.mergeAll(host, noArchive, notifier)));

      expect(nudged).toEqual(expect.objectContaining({ run: "run-sample-2", why: "nudge" }));
      expect(result.plan.round).toBe(nudged!.round);
      expect(JSON.parse(volume.get(SHARED.plan)!).round).toBe(nudged!.round);
      const state = yield* Effect.promise(() => readState(dataDir, STATE));
      expect(state.rounds).toEqual([earlier, nudged]);
      expect(state.seen).toEqual(["event-round-0001", "event-requested-1"]);
    }));
});

describe("roundDue", () => {
  const at = (day: string, time: string) => Date.parse(`${day}T${time}:00+11:00`);
  it("is due from the schedule's time each day the schedule is on, until a daily round has started that day", () => {
    expect(roundDue(undefined, [], at("2026-10-21", "12:00"))).toBe(false);
    expect(roundDue({ ...DAILY, enabled: false }, [], at("2026-10-21", "12:00"))).toBe(false);
    expect(roundDue(DAILY, [], at("2026-10-21", "09:59"))).toBe(false);
    expect(roundDue(DAILY, [], at("2026-10-21", "10:00"))).toBe(true);
    const yesterday = { run: "run-1", at: new Date(at("2026-10-20", "10:00")).toISOString(), why: "daily" as const };
    expect(roundDue(DAILY, [yesterday], at("2026-10-21", "10:05"))).toBe(true);
    const today = { run: "run-2", at: new Date(at("2026-10-21", "10:05")).toISOString(), why: "daily" as const };
    expect(roundDue(DAILY, [yesterday, today], at("2026-10-21", "23:00"))).toBe(false);
    // A nudge earlier in the day does not take the daily round's place.
    expect(roundDue(DAILY, [{ ...today, why: "nudge" }], at("2026-10-21", "23:00"))).toBe(true);
  });
});
