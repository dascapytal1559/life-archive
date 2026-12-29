import { spawn, spawnSync } from "node:child_process";
import { existsSync, writeFileSync } from "node:fs";
import { chmod, cp, mkdir, mkdtemp, readdir, readFile, readlink, realpath, rename, rm, stat, symlink, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { Effect, Fiber } from "effect";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { runPromise } from "../effectRuntime.ts";
import { copyTestRepository } from "../fixtures/resticRepository.ts";
import { launcherPath } from "../jobs.ts";
import { GARDEN_STORE, installGarden, installGardenIn } from "../fixtures/garden.ts";
import { MODULES_FOLDER_ENV } from "../modules/installed.ts";
import { integrityCheck } from "./backups.ts";
import {
  backupSummary, backupTargets, findRestic, FolderRepository, forgetResult, initRepository, KEYCHAIN_ACCOUNT, KEYCHAIN_SERVICE, KeychainPasswordStore,
  LAUNCHD_LABEL, NAS_HOSTS, nasLine, NasRepository, newPassword, OTHER_FOLDERS, type PasswordStore, plist, reachNas, readNasStatus, recordNasFailure, REPOSITORY_PATH, Restic, runNasBackup, SNAPSHOT_TAG,
  snapshotTranscripts, STAGING, TRANSCRIPTS_TAG, verifiedWhole, verifyNasBackup,
} from "./nasBackup.ts";
import { ARCHIVE_EXCLUDES, archiveExcludes, foreverFolders } from "./nasKept.ts";
import { CALENDAR_FILE, openCalendar } from "../calendar/db.ts";
import { mirrorFolder } from "./nasMirror.ts";
import { modulesNightly, runNight } from "./nasNight.ts";
import { ContentLog } from "./contentLog.ts";
import { nightlyModules } from "../modules/loader.ts";
import { loadSettings, SETTINGS_FILE } from "../settings.ts";

const DAY = 86_400_000;
/** A made-up module's database (the orchard's), in its module's folder: its path in the archive's folder, and in a snapshot. */
const ORCHARD_DB = "modules/orchard/archive.sqlite";
// 03:00 in Melbourne (UTC+11 in October).
const NIGHT = Date.parse("2026-10-16T03:00:00+11:00");

const resticBin = (() => {
  try {
    return findRestic();
  } catch {
    return null;
  }
})();

/** A password in a file of the test's folder, read with cat. */
class FilePasswordStore implements PasswordStore {
  readonly command: string;
  readonly file: string;
  constructor(file: string) {
    this.file = file;
    this.command = `cat ${file}`;
  }
  has(): Effect.Effect<boolean> {
    return Effect.sync(() => existsSync(this.file));
  }
  store(password: string): Effect.Effect<void> {
    return Effect.promise(() => writeFile(this.file, password));
  }
}

let root: string;
let dataDir: string;
let restic: Restic;

// One repository with a cheap key, copied for each test that needs one (server/fixtures/resticRepository.ts): restic
// derives its key for each command it runs, about half a CPU-second with the key init makes, and this file runs some
// 440 commands.
let template: string;
beforeAll(async () => {
  template = await mkdtemp(join(tmpdir(), "life-archive-nas-template-"));
  if (resticBin) await copyTestRepository(resticBin, template);
}, 60_000);
afterAll(() => rm(template, { recursive: true, force: true }));

/** The made repository, as this test's. */
async function madeRepository(): Promise<void> {
  await cp(join(template, "repo"), join(root, "repo"), { recursive: true });
  await cp(join(template, "password"), join(root, "password"));
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "life-archive-nas-"));
  dataDir = join(root, "data");
  // The modules of this checkout, as every run below loads them unless it names its own: the chronicle alone.
  vi.stubEnv(MODULES_FOLDER_ENV, join(await checkoutWith({ chronicle: CHRONICLE }, "chronicle-checkout"), "modules"));
  // A made-up archive's folder: the core's database at its root and a made-up module's (the orchard's) in its module's
  // folder, each in WAL mode with a write not yet checkpointed, as the server leaves them.
  await mkdir(join(dataDir, "modules", "orchard"), { recursive: true });
  const core = new DatabaseSync(join(dataDir, "core.sqlite"));
  core.exec("PRAGMA journal_mode = WAL; PRAGMA wal_autocheckpoint = 0; CREATE TABLE event (id INTEGER PRIMARY KEY, kind TEXT)");
  core.prepare("INSERT INTO event (kind) VALUES (?)").run("llm_session");
  const db = new DatabaseSync(join(dataDir, ORCHARD_DB));
  db.exec("PRAGMA journal_mode = WAL; PRAGMA wal_autocheckpoint = 0; CREATE TABLE person (id INTEGER PRIMARY KEY, name TEXT)");
  db.prepare("INSERT INTO person (name) VALUES (?)").run("Ada Sample");
  dbs.push(core, db);
  await put("platform-exports/whatsapp/2026-10-06/photo.jpg", "made-up photo");
  await put("connectors/telegram.json", "{}");
  await put("modules/chronicle/llm/claude-code/project/session.jsonl", "{}\n");
  await put("backups/2026-10-15T181442-before-x.sqlite", "a 48-hour copy");
  await put("archive/.spool/events.jsonl", "scratch");
  await put("export-browser/profile/Default/Cookies", "live sign-ins");
  await put("archive/repoint-20261005T061615Z.jsonl", "{}");
  await put("archive.sqlite.bak-1", "an old hand-made copy");
  if (resticBin) restic = new Restic(resticBin, new FolderRepository(join(root, "repo")), new FilePasswordStore(join(root, "password")), ["--no-cache", "--no-lock"]);
});

const dbs: DatabaseSync[] = [];
afterEach(async () => {
  vi.unstubAllEnvs();
  for (const db of dbs.splice(0)) db.close();
  await rm(root, { recursive: true, force: true });
});

async function put(path: string, text: string, under = dataDir): Promise<void> {
  await mkdir(join(under, path, ".."), { recursive: true });
  await writeFile(join(under, path), text);
}

/**
 * A made-up store shaped like rituals': a folder holding a SQLite database in rollback-journal mode, its own backups and
 * a link out; returned with a write begun and not committed, so its -journal is there while the run copies it.
 */
async function greenhouseStore(): Promise<{ folder: string; pending: DatabaseSync }> {
  const folder = join(root, "greenhouse", "data");
  await mkdir(folder, { recursive: true });
  const db = new DatabaseSync(join(folder, "ritual.sqlite3"));
  db.exec("PRAGMA journal_mode = DELETE; CREATE TABLE ritual (id INTEGER PRIMARY KEY, title TEXT)");
  db.prepare("INSERT INTO ritual (title) VALUES (?)").run("Morning walk");
  db.exec("BEGIN IMMEDIATE");
  db.prepare("INSERT INTO ritual (title) VALUES (?)").run("not yet committed");
  dbs.push(db);
  await put("views/today.json", "{}", folder);
  await put("backups/ritual-20261016T031953-bb18b3d0.sqlite3", "its own copy", folder);
  await symlink(join(dataDir, "connectors"), join(folder, "journals"));
  return { folder, pending: db };
}

const SDK = new URL("../../sdk/server.ts", import.meta.url).href;

/**
 * A made-up checkout under the test's folder (`name`) whose modules/ holds the modules given, each by its id and what
 * its defineModule declares beside its id and SDK major (JavaScript text, given Effect).
 */
async function checkoutWith(modules: Record<string, string>, name = "checkout"): Promise<string> {
  const checkout = join(root, name);
  for (const [id, declares] of Object.entries(modules)) {
    await put("package.json", JSON.stringify({ name: "made-up", private: true, lifeArchive: true }), join(checkout, "modules", id));
    await put("module.ts", `import { defineModule, Effect } from ${JSON.stringify(SDK)};\nexport default defineModule({ id: ${JSON.stringify(id)}, ${declares} });\n`, join(checkout, "modules", id));
  }
  return checkout;
}

/** A made-up module keeping its transcripts and its copies of conversations for ever in its folder (as the AI usage module keeps transcripts/ and llm/). */
const CHRONICLE = `backup: { databases: [], forever: ["transcripts", "llm"] }`;

/** A made-up module keeping a folder elsewhere (its owner's notes, in a cloud drive and linked from there): the folder its settings name, "Vault" unless they name one. */
const KEEPER = `backup: { databases: [], keptElsewhere: (from) => [from.moduleSettings.keeper?.folder ?? "Vault"] }`;

/** A made-up module keeping a notebook in its own database, which its nightly work writes a line into (or, in a dry run, says it would). */
const NOTEBOOK = `database: { file: "notebook.sqlite", migrations: ["CREATE TABLE night (at TEXT)"] },
  nightly: ({ db }, { log, dryRun }) => Effect.sync(() => {
    if (dryRun) return log("notebook: would note tonight");
    db.prepare("INSERT INTO night (at) VALUES (?)").run("tonight");
    log("notebook: noted tonight");
  })`;

/** The files in a snapshot, from its root. */
async function snapshotFiles(snapshot = "latest"): Promise<string[]> {
  const lines = JSON.parse(`[${(await runPromise(restic.run(["ls", "--json", snapshot]))).trim().split("\n").join(",")}]`) as { type?: string; path?: string; struct_type?: string }[];
  return lines.filter((l) => l.struct_type === "node" && l.type === "file").map((l) => l.path!).sort();
}

describe.skipIf(!resticBin)("the archive's folder moved out of the checkout", { timeout: 60_000 }, () => {
  it("carries on the same snapshots: nothing of the archive's read again, the other folders side by side, one retention", async () => {
    await madeRepository();
    const checkout = join(root, "Projects", "life-archive");
    await mkdir(checkout, { recursive: true });
    const before = join(checkout, "data");
    await rename(dataDir, before);
    await put("data/ritual.sqlite3", "not a database, and not named one here", join(root, "Projects", "greenhouse"));
    await put("old.txt", "kept", join(root, "Projects", "orchard"));
    const otherFolders = [{ folder: join(root, "Projects", "greenhouse", "data"), exclude: [] }, { folder: join(root, "Projects", "orchard"), exclude: [] }];
    await runPromise(runNasBackup({ dataDir: before, restic, otherFolders, now: NIGHT - DAY }));
    expect(await snapshotFiles()).toContain("/greenhouse/data/ritual.sqlite3");

    const after = join(root, "life-archive-data");
    await rename(before, after);
    const result = await runPromise(runNasBackup({ dataDir: after, restic, otherFolders, now: NIGHT }));

    const files = await snapshotFiles();
    expect(files).toContain("/platform-exports/whatsapp/2026-10-06/photo.jpg");
    expect(files).toEqual(expect.arrayContaining(["/Projects/greenhouse/data/ritual.sqlite3", "/Projects/orchard/old.txt"]));
    expect(files.some((file) => file.startsWith("/Projects-") || file.startsWith("/greenhouse"))).toBe(false);
    // The two nights are one group, so the retention goes on counting them together.
    expect(result.snapshots).toHaveLength(2);
    // The old layout's snapshot stays restorable.
    expect(await snapshotFiles((await runPromise(restic.snapshots()))[0].id)).toContain("/greenhouse/data/ritual.sqlite3");
    // Only what the two database copies (the core's and the orchard's) and the moved folders' paths bring is new; no
    // export is read as changed.
    expect(result.changed).toBeLessThanOrEqual(4);
  });
});

describe.skipIf(!resticBin)("the encrypted repository", { timeout: 60_000 }, () => {
  it("is made with a new password kept in the store, and opened, not made again, the second time", async () => {
    const lines: string[] = [];
    expect(await runPromise(initRepository({ restic, log: (line) => lines.push(line) }))).toEqual({ newPassword: true, created: true });
    const password = await readFile(join(root, "password"), "utf8");
    expect(password).toMatch(/^[\w-]{43}$/);
    // Nothing it says holds the password.
    expect(lines.join("\n")).not.toContain(password);
    expect(await runPromise(initRepository({ restic }))).toEqual({ newPassword: false, created: false });
    expect(await readFile(join(root, "password"), "utf8")).toBe(password);
    // The repository is encrypted: its config is not readable as JSON, and another password does not open it.
    expect(() => JSON.parse(spawnSync("cat", [join(root, "repo", "config")]).stdout.toString())).toThrow();
    await writeFile(join(root, "password"), newPassword());
    await expect(runPromise(restic.exists())).rejects.toThrow(/exited 12|wrong password/);
  });

  it("refuses to back up before it is made, with or without the password", async () => {
    await expect(runPromise(runNasBackup({ dataDir, restic, otherFolders: [], now: NIGHT }))).rejects.toThrow(/holds no password for the backup \(service life-archive-backup\): npm run nas-backup -- init/);
    await runPromise(restic.passwords.store(newPassword()));
    await expect(runPromise(runNasBackup({ dataDir, restic, otherFolders: [], now: NIGHT }))).rejects.toThrow(/there is no repository at .*: npm run nas-backup -- init/);
    expect(existsSync(join(dataDir, STAGING, "core.sqlite"))).toBe(false);
  });
});

describe.skipIf(!resticBin)("a night's snapshot", { timeout: 60_000 }, () => {
  beforeEach(async () => {
    await madeRepository();
  });

  it("holds the trail of content reads a write not yet checkpointed left in the calendar, as a checked copy that verify checks", async () => {
    const calendar = openCalendar(join(dataDir, CALENDAR_FILE));
    calendar.exec("PRAGMA wal_autocheckpoint = 0");
    new ContentLog(calendar).record({ surface: "cli", reader: "made-up", what: "timeline", scope: { person: 1 }, why: "made up" });
    expect(existsSync(join(dataDir, `${CALENDAR_FILE}-wal`))).toBe(true);
    try {
      await runPromise(runNasBackup({ dataDir, restic, otherFolders: [], now: NIGHT }));
      const files = await snapshotFiles();
      expect(files).toContain(`/${CALENDAR_FILE}`);
      expect(files.filter((file) => file.startsWith(`/${CALENDAR_FILE}-`))).toEqual([]);
      await runPromise(restic.run(["restore", "latest", "--include", `/${CALENDAR_FILE}`, "--target", join(root, "restored")]));
      const restored = new DatabaseSync(join(root, "restored", CALENDAR_FILE), { readOnly: true });
      expect(restored.prepare("SELECT reader, what FROM content_read").all()).toEqual([{ reader: "made-up", what: "timeline" }]);
      restored.close();
      expect((await runPromise(verifyNasBackup({ dataDir, restic, otherFolders: [] }))).integrity).toEqual({ "core.sqlite": "ok", [CALENDAR_FILE]: "ok", [ORCHARD_DB]: "ok" });
    } finally {
      calendar.close();
    }
  });

  it("is the archive's folder with a checked copy of each database at its own path, less the backups, the spool and the live databases' files, and is recorded", async () => {
    const lines: string[] = [];
    const result = await runPromise(runNasBackup({ dataDir, restic, otherFolders: [], now: NIGHT, log: (line) => lines.push(line) }));
    expect(result).toMatchObject({ changed: 6, forgotten: [], snapshots: [expect.stringMatching(/^2026-10-16T03:00:00/)] });
    expect(await snapshotFiles()).toEqual([
      "/archive/repoint-20261005T061615Z.jsonl",
      "/connectors/telegram.json",
      "/core.sqlite",
      "/modules/chronicle/llm/claude-code/project/session.jsonl",
      `/${ORCHARD_DB}`,
      "/platform-exports/whatsapp/2026-10-06/photo.jpg",
    ]);
    // Each copy, restored, is whole and holds the write the WAL had.
    await runPromise(restic.run(["restore", "latest", "--include", "/core.sqlite", "--include", `/${ORCHARD_DB}`, "--target", join(root, "restored")]));
    expect(integrityCheck(join(root, "restored", "core.sqlite"))).toBe("ok");
    const core = new DatabaseSync(join(root, "restored", "core.sqlite"), { readOnly: true });
    expect(core.prepare("SELECT kind FROM event").all()).toEqual([{ kind: "llm_session" }]);
    core.close();
    const copy = join(root, "restored", ORCHARD_DB);
    expect(integrityCheck(copy)).toBe("ok");
    const restored = new DatabaseSync(copy, { readOnly: true });
    expect(restored.prepare("SELECT name FROM person").all()).toEqual([{ name: "Ada Sample" }]);
    restored.close();
    // The local copy is gone once sent, and so is the lock.
    expect(await readdir(join(dataDir, STAGING))).toEqual([]);
    expect(lines.join("\n")).toMatch(/backed up 6 new or changed files/);
    expect(await readNasStatus(dataDir)).toMatchObject({
      lastSuccessAt: new Date(NIGHT).toISOString(),
      lastSuccessHost: join(root, "repo"),
      snapshots: [expect.any(String)],
      transcripts: { count: 1, first: expect.stringMatching(/^2026-10-16T02:59:59/), last: expect.stringMatching(/^2026-10-16T02:59:59/) },
      resticVersion: expect.any(String),
    });
  });

  it("takes modules/ whole through its mirror: each database a checked copy at its own path, so a restore of the snapshot is the folder as it lives", async () => {
    // The made-up module alone is installed (server/fixtures/garden.ts): what it keeps itself is its store, data/seeds.sqlite3.
    const modules = join(root, "checkout-modules");
    await installGarden(modules);
    vi.stubEnv(MODULES_FOLDER_ENV, modules);
    // A made-up module's page files beside its database (the orchard's) and another's ledger (the pond's), as files any
    // module leaves in its folder; the garden's store mid-write, its own backups and a link out.
    await put("modules/orchard/page/settings.json", "{}");
    await put("modules/orchard/page/me/photo.jpg", "made-up photo");
    await put("modules/pond/ledger.json", "{}");
    const store = join(dataDir, "modules", "garden", "data");
    await mkdir(store, { recursive: true });
    const seeds = new DatabaseSync(join(store, "seeds.sqlite3"));
    seeds.exec("PRAGMA journal_mode = DELETE; CREATE TABLE seed (id INTEGER PRIMARY KEY, plant TEXT)");
    seeds.prepare("INSERT INTO seed (plant) VALUES (?)").run("basil");
    seeds.exec("BEGIN IMMEDIATE");
    seeds.prepare("INSERT INTO seed (plant) VALUES (?)").run("not yet committed");
    dbs.push(seeds);
    await put("modules/garden/data/backups/seeds-20261016T031953.sqlite3", "its own copy");
    await symlink(join(dataDir, "connectors"), join(store, "elsewhere"));
    expect(existsSync(join(store, "seeds.sqlite3-journal"))).toBe(true);
    const lines: string[] = [];
    const made = await runPromise(runNasBackup({ dataDir, restic, otherFolders: [], now: NIGHT, log: (line) => lines.push(line) }));
    expect((await snapshotFiles()).filter((file) => file.startsWith("/modules/"))).toEqual([
      "/modules/chronicle/llm/claude-code/project/session.jsonl",
      "/modules/garden/data/seeds.sqlite3",
      "/modules/orchard/archive.sqlite",
      "/modules/orchard/page/me/photo.jpg",
      "/modules/orchard/page/settings.json",
      "/modules/pond/ledger.json",
    ]);
    expect(lines.join("\n")).toMatch(/mirrored .*modules as \/modules \(4 files linked\)/);
    expect(lines.join("\n")).toMatch(/made a checked copy of .*modules\/garden\/data\/seeds.sqlite3 as \/modules\/garden\/data\/seeds.sqlite3/);
    // Restored whole, as docs/data.md's "The NAS copy" says: every file where it lives, the link a link, the write not committed not in it.
    const restored = join(root, "restored");
    await runPromise(restic.run(["restore", "latest", "--target", restored]));
    expect(await readFile(join(restored, "modules/orchard/page/settings.json"), "utf8")).toBe("{}");
    expect(integrityCheck(join(restored, ORCHARD_DB))).toBe("ok");
    const copy = new DatabaseSync(join(restored, "modules/garden/data/seeds.sqlite3"), { readOnly: true });
    expect(copy.prepare("SELECT plant FROM seed").all()).toEqual([{ plant: "basil" }]);
    copy.close();
    expect(await readlink(join(restored, "modules/garden/data/elsewhere"))).toBe(join(dataDir, "connectors"));
    // The live folder is as it was, its files linked from nothing any more, and the mirror is gone.
    expect((await stat(join(dataDir, "modules/orchard/page/settings.json"))).nlink).toBe(1);
    expect(existsSync(join(dataDir, "modules/garden/data/backups/seeds-20261016T031953.sqlite3"))).toBe(true);
    expect(await readdir(join(dataDir, STAGING))).toEqual([]);
    // verify restores each database by its path in the snapshot.
    seeds.exec("COMMIT");
    expect(await runPromise(verifyNasBackup({ dataDir, restic, otherFolders: [] }))).toMatchObject({
      snapshot: made.snapshot,
      integrity: { "core.sqlite": "ok", [ORCHARD_DB]: "ok", "modules/garden/data/seeds.sqlite3": "ok" },
    });
  });

  it("makes a second snapshot of the folders kept for ever alone (the chronicle's transcripts/ and llm/), tagged llm-transcripts, and leaves `latest` the archive's", async () => {
    await put("modules/chronicle/transcripts/claude-code/projects/crew/session.jsonl.zst", "made-up frames");
    await put("modules/chronicle/transcripts/claude-code.json", "{}");
    const lines: string[] = [];
    const result = await runPromise(runNasBackup({ dataDir, restic, otherFolders: [], now: NIGHT, log: (line) => lines.push(line) }));
    expect(result.transcripts).toMatchObject({ snapshot: expect.stringMatching(/^[0-9a-f]{8}$/), changed: 3, kept: [expect.objectContaining({ short_id: result.transcripts?.snapshot })] });
    expect(await snapshotFiles(result.transcripts!.snapshot)).toEqual(["/modules/chronicle/llm/claude-code/project/session.jsonl", "/modules/chronicle/transcripts/claude-code.json", "/modules/chronicle/transcripts/claude-code/projects/crew/session.jsonl.zst"]);
    // The archive's snapshot holds them too: the second costs only its trees.
    expect(await snapshotFiles(result.snapshot)).toEqual(expect.arrayContaining(["/core.sqlite", "/modules/chronicle/transcripts/claude-code.json"]));
    expect((await snapshotFiles(result.snapshot)).filter((file) => file.startsWith("/export-browser"))).toEqual([]);
    // Stamped a second before the archive's, so `latest` without a tag is still the archive's folder.
    expect(await snapshotFiles("latest")).toContain("/core.sqlite");
    expect(lines.join("\n")).toMatch(/backed up 3 new or changed files of the folders kept for ever \(modules\/chronicle\/transcripts\/, modules\/chronicle\/llm\/\), .* added: snapshot [0-9a-f]{8}, tagged llm-transcripts/);
    expect(lines.join("\n")).toMatch(/1 snapshot of the folders kept for ever on .*, never forgotten/);
    // A night with nothing new adds a snapshot of them all the same.
    const next = await runPromise(runNasBackup({ dataDir, restic, otherFolders: [], now: NIGHT + DAY }));
    expect(next.transcripts).toMatchObject({ changed: 0, kept: [expect.anything(), expect.anything()] });
  });

  it("makes none of the folders kept for ever when the archive's folder has none of them, nor when no module keeps any", async () => {
    await rm(join(dataDir, "modules/chronicle/llm"), { recursive: true });
    const lines: string[] = [];
    const result = await runPromise(runNasBackup({ dataDir, restic, otherFolders: [], now: NIGHT, log: (line) => lines.push(line) }));
    expect(result.transcripts).toBeNull();
    expect(await runPromise(restic.snapshots(TRANSCRIPTS_TAG))).toEqual([]);
    // transcripts/ is at neither place, so at its new one; llm/ is gone from its old one.
    expect(lines.join("\n")).toMatch(/has no modules\/chronicle\/transcripts\/ and modules\/chronicle\/llm\/: no snapshot of the folders kept for ever/);
    expect((await readNasStatus(dataDir))?.transcripts).toBeUndefined();
    // With no module keeping a folder for ever, none at all, whatever the archive's folder has.
    await put("modules/chronicle/llm/claude-code/project/session.jsonl", "{}\n");
    vi.stubEnv(MODULES_FOLDER_ENV, join(root, "no-modules"));
    const lone: string[] = [];
    expect((await runPromise(runNasBackup({ dataDir, restic, otherFolders: [], now: NIGHT + DAY, log: (line) => lone.push(line) }))).transcripts).toBeNull();
    expect(lone).toContain("no module keeps a folder for ever: no snapshot of them");
    expect(await runPromise(restic.snapshots(TRANSCRIPTS_TAG))).toEqual([]);
  });

  it("sends only what changed, and keeps what is gone from the Mac in the older snapshot", async () => {
    const first = await runPromise(runNasBackup({ dataDir, restic, otherFolders: [], now: NIGHT }));
    await rm(join(dataDir, "connectors/telegram.json"));
    await put("platform-exports/whatsapp/live/new.jpg", "made-up");
    const second = await runPromise(runNasBackup({ dataDir, restic, otherFolders: [], now: NIGHT + DAY }));
    // The new photo, and the two database copies (each a new file each night).
    expect(second.changed).toBe(3);
    expect(second.snapshots).toHaveLength(2);
    expect(await snapshotFiles(first.snapshot)).toContain("/connectors/telegram.json");
    expect(await snapshotFiles(second.snapshot)).not.toContain("/connectors/telegram.json");
  });

  it("reads nothing of a module's folder again that has not changed, though each night links its files into the mirror and unlinks them", async () => {
    // The chronicle's transcripts/ and llm/ in its module's folder.
    await put("modules/chronicle/transcripts/claude-code/projects/crew/session.jsonl.zst", "made-up frames");
    await put("modules/chronicle/transcripts/claude-code.json", "{}");
    const ctime = async () => (await stat(join(dataDir, "modules/chronicle/llm/claude-code/project/session.jsonl"))).ctimeMs;
    const before = await ctime();
    const first = await runPromise(runNasBackup({ dataDir, restic, otherFolders: [], now: NIGHT }));
    expect(first.transcripts).toMatchObject({ changed: 3 });
    // A link made and taken away changes a file's ctime, and nothing else of it.
    expect(await ctime()).not.toBe(before);
    const second = await runPromise(runNasBackup({ dataDir, restic, otherFolders: [], now: NIGHT + DAY }));
    // Only the two database copies, new files each night; with ctime heeded, every file of the module's folder too, in both snapshots.
    expect(second.changed).toBe(2);
    expect(second.transcripts).toMatchObject({ changed: 0 });
  });

  it("takes in another folder beside the archive's, under its own name and less its exclusions", async () => {
    const notes = join(root, "notes");
    await put("journal.md", "made-up notes", notes);
    await put(".cache/x", "scratch", notes);
    await runPromise(runNasBackup({ dataDir, restic, now: NIGHT, otherFolders: [{ folder: notes, exclude: [".cache"] }] }));
    expect(await snapshotFiles()).toEqual(expect.arrayContaining(["/core.sqlite", "/notes/journal.md"]));
    expect(await snapshotFiles()).not.toContain("/notes/.cache/x");
  });

  it("takes a folder with a database (the greenhouse's), the database as a checked copy at the top, never its live file or journal", async () => {
    const { folder } = await greenhouseStore();
    const lines: string[] = [];
    const greenhouse = { folder, exclude: ["backups"], database: "ritual.sqlite3" };
    const result = await runPromise(runNasBackup({ dataDir, restic, now: NIGHT, otherFolders: [greenhouse], log: (line) => lines.push(line) }));
    expect(existsSync(join(folder, "ritual.sqlite3-journal"))).toBe(true);
    const all = await snapshotFiles();
    expect(all).toEqual(expect.arrayContaining(["/core.sqlite", "/ritual.sqlite3", "/greenhouse/data/views/today.json"]));
    expect(all.filter((file) => file.startsWith("/greenhouse/"))).toEqual(["/greenhouse/data/views/today.json"]);
    expect(result.snapshots).toHaveLength(1);
    expect(lines.join("\n")).toMatch(/taking .*greenhouse\/data as \/greenhouse\/data/);
    expect(lines.join("\n")).toMatch(/made a checked copy of .*greenhouse\/data\/ritual.sqlite3 as \/ritual.sqlite3 \(.*integrity ok\)/);
    // Restored as docs/data.md's "The NAS copy" says: the folder, and its database put back into it; the write not committed is not in it.
    await runPromise(restic.run(["restore", "latest", "--include", "/greenhouse/data", "--include", "/ritual.sqlite3", "--target", join(root, "restored")]));
    const copy = join(root, "restored", "ritual.sqlite3");
    expect(integrityCheck(copy)).toBe("ok");
    const restored = new DatabaseSync(copy, { readOnly: true });
    expect(restored.prepare("SELECT title FROM ritual").all()).toEqual([{ title: "Morning walk" }]);
    restored.close();
    // The link into the archive's folder stays a link.
    expect(await readlink(join(root, "restored", "greenhouse", "data", "journals"))).toBe(join(dataDir, "connectors"));
    expect(await readdir(join(dataDir, STAGING))).toEqual([]);
  });

  it("refuses a folder that is not there", async () => {
    await expect(runPromise(runNasBackup({ dataDir, restic, now: NIGHT, otherFolders: [{ folder: join(root, "gone"), exclude: [] }] }))).rejects.toThrow(/gone, which the NAS backup takes, is not there/);
  });

  it("in a dry run, backs up, forgets and records nothing", async () => {
    const lines: string[] = [];
    const result = await runPromise(runNasBackup({ dataDir, restic, otherFolders: [], now: NIGHT, dryRun: true, log: (line) => lines.push(line) }));
    expect(result).toMatchObject({ databaseBytes: undefined, snapshot: undefined, changed: 4, snapshots: [], transcripts: { snapshot: undefined, changed: 1, kept: [] } });
    expect(await runPromise(restic.snapshots())).toEqual([]);
    expect(await runPromise(restic.snapshots(TRANSCRIPTS_TAG))).toEqual([]);
    expect(lines.join("\n")).toMatch(/would back up 1 new or changed file of the folders kept for ever \(modules\/chronicle\/llm\/\)/);
    expect(await readNasStatus(dataDir)).toBeNull();
    expect(lines.join("\n")).toMatch(/would add a checked copy of core.sqlite\n.*would add a checked copy of .*modules\/orchard\/archive.sqlite as \/modules\/orchard\/archive.sqlite/);
  });

  it("will not run beside another, takes over a dead run's lock, and keeps the last success when one fails", async () => {
    await runPromise(runNasBackup({ dataDir, restic, otherFolders: [], now: NIGHT }));
    await writeFile(join(dataDir, STAGING, ".lock"), String(process.pid));
    await expect(runPromise(runNasBackup({ dataDir, restic, otherFolders: [], now: NIGHT + DAY }))).rejects.toThrow(/another NAS backup is running/);
    await recordNasFailure(dataDir, new Error("the NAS did not answer"), NIGHT + DAY);
    const status = await readNasStatus(dataDir);
    expect(status).toMatchObject({ lastSuccessAt: new Date(NIGHT).toISOString(), lastFailure: "the NAS did not answer" });
    expect(nasLine(status, NIGHT + DAY)).toMatch(/24 hours ago.*failed since, 2026-10-16T16:00:00.000Z: the NAS did not answer$/);
    // A lock left by a process that is gone is taken over, and the next success clears the failure.
    await writeFile(join(dataDir, STAGING, ".lock"), "999999999");
    await runPromise(runNasBackup({ dataDir, restic, otherFolders: [], now: NIGHT + 2 * DAY }));
    expect((await readNasStatus(dataDir))?.lastFailure).toBeUndefined();
  });

  it("clears a stale restic lock a dead run left in the repository", async () => {
    await runPromise(runNasBackup({ dataDir, restic, otherFolders: [], now: NIGHT }));
    // A run killed while it holds its lock: a backup reading its standard input, which is never closed.
    const env = { ...process.env, RESTIC_PASSWORD_COMMAND: restic.passwords.command };
    const killed = spawn(restic.bin, ["-r", restic.repository.url, "--no-cache", "backup", "--stdin", "-q"], { env, stdio: ["pipe", "ignore", "ignore"] });
    let locks = "";
    for (let tries = 0; tries < 100 && !locks; tries++) locks = (await runPromise(restic.run(["list", "locks", "--no-lock"]))).trim();
    expect(locks).not.toBe("");
    killed.kill("SIGKILL");
    await new Promise((resolve) => killed.on("close", resolve));
    expect((await runPromise(restic.run(["list", "locks", "--no-lock"]))).trim()).toBe(locks);
    await runPromise(runNasBackup({ dataDir, restic, otherFolders: [], now: NIGHT + DAY }));
    expect((await runPromise(restic.run(["list", "locks", "--no-lock"]))).trim()).toBe("");
  });

  it("keeps the newest of each of the last seven days, and nothing older", async () => {
    // Midday in this Mac's zone, as restic counts days: two snapshots on the 16th, then one a day to 1 November,
    // made directly (a whole run each is slow), then a night's run on 2 November.
    const midday = (day: number, hour = 12) => new Date(2026, 9, 16 + day, hour).getTime();
    const seed = (at: number) => runPromise(restic.run(["backup", "-q", "--tag", SNAPSHOT_TAG, "--time", new Date(at - new Date(at).getTimezoneOffset() * 60_000).toISOString().slice(0, 19).replace("T", " "), "connectors"], { cwd: dataDir }));
    await seed(midday(0, 11));
    for (let day = 0; day < 17; day++) await seed(midday(day));
    const result = await runPromise(runNasBackup({ dataDir, restic, otherFolders: [], now: midday(17) }));
    // 27 October to 2 November, one a day; nothing older.
    expect(result.snapshots.map((time) => time.slice(0, 10))).toEqual(["2026-10-27", "2026-10-28", "2026-10-29", "2026-10-30", "2026-10-31", "2026-11-01", "2026-11-02"]);
    // Both of the 16th, and the 17th to the 26th.
    expect(result.forgotten).toHaveLength(12);
  });

  // 34 restic backups, a prune, a restore and a check: 35 to 50 s alone, past a minute on a busy machine.
  it("never forgets a snapshot of the folders kept for ever, nor prunes what only they hold, however old", { timeout: 180_000 }, async () => {
    // As above: a snapshot of each kind at midday each day from 16 October to 1 November, made directly, then a
    // night's run on 2 November, whose forget prunes.
    const midday = (day: number) => new Date(2026, 9, 16 + day, 12).getTime();
    const wall = (at: number) => new Date(at - new Date(at).getTimezoneOffset() * 60_000).toISOString().slice(0, 19).replace("T", " ");
    const seed = (tag: string, day: number, target: string) => runPromise(restic.run(["backup", "-q", "--tag", tag, "--time", wall(midday(day)), target], { cwd: dataDir }));
    // A crew's session that its tool, and then the Mac's copy, lost: after the 16th only the NAS has it.
    const gone = "modules/chronicle/transcripts/claude-code/projects/crew/gone.jsonl.zst";
    await put(gone, "made-up frames of a crew's session");
    for (let day = 0; day < 17; day++) {
      await seed(SNAPSHOT_TAG, day, "connectors");
      await seed(TRANSCRIPTS_TAG, day, "modules/chronicle/transcripts");
      if (day === 0) await rm(join(dataDir, gone));
    }
    const result = await runPromise(runNasBackup({ dataDir, restic, otherFolders: [], now: midday(17) }));
    // The archive's: a week kept, the 11 older forgotten and pruned.
    expect(result.snapshots).toHaveLength(7);
    expect(result.forgotten).toHaveLength(11);
    // The transcripts': all 18, from the first.
    const kept = await runPromise(restic.snapshots(TRANSCRIPTS_TAG));
    expect(kept.map((s) => s.time.slice(0, 10))).toEqual([...Array.from({ length: 17 }, (_, day) => new Date(midday(day)).toLocaleDateString("en-CA")), "2026-11-02"]);
    expect(result.transcripts?.kept).toEqual(kept);
    expect(result.forgotten.filter((id) => kept.some((s) => s.short_id === id))).toEqual([]);
    expect(await readNasStatus(dataDir)).toMatchObject({ transcripts: { count: 18, first: kept[0].time, last: kept[17].time } });
    // The prune kept the data only the oldest held: it gives the file back, byte for byte.
    await runPromise(restic.run(["restore", kept[0].id, "--include", `/${gone}`, "--target", join(root, "restored")]));
    expect(await readFile(join(root, "restored", gone), "utf8")).toBe("made-up frames of a crew's session");
    await runPromise(restic.run(["check", "-q"]));
    // A second night forgets one more of the archive's, and still none of the transcripts'.
    const after = await runPromise(runNasBackup({ dataDir, restic, otherFolders: [], now: midday(18) }));
    expect(after.forgotten).toHaveLength(1);
    expect(after.transcripts?.kept).toHaveLength(19);
  });

  it("stopped mid-run, stops restic, deletes the database copy and lets the lock go", async () => {
    const staging = join(dataDir, STAGING);
    // The made-up archive is backed up in less time than a busy machine takes between two looks for restic, so the
    // backup is held where restic asks for its password, from the last database copy before it until it is stopped. The
    // holding shell drops restic's stderr, which it would otherwise keep open after restic is gone, and the stop with it.
    const hold = join(root, "hold");
    const passwords = new FilePasswordStore(join(root, "password"));
    Object.assign(passwords, { command: `sh -c "exec 2>/dev/null; while [ -e '${hold}' ]; do sleep 0.05; done; cat '${passwords.file}'"` });
    const held = new Restic(restic.bin, restic.repository, passwords, restic.flags);
    const log = (line: string) => {
      if (line.startsWith("made a checked copy")) writeFileSync(hold, "");
    };
    const running = Effect.runFork(runNasBackup({ dataDir, restic: held, otherFolders: [], now: NIGHT, log }));
    // Until restic backs up or the run is over, however long a busy machine takes to get there.
    let over = false;
    void runPromise(Fiber.await(running)).then(() => (over = true));
    const backingUp = () => spawnSync("pgrep", ["-P", String(process.pid), "-f", "restic .* backup"]).stdout.toString().trim();
    while (!over && !backingUp()) await new Promise((resolve) => setTimeout(resolve, 5));
    expect(backingUp()).not.toBe("");
    expect((await readdir(staging)).sort()).toEqual([".lock", "core.sqlite", "modules"]);
    await runPromise(Fiber.interrupt(running));
    await rm(hold);
    expect(await readdir(staging)).toEqual([]);
    expect(spawnSync("pgrep", ["-P", String(process.pid), "restic"]).stdout.toString()).toBe("");
    expect(await readNasStatus(dataDir)).toBeNull();
    // The next run is not kept out by it.
    expect((await runPromise(runNasBackup({ dataDir, restic, otherFolders: [], now: NIGHT }))).snapshots).toHaveLength(1);
  });

  it("refuses a folder with no archive, and one from before friend map was a module until it has moved", async () => {
    await writeFile(join(dataDir, "archive.sqlite"), "");
    await expect(runPromise(runNasBackup({ dataDir, restic, otherFolders: [], now: NIGHT }))).rejects.toThrow(/from before friend map was a module \(archive.sqlite at its root\), and this code no longer moves one: the life archive's code from before 25 November 2026 does/);
    await rm(join(dataDir, "archive.sqlite"));
    await rm(join(dataDir, "core.sqlite"));
    await expect(runPromise(runNasBackup({ dataDir, restic, otherFolders: [], now: NIGHT }))).rejects.toThrow(/there is no core.sqlite in/);
    expect(await runPromise(restic.snapshots())).toEqual([]);
  });
});

describe.skipIf(!resticBin)("verifying the NAS copy", { timeout: 60_000 }, () => {
  beforeEach(async () => {
    await madeRepository();
  });

  it("checks the repository and restores the newest snapshot's database, inside the archive's folder, and deletes it", async () => {
    const made = await runPromise(runNasBackup({ dataDir, restic, otherFolders: [], now: NIGHT }));
    const lines: string[] = [];
    const result = await runPromise(verifyNasBackup({ dataDir, restic, otherFolders: [], log: (line) => lines.push(line) }));
    expect(result).toEqual({ snapshot: made.snapshot, integrity: { "core.sqlite": "ok", [ORCHARD_DB]: "ok" }, missing: [], transcripts: { snapshot: made.transcripts?.snapshot, missing: [], wanted: true } });
    expect(verifiedWhole(result)).toBe(true);
    expect(lines.join("\n")).toMatch(/restic check: no errors/);
    expect(lines.join("\n")).toMatch(/the folders kept for ever: 1 snapshot, never forgotten, the newest [0-9a-f]{8} of .*\n.*: \/modules\/chronicle\/llm is in it/);
    expect(await readdir(join(dataDir, STAGING))).toEqual([]);
  });

  it("fails when there is no snapshot of the folders kept for ever, or the newest lacks one the archive's folder has", async () => {
    // The archive's snapshot alone, as the nights before the never-forgotten snapshot was made.
    await runPromise(restic.run(["backup", "-q", "--tag", SNAPSHOT_TAG, "core.sqlite", ORCHARD_DB], { cwd: dataDir }));
    const lines: string[] = [];
    const none = await runPromise(verifyNasBackup({ dataDir, restic, otherFolders: [], log: (line) => lines.push(line) }));
    expect(none).toMatchObject({ integrity: { "core.sqlite": "ok", [ORCHARD_DB]: "ok" }, missing: [], transcripts: { snapshot: null, missing: [], wanted: true } });
    expect(verifiedWhole(none)).toBe(false);
    expect(lines.join("\n")).toMatch(/NO snapshot of the folders kept for ever \(tagged llm-transcripts\)/);
    // A night when the archive's folder had llm/ alone; then transcripts/ came, and the newest lacks it.
    await runPromise(runNasBackup({ dataDir, restic, otherFolders: [], now: NIGHT }));
    await put("modules/chronicle/transcripts/claude-code.json", "{}");
    const lacking = await runPromise(verifyNasBackup({ dataDir, restic, otherFolders: [] }));
    expect(lacking.transcripts).toEqual({ snapshot: expect.any(String), missing: ["/modules/chronicle/transcripts"], wanted: true });
    expect(verifiedWhole(lacking)).toBe(false);
  });

  it("wants no never-forgotten snapshot when no module keeps a folder for ever", async () => {
    vi.stubEnv(MODULES_FOLDER_ENV, join(root, "no-modules"));
    const made = await runPromise(runNasBackup({ dataDir, restic, otherFolders: [], now: NIGHT }));
    const lines: string[] = [];
    const result = await runPromise(verifyNasBackup({ dataDir, restic, otherFolders: [], log: (line) => lines.push(line) }));
    expect(result).toEqual({ snapshot: made.snapshot, integrity: { "core.sqlite": "ok", [ORCHARD_DB]: "ok" }, missing: [], transcripts: { snapshot: null, missing: [], wanted: false } });
    expect(verifiedWhole(result)).toBe(true);
    expect(lines).toContain("no module keeps a folder for ever, and there is no snapshot of them");
  });

  it("restores each other folder's database too, and looks for the folder, saying what the newest snapshot lacks", async () => {
    const { folder, pending } = await greenhouseStore();
    pending.exec("COMMIT");
    const greenhouse = { folder, exclude: ["backups"], database: "ritual.sqlite3" };
    // A night before the greenhouse was taken in: verify says it is not there.
    await runPromise(runNasBackup({ dataDir, restic, now: NIGHT, otherFolders: [] }));
    const before = await runPromise(verifyNasBackup({ dataDir, restic, otherFolders: [greenhouse] }));
    expect(before).toMatchObject({ integrity: { "core.sqlite": "ok", [ORCHARD_DB]: "ok", "ritual.sqlite3": "missing" }, missing: ["/greenhouse/data"] });
    expect(verifiedWhole(before)).toBe(false);
    const made = await runPromise(runNasBackup({ dataDir, restic, now: NIGHT + DAY, otherFolders: [greenhouse] }));
    const after = await runPromise(verifyNasBackup({ dataDir, restic, otherFolders: [greenhouse] }));
    expect(after).toEqual({ snapshot: made.snapshot, integrity: { "core.sqlite": "ok", [ORCHARD_DB]: "ok", "ritual.sqlite3": "ok" }, missing: [], transcripts: { snapshot: made.transcripts?.snapshot, missing: [], wanted: true } });
    expect(verifiedWhole(after)).toBe(true);
    expect(await readdir(join(dataDir, STAGING))).toEqual([]);
  });

  it("fails when the repository's data is damaged", async () => {
    await runPromise(runNasBackup({ dataDir, restic, otherFolders: [], now: NIGHT }));
    const packs = (await readdir(join(root, "repo", "data"), { recursive: true, withFileTypes: true })).filter((e) => e.isFile());
    for (const pack of packs) {
      const file = join(pack.parentPath, pack.name);
      await chmod(file, 0o600);
      const bytes = await readFile(file);
      bytes[bytes.length >> 1] ^= 0xff;
      await writeFile(file, bytes);
    }
    // The check reads a sample: with every pack damaged, any sample finds it.
    await expect(runPromise(verifyNasBackup({ dataDir, restic, otherFolders: [] }))).rejects.toThrow(/restic exited/);
  });

  it("says when there is no snapshot", async () => {
    const result = await runPromise(verifyNasBackup({ dataDir, restic, otherFolders: [] }));
    expect(result).toEqual({ snapshot: null, integrity: {}, missing: [], transcripts: { snapshot: null, missing: [], wanted: true } });
    expect(verifiedWhole(result)).toBe(false);
  });
});

describe.skipIf(!resticBin)("a module's doors: its folders kept for ever, and its nightly work", { timeout: 60_000 }, () => {
  beforeEach(async () => {
    await madeRepository();
  });

  it("leaves what a module excludes out of the never-forgotten snapshot when the archive's folder is reached through a link", async () => {
    const checkout = await checkoutWith({ keeper: `backup: { databases: [], exclude: ["store/.incoming"], forever: ["store"] }` });
    await put("modules/keeper/store/ab/kept", "made-up kept file");
    await put("modules/keeper/store/.incoming/part", "made-up file being written");
    const through = join(root, "through");
    await symlink(dataDir, through);
    const made = await runPromise(runNasBackup({ dataDir: through, restic, otherFolders: [], now: NIGHT, modulesRoot: checkout }));
    expect(await snapshotFiles(made.transcripts!.snapshot)).toEqual(["/modules/keeper/store/ab/kept"]);
  });

  // A bug: the AI usage module's calls.sqlite, declared and also found beside the database the core opens, was copied
  // twice, and the second copy failed the whole night.
  it("copies once a database a module declares that stands beside the core's own, and makes the snapshot", async () => {
    const checkout = await checkoutWith({ keeper: `backup: { databases: ["ledger.sqlite"] }` });
    await mkdir(join(dataDir, "modules/keeper"), { recursive: true });
    const ledger = new DatabaseSync(join(dataDir, "modules/keeper/ledger.sqlite"));
    ledger.exec("CREATE TABLE line (words TEXT)");
    ledger.close();
    const made = await runPromise(runNasBackup({ dataDir, restic, otherFolders: [], now: NIGHT, modulesRoot: checkout }));
    expect(await snapshotFiles(made.snapshot)).toContain("/modules/keeper/ledger.sqlite");
  });

  it("keeps a module's folder for ever at its path, in the night's snapshot too, and verify looks for it", async () => {
    const checkout = await checkoutWith({ keeper: `backup: { databases: [], forever: ["sessions"] }` });
    await put("modules/keeper/sessions/a.jsonl.zst", "made-up frames");
    const lines: string[] = [];
    const made = await runPromise(runNasBackup({ dataDir, restic, otherFolders: [], now: NIGHT, modulesRoot: checkout, log: (line) => lines.push(line) }));
    expect(await snapshotFiles(made.transcripts!.snapshot)).toEqual(["/modules/keeper/sessions/a.jsonl.zst"]);
    expect(lines.join("\n")).toMatch(/backed up 1 new or changed file of the folders kept for ever \(modules\/keeper\/sessions\/\), .* tagged llm-transcripts/);
    // In the night's own snapshot too: a restore of it is still the whole folder.
    expect(await snapshotFiles(made.snapshot)).toEqual(expect.arrayContaining(["/modules/keeper/sessions/a.jsonl.zst"]));
    expect(await runPromise(verifyNasBackup({ dataDir, restic, otherFolders: [], modulesRoot: checkout }))).toMatchObject({ transcripts: { snapshot: made.transcripts?.snapshot, missing: [] } });
  });

  it("runs each module's nightly work before the snapshot, its database open; one that fails or throws is said, and the snapshot still made", async () => {
    const checkout = await checkoutWith({
      flaky: `nightly: () => Effect.fail(new Error("the made-up feed did not answer"))`,
      notebook: NOTEBOOK,
      quiet: `database: { file: "quiet.sqlite", migrations: ["CREATE TABLE nothing (id INTEGER)"] }`,
      throwing: `nightly: () => { throw new Error("a bug in its code"); }`,
    });
    const lines: string[] = [];
    const night = await runPromise(runNight({ dataDir, restic: Effect.succeed(restic), log: (line) => lines.push(line), dryRun: false, now: NIGHT, otherFolders: [], modulesRoot: checkout, modules: Effect.promise(() => nightlyModules({ root: checkout })) }));
    expect(night.failed).toBe(true);
    expect(night.backup.snapshot).toMatch(/^[0-9a-f]{8}$/);
    expect(lines.slice(0, 4)).toEqual([
      "ERROR flaky's nightly work: the made-up feed did not answer",
      "notebook: noted tonight",
      "ERROR throwing's nightly work: a bug in its code",
      `backing up ${dataDir} (flaky's and throwing's nightly work failed)`,
    ]);
    expect(lines.at(-1)).toBe("done");
    // The snapshot holds what the nightly work wrote into its database, as a checked copy.
    await runPromise(restic.run(["restore", "latest", "--include", "/modules/notebook/notebook.sqlite", "--target", join(root, "restored")]));
    const restored = new DatabaseSync(join(root, "restored/modules/notebook/notebook.sqlite"), { readOnly: true });
    expect(restored.prepare("SELECT at FROM night").all()).toEqual([{ at: "tonight" }]);
    restored.close();
    // A module with no nightly work is not opened.
    expect(existsSync(join(dataDir, "modules/quiet"))).toBe(false);
  });

  it("in a dry run, tells each module so, and says a night whose module's work failed as one without that work", async () => {
    // The chronicle's transcripts' pass failing whole, as the AI usage module's may.
    const checkout = await checkoutWith({ chronicle: `${CHRONICLE}, nightly: () => Effect.fail(new Error("the transcripts' pass: made up"))`, notebook: NOTEBOOK });
    const lines: string[] = [];
    const night = await runPromise(runNight({ dataDir, restic: Effect.succeed(restic), log: (line) => lines.push(line), dryRun: true, now: NIGHT, otherFolders: [], modulesRoot: checkout, modules: Effect.promise(() => nightlyModules({ root: checkout })) }));
    expect(night).toMatchObject({ failed: true, backup: { snapshot: undefined, snapshots: [] } });
    expect(lines.slice(0, 3)).toEqual(["ERROR chronicle's nightly work: the transcripts' pass: made up", "notebook: would note tonight", `dry run ${dataDir} (chronicle's nightly work failed)`]);
    expect(lines.at(-1)).toBe("dry run done: nothing backed up or forgotten");
    expect(await runPromise(restic.snapshots())).toEqual([]);
  });

  it("says nothing new when no module on has nightly work, and runs none switched off", async () => {
    const checkout = await checkoutWith({ keeper: `backup: { databases: [], forever: ["sessions"] }`, notebook: NOTEBOOK });
    const lines: string[] = [];
    const night = await runPromise(runNight({ dataDir, restic: Effect.succeed(restic), log: (line) => lines.push(line), dryRun: false, now: NIGHT, otherFolders: [], modulesRoot: checkout, modules: Effect.promise(() => nightlyModules({ root: checkout, switches: { notebook: false } })) }));
    expect(night.failed).toBe(false);
    expect(lines[0]).toBe(`backing up ${dataDir}`);
    expect(lines.filter((line) => /nightly|notebook/.test(line))).toEqual([]);
    expect(existsSync(join(dataDir, "modules/notebook"))).toBe(false);
  });
});

describe.skipIf(process.platform !== "darwin")("the Keychain", () => {
  it("keeps the password as a generic password, read by the command restic is given, never as an argument", async () => {
    const keychain = join(root, "test.keychain-db");
    // A keychain file of the test's own, unlocked by its password; create-keychain leaves the search list as it is.
    expect(spawnSync("/usr/bin/security", ["create-keychain", "-p", "made-up", keychain]).status).toBe(0);
    try {
      const store = new KeychainPasswordStore(keychain);
      expect(store.command).toBe(`/usr/bin/security find-generic-password -s ${KEYCHAIN_SERVICE} -a ${KEYCHAIN_ACCOUNT} -w ${keychain}`);
      expect(await runPromise(store.has())).toBe(false);
      const password = newPassword();
      await runPromise(store.store(password));
      expect(await runPromise(store.has())).toBe(true);
      const [program, ...args] = store.command.split(" ");
      expect(spawnSync(program, args).stdout.toString().trim()).toBe(password);
      await expect(runPromise(store.store("it's"))).rejects.toThrow(/letters, digits/);
    } finally {
      spawnSync("/usr/bin/security", ["delete-keychain", keychain]);
    }
  });
});

describe("pieces", () => {
  it("goes on past a module that is broken, naming it for the run to fail on (nasBackupUnloadable.test.ts has the rest)", async () => {
    const checkout = join(root, "checkout");
    const module = join(checkout, "modules", "unloadable");
    await mkdir(module, { recursive: true });
    await writeFile(join(module, "package.json"), JSON.stringify({ name: "made-up", private: true, lifeArchive: true }));
    await writeFile(join(module, "module.ts"), "import { nothing } from './missing.ts';\nexport default nothing;\n");
    const taken = await backupTargets(dataDir, [], checkout);
    expect(taken.unloadable).toEqual([{ id: "unloadable", problem: expect.stringMatching(/missing\.ts/), there: false, databases: [], strays: [] }]);
    expect(taken.databases.map((database) => database.name)).toEqual(["core.sqlite", ORCHARD_DB]);
    await rm(module, { recursive: true });
    expect((await backupTargets(dataDir, [], checkout)).unloadable).toEqual([]);
  });

  it("leaves out of the archive's top level the module manager's lock and an atomic writer's temporary, there only for a while", async () => {
    await put(".module-manager-running", `${process.pid}\n2026-10-16T03:00:00.000Z\n`);
    await put(".settings.json.1a2b3c4d.tmp", "{}");
    await put(".modules.lock.json.00ff00ff.tmp", "{}");
    // Not one of theirs: a hidden file of another shape, and a .tmp folder of no hidden name, are taken.
    await put(".notes.tmp", "kept");
    await put("drafts.1a2b3c4d.tmp/x", "kept");
    const { targets } = await backupTargets(dataDir, []);
    expect(targets).toEqual(["../../.notes.tmp", "../../archive", "../../connectors", "../../drafts.1a2b3c4d.tmp", "modules", "../../platform-exports"]);
  });

  it("names the archive's entries relative to the staging folder, so each lands at the snapshot's root, modules/ as its mirror, and refuses two on one name", async () => {
    for (const folder of ["notes", "elsewhere/connectors", "connectors", "core.sqlite"]) await mkdir(join(root, folder), { recursive: true });
    // A folder a module keeps elsewhere, a link into a cloud drive: left out, neither the link nor what it points at.
    await mkdir(join(root, "iCloud", "Vault"), { recursive: true });
    await symlink(join(root, "iCloud", "Vault"), join(dataDir, "Vault"));
    // Another module's database, which goes as a checked copy at its own path in the mirror, and never twice.
    await mkdir(join(dataDir, "modules", "meadow"), { recursive: true });
    await writeFile(join(dataDir, "modules", "meadow", "meadow.sqlite"), "");
    // The made-up module installed (the garden, server/fixtures/garden.ts), which keeps a store of its own, and another
    // made-up module that keeps that folder elsewhere.
    const checkout = await checkoutWith({ keeper: KEEPER });
    await installGardenIn(checkout);
    const { targets, excludes, databases, mirror } = await backupTargets(dataDir, [{ folder: join(root, "notes"), exclude: ["cache/**"] }], checkout);
    expect(targets).toEqual(["../../archive", "../../connectors", "modules", "../../platform-exports", "../../../notes"]);
    expect(databases.map((d) => d.name)).toEqual(["core.sqlite", "modules/meadow/meadow.sqlite", ORCHARD_DB]);
    // Resolved, as restic resolves them (the temporary folder is under /var, which is /private/var). The mirror leaves
    // out the live databases the core opens, and what a module keeps itself (the garden's store, as rituals' is, which
    // its own ritualctl writes, and the backups it makes before each write) whether or not it is there yet; the store goes
    // as a checked copy once it is (above). restic's own exclusions are the rest.
    const real = await realpath(root);
    const gardenKept = [join(real, `data/modules/garden/${GARDEN_STORE}*`), join(real, "data/modules/garden/data/backups")];
    expect(mirror).toEqual({ from: join(real, "data/modules"), excludes: [join(real, "data/modules/*/*.sqlite*"), ...gardenKept] });
    expect(excludes).toEqual([join(real, "data/archive/.spool"), join(real, "notes/cache/**")]);
    // A folder beyond the shared one keeps the rest of its path, so does not land on the archive's connectors/.
    expect((await backupTargets(dataDir, [{ folder: join(root, "elsewhere", "connectors"), exclude: [] }])).targets.at(-1)).toBe("../../../elsewhere/connectors");
    await expect(backupTargets(dataDir, [{ folder: join(root, "connectors"), exclude: [] }])).rejects.toThrow(/would be \/connectors in the snapshot/);
    await expect(backupTargets(dataDir, [{ folder: join(root, "core.sqlite"), exclude: [] }])).rejects.toThrow(/would be \/core.sqlite/);
    // A folder's database: its copy at the top under its own name, its live file and journal left out of the folder.
    const withDatabase = await backupTargets(dataDir, [{ folder: join(root, "notes"), exclude: ["cache/**"], database: "notes.sqlite3" }]);
    expect(withDatabase.databases).toEqual([
      { file: join(real, "data/core.sqlite"), name: "core.sqlite" },
      { file: join(real, "data/modules/meadow/meadow.sqlite"), name: "modules/meadow/meadow.sqlite" },
      { file: join(real, "data", ORCHARD_DB), name: ORCHARD_DB },
      { file: join(real, "notes/notes.sqlite3"), name: "notes.sqlite3" },
    ]);
    expect(withDatabase.excludes).toEqual([join(real, "data/archive/.spool"), join(real, "notes/cache/**"), join(real, "notes/notes.sqlite3*")]);
    expect(withDatabase.folders).toEqual([{ folder: join(real, "notes"), path: "/notes" }]);
    await expect(backupTargets(dataDir, [{ folder: join(root, "notes"), exclude: [], database: "connectors" }])).rejects.toThrow(/would be \/connectors in the snapshot/);
    // A folder's database named as a module's folder cannot land on the mirror either.
    await expect(backupTargets(dataDir, [{ folder: join(root, "notes"), exclude: [], database: "modules" }])).rejects.toThrow(/would be \/modules in the snapshot/);
    // The garden's store, once it is in the folder: a checked copy at its own path, after the databases the core opens.
    await mkdir(join(dataDir, "modules", "garden", "data"), { recursive: true });
    await writeFile(join(dataDir, "modules", "garden", GARDEN_STORE), "");
    expect((await backupTargets(dataDir, [], checkout)).databases).toEqual([
      { file: join(real, "data/core.sqlite"), name: "core.sqlite" },
      { file: join(real, "data/modules/meadow/meadow.sqlite"), name: "modules/meadow/meadow.sqlite" },
      { file: join(real, "data", ORCHARD_DB), name: ORCHARD_DB },
      { file: join(real, `data/modules/garden/${GARDEN_STORE}`), name: `modules/garden/${GARDEN_STORE}` },
    ]);
  });

  it("mirrors a folder as hard links, its links as links, less what the patterns leave out, and deleting the mirror leaves the folder", async () => {
    const from = join(root, "live");
    await put("a/kept.json", "{}", from);
    await put("a/live.sqlite", "the live database", from);
    await put("a/live.sqlite-wal", "its journal", from);
    await put("b/backups/old.sqlite3", "left out with its folder", from);
    await symlink(join(root, "elsewhere"), join(from, "b", "out"));
    const to = join(root, "mirror");
    expect(await mirrorFolder(from, to, [join(from, "*/*.sqlite*"), join(from, "b/backups")])).toBe(1);
    expect((await readdir(to, { recursive: true })).sort()).toEqual(["a", "a/kept.json", "b", "b/out"]);
    expect((await stat(join(from, "a/kept.json"))).nlink).toBe(2);
    expect(await readlink(join(to, "b/out"))).toBe(join(root, "elsewhere"));
    await rm(to, { recursive: true, force: true });
    expect(await readFile(join(from, "a/kept.json"), "utf8")).toBe("{}");
    expect((await stat(join(from, "a/kept.json"))).nlink).toBe(1);
  });

  it("sends the calendar as a checked copy beside the core's, never its live files", async () => {
    for (const name of [CALENDAR_FILE, `${CALENDAR_FILE}-wal`, `${CALENDAR_FILE}-shm`]) await writeFile(join(dataDir, name), "");
    const { targets, databases } = await backupTargets(dataDir, []);
    const real = await realpath(dataDir);
    expect(databases).toEqual([
      { file: join(real, "core.sqlite"), name: "core.sqlite" },
      { file: join(real, CALENDAR_FILE), name: CALENDAR_FILE },
      { file: join(real, ORCHARD_DB), name: ORCHARD_DB },
    ]);
    expect(targets.filter((target) => target.includes(CALENDAR_FILE))).toEqual([]);
  });

  it("lets folders that share a parent the archive's folder is outside of land together, and refuses one named twice", async () => {
    // As the captain's: the archive's folder in the home folder, the others in ~/Projects, all in /Projects in a snapshot.
    for (const folder of ["Projects/greenhouse/data", "Projects/orchard"]) await mkdir(join(root, folder), { recursive: true });
    const folders = [{ folder: join(root, "Projects/greenhouse/data"), exclude: [] }, { folder: join(root, "Projects/orchard"), exclude: [] }];
    const { targets, folders: landed } = await backupTargets(dataDir, folders);
    expect(targets.slice(-2)).toEqual(["../../../Projects/greenhouse/data", "../../../Projects/orchard"]);
    expect(landed.map((f) => f.path)).toEqual(["/Projects/greenhouse/data", "/Projects/orchard"]);
    await expect(backupTargets(dataDir, [folders[1], folders[1]])).rejects.toThrow(/would be \/Projects in the snapshot/);
    // A database's copy is at the top, where another of that name cannot go either.
    await expect(backupTargets(dataDir, [{ ...folders[0], database: "x.sqlite3" }, { ...folders[1], database: "x.sqlite3" }])).rejects.toThrow(/would be \/x.sqlite3 in the snapshot/);
  });

  it("takes the folders the settings name beside the archive's, ~/ read as the home folder", () => {
    expect(OTHER_FOLDERS).toEqual([{ folder: join(homedir(), "Projects", "sample", "data"), exclude: ["backups"], database: "sample.sqlite3" }]);
  });

  it("leaves out what a module keeps elsewhere, read from the settings it is given, switched on or off, and nothing for one that does not load", async () => {
    const checkout = await checkoutWith({ keeper: KEEPER });
    const settingsOf = async (written: object) => {
      await writeFile(join(root, SETTINGS_FILE), JSON.stringify(written));
      return loadSettings(root, { root: checkout, env: {} });
    };
    expect(await archiveExcludes(await settingsOf({}), checkout)).toEqual([...ARCHIVE_EXCLUDES, "Vault"]);
    expect(await archiveExcludes(await settingsOf({ keeper: { folder: "Notes/Vault" } }), checkout)).toEqual([...ARCHIVE_EXCLUDES, "Notes/Vault"]);
    // Off, its folder is still kept elsewhere, by its own section of the settings, as what it keeps in its own folder is (modulesKept).
    expect(await archiveExcludes(await settingsOf({ modules: { keeper: false } }), checkout)).toEqual([...ARCHIVE_EXCLUDES, "Vault"]);
    expect(await archiveExcludes(await settingsOf({ modules: { keeper: false }, keeper: { folder: "Notes/Vault" } }), checkout)).toEqual([...ARCHIVE_EXCLUDES, "Notes/Vault"]);
    // One that does not load, on or off, declares nothing: its folder is taken (modulesKept fails the night for it).
    const broken = await checkoutWith({ keeper: `${KEEPER}, routes: (() => { throw new Error("made up"); })()` }, "broken-checkout");
    expect(await archiveExcludes(await settingsOf({}), broken)).toEqual(ARCHIVE_EXCLUDES);
    expect(await archiveExcludes(await settingsOf({ modules: { keeper: false } }), broken)).toEqual(ARCHIVE_EXCLUDES);
    // A folder outside the archive's folder, or in modules/ (which a module's own `exclude` says), is refused.
    for (const folder of ["../Vault", "/Vault", "modules/keeper/Vault", "."]) {
      await expect(archiveExcludes(await settingsOf({ keeper: { folder } }), checkout)).rejects.toThrow(`the keeper module keeps ${folder} elsewhere, which is not a folder of the archive's folder outside modules/`);
    }
  });

  it("has no repository unless the settings name one", () => {
    expect(REPOSITORY_PATH).toBe("sample-backup/restic");
    expect(NAS_HOSTS).toEqual(["sample-nas", "sample-nas-remote"]);
  });

  it("reads restic's JSON", () => {
    expect(backupSummary('{"message_type":"status"}\n{"message_type":"summary","files_new":2,"files_changed":1,"data_added":10,"snapshot_id":"abc"}\n')).toMatchObject({ files_new: 2, snapshot_id: "abc" });
    expect(() => backupSummary("")).toThrow(/no summary/);
    const kept = { id: "3", short_id: "cc", time: "2026-10-16T03:00:00+11:00" };
    expect(forgetResult(`[{"tags":["life-archive"],"keep":[${JSON.stringify(kept)}],"remove":[{"id":"1","short_id":"aa","time":"t"},{"id":"2","short_id":"bb","time":"t"}]}]\n`)).toEqual({ forgotten: ["aa", "bb"], kept: [kept] });
    expect(forgetResult('[{"tags":["life-archive"],"keep":null,"remove":null}]')).toEqual({ forgotten: [], kept: [] });
    expect(forgetResult("")).toEqual({ forgotten: [], kept: [] });
  });

  it("tries each host in turn, and says why none answered", async () => {
    const error = await runPromise(Effect.flip(reachNas(["nas-one.invalid", "nas-two.invalid"])));
    expect(error.message).toMatch(/^the NAS did not answer over ssh \(nas-one\.invalid: ssh exited 255: .*; nas-two\.invalid: ssh exited 255: .*\)$/);
  });

  it("reaches the NAS's repository over sftp as the ssh host, without prompting", () => {
    const nas = new NasRepository("nas");
    expect(nas.url).toBe("sftp:nas:sample-backup/restic");
    expect(nas.options).toEqual(["-o", "sftp.command=ssh -o BatchMode=yes -o ConnectTimeout=15 -o ServerAliveInterval=30 nas -s sftp"]);
  });

  it("finds restic on the PATH, else where Homebrew puts it, and says how to install it when it is nowhere", async () => {
    const bin = join(root, "bin");
    await put("restic", "", bin);
    expect(findRestic(bin)).toBe(join(bin, "restic"));
    if (!existsSync("/opt/homebrew/bin/restic") && !existsSync("/usr/local/bin/restic")) expect(() => findRestic("")).toThrow(process.platform === "darwin" ? /brew install restic/ : /install it with this system's package manager/);
  });

  it("says when the NAS copy was last made, or that it never was", () => {
    expect(nasLine(null, NIGHT)).toBe("NAS backup: none made yet (npm run nas-backup)");
    const status = { lastSuccessAt: new Date(NIGHT).toISOString(), lastSuccessHost: "nas", snapshots: ["2026-10-15T03:00:02+11:00", "2026-10-16T03:00:01+11:00"], freeBytes: 6e12 };
    expect(nasLine(status, NIGHT + 5 * DAY)).toBe(`NAS backup: last made ${status.lastSuccessAt} (5 days ago, overdue) on nas, 2 snapshots there (2026-10-15 to 2026-10-16) and none yet of the folders kept for ever, 6000 GB free`);
    const transcripts = { count: 400, first: "2025-09-12T03:00:01+10:00", last: "2026-10-16T03:00:00+11:00" };
    expect(nasLine({ ...status, transcripts }, NIGHT + DAY)).toBe(`NAS backup: last made ${status.lastSuccessAt} (24 hours ago) on nas, 2 snapshots there (2026-10-15 to 2026-10-16) and 400 of the folders kept for ever, never forgotten (2025-09-12 to 2026-10-16), 6000 GB free`);
  });

  it("tags the never-forgotten snapshots apart from the archive's, which the forget names", () => {
    expect(TRANSCRIPTS_TAG).not.toBe(SNAPSHOT_TAG);
  });

  it("names each module's folders kept for ever, where each is read, and refuses one outside its folder", async () => {
    const checkout = await checkoutWith({
      keeper: `backup: { databases: [], forever: ["sessions", "."] }`,
      mover: `backup: { databases: [], forever: ["sessions", "logs"] }`,
    });
    expect(await foreverFolders(dataDir, checkout)).toEqual(["modules/keeper/sessions", "modules/keeper", "modules/mover/sessions", "modules/mover/logs"]);
    // A folder inside another goes in with it, once.
    if (resticBin) {
      await madeRepository();
      await put("modules/keeper/sessions/a.jsonl.zst", "made-up frames");
      const kept = await runPromise(snapshotTranscripts({ dataDir, restic, now: NIGHT, dryRun: false, log: () => {}, folders: await foreverFolders(dataDir, checkout) }));
      expect(await snapshotFiles(kept!.snapshot)).toEqual(["/modules/keeper/sessions/a.jsonl.zst"]);
    }
    const escaper = await checkoutWith({ escaper: `backup: { databases: [], forever: ["../keeper"] }` });
    await expect(foreverFolders(dataDir, escaper)).rejects.toThrow(/the escaper module keeps \.\.\/keeper for ever, which is not in its folder \(modules\/escaper\/\)/);
  });

  it("says a module on that is broken, by its code or its database, as nightly work that did not run, and runs the rest", async () => {
    const checkout = await checkoutWith({ garbled: `database: { file: "garbled.sqlite", migrations: ["not sql"] }, nightly: () => Effect.void`, notebook: NOTEBOOK });
    await put("modules/unloadable/package.json", JSON.stringify({ name: "made-up", private: true, lifeArchive: true }), checkout);
    await put("modules/unloadable/module.ts", "import { nothing } from './missing.ts';\nexport default nothing;\n", checkout);
    const lines: string[] = [];
    const modules = await nightlyModules({ root: checkout });
    expect(modules.on.map((m) => m.id)).toEqual(["garbled", "notebook"]);
    expect(await runPromise(modulesNightly(dataDir, modules, { log: (line) => lines.push(line), dryRun: false }))).toEqual({ failed: true, without: ["garbled", "unloadable"] });
    expect(lines).toEqual([
      expect.stringMatching(/^ERROR garbled's nightly work: the module is broken, so it did not run: its database .*garbled.sqlite could not be opened/),
      expect.stringMatching(/^ERROR unloadable's nightly work: the module is broken, so it did not run: .*missing\.ts/),
      "notebook: noted tonight",
    ]);
  });

  it("writes the launchd agent for 06:00, its own launcher first and kept awake under it, from this repository, with Homebrew's restic on its PATH", async () => {
    const text = plist({ node: "/Users/ada/.vite-plus/bin/node", repo: "/Users/ada/Projects/life-archive", logFile: "/Users/ada/Library/Logs/LifeArchive/nas-backup.log" });
    expect(text).toContain(`<key>Label</key><string>${LAUNCHD_LABEL}</string>`);
    expect(text).toContain(`<key>ProgramArguments</key><array><string>${launcherPath(LAUNCHD_LABEL)}</string>` +
      "<string>/usr/bin/caffeinate</string><string>-i</string><string>/Users/ada/.vite-plus/bin/node</string><string>--no-warnings</string><string>server/nas-backup.ts</string></array>");
    expect(text).toContain("<key>RunAtLoad</key><false/>");
    expect(text).toContain("<key>ProcessType</key><string>Standard</string>");
    expect(text).toContain("<key>Hour</key><integer>6</integer><key>Minute</key><integer>0</integer>");
    expect(text).toContain("<key>WorkingDirectory</key><string>/Users/ada/Projects/life-archive</string>");
    expect(text).toContain("<string>/Users/ada/.vite-plus/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin</string>");
    expect(await readFile(new URL("../../package.json", import.meta.url), "utf8")).toContain('"nas-backup": "node --no-warnings server/nas-backup.ts"');
  });
});
