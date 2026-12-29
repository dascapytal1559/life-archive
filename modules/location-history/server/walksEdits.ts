// The Walks and rides table's editor (server/edits/editor.ts's TableEditor; sdk/server.ts's `edits`): what a walk or ride
// counts as, its one field (walksTab.ts's COUNTS_FIELD), changed in the drawer the calendar's Walked? card opens, or the
// table's: his word on it, a walk, a ride or neither (walksAndRides.ts's `say`), written or taken away at once
// (writer.ts). Each change is in the core's record of edits, its Undo putting his word before back: none, when the
// phone's two signals alone had told. The Workouts table's drawer says the same of one already written
// (modules/exercise/server/workoutEdits.ts).
//
// The table's rows are not in the calendar, so the editor finds them itself (OwnTableRows), by the number the table
// gives each record (recordNumber).

import type { DatabaseSync } from "node:sqlite";
import { Effect, InvalidInputError, type Applied, type EditRow, type ModuleLive, type TableEditor } from "life-archive/sdk/server.ts";
import { LOCATION_HISTORY } from "../wire.ts";
import { loggedAmong, recordAt, recordNumber, recordNumbered, WORDS, type Word } from "./walksAndRides.ts";
import { COUNTS_FIELD, countsOf, WALKS_AND_RIDES } from "./walksTab.ts";
import { sayAndWrite } from "./writer.ts";

/** A walk's or ride's key, as the core's record of edits keeps it: its record's id. */
const keyOf = (record: string): EditRow => ({ module: LOCATION_HISTORY, origin: "recorder", nativeId: record, kind: "walk-or-ride" });

const isWord = (value: unknown): value is Word => (WORDS as readonly unknown[]).includes(value);

/** The editor over the module's database `db` and the calendar, at the clock `now` gives. */
export function walksEditor(db: DatabaseSync, { calendar }: Pick<ModuleLive, "calendar">, now: () => number = Date.now): TableEditor {
  const loggedIn = ({ from, to }: { from: number; to: number }) => loggedAmong(calendar.rowsBetween(from, to, ["workout"]));
  const one = (record: string) => recordAt(db, now(), record, loggedIn);
  /** What the record counts as, or neither once it is no row of the table's (a ride taken back). */
  const counts = (record: string) => {
    const at = one(record);
    return at === null ? "neither" : countsOf(at);
  };

  /** Says `word` of `row`: the receipt holds his word before and after, which its undo puts back, unless he has said another since (`unless`). */
  const saying = (row: EditRow, word: Word | null, unless?: { saidSince: Word | null }) =>
    Effect.gen(function* () {
      const before = counts(row.nativeId);
      const [change] = yield* sayAndWrite(db, [row.nativeId], word, unless);
      return { before, after: counts(row.nativeId), receipt: { before: change!.before, after: change!.after }, changed: change!.before !== change!.after } satisfies Applied;
    });

  return {
    table: WALKS_AND_RIDES,
    rows: {
      find: (id) => {
        const found = recordNumbered(db, now(), id, loggedIn);
        return found && keyOf(found.id);
      },
      idOf: (row) => (one(row.nativeId) === null ? null : String(recordNumber(row.nativeId))),
    },
    state: (row) => {
      const at = one(row.nativeId);
      // One he is asked of counts as nothing yet, so any answer is a change.
      return at === null ? null : { [COUNTS_FIELD.key]: { value: at.standing === "asked" ? null : countsOf(at) } };
    },
    locked: (rows) => rows.map(() => ({})),
    apply: (row, field, value) => {
      if (field !== COUNTS_FIELD.key || !isWord(value)) return Effect.fail(new InvalidInputError(`a walk or ride takes ${COUNTS_FIELD.label} alone: ${WORDS.join(", ")}`));
      return saying(row, value);
    },
    undo: (row, field, receipt) => {
      const { before, after } = receipt;
      if (field !== COUNTS_FIELD.key || !(before === null || isWord(before)) || !(after === null || isWord(after))) return Effect.fail(new InvalidInputError("that edit is not of what a walk or ride counts as"));
      return saying(row, before, { saidSince: after });
    },
  };
}
