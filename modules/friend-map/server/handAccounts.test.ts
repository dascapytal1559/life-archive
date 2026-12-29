// Accounts the captain adds by hand (handAccounts.ts) over made-up people: linked by him, kept as the phone's imports
// key a number so they land on it, refused for an account already here, and taken back by an undo (made again by an
// undo of that), unless something has been put on the account since.

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { type Changes, type Db, transaction } from "life-archive/sdk/server.ts";
import { callAccountOn, callPeopleOn } from "./callLogging.ts";
import { changeLog } from "./changeLog.ts";
import { openArchive } from "./db.ts";
import { addAccount } from "./handAccounts.ts";
import { People } from "./people.ts";
import { ImportSession } from "./write.ts";
import type { ImportedEvent } from "../events.ts";

let dataDir: string;
let db: Db;
let people: People;
let changes: Changes;
let ada: number;
let bea: number;

function importEvents(platform: string, events: ImportedEvent[]): void {
  transaction(db, () => {
    const source = Number(db.prepare("INSERT INTO source (platform, connector, kind, label, started_at, status) VALUES (?, 'test', 'export', 'test', 0, 'ok')").run(platform).lastInsertRowid);
    const session = new ImportSession(db, platform, source, "export");
    for (const event of events) session.apply(event);
  });
}

beforeEach(async () => {
  dataDir = await mkdtemp(join(tmpdir(), "friend-map-hand-accounts-"));
  db = openArchive(join(dataDir, "modules", "friend-map", "archive.sqlite"));
  people = new People(db);
  changes = changeLog(db, people);
  ada = people.create("Ada Example");
  bea = people.create("Bea Sample");
});

afterEach(async () => {
  db.close();
  await rm(dataDir, { recursive: true, force: true });
});

const row = (id: number) => db.prepare("SELECT platform, key, display_name, name_source, handle, person_id, link_source FROM import_person WHERE id = ?").get(id);
const add = (personId: number, platform: string, handle: string) => changes.record({ surface: "cli", action: "person account-add" }, () => addAccount(db, people, { personId, platform, handle }));
const call = (personId: number) => callPeopleOn(db, people, [personId], { platform: "discord" });

it("adds an account linked by the captain, which a call on its platform is then logged on", () => {
  expect(() => call(ada)).toThrow(/no Discord account for Ada Example/);
  const { value: discord, changeset } = add(ada, "Discord", " ada.example ");
  expect(row(discord)).toEqual({ platform: "discord", key: "captain:ada.example", display_name: "ada.example", name_source: "none", handle: "ada.example", person_id: ada, link_source: "captain" });
  expect(callAccountOn(db, people, ada, "discord")).toEqual({ id: discord, platform: "discord" });
  expect(call(ada)).toEqual([{ personId: ada, accountId: discord, app: null }]);
  expect(changes.show(changeset!).people).toEqual([expect.objectContaining({ id: ada, changes: [{ what: "accounts", before: "", after: 'discord "ada.example"' }] })]);
  // FaceTime's is iMessage's, by number or email.
  expect(row(add(ada, "facetime", "Ada.Example@Example.com").value)).toMatchObject({ platform: "imessage", key: "ada.example@example.com" });
});

it("keeps a phone number as the phone's imports do, so the call history's calls with it land on it", () => {
  const { value: phone } = add(ada, "phone", "+61 491 570 006");
  expect(row(phone)).toMatchObject({ platform: "phone", key: "+61491570006", handle: "+61491570006", person_id: ada });
  importEvents("phone", [{ kind: "account", key: "+61491570006", keyKind: "id", displayName: "Ada E", nameSource: "contacts", handle: "+61491570006" }]);
  people.runRules();
  expect(row(phone)).toMatchObject({ display_name: "Ada E", person_id: ada, link_source: "captain" });
  expect(db.prepare("SELECT count(*) AS n FROM import_person WHERE platform = 'phone'").get()).toEqual({ n: 1 });
});

it("refuses the captain, someone not here, a platform without calls, a handle that is no number for a phone, and an account already here", () => {
  const me = (db.prepare("SELECT id FROM person WHERE is_self = 1").get() as { id: number }).id;
  expect(() => addAccount(db, people, { personId: me, platform: "discord", handle: "me" })).toThrow(/that is you/);
  expect(() => addAccount(db, people, { personId: 9999, platform: "discord", handle: "x" })).toThrow(/no person 9999/);
  expect(() => addAccount(db, people, { personId: ada, platform: "x", handle: "ada" })).toThrow(/platform x is not a platform an account is added on/);
  expect(() => addAccount(db, people, { personId: ada, platform: "other", handle: "ada" })).toThrow(/not a platform an account is added on/);
  expect(() => addAccount(db, people, { personId: ada, platform: "phone", handle: "ada" })).toThrow(/a phone account is a phone number/);
  expect(() => addAccount(db, people, { personId: ada, platform: "discord", handle: "  " })).toThrow(/give the account's handle/);
  const { value: discord } = add(bea, "discord", "bea.sample");
  expect(() => addAccount(db, people, { personId: ada, platform: "discord", handle: "Bea.Sample" }))
    .toThrow(`that Discord account is here already: account ${discord}, Bea Sample (#${bea})'s; if it is theirs, link it instead (npm run archive -- person link ${discord} ${ada})`);
  expect(() => addAccount(db, people, { personId: bea, platform: "discord", handle: "bea.sample" })).toThrow(`account ${discord}, theirs already`);
});

it("is taken back by an undo, after the rules have counted it too, and made again by undoing that; not once a call is on it", () => {
  const { value: discord, changeset } = add(ada, "discord", "ada.example");
  people.runRules();
  const undone = changes.undo(changeset!, { surface: "cli" });
  expect(row(discord)).toBeUndefined();
  expect(callAccountOn(db, people, ada, "discord")).toBeNull();
  expect(undone.value.people).toEqual([expect.objectContaining({ id: ada, changes: [{ what: "accounts", before: 'discord "ada.example"', after: "" }] })]);
  const again = changes.undo(undone.changeset!, { surface: "cli" });
  expect(row(discord)).toMatchObject({ key: "captain:ada.example", person_id: ada, link_source: "captain" });
  // Back on it, a call is logged; the account can no longer be taken away under it.
  people.addCall({ people: call(ada), day: "2026-03-02", time: "21:00", minutes: 30, note: "" });
  expect(() => changes.undo(again.changeset!, { surface: "cli" })).toThrow(`can't undo #${again.changeset}: changed again since: Ada Example [person ${ada}] (accounts)`);
  expect(row(discord)).toMatchObject({ person_id: ada });
});
