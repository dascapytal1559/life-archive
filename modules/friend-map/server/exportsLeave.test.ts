// An export leaving the Mac for the NAS (exportsLeave.ts, the core's nasExports.ts), against a real restic repository in
// a temporary folder, with made-up files: every check holds an export back on its own, and one that passes them all
// leaves with its list kept and can be brought back whole. Skipped where restic is not installed.

import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { Effect } from "effect";
import { afterAll, beforeAll, beforeEach, afterEach, describe, expect, it } from "vitest";
import { bringBackExport, keptSnapshotOf, readLeftExport, readLeftExports, Restic, runPromise, setMeta } from "life-archive/sdk/server.ts";
import { EXPORTS_TAG, filesDiffer, copyTestRepository, findRestic, FolderRepository, type PasswordStore, snapshotExports } from "life-archive/sdk/testing.ts";
import { keepFile, mediaFile, mediaFolder } from "../mediaStore.ts";
import { type Db, openArchive } from "./db.ts";
import { exportsOnMac, importedAfterMove, insideHidden, judgeExport, leaveExports, leftAndAway, STAYS_MS } from "./exportsLeave.ts";
import { MOVED_AT } from "./mediaMove.ts";

const DAY = 86_400_000;
/** When the made-up night's snapshot is taken. */
const NIGHT = Date.parse("2026-11-01T06:00:00+11:00");
const FOLDER = "platform-exports/whatsapp/2026-09-28";
const PHOTO = "made-up photo";
const photoHash = createHash("sha256").update(PHOTO).digest("hex");

const resticBin = (() => {
  try {
    return findRestic();
  } catch {
    return null;
  }
})();

class FilePassword implements PasswordStore {
  readonly command: string;
  private readonly file: string;
  constructor(file: string) {
    this.file = file;
    this.command = `cat ${file}`;
  }
  has() {
    return Effect.sync(() => existsSync(this.file));
  }
  store(password: string) {
    return Effect.promise(() => writeFile(this.file, password));
  }
}

const localTime = (at: number) => {
  const date = new Date(at);
  return new Date(at - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 19).replace("T", " ");
};

describe.skipIf(!resticBin)("an export leaving the Mac", () => {
  let root: string;
  let repoRoot: string;
  let dataDir: string;
  let db: Db;
  let restic: Restic;

  beforeAll(async () => {
    repoRoot = await mkdtemp(join(tmpdir(), "friend-map-leave-repo-"));
    await copyTestRepository(resticBin!, repoRoot);
    restic = new Restic(resticBin!, new FolderRepository(join(repoRoot, "repo")), new FilePassword(join(repoRoot, "password")), ["--no-cache", "--no-lock"]);
  }, 60_000);

  afterAll(() => rm(repoRoot, { recursive: true, force: true }));

  async function put(path: string, text: string): Promise<void> {
    await mkdir(dirname(join(dataDir, path)), { recursive: true });
    await writeFile(join(dataDir, path), text);
  }

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), "friend-map-leave-"));
    dataDir = join(root, "data");
    db = openArchive(join(dataDir, "modules", "friend-map", "archive.sqlite"), { dataDir });
    // Imported on 28 September; the warehouse's move a month later; one photo attached, in the warehouse.
    setMeta(db, MOVED_AT, String(NIGHT - 10 * DAY));
    db.exec("PRAGMA foreign_keys = OFF");
    db.prepare("INSERT INTO source (id, platform, connector, kind, label, started_at, status) VALUES (1, 'whatsapp', 'whatsapp-db', 'app-db', ?, ?, 'ok')").run(FOLDER, NIGHT - 34 * DAY);
    db.prepare("INSERT INTO media (sha256, size, first_source_id, origin_path, added_at) VALUES (?, ?, 1, ?, 0)").run(photoHash, PHOTO.length, `${FOLDER}/Message/a.jpg`);
    db.prepare("INSERT INTO attachment (message_id, ordinal, type, size, sha256, file_rank, source_id) VALUES (1, 0, 'image', ?, ?, '22026-09-28', 1)").run(PHOTO.length, photoHash);
    db.exec("PRAGMA foreign_keys = ON");
    await put(`${FOLDER}/Message/a.jpg`, PHOTO);
    await put(`${FOLDER}/ChatStorage.sqlite`, "made-up database");
    await keepFile(mediaFolder(dataDir), join(dataDir, FOLDER, "Message/a.jpg"), { sha256: photoHash, size: PHOTO.length });
  });

  afterEach(async () => {
    db.close();
    await rm(root, { recursive: true, force: true });
    // The repository is shared between the tests, so each forgets what it made.
    const ids = (await runPromise(restic.snapshots(EXPORTS_TAG))).map((s) => s.id);
    if (ids.length > 0) await runPromise(restic.run(["forget", ...ids]));
  });

  const snapshot = (at: number) => runPromise(snapshotExports({ dataDir, restic, now: at, dryRun: false, log: () => {}, time: localTime }));
  const judged = (at: number) => runPromise(judgeExport(db, dataDir, restic, FOLDER, at));
  /** The warehouse's file for the photo with other bytes of its size, which only reading it through SHA-256 finds. */
  const damage = async () => {
    const file = mediaFile(mediaFolder(dataDir), photoHash);
    await rm(file, { force: true });
    await writeFile(file, "x".repeat(PHOTO.length));
  };

  it("lists the chat exports by their dated folders, and the bridges' old live folders: never a rolling copy or another module's", async () => {
    await put("platform-exports/imessage/2026-09-28/Library/SMS/sms.db", "x");
    await put("platform-exports/imessage/2026-11-22/chat.db", "x");
    await put("platform-exports/imessage/mac/chat.db", "x");
    await put("platform-exports/whatsapp/live/ab/c.jpg", "x");
    await put("platform-exports/whatsapp/mac/ChatStorage.sqlite", "x");
    await put("platform-exports/garmin/2026-11-12/a.fit", "x");
    await put("platform-exports/addressbook/2026-09-28/AddressBook.sqlitedb", "x");
    expect(await exportsOnMac(dataDir)).toEqual(["platform-exports/imessage/2026-09-28", FOLDER, "platform-exports/whatsapp/live"]);
  });

  it("stays until the NAS has held it two nights, and two weeks have passed since the move", async () => {
    const at = NIGHT + 7 * DAY;
    expect((await judged(NIGHT - 5 * DAY)).stays).toMatch(/5 days of the 14/);
    // Past the two weeks, but with no snapshot.
    expect((await judged(at)).stays).toMatch(/no kept snapshot two nights old/);
    await snapshot(at - DAY);
    expect((await judged(at)).stays).toMatch(/no kept snapshot two nights old/);
    await snapshot(at - 2 * DAY);
    expect((await judged(at)).stays).toBeNull();
  }, 60_000);

  it("stays if its newest import failed, or check-data names a problem, or the warehouse lost its file", async () => {
    const at = NIGHT + 7 * DAY;
    await snapshot(at - 3 * DAY);
    db.prepare("INSERT INTO source (id, platform, connector, kind, label, started_at, status) VALUES (2, 'whatsapp', 'whatsapp-db', 'app-db', ?, ?, 'failed')").run(FOLDER, at - DAY);
    expect((await judged(at)).stays).toMatch(/newest import of it, or of a part of it, did not succeed/);
    db.prepare("DELETE FROM source WHERE id = 2").run();

    // A part that failed is not hidden by another part, or another connector, succeeding after it.
    const add = db.prepare("INSERT INTO source (id, platform, connector, kind, label, started_at, status) VALUES (?, 'whatsapp', ?, 'app-db', ?, ?, ?)");
    add.run(2, "whatsapp-db", `${FOLDER}/part-1`, at - 3 * DAY, "failed");
    add.run(3, "whatsapp-db", `${FOLDER}/part-2`, at - 2 * DAY, "ok");
    expect((await judged(at)).stays).toMatch(/of a part of it, did not succeed/);
    add.run(4, "whatsapp-other", FOLDER, at - 2 * DAY + 1, "ok");
    expect((await judged(at)).stays).toMatch(/of a part of it, did not succeed/);
    // The same connector's later import of the whole folder clears it; an earlier one would not have.
    add.run(5, "whatsapp-db", FOLDER, at - 4 * DAY, "ok");
    expect((await judged(at)).stays).toMatch(/of a part of it, did not succeed/);
    add.run(6, "whatsapp-db", FOLDER, at - DAY, "ok");
    expect((await judged(at)).stays).toBeNull();
    db.prepare("DELETE FROM source WHERE id > 1").run();


    db.prepare("INSERT INTO tag (name, sort_order, built_in, created_at) VALUES ('  Not Written As The App Writes Tags', 99, 0, 0)").run();
    expect((await judged(at)).stays).toMatch(/check-data names/);
    db.prepare("DELETE FROM tag WHERE name LIKE '  %'").run();

    // check-data's media index, which `npm run check-data` runs too, finds a file that is gone.
    await rm(mediaFile(mediaFolder(dataDir), photoHash), { force: true });
    expect((await judged(at)).stays).toMatch(/check-data names 1 problems/);

    await damage();
    expect((await judged(at)).stays).toMatch(/the warehouse does not hold 1 of the 1 files/);
  }, 60_000);

  it("reads the file of a message its import touched, though the attachment's row has moved to a newer export", async () => {
    const at = NIGHT + 7 * DAY;
    await snapshot(at - 3 * DAY);
    const newer = "platform-exports/whatsapp/2026-10-05";
    db.exec("PRAGMA foreign_keys = OFF");
    db.prepare("INSERT INTO source (id, platform, connector, kind, label, started_at, status) VALUES (2, 'whatsapp', 'whatsapp-db', 'app-db', ?, ?, 'ok')").run(newer, NIGHT - 27 * DAY);
    db.prepare("UPDATE attachment SET source_id = 2").run();
    db.prepare("UPDATE media SET first_source_id = 2, origin_path = ?").run(`${newer}/Message/a.jpg`);
    db.prepare("INSERT INTO message (id, platform, conversation_id, platform_message_id, id_kind, is_from_self, sent_at, type, first_source_id, last_source_id, raw_json) VALUES (1, 'whatsapp', 1, 'made-up-1', 'platform', 0, 0, 'text', 1, 2, '{}')").run();
    db.exec("PRAGMA foreign_keys = ON");
    await damage();
    expect((await judged(at)).stays).toMatch(/the warehouse does not hold 1 of the 1 files/);
  }, 60_000);

  it("stays when the NAS's copy is not the Mac's, byte for byte", async () => {
    const at = NIGHT + 7 * DAY;
    await snapshot(at - 3 * DAY);
    await put(`${FOLDER}/ChatStorage.sqlite`, "changed since the snapshot");
    expect((await judged(at)).stays).toMatch(/the NAS's copy differs: 1 with other bytes/);
    await put(`${FOLDER}/ChatStorage.sqlite`, "made-up database");
    await put(`${FOLDER}/added-later.txt`, "x");
    expect((await judged(at)).stays).toMatch(/the NAS's copy differs: 1 files missing/);
    // Nothing of the check is left behind.
    expect(existsSync(join(dataDir, "backups", "nas", "verify"))).toBe(false);
  }, 60_000);

  it("in a dry run says it may leave and removes nothing; with --apply keeps its list, removes it and can bring it back whole", async () => {
    const at = NIGHT + 7 * DAY;
    await snapshot(at - 3 * DAY);
    const said: string[] = [];
    expect(await runPromise(leaveExports(db, dataDir, restic, { apply: false, now: at, log: (l) => said.push(l) }))).toBe(0);
    expect(said).toEqual([expect.stringMatching(/2026-09-28 may leave: all six checks pass \(2 files/)]);
    expect(existsSync(join(dataDir, FOLDER))).toBe(true);

    expect(await runPromise(leaveExports(db, dataDir, restic, { apply: true, now: at, log: () => {} }))).toBe(1);
    expect(existsSync(join(dataDir, FOLDER))).toBe(false);
    // The warehouse still holds what messages point at.
    expect(await readFile(mediaFile(mediaFolder(dataDir), photoHash), "utf8")).toBe(PHOTO);

    const left = await readLeftExport(dataDir, FOLDER);
    expect(left).toMatchObject({ folder: FOLDER, leftAt: new Date(at).toISOString() });
    expect(left!.files.map((f) => [f.path, f.size])).toEqual([["ChatStorage.sqlite", 16], ["Message/a.jpg", PHOTO.length]]);
    expect((await readLeftExports(dataDir)).map((l) => l.folder)).toEqual([FOLDER]);
    expect(leftAndAway(dataDir, [{ ...left!, folder: "platform-exports/messenger/2026-09-27" }])).toEqual(["platform-exports/messenger/2026-09-27"]);

    await runPromise(bringBackExport({ dataDir, restic, left: left! }));
    expect(await readFile(join(dataDir, FOLDER, "Message/a.jpg"), "utf8")).toBe(PHOTO);
    expect(await readdir(join(dataDir, "backups", "nas"))).not.toContain("from-nas");
    await expect(runPromise(bringBackExport({ dataDir, restic, left: left! }))).rejects.toThrow(/already on this Mac/);
  }, 90_000);

  it("the nightly pass leaves an export from before the move for the supervised run", async () => {
    const at = NIGHT + 7 * DAY;
    await snapshot(at - 3 * DAY);
    const said: string[] = [];
    expect(await runPromise(leaveExports(db, dataDir, restic, { apply: true, afterMoveOnly: true, now: at, log: (l) => said.push(l) }))).toBe(0);
    expect(said).toEqual([]);
    expect(existsSync(join(dataDir, FOLDER))).toBe(true);

    // One imported after the move does leave by itself, once it has been here two weeks.
    db.prepare("UPDATE source SET started_at = ?").run(NIGHT - 9 * DAY);
    expect(await runPromise(leaveExports(db, dataDir, restic, { apply: true, afterMoveOnly: true, now: NIGHT - 9 * DAY + STAYS_MS - DAY, log: () => {} }))).toBe(0);
    expect(await runPromise(leaveExports(db, dataDir, restic, { apply: true, afterMoveOnly: true, now: at, log: () => {} }))).toBe(1);
    expect(existsSync(join(dataDir, FOLDER))).toBe(false);
  }, 90_000);

  it("takes a bridge's old live folder by the same checks, with no import of its own, and only by hand", async () => {
    const live = "platform-exports/whatsapp/live";
    await put(`${live}/${photoHash.slice(0, 2)}/${photoHash}.jpg`, PHOTO);
    db.prepare("UPDATE media SET origin_path = ?").run(`${live}/${photoHash.slice(0, 2)}/${photoHash}.jpg`);
    const at = NIGHT + 7 * DAY;
    await snapshot(at - 3 * DAY);
    expect(await runPromise(leaveExports(db, dataDir, restic, { names: ["whatsapp/live"], apply: true, afterMoveOnly: true, now: at, log: () => {} }))).toBe(0);
    expect(existsSync(join(dataDir, live))).toBe(true);
    await damage();
    expect((await runPromise(judgeExport(db, dataDir, restic, live, at))).stays).toMatch(/the warehouse does not hold 1 of the 1/);
    await rm(mediaFile(mediaFolder(dataDir), photoHash), { force: true });
    await keepFile(mediaFolder(dataDir), join(dataDir, FOLDER, "Message/a.jpg"), { sha256: photoHash, size: PHOTO.length });
    expect(await runPromise(leaveExports(db, dataDir, restic, { names: ["whatsapp/live"], apply: true, now: at, log: () => {} }))).toBe(1);
    expect(existsSync(join(dataDir, live))).toBe(false);
  }, 90_000);

  it("finds an export's imports labelled by an old file name through the warehouse's record of what first brought its files, with the same name's other imports", async () => {
    const at = NIGHT + 7 * DAY;
    await snapshot(at - 3 * DAY);
    // Imported before imports were labelled by folder: the label is the file it was read from.
    db.prepare("UPDATE source SET label = 'made-up-export.zip'").run();
    expect((await judged(at)).stays).toBeNull();
    // Another import under that name that did not succeed, though it brought no file, holds it back.
    db.prepare("INSERT INTO source (id, platform, connector, kind, label, started_at, status) VALUES (2, 'whatsapp', 'whatsapp-db', 'app-db', 'made-up-export.zip', ?, 'failed')").run(NIGHT - 33 * DAY);
    expect((await judged(at)).stays).toMatch(/did not succeed/);
    // With no file brought from it on record either, nothing says it was ever imported.
    db.prepare("DELETE FROM source WHERE id = 2").run();
    db.prepare("UPDATE media SET origin_path = 'platform-exports/whatsapp/2026-10-05/a.jpg'").run();
    expect((await judged(at)).stays).toBe("no import of it is on record");
  }, 60_000);

  it("stays when another import under its old file name brought files from another export, as which export that name means cannot be told", async () => {
    const at = NIGHT + 7 * DAY;
    await snapshot(at - 3 * DAY);
    db.prepare("UPDATE source SET label = 'messages.zip', status = 'failed'").run();
    db.exec("PRAGMA foreign_keys = OFF");
    db.prepare("INSERT INTO source (id, platform, connector, kind, label, started_at, status) VALUES (2, 'whatsapp', 'whatsapp-db', 'app-db', 'messages.zip', ?, 'ok')").run(NIGHT - 30 * DAY);
    const other = "made-up other photo";
    const otherHash = createHash("sha256").update(other).digest("hex");
    db.prepare("INSERT INTO media (sha256, size, first_source_id, origin_path, added_at) VALUES (?, ?, 2, 'platform-exports/whatsapp/2026-10-02/b.jpg', 0)").run(otherHash, other.length);
    db.exec("PRAGMA foreign_keys = ON");
    await put("platform-exports/whatsapp/2026-10-02/b.jpg", other);
    await keepFile(mediaFolder(dataDir), join(dataDir, "platform-exports/whatsapp/2026-10-02/b.jpg"), { sha256: otherHash, size: other.length });
    // Its folder only: a path inside an export may name a chat.
    expect((await judged(at)).stays).toBe("an import under the same file's name also brought files from platform-exports/whatsapp/2026-10-02, so which export it was of cannot be told");
    db.prepare("DELETE FROM media WHERE first_source_id = 2").run();
    expect((await judged(at)).stays).toBeNull();
  }, 60_000);

  it("stays when an import of several exports at once names another of its platform first, as it may have taken this one", async () => {
    const at = NIGHT + 7 * DAY;
    await snapshot(at - 3 * DAY);
    const several = db.prepare("INSERT INTO source (id, platform, connector, kind, label, started_at, status) VALUES (2, 'whatsapp', 'whatsapp-db', 'app-db', ?, ?, 'ok')");
    several.run("platform-exports/whatsapp/2026-10-05 and 1 more", NIGHT - 20 * DAY);
    expect((await judged(at)).stays).toMatch(/an import took several exports at once and names only the first \(platform-exports\/whatsapp\/2026-10-05\)/);
    // One that started before this export can have come (its day's start in the furthest-ahead zone) cannot have taken it.
    db.prepare("UPDATE source SET started_at = ? WHERE id = 2").run(Date.parse("2026-09-27T09:00:00Z"));
    expect((await judged(at)).stays).toBeNull();
    db.prepare("UPDATE source SET started_at = ? WHERE id = 2").run(Date.parse("2026-09-27T11:00:00Z"));
    expect((await judged(at)).stays).toMatch(/an import took several exports at once/);
    db.prepare("UPDATE source SET started_at = ? WHERE id = 2").run(NIGHT - 20 * DAY);
    // Named first, it is this export's own import.
    db.prepare("UPDATE source SET label = ?, status = 'failed' WHERE id = 2").run(`${FOLDER} and 1 more`);
    expect((await judged(at)).stays).toMatch(/did not succeed/);
    // Another platform's says nothing of it.
    db.prepare("UPDATE source SET label = 'platform-exports/signal/2026-10-05 and 1 more' WHERE id = 2").run();
    expect((await judged(at)).stays).toBeNull();
  }, 60_000);

  it("an export brought back waits its two weeks again from its coming back, by hand and in the nightly pass", async () => {
    const at = NIGHT + 7 * DAY;
    await snapshot(at - 3 * DAY);
    // Imported after the move, so the nightly pass would take it.
    db.prepare("UPDATE source SET started_at = ?").run(NIGHT - 9 * DAY);
    expect(await runPromise(leaveExports(db, dataDir, restic, { apply: true, now: at, log: () => {} }))).toBe(1);
    const back = at + 5 * DAY;
    await runPromise(bringBackExport({ dataDir, restic, left: (await readLeftExport(dataDir, FOLDER))!, now: back }));
    expect(await readLeftExport(dataDir, FOLDER)).toMatchObject({ broughtBackAt: new Date(back).toISOString() });
    expect((await judged(back + DAY)).stays).toBe("it has been here 1 days of the 14 since it came back from the NAS");
    const said: string[] = [];
    expect(await runPromise(leaveExports(db, dataDir, restic, { apply: true, afterMoveOnly: true, now: back + DAY, log: (l) => said.push(l) }))).toBe(0);
    expect(said).toEqual([expect.stringMatching(/since it came back from the NAS/)]);
    expect(existsSync(join(dataDir, FOLDER))).toBe(true);
    // Two weeks on, it leaves again, and its new list says nothing of coming back.
    await snapshot(back + 12 * DAY);
    expect(await runPromise(leaveExports(db, dataDir, restic, { apply: true, afterMoveOnly: true, now: back + STAYS_MS, log: () => {} }))).toBe(1);
    expect((await readLeftExport(dataDir, FOLDER))!.broughtBackAt).toBeUndefined();
  }, 120_000);

  it("the snapshot of the exports leaves out a folder being written", async () => {
    await put("platform-exports/imessage/.copying-2026-11-01/chat.db", "x");
    await snapshot(NIGHT);
    const found = await runPromise(keptSnapshotOf(restic, FOLDER, NIGHT + 3 * DAY));
    const listed = await runPromise(restic.run(["ls", found!.id]));
    expect(listed).toContain("/platform-exports/whatsapp/2026-09-28/Message/a.jpg");
    expect(listed).not.toContain(".copying-");
  }, 60_000);

  it("says what differs between two lists of files", () => {
    const file = (path: string, sha256 = "a") => ({ path, size: 1, sha256 });
    expect(filesDiffer([file("a"), file("b")], [file("a"), file("b")])).toBeNull();
    expect(filesDiffer([file("a"), file("b")], [file("a", "c"), file("d")])).toBe("1 files missing, 1 with other bytes, 1 not expected");
  });
});

describe("which exports the nightly pass may take", () => {
  let root: string;
  let db: Db;
  const MOVE = Date.parse("2026-11-23T13:00:00Z");
  const EXPORT = "platform-exports/x/2026-11-20";
  const imports = (on: Db) => on.prepare("INSERT INTO source (platform, connector, kind, label, started_at, status) VALUES (?, ?, ?, ?, ?, 'ok')");

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), "friend-map-after-move-"));
    db = openArchive(join(root, "data", "modules", "friend-map", "archive.sqlite"), { dataDir: join(root, "data") });
    setMeta(db, MOVED_AT, String(MOVE));
  });

  afterEach(async () => {
    db.close();
    await rm(root, { recursive: true, force: true });
  });

  it("only one surely first imported after the move: never one an import before it may have taken though its label cannot say", () => {
    const add = imports(db);
    // Re-imported after the move, its own import from before it on record: from before the move.
    add.run("x", "x-archive", "export", EXPORT, MOVE + DAY);
    expect(importedAfterMove(db, EXPORT)).toBe(true);
    add.run("x", "x-archive", "export", EXPORT, MOVE - DAY);
    expect(importedAfterMove(db, EXPORT)).toBe(false);
    db.prepare("DELETE FROM source WHERE started_at < ?").run(MOVE);

    // An import of several before the move names another export first: it may have taken this one too.
    add.run("x", "x-archive", "export", "platform-exports/x/2026-11-19 and 1 more", MOVE - DAY);
    expect(importedAfterMove(db, EXPORT)).toBe(false);
    // Unless it started before this export can have come (its day's start in the furthest-ahead time zone).
    db.prepare("UPDATE source SET started_at = ? WHERE label LIKE '% more'").run(Date.parse("2026-11-19T09:00:00Z"));
    expect(importedAfterMove(db, EXPORT)).toBe(true);
    db.prepare("DELETE FROM source WHERE label LIKE '% more'").run();

    // Nor one labelled by a file's name from outside the archive's folder, by a connector that has imported it.
    add.run("made-up-platform", "x-archive", "export", "made-up-export.zip", MOVE - DAY);
    expect(importedAfterMove(db, EXPORT)).toBe(false);
    db.prepare("DELETE FROM source WHERE label = 'made-up-export.zip'").run();

    // A live bridge's syncs and another platform's imports say nothing of it.
    add.run("x", "x-bridge", "live", "x-bridge", MOVE - DAY);
    add.run("signal", "signal-export", "export", "platform-exports/signal/2026-11-21 and 1 more", MOVE - DAY);
    add.run("signal", "signal-export", "export", "made-up-signal.zip", MOVE - DAY);
    expect(importedAfterMove(db, EXPORT)).toBe(true);
  });

  it("says no path inside an export: each is cut to the export's folder, the rest of its line left out", () => {
    const said = insideHidden(
      "lstat /made-up/data/platform-exports/messenger/2026-09-28/your_facebook_activity/messages/inbox/made-up-chat_1/a.jpg: no such file\n" +
        "restore of /platform-exports/messenger/2026-09-28 failed; then platform-exports/messenger/2026-09-28-2/inbox/made-up-chat_2 too",
    );
    expect(said).not.toMatch(/made-up-chat|inbox/);
    expect(said).toBe(
      "lstat /made-up/data/platform-exports/messenger/2026-09-28/… (the rest left out: a path inside an export may name a chat)\n" +
        "restore of /platform-exports/messenger/2026-09-28 failed; then platform-exports/messenger/2026-09-28-2/… (the rest left out: a path inside an export may name a chat)",
    );
  });
});
