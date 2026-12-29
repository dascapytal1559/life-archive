// The media warehouse (../mediaStore.ts): the store's own promises, the schema step that refuses until the files are
// in, the one-time move, the writer's file-first rule, the checks. Made-up files only, in a temporary folder.

import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { chmod, copyFile, mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { transaction } from "life-archive/sdk/server.ts";
import { clearStaleIncoming, keepFile, mediaFile, mediaFolder, verifyWarehouse, warehouseFiles } from "../mediaStore.ts";
import { type Db, MIGRATIONS, openArchive, SCHEMA_VERSION } from "./db.ts";

import { rankOfFolder, rankOfSource } from "./fileRanks.ts";
import { checkMediaIndex } from "./mediaChecks.ts";
import { keepAttachedFiles } from "./mediaIntake.ts";
import { MOVED_AT, planMediaMove, runMediaMove } from "./mediaMove.ts";
import { mediaWarehouseMigration, rankOfOldPath } from "./mediaWarehouseMigration.ts";
import { storageReport } from "./storage.ts";
import { ImportSession } from "./write.ts";

/** The archive's version just before the move into the warehouse (the steps after it wait on it). */
const BEFORE_WAREHOUSE = MIGRATIONS.indexOf(mediaWarehouseMigration);

const sha256 = (bytes: string) => createHash("sha256").update(bytes).digest("hex");
const content = (text: string) => ({ text, sha256: sha256(text), size: Buffer.byteLength(text) });

let dataDir: string;
let warehouse: string;
const archiveFile = () => join(dataDir, "modules", "friend-map", "archive.sqlite");

beforeEach(async () => {
  dataDir = await mkdtemp(join(tmpdir(), "friend-map-warehouse-"));
  warehouse = mediaFolder(dataDir);
});

afterEach(async () => {
  await rm(dataDir, { recursive: true, force: true });
});

async function put(path: string, text: string): Promise<string> {
  const file = join(dataDir, path);
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, text);
  return file;
}

describe("the store", () => {
  it("keeps one read-only file per content, named by its hash alone, and leaves a second copy of it as it is", async () => {
    const photo = content("made-up photo");
    const from = await put("platform-exports/x/2026-10-01/a.jpg", photo.text);
    expect(await keepFile(warehouse, from, photo)).toBe(true);
    const kept = mediaFile(warehouse, photo.sha256);
    expect(kept).toBe(join(warehouse, photo.sha256.slice(0, 2), photo.sha256));
    expect(await readFile(kept, "utf8")).toBe(photo.text);
    expect((await stat(kept)).mode & 0o777).toBe(0o400);
    const before = (await stat(kept)).mtimeMs;
    const again = await put("platform-exports/x/2026-10-08/b.jpg", photo.text);
    expect(await keepFile(warehouse, again, photo)).toBe(false);
    expect((await stat(kept)).mtimeMs).toBe(before);
    expect(await readdir(join(warehouse, ".incoming"))).toEqual([]);
  });

  it("puts nothing in the warehouse when the bytes are not the recorded hash", async () => {
    const photo = content("the recorded bytes");
    const from = await put("platform-exports/x/2026-10-01/a.jpg", "other bytes, same job");
    await expect(keepFile(warehouse, from, photo)).rejects.toThrow(/hashed as/);
    expect(existsSync(mediaFile(warehouse, photo.sha256))).toBe(false);
    expect(await readdir(join(warehouse, ".incoming"))).toEqual([]);
  });

  it("finds a damaged file and a stray by reading every file, and passes over its hidden folders", async () => {
    const whole = content("whole");
    const damaged = content("damaged");
    await keepFile(warehouse, await put("a", whole.text), whole);
    await keepFile(warehouse, await put("b", damaged.text), damaged);
    const file = mediaFile(warehouse, damaged.sha256);
    await chmod(file, 0o600);
    await writeFile(file, "DAMAGED");
    await put(`modules/friend-map/media/${whole.sha256.slice(0, 2)}/not-a-hash`, "stray");
    await put("modules/friend-map/media/.ledger/matrix-bridge.jsonl", "{}\n");
    const check = await verifyWarehouse(warehouse);
    expect(check).toMatchObject({ files: 2, damaged: [damaged.sha256], whole: [whole.sha256] });
    expect(check.misnamed).toEqual([`${whole.sha256.slice(0, 2)}/not-a-hash`]);
  });

  it("clears only what a stopped process left in .incoming a day ago", async () => {
    await put("modules/friend-map/media/.incoming/fresh", "x");
    await put("modules/friend-map/media/.incoming/old", "x");
    const old = (await stat(join(warehouse, ".incoming/old"))).mtimeMs + 2 * 86_400_000;
    await rm(join(warehouse, ".incoming/fresh"));
    await put("modules/friend-map/media/.incoming/fresh", "x");
    expect(await clearStaleIncoming(warehouse, old)).toBe(2);
    expect(await readdir(join(warehouse, ".incoming"))).toEqual([]);
  });
});

describe("how current a file's import is", () => {
  it("ranks any export over a live bridge, a later export over an earlier, from the import's own record", () => {
    const day = Date.parse("2026-11-20T02:00:00Z");
    expect(rankOfSource("live", "sync", day)).toBe("1");
    expect(rankOfSource("export", "platform-exports/messenger/2026-10-11-2", day)).toBe("22026-10-11-2");
    expect(rankOfSource("export", "platform-exports/messenger/2026-10-11/part-1.zip and 2 more", day)).toBe("22026-10-11");
    // Restored into any folder, it keeps its date; the Mac's rolling copy counts as of the day it was read.
    expect(rankOfSource("export", "2026-09-28", day)).toBe("22026-09-28");
    expect(rankOfSource("app-db", "platform-exports/imessage/mac", day)).toBe(rankOfFolder("mac", day));
    expect(rankOfFolder("mac", day) > rankOfFolder("2026-10-11", day)).toBe(true);
    expect(rankOfOldPath("platform-exports/whatsapp/live/ab/x.jpg", day)).toBe("1");
    expect(rankOfOldPath("archive/media/whatsapp/ab/x.jpg", day)).toBe("0");
    expect(rankOfOldPath("platform-exports/whatsapp/2026-09-28/Message/x.jpg", day)).toBe("22026-09-28");
  });
});

/** An archive as the code before the warehouse left it: `rows` attachments pointing into exports by their local_path. */
function oldArchive(rows: Array<{ path: string | null; file?: { sha256: string; size: number }; mime?: string | null }>): void {
  const db = openArchive(archiveFile(), { dataDir, version: BEFORE_WAREHOUSE });
  try {
    db.exec("PRAGMA foreign_keys = OFF");
    transaction(db, () => {
      db.prepare("INSERT INTO source (id, platform, connector, kind, label, started_at, status) VALUES (1, 'whatsapp', 'whatsapp-db', 'export', 'platform-exports/whatsapp/2026-09-28', 1000, 'ok')").run();
      db.prepare("INSERT INTO import_person (id, platform, key, key_kind, display_name, first_seen_at, last_seen_at) VALUES (1, 'whatsapp', 'ada', 'name', 'Ada Sample', 1000, 1000)").run();
      db.prepare("INSERT INTO conversation (id, platform, platform_conversation_id, type) VALUES (1, 'whatsapp', 'c', 'direct')").run();
      rows.forEach((row, i) => {
        db.prepare(
          `INSERT INTO message (id, platform, conversation_id, platform_message_id, id_kind, sender_account_id, is_from_self, sent_at, type, first_source_id, last_source_id, raw_json)
           VALUES (?, 'whatsapp', 1, ?, 'platform', 1, 0, ?, 'media', 1, 1, '{}')`,
        ).run(i + 1, `m${i}`, 1000 + i);
        db.prepare("INSERT INTO attachment (message_id, ordinal, type, mime, size, sha256, local_path, source_id) VALUES (?, 0, 'image', ?, ?, ?, ?, 1)")
          .run(i + 1, row.mime ?? null, row.file?.size ?? null, row.file?.sha256 ?? null, row.path);
      });
    });
  } finally {
    db.close();
  }
}

/** The move's lines, kept. */
const moved = async (apply: boolean) => {
  const lines: string[] = [];
  await runMediaMove(archiveFile(), dataDir, { apply, log: (line) => lines.push(line) });
  return lines;
};

describe("the move into the warehouse", () => {
  const X = content("made-up photo x");
  const Y = content("made-up video y");
  const pathX = "platform-exports/whatsapp/2026-09-28/Message/a/x.jpg";
  const pathX2 = "platform-exports/whatsapp/2026-10-04/Message/b/x-again.jpg";
  const pathY = "platform-exports/whatsapp/live/ab/y.mp4";

  async function exportsAndArchive() {
    await put(pathX, X.text);
    await put(pathX2, X.text);
    await put(pathY, Y.text);
    oldArchive([
      { path: pathX, file: X, mime: "image/jpeg" },
      { path: pathX2, file: X, mime: "image/jpeg" },
      // A file with no recorded type: the old file's name is the last place that says it.
      { path: pathY, file: Y, mime: null },
      { path: null },
    ]);
  }

  it("refuses to open an archive whose files have not moved, saying what to run, and leaves it as it was", async () => {
    await exportsAndArchive();
    expect(() => openArchive(archiveFile(), { dataDir })).toThrow(/migrate media-warehouse/);
    const db = new DatabaseSync(archiveFile(), { readOnly: true });
    expect((db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version).toBe(BEFORE_WAREHOUSE);
    expect(db.prepare("SELECT count(*) AS n FROM attachment WHERE local_path IS NOT NULL").get()).toEqual({ n: 3 });
    db.close();
  });

  it("says how to undo it, in its last line and its note, and those steps give back the backup with a log left beside the archive", async () => {
    await exportsAndArchive();
    const done = (await moved(true)).at(-1)!;
    const backup = join(dataDir, /put (\S+)\/archive\.sqlite back/.exec(done)![1]!, "archive.sqlite");
    const log = `${archiveFile()}-wal`;
    const aside = [...done.matchAll(/modules\/friend-map\/archive\.sqlite-(?:wal|shm)/g)].map(([file]) => join(dataDir, file));
    expect(aside).toEqual([log, `${archiveFile()}-shm`]);
    const note = await readFile(join(dirname(backup), "NOTE.txt"), "utf8");
    for (const name of ["archive.sqlite-wal", "archive.sqlite-shm"]) expect(note).toContain(name);

    // What a server killed after the move leaves beside the archive.
    const live = new DatabaseSync(archiveFile());
    live.exec("PRAGMA journal_mode = WAL; PRAGMA wal_autocheckpoint = 0; CREATE TABLE written_after_the_move (id INTEGER)");
    const left = await readFile(log);
    live.close();
    const standing = () => {
      const db = new DatabaseSync(archiveFile());
      try {
        return {
          version: (db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version,
          later: db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'written_after_the_move'").get() !== undefined,
        };
      } finally {
        db.close();
      }
    };

    // Put back with that log still there, SQLite replays it onto the backup, which is then not the backup.
    await copyFile(backup, archiveFile());
    await writeFile(log, left);
    let replayed: unknown;
    try {
      replayed = standing();
    } catch (error) {
      replayed = (error as Error).message;
    }
    expect(replayed).not.toEqual({ version: BEFORE_WAREHOUSE, later: false });

    // As the steps say: the log moved aside first.
    await copyFile(backup, archiveFile());
    await writeFile(log, left);
    for (const file of aside) await rm(file, { force: true });
    expect(standing()).toEqual({ version: BEFORE_WAREHOUSE, later: false });
  });

  it("opens a new archive with nothing to move, its media in the warehouse from its first day", () => {
    const before = Date.now();
    const db = openArchive(archiveFile(), { dataDir });
    expect((db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version).toBe(SCHEMA_VERSION);
    expect((db.prepare("PRAGMA table_info(attachment)").all() as Array<{ name: string }>).map((c) => c.name)).not.toContain("local_path");
    // So its exports leave the Mac by the rule an archive that moved has, not never.
    expect(Number((db.prepare("SELECT value FROM meta WHERE key = ?").get(MOVED_AT) as { value: string }).value)).toBeGreaterThanOrEqual(before);
    db.close();
  });

  it("in a dry run says what it would do and changes nothing", async () => {
    await exportsAndArchive();
    const lines = await moved(false);
    expect(lines.join("\n")).toMatch(/Attachments with a file: 3 \(3 paths\); with none: 1/);
    expect(lines.join("\n")).toMatch(/Distinct contents: 2/);
    expect(lines.join("\n")).toMatch(/Nothing changed/);
    expect(existsSync(warehouse)).toBe(false);
    expect(await readdir(join(dataDir, "modules", "friend-map"))).not.toContain("media");
  });

  it("refuses when a file is not at its recorded size, moving nothing", async () => {
    await exportsAndArchive();
    await writeFile(join(dataDir, pathY), "cut sho");
    await expect(moved(true)).rejects.toThrow(/nothing was moved/);
    expect(existsSync(warehouse)).toBe(false);
  });

  it("copies each content in once, points every attachment at it by hash, keeps the types, logs the old paths and carries the bridges' ledgers", async () => {
    await exportsAndArchive();
    await put("platform-exports/.ledger/matrix-whatsapp.jsonl", `${[
      JSON.stringify({ key: "mxc://y", stored: { sha256: Y.sha256, size: Y.size, path: "whatsapp/live/ab/y.mp4" } }),
      JSON.stringify({ key: "mxc://gone", stored: { sha256: "0".repeat(64), size: 1, path: "whatsapp/live/00/gone.jpg" } }),
    ].join("\n")}\n`);
    const lines = await moved(true);
    expect(lines.join("\n")).toMatch(/Copied 2 files in/);
    expect(lines.join("\n")).toMatch(/3 attachments point at 2 files/);

    expect(await readFile(mediaFile(warehouse, X.sha256), "utf8")).toBe(X.text);
    expect(await readFile(mediaFile(warehouse, Y.sha256), "utf8")).toBe(Y.text);
    // Nothing is deleted.
    for (const path of [pathX, pathX2, pathY]) expect(existsSync(join(dataDir, path))).toBe(true);

    const db = openArchive(archiveFile(), { dataDir });
    try {
      expect(db.prepare("SELECT message_id AS m, mime, sha256, file_rank AS rank FROM attachment ORDER BY message_id").all().map((r) => ({ ...r }))).toEqual([
        { m: 1, mime: "image/jpeg", sha256: X.sha256, rank: "22026-09-28" },
        { m: 2, mime: "image/jpeg", sha256: X.sha256, rank: "22026-10-04" },
        { m: 3, mime: "video/mp4", sha256: Y.sha256, rank: "1" },
        { m: 4, mime: null, sha256: null, rank: null },
      ]);
      expect(db.prepare("SELECT sha256, size, mime, first_source_id AS source, origin_path AS origin FROM media ORDER BY origin_path").all().map((r) => ({ ...r }))).toEqual([
        { sha256: X.sha256, size: X.size, mime: "image/jpeg", source: 1, origin: pathX },
        { sha256: Y.sha256, size: Y.size, mime: "video/mp4", source: 1, origin: pathY },
      ]);
      expect(Number((db.prepare("SELECT value FROM meta WHERE key = ?").get(MOVED_AT) as { value: string }).value)).toBeGreaterThan(0);
      expect(db.prepare("PRAGMA foreign_key_check").all()).toEqual([]);
      expect(checkMediaIndex(db, dataDir)).toEqual([]);
    } finally {
      db.close();
    }

    // Every old pointer is in the log.
    const logName = (await readdir(join(dataDir, "archive"))).find((name) => name.startsWith("repoint-"))!;
    const logged = (await readFile(join(dataDir, "archive", logName), "utf8")).trim().split("\n").map((line) => JSON.parse(line) as { local_path: string });
    expect(logged.map((l) => l.local_path)).toEqual([pathX, pathX2, pathY]);
    // The backup is kept with a note saying when it may go.
    const kept = (await readdir(join(dataDir, "backups-kept")))[0]!;
    expect((await readdir(join(dataDir, "backups-kept", kept))).sort()).toEqual(["NOTE.txt", "archive.sqlite"]);
    expect(await readFile(join(dataDir, "backups-kept", kept, "NOTE.txt"), "utf8")).toMatch(/When to delete it/);
    // The bridge downloads none of it again; an entry whose file is not held is not carried.
    expect((await readFile(join(warehouse, ".ledger/matrix-whatsapp.jsonl"), "utf8")).trim().split("\n").map((line) => JSON.parse(line))).toEqual([
      { key: "mxc://y", stored: { sha256: Y.sha256, size: Y.size, path: `${Y.sha256.slice(0, 2)}/${Y.sha256}` } },
    ]);

    await expect(planMediaMove(archiveFile(), dataDir)).rejects.toThrow(/already in the warehouse/);
  });

  it("run again after stopping part way, takes what is in as it is and finishes", async () => {
    await exportsAndArchive();
    await keepFile(warehouse, join(dataDir, pathX), X);
    expect((await planMediaMove(archiveFile(), dataDir)).alreadyIn).toBe(1);
    expect((await moved(true)).join("\n")).toMatch(/Copied 1 files in/);
    let held = 0;
    for await (const _ of warehouseFiles(warehouse)) held++;
    expect(held).toBe(2);
  });
});

describe("the writer", () => {
  let db: Db;

  beforeEach(() => {
    db = openArchive(archiveFile(), { dataDir });
    db.prepare("INSERT INTO source (id, platform, connector, kind, label, started_at, status) VALUES (1, 'x', 'x-archive', 'export', 'platform-exports/x/2026-10-01', 1000, 'ok')").run();
  });

  afterEach(() => db.close());

  const session = (options = { dataDir: dataDir as string | undefined }) => {
    const s = new ImportSession(db, "x", 1, "export", options);
    s.apply({ kind: "account", key: "A", keyKind: "name", displayName: "Ada Sample" });
    s.apply({ kind: "conversation", id: "c", type: "direct", members: ["A"] });
    s.apply({ kind: "message", id: "m1", idKind: "platform", conversation: "c", sender: "A", isFromSelf: false, sentAt: 5, type: "media", raw: {} });
    return s;
  };

  it("writes no row for a file the warehouse does not hold, and the transaction leaves nothing", async () => {
    const photo = content("not copied in");
    const path = await put("platform-exports/x/2026-10-01/a.jpg", photo.text);
    expect(() => transaction(db, () => session().apply({ kind: "attachment", message: "m1", ordinal: 0, type: "image", inPlace: { ...photo, path } }))).toThrow(/does not hold/);
    expect(db.prepare("SELECT count(*) AS n FROM media").get()).toEqual({ n: 0 });
    expect(db.prepare("SELECT count(*) AS n FROM attachment").get()).toEqual({ n: 0 });
  });

  it("lists a file the import copied in, from the export's place, with the type its name gives", async () => {
    const photo = content("copied in");
    const path = await put("platform-exports/x/2026-10-01/dm/a.jpg", photo.text);
    const event = { kind: "attachment", message: "m1", ordinal: 0, type: "image", filename: "a.jpg", inPlace: { sha256: photo.sha256, size: photo.size, path } } as const;
    expect(await keepAttachedFiles([event], db, { platform: "x", folder: dataDir })).toBe(1);
    transaction(db, () => session().apply(event));
    expect({ ...db.prepare("SELECT size, mime, first_source_id AS source, origin_path AS origin FROM media").get() }).toEqual({
      size: photo.size, mime: "image/jpeg", source: 1, origin: "platform-exports/x/2026-10-01/dm/a.jpg",
    });
    expect({ ...db.prepare("SELECT mime, file_rank AS rank FROM attachment").get() }).toEqual({ mime: "image/jpeg", rank: "22026-10-01" });
    // The same file again is the same row, and copied no second time.
    expect(await keepAttachedFiles([event], db, { platform: "x", folder: dataDir })).toBe(0);
  });

  it("copies no file for a message already known as another connector's record", async () => {
    const photo = content("the other record's");
    const path = await put("platform-exports/x/2026-10-01/a.jpg", photo.text);
    transaction(db, () => session());
    db.prepare("INSERT INTO message_alias (platform, platform_message_id, message_id, source_id) VALUES ('x', 'alias', 1, 1)").run();
    const event = { kind: "attachment", message: "alias", ordinal: 0, type: "image", inPlace: { sha256: photo.sha256, size: photo.size, path } } as const;
    expect(await keepAttachedFiles([event], db, { platform: "x", folder: dataDir })).toBe(0);
    expect(existsSync(mediaFile(warehouse, photo.sha256))).toBe(false);
  });

  it("in a dry run names files it never copied, and looks for none", () => {
    const photo = content("a dry run's");
    transaction(db, () => session({ dataDir: undefined }).apply({ kind: "attachment", message: "m1", ordinal: 0, type: "image", inPlace: { ...photo, path: "/elsewhere/a.jpg" } }));
    expect(db.prepare("SELECT count(*) AS n FROM media").get()).toEqual({ n: 1 });
  });

  it("check-data names a file the index lists that is not there at its size", async () => {
    const photo = content("will go missing");
    await keepFile(warehouse, await put("a", photo.text), photo);
    db.prepare("INSERT INTO media (sha256, size, added_at) VALUES (?, ?, 0)").run(photo.sha256, photo.size);
    expect(checkMediaIndex(db, dataDir)).toEqual([]);
    await rm(mediaFile(warehouse, photo.sha256), { force: true });
    expect(checkMediaIndex(db, dataDir)).toEqual([expect.stringMatching(/1 files the index lists are not there/)]);
  });

  it("storage reports the warehouse from its index, with what nothing points at", async () => {
    const pointed = content("pointed at");
    const replaced = content("an older version");
    for (const file of [pointed, replaced]) {
      await keepFile(warehouse, await put(`f-${file.sha256}`, file.text), file);
      db.prepare("INSERT INTO media (sha256, size, added_at) VALUES (?, ?, 0)").run(file.sha256, file.size);
    }
    transaction(db, () => session().apply({ kind: "attachment", message: "m1", ordinal: 0, type: "image", stored: { ...pointed, path: "x" } }));
    await put("platform-exports/x/2026-10-01/archive.zip", "zipped");
    const report = await storageReport(db, dataDir);
    expect(report.warehouse).toEqual({ files: 2, bytes: pointed.size + replaced.size, unpointedFiles: 1, unpointedBytes: replaced.size });
    expect(report.platforms.find((p) => p.platform === "x")).toMatchObject({
      mediaFiles: 1, mediaBytes: pointed.size, exports: [{ folder: "2026-10-01", bytes: 6, zipBytes: 6 }],
    });
  });
});
