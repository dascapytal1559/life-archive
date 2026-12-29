// The top-up over the cable (round.ts) on made-up backups in a temporary folder, a made-up phone (the Phone service) and a
// made-up volume (the Volumes service), never the real backup, phone, volume or archive: when it does nothing (and when
// a backup is due though its Status.plist looks fresh), how it says the passcode, when it tries again, how it ends a run
// whose phone came off the cable, that no clock ends a whole-phone backup, how it unlocks the volume the backups are on,
// and the WeChat import it runs after a backup that finished, into a scratch archive.

import { existsSync } from "node:fs";
import { chmod, mkdir, mkdtemp, readdir, readFile, rm, symlink, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "@effect/vitest";
import { Deferred, Effect, Fiber, Layer } from "effect";
import { TestClock } from "effect/testing";
import { ArchiveCommands, archiveCommandsLayer, RunFailed } from "life-archive/sdk/server.ts";
import { runArchive } from "life-archive/sdk/testing.ts";
import { openArchive } from "../../server/db.ts";
import { statusPlist, writeIphoneBackupFixture } from "../../fixtures/iphoneBackup.ts";
import { type BackupEnd, backupDateFrom, outcome, PASSCODE_PROMPT, Phone } from "./phone.ts";
import { RUNNING_FILE, type Running } from "./live.ts";
import { ageText, ASKED_FILE, backupsIn, folderMark, importedText, LAST_FILE, type LastResult, PASSCODE_LINE, sizeText, STATE_FOLDER, topupRun, type TopupOptions, WHOLE_PASSCODE_LINE } from "./round.ts";
import { Volumes } from "./volume.ts";

// Made-up device ids, in the shape the phones' are.
const PHONE = "00008150-000A1B2C3D4E5F60";
const OTHER = "00008101-000B2C3D4E5F6071";
const NOW = Date.parse("2026-11-26T09:30:00+11:00");
/** The made-up encrypted backup's password. */
const PASSWORD = "made-up backup words";

let dir: string;
let dataDir: string;
let backups: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "iphone-topup-"));
  dataDir = join(dir, "data");
  backups = join(dir, "backups");
  await mkdir(dataDir, { recursive: true });
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

/** Switches a connector on in the test's archive, in this process (the SDK's runArchive): the setting the run reads, not what is tested. */
async function enable(connector: string): Promise<void> {
  const { code, stderr } = await runArchive(["enable", connector, "--data", dataDir]);
  if (code !== 0) throw new Error(`enable ${connector} failed: ${stderr}`);
}

/** A made-up backup of `device` in the folder of backups, taken `hoursAgo` before NOW, finished unless `state` says. */
async function madeUpBackup(device: string, hoursAgo: number, state = "finished", password?: string): Promise<string> {
  const folder = await writeIphoneBackupFixture(join(backups, device), join(dir, `app-${device}`), new Date(NOW - hoursAgo * 3_600_000).toISOString(), { password });
  const takenAt = new Date(NOW - hoursAgo * 3_600_000);
  if (state !== "finished") await writeFile(join(folder, "Status.plist"), statusPlist(takenAt.toISOString(), state));
  // Every file as old as the backup, so what a top-up brings is told by its files' times.
  for (const entry of await readdir(folder, { withFileTypes: true, recursive: true })) if (entry.isFile()) await utimes(join(entry.parentPath, entry.name), takenAt, takenAt);
  return folder;
}

interface Try {
  lines: string[];
  end: BackupEnd;
  /** Whether the try brings the backup up to date (a new file, Status.plist finished at NOW). */
  finishes?: boolean;
  /** Whether the phone counts it (its own last-backup date moves to NOW); as `finishes` unless said. */
  counted?: boolean;
  /** How many looks at the phone it lasts, its lines said first. */
  untilLooks?: number;
  /** Whether it never ends by itself, as idevicebackup2 1.4.0 waits when the link dies between two files. */
  hangs?: boolean;
  /** How long it takes on the Effect clock (a TestClock's in an it.effect), its lines said first and `lastLines` after. */
  takesMs?: number;
  lastLines?: string[];
}

/**
 * A made-up phone: listed as `listed` says at each look, `lastBackup` its own date of its last backup (a number, null
 * for none, or "unknown" when it cannot be asked), `unlocked` whether it is ("unknown" when it cannot be asked), and each
 * backup a try of `tries` in turn.
 */
function madeUpPhone(listed: Array<readonly string[]>, tries: Try[], { lastBackup = NOW - 30 * 3_600_000 as number | null | "unknown", unlocked = true as boolean | "unknown" } = {}) {
  const asked = { looks: 0, backups: [] as Array<{ device: string; folder: string }>, stopped: 0, begun: Deferred.makeUnsafe<void>() };
  let date = lastBackup;
  const layer = Layer.succeed(Phone, {
    listed: Effect.sync(() => listed[Math.min(asked.looks++, listed.length - 1)] ?? []),
    lastBackup: () => (date === "unknown" ? Effect.fail(new RunFailed({ message: "ERROR: Could not connect to lockdownd" })) : Effect.succeed(date)),
    unlocked: () => (unlocked === "unknown" ? Effect.fail(new RunFailed({ message: "devicectl device info lockState gave no answer" })) : Effect.succeed(unlocked)),
    backup: (device, folder, onLine) =>
      Effect.gen(function* () {
        asked.backups.push({ device, folder });
        const next = tries.shift();
        if (!next) return yield* Effect.die("no more tries were expected");
        for (const line of next.lines) onLine(line);
        Deferred.doneUnsafe(asked.begun, Effect.void);
        if (next.takesMs) yield* Effect.sleep(next.takesMs);
        for (const line of next.lastLines ?? []) onLine(line);
        if (next.hangs) return yield* Effect.never.pipe(Effect.onInterrupt(() => Effect.sync(() => asked.stopped++)));
        while (asked.looks < (next.untilLooks ?? 0)) yield* Effect.sleep(1);
        if (next.finishes) {
          yield* Effect.promise(async () => {
            const added = join(folder, device, "ab", "ab".padEnd(40, "0"));
            await mkdir(join(added, ".."), { recursive: true });
            await writeFile(added, Buffer.alloc(4_000_000, 1));
            await writeFile(join(folder, device, "Status.plist"), statusPlist(new Date(NOW).toISOString()));
          });
        }
        if (next.counted ?? next.finishes) date = NOW;
        return next.end;
      }),
  });
  return { asked, layer };
}

/** This job's own last result, as a run before would have kept it. */
async function lastRun(kind: LastResult["kind"], hoursAgo: number): Promise<void> {
  await mkdir(join(dataDir, STATE_FOLDER), { recursive: true });
  const kept: LastResult = { at: new Date(NOW - hoursAgo * 3_600_000).toISOString(), kind, line: `iphone-topup ${kind}: made up` };
  await writeFile(join(dataDir, STATE_FOLDER, LAST_FILE), JSON.stringify(kept));
}

const SUCCESS: Try = {
  lines: ["Backup directory is \"<folder>\"", "Started \"com.apple.mobilebackup2\" service on port 49170.", "Negotiated Protocol Version 2.1", "Starting backup...",
    "Requesting backup from device...", "Incremental backup mode.", `*** ${PASSCODE_PROMPT} ***`, "Receiving files",
    "[==========                    ]  33% (2.1 GB/6.4 GB)", "[==============================] 100% (6.4 GB/6.4 GB)", "Received 2201 files from device.", "Backup Successful."],
  end: { code: 0, signal: null },
  finishes: true,
};
const UNREACHED: Try = { lines: ["No device found with udid 00008150-000A1B2C3D4E5F60."], end: { code: 255, signal: null } };
const DROPPED: Try = {
  lines: ["Starting backup...", "Requesting backup from device...", "Incremental backup mode.", `*** ${PASSCODE_PROMPT} ***`, "Receiving files",
    "[====                          ]  12% (0.8 GB/6.4 GB)", "Could not receive from mobilebackup2 (-4)", "Received 512 files from device.", "Backup Failed (Error Code -4)."],
  end: { code: 252, signal: null },
};

/** A volume of backups that is never asked about: the folder of backups in these tests is on none. */
const noVolumes = Layer.succeed(Volumes, {
  state: () => Effect.die("no volume should be asked about"),
  unlock: () => Effect.die("no volume should be unlocked"),
  opens: () => Effect.die("no volume should be checked"),
});

/** Archive commands that must not run. */
const noArchive = Layer.succeed(ArchiveCommands, {
  coversTo: Effect.die("import-status should not run"),
  archive: (args: string[]) => Effect.die(`archive ${args.join(" ")} should not run`),
  checkData: Effect.die("check-data should not run"),
});

function run(phone: { layer: Layer.Layer<Phone> }, archive: Layer.Layer<ArchiveCommands>, options: Partial<TopupOptions> = {}, volumes: Layer.Layer<Volumes> = noVolumes) {
  const said: string[] = [];
  const logged: string[] = [];
  const told: Array<[string, string]> = [];
  const result = topupRun({ dataDir, backups, waitMs: 0, pollMs: 1, now: () => NOW, say: (line) => said.push(line), log: (line) => logged.push(line), tell: (id, text) => Effect.sync(() => void told.push([id, text])), ...options }).pipe(
    Effect.provide(Layer.mergeAll(phone.layer, archive, volumes)),
  );
  return { result, said, logged, told };
}

describe("how a try ended", () => {
  it("is done when idevicebackup2 said so and exited 0, with the files it received", () => {
    expect(outcome(SUCCESS.lines, SUCCESS.end)).toEqual({ kind: "done", files: 2201 });
    // Exit 0 without the words is no success.
    expect(outcome(SUCCESS.lines.slice(0, -1), { code: 0, signal: null })).toEqual({ kind: "failed", why: "idevicebackup2 never said the backup succeeded (Received 2201 files from device.)" });
  });

  it("is unreached only when nothing was under way, so a try again asks for no second passcode", () => {
    expect(outcome(UNREACHED.lines, UNREACHED.end)).toEqual({ kind: "unreached", why: UNREACHED.lines[0] });
    expect(outcome(["ERROR: Could not connect to lockdownd, error code -21"], { code: 255, signal: null }).kind).toBe("unreached");
    expect(outcome(DROPPED.lines, DROPPED.end)).toEqual({ kind: "failed", why: "Backup Failed (Error Code -4)" });
    expect(outcome([`*** ${PASSCODE_PROMPT} ***`, "No device found."], { code: 255, signal: null }).kind).toBe("failed");
  });

  it("reads the phone's own date of its last backup from ideviceinfo's XML, a date or seconds since 2001", () => {
    const plist = (value: string) => `<?xml version="1.0" encoding="UTF-8"?>\n<plist version="1.0">\n${value}\n</plist>\n`;
    expect(backupDateFrom(plist("<date>2026-11-27T02:55:22Z</date>"))).toBe(Date.parse("2026-11-27T02:55:22Z"));
    expect(backupDateFrom(plist("<integer>817440922</integer>"))).toBe(Date.parse("2026-11-27T02:55:22Z"));
    expect(backupDateFrom(plist("<real>817440922.5</real>"))).toBe(Date.parse("2026-11-27T02:55:22.500Z"));
    expect(backupDateFrom("")).toBeNull();
  });

  it("says the exit and the last line when no line says why", () => {
    expect(outcome(["stdbuf: failed to run command 'idevicebackup2': No such file or directory"], { code: 127, signal: null }))
      .toEqual({ kind: "failed", why: "idevicebackup2 exited 127 (stdbuf: failed to run command 'idevicebackup2': No such file or directory)" });
    expect(outcome([], { code: null, signal: "SIGTERM" })).toEqual({ kind: "failed", why: "idevicebackup2 was stopped by SIGTERM" });
  });
});

describe("what it says", () => {
  it("says ages, sizes and the import's counts as people say them", () => {
    expect(ageText(20 * 3_600_000)).toBe("20 hours");
    expect(ageText(73 * 3_600_000)).toBe("3 days");
    expect(sizeText(6_712_000_000)).toBe("6.7 GB");
    expect(sizeText(412_300_000)).toBe("412 MB");
    expect(importedText("Messages: 812 new (800 usable, 12 unsent), 0 changed.\nCalls: 3 new, 0 changed.\nReactions: 0 new. Attachments: 1401 new, 0 changed;"))
      .toBe("812 messages, 3 calls and 1,401 attachments new");
    expect(importedText("Messages: 1 new (1 usable, 0 unsent)")).toBe("1 message, 0 calls and 0 attachments new");
  });
});

describe("the top-up", () => {
  it.live("does nothing, and says nothing, when the folder of backups is missing (its disk not connected)", () =>
    Effect.gen(function* () {
      const phone = madeUpPhone([[PHONE]], []);
      const { result, said } = run(phone, noArchive);
      expect(yield* result).toEqual({ kind: "quiet", why: `there is no ${backups} (is the disk it is on connected?)` });
      expect(said).toEqual([]);
      expect(phone.asked.looks).toBe(0);
      expect(existsSync(join(dataDir, STATE_FOLDER, LAST_FILE))).toBe(false);
    }));

  it.live("backs up a phone whose top-up finished this morning when a backup after it left Status.plist unfinished", () =>
    Effect.gen(function* () {
      // The top-up finished at 08:00, and the phone counted it; at noon a backup by hand dropped before it finished.
      yield* Effect.promise(() => lastRun("finished", 4));
      yield* Effect.promise(() => madeUpBackup(PHONE, 0, "new"));
      const phone = madeUpPhone([[PHONE]], [], { lastBackup: NOW - 4 * 3_600_000 });
      const { result, said } = run(phone, noArchive, { dryRun: true });
      expect((yield* result).kind).toBe("dry-run");
      expect(said).toEqual(["iphone-topup dry run: would back up the iPhone over the cable (its last backup 4 hours ago), then copy WeChat and the call history out of it and import them"]);
    }));

  it.live("fails, importing nothing, when the phone cannot be asked after the backup whether it counted it, and the next day's run still backs it up", () =>
    Effect.gen(function* () {
      yield* Effect.promise(() => madeUpBackup(PHONE, 30));
      const unasked = madeUpPhone([[PHONE]], [{ ...SUCCESS, counted: false }], { lastBackup: "unknown" });
      const first = run(unasked, noArchive);
      expect((yield* first.result).kind).toBe("failed");
      expect(first.said.at(-1)).toBe("iphone-topup failed: idevicebackup2 said the backup succeeded after 0 s, but the iPhone could not be asked whether it counted it (ERROR: Could not connect to lockdownd); nothing imported");
      expect(JSON.parse(yield* Effect.promise(() => readFile(join(dataDir, STATE_FOLDER, LAST_FILE), "utf8"))).kind).toBe("failed");
      // The next day's, the phone answering, finds the backup it never counted and backs it up again.
      const next = run(madeUpPhone([[PHONE]], []), noArchive, { dryRun: true, now: () => NOW + 24 * 3_600_000 });
      expect((yield* next.result).kind).toBe("dry-run");
      expect(next.said).toEqual(["iphone-topup dry run: would back up the iPhone over the cable (its last backup 2 days ago), then copy WeChat and the call history out of it and import them"]);
    }));

  it.live("backs up a phone whose last run failed after its Status.plist said finished: the phone never counted it", () =>
    Effect.gen(function* () {
      // As on a morning when the backup wrote Status.plist finished, then dropped before the phone's last check.
      yield* Effect.promise(() => madeUpBackup(PHONE, 2));
      yield* Effect.promise(() => lastRun("failed", 2));
      const phone = madeUpPhone([[PHONE]], [], { lastBackup: NOW - 50 * 3_600_000 });
      const { result, said } = run(phone, noArchive, { dryRun: true });
      expect((yield* result).kind).toBe("dry-run");
      expect(said).toEqual(["iphone-topup dry run: would back up the iPhone over the cable (its last backup 2 days ago), then copy WeChat and the call history out of it and import them"]);
    }));

  it.live("is due the first time the phone is on the cable each day, though its last backup was last night, under a day ago", () =>
    Effect.gen(function* () {
      // NOW is 09:30; the phone's last backup ended at 22:30 the evening before, and the folder's Status.plist with it.
      yield* Effect.promise(() => madeUpBackup(PHONE, 11));
      const phone = madeUpPhone([[PHONE]], [], { lastBackup: NOW - 11 * 3_600_000 + 90_000 });
      const { result, said } = run(phone, noArchive, { dryRun: true });
      expect((yield* result).kind).toBe("dry-run");
      expect(said).toEqual(["iphone-topup dry run: would back up the iPhone over the cable (its last backup 10 hours ago), then copy WeChat and the call history out of it and import them"]);
    }));

  it.live("is due, though the phone counted a backup today, when the folder's Status.plist finished long after it", () =>
    Effect.gen(function* () {
      yield* Effect.promise(() => madeUpBackup(PHONE, 2));
      const phone = madeUpPhone([[PHONE]], [], { lastBackup: NOW - 5 * 3_600_000 });
      const { result, said } = run(phone, noArchive, { dryRun: true });
      expect((yield* result).kind).toBe("dry-run");
      expect(said).toEqual(["iphone-topup dry run: would back up the iPhone over the cable (its last backup 5 hours ago), then copy WeChat and the call history out of it and import them"]);
    }));

  it.live("does nothing when the phone itself counted a backup into this folder today (one taken by hand)", () =>
    Effect.gen(function* () {
      yield* Effect.promise(() => madeUpBackup(PHONE, 3));
      yield* Effect.promise(() => lastRun("failed", 6));
      // The phone counts it a minute and a half after Status.plist was written, as it does after its last check.
      const phone = madeUpPhone([[PHONE]], [], { lastBackup: NOW - 3 * 3_600_000 + 90_000 });
      const { result, said } = run(phone, noArchive);
      expect(yield* result).toEqual({ kind: "quiet", why: "the iPhone's own last backup is today's (2 hours old)" });
      expect(said).toEqual([]);
      expect(phone.asked.backups).toEqual([]);
    }));

  it.live("takes the phone as due when it cannot be asked when it was last backed up", () =>
    Effect.gen(function* () {
      yield* Effect.promise(() => madeUpBackup(PHONE, 3));
      const phone = madeUpPhone([[PHONE]], [], { lastBackup: "unknown" });
      const { result, said, logged } = run(phone, noArchive, { dryRun: true });
      expect((yield* result).kind).toBe("dry-run");
      expect(said).toEqual(["iphone-topup dry run: would back up the iPhone over the cable (its last backup's date unknown), then copy WeChat and the call history out of it and import them"]);
      expect(logged).toContain("could not ask the iPhone when it was last backed up (ERROR: Could not connect to lockdownd): taking it as due");
    }));

  it.live("does nothing when the phone is not on the cable within the wait, having looked again", () =>
    Effect.gen(function* () {
      yield* Effect.promise(() => madeUpBackup(PHONE, 30));
      let clock = NOW;
      const phone = madeUpPhone([[], [OTHER], []], []);
      const { result, said } = run(phone, noArchive, { waitMs: 3, pollMs: 1, now: () => clock++ });
      expect(yield* result).toMatchObject({ kind: "quiet", why: expect.stringMatching(/^the iPhone was not on the cable within /) });
      expect(said).toEqual([]);
      expect(phone.asked.looks).toBeGreaterThan(1);
      expect(phone.asked.backups).toEqual([]);
    }));

  it.live("fails, saying so, when the folder holds no phone's backup to top up: the first is never taken over the cable", () =>
    Effect.gen(function* () {
      yield* Effect.promise(() => mkdir(join(backups, PHONE), { recursive: true }));
      const phone = madeUpPhone([[PHONE]], []);
      const { result, said } = run(phone, noArchive);
      expect((yield* result).kind).toBe("failed");
      expect(said).toEqual([`iphone-topup failed: there is no phone's backup in ${backups} to top up: the first is taken by cable (the import runbook's "Taking the backup")`]);
      expect(phone.asked.backups).toEqual([]);
    }));

  it.live("fails, saying so, when it may not read the folder of backups", () =>
    Effect.gen(function* () {
      yield* Effect.promise(() => madeUpBackup(PHONE, 30));
      yield* Effect.promise(() => chmod(backups, 0o000));
      const phone = madeUpPhone([[PHONE]], []);
      const { result, said } = run(phone, noArchive);
      const ran = yield* result.pipe(Effect.ensuring(Effect.promise(() => chmod(backups, 0o755))));
      expect(ran.kind).toBe("failed");
      expect(said).toEqual([`iphone-topup failed: could not read ${backups} (EACCES: permission denied, scandir '${backups}'): when macOS refuses it, what runs this needs Full Disk Access`]);
      expect(phone.asked.looks).toBe(0);
    }));

  it.live("fails, saying so, when it cannot ask which phones are on the cable", () =>
    Effect.gen(function* () {
      yield* Effect.promise(() => madeUpBackup(PHONE, 30));
      const phone = { asked: { looks: 0, backups: [], stopped: 0 }, layer: Layer.succeed(Phone, { listed: Effect.fail(new RunFailed({ message: "spawn idevice_id ENOENT" })), lastBackup: () => Effect.die("no date"), unlocked: () => Effect.die("no lock"), backup: () => Effect.die("no backup") }) };
      const { result, said } = run(phone, noArchive);
      expect((yield* result).kind).toBe("failed");
      expect(said).toEqual(["iphone-topup failed: could not ask which phones are on the cable (spawn idevice_id ENOENT); nothing backed up or imported"]);
    }));

  it.live("says a failure met on a dry run, telling firstmate and keeping nothing of it, so the same one of a run is told", () =>
    Effect.gen(function* () {
      yield* Effect.promise(() => mkdir(join(backups, PHONE), { recursive: true }));
      const rehearsed = run(madeUpPhone([[PHONE]], []), noArchive, { dryRun: true });
      expect((yield* rehearsed.result).kind).toBe("failed");
      expect([rehearsed.said.length, rehearsed.told, existsSync(join(dataDir, STATE_FOLDER))]).toEqual([1, [], false]);
      const real = run(madeUpPhone([[PHONE]], []), noArchive);
      yield* real.result;
      expect(real.told.map(([id]) => id)).toEqual(["iphone-topup-failed-folder-2026-11-26"]);
    }));

  it.live("says what it would do on a dry run, and backs up nothing", () =>
    Effect.gen(function* () {
      yield* Effect.promise(() => madeUpBackup(PHONE, 50));
      const phone = madeUpPhone([[PHONE]], [], { lastBackup: NOW - 50 * 3_600_000 });
      const { result, said } = run(phone, noArchive, { dryRun: true });
      expect((yield* result).kind).toBe("dry-run");
      expect(said).toEqual(["iphone-topup dry run: would back up the iPhone over the cable (its last backup 2 days ago), then copy WeChat and the call history out of it and import them"]);
      expect(phone.asked.backups).toEqual([]);
      expect(existsSync(join(dataDir, STATE_FOLDER))).toBe(false);
    }));

  it.live("backs up a listed phone, one whose backup did not finish first, never one it has no backup of", () =>
    Effect.gen(function* () {
      yield* Effect.promise(() => madeUpBackup(PHONE, 2, "new"));
      yield* Effect.promise(() => madeUpBackup(OTHER, 30));
      expect((yield* Effect.promise(() => backupsIn(backups)))!.map((b) => b.device)).toEqual([PHONE, OTHER]);
      const phone = madeUpPhone([["00008030-000C3D4E5F607182", OTHER, PHONE]], []);
      const { result, said } = run(phone, noArchive, { dryRun: true });
      yield* result;
      expect(said).toEqual(["iphone-topup dry run: would back up the iPhone over the cable (its last backup 30 hours ago), then copy WeChat and the call history out of it and import them"]);
    }));

  it.live("tries again a try that could not reach the phone, and says the passcode once, the moment it is asked for", () =>
    Effect.gen(function* () {
      yield* Effect.promise(() => madeUpBackup(PHONE, 30));
      const phone = madeUpPhone([[PHONE], [], [PHONE]], [UNREACHED, SUCCESS]);
      const archive = recordingArchive();
      const { result, said, logged, told } = run(phone, archive.layer, { waitMs: 60_000, now: () => NOW + 1 });
      const ran = yield* result;
      expect(phone.asked.backups).toEqual([{ device: PHONE, folder: backups }, { device: PHONE, folder: backups }]);
      expect(said[0]).toBe("iphone-topup started: backing up the iPhone over the cable (its last backup 30 hours ago); it asks for its passcode within a few minutes");
      expect(said[1]).toBe(PASSCODE_LINE);
      // The one rule with the passcode: type it, and leave the phone on the cable until it is done.
      expect(PASSCODE_LINE).toBe("iphone-topup passcode: the iPhone asks for its passcode: type it on the phone, then leave it on the cable until this says finished, 15 to 25 minutes");
      expect(said.filter((line) => line === PASSCODE_LINE)).toHaveLength(1);
      // firstmate is told the passcode at once, and how the run ended, each once.
      expect(told.map(([, text]) => text)).toEqual([PASSCODE_LINE, said[2]]);
      expect(told[1]![0]).toBe("iphone-topup-finished-2026-11-26");
      expect(ran.kind).toBe("finished");
      expect(said[2]).toMatch(/^iphone-topup finished: backed up the iPhone over the cable in 0 s: 2,201 files, 4 MB new \(\d+ MB in all\); WeChat imported: 812 messages, 3 calls and 140 attachments new; call history: not in an unencrypted backup; check-data found nothing wrong$/);
      expect(said).toHaveLength(3);
      // Only one progress bar a minute goes to the log.
      expect(logged.filter((line) => line.includes("%"))).toHaveLength(1);
      expect(archive.ran.map((args) => args[0])).toEqual(["backup", "import", "check-data"]);
      expect(archive.ran[1].slice(0, 2)).toEqual(["import", "wechat-ios"]);
      const last = JSON.parse(yield* Effect.promise(() => readFile(join(dataDir, STATE_FOLDER, LAST_FILE), "utf8")));
      expect(last).toEqual({ at: new Date(NOW + 1).toISOString(), kind: "finished", line: said[2] });
    }));

  it.live("never tries again once the backup was under way, and imports nothing after a backup that failed", () =>
    Effect.gen(function* () {
      yield* Effect.promise(() => madeUpBackup(PHONE, 30));
      const phone = madeUpPhone([[PHONE]], [DROPPED, SUCCESS]);
      const { result, said } = run(phone, noArchive, { waitMs: 60_000 });
      expect((yield* result).kind).toBe("failed");
      expect(phone.asked.backups).toHaveLength(1);
      expect(said.at(-1)).toBe("iphone-topup failed: the backup stopped after 0 s (Backup Failed (Error Code -4)); nothing imported");
      expect(JSON.parse(yield* Effect.promise(() => readFile(join(dataDir, STATE_FOLDER, LAST_FILE), "utf8"))).kind).toBe("failed");
    }));

  it.live("asks for the passcode once a day: a try that got that far and failed is not made again until the next day, its note one a day", () =>
    Effect.gen(function* () {
      yield* Effect.promise(() => madeUpBackup(PHONE, 30));
      const morning = new Date(NOW).setHours(9, 5, 0, 0);
      const first = run(madeUpPhone([[PHONE]], [DROPPED]), noArchive, { now: () => morning });
      expect((yield* first.result).kind).toBe("failed");
      for (const minutes of [5, 10, 9 * 60]) {
        const again = run(madeUpPhone([[PHONE]], []), noArchive, { now: () => morning + minutes * 60_000 });
        expect(yield* again.result).toMatchObject({ kind: "quiet", why: expect.stringMatching(/got as far as the iPhone's passcode and did not finish: the next is tomorrow's first$/) });
        expect([again.said, again.told]).toEqual([[], []]);
      }
      const next = run(madeUpPhone([[PHONE]], [DROPPED]), noArchive, { now: () => morning + 24 * 3_600_000 });
      expect((yield* next.result).kind).toBe("failed");
      const passcodes = [...first.told, ...next.told].filter(([, text]) => text === PASSCODE_LINE).map(([id]) => id);
      expect(passcodes).toEqual(["iphone-topup-passcode-2026-11-26", "iphone-topup-passcode-2026-11-27"]);
    }));

  it.live("starts no try, and counts none, while the phone is locked overnight, and starts one once it is unlocked in the morning", () =>
    Effect.gen(function* () {
      yield* Effect.promise(() => madeUpBackup(PHONE, 30));
      const midnight = new Date(NOW).setHours(0, 5, 0, 0);
      for (const minutes of [0, 5, 10, 8 * 60]) {
        const locked = madeUpPhone([[PHONE]], [], { unlocked: false });
        const night = run(locked, noArchive, { now: () => midnight + minutes * 60_000 });
        // `locked`, not `quiet`: what the cable trigger waits for the unlock by.
        expect(yield* night.result).toEqual({ kind: "locked", why: "the iPhone is locked: the backup starts once it is unlocked" });
        expect([night.said, night.told, locked.asked.backups]).toEqual([[], [], []]);
      }
      const morning = madeUpPhone([[PHONE]], [SUCCESS]);
      const { result } = run(morning, recordingArchive().layer, { now: () => new Date(NOW).setHours(9, 5, 0, 0) });
      yield* result;
      expect(morning.asked.backups).toHaveLength(1);
    }));

  it.live("fails, starting nothing, when the phone cannot be asked whether it is unlocked, and says so once a day", () =>
    Effect.gen(function* () {
      yield* Effect.promise(() => madeUpBackup(PHONE, 30));
      const asked = () => run(madeUpPhone([[PHONE]], [], { unlocked: "unknown" }), noArchive);
      const first = asked();
      expect((yield* first.result).kind).toBe("failed");
      expect(first.said).toEqual(["iphone-topup failed: could not ask whether the iPhone is unlocked (devicectl device info lockState gave no answer); nothing backed up or imported"]);
      const second = asked();
      yield* second.result;
      expect([first.told, second.told].map((told) => told.map(([id]) => id))).toEqual([["iphone-topup-failed-lock-2026-11-26"], []]);
    }));

  it.live("tells a failure again at the next run when its note could not be sent", () =>
    Effect.gen(function* () {
      yield* Effect.promise(() => madeUpBackup(PHONE, 30));
      const unsent = run(madeUpPhone([[PHONE], []], [UNREACHED]), noArchive, { tell: () => Effect.fail({ message: "no network" }) });
      yield* unsent.result;
      expect(unsent.logged).toContain("could not tell firstmate (iphone-topup-failed-reach-2026-11-26): no network");
      const sent = run(madeUpPhone([[PHONE], []], [UNREACHED]), noArchive);
      yield* sent.result;
      expect(sent.told.map(([id]) => id)).toEqual(["iphone-topup-failed-reach-2026-11-26"]);
    }));

  it.live("tells each stage's failure once a day, so one at another stage the same day is told too", () =>
    Effect.gen(function* () {
      yield* Effect.promise(() => madeUpBackup(PHONE, 30));
      const unreached = () => run(madeUpPhone([[PHONE], []], [UNREACHED]), noArchive);
      const first = unreached();
      yield* first.result;
      const second = unreached();
      yield* second.result;
      const imported = run(madeUpPhone([[PHONE]], [SUCCESS]), recordingArchive({ failImport: true }).layer);
      yield* imported.result;
      expect([first.told, second.told, imported.told].map((told) => told.map(([id]) => id))).toEqual([["iphone-topup-failed-reach-2026-11-26"], [], ["iphone-topup-passcode-2026-11-26", "iphone-topup-failed-import-2026-11-26"]]);
      const next = run(madeUpPhone([[PHONE], []], [UNREACHED], { lastBackup: NOW - 30 * 3_600_000 }), noArchive, { now: () => NOW + 24 * 3_600_000 });
      yield* next.result;
      expect(next.told.map(([id]) => id)).toEqual(["iphone-topup-failed-reach-2026-11-27"]);
    }));

  it.live("counts a try stopped just after it asked for the passcode, and tries again one that never reached the phone", () =>
    Effect.gen(function* () {
      yield* Effect.promise(() => madeUpBackup(PHONE, 30));
      const unreached = run(madeUpPhone([[PHONE], []], [UNREACHED]), noArchive);
      expect((yield* unreached.result).kind).toBe("failed");
      const hung = madeUpPhone([[PHONE]], [{ lines: DROPPED.lines.slice(0, 4), end: { code: null, signal: null }, hangs: true }]);
      const stopped = run(hung, noArchive);
      yield* stopped.result.pipe(Effect.timeoutOption("200 millis"));
      expect(stopped.said.at(-1)).toBe(PASSCODE_LINE);
      expect((yield* run(madeUpPhone([[PHONE]], []), noArchive).result).kind).toBe("quiet");
    }));

  it.live("ends a run whose phone came off the cable mid-backup, saying so, instead of waiting on idevicebackup2 forever, and gives the day's try back", () =>
    Effect.gen(function* () {
      yield* Effect.promise(() => madeUpBackup(PHONE, 30));
      // Listed when found and at the watch's first look, then only now and then, as a phone that has dropped idles.
      const phone = madeUpPhone([[PHONE], [PHONE], [], [], [PHONE], [], []], [{ lines: DROPPED.lines.slice(0, 6), end: { code: null, signal: null }, hangs: true }, SUCCESS]);
      const { result, said } = run(phone, noArchive, { waitMs: 60_000, linkPollMs: 1, linkLostMs: 6 });
      expect((yield* result).kind).toBe("failed");
      expect(phone.asked.stopped).toBe(1);
      expect(phone.asked.backups).toHaveLength(1);
      expect(said.at(-1)).toBe("iphone-topup failed: the backup stopped after 0 s (the iPhone came off the cable: missing at 4 of 6 looks over the last 0 s, and nothing came in that time); nothing imported; the iPhone is off the cable, so plugging it in again tries again");
      const last = JSON.parse(yield* Effect.promise(() => readFile(join(dataDir, STATE_FOLDER, LAST_FILE), "utf8")));
      expect(last).toMatchObject({ kind: "failed" });
      // The bug: on 24 Dec a try the cable ended spent the day's; plugged in again the same day, the phone is backed up.
      expect(JSON.parse(yield* Effect.promise(() => readFile(join(dataDir, STATE_FOLDER, ASKED_FILE), "utf8")))).toEqual({});
      const again = madeUpPhone([[PHONE]], [SUCCESS]);
      expect((yield* run(again, recordingArchive().layer).result).kind).toBe("finished");
      expect(again.asked.backups).toHaveLength(1);
    }));

  it.live("ends a backup left silent by a drop too short to count as the cable pulled", () =>
    Effect.gen(function* () {
      yield* Effect.promise(() => madeUpBackup(PHONE, 30));
      const phone = madeUpPhone([[PHONE], [PHONE], [], [PHONE]], [{ lines: DROPPED.lines.slice(0, 6), end: { code: null, signal: null }, hangs: true }]);
      const { result, said } = run(phone, noArchive, { waitMs: 60_000, linkPollMs: 1, linkLostMs: 6 });
      expect((yield* result).kind).toBe("failed");
      expect(phone.asked.stopped).toBe(1);
      expect(said.at(-1)).toContain("the iPhone dropped off the cable, and nothing came in");
    }));

  // The bug: the 4-hour limit stopped a healthy whole-phone backup at 45% on 24 Dec; one takes about 11 hours.
  it.effect("lets a whole-phone backup run past four hours, saying hours and how it is going, and ends it only on the phone's verdict", () =>
    Effect.gen(function* () {
      yield* Effect.promise(() => madeUpBackup(PHONE, 30, "new"));
      const clock = yield* Effect.clockWith(Effect.succeed);
      const lines = ["Starting backup...", "Requesting backup from device...", "Full backup mode.", `*** ${PASSCODE_PROMPT} ***`, "Receiving files",
        "[=======================                           ]  45% Finished", "[==============                                    ]  27% (48.0 MB/176.2 MB)"];
      const phone = madeUpPhone([[PHONE]], [{ ...SUCCESS, lines, takesMs: 5 * 3_600_000, lastLines: SUCCESS.lines.slice(-2) }]);
      const { result, said } = run(phone, recordingArchive().layer, { now: () => NOW + clock.currentTimeMillisUnsafe(), linkPollMs: 3_600_000, linkLostMs: 3 * 3_600_000 });
      const going = yield* Effect.forkChild(result);
      yield* Deferred.await(phone.asked.begun);
      expect(said).toEqual(["iphone-topup started: backing up the whole iPhone over the cable (its last backup 30 hours ago, and the backup here did not finish), which takes hours; it asks for its passcode within a few minutes", WHOLE_PASSCODE_LINE]);
      yield* TestClock.adjust(4.5 * 3_600_000);
      expect(said).toHaveLength(2);
      const state = JSON.parse(yield* Effect.promise(() => readFile(join(dataDir, STATE_FOLDER, RUNNING_FILE), "utf8"))) as Running;
      expect(state).toMatchObject({ began: new Date(NOW).toISOString(), whole: true, stage: "receiving", percent: 45 });
      yield* TestClock.adjust(0.5 * 3_600_000);
      expect((yield* Fiber.join(going)).kind).toBe("finished");
      expect(said.at(-1)).toMatch(/^iphone-topup finished: backed up the iPhone over the cable in 5 h: /);
      expect(existsSync(join(dataDir, STATE_FOLDER, RUNNING_FILE))).toBe(false);
    }));

  it.live("lets a backup run on while the phone stays listed, though idevicebackup2 says nothing (the phone preparing)", () =>
    Effect.gen(function* () {
      yield* Effect.promise(() => madeUpBackup(PHONE, 30));
      const phone = madeUpPhone([[PHONE]], [{ ...SUCCESS, untilLooks: 12 }]);
      // Judged over 5 looks: silent for longer than that, however slow the machine.
      const { result } = run(phone, recordingArchive().layer, { linkPollMs: 1, linkLostMs: 5 });
      expect((yield* result).kind).toBe("finished");
    }));

  it.live("imports nothing when idevicebackup2 and Status.plist say it finished but the phone did not count it", () =>
    Effect.gen(function* () {
      yield* Effect.promise(() => madeUpBackup(PHONE, 30));
      const phone = madeUpPhone([[PHONE]], [{ ...SUCCESS, counted: false }]);
      const { result, said } = run(phone, noArchive);
      expect((yield* result).kind).toBe("failed");
      expect(said.at(-1)).toBe("iphone-topup failed: idevicebackup2 said the backup succeeded after 0 s, but the iPhone did not count it (it counts its last on 2026-11-24T16:30:00.000Z); nothing imported");
    }));

  // The bug: the encrypted volume the backups are on stays locked after a restart or a replug.
  it.live("unlocks the locked volume the folder of backups links into, then backs up; and starts no backup when it cannot", () =>
    Effect.gen(function* () {
      yield* Effect.promise(() => madeUpBackup(PHONE, 30));
      const link = join(dir, "Backup");
      yield* Effect.promise(() => symlink("/Volumes/Made-up Backup/Backup", link));
      const volume = madeUpVolume(link, backups);
      const unsaved = madeUpPhone([[PHONE]], []);
      const refused = run(unsaved, noArchive, { backups: link, volumePassword: async () => null }, volume.layer);
      expect((yield* refused.result).kind).toBe("failed");
      expect(refused.said).toEqual([`iphone-topup failed: the Made-up Backup volume is locked, and no password for it is saved (npm run module -- friend-map iphone-backup-volume-password save); no backup started`]);
      expect([unsaved.asked.looks, volume.unlocked]).toEqual([0, []]);
      expect(JSON.parse(yield* Effect.promise(() => readFile(join(dataDir, STATE_FOLDER, LAST_FILE), "utf8")))).toMatchObject({ kind: "failed", line: refused.said[0] });
      const saved = madeUpPhone([[PHONE]], [SUCCESS]);
      const unlocked = run(saved, recordingArchive().layer, { backups: link, volumePassword: async () => VOLUME_PASSWORD }, volume.layer);
      expect((yield* unlocked.result).kind).toBe("finished");
      expect(volume.unlocked).toEqual([VOLUME_UUID]);
      expect(saved.asked.backups).toEqual([{ device: PHONE, folder: link }]);
    }));

  it("marks what is written into a backup's folder: a file added to a subfolder or its Snapshot, or one at its top grown", async () => {
    const folder = join(dir, "marked");
    await mkdir(join(folder, "ab"), { recursive: true });
    await writeFile(join(folder, "Manifest.db"), "x");
    const old = new Date(NOW - 3_600_000);
    const age = async () => { for (const path of [folder, join(folder, "ab"), join(folder, "Manifest.db")]) await utimes(path, old, old); };
    await age();
    const first = await folderMark(folder);
    expect(await folderMark(folder)).toBe(first);
    await writeFile(join(folder, "ab", "ab01"), "y");
    const second = await folderMark(folder);
    expect(second).not.toBe(first);
    await mkdir(join(folder, "Snapshot", "cd"), { recursive: true });
    await utimes(join(folder, "Snapshot"), old, old);
    const third = await folderMark(folder);
    await writeFile(join(folder, "Snapshot", "cd", "cd01"), "z");
    expect(await folderMark(folder)).not.toBe(third);
  });

  it.live("imports nothing when idevicebackup2 said it succeeded but the backup's Status.plist did not finish", () =>
    Effect.gen(function* () {
      yield* Effect.promise(() => madeUpBackup(PHONE, 30));
      const phone = madeUpPhone([[PHONE]], [{ ...SUCCESS, finishes: false }]);
      const { result, said } = run(phone, noArchive);
      expect((yield* result).kind).toBe("failed");
      expect(said.at(-1)).toMatch(/^iphone-topup failed: idevicebackup2 said the backup succeeded after 0 s, but its Status\.plist says finished, taken 2026-11-24T16:30:00\.000Z, before this backup began; nothing imported$/);
    }));

  it.live("says a failed import in its line, the backup kept", () =>
    Effect.gen(function* () {
      yield* Effect.promise(() => madeUpBackup(PHONE, 30));
      const archive = recordingArchive({ failImport: true });
      const { result, said } = run(madeUpPhone([[PHONE]], [SUCCESS]), archive.layer);
      expect((yield* result).kind).toBe("failed");
      expect(said.at(-1)).toMatch(/^iphone-topup failed: backed up the iPhone over the cable in 0 s: 2,201 files, .*; but the imports failed at the import of platform-exports\/wechat\/2026-11-26 \(node exited 1: no such connector\)$/);
      expect(archive.ran.map((args) => args[0])).toEqual(["backup", "import"]);
    }));

  it.live("imports the backup's WeChat into an archive, as the runbook does", () =>
    Effect.gen(function* () {
      yield* Effect.promise(() => madeUpBackup(PHONE, 30));
      openArchive(join(dataDir, "modules", "friend-map", "archive.sqlite")).close();
      yield* Effect.promise(() => enable("wechat-ios"));
      const { result, said } = run(madeUpPhone([[PHONE]], [SUCCESS]), archiveCommandsLayer(dataDir));
      expect((yield* result).kind).toBe("finished");
      expect(said.at(-1)).toMatch(/; WeChat imported: \d+ messages, \d+ calls and \d+ attachments new; call history: not in an unencrypted backup; check-data /);
      expect(existsSync(join(dataDir, "platform-exports", "wechat", "2026-11-26"))).toBe(true);
    }), 60_000);

  it.live("imports an encrypted backup's WeChat and its call history into an archive, each switched-on call import in turn", () =>
    Effect.gen(function* () {
      yield* Effect.promise(() => madeUpBackup(PHONE, 30, "finished", PASSWORD));
      openArchive(join(dataDir, "modules", "friend-map", "archive.sqlite")).close();
      for (const id of ["wechat-ios", "call-history", "call-history-discord"]) {
        yield* Effect.promise(() => enable(id));
      }
      // import-status asks the server how its connectors are: never the captain's (it answers nothing here).
      const url = process.env.LIFE_ARCHIVE_URL;
      process.env.LIFE_ARCHIVE_URL = "http://127.0.0.1:1";
      yield* Effect.addFinalizer(() => Effect.sync(() => (url === undefined ? delete process.env.LIFE_ARCHIVE_URL : (process.env.LIFE_ARCHIVE_URL = url))));
      const { result, said } = run(madeUpPhone([[PHONE]], [SUCCESS]), archiveCommandsLayer(dataDir), { password: async () => PASSWORD });
      expect((yield* result).kind).toBe("finished");
      // Apple's 11 (the later copy's: a withheld number, a group call and other apps' calls left out), Discord's 2.
      expect(said.at(-1)).toMatch(/; WeChat imported: \d+ messages, \d+ calls and \d+ attachments new; call history imported: phone and FaceTime 11 new, discord 2 new; check-data /);
      expect(existsSync(join(dataDir, "platform-exports", "calls", "iphone", "2026-11-26", "CallHistory.storedata"))).toBe(true);
    }).pipe(Effect.scoped), 90_000);

  it.live("runs the call history's imports that are switched on, after WeChat's, and says each", () =>
    Effect.gen(function* () {
      yield* Effect.promise(() => madeUpBackup(PHONE, 30, "finished", PASSWORD));
      const archive = recordingArchive({ switchedOn: ["call-history", "call-history-discord", "wechat-ios"] });
      const { result, said } = run(madeUpPhone([[PHONE]], [SUCCESS]), archive.layer, { password: async () => PASSWORD });
      expect((yield* result).kind).toBe("finished");
      expect(archive.ran.map((args) => args.slice(0, 2).join(" "))).toEqual(["backup before-import-iphone", "import wechat-ios", "import-status --json", "import call-history", "import call-history-discord", "check-data"]);
      expect(said.at(-1)).toMatch(/; call history imported: phone and FaceTime 3 new, discord 3 new; check-data found nothing wrong$/);
    }));

  it.live("imports WeChat all the same when the call history's copy fails, saying why", () =>
    Effect.gen(function* () {
      yield* Effect.promise(() => madeUpBackup(PHONE, 30, "finished", PASSWORD));
      // A file where the call history's folders go: its copy cannot be made.
      yield* Effect.promise(async () => {
        await mkdir(join(dataDir, "platform-exports", "calls"), { recursive: true });
        await writeFile(join(dataDir, "platform-exports", "calls", "iphone"), "");
      });
      const archive = recordingArchive({ switchedOn: ["call-history", "wechat-ios"] });
      const { result, said } = run(madeUpPhone([[PHONE]], [SUCCESS]), archive.layer, { password: async () => PASSWORD });
      expect((yield* result).kind).toBe("finished");
      expect(said.at(-1)).toMatch(/; WeChat imported: [^;]+; call history: not copied \([^)]*\); check-data found nothing wrong$/);
      expect(archive.ran.map((args) => args.slice(0, 2).join(" "))).toEqual(["backup before-import-iphone", "import wechat-ios", "check-data"]);
    }));

  it.live("imports the call history all the same when WeChat's copy fails, and fails saying why", () =>
    Effect.gen(function* () {
      yield* Effect.promise(() => madeUpBackup(PHONE, 30, "finished", PASSWORD));
      // That day's WeChat folder, left by an earlier run: never written over, so WeChat's copy is refused.
      yield* Effect.promise(() => mkdir(join(dataDir, "platform-exports", "wechat", "2026-11-26"), { recursive: true }));
      const archive = recordingArchive({ switchedOn: ["call-history", "wechat-ios"] });
      const { result, said } = run(madeUpPhone([[PHONE]], [SUCCESS]), archive.layer, { password: async () => PASSWORD });
      expect((yield* result).kind).toBe("failed");
      expect(said.at(-1)).toMatch(/; but WeChat was not copied out of the backup \([^)]*wechat\/2026-11-26 is already there; it is never written over\); call history imported: phone and FaceTime 3 new; check-data found nothing wrong$/);
      expect(archive.ran.map((args) => args.slice(0, 2).join(" "))).toEqual(["backup before-import-iphone", "import-status --json", "import call-history", "check-data"]);
    }));

  it.live("imports WeChat and leaves that day's call history as it is when an extract-calls by hand took it already", () =>
    Effect.gen(function* () {
      yield* Effect.promise(() => madeUpBackup(PHONE, 30, "finished", PASSWORD));
      const day = join(dataDir, "platform-exports", "calls", "iphone", "2026-11-26");
      yield* Effect.promise(() => mkdir(day, { recursive: true }));
      const archive = recordingArchive({ switchedOn: ["call-history", "wechat-ios"] });
      const { result, said } = run(madeUpPhone([[PHONE]], [SUCCESS]), archive.layer, { password: async () => PASSWORD });
      expect((yield* result).kind).toBe("finished");
      expect(said.at(-1)).toMatch(/; WeChat imported: [^;]+; call history: that day's copy was there already, so not copied or imported again; check-data found nothing wrong$/);
      expect(archive.ran.map((args) => args.slice(0, 2).join(" "))).toEqual(["backup before-import-iphone", "import wechat-ios", "check-data"]);
      expect(yield* Effect.promise(() => readdir(day))).toEqual([]);
    }));

  it.live("fails at the copy out of an encrypted backup whose password it was not given, importing nothing", () =>
    Effect.gen(function* () {
      yield* Effect.promise(() => madeUpBackup(PHONE, 30, "finished", PASSWORD));
      const archive = recordingArchive();
      const { result, said } = run(madeUpPhone([[PHONE]], [SUCCESS]), archive.layer, { password: async () => "not the made-up words" });
      expect((yield* result).kind).toBe("failed");
      expect(said.at(-1)).toMatch(/; but the imports failed at the copy out of the backup \(the password does not open the iPhone's backup: type the right one, or, if the wrong one is saved, save the right one \(npm run module -- friend-map iphone-backup-password save\)\)$/);
      expect(archive.ran).toEqual([]);
    }));

  it.live("leaves a run that is still going to it", () =>
    Effect.gen(function* () {
      yield* Effect.promise(() => madeUpBackup(PHONE, 30));
      yield* Effect.promise(async () => {
        await mkdir(join(dataDir, STATE_FOLDER), { recursive: true });
        // This process's parent is alive, and is no run of this test.
        await writeFile(join(dataDir, STATE_FOLDER, "lock"), String(process.ppid));
      });
      const phone = madeUpPhone([[PHONE]], []);
      const { result, said } = run(phone, noArchive);
      expect(yield* result).toEqual({ kind: "quiet", why: "a top-up is still going: leaving it to that one" });
      expect(said).toEqual([]);
    }));
});

const VOLUME_UUID = "6F1C2E8A-3B4D-4E5F-8A9B-0C1D2E3F4A5B";
const VOLUME_PASSWORD = "made-up volume words";

/**
 * A made-up locked volume named Made-up Backup, which the folder of backups `link` leads into: unlocked with
 * VOLUME_PASSWORD, as diskutil mounts it, the link leads to `real`.
 */
function madeUpVolume(link: string, real: string) {
  const unlocked: string[] = [];
  const layer = Layer.succeed(Volumes, {
    state: (name) => Effect.succeed(name === "Made-up Backup" ? { uuid: VOLUME_UUID, locked: unlocked.length === 0 } : null),
    unlock: (uuid, password) =>
      password !== VOLUME_PASSWORD ? Effect.fail(new RunFailed({ message: "diskutil exited 1: Passphrase incorrect or user does not exist", code: 1 }))
      : Effect.promise(async () => {
          unlocked.push(uuid);
          await rm(link);
          await symlink(real, link);
        }),
    opens: () => Effect.die("no password should be checked"),
  });
  return { unlocked, layer };
}

/** Archive commands that record what they were asked, and answer as the runbook's would, an import made to fail when asked. */
function recordingArchive({ failImport = false, switchedOn = [] as string[] } = {}) {
  const ran: string[][] = [];
  const layer = Layer.succeed(ArchiveCommands, {
    coversTo: Effect.die("import-status should not run"),
    archive: (args: string[]) =>
      Effect.suspend(() => {
        ran.push(args);
        if (args[0] === "backup") return Effect.succeed("Backed up to /made-up/backups/2026-11-26T093000-before-import-wechat.core.sqlite (1.0 MB)\n");
        if (failImport) return Effect.fail(new RunFailed({ message: "node exited 1: no such connector", code: 1 }));
        if (args[0] === "import-status") {
          const row = (connector: string) => ({ connector, enabled: switchedOn.includes(connector) });
          return Effect.succeed(JSON.stringify({ used: [row("wechat-ios"), row("call-history")], unused: [row("call-history-discord"), row("call-history-messenger")] }));
        }
        return Effect.succeed("Messages: 812 new (800 usable, 12 unsent), 0 changed, 0 already had, 0 duplicate records collapsed.\nCalls: 3 new, 0 changed, 0 already had.\nReactions: 0 new. Attachments: 140 new, 0 changed; this source had 140 files and lacked 0.\n");
      }),
    checkData: Effect.sync(() => (ran.push(["check-data"]), { ok: true, problems: 0 })),
  });
  return { ran, layer };
}

