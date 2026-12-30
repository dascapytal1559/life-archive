import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { BACKUP_NOTE, backupName, backupsToDelete, createBackup, integrityCheck, nasCopies, parseBackupName, pruneBackups, slugLabel, writeBackupNote } from "./backups.ts";
import { importCheck } from "./importRotation.ts";

const CLI = fileURLToPath(new URL("./cli.ts", import.meta.url));
const HOUR = 60 * 60 * 1000;
// Melbourne is UTC+10 in June and UTC+11 in January.
const NOW = Date.parse("2026-06-15T12:00:00+10:00");

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "life-archive-backups-"));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe("backup names", () => {
  it("are Melbourne wall-clock time and a slugged label", () => {
    expect(backupName(NOW, "Before tag cleanup!")).toBe("2026-06-15T120000-before-tag-cleanup.sqlite");
    expect(backupName(Date.parse("2026-01-10T23:30:05Z"), "x")).toBe("2026-01-11T103005-x.sqlite");
    expect(slugLabel("  --Merge  Ada & Bea-- ")).toBe("merge-ada-bea");
    expect(() => backupName(NOW, "!!")).toThrow(/label/);
  });

  it("parse back to the instant and the Melbourne day, in and out of daylight saving", () => {
    expect(parseBackupName("2026-06-15T120000-x.sqlite")).toEqual({ at: NOW, day: "2026-06-15", label: "x" });
    expect(parseBackupName("2026-01-11T103005-x.sqlite")).toEqual({ at: Date.parse("2026-01-10T23:30:05Z"), day: "2026-01-11", label: "x" });
    expect(parseBackupName("2026-06-15T120000-before-import-calls.sqlite")?.label).toBe("before-import-calls");
    expect(parseBackupName("2026-06-15T120000-x.exercise.sqlite")).toEqual({ at: NOW, day: "2026-06-15", label: "x" });
    for (const other of ["archive.sqlite", "archive.sqlite.bak-before-merge", "2026-06-15T120000-x.sqlite.partial", "2026-06-15T1200-x.sqlite", "2026-06-15T120000-X.sqlite"]) {
      expect(parseBackupName(other)).toBeNull();
    }
  });
});

describe("backupsToDelete", () => {
  const at = (hoursAgo: number, label = "x") => backupName(NOW - hoursAgo * HOUR, label);

  it("keeps the newest of each Melbourne day within 48 hours and deletes the rest", () => {
    const names = [
      at(1, "noon"), // 2026-06-15 11:00
      at(3, "morning"), // 2026-06-15 09:00
      at(13, "late"), // 2026-06-14 23:00
      at(20, "evening"), // 2026-06-14 16:00
      at(36, "early"), // 2026-06-14 00:00: same day as "late", older
      at(37, "last-of-13th"), // 2026-06-13 23:00: newest of its day, within 48 hours
      at(49, "too-old"), // 2026-06-13 11:00: past 48 hours
      at(24 * 30, "month-old"),
    ];
    expect(backupsToDelete(names, NOW)).toEqual([at(3, "morning"), at(20, "evening"), at(36, "early"), at(49, "too-old"), at(24 * 30, "month-old")].sort());
  });

  it("leaves every before-import backup to the rotation, and still counts one as its day's newest", () => {
    const names = [
      at(1, "before-import-llm-sessions"), // 2026-06-15 11:00
      at(2, "before-import-imessage"), // 2026-06-15 10:00
      at(3, "before-tag-cleanup"), // 2026-06-15 09:00: neither newest of its day nor before an import
      at(4, "before-import-calls"), // 2026-06-15 08:00
      at(30, "before-import-whatsapp"), // 2026-06-14 06:00: not the newest of its day
      at(29, "late"), // 2026-06-14 07:00: newest of its day
      at(49, "before-import-signal"), // past 48 hours
    ];
    expect(backupsToDelete(names, NOW)).toEqual([at(3, "before-tag-cleanup")]);
    // A label that only has the words elsewhere is not one.
    expect(backupsToDelete([at(2, "after-before-import-x"), at(1, "y")], NOW)).toEqual([at(2, "after-before-import-x")]);
  });

  it("uses Melbourne day boundaries, not UTC ones", () => {
    // 09:30 and 10:30 Melbourne on 15 June are 23:30 on the 14th and 00:30 on the 15th in UTC.
    const names = [at(2.5, "a"), at(1.5, "b")];
    expect(backupsToDelete(names, NOW)).toEqual([at(2.5, "a")]);
  });

  it("deletes a backup older than 48 hours even when it is the only one of its day", () => {
    expect(backupsToDelete([at(48.01)], NOW)).toEqual([at(48.01)]);
    expect(backupsToDelete([at(47.99)], NOW)).toEqual([]);
  });

  it("never deletes the backup just written", () => {
    const older = at(0.5, "older-label-sorts-first");
    const justWritten = backupName(NOW, "a-just-written");
    // Taken in the same second as another would make the other the newest by name.
    const sameSecond = backupName(NOW, "z-same-second");
    expect(backupsToDelete([older, justWritten, sameSecond], NOW, justWritten)).toEqual([older]);
    expect(backupsToDelete([at(100)], NOW, at(100))).toEqual([]);
  });

  it("ignores names that are not backups", () => {
    expect(backupsToDelete(["archive.sqlite.bak-before-merge", "notes.txt", `${at(100)}.partial`, "2026-06-15T120000-x.sqlite-wal"], NOW)).toEqual([]);
  });
});

function makeArchive(file: string): void {
  const db = new DatabaseSync(file);
  db.exec("PRAGMA journal_mode = WAL; CREATE TABLE person (id INTEGER PRIMARY KEY, name TEXT); INSERT INTO person (name) VALUES ('Ada'), ('Bea');");
  db.close();
}

describe("createBackup", () => {
  /** A made-up checkout, with no module unless a test writes one: this checkout's own take seconds to load here. */
  let modulesRoot: string;

  beforeEach(async () => {
    modulesRoot = join(dir, "checkout");
    await mkdir(join(modulesRoot, "modules"), { recursive: true });
  });

  it("writes a checked copy to the backups folder and prunes around it", async () => {
    const archive = join(dir, "core.sqlite");
    makeArchive(archive);
    const backups = join(dir, "backups");
    await mkdir(backups);
    const stale = backupName(NOW - 50 * HOUR, "stale");
    const earlierToday = backupName(NOW - HOUR, "earlier-today");
    const beforeImport = backupName(NOW - 2 * HOUR, "before-import-calls");
    for (const name of [stale, earlierToday, beforeImport, "keep-me.sqlite"]) await writeFile(join(backups, name), "");
    await writeFile(join(dir, "archive.sqlite.bak-before-something"), "");

    const made = await createBackup(dir, backups, "Before test", { now: NOW, modulesRoot });

    expect(made.file).toBe(join(backups, "2026-06-15T120000-before-test.sqlite"));
    expect(made.bytes).toBeGreaterThan(0);
    expect(made.pruned).toEqual([earlierToday, stale].sort());
    expect((await readdir(backups)).sort()).toEqual([beforeImport, "2026-06-15T120000-before-test.sqlite", "keep-me.sqlite"]);
    expect(await readdir(dir)).toContain("archive.sqlite.bak-before-something");
    expect(integrityCheck(made.file)).toBe("ok");
    const copy = new DatabaseSync(made.file, { readOnly: true });
    expect(copy.prepare("SELECT name FROM person ORDER BY id").all().map((row) => row.name)).toEqual(["Ada", "Bea"]);
    copy.close();
  });

  it("removes a copy that fails the integrity check, and prunes nothing", async () => {
    const archive = join(dir, "core.sqlite");
    makeArchive(archive);
    const backups = join(dir, "backups");
    await mkdir(backups);
    const stale = backupName(NOW - 50 * HOUR, "stale");
    await writeFile(join(backups, stale), "");
    await expect(createBackup(dir, backups, "x", { now: NOW, modulesRoot, check: () => "row 3 missing from index" })).rejects.toThrow(/integrity check.*\n.*row 3/);
    expect(await readdir(backups)).toEqual([stale]);
  });

  it("copies each module's database beside the archive's, and the prune keeps or deletes them as one backup", async () => {
    const archive = join(dir, "core.sqlite");
    makeArchive(archive);
    await mkdir(join(dir, "modules", "sample"), { recursive: true });
    makeArchive(join(dir, "modules", "sample", "sample.sqlite"));
    const backups = join(dir, "backups");

    const first = await createBackup(dir, backups, "morning", { now: NOW - HOUR, modulesRoot });
    expect(first.modules).toEqual([join(backups, "2026-06-15T110000-morning.sample.sqlite")]);
    expect(integrityCheck(first.modules[0]!)).toBe("ok");
    const copy = new DatabaseSync(first.modules[0]!, { readOnly: true });
    expect(copy.prepare("SELECT name FROM person ORDER BY id").all().map((row) => row.name)).toEqual(["Ada", "Bea"]);
    copy.close();
    expect((await readdir(backups)).sort()).toEqual(["2026-06-15T110000-morning.sample.sqlite", "2026-06-15T110000-morning.sqlite"]);

    const second = await createBackup(dir, backups, "noon", { now: NOW, modulesRoot });
    expect(second.pruned).toEqual(["2026-06-15T110000-morning.sample.sqlite", "2026-06-15T110000-morning.sqlite"]);
    expect((await readdir(backups)).sort()).toEqual(["2026-06-15T120000-noon.sample.sqlite", "2026-06-15T120000-noon.sqlite"]);
    expect(await pruneBackups(backups, { now: NOW + 49 * HOUR })).toEqual(["2026-06-15T120000-noon.sample.sqlite", "2026-06-15T120000-noon.sqlite"]);
  });

  // The ask of 30 December 2026: each backup before an import held over a gigabyte of databases made again at will.
  it("leaves out a database its module says to, and copies every one of a module that does not load", async () => {
    makeArchive(join(dir, "core.sqlite"));
    const definition = (id: string, exclude: string) =>
      `import { defineModule } from ${JSON.stringify(new URL("../../sdk/server.ts", import.meta.url).href)};\nexport default defineModule({ id: "${id}", backup: { databases: [], exclude: ["${exclude}"] } });\n`;
    for (const { id, code, files } of [
      { id: "orchard", code: `${definition("orchard", "windfalls.sqlite*")}throw new Error("made up");\n`, files: ["orchard.sqlite", "windfalls.sqlite"] },
      { id: "pond", code: definition("pond", "reeds.sqlite*"), files: ["pond.sqlite", "reeds.sqlite"] },
    ]) {
      const installed = join(modulesRoot, "modules", id);
      await mkdir(installed, { recursive: true });
      await writeFile(join(installed, "package.json"), JSON.stringify({ name: "made-up", private: true, lifeArchive: true }));
      await writeFile(join(installed, "module.ts"), code);
      await mkdir(join(dir, "modules", id), { recursive: true });
      for (const file of files) makeArchive(join(dir, "modules", id, file));
    }
    const backups = join(dir, "backups");

    await createBackup(dir, backups, "before-import-calls", { now: NOW, modulesRoot });

    expect((await readdir(backups)).sort()).toEqual(["orchard.sqlite", "pond.sqlite", "sqlite", "windfalls.sqlite"].map((copy) => `2026-06-15T120000-before-import-calls.${copy}`));
  });

  // A part of a backup would fill one of the two kept places.
  it("leaves nothing of a backup when a module's copy fails the integrity check, and prunes nothing", async () => {
    const archive = join(dir, "core.sqlite");
    makeArchive(archive);
    for (const module of ["orchard", "sample"]) {
      await mkdir(join(dir, "modules", module), { recursive: true });
      makeArchive(join(dir, "modules", module, `${module}.sqlite`));
    }
    const backups = join(dir, "backups");
    await mkdir(backups);
    const stale = backupName(NOW - 50 * HOUR, "stale");
    await writeFile(join(backups, stale), "");
    const check = (file: string) => (file.includes(".sample.") ? "row 3 missing from index" : "ok");
    await expect(createBackup(dir, backups, "x", { now: NOW, modulesRoot, check })).rejects.toThrow(/integrity check.*\n.*row 3/);
    expect(await readdir(backups)).toEqual([stale]);
  });

  it("refuses when there is no archive", async () => {
    await expect(createBackup(join(dir, "missing"), join(dir, "backups"), "x")).rejects.toThrow(/no archive/);
  });
});

describe("pruneBackups", () => {
  it("with no NAS backup set, rotates the before-import backups at 48 hours but for the two newest, and without a check deletes none", async () => {
    const at = (hoursAgo: number, label: string) => backupName(NOW - hoursAgo * HOUR, `before-import-${label}`);
    const all = [at(90, "calls"), at(70, "films"), at(60, "books"), at(50, "trips")];
    for (const name of all) await writeFile(join(dir, name), "");
    expect(await pruneBackups(dir, { now: NOW })).toEqual([]);
    const imports = importCheck(dir, { repository: null });
    expect(await pruneBackups(dir, { now: NOW, imports })).toEqual([at(90, "calls"), at(70, "films")]);
    expect(await readdir(dir)).toEqual([at(60, "books"), at(50, "trips")].sort());
    for (const name of [at(20, "calls"), at(10, "films")]) await writeFile(join(dir, name), "");
    await writeFile(join(dir, at(30, "boats")), "");
    expect(await pruneBackups(dir, { now: NOW, imports })).toEqual([at(60, "books"), at(50, "trips")].sort());
  });

  it("lists without deleting on a dry run, and treats a missing folder as empty", async () => {
    const stale = backupName(NOW - 50 * HOUR, "stale");
    await writeFile(join(dir, stale), "");
    expect(await pruneBackups(dir, { now: NOW, dryRun: true })).toEqual([stale]);
    expect(await readdir(dir)).toEqual([stale]);
    expect(await pruneBackups(dir, { now: NOW })).toEqual([stale]);
    expect(await readdir(dir)).toEqual([]);
    expect(await pruneBackups(join(dir, "nowhere"))).toEqual([]);
  });
});

describe("npm run archive -- backup", () => {
  const run = async (...args: string[]) => {
    try {
      const { stdout } = await promisify(execFile)(process.execPath, ["--no-warnings", CLI, ...args, "--data", dir]);
      return { code: 0, stdout, stderr: "" };
    } catch (error) {
      const { code, stdout, stderr } = error as { code: number; stdout: string; stderr: string };
      return { code, stdout, stderr };
    }
  };

  it("takes a backup of the archive without opening it for writing", async () => {
    makeArchive(join(dir, "core.sqlite"));
    const result = await run("backup", "before", "cli", "test");
    expect(result.code).toBe(0);
    expect(result.stdout).toMatch(/Backed up to .*backups\/\d{4}-\d{2}-\d{2}T\d{6}-before-cli-test\.sqlite \(.* MB\), integrity ok\./);
    // The archive was copied as it was, not brought up to the app's schema first.
    const archive = new DatabaseSync(join(dir, "core.sqlite"), { readOnly: true });
    expect(archive.prepare("PRAGMA user_version").get()).toEqual({ user_version: 0 });
    archive.close();
  });

  it("prunes, or lists what would go, and fails without a label or archive", async () => {
    await mkdir(join(dir, "backups"));
    const stale = backupName(Date.now() - 50 * HOUR, "stale");
    await writeFile(join(dir, "backups", stale), "");
    expect((await run("backup", "--prune", "--dry-run")).stdout).toContain(`Would delete ${join(dir, "backups", stale)}`);
    expect(await readdir(join(dir, "backups"))).toEqual([stale]);
    expect((await run("backup", "--prune")).stdout).toContain("1 deleted.");
    expect(await readdir(join(dir, "backups"))).toEqual([]);

    expect(await run("backup")).toMatchObject({ code: 1, stderr: expect.stringMatching(/label/) });
    expect(await run("backup", "x")).toMatchObject({ code: 1, stderr: expect.stringMatching(/no archive/) });
  });
});

describe("a kept backup's note", () => {
  const NOTE = { what: "A made-up copy of the made-up garden's database.", why: "To try the note.", task: "a made-up task, with npm run archive -- made-up", otherCopies: "None known.", deleteWhen: "Once the made-up task is done." };

  it("says what it is, why, when and by whom, every file it holds with its size, its other copies and when to delete it", async () => {
    await mkdir(join(dir, "modules", "garden"), { recursive: true });
    await writeFile(join(dir, "core.sqlite"), "made-up bytes");
    await writeFile(join(dir, "modules", "garden", "garden.sqlite"), "more");
    // A copy not yet checked is no part of it.
    await writeFile(join(dir, "modules", "garden", "other.sqlite.partial"), "half");
    const file = await writeBackupNote(dir, NOTE, { now: NOW });
    expect(file).toBe(join(dir, BACKUP_NOTE));
    expect(await readFile(file, "utf8")).toBe([
      "A backup the life archive keeps for a while, and when it may go",
      "",
      "What this is",
      "  A made-up copy of the made-up garden's database.",
      "",
      "Why it was taken",
      "  To try the note.",
      "",
      "When and by whom",
      "  Taken 2026-06-15T12:00:00+10:00 (2026-06-15, the archive's time zone Australia/Melbourne), by a made-up task, with npm run archive -- made-up",
      "",
      "What it holds",
      "  core.sqlite  13 bytes",
      "  modules/garden/garden.sqlite  4 bytes",
      "",
      "Other copies",
      "  None known.",
      "",
      "When to delete it",
      "  Once the made-up task is done.",
      "",
    ].join("\n"));
    expect((await readdir(dir)).filter((name) => name.startsWith(BACKUP_NOTE))).toEqual([BACKUP_NOTE]);
  });

  it("is written once", async () => {
    await writeBackupNote(dir, NOTE, { now: NOW });
    await expect(writeBackupNote(dir, NOTE, { now: NOW })).rejects.toThrow(/already exists/);
  });

  it("says of the NAS backup only what the settings and its record say", () => {
    expect(nasCopies({ repository: null, status: null, keepDays: 7 })).toBe("The settings name no NAS backup (settings.json's nasBackup.repository is unset), so the archive knows of no other copy: this may be the only one. Any copy outside the archive's own (Time Machine, if this Mac runs it) is not known here.");
    expect(nasCopies({ repository: "made-up/restic", status: { lastFailure: "unreachable" }, keepDays: 7 })).toMatch(/^The settings name a NAS backup \(nasBackup\.repository: made-up\/restic\), but its record \(backups\/nas-backup\.json\) holds no run that finished, so the archive knows of no other copy/);
    expect(nasCopies({ repository: "made-up/restic", status: { lastSuccessAt: "2026-06-15T02:00:00.000Z", lastSuccessHost: "nas", snapshots: ["2026-06-09T02:00:00Z", "2026-06-15T02:00:00Z"] }, keepDays: 7 })).toBe(
      "The NAS backup (nasBackup.repository: made-up/restic) takes a checked copy of core.sqlite and of every module's database each night, but one its module leaves out as it can be made again, and keeps the newest snapshot of each of its last 7 days. Its record says its last run finished 2026-06-15T02:00:00.000Z on nas, with 2 snapshots there (2026-06-09 to 2026-06-15). So the nights' snapshots from before this backup hold what it holds, as each night had it, until they are forgotten: about 7 days after it was taken, this folder is the only copy of anything deleted from the archive since. While it is kept in backups-kept/, this folder goes into each night's snapshot too, and stays in the NAS's for 7 days after it is deleted. Any copy outside the archive's own (Time Machine, if this Mac runs it) is not known here.",
    );
  });
});
