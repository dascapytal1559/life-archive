// The repair of receipt times lost from 18 November 2026 (told.ts). From then until its fix was running, the store kept
// a report that stated no time, sent with its message's receipt as its time (basis message_received), as no time at all
// (done_at null, basis unknown, the receipt only its received_at), and the agents' guide told them to send such a
// report as unknown. The captain's rule is that a report with no stated time is placed when he told it ("It's B, for
// sure it's B"), so `bin/ritualctl --repair-receipt-times` lists each record saved so, with the receipt it would get,
// and with `--apply` gives it that receipt as its time through rituals' own `correct` (backed up, revision-guarded,
// audited, its request id named by its content so a rerun replays), after one backup of the store it checks first.
// Each one it would change is listed with the source_text of the report that made it, so whoever runs it can see which
// words put a record earlier than its message (the archive's rule's exception: "this morning" stays untimed on its
// day) and leave those out with `--skip <id>` (as often as needed), which a dry run takes too. The days it looks at run
// from 18 November 2026 (LOST_FROM) through `--through <date>`, the day the repair runs unless given, as the fix stopped
// the loss only once the rituals service ran it; it prints the window it used.
//
// A record is repaired when all of these hold:
// - its ritual date is in that window: a record of any other day is not listed at all, as one with no time and a
//   received_at is otherwise what a report his words put earlier makes (so the window should end on the day the fix
//   was running from: a later record of that shape is his words');
// - it keeps a time (a habit event, a workout, a temporary item's check or a weekly target entry) and has none: basis
//   unknown, done_at null (a workout's started_at and ended_at null), with a received_at, which only a record made
//   since the store kept it (18 November 2026) has;
// - its time was last set by the change that made it (its report, an item's answer, or a `correct` that created it, as
//   a correction of a day ticking a habit does, which the loss reached as well): one a `correct` changed after it was
//   made (corrected to no time, or a check ticked done) may be his word or the loss, so it is listed as needing review,
//   with the correction's words, and never repaired here (a correct by hand places it, if it was the loss);
// - its received_at is a receipt that change's source_text names ("Received at …"; any of them, as the store accepts
//   a time at any receipt its report names, habitEvents.ts's namesReceipt), to the second: a record written with no
//   receipt (an import, a change on the life archive's tables) has its write's moment there, which is no message's;
// - that receipt lies inside its ritual date and has passed, as any time must (habitEvents.ts's checkTime), so a
//   report of an earlier day keeps no time.
// The receipt becomes its done_at (a workout's ended_at, its start not known), basis message_received; its received_at
// and everything else stay as they are. It prints ids, dates, the habit, item, target or workout type, times, and the
// source_text of each record it would change (the owner's words as the agent quoted them: rituals' own records, which
// any agent with a key may read), never another word.
import { Effect, FileSystem, Result } from "effect";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { sha } from "./encoding.ts";
import { reject } from "./errors.ts";
import { checkInstant, microsOf, namesReceipt } from "./habitEvents.ts";
import { isoformatLocal, type Micros, nowMicros, parseDate, ritualDate } from "./instants.ts";
import { asStorageUnavailable, call, type ClientError, requireDatabase } from "./localClient.ts";
import { ROOT } from "./root.ts";
import { openStore } from "./store.ts";
import { receivedAtOf, TOLD_TIMES } from "./told.ts";

export const REPAIR_ID = "repair-receipt-times";

/**
 * bin/ritualctl's arguments for the repair: whether to apply, the ids to leave out and the last day it looks at (null:
 * the day it runs); null when not the repair, "usage" when wrong.
 */
export const repairArgs = (args: ReadonlyArray<string>): { readonly apply: boolean; readonly skip: ReadonlyArray<string>; readonly through: string | null } | null | "usage" => {
  if (args[0] !== `--${REPAIR_ID}`) return null;
  let apply = false;
  let through: string | null = null;
  const skip: Array<string> = [];
  const value = (i: number) => args[i + 1] !== undefined && !args[i + 1]!.startsWith("--");
  for (let i = 1; i < args.length; i++) {
    if (args[i] === "--apply" && !apply) apply = true;
    else if (args[i] === "--skip" && value(i)) skip.push(args[++i]!);
    else if (args[i] === "--through" && through === null && value(i) && Result.isSuccess(parseDate(args[i + 1]!))) through = args[++i]!;
    else return "usage";
  }
  return { apply, skip, through };
};

/** What names the record among its kind on the dashboard: its habit, its item, its target, or its workout's type. */
const OF: Readonly<Record<string, string>> = {
  habit_events: "habit",
  workouts: "type",
  ritual_attachment_checks: "attachment_id",
  weekly_target_entries: "target_id",
};

/** One change of a record as rituals' history (`changes`) keeps it. */
export interface Change {
  readonly id: number;
  readonly action: string;
  readonly source_text: string;
  readonly before_json: string | null;
  readonly after_json: string | null;
}

/** A record with no time and a received_at, as the store keeps it, with its kind. */
export interface Untimed {
  readonly entity: string;
  readonly row: Readonly<Record<string, unknown>>;
}

/**
 * What the repair makes of one record: the receipt it gives it, why it leaves it as it is, or why whoever runs it should
 * look at it (`review`, with the words of the correction that changed it).
 */
export type Planned =
  | { readonly entity: string; readonly id: string; readonly date: string; readonly of: string; readonly revision: number; readonly receipt: Micros; readonly source_text: string }
  | { readonly entity: string; readonly id: string; readonly date: string; readonly of: string; readonly left: string }
  | { readonly entity: string; readonly id: string; readonly date: string; readonly of: string; readonly review: string; readonly source_text: string };

const parsed = (json: string | null): Record<string, unknown> | null => (json === null ? null : (JSON.parse(json) as Record<string, unknown>));

/** Whether a change set the record's time: made it, or changed its time fields or basis. */
const setsTime = (entity: string, change: Change): boolean => {
  const after = parsed(change.after_json);
  if (after === null) return false;
  const before = parsed(change.before_json);
  if (before === null) return true;
  return ["basis", ...(TOLD_TIMES[entity] ?? [])].some((field) => (before[field] ?? null) !== (after[field] ?? null));
};

/** The first ritual date whose receipts the store lost. */
export const LOST_FROM = "2026-11-18";

/** The days the repair looks at: LOST_FROM through `through`. */
export interface RepairWindow {
  readonly from: string;
  readonly through: string;
}

/**
 * The repair's plan for each untimed record with a received_at whose ritual date is in `window`, the others not listed
 * (the module's header has the rules).
 */
export const plan = (records: ReadonlyArray<Untimed>, histories: ReadonlyMap<string, ReadonlyArray<Change>>, now: Micros, window: RepairWindow): Array<Planned> =>
  records.flatMap(({ entity, row }): Array<Planned> => {
    const date = row.date as string;
    return date >= window.from && date <= window.through ? [planOne(entity, row, histories, now)] : [];
  });

/** The repair's plan for one untimed record of its window: the receipt it gives it, why it leaves it, or why to review it. */
const planOne = (entity: string, row: Readonly<Record<string, unknown>>, histories: ReadonlyMap<string, ReadonlyArray<Change>>, now: Micros): Planned => {
  const id = row.id as string;
  const date = row.date as string;
  const of = String(row[OF[entity] as string] ?? "");
  const history = histories.get(`${entity}/${id}`) ?? [];
  const leave = (left: string): Planned => ({ entity, id, date, of, left });
  const timing = history.findLast((change) => setsTime(entity, change));
  if (timing === undefined) return leave("its history has no change that set its time");
  // A correction that made it is its report (a correction of a day ticking a habit, say); one that changed it after it
  // was made may be his word or the loss, which is for whoever runs this to judge.
  if (timing.action === "correct" && timing.before_json !== null)
    return { entity, id, date, of, review: `a correction changed it after it was made (change ${timing.id}): its words say whether it has no time by his word or by the loss`, source_text: timing.source_text };
  const told = Result.getOrNull(microsOf(row.received_at as string));
  if (told === null || !namesReceipt(timing.source_text, told))
    return leave(`its received_at is not a receipt the change that made it names (change ${timing.id})`);
  const inDay = checkInstant(date, isoformatLocal(told), now, "its receipt");
  if (Result.isFailure(inDay)) return leave(inDay.failure.message);
  return { entity, id, date, of, revision: Math.max(...history.map((change) => change.id)), receipt: told, source_text: timing.source_text };
};

/** The correction that places a planned record at its receipt, through rituals' own correct. */
export const correction = (planned: Extract<Planned, { receipt: Micros }>) => {
  const at = isoformatLocal(planned.receipt);
  const request = {
    op: "correct",
    entity: planned.entity,
    id: planned.id,
    patch: { [planned.entity === "workouts" ? "ended_at" : "done_at"]: at, basis: "message_received" },
    expected_revision: planned.revision,
    reason:
      "Repair: a report that states no time is placed at its message's receipt (the captain, 19 November 2026); from 18 November 2026 until its fix ran the store kept it with no time",
    source_text: `Repair of a receipt time: this record's report stated no time, and the store kept its message's receipt only as when it was told (received_at); it is placed there, as when he told it. Received at ${at}.`,
  };
  // Named by its content: the same correction again is answered as before.
  const content = createHash("sha256").update(JSON.stringify(request)).digest("hex").slice(0, 16);
  return { ...request, request_id: `${REPAIR_ID}:${planned.entity}:${planned.id}:${content}` };
};

/** Every untimed record with a received_at, and each one's history, read from the store at `root`. */
const readUntimed = (root: string) =>
  Effect.scoped(
    Effect.gen(function* () {
      yield* requireDatabase(root);
      const store = yield* openStore(join(root, "data"));
      for (const entity of Object.keys(TOLD_TIMES))
        if ((yield* receivedAtOf(store.sql, entity)) === "")
          return yield* Effect.fail(reject(`this store keeps no time told in ${entity} (a copy this release has not opened for writing, such as a frozen backup), so there is no receipt to put a time back from; nothing was repaired`));
      const records: Array<Untimed> = [];
      const histories = new Map<string, ReadonlyArray<Change>>();
      for (const [entity, fields] of Object.entries(TOLD_TIMES)) {
        const untimed = fields.map((field) => `${field} IS NULL`).join(" AND ");
        const rows = yield* store.sql.unsafe<Record<string, unknown>>(`SELECT * FROM ${entity} WHERE basis='unknown' AND ${untimed} AND received_at IS NOT NULL ORDER BY date,id`);
        for (const row of rows) {
          records.push({ entity, row: { ...row } });
          const history = yield* store.sql<Change>`SELECT id,action,source_text,before_json,after_json FROM changes WHERE entity=${entity} AND entity_id=${row.id as string} ORDER BY id`;
          histories.set(`${entity}/${row.id as string}`, history.map((change) => ({ ...change })));
        }
      }
      return { records, histories, counts: yield* store.counts };
    }),
  ).pipe(Effect.catchTag("SqlError", asStorageUnavailable));

/**
 * The store's own backup (its `backup` request), checked before anything is written: its file is what the store said
 * (its sha256), SQLite finds it whole, and it holds at least as many rows of every table as the store did when the plan
 * was read (more when something was logged between the two).
 */
export const checkedBackup = (root: string, counts: Readonly<Record<string, number>>) =>
  Effect.gen(function* () {
    const made = (yield* call({ op: "backup" }, root)) as { backup: string; sha256: string };
    const fs = yield* FileSystem.FileSystem;
    if (sha(yield* fs.readFile(made.backup).pipe(Effect.mapError(() => reject(`Cannot read the backup ${made.backup}`)))) !== made.sha256)
      return yield* Effect.fail(reject(`The backup ${made.backup} is not the file the store wrote; nothing was repaired`));
    const problem = yield* Effect.try({
      try: () => {
        const copy = new DatabaseSync(made.backup, { readOnly: true });
        try {
          const integrity = copy.prepare("PRAGMA integrity_check").all().map((row) => Object.values(row)[0]);
          if (integrity.length !== 1 || integrity[0] !== "ok") return "SQLite does not find it whole";
          for (const [table, count] of Object.entries(counts)) {
            const found = (copy.prepare(`SELECT COUNT(*) AS c FROM ${table}`).get() as { c: number }).c;
            if (found < count) return `its ${table} has ${found} rows where the store had ${count}`;
          }
          return null;
        } finally {
          copy.close();
        }
      },
      catch: (error) => reject(`Cannot open the backup ${made.backup}: ${(error as Error).message}`),
    });
    if (problem !== null) return yield* Effect.fail(reject(`The backup ${made.backup} failed its check (${problem}); nothing was repaired`));
    return { path: made.backup, sha256: made.sha256, checked: true };
  });

/**
 * `bin/ritualctl --repair-receipt-times [--apply] [--skip <id> ...] [--through <date>]`: the window of days it looked at;
 * each record of those saved with no time though its report had a receipt, with the time it would get and its report's
 * source_text; each a correction changed after it was made, to review, with that correction's words; and each one left
 * as it is with why (`skip`'s among them); with `apply`, after a checked backup, each given its receipt through rituals' own correct, one rituals
 * refuses listed with its reason. A `skip` naming no record it would repair is refused, so a mistyped id never passes.
 */
export const repairReceiptTimes = (apply: boolean, root: string = ROOT, skip: ReadonlyArray<string> = [], through: string | null = null): Effect.Effect<unknown, ClientError, FileSystem.FileSystem> =>
  Effect.gen(function* () {
    const now = yield* nowMicros;
    const window: RepairWindow = { from: LOST_FROM, through: through ?? ritualDate(now) };
    if (window.through < window.from) return yield* Effect.fail(reject(`--through ${window.through} is before ${LOST_FROM}, the first day the receipts were lost; nothing was repaired`));
    const { records, histories, counts } = yield* readUntimed(root);
    const planned = plan(records, histories, now, window);
    const unknown = skip.filter((id) => !planned.some((one) => one.id === id && "receipt" in one));
    if (unknown.length > 0) return yield* Effect.fail(reject(`--skip names no record this would repair: ${unknown.join(", ")}; nothing was repaired`));
    const skipped = (one: Planned) => skip.includes(one.id);
    const left = planned.flatMap((one) =>
      "left" in one ? [{ entity: one.entity, id: one.id, date: one.date, of: one.of, why: one.left }] : "receipt" in one && skipped(one) ? [{ entity: one.entity, id: one.id, date: one.date, of: one.of, why: "left out by --skip" }] : [],
    );
    const review = planned.flatMap((one) => ("review" in one ? [{ entity: one.entity, id: one.id, date: one.date, of: one.of, why: one.review, source_text: one.source_text }] : []));
    const toRepair = planned.flatMap((one) => ("receipt" in one && !skipped(one) ? [one] : []));
    const backup = apply && toRepair.length > 0 ? yield* checkedBackup(root, counts) : null;
    const repaired: Array<Record<string, unknown>> = [];
    for (const one of toRepair) {
      const result = apply
        ? yield* call(correction(one), root).pipe(
            Effect.map((done) => done as Record<string, unknown>),
            Effect.catchTag("RequiresReview", (refused) => Effect.succeed({ refused: refused.message })),
          )
        : null;
      if (result && "refused" in result) left.push({ entity: one.entity, id: one.id, date: one.date, of: one.of, why: `rituals refused its correction: ${result.refused as string}` });
      else
        repaired.push({
          entity: one.entity,
          id: one.id,
          date: one.date,
          of: one.of,
          [one.entity === "workouts" ? "ended_at" : "done_at"]: isoformatLocal(one.receipt),
          basis: "message_received",
          source_text: one.source_text,
          ...(result ? { revision: result.revision, replayed: result.replayed } : {}),
        });
    }
    return { applied: apply, window, ...(backup ? { backup } : {}), [apply ? "repaired" : "would_repair"]: repaired, needs_review: review, left_as_is: left };
  });
