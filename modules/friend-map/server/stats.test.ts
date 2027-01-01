import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { transaction, type Db } from "life-archive/sdk/server.ts";
import { openArchive } from "./db.ts";
import { People } from "./people.ts";
import { refreshStats, tallyMessages } from "./stats.ts";
import { ImportSession } from "./write.ts";

let dataDir: string;
let db: Db;
let link: Db;

beforeEach(async () => {
  dataDir = await mkdtemp(join(tmpdir(), "friend-map-stats-"));
  db = openArchive(join(dataDir, "archive.sqlite"));
  link = openArchive(join(dataDir, "archive.sqlite"));
});

afterEach(async () => {
  link.close();
  db.close();
  await rm(dataDir, { recursive: true, force: true });
});

// The rules after an import counted every message under the lock the live links write with (31 December 2026).
it("counts the messages while a live link writes, and the one it brought meanwhile", () => {
  const source = Number(db.prepare("INSERT INTO source (platform, connector, kind, label, started_at, status) VALUES ('whatsapp', 'live', 'live', 'made up', 0, 'ok')").run().lastInsertRowid);
  const say = (into: Db, id: string) =>
    new ImportSession(into, "whatsapp", source, "live").apply({ kind: "message", id, idKind: "platform", conversation: "ada", sender: "ada", isFromSelf: false, sentAt: 10, type: "text", text: "hello", raw: {} });
  const session = new ImportSession(db, "whatsapp", source, "live");
  session.apply({ kind: "account", key: "ada", keyKind: "id", displayName: "Ada Sample" });
  session.apply({ kind: "conversation", id: "ada", type: "direct", members: ["ada"] });
  say(db, "first");
  new People(db).runRules();

  let tallied = 0;
  transaction(link, () => {
    say(link, "second");
    tallied = tallyMessages(db);
  });
  transaction(db, () => refreshStats(db, tallied));
  expect(db.prepare("SELECT direct_count AS n FROM import_person_stats").all().map((row) => row.n)).toEqual([2]);
});
