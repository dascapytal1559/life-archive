// Involvement (involvement.ts; InvolvedPerson in ../contract.ts) over made-up people: how involved each one at a
// hangout or on a call the captain logged was, 0 to 100, 100 unless said. It is kept on each one's row, kept through a
// change that does not say it, changed and undone as a changeset, and counts their part of the time: in the report's
// catch-ups and call days, and their calls added up. A call an agent or the CLI logs on a
// platform someone has no account on is refused, naming them. Closeness (the page's own scoring) counts their part.

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Changes, type Db, transaction } from "life-archive/sdk/server.ts";
import { callTotals } from "../calls.ts";
import { callDaySeconds } from "../page/src/catchUps.ts";
import { callCatchUps, hangoutWorths } from "../page/src/demos/closeness.ts";
import { DEFAULT_SETTINGS } from "../page/src/settings.ts";
import { callPeopleOn } from "./callLogging.ts";
import { callDays, callsOf, loggedCall } from "./calls.ts";
import { changeLog } from "./changeLog.ts";
import { openArchive } from "./db.ts";
import { involvementFlags, involvementOf, normalizeInvolvement } from "./involvement.ts";
import { People } from "./people.ts";
import { sqlQuerySync } from "./sqlQuery.ts";
import { ArchiveStructure } from "./structure.ts";
import { ImportSession } from "./write.ts";
import type { ImportedEvent } from "../events.ts";

let dataDir: string;
let db: Db;
let people: People;
let changes: Changes;
let structure: ArchiveStructure;

const ADA_PHONE = "+61491570006";

function importEvents(platform: string, events: ImportedEvent[]): void {
  transaction(db, () => {
    const source = Number(db.prepare("INSERT INTO source (platform, connector, kind, label, started_at, status) VALUES (?, 'test', 'export', 'test', 0, 'ok')").run(platform).lastInsertRowid);
    const session = new ImportSession(db, platform, source, "export");
    for (const event of events) session.apply(event);
  });
}

const account = (key: string, isSelf = false): ImportedEvent => ({ kind: "account", key, keyKind: "name", displayName: key, isSelf });
const hello = (id: string, conversation: string, sender: string): ImportedEvent => ({
  kind: "message", id, idKind: "platform", conversation, sender, isFromSelf: sender === "Me", sentAt: Date.parse("2026-03-01T09:00:00+10:00"), type: "text", text: "made-up hello", raw: {},
});

beforeEach(async () => {
  dataDir = await mkdtemp(join(tmpdir(), "friend-map-involvement-"));
  db = openArchive(join(dataDir, "modules", "friend-map", "archive.sqlite"));
  people = new People(db);
  changes = changeLog(db, people);
  structure = new ArchiveStructure(db, people);
  // Ada Example on Messenger and the phone, Leo Example on Messenger alone, Bea Example on Discord.
  importEvents("messenger", [
    account("Me", true), account("Ada Example"), account("Leo Example"),
    { kind: "conversation", id: "ada", type: "direct", members: ["Me", "Ada Example"] },
    { kind: "conversation", id: "leo", type: "direct", members: ["Me", "Leo Example"] },
    hello("m1", "ada", "Ada Example"), hello("m2", "leo", "Leo Example"),
  ]);
  importEvents("discord", [
    account("Me", true), account("Bea Example"),
    { kind: "conversation", id: "bea", type: "direct", members: ["Me", "Bea Example"] },
    hello("d1", "bea", "Bea Example"),
  ]);
  importEvents("phone", [{ kind: "account", key: ADA_PHONE, keyKind: "id", displayName: ADA_PHONE, handle: ADA_PHONE }]);
  people.runRules();
  people.link((db.prepare("SELECT id FROM import_person WHERE platform = 'phone' AND key = ?").get(ADA_PHONE) as { id: number }).id, ada());
});

afterEach(async () => {
  db.close();
  await rm(dataDir, { recursive: true, force: true });
});

const idOf = (name: string) => (db.prepare("SELECT id FROM person WHERE name = ?").get(name) as { id: number }).id;
const ada = () => idOf("Ada Example");
const leo = () => idOf("Leo Example");
const bea = () => idOf("Bea Example");
/** Someone's account on `platform`. */
const accountOf = (personId: number, platform: string) =>
  (db.prepare("SELECT id FROM import_person WHERE person_id = ? AND platform = ? AND is_self = 0").get(personId, platform) as { id: number }).id;
const record = <T>(action: string, work: () => T) => changes.record({ surface: "cli", action }, work);

describe("an involvement as given", () => {
  it("is a whole number from 0 to 100, typed or not, and --involvement names each person once", () => {
    expect(normalizeInvolvement(10)).toBe(10);
    expect(normalizeInvolvement(" 10% ")).toBe(10);
    expect(normalizeInvolvement("0")).toBe(0);
    for (const wrong of [-1, 101, 2.5, "ten", null]) expect(() => normalizeInvolvement(wrong)).toThrow(/whole number from 0 to 100/);
    expect([...involvementFlags(["#12=10", "7=50,3=100"])]).toEqual([["12", 10], ["7", 50], ["3", 100]]);
    expect(() => involvementFlags(["12"])).toThrow(/<person>=<0 to 100>/);
    expect(() => involvementFlags(["12=10", "12=20"])).toThrow(/gives 12 twice/);
    expect([...involvementOf(involvementFlags(["12=10"]), [7, 12])]).toEqual([[12, 10]]);
    expect(() => involvementOf(involvementFlags(["9=10"]), [7, 12])).toThrow(/names 9, who is not among the people given/);
  });
});

describe("a hangout's involvement", () => {
  const evening = () => ({ day: "2026-03-02", time: "19:00", trip: null, hours: 3, note: "", personIds: [ada(), leo()], others: 0 });

  it("is each one's, 100 unless said, in the report's catch-ups when below 100, kept through a change that does not say it, and changed as a changeset undo takes back", () => {
    const added = record("catch-up add", () => people.addCatchUp({ ...evening(), involvement: { [leo()]: 10 } }));
    expect(people.catchUps.get(added.value).people).toEqual([
      { id: ada(), name: "Ada Example", aliases: [], involvement: 100 },
      { id: leo(), name: "Leo Example", aliases: [], involvement: 10 },
    ]);
    expect(people.catchUps.scored()).toMatchObject([{ id: added.value, personIds: [ada(), leo()], involvement: { [leo()]: 10 } }]);
    expect(structure.relationships().catchUps[0]!.involvement).toEqual({ [leo()]: 10 });
    // A change that does not say it (as the page's form sends one) keeps it; the same again is no change.
    expect(record("catch-up change", () => people.changeCatchUp(added.value, { ...evening(), hours: 4 })).changeset).not.toBeNull();
    expect(people.catchUps.get(added.value).people.map((p) => p.involvement)).toEqual([100, 10]);
    expect(record("catch-up change", () => people.changeCatchUp(added.value, { ...evening(), hours: 4, involvement: { [leo()]: 10 } })).changeset).toBeNull();
    // Saying it changes only it, and undo puts it back.
    const changed = record("catch-up change", () => people.changeCatchUp(added.value, { ...evening(), hours: 4, involvement: { [leo()]: 100, [ada()]: 50 } }));
    expect(people.catchUps.get(added.value).people.map((p) => p.involvement)).toEqual([50, 100]);
    changes.undo(changed.changeset!, { surface: "cli" });
    expect(people.catchUps.get(added.value).people.map((p) => p.involvement)).toEqual([100, 10]);
    // Someone put on it is at 100.
    people.changeCatchUp(added.value, { ...evening(), personIds: [ada(), leo(), bea()] });
    expect(people.catchUps.get(added.value).people.map((p) => [p.name, p.involvement])).toEqual([["Ada Example", 100], ["Bea Example", 100], ["Leo Example", 10]]);
    // SQL reads it.
    expect(sqlQuerySync(db, "SELECT person_id FROM person_catch_up WHERE involvement < 100")).toEqual([leo()]);
  });

  it("refuses an involvement that is not one, or for someone not at it, and stores nothing", () => {
    expect(() => people.addCatchUp({ ...evening(), involvement: { [leo()]: 120 } })).toThrow(/whole number from 0 to 100/);
    expect(() => people.addCatchUp({ ...evening(), involvement: { [bea()]: 10 } })).toThrow(/for those at it, and person \d+ is not/);
    expect(() => people.addCatchUp({ ...evening(), involvement: [10] as never })).toThrow(/by person number/);
    expect(people.catchUps.list()).toEqual([]);
  });
});

describe("a logged call's involvement", () => {
  /** A 60-minute call at 9 pm on 2 March with Ada and Leo, each on their Messenger account. */
  const discordEvening = (involvement?: number) => ({
    people: [
      { personId: ada(), accountId: accountOf(ada(), "messenger"), app: null },
      { personId: leo(), accountId: accountOf(leo(), "messenger"), app: null, ...(involvement === undefined ? {} : { involvement }) },
    ],
    day: "2026-03-02", time: "21:00", minutes: 60, note: "",
  });

  it("is each one's, 100 unless said, counting their part in their calls added up and the call days, kept through a change that does not say it", () => {
    const added = record("call add", () => people.addCall(discordEvening(10)));
    expect(people.manualCalls.loggedCall(added.value).people.map((p) => [p.person.name, p.involvement])).toEqual([["Ada Example", 100], ["Leo Example", 10]]);
    expect(callsOf(db, leo())[0]).toMatchObject({ manual: true, durationSeconds: 3600, people: 2, involvement: 10 });
    expect(callsOf(db, ada())[0]).toMatchObject({ involvement: 100 });
    // A tenth of the hour in Leo's time on calls; the call keeps its whole length.
    expect(callTotals(callsOf(db, leo()))).toEqual({ answered: 1, seconds: 360, unanswered: 0 });
    expect(callDays(db)).toEqual([
      { personId: ada(), day: "2026-03-02", seconds: 0, groupCalls: [{ seconds: 3600, people: 2 }] },
      { personId: leo(), day: "2026-03-02", seconds: 0, groupCalls: [{ seconds: 3600, people: 2, involvement: 10 }] },
    ]);
    // A change that does not say it keeps it; one that does changes only theirs, and undo puts it back.
    people.changeCall(added.value, { ...discordEvening(), minutes: 45 });
    expect(people.manualCalls.loggedCall(added.value).people.map((p) => p.involvement)).toEqual([100, 10]);
    const changed = record("call change", () => people.changeCall(added.value, { ...discordEvening(50), minutes: 45 }));
    expect(people.manualCalls.loggedCall(added.value).people.map((p) => p.involvement)).toEqual([100, 50]);
    changes.undo(changed.changeset!, { surface: "cli" });
    expect(people.manualCalls.loggedCall(added.value).people.map((p) => p.involvement)).toEqual([100, 10]);
    // SQL reads it.
    expect(sqlQuerySync(db, "SELECT person_id FROM person_call WHERE involvement = 10")).toEqual([leo()]);
    expect(sqlQuerySync(db, "SELECT person_id FROM person_call WHERE involvement = 100")).toEqual([ada()]);
    expect(() => people.addCall({ ...discordEvening(), people: [{ personId: leo(), accountId: accountOf(leo(), "messenger"), app: null, involvement: 101 }] })).toThrow(/0 to 100/);
  });

  it("on the phone alone below 100 counts their part, matched against the call history's that day as a whole one is", () => {
    people.addCall({ people: [{ personId: ada(), accountId: accountOf(ada(), "phone"), app: null, involvement: 50 }], day: "2026-03-02", time: "21:00", minutes: 20, note: "" });
    expect(callDays(db)).toEqual([{ personId: ada(), day: "2026-03-02", seconds: 0, groupCalls: [{ seconds: 1200, people: 1, involvement: 50 }] }]);
    // The call history's longer call that day counts instead, whole, never both.
    importEvents("phone", [{ kind: "call", id: "P1", with: ADA_PHONE, at: Date.parse("2026-03-02T18:00:00+10:00"), durationSeconds: 1800, direction: "outgoing", answered: true, service: "phone", raw: {} }]);
    expect(callDays(db)).toEqual([{ personId: ada(), day: "2026-03-02", seconds: 1800 }]);
  });

  it("is refused on a platform someone has no account on; one on none from before stays so only while they have none there", () => {
    expect(() => callPeopleOn(db, people, [bea(), leo()], { platform: "discord", involvement: new Map([[leo(), 10]]) }))
      .toThrow(new RegExp(`^nothing logged: no Discord account for [^;]+ \\(#${leo()}\\)\\. A call is logged on the account it was on`));
    // A call on no account from before every call had to be on one (the core still keeps one, on an app they have no account on).
    const bea_ = { personId: bea(), accountId: accountOf(bea(), "discord"), app: null };
    const evening = (leoOn: { accountId: number | null; app: "discord" | "messenger" | null }) => ({ people: [bea_, { personId: leo(), ...leoOn, involvement: 10 }], day: "2026-03-02", time: "21:00", minutes: 60, note: "" });
    const id = people.addCall(evening({ accountId: null, app: "discord" }));
    const leoCall = people.manualCalls.loggedCall(id).people.find((p) => p.person.id === leo())!;
    expect(leoCall).toMatchObject({ accountId: null, platform: "discord", involvement: 10 });
    expect(loggedCall(db, leoCall.callId)).toMatchObject({ platform: "discord", accountId: null });
    const was = () => new Map(people.manualCalls.loggedCall(id).people.map((p) => [p.person.id, { accountId: p.accountId, app: p.accountId === null ? p.platform : null }]));
    // Changed while Leo has none on Discord, it stays on none there; moved to an app Leo has no account on either, it is refused.
    expect(callPeopleOn(db, people, [bea(), leo()], {}, was())[1]).toEqual({ personId: leo(), accountId: null, app: "discord" });
    expect(() => callPeopleOn(db, people, [leo()], { platform: "telegram" }, was())).toThrow(/no Telegram account for/);
    // On an app where they have an account, a call on no account is refused, logged or changed (moved there, still on none).
    expect(() => people.addCall({ people: [{ personId: leo(), accountId: null, app: "messenger" }], day: "2026-03-02", time: "21:00", minutes: 5, note: "" }))
      .toThrow(/on messenger is on their account there: #\d+ \(messenger\)/);
    expect(() => people.changeCall(id, evening({ accountId: null, app: "messenger" }))).toThrow(/on messenger is on their account there/);
    // Once Leo has a Discord account, the call may no longer stay on none there, and a change of it puts it on it.
    importEvents("discord", [account("Me", true), account("Leo on Discord"), { kind: "conversation", id: "leo", type: "direct", members: ["Me", "Leo on Discord"] }, hello("d2", "leo", "Leo on Discord")]);
    people.runRules();
    people.link(accountOf(idOf("Leo on Discord"), "discord"), leo());
    expect(() => people.changeCall(id, { ...evening({ accountId: null, app: "discord" }), minutes: 45 })).toThrow(/on discord is on their account there/);
    const again = callPeopleOn(db, people, [bea(), leo()], {}, was());
    expect(again[1]).toEqual({ personId: leo(), accountId: accountOf(leo(), "discord"), app: null });
  });
});

describe("closeness at an involvement", () => {
  const settings = { ...DEFAULT_SETTINGS, catchUpHourWorth: 100, groupSharedPart: 0.5, callMinimumMinutes: 5 };

  it("gives someone at a hangout below 100 that part of what everyone else there counts", () => {
    const catchUp = { id: 1, day: "2026-03-02", time: null, trip: null, hours: 2, others: 0, personIds: [1, 2, 3] };
    const whole = hangoutWorths({ catchUps: [catchUp] }, settings);
    // 2 hours with 3, at half shared: 200 × (½ + ½ ÷ 3) each.
    expect(whole).toEqual([{ day: "2026-03-02", personIds: [1, 2, 3], worth: 200 * (0.5 + 0.5 / 3) }]);
    const leo = hangoutWorths({ catchUps: [{ ...catchUp, involvement: { 3: 10 } }] }, settings);
    expect(leo).toEqual([
      { day: "2026-03-02", personIds: [1, 2], worth: whole[0]!.worth },
      { day: "2026-03-02", personIds: [3], worth: expect.closeTo(whole[0]!.worth / 10, 9) },
    ]);
    expect(hangoutWorths({ catchUps: [{ ...catchUp, personIds: [3], involvement: { 3: 0 } }] }, settings)).toEqual([{ day: "2026-03-02", personIds: [3], worth: 0 }]);
  });

  it("gives someone on a call below 100 that part of their share, once the call is long enough at their share alone", () => {
    const day = (involvement?: number) => ({ personId: 3, day: "2026-03-02", seconds: 0, groupCalls: [{ seconds: 3600, people: 2, ...(involvement === undefined ? {} : { involvement }) }] });
    // An hour with two, at half shared: 45 minutes each, 75 messages' worth.
    expect(callDaySeconds(settings, day())).toBe(2700);
    expect(callCatchUps({ callDays: [day()] }, settings)).toEqual([{ day: "2026-03-02", personIds: [3], worth: 75 }]);
    // At 10, a tenth: 4.5 minutes, under the 5 a day must reach, still counts, as the call does at their share.
    expect(callDaySeconds(settings, day(10))).toBe(270);
    expect(callDaySeconds(settings, day(10), { involvement: false })).toBe(2700);
    expect(callCatchUps({ callDays: [day(10)] }, settings)).toEqual([{ day: "2026-03-02", personIds: [3], worth: 7.5 }]);
    // A call too short at their share counts nothing at any involvement.
    const short = { personId: 3, day: "2026-03-02", seconds: 0, groupCalls: [{ seconds: 240, people: 1, involvement: 50 }] };
    expect(callCatchUps({ callDays: [short] }, settings)).toEqual([]);
  });
});
