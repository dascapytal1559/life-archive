import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { Effect } from "effect";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { dayKey, readLeftExport, Restic, runPromise, setMeta, writeLeftExport } from "life-archive/sdk/server.ts";
import { EXPORTS_TAG, copyTestRepository, findRestic, FolderRepository, type PasswordStore, snapshotExports } from "life-archive/sdk/testing.ts";
import { type Db, openArchive } from "./db.ts";
import { MOVED_AT, UNDO_BACKUP } from "./mediaMove.ts";
import { applyPrune, type NasReach, planPrune } from "./prune.ts";

const DAY = 86_400_000;
const MOVE = Date.parse("2026-11-20T12:00:00Z");
const IMPORTED = MOVE + 5 * DAY;
const LATER = IMPORTED + 20 * DAY;
const OLD = "platform-exports/calls/2026-11-25";
const NEW = "platform-exports/calls/2026-11-26";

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

let dataDir: string;
let db: Db;
/** How many times a copy's judgement tried to reach the NAS this test has none of. */
let nasReached = 0;
const noNas: NasReach = Effect.suspend(() => {
  nasReached++;
  return Effect.fail(new Error("the made-up NAS is out of reach"));
});

beforeEach(async () => {
  nasReached = 0;
  dataDir = await mkdtemp(join(tmpdir(), "friend-map-prune-"));
  db = openArchive(join(dataDir, "modules", "friend-map", "archive.sqlite"), { dataDir });
});

afterEach(async () => {
  db.close();
  await rm(dataDir, { recursive: true, force: true });
});

async function put(path: string, data: string | Buffer = "made-up bytes"): Promise<void> {
  await mkdir(dirname(join(dataDir, path)), { recursive: true });
  await writeFile(join(dataDir, path), data);
}

/** Two dated copies of the call history. */
async function calls(): Promise<void> {
  await put(`${OLD}/CallHistory.storedata`);
  await put(`${NEW}/CallHistory.storedata`);
}

/** A good import of `folder`, on record. */
const imported = (folder: string, at: number) =>
  db.prepare("INSERT INTO source (platform, connector, kind, label, started_at, status) VALUES ('calls', 'call-history', 'app-db', ?, ?, 'ok')").run(folder, at);

const listed = (...path: string[]) => readdir(join(dataDir, ...path)).then((names) => names.sort());

describe("planPrune and applyPrune: copies", () => {
  it("finds the older copies of a whole source, never the newest or an export that is not such a copy, and with no move on record keeps them all", async () => {
    // This Mac's Messages, day by day.
    await put("platform-exports/imessage/2026-09-28/Library/SMS/sms.db");
    await put("platform-exports/imessage/2026-10-01/chat.db", "a".repeat(100));
    await put("platform-exports/imessage/2026-10-01/Attachments/0a/one.heic");
    await put("platform-exports/imessage/2026-10-02/chat.db");
    await put("platform-exports/imessage/2026-10-02-2/chat.db");
    await put("platform-exports/imessage/2026-10-03/chat.db");
    // The iPhone's address book and the Mac's Contacts: only the Mac's older copy counts.
    await put("platform-exports/addressbook/2026-09-01/AddressBook.sqlitedb");
    await put("platform-exports/addressbook/2026-10-01/AddressBook-v22.abcddb");
    await put("platform-exports/addressbook/2026-10-03/AddressBook-v22.abcddb");
    // A single call-history copy, two Discord packages, and Meta's downloads, which are never copies.
    await put("platform-exports/calls/2026-10-03/CallHistory.storedata");
    await put("platform-exports/discord/2026-10-05/package.zip");
    await put("platform-exports/discord/2026-11-05/package.zip");
    await put("platform-exports/messenger/2026-10-01/your_facebook_activity/messages/a.json");
    await put("platform-exports/messenger/2026-10-08/your_facebook_activity/messages/a.json");
    // A folder copied by hand under another name, and one being made.
    await put("platform-exports/imessage/by-hand/chat.db");
    await put("platform-exports/imessage/.copying-2026-10-04/chat.db");

    // A new archive has its move on record from its first day; this one is taken as from before any move.
    db.prepare("DELETE FROM meta WHERE key = ?").run(MOVED_AT);
    const plan = await planPrune(db, dataDir, noNas);
    expect(plan.copies).toEqual([]);
    expect(plan.keptCopies.map((c) => c.folder)).toEqual([
      "platform-exports/imessage/2026-10-01",
      "platform-exports/imessage/2026-10-02",
      "platform-exports/imessage/2026-10-02-2",
      "platform-exports/addressbook/2026-10-01",
      "platform-exports/discord/2026-10-05",
    ]);
    expect(plan.keptCopies[0].why).toContain("not on record");
    expect(await applyPrune(db, dataDir, noNas, plan)).toMatchObject({ removedCopies: 0, left: [] });
    expect(existsSync(join(dataDir, "platform-exports/imessage/2026-10-01/Attachments/0a/one.heic"))).toBe(true);
    expect(nasReached).toBe(0);
  });

  it("looks only at the platforms named", async () => {
    await put("platform-exports/imessage/2026-10-01/chat.db");
    await put("platform-exports/imessage/2026-10-02/chat.db");
    await put("platform-exports/discord/2026-10-05/package.zip");
    await put("platform-exports/discord/2026-11-05/package.zip");
    expect((await planPrune(db, dataDir, noNas, { copies: ["imessage", "calls"] })).keptCopies.map((c) => c.folder)).toEqual(["platform-exports/imessage/2026-10-01"]);
  });

  it("takes the rolling folder's copy as the newest, so every dated copy of Messages is an older one", async () => {
    await put("platform-exports/imessage/2026-09-28/Library/SMS/sms.db");
    await put("platform-exports/imessage/2026-10-01/chat.db");
    await put("platform-exports/imessage/2026-10-02/chat.db");
    await put("platform-exports/imessage/mac/chat.db");
    const plan = await planPrune(db, dataDir, noNas, { copies: ["imessage"] });
    expect(plan.keptCopies.map((c) => c.folder)).toEqual(["platform-exports/imessage/2026-10-01", "platform-exports/imessage/2026-10-02"]);
  });
});

describe("planPrune: the warehouse's move, and the checks before the NAS", () => {
  /** The backup the move keeps, by which it can be undone. */
  const undoBackup = () => put(`backups-kept/2026-11-20T12-00-00-000Z${UNDO_BACKUP}/archive.sqlite`);

  it("keeps a day from on or before the move with its attachments while the backup that undoes the move is kept, reaching no NAS; then judges it as any other", async () => {
    setMeta(db, MOVED_AT, String(MOVE));
    await undoBackup();
    const moveDay = dayKey(MOVE);
    await put("platform-exports/imessage/2026-11-01/chat.db");
    await put("platform-exports/imessage/2026-11-01/Attachments/0a/one.heic");
    await put(`platform-exports/imessage/${moveDay}/chat.db`);
    await put("platform-exports/imessage/mac/chat.db");

    const plan = await planPrune(db, dataDir, noNas, { now: LATER });
    expect(plan.copies).toEqual([]);
    const kept = `on or before the warehouse's move (${moveDay}), and undoing the move needs it while backups-kept/2026-11-20T12-00-00-000Z${UNDO_BACKUP} is kept`;
    expect(plan.keptCopies).toEqual([
      { folder: "platform-exports/imessage/2026-11-01", why: expect.stringContaining(kept) },
      { folder: `platform-exports/imessage/${moveDay}`, why: expect.stringContaining(kept) },
    ]);
    expect(nasReached).toBe(0);

    // The backup gone, the move can no longer be undone: each day goes by the checks, its import first.
    await rm(join(dataDir, "backups-kept"), { recursive: true });
    imported("platform-exports/imessage/2026-11-01", MOVE - 19 * DAY);
    expect((await planPrune(db, dataDir, noNas, { now: LATER })).keptCopies).toEqual([
      { folder: "platform-exports/imessage/2026-11-01", why: expect.stringContaining("could not be judged") },
      { folder: `platform-exports/imessage/${moveDay}`, why: "no import of it is on record" },
    ]);
    expect(nasReached).toBe(1);
  });

  it("takes a copy of the Contacts, which has no import of its own, by the other checks, its two weeks from the day it is named by", async () => {
    setMeta(db, MOVED_AT, String(MOVE));
    await put("platform-exports/addressbook/2026-09-01/AddressBook.sqlitedb");
    await put("platform-exports/addressbook/2026-11-27/AddressBook-v22.abcddb");
    await put("platform-exports/addressbook/mac/AddressBook-v22.abcddb");
    // 2026-11-27 ends by 2026-11-29 in any time zone: 13 days on, it waits; 14, it goes on to the NAS.
    const named = Date.parse("2026-11-29T00:00:00Z");
    expect((await planPrune(db, dataDir, noNas, { copies: ["addressbook"], now: named + 13 * DAY })).keptCopies).toEqual([
      { folder: "platform-exports/addressbook/2026-11-27", why: "it has been here 13 days of the 14" },
    ]);
    expect(nasReached).toBe(0);
    expect((await planPrune(db, dataDir, noNas, { copies: ["addressbook"], now: named + 14 * DAY })).keptCopies).toEqual([
      { folder: "platform-exports/addressbook/2026-11-27", why: expect.stringContaining("could not be judged") },
    ]);
    expect(nasReached).toBe(1);
  });

  it("keeps a copy before its two weeks and one whose import failed, reaching no NAS; one imported before the move goes on to it", async () => {
    setMeta(db, MOVED_AT, String(MOVE));
    await calls();
    imported(OLD, IMPORTED);
    expect((await planPrune(db, dataDir, noNas, { copies: ["calls"], now: IMPORTED + 3 * DAY })).keptCopies[0].why).toContain("3 days of the 14");

    db.prepare("UPDATE source SET status = 'failed'").run();
    expect((await planPrune(db, dataDir, noNas, { copies: ["calls"], now: LATER })).keptCopies[0].why).toContain("did not succeed");
    expect(nasReached).toBe(0);

    db.prepare("UPDATE source SET status = 'ok', started_at = ?").run(MOVE - DAY);
    expect((await planPrune(db, dataDir, noNas, { copies: ["calls"], now: LATER })).keptCopies[0].why).toContain("could not be judged");
    expect(nasReached).toBe(1);
  });

  it("keeps a copy brought back from the NAS for two weeks from its return, reaching no NAS", async () => {
    setMeta(db, MOVED_AT, String(MOVE));
    await calls();
    imported(OLD, IMPORTED);
    const back = LATER - 2 * DAY;
    await writeLeftExport(dataDir, { folder: OLD, snapshot: "made-up-snapshot", snapshotTime: new Date(IMPORTED).toISOString(), leftAt: new Date(IMPORTED + 15 * DAY).toISOString(), files: [], broughtBackAt: new Date(back).toISOString() });
    expect((await planPrune(db, dataDir, noNas, { copies: ["calls"], now: LATER })).keptCopies[0].why).toContain("2 days of the 14 since it came back from the NAS");
    expect(nasReached).toBe(0);
  });

  it("keeps a copy whose kept list cannot be read, and does not fail the pass", async () => {
    setMeta(db, MOVED_AT, String(MOVE));
    await calls();
    imported(OLD, IMPORTED);
    await writeLeftExport(dataDir, { folder: OLD, snapshot: "made-up-snapshot", snapshotTime: new Date(IMPORTED).toISOString(), leftAt: new Date(IMPORTED + 15 * DAY).toISOString(), files: [] });
    const lists = join(dataDir, "archive", "exports-left");
    const [list] = await readdir(lists);
    await writeFile(join(lists, list), "not a kept list");
    const plan = await planPrune(db, dataDir, noNas, { copies: ["calls"], now: LATER });
    expect(plan.copies).toEqual([]);
    expect(plan.keptCopies).toEqual([{ folder: OLD, why: expect.stringContaining("it could not be judged") }]);
    expect(nasReached).toBe(0);
    expect(existsSync(join(dataDir, OLD))).toBe(true);
  });

  it("keeps every copy when the move's time or a folder's date cannot be read", async () => {
    await put("platform-exports/imessage/2026-12-01/chat.db");
    await put("platform-exports/imessage/2026-13-45/chat.db");
    await put("platform-exports/imessage/mac/chat.db");
    for (const unreadable of ["", "0", "not a time", "1e30"]) {
      setMeta(db, MOVED_AT, unreadable);
      const plan = await planPrune(db, dataDir, noNas);
      expect(plan.copies, unreadable).toEqual([]);
      expect(plan.keptCopies.map((c) => c.folder), unreadable).toEqual(["platform-exports/imessage/2026-12-01", "platform-exports/imessage/2026-13-45"]);
    }
    expect(nasReached).toBe(0);
  });

  it("says no path inside an export, whatever keeps a copy: only the export's folder", async () => {
    setMeta(db, MOVED_AT, String(MOVE));
    await calls();
    imported(OLD, IMPORTED);
    // An error that names a file inside the copy, as a failed read does.
    const failing: NasReach = Effect.fail(new Error(`lstat ${join(dataDir, OLD)}/inbox/made-up-chat_1/a.jpg: no such file or directory\nrestic exited 3`));
    const plan = await planPrune(db, dataDir, failing, { copies: ["calls"], now: LATER });
    expect(plan.keptCopies).toEqual([{ folder: OLD, why: expect.stringContaining(`it could not be judged: lstat ${join(dataDir, OLD)}/… (the rest left out`) }]);
    expect(plan.keptCopies[0].why).not.toContain("made-up-chat");
    // Only the rest of that line: what follows it is said.
    expect(plan.keptCopies[0].why).toContain("\nrestic exited 3");

    // A reason that would quote an import's label naming a file inside another export says that export's folder.
    db.prepare("INSERT INTO source (platform, connector, kind, label, started_at, status) VALUES ('calls', 'call-history', 'app-db', ?, ?, 'ok')")
      .run("platform-exports/calls/2026-11-26/inbox/made-up-chat_1/calls.db and 1 more", IMPORTED);
    const why = (await planPrune(db, dataDir, noNas, { copies: ["calls"], now: LATER })).keptCopies[0].why;
    expect(why).toBe("an import took several exports at once and names only the first (platform-exports/calls/2026-11-26), so whether it took this one cannot be told");
  });

  it("keeps a copy past its checks when the NAS cannot be reached, and does not fail", async () => {
    setMeta(db, MOVED_AT, String(MOVE));
    await calls();
    imported(OLD, IMPORTED);
    const plan = await planPrune(db, dataDir, noNas, { copies: ["calls"], now: LATER });
    expect(plan.copies).toEqual([]);
    expect(plan.keptCopies).toEqual([{ folder: OLD, why: expect.stringContaining("could not be judged") }]);
    expect(nasReached).toBe(1);
    expect(existsSync(join(dataDir, OLD))).toBe(true);
  });
});

describe.skipIf(!resticBin)("planPrune and applyPrune: a copy judged against the NAS", () => {
  let repoRoot: string;
  let restic: Restic;
  let nas: NasReach;

  beforeAll(async () => {
    repoRoot = await mkdtemp(join(tmpdir(), "friend-map-prune-repo-"));
    await copyTestRepository(resticBin!, repoRoot);
    restic = new Restic(resticBin!, new FolderRepository(join(repoRoot, "repo")), new FilePassword(join(repoRoot, "password")), ["--no-cache", "--no-lock"]);
    nas = Effect.succeed(restic);
  }, 60_000);

  afterAll(() => rm(repoRoot, { recursive: true, force: true }));

  beforeEach(async () => {
    setMeta(db, MOVED_AT, String(MOVE));
    await calls();
    imported(OLD, IMPORTED);
    await runPromise(snapshotExports({ dataDir, restic, now: LATER - 3 * DAY, dryRun: false, log: () => {}, time: localTime }));
  }, 60_000);

  afterEach(async () => {
    const ids = (await runPromise(restic.snapshots(EXPORTS_TAG))).map((s) => s.id);
    if (ids.length > 0) await runPromise(restic.run(["forget", ...ids]));
  }, 60_000);

  it("removes one that passes, logging it and keeping its list, and finishes a removal stopped part way", async () => {
    await put("platform-exports/calls/.pruning-2026-11-24-123/CallHistory.storedata");
    const plan = await planPrune(db, dataDir, nas, { copies: ["calls"], now: LATER });
    expect(plan.copies.map((c) => [c.folder, c.newer, c.files])).toEqual([[OLD, NEW, 1]]);
    expect(existsSync(join(dataDir, OLD))).toBe(true);

    const result = await applyPrune(db, dataDir, nas, plan, LATER);
    expect(result).toMatchObject({ removedCopies: 1, left: [], bytes: "made-up bytes".length });
    expect(await listed("platform-exports", "calls")).toEqual(["2026-11-26"]);
    const logged = (await readFile(join(dataDir, result.log), "utf8")).trim().split("\n").map((line) => JSON.parse(line) as { removed: string; kind: string });
    expect(logged.map((l) => [l.removed, l.kind])).toEqual([[OLD, "copy"]]);
    expect(await readLeftExport(dataDir, OLD)).toMatchObject({ folder: OLD, files: [{ path: "CallHistory.storedata", size: "made-up bytes".length }] });
  }, 60_000);

  it("keeps one whose NAS copy is not the Mac's", async () => {
    await put(`${OLD}/CallHistory.storedata`, "changed since the snapshot");
    const plan = await planPrune(db, dataDir, nas, { copies: ["calls"], now: LATER });
    expect(plan.copies).toEqual([]);
    expect(plan.keptCopies).toEqual([{ folder: OLD, why: expect.stringContaining("the NAS's copy differs") }]);
  }, 60_000);

  it("checks each again as it goes: one that changed, or whose newer copy went, stays", async () => {
    const plan = await planPrune(db, dataDir, nas, { copies: ["calls"], now: LATER });
    expect(plan.copies.map((c) => c.folder)).toEqual([OLD]);

    await put(`${OLD}/CallHistory.storedata`, "changed since the plan");
    const changed = await applyPrune(db, dataDir, nas, plan, LATER);
    expect(changed.removedCopies).toBe(0);
    expect(changed.left).toEqual([{ path: OLD, why: expect.stringContaining("the NAS's copy differs") }]);
    expect(await readLeftExport(dataDir, OLD)).toBeNull();

    await rm(join(dataDir, NEW), { recursive: true });
    const gone = await applyPrune(db, dataDir, nas, plan, LATER);
    expect(gone.left).toEqual([{ path: OLD, why: `${NEW} no longer holds the newer copy` }]);
    expect(existsSync(join(dataDir, OLD))).toBe(true);
  }, 60_000);
});
