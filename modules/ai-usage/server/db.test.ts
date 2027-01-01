// The module's database (db.ts): T3's call ids, the module's own column, added to a database that holds records; T3's
// prompts' table made again for its new pairing, every row kept; and a dry run outside the server, which writes nothing, reads a new copy where there is no database yet, and refuses one
// behind or ahead of this code's schema; and the command (cli.ts) refuses a trial flag a word of it takes no notice of. Made-up data alone.

import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { Effect } from "effect";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CORE_FILE, openModuleDatabase, schemaVersion } from "life-archive/sdk/server.ts";
import { openCore } from "life-archive/sdk/testing.ts";
import { AI_USAGE_DATABASE, aiUsageFile, openForDryRun } from "./db.ts";
import { t3Pass } from "./warehouse/t3Pass.ts";

let dir: string;
let dataDir: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "life-archive-ai-usage-db-"));
  dataDir = join(dir, "data");
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

const countOf = (db: DatabaseSync, table: string) => (db.prepare(`SELECT count(*) AS n FROM ${table}`).get() as { n: number }).n;
/** `table`'s rows in `db`, of `like`'s columns of it alone when given (the core's: the module's own migrations add columns). */
const rowsOf = (db: DatabaseSync, table: string, like?: DatabaseSync) => {
  const columns = like ? (like.prepare("SELECT name FROM pragma_table_info(?)").all(table) as { name: string }[]).map((c) => c.name).join(", ") : "*";
  return db.prepare(`SELECT ${columns} FROM ${table} ORDER BY 1, 2, 3`).all();
};

/** The module's database opened as the core opens it. */
const open = () => openModuleDatabase(aiUsageFile(dataDir), AI_USAGE_DATABASE, { folder: dataDir });

describe("T3's call ids, added to a database that holds records", () => {
  it("keeps every record, its call id empty, and holds one row to a provider's call id", () => {
    const file = join(dir, "first.sqlite");
    // The database as its first migration made it, holding two records of T3's.
    const first = openModuleDatabase(file, { ...AI_USAGE_DATABASE, migrations: AI_USAGE_DATABASE.migrations.slice(0, 1) }).db;
    const add = (db: DatabaseSync, at: number, extra = "", value: string[] = []) =>
      db.prepare(`INSERT INTO llm_t3_usage (at, day, provider, model, session, input, cache_read, cache_write, output, cost_usd, origin, final, imported_at${extra})
                  VALUES (?, '2026-11-12', 'claude', 'claude-opus-5-5', 'made-up-session', 3, 1000, 50, 20, 0.01, NULL, 1, 1${value.map(() => ", ?").join("")})`).run(at, ...value);
    add(first, 1);
    add(first, 2);
    const before = rowsOf(first, "llm_t3_usage");
    first.close();
    const { db } = openModuleDatabase(file, AI_USAGE_DATABASE);
    try {
      expect(schemaVersion(db)).toBe(AI_USAGE_DATABASE.migrations.length);
      // Every record kept, with no call id and, from the later migration, no kind of work or member.
      expect(rowsOf(db, "llm_t3_usage")).toEqual(before.map((row) => ({ ...row, call_id: null, work: null, member: null })));
      add(db, 3, ", call_id", ["made-up-call-1"]);
      add(db, 4, ", call_id", ["made-up-call-2"]);
      expect(() => add(db, 5, ", call_id", ["made-up-call-1"])).toThrow(/UNIQUE constraint failed: llm_t3_usage.provider, llm_t3_usage.call_id/);
      // One id under two providers is two calls.
      db.prepare("UPDATE llm_t3_usage SET provider = 'codex' WHERE call_id = 'made-up-call-1'").run();
      add(db, 5, ", call_id", ["made-up-call-1"]);
      expect(countOf(db, "llm_t3_usage")).toBe(5);
    } finally {
      db.close();
    }
  });
});

describe("T3's prompts' table made again for the native-turn pairing, on a database that holds prompts", () => {
  it("keeps every prompt, column for column, its index and the turns that name it, and takes the new pairing", () => {
    const file = join(dir, "before-native-turn.sqlite");
    // The third migration makes the table again; the database as the two before it made it, holding three prompts: paired by session and time, a scheduled
    // notification with every column it may leave empty empty, and one from a crew thread.
    const before = openModuleDatabase(file, { ...AI_USAGE_DATABASE, migrations: AI_USAGE_DATABASE.migrations.slice(0, 2) }).db;
    const prompts = [
      { message: "made-up-message-1", thread: "made-up-thread-1", run: "made-up-run-1", at: 1_000, created_by: "user", creation_source: "web", surface: "desktop", device_type: "computer", sender_thread: null, notification: 0, scheduled: 0, crew: 0, session: "made-up-session-1", started_at: 1_010, turn: "made-up-turn-1", match_method: "session-time", confidence: "inferred", first_seen: 2_000, last_seen: 3_000 },
      { message: "made-up-message-2", thread: "made-up-thread-1", run: null, at: 1_500, created_by: null, creation_source: null, surface: null, device_type: null, sender_thread: null, notification: 1, scheduled: 1, crew: 0, session: null, started_at: null, turn: null, match_method: null, confidence: null, first_seen: 2_000, last_seen: 2_000 },
      { message: "made-up-message-3", thread: "made-up-thread-2", run: "made-up-run-3", at: 1_700, created_by: "agent", creation_source: "mcp", surface: null, device_type: null, sender_thread: "made-up-thread-1", notification: 0, scheduled: 0, crew: 1, session: "made-up-session-3", started_at: 1_720, turn: "made-up-turn-3", match_method: "session-time", confidence: "exact", first_seen: 2_100, last_seen: 3_100 },
    ];
    const columns = Object.keys(prompts[0]!);
    const insert = (db: DatabaseSync, row: Record<string, unknown>) =>
      db.prepare(`INSERT INTO llm_t3_prompt (${columns.join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`).run(...columns.map((column) => row[column] as string | number | null));
    for (const row of prompts) insert(before, row);
    before.prepare("INSERT INTO llm_t3_turn (provider_turn, thread, run, prompt, usage_status, first_seen, last_seen) VALUES ('made-up-provider-turn', 'made-up-thread-1', 'made-up-run-1', 'made-up-message-1', 'complete', 2000, 3000)").run();
    expect(() => insert(before, { ...prompts[0], message: "made-up-message-4", match_method: "native-turn" })).toThrow(/CHECK constraint failed/);
    before.close();

    const { db } = openModuleDatabase(file, AI_USAGE_DATABASE);
    try {
      expect(schemaVersion(db)).toBe(AI_USAGE_DATABASE.migrations.length);
      // The columns in the same order, and every row as it was written.
      expect((db.prepare("SELECT name FROM pragma_table_info('llm_t3_prompt')").all() as { name: string }[]).map((c) => c.name)).toEqual(columns);
      expect(db.prepare("SELECT * FROM llm_t3_prompt ORDER BY message").all()).toEqual(prompts);
      expect(db.prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'llm_t3_prompt' AND sql IS NOT NULL").all()).toEqual([{ name: "llm_t3_prompt_session" }]);
      expect(db.prepare("SELECT p.thread FROM llm_t3_turn t JOIN llm_t3_prompt p ON p.message = t.prompt").all()).toEqual([{ thread: "made-up-thread-1" }]);
      // The new pairing goes in; its checks still refuse what they did.
      insert(db, { ...prompts[0], message: "made-up-message-4", match_method: "native-turn", confidence: "exact" });
      expect(() => insert(db, { ...prompts[0], message: "made-up-message-5", match_method: "made-up-method" })).toThrow(/CHECK constraint failed/);
      expect(() => insert(db, { ...prompts[0], message: "made-up-message-5", notification: 2 })).toThrow(/CHECK constraint failed/);
      expect(() => insert(db, prompts[0]!)).toThrow(/UNIQUE constraint failed: llm_t3_prompt.message/);
      expect(countOf(db, "llm_t3_prompt")).toBe(4);
    } finally {
      db.close();
    }
  });
});

describe("a dry run outside the server", () => {
  it("writes nothing, the module's database and its schema included, reading a new copy where there is none yet", async () => {
    openCore(join(dataDir, CORE_FILE)).close();
    const db = openForDryRun(dataDir);
    try {
      expect(schemaVersion(db)).toBe(AI_USAGE_DATABASE.migrations.length);
      expect(countOf(db, "llm_t3_usage")).toBe(0);
    } finally {
      db.close();
    }
    await Effect.runPromise(t3Pass({ dataDir, command: null, dryRun: true }));
    expect(existsSync(aiUsageFile(dataDir))).toBe(false);
  });

  it("says when no day looks doubled, and refuses a database behind this code's schema", async () => {
    openCore(join(dataDir, CORE_FILE)).close();
    open().db.close();
    const doubles = async () => {
      try {
        const { stdout } = await promisify(execFile)(process.execPath, ["--no-warnings", fileURLToPath(new URL("../cli.ts", import.meta.url)), "t3", "doubles", "--data", dataDir], { env: { ...process.env, LIFE_ARCHIVE_NO_ENV_FILE: "1" } });
        return { code: 0, out: stdout };
      } catch (error) {
        const { code, stderr } = error as { code: number; stderr: string };
        return { code, out: stderr };
      }
    };
    expect(await doubles()).toEqual({ code: 0, out: "No day's records look like one call filed twice.\n" });
    const latest = AI_USAGE_DATABASE.migrations.length;
    const behind = new DatabaseSync(aiUsageFile(dataDir));
    behind.exec(`PRAGMA user_version = ${latest - 1}`);
    behind.close();
    expect(() => openForDryRun(dataDir)).toThrow(new RegExp(`at schema version ${latest - 1}, behind this code's ${latest}`));
    expect(await doubles()).toMatchObject({ code: 1, out: expect.stringMatching(/behind this code's/) });
    const after = new DatabaseSync(aiUsageFile(dataDir), { readOnly: true });
    expect(schemaVersion(after)).toBe(latest - 1);
    after.close();
    const newer = new DatabaseSync(aiUsageFile(dataDir));
    newer.exec(`PRAGMA user_version = ${latest + 1}`);
    newer.close();
    expect(() => openForDryRun(dataDir)).toThrow(new RegExp(`at schema version ${latest + 1}, newer than this code knows \\(${latest}\\)`));
  }, 60_000);
});

// Found on 31 December 2026: `import --dry-run` and `retag --dry-run` wrote the module's database, and `transcripts --core <file>` the archive's own transcripts/.
describe("a trial flag the command's word takes no notice of", () => {
  it.each([
    [["import", "--dry-run"], "import takes no --dry-run, so nothing was done"],
    [["retag", "--dry-run"], "retag takes no --dry-run, so nothing was done"],
    [["transcripts", "to-json", "--dry-run"], "transcripts to-json takes no --dry-run, so nothing was done"],
    [["transcripts", "--core", "trial.sqlite"], "transcripts takes no --core, so nothing was done"],
  ])("is refused before anything is written: %j", async (args, said) => {
    openCore(join(dataDir, CORE_FILE)).close();
    // A home of its own and no PATH, so that a pass that ran would find none of this machine's sessions and reach no other.
    const env = { ...process.env, HOME: dir, PATH: "", LIFE_ARCHIVE_NO_ENV_FILE: "1" };
    const ran = promisify(execFile)(process.execPath, ["--no-warnings", fileURLToPath(new URL("../cli.ts", import.meta.url)), ...args, "--data", dataDir], { cwd: dir, env });
    await expect(ran).rejects.toMatchObject({ code: 1, stderr: expect.stringContaining(said) });
    // Beside the -shm and -wal a read of the core's database leaves.
    expect((await readdir(dataDir)).filter((name) => !name.startsWith(`${CORE_FILE}-`))).toEqual([CORE_FILE]);
  });
});
