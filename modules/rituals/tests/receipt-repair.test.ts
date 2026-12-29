// The repair of receipt times lost from 18 November 2026 (src/receiptRepair.ts), on a made-up store only: records saved
// with no time though their report had a receipt (any of the receipts it names) are listed by the dry run and placed at
// that receipt by --apply, through rituals' own correct, after a checked backup; one a correction made is planned as
// its report; one a correction changed after it was made is listed for review and never repaired; one with no receipt,
// one of an earlier day than its receipt and one from before the store kept received_at are left as they are; one of a
// day outside its window (18 November 2026 through --through, the day it runs unless given) is never listed.
import { expect, layer } from "@effect/vitest";
import { Effect } from "effect";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as fs from "node:fs";
import * as path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { call } from "../src/localClient.ts";
import { checkedBackup, LOST_FROM, plan, REPAIR_ID, repairArgs, repairReceiptTimes } from "../src/receiptRepair.ts";
import { openStore } from "../src/store.ts";
import { BUNDLE, fileSha, tempDirectory } from "./helpers/fixtures.ts";

const DAY = "2026-11-19";
const RECEIVED = "2026-11-19T21:30:00+11:00";
const RECEIVED_Z = "2026-11-19T10:30:00Z";
const SOURCE = `Made-up words. Source ID MADE-UP-RECEIPT. Received at ${RECEIVED}.`;
const ITEM = "made-up-scalp-check";
const EARLIER = "2026-11-19T20:01:00+11:00";
const EARLIER_Z = "2026-11-19T09:01:00Z";
const TWO_SOURCE = `Made-up words. Source ID MADE-UP-TWO. Received at ${EARLIER}. Made-up more words. Received at ${RECEIVED}.`;
const TARGET = "made-up-laps";

/** A made-up store at `root` holding what the store kept from 18 November 2026, and the records to leave as they are. */
const madeUp = (root: string) =>
  Effect.scoped(
    Effect.gen(function* () {
      const store = yield* openStore(path.join(root, "data"));
      const ask = (request: Record<string, unknown>) => store.request({ source_text: SOURCE, ...request }) as Effect.Effect<any, unknown>;
      yield* ask({ op: "import", bundle: BUNDLE });
      yield* ask({ op: "attachment_add", record: { id: ITEM, ritual: "evening", text: "Made-up scalp check", start_date: "2026-10-01", end_date: null, role: "required_check" }, request_id: "item" });
      yield* ask({ op: "target_add", record: { id: TARGET, name: "Made-up laps", unit: "count", minimum: 2, start_date: "2026-10-05" }, request_id: "target" });
      // Each saved with no time, its receipt only when it was told: as the store kept a message_received time then.
      const put = yield* ask({ op: "ritual_put", date: DAY, patch: {}, events: [{ habit: "fruit", done_at: null, basis: "unknown" }, { habit: "water", done_at: null, basis: "unknown" }], request_id: "lost:ritual" });
      // A report quoting two receipts, each habit sent at its own: the store kept each one's as when it was told.
      const both = yield* ask({ op: "ritual_put", date: DAY, patch: {}, events: [{ habit: "lights_out", done_at: null, basis: "unknown" }, { habit: "diary", done_at: null, basis: "unknown" }], request_id: "lost:two", source_text: TWO_SOURCE });
      yield* store.sql`UPDATE habit_events SET received_at=${EARLIER_Z} WHERE id=${both.events[0].id as string}`;
      const walk = yield* ask({ op: "workout_add", record: { date: DAY, type: "walk", details: "20 minutes", started_at: null, ended_at: null, basis: "unknown" }, request_id: "lost:walk" });
      const check = yield* ask({ op: "attachment_check", attachment_id: ITEM, date: DAY, done: true, done_at: null, basis: "unknown", request_id: "lost:check" });
      const entry = yield* ask({ op: "target_log", record: { target_id: TARGET, date: DAY, logged_by: "made-up-assistant", done_at: null, basis: "unknown" }, request_id: "lost:entry" });
      // Corrected to no time after it was made, by the owner's word: his, and left.
      const [timed] = (yield* ask({ op: "ritual_put", date: DAY, patch: {}, events: [{ habit: "yoga", done_at: "2026-11-19T20:00:00+11:00", basis: "user_stated" }], request_id: "kept:yoga" })).events;
      yield* ask({
        op: "correct", entity: "habit_events", id: timed.id, patch: { done_at: null, basis: "unknown" }, expected_revision: timed.revision,
        reason: "He does not remember when", request_id: "kept:yoga:untimed", source_text: "Made-up later words. Received at 2026-11-19T23:00:00+11:00.",
      });
      // Written with no message receipt (typed by hand): when the store wrote it is no message's.
      const [typed] = (yield* ask({ op: "ritual_put", date: DAY, patch: {}, events: [{ habit: "diary", done_at: null, basis: "unknown" }], request_id: "kept:diary", source_text: "Made-up words, typed by hand." })).events;
      // A report of an earlier day: its receipt is outside that day.
      const [earlier] = (yield* ask({ op: "ritual_put", date: "2026-11-18", patch: {}, events: [{ habit: "fruit", done_at: null, basis: "unknown" }], request_id: "kept:earlier" })).events;
      // From before the store kept when it was told: never the repair's.
      const [older] = (yield* ask({ op: "ritual_put", date: "2026-11-18", patch: {}, events: [{ habit: "water", done_at: null, basis: "unknown" }], request_id: "kept:older" })).events;
      yield* store.sql`UPDATE habit_events SET received_at=NULL WHERE id=${older.id as string}`;
      // Of a day before the receipts were lost, kept so as one whose words put it earlier is now: never the repair's.
      const [october] = (yield* ask({ op: "ritual_put", date: "2026-10-10", patch: {}, events: [{ habit: "fruit", done_at: null, basis: "unknown" }], request_id: "kept:october", source_text: "Made-up words. Received at 2026-10-10T21:30:00+11:00." })).events;
      return {
        lost: { fruit: put.events[0].id, water: put.events[1].id, walk: walk.record.id, check: check.record.id, entry: entry.record.id, stretch: both.events[0].id, teeth: both.events[1].id },
        kept: { corrected: timed.id as string, typed: typed.id as string, earlier: earlier.id as string, older: older.id as string, october: october.id as string },
      };
    }),
  );

/** Each table's rows that keep a time, whole, by id. */
const snapshot = (root: string) => {
  const db = new DatabaseSync(path.join(root, "data", "ritual.sqlite3"), { readOnly: true });
  try {
    const rows: Record<string, Record<string, unknown>> = {};
    for (const table of ["habit_events", "workouts", "ritual_attachment_checks", "weekly_target_entries"])
      for (const row of db.prepare(`SELECT * FROM ${table}`).all()) rows[`${table}/${row.id as string}`] = { ...row };
    const changes = (db.prepare("SELECT COUNT(*) AS n FROM changes").get() as { n: number }).n;
    return { rows, changes };
  } finally {
    db.close();
  }
};

layer(NodeServices.layer, { excludeTestServices: true })("the repair of receipt times", (it) => {
  it("takes --apply and any number of --skip <id> from bin/ritualctl's arguments, and nothing else", () => {
    expect(repairArgs(["--repair-receipt-times"])).toEqual({ apply: false, skip: [], through: null });
    expect(repairArgs(["--repair-receipt-times", "--skip", "he_a", "--apply", "--skip", "w_b"])).toEqual({ apply: true, skip: ["he_a", "w_b"], through: null });
    expect(repairArgs(["--repair-receipt-times", "--through", "2026-11-20"])).toEqual({ apply: false, skip: [], through: "2026-11-20" });
    expect(repairArgs(["--backfill-workout-times"])).toBeNull();
    for (const wrong of [
      ["--repair-receipt-times", "--skip"], ["--repair-receipt-times", "--skip", "--apply"], ["--repair-receipt-times", "--apply", "--apply"], ["--repair-receipt-times", "he_a"],
      ["--repair-receipt-times", "--through"], ["--repair-receipt-times", "--through", "20 November"], ["--repair-receipt-times", "--through", "2026-11-20", "--through", "2026-11-21"],
    ])
      expect(repairArgs(wrong)).toBe("usage");
  });

  it("plans only records of its window, from 18 November 2026 through the day given, however a record of another day looks", () => {
    const lost = (id: string, date: string, receivedLocal: string, receivedZ: string) => ({
      record: { entity: "habit_events", row: { id, date, habit: "fruit", basis: "unknown", done_at: null, received_at: receivedZ } },
      history: [{ id: 1, action: "ritual_put", source_text: `Made-up words. Received at ${receivedLocal}.`, before_json: null, after_json: JSON.stringify({ id, done_at: null, basis: "unknown" }) }],
    });
    const records = [
      lost("he_october", "2026-10-10", "2026-10-10T21:30:00+11:00", "2026-10-10T10:30:00Z"),
      lost("he_nineteenth", "2026-11-19", "2026-11-19T21:30:00+11:00", "2026-11-19T10:30:00Z"),
      lost("he_twentieth", "2026-11-20", "2026-11-20T21:30:00+11:00", "2026-11-20T10:30:00Z"),
    ];
    const histories = new Map(records.map(({ record, history }) => [`habit_events/${record.row.id}`, history]));
    // Days after every one of them, so each receipt has passed.
    const now = Date.parse("2026-12-01T00:00:00Z") * 1000;
    const planned = (through: string) => plan(records.map((r) => r.record), histories, now, { from: LOST_FROM, through }).map((one) => [one.id, "receipt" in one]);
    expect(planned("2026-11-19")).toEqual([["he_nineteenth", true]]);
    // A report logged with no stated time on the 20th, before the fix ran: in the window that day ends it.
    expect(planned("2026-11-20")).toEqual([["he_nineteenth", true], ["he_twentieth", true]]);
  });

  it("plans a record a correction made as its report, and lists one a correction changed after it was made for review", () => {
    const row = (id: string) => ({ entity: "habit_events", row: { id, date: DAY, habit: "fruit", basis: "unknown", done_at: null, received_at: RECEIVED_Z } });
    const made = JSON.stringify({ done_at: null, basis: "unknown" });
    const histories = new Map<string, any>([
      // Ticked by correcting its day: the correction made it, quoting the receipt it was told at.
      ["habit_events/he_made", [{ id: 1, action: "correct", source_text: SOURCE, before_json: null, after_json: made }]],
      // Made with a time, then a correction took it to none: his word, or the loss.
      ["habit_events/he_changed", [
        { id: 2, action: "ritual_put", source_text: SOURCE, before_json: null, after_json: JSON.stringify({ done_at: RECEIVED_Z, basis: "user_stated" }) },
        { id: 3, action: "correct", source_text: "Made-up later words.", before_json: JSON.stringify({ done_at: RECEIVED_Z, basis: "user_stated" }), after_json: made },
      ]],
    ]);
    const now = Date.parse("2026-12-01T00:00:00Z") * 1000;
    const [made_, changed] = plan([row("he_made"), row("he_changed")], histories, now, { from: LOST_FROM, through: DAY });
    expect(made_).toMatchObject({ id: "he_made", receipt: Date.parse(RECEIVED) * 1000 });
    expect(changed).toEqual({ entity: "habit_events", id: "he_changed", date: DAY, of: "fruit", review: expect.stringMatching(/^a correction changed it after it was made \(change 3\)/), source_text: "Made-up later words." });
  });

  it.effect("lists each record kept with no time though its report had a receipt, and places it there on --apply, after a checked backup", () =>
    Effect.gen(function* () {
      const root = yield* tempDirectory;
      const { lost, kept } = yield* madeUp(root);
      const before = snapshot(root);

      // The dry run writes nothing and lists, without a word of the reports, each record and the time it would get.
      const dry = (yield* repairReceiptTimes(false, root)) as any;
      expect(snapshot(root)).toEqual(before);
      expect(dry.applied).toBe(false);
      expect(dry.window).toEqual({ from: "2026-11-18", through: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) });
      expect(dry.backup).toBeUndefined();
      const local = "2026-11-19T21:30:00+11:00";
      expect(dry.would_repair.map((r: any) => [r.entity, r.id, r.date, r.of, r.done_at ?? r.ended_at, r.basis]).toSorted()).toEqual(
        [
          ["habit_events", lost.fruit, DAY, "fruit", local, "message_received"],
          ["habit_events", lost.water, DAY, "water", local, "message_received"],
          ["ritual_attachment_checks", lost.check, DAY, ITEM, local, "message_received"],
          ["weekly_target_entries", lost.entry, DAY, TARGET, local, "message_received"],
          ["workouts", lost.walk, DAY, "walk", local, "message_received"],
          // Each of a report's two receipts, the one its record was told at.
          ["habit_events", lost.stretch, DAY, "lights_out", EARLIER, "message_received"],
          ["habit_events", lost.teeth, DAY, "diary", local, "message_received"],
        ].toSorted(),
      );
      // Corrected to no time after it was made: listed to review, with the correction's words, never repaired here.
      expect(dry.needs_review).toEqual([
        { entity: "habit_events", id: kept.corrected, date: DAY, of: "yoga", why: expect.stringMatching(/^a correction changed it after it was made \(change \d+\)/), source_text: "Made-up later words. Received at 2026-11-19T23:00:00+11:00." },
      ]);
      expect(Object.fromEntries(dry.left_as_is.map((l: any) => [l.id, l.why]))).toEqual({
        [kept.typed]: expect.stringMatching(/^its received_at is not a receipt the change that made it names/),
        [kept.earlier]: expect.stringMatching(/its receipt .* is outside ritual date 2026-11-18/),
      });
      // Each it would change carries its report's words, so one whose words put it earlier can be left out.
      expect(dry.would_repair.map((r: any) => r.source_text).toSorted()).toEqual([...Array(5).fill(SOURCE), TWO_SOURCE, TWO_SOURCE].toSorted());
      expect(JSON.stringify(dry.left_as_is)).not.toContain("Made-up words");

      // A --skip that names nothing it would repair is refused, before anything is written.
      const mistyped = yield* repairReceiptTimes(true, root, ["he_not_a_record"]).pipe(Effect.flip);
      expect((mistyped as { message: string }).message).toMatch(/--skip names no record this would repair: he_not_a_record/);
      expect(snapshot(root)).toEqual(before);

      // --apply: one checked backup of the store as it was, then one audited correct each, but the one left out.
      const skipped = (yield* repairReceiptTimes(true, root, [lost.water])) as any;
      expect(skipped.repaired.map((r: any) => r.id)).not.toContain(lost.water);
      expect(skipped.left_as_is.find((l: any) => l.id === lost.water)).toMatchObject({ why: "left out by --skip" });
      expect(snapshot(root).rows[`habit_events/${lost.water}`]).toEqual(before.rows[`habit_events/${lost.water}`]);
      const applied = (yield* repairReceiptTimes(true, root)) as any;
      expect(applied.backup).toMatchObject({ checked: true });
      expect(fs.existsSync(applied.backup.path)).toBe(true);
      expect(fileSha(applied.backup.path)).toBe(applied.backup.sha256);
      // The four given before are timed now, so only the one left out is given now.
      expect(applied.repaired.map((r: any) => [r.id, r.replayed])).toEqual([[lost.water, false]]);
      const after = snapshot(root);
      expect(after.changes).toBe(before.changes + 7);
      const row = (key: string) => after.rows[key]!;
      for (const id of [lost.fruit, lost.water, lost.teeth]) expect(row(`habit_events/${id}`)).toMatchObject({ done_at: RECEIVED_Z, basis: "message_received", received_at: RECEIVED_Z });
      expect(row(`habit_events/${lost.stretch}`)).toMatchObject({ done_at: EARLIER_Z, basis: "message_received", received_at: EARLIER_Z });
      expect(row(`ritual_attachment_checks/${lost.check}`)).toMatchObject({ done: 1, done_at: RECEIVED_Z, basis: "message_received", received_at: RECEIVED_Z });
      expect(row(`weekly_target_entries/${lost.entry}`)).toMatchObject({ done_at: RECEIVED_Z, basis: "message_received", received_at: RECEIVED_Z });
      expect(row(`workouts/${lost.walk}`)).toMatchObject({ started_at: null, ended_at: RECEIVED_Z, basis: "message_received", received_at: RECEIVED_Z, details: "20 minutes" });
      // Everything else as it was: the records it leaves, and every field of those it repairs but their time.
      for (const [key, was] of Object.entries(before.rows)) {
        const { done_at: _d, ended_at: _e, basis: _b, ...rest } = was;
        expect(after.rows[key]).toMatchObject(rest);
      }
      for (const id of Object.values(kept)) expect(row(`habit_events/${id}`)).toEqual(before.rows[`habit_events/${id}`]);
      // Each change is in the record's audit, its own correct, saying why.
      const history = (yield* call({ op: "history", entity: "habit_events", id: lost.fruit }, root)) as Array<any>;
      expect(history.at(-1)).toMatchObject({ action: "correct", request_id: expect.stringMatching(new RegExp(`^${REPAIR_ID}:habit_events:${lost.fruit}:[0-9a-f]{16}$`)) });
      expect(history.at(-1).reason).toMatch(/^Repair: /);
      expect(JSON.parse(history.at(-1).before_json)).toMatchObject({ done_at: null, basis: "unknown", received_at: RECEIVED_Z });

      // Once placed, nothing is left to repair: a second run changes nothing and takes no backup.
      const again = (yield* repairReceiptTimes(true, root)) as any;
      expect([again.repaired, again.backup, again.needs_review.length, again.left_as_is.length]).toEqual([[], undefined, 1, 2]);
      expect(snapshot(root)).toEqual(after);
    }),
  );

  it.effect("takes a backup with a habit logged since the plan was read as whole, and refuses one with fewer rows than the store had", () =>
    Effect.gen(function* () {
      const root = yield* tempDirectory;
      yield* madeUp(root);
      const counts = yield* Effect.scoped(Effect.flatMap(openStore(path.join(root, "data")), (store) => store.counts));
      yield* call({ op: "ritual_put", date: DAY, patch: {}, events: [{ habit: "fruit", done_at: RECEIVED, basis: "message_received" }], request_id: "since:fruit", source_text: SOURCE }, root);
      expect(yield* checkedBackup(root, counts)).toMatchObject({ checked: true });
      const failed = yield* Effect.flip(checkedBackup(root, { ...counts, habit_events: counts.habit_events! + 5 }));
      expect(String((failed as Error).message)).toMatch(/failed its check \(its habit_events has \d+ rows where the store had \d+\)/);
    }),
  );

  it.effect("refuses in plain words a frozen copy from before the store kept when each record was told, and changes nothing", () =>
    Effect.gen(function* () {
      const root = yield* tempDirectory;
      yield* madeUp(root);
      const db = new DatabaseSync(path.join(root, "data", "ritual.sqlite3"));
      for (const table of ["habit_events", "workouts", "ritual_attachment_checks", "weekly_target_entries"]) db.exec(`ALTER TABLE ${table} DROP COLUMN received_at`);
      db.close();
      fs.writeFileSync(path.join(root, "data", "FROZEN_BACKUP.json"), "{}");
      const before = snapshot(root);
      const refused = yield* Effect.flip(repairReceiptTimes(false, root));
      expect(String((refused as Error).message)).toMatch(/^this store keeps no time told in habit_events \(a copy this release has not opened for writing, such as a frozen backup\)/);
      expect(snapshot(root)).toEqual(before);
    }),
  );

  it.effect("refuses a root with no store, dry run or --apply, and makes no empty one in its place", () =>
    Effect.gen(function* () {
      const root = yield* tempDirectory;
      for (const apply of [false, true]) {
        const refused = yield* Effect.flip(repairReceiptTimes(apply, root));
        expect(refused._tag).toBe("StorageUnavailable");
        expect(String((refused as Error).message)).toMatch(/database is unavailable; no empty replacement was created$/);
      }
      expect(fs.readdirSync(root)).toEqual([]);
    }),
  );
});
