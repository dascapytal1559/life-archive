// An archive on a locked volume, without one: what diskutil's own answers mean, that a folder in the volume's place is
// never taken for it, and that a command, a scheduled agent and a sign-in on it say it is locked or wait. The answers are
// diskutil's own for a made-up encrypted disk image, cut to the keys read. What needs a volume (its unlock, the mount
// point that refuses writes) is proved on such an image by hand, as docs/locked-volume.md says.

import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect, Fiber } from "effect";
import { TestClock } from "effect/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { REPO } from "../dataHome.ts";
import { passwordStore } from "../archive/nasPassword.ts";
import { launchdPlist, type LaunchAgent, usbEventPlist } from "../jobs.ts";
import { secretTexts } from "../keychain.ts";
import { keychainAsked } from "../fixtures/noKeychain.ts";
import { clearOldTemporary, workIn } from "./onVolume.ts";
import { untilFolder, untilOpen } from "./untilOpen.ts";
import { isOpen, refuseOutside, stateFrom, volumeFolders, volumeOn, type VolumeState } from "./volume.ts";

vi.mock("../childProcess.ts", async (original) => (await import("../fixtures/noKeychain.ts")).withNoKeychain(await original()));

/** Where another disk is mounted, as far as the file system says: a test can mount none. */
const otherDisks = vi.hoisted(() => new Set<string>());
vi.mock("node:fs", async (original) => {
  const fs = await original<typeof import("node:fs")>();
  const lstatSync = ((path: string, options?: { throwIfNoEntry?: boolean }) => {
    const there = fs.lstatSync(path, options);
    if (there && [...otherDisks].some((at) => `${path}/`.startsWith(`${at}/`))) there.dev += 1;
    return there;
  }) as typeof fs.lstatSync;
  return { ...fs, lstatSync };
});

const UUID = "ED1CF3CD-C741-4B22-8845-C066F393A5FD";
/** No disk is ever named so, so nothing can be mounted there. */
const NOWHERE = "/Volumes/Made-up archive with no disk";

let folder: string;

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "life-archive-volume-"));
});

afterEach(() => {
  vi.unstubAllEnvs();
  otherDisks.clear();
  rmSync(folder, { recursive: true, force: true });
  expect(keychainAsked.splice(0)).toEqual([]);
});

const answer = (keys: string): string => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
${keys}
</dict>
</plist>
`;
const told = ({ encrypted = true, locked = false, at = "", uuid = UUID }: { encrypted?: boolean; locked?: boolean; at?: string; uuid?: string }): string =>
  answer(`	<key>Encryption</key>
	<${encrypted}/>
	<key>EncryptionThisVolumeProper</key>
	<${encrypted}/>
	<key>Locked</key>
	<${locked}/>
	<key>MountPoint</key>
	<string>${at}</string>
	<key>VolumeUUID</key>
	<string>${uuid}</string>`);

describe("what diskutil says of the volume", () => {
  const volume = volumeOn(UUID, "/Volumes/LabArchive/life-archive", "darwin");
  const state = (xml: string) => stateFrom(xml, volume);

  it("is open only when it is encrypted and mounted in its own place", () => {
    expect(state(told({ at: "/Volumes/LabArchive" }))).toEqual({ is: "open" });
    expect(state(told({ at: "/Volumes/LabArchive 1" }))).toEqual({ is: "elsewhere", at: "/Volumes/LabArchive 1" });
    expect(state(told({ encrypted: false, at: "/Volumes/LabArchive" }))).toEqual({ is: "no-passphrase", mounted: true });
  });

  it("is told from one with no passphrase that another disk keeps out of its place, which no passphrase may be set on", () => {
    expect(state(told({ encrypted: false, at: "/Volumes/LabArchive 1" }))).toEqual({ is: "elsewhere", at: "/Volumes/LabArchive 1" });
  });

  it("is locked only when diskutil says so: unmounted with its key held, no passphrase has been asked", () => {
    expect(state(told({ locked: true }))).toEqual({ is: "locked" });
    expect(state(told({ locked: false }))).toEqual({ is: "unmounted" });
  });

  it("is missing when diskutil finds none, or answers for another", () => {
    expect(state(told({ at: "/Volumes/LabArchive", uuid: "11111111-2222-3333-4444-555555555555" }))).toEqual({ is: "missing" });
    expect(state(answer("	<key>Error</key>\n	<true/>\n	<key>ErrorMessage</key>\n	<string>Could not find disk: x</string>"))).toEqual({ is: "missing" });
    expect(state("")).toEqual({ is: "missing" });
  });
});

describe("the setting", () => {
  it("is refused off a Mac, with no UUID, or with the archive's folder on no volume of its own", () => {
    expect(() => volumeOn(UUID, "/Volumes/Archive/data", "linux")).toThrow("not a Mac");
    expect(() => volumeOn("Archive", "/Volumes/Archive/data", "darwin")).toThrow("not a volume's UUID");
    for (const data of ["/home/sample/data", "/Volumes/Archive", "/Volumes"]) expect(() => volumeOn(UUID, data, "darwin"), data).toThrow("LIFE_ARCHIVE_DATA must then be a folder on that volume");
  });

  it("is refused with the archive's folder in the working files' own, in any case of its name", () => {
    for (const data of ["/Volumes/Archive/.life-archive", "/Volumes/Archive/.Life-Archive/tmp"]) expect(() => volumeOn(UUID, data, "darwin"), data).toThrow("is for its working files");
  });
});

it("is refused with a name the commands that must hold it could not, before anything is kept there", () => {
  for (const name of ["Sample's Archive", 'The "Archive"', "Archive\\1"]) expect(() => volumeOn(UUID, `/Volumes/${name}/data`, "darwin"), name).toThrow("may hold no quote");
  expect(volumeOn(UUID, "/Volumes/Made-up Archive (2)/data", "darwin").root).toBe("/Volumes/Made-up Archive (2)");
});

it("is not open while a plain folder is in its place, and diskutil is not asked", () => {
  const root = join(folder, "LabArchive");
  const asked = vi.fn((): VolumeState => ({ is: "open" }));
  expect(isOpen({ uuid: UUID, root }, asked)).toBe(false);
  mkdirSync(root);
  expect(isOpen({ uuid: UUID, root }, asked)).toBe(false);
  expect(asked).not.toHaveBeenCalled();
});

// The owner's ask: an encrypted volume, and nothing written in its place. /dev is a disk of its own on every system the
// tests run on, so it stands for whatever is mounted at the archive's place.
it("is open only when diskutil says that very volume is, whatever is mounted in its place, and is then asked no more", () => {
  const volume = { uuid: "AAAAAAAA-0000-4000-8000-000000000001", root: "/dev" };
  const states: VolumeState[] = [{ is: "no-passphrase", mounted: true }, { is: "elsewhere", at: "/Volumes/LabArchive 1" }, { is: "locked" }, { is: "unmounted" }, { is: "missing" }];
  for (const state of states) expect(isOpen(volume, () => state), state.is).toBe(false);
  const asked = vi.fn((): VolumeState => ({ is: "open" }));
  expect([isOpen(volume, asked), isOpen(volume, asked)]).toEqual([true, true]);
  expect(asked).toHaveBeenCalledTimes(1);
  // One seen open is no word for another.
  expect(isOpen({ ...volume, uuid: UUID }, () => ({ is: "locked" }))).toBe(false);
});

// The owner's ask: every agent waits for the volume, and nothing is written in its place. The volume just set up has no
// archive on it for as long as its owner takes, and another disk can come to its place meanwhile. Two disks of the
// system's own stand for them, reached through a link that is moved from one to the other.
it("lets nothing go on when another disk took the volume's place while the archive's folder was waited for", async () => {
  const [volume, archive] = [{ uuid: "AAAAAAAA-0000-4000-8000-000000000002", root: join(folder, "LabArchive") }, join(folder, "life-archive")];
  let there = "";
  const mount = (disk: string) => {
    symlinkSync((there = disk), join(folder, "next"));
    renameSync(join(folder, "next"), volume.root);
  };
  const state = (): VolumeState => (there === "/dev" ? { is: "open" } : { is: "elsewhere", at: "/Volumes/LabArchive 1" });
  mount("/dev");
  await Effect.runPromise(
    Effect.gen(function* () {
      const waiting = yield* Effect.forkChild(untilOpen(volume, archive, state), { startImmediately: true });
      yield* TestClock.adjust("1 minute");
      expect(waiting.pollUnsafe()).toBeUndefined();
      mount(process.platform === "darwin" ? "/" : "/proc");
      mkdirSync(archive);
      yield* TestClock.adjust("10 minutes");
      expect(waiting.pollUnsafe()).toBeUndefined();
      mount("/dev");
      yield* TestClock.adjust("1 minute");
      yield* Fiber.join(waiting);
    }).pipe(Effect.provide(TestClock.layer())),
  );
});

// The owner's ask: the data on an encrypted volume. One decrypted where it is mounted stays the same folder of the same disk.
it("lets nothing go on when the volume was decrypted, or is being set up again, while the archive's folder was waited for", async () => {
  const volume = { uuid: "AAAAAAAA-0000-4000-8000-000000000003", root: "/dev" };
  const archive = join(folder, "life-archive");
  let state: VolumeState = { is: "open" };
  const asked = vi.fn(() => state);
  await Effect.runPromise(
    Effect.gen(function* () {
      const waiting = yield* Effect.forkChild(untilOpen(volume, archive, asked), { startImmediately: true });
      yield* TestClock.adjust("10 minutes");
      expect(asked).toHaveBeenCalledTimes(1);
      state = { is: "no-passphrase", mounted: true };
      mkdirSync(archive);
      yield* TestClock.adjust("10 minutes");
      expect(waiting.pollUnsafe()).toBeUndefined();
      state = { is: "open" };
      yield* TestClock.adjust("1 minute");
      yield* Fiber.join(waiting);
    }).pipe(Effect.provide(TestClock.layer())),
  );
});

// The owner's ask: an unlock that comes after a missed backup runs it then. An archive only now moved in, its copied
// status an old one, missed none: its backup is not set up yet.
it.each([["was there as the volume opened", true], ["is moved in later", false]])("tells an archive that %s from the other", async (_when, there) => {
  const volume = { uuid: "AAAAAAAA-0000-4000-8000-000000000004", root: "/dev" };
  const archive = join(folder, "life-archive");
  if (there) mkdirSync(archive);
  const wasThere = Effect.gen(function* () {
    const waiting = yield* Effect.forkChild(untilFolder(volume, archive, () => {}, () => ({ is: "open" })), { startImmediately: true });
    yield* TestClock.adjust("1 minute");
    if (!there) mkdirSync(archive);
    yield* TestClock.adjust("1 minute");
    return yield* Fiber.join(waiting);
  });
  expect(await Effect.runPromise(wasThere.pipe(Effect.provide(TestClock.layer())))).toBe(there);
});

// The owner's ask: the archive on the encrypted volume, its sign-ins beside it there and in no backup of it.
describe("the archive's folder", () => {
  const volume = () => ({ uuid: UUID, root: join(folder, "LabArchive") });
  const archive = () => join(folder, "LabArchive", "life-archive");
  beforeEach(() => mkdirSync(join(folder, "LabArchive", ".life-archive", "tmp"), { recursive: true }));

  it.each([
    ["off the volume", () => symlinkSync("/dev", archive())],
    ["beside the volume", () => (mkdirSync(join(folder, "elsewhere")), symlinkSync("../elsewhere", archive()))],
    ["to the volume itself, its sign-ins with it", () => symlinkSync(".", archive())],
    ["into the working files", () => symlinkSync(".life-archive/tmp", archive())],
    ["to nothing", () => symlinkSync("gone", archive())],
  ])("is refused when it is a link that leads %s", (_where, link) => {
    link();
    expect(() => refuseOutside(volume(), archive())).toThrow("it leads elsewhere");
  });

  it("is refused when a folder above it is a link off the volume, before it is made too", () => {
    symlinkSync("/dev", join(folder, "LabArchive", "data"));
    expect(() => refuseOutside(volume(), join(folder, "LabArchive", "data", "life-archive"))).toThrow("it leads elsewhere");
  });

  it("is refused when another disk is mounted at it, inside the volume", () => {
    expect(() => refuseOutside({ uuid: UUID, root: "/" }, "/dev")).toThrow("it leads elsewhere");
  });

  it("is taken as a folder of its own there, made or not, or a link to one", () => {
    const taken = (path: string) => expect(() => refuseOutside(volume(), path), path).not.toThrow();
    taken(archive());
    mkdirSync(join(folder, "LabArchive", "data", "archive"), { recursive: true });
    taken(join(folder, "LabArchive", "data", "archive"));
    symlinkSync("data/archive", archive());
    taken(archive());
  });
});

// The owner's ask: temporary files and Codex's folder on the volume, beside whatever else its owner keeps there.
describe("the working files' own folder", () => {
  const on = () => volumeFolders({ uuid: UUID, root: folder });

  it("is made its owner's alone, and holds the temporary files and Codex's home, its sign-in too", () => {
    const env: NodeJS.ProcessEnv = { CODEX_SQLITE_HOME: "/elsewhere" };
    workIn(on(), env);
    expect(env).toEqual({ TMPDIR: join(folder, ".life-archive/tmp"), CODEX_HOME: join(folder, ".life-archive/codex"), CODEX_SQLITE_HOME: join(folder, ".life-archive/codex") });
    expect(readdirSync(join(folder, ".life-archive")).sort()).toEqual(["codex", "logs", "tmp"]);
  });

  it.each([".life-archive", ".life-archive/tmp"])("is refused when %s is a link to a folder of something else's, which would be cleared", (name) => {
    const other = join(folder, "someone else's");
    mkdirSync(other);
    if (name !== ".life-archive") mkdirSync(join(folder, ".life-archive"));
    symlinkSync(other, join(folder, name));
    expect(() => workIn(on(), {})).toThrow("must be a folder of this account's own");
    expect(readdirSync(other)).toEqual([]);
  });

  /** onVolume.ts loaded anew: the tests' setup has loaded it, by the file system as it is. */
  const besideOtherDisks = () => (vi.resetModules(), import("./onVolume.ts"));

  it.each([".life-archive", ".life-archive/tmp", ".life-archive/codex", ".life-archive/logs"])("is refused when another disk is mounted at %s", async (name) => {
    const { workIn } = await besideOtherDisks();
    mkdirSync(join(folder, name), { recursive: true });
    otherDisks.add(join(folder, name));
    const env: NodeJS.ProcessEnv = {};
    expect(() => workIn(on(), env)).toThrow("must be a folder of this account's own on the archive's volume itself");
    expect([env, readdirSync(join(folder, name))]).toEqual([{}, []]);
  });

  it("is cleared around another disk mounted in it, whose files stay", async () => {
    const { clearOldTemporary, workIn } = await besideOtherDisks();
    const { temporary } = on();
    workIn(on(), {});
    mkdirSync(join(temporary, "left", "disk"), { recursive: true });
    mkdirSync(join(temporary, "left", "folder"));
    for (const file of ["left/disk/kept", "left/folder/old", "left/old"]) writeFileSync(join(temporary, file), "made up");
    otherDisks.add(join(temporary, "left", "disk"));
    clearOldTemporary(on(), Date.now() + 60_000);
    expect(readdirSync(temporary, { recursive: true }).sort()).toEqual(["left", "left/disk", "left/disk/kept"]);
  });

  it("is cleared of what a restart left, through no link, and nothing beside it is", () => {
    const { temporary } = on();
    workIn(on(), {});
    mkdirSync(join(folder, "tmp"));
    const beside = join(folder, "tmp", "someone's own");
    writeFileSync(beside, "made up");
    writeFileSync(join(temporary, "old"), "made up");
    symlinkSync(beside, join(temporary, "link"));
    symlinkSync(join(folder, "gone"), join(temporary, "link to nothing"));
    // A file's change time cannot be set back, so the start is put after these and before the next.
    const start = Date.now() + 60_000;
    writeFileSync(join(temporary, "new"), "made up");
    utimesSync(join(temporary, "new"), new Date(start + 1000), new Date(start + 1000));
    clearOldTemporary(on(), start);
    expect(readdirSync(temporary)).toEqual(["new"]);
    expect(readFileSync(beside, "utf8")).toBe("made up");
  });
});

// The owner's ask: every job, command and agent's call that needs the archive waits or says it is locked, and writes
// nothing; an install with no locked volume stays as it was.
describe.skipIf(process.platform !== "darwin")("while it is locked", () => {
  const LOCKED = { LIFE_ARCHIVE_VOLUME: UUID, LIFE_ARCHIVE_DATA: `${NOWHERE}/life-archive`, LIFE_ARCHIVE_ALLOWED_HOSTS: "your-mac.tail1234.ts.net:8443" };
  const onVolume = () => Object.entries(LOCKED).forEach(([name, value]) => vi.stubEnv(name, value));

  it.each(["server/archive/cli.ts", "server/check-data.ts", "server/main.ts"])("%s says so in one sentence, with where to unlock it", (file) => {
    const ran = spawnSync(process.execPath, ["--no-warnings", join(REPO, file)], { cwd: folder, encoding: "utf8", input: "", timeout: 25_000, env: { ...LOCKED, HOME: folder, PATH: "" } });
    expect(ran.stderr).toBe("The archive is locked, so nothing was read or written: unlock it at https://your-mac.tail1234.ts.net:8443/life-archive/.\n");
    expect(ran.status).toBe(2);
    expect(readdirSync(folder)).toEqual([]);
  });

  // A volume just made has no passphrase until the page sets it, and the page is this agent's.
  it("the server's agent can still be installed, with the page that unlocks it", () => {
    const ran = spawnSync(process.execPath, ["--no-warnings", join(REPO, "server/keep-running.ts"), "install", "--dry-run"], { cwd: folder, encoding: "utf8", input: "", timeout: 25_000, env: { ...LOCKED, HOME: folder, PATH: "" } });
    expect([ran.status, ran.stderr]).toEqual([0, ""]);
    expect(ran.stdout).toMatch(/\/server\/volume\/when-open\.ts<\/string>.*<string>--page<\/string>.*<string>server\/main\.ts<\/string><\/array>/);
    expect(readdirSync(folder)).toEqual([]);
  });

  it("a sign-in there reads as locked, never as none, which would ask for a new one", async () => {
    onVolume();
    const read = await Effect.runPromise(Effect.result(secretTexts("life-archive-polar").read("token")));
    expect(read._tag === "Failure" && read.failure.message).toContain("The archive is locked");
    // The NAS backup's too, whose `init` would otherwise make a second password for a backup only the first one opens.
    for (const asked of [passwordStore().has(), passwordStore().store("made-up-password")]) {
      const backup = await Effect.runPromise(Effect.result<unknown, { message: string }, never>(asked));
      expect(backup._tag === "Failure" && backup.failure.message).toContain("The archive is locked");
    }
  });

  it("an agent waits through when-open.ts with its log on the volume, and with no volume runs its command itself", () => {
    const agent: LaunchAgent = { label: "local.life-archive-made-up", comment: "made up", program: ["/srv/node", "job.ts"], repo: "/srv/archive", path: "/usr/bin", schedule: { hour: 6, minute: 0 }, logFile: `${NOWHERE}/logs/made-up.log` };
    expect(launchdPlist(agent)).toContain("/life-archive-made-up</string><string>/srv/node</string><string>job.ts</string></array>");
    onVolume();
    const waiting = launchdPlist(agent);
    expect(waiting).toContain(`/server/volume/when-open.ts</string><string>--log</string><string>${NOWHERE}/logs/made-up.log</string><string>--</string><string>/srv/node</string><string>job.ts</string></array>`);
    // launchd opens this before the volume is there.
    expect(waiting).toMatch(/<key>StandardOutPath<\/key><string>[^<]*\/Library\/Logs\/LifeArchive\/made-up\.log<\/string>/);
    expect(launchdPlist({ ...agent, whileLocked: "serve the page" })).toContain("<string>--page</string><string>--backup</string><string>local.life-archive-nas-backup</string><string>--</string>");
    // An agent a phone plugged in starts opens its log first too.
    const { schedule: _none, ...plugged } = agent;
    expect(usbEventPlist(plugged, { vendor: 1452, product: 4776 })).toMatch(/<key>StandardOutPath<\/key><string>[^<]*\/Library\/Logs\/LifeArchive\/made-up\.log<\/string><key>StandardErrorPath<\/key><string>[^<]*\/Library\/Logs\/LifeArchive\/made-up\.log<\/string>/);
  });
});
