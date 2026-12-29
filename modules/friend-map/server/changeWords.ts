// Friend map's words for its change log (changeLog.ts; the core's Changes over the archive, its tables
// changeTables.ts's): the describer through which the log says what a changeset did to people, tags, accounts, group
// chats, hangouts and calls, and what an undo of one means beyond putting its rows back.
//
// A changeset's summary is each person's before and after for what changed (their names, tags, accounts, the group
// chats they were unlinked from, their hangouts and calls), and what else changed (tags added, renamed, deleted or
// reordered, two people said to be different, a group chat dropped or brought back, someone taken out of one or put
// back), read from the rows and the archive as it is just after. An undo is refused, in these words, for a hangout by
// call (which cannot come back), for an account added by hand that something points at now, and for a reference
// putting rows back would leave broken; once its rows are back, the people rules work out again what they keep of the
// people it touched (People.settle).

import { dayKey, timeOfDay, type ChangeDescriber, type Db, type FieldChange, type LoggedChange, type LoggedRow as Row, type PersonChange, type UndoConflict } from "life-archive/sdk/server.ts";
import { callDuration, callPlatformName } from "../calls.ts";
import { catchUpDayCount, catchUpTitle, catchUpWhen, INVOLVEMENT_FULL, involvementLabel, othersLabel, timeLabel } from "../catchUps.ts";
import { HANGOUT } from "../eventWords.ts";
import type { Trip } from "../contract.ts";
import type { People } from "./people.ts";

/** The person table's columns a summary shows, and what it calls each. */
const PERSON_COLUMNS: Array<[string, string]> = [
  ["name", "name"],
  ["aliases_json", "aliases"],
  ["note", "note"],
  ["should_reach_out", "reach out"],
  ["identicon_seed", "identicon"],
  ["identicon_hue", "identicon colour"],
  ["location", "location"],
];

/**
 * The tables whose references an undo checks once its rows are back: those that point at people, tags and catch-ups,
 * which putting rows back can break. In this order, which the words for a broken one depend on.
 */
const REFERENCING = ["import_person", "person_tag", "catch_up_person", "manual_call", "draft", "group_unlink"];

/** How friend map's change log over the archive `db` says its changes, its undos settled by `people`. */
export function friendMapDescriber(db: Db, people: People): ChangeDescriber {
  const words = new ChangeWords(db);
  return {
    people: (changes) => words.people(changes),
    lines: (changes) => words.lines(changes),
    conflictOf: (change, row, { now, changedSince }) => words.conflictOf(change, row, now, changedSince),
    gone: (change) => words.gone(change),
    // A hangout by call, logged before there were none (migration 61), cannot come back: its call is the call it was.
    refusal: (changes) => {
      const byCall = changes.filter((c) => c.tbl === "catch_up" && c.before?.by_call === 1);
      return byCall.length === 0 ? null : {
        conflicts: byCall.map((c) => ({
          personId: null,
          name: `${HANGOUT.one} #${(JSON.parse(c.key) as number[])[0]}`,
          what: "it was by call, and a hangout is in person now: log the call as a call",
        })),
        why: "it would bring back a hangout by call",
      };
    },
    inUse: (changes, log) => words.accountsInUse(changes).map((c) => log.conflictOf(c, log.now(c) ?? c.after!)),
    brokenReferences: {
      tables: REFERENCING,
      refusal: (broken, changes, log) => {
        if (broken.some((row) => row.table === "catch_up_person" && row.parent === "person")) {
          // A catch-up put back with someone who has been joined into someone else, or deleted, since.
          return { conflicts: [{ personId: null, name: `a ${HANGOUT.one} it puts back`, what: "someone at it has been joined into someone else or deleted since" }] };
        }
        if (broken.some((row) => row.table === "manual_call" || row.table === "draft" || row.table === "group_unlink")) {
          // A logged call, draft or group unlink put back with someone who has been joined into someone else, or deleted, since.
          const what = broken.some((row) => row.table === "manual_call") ? "a logged call" : broken.some((row) => row.table === "draft") ? "a draft" : "a group chat unlinked";
          return { conflicts: [{ personId: null, name: `${what} it puts back`, what: "who it was with has been joined into someone else or deleted since" }] };
        }
        const added = changes.filter((c) => c.tbl === "person" && c.before === null).map((c) => log.conflictOf(c, c.after!));
        return {
          conflicts: added.length > 0 ? added : [{ personId: null, name: `a ${broken[0].table} row`, what: `it points at a ${broken[0].parent} the changeset added` }],
          why: "someone it added has been linked to since",
        };
      },
    },
    // What the rules work out from the rows put back (a person's archive rule, the counts, pending proposals), again for the people they are about.
    putBack: (changes) => {
      const personIds = new Set<number>();
      let links = false;
      let recount = false;
      for (const change of changes) {
        for (const personId of words.peopleOf(change)) personIds.add(personId);
        if (change.tbl === "import_person" || change.tbl === "merge_proposal") links = true;
        // An account taken away or made again: its counts (import_person_stats) are worked out afresh with everyone's.
        if (change.tbl === "import_person" && (change.before === null || change.after === null)) recount = true;
        if (change.tbl === "conversation" || change.tbl === "conversation_member") links = recount = true;
      }
      people.settle([...personIds], { links, recount });
    },
  };
}

/** Friend map's words for what a changeset changed, read from the archive `db` as it is when they are asked for. */
class ChangeWords {
  private readonly db: Db;

  constructor(db: Db) {
    this.db = db;
  }

  /** Who or what a changed row is about, for an undo that is refused; null for a row of a table not friend map's. */
  conflictOf(change: LoggedChange, row: Row, now: Row | null, changedSince: readonly string[]): UndoConflict | null {
    const person = (id: number) => ({ personId: id, name: this.personName(id) ?? `person ${id}` });
    switch (change.tbl) {
      case "person": {
        const what = !now ? "deleted" : change.after === null ? "made again" : changedSince.map(columnTitle).join(", ") || "changed";
        return { personId: Number(row.id), name: this.personName(Number(row.id)) ?? String(row.name), what };
      }
      case "person_tag":
        return { ...person(Number(row.person_id)), what: "tags" };
      case "group_unlink":
        // What was done since the changeset left it so.
        return { ...person(Number(row.person_id)), what: `${change.after === null ? "unlinked from" : "linked through"} ${this.groupName(Number(row.conversation_id))}` };
      case "import_person":
        return { ...person(Number(row.person_id)), what: "accounts" };
      case "tag":
        return { personId: null, name: `the tag "${row.name}"`, what: "tags" };
      case "conversation":
        // What was done to it since the changeset left it so.
        return { personId: null, name: this.groupName(Number(row.id)), what: row.dropped_at === null ? "dropped" : "brought back" };
      case "catch_up":
        return { personId: null, name: `the ${HANGOUT.one} on ${catchUpWhen(String(row.day), tripOf(row)?.lastDay ?? null)}`, what: HANGOUT.many };
      case "catch_up_person":
        return { ...person(Number(row.person_id)), what: HANGOUT.many };
      case "manual_call": {
        const personId = this.loggedCallPerson(row);
        return personId === null ? { personId: null, name: `logged call #${row.id}`, what: "logged calls" } : { ...person(personId), what: "logged calls" };
      }
      case "call":
      case "call_copy": {
        const call = change.tbl === "call" ? row : this.storedCall(row);
        const personId = call ? this.accountPerson(Number(call.import_person_id)) : null;
        return personId === null ? { personId: null, name: "a call", what: "calls" } : { ...person(personId), what: "calls" };
      }
      case "call_length": {
        const [personId] = this.callPeople(Number(row.message_id));
        return personId === undefined ? { personId: null, name: `call ${row.message_id}`, what: "call length" } : { ...person(personId), what: "call length" };
      }
      case "call_note":
      case "call_answered": {
        const what = change.tbl === "call_note" ? "call note" : "call answered";
        const [personId] = this.notedCall(change).people;
        return personId === undefined ? { personId: null, name: `a call`, what } : { ...person(personId), what };
      }
      case "conversation_member": {
        const personId = this.accountPerson(Number(row.account_id));
        return {
          personId,
          name: (personId === null ? null : this.personName(personId)) ?? `account ${row.account_id}`,
          what: `${row.removed_at === null ? "taken out of" : "put back in"} ${this.groupName(Number(row.conversation_id))}`,
        };
      }
      default:
        return null;
    }
  }

  /**
   * A row of a table the archive no longer has (the location values kept before migration 32, met's among them), which
   * an undo cannot put back.
   */
  gone(change: LoggedChange): UndoConflict {
    const row = (change.before ?? change.after)!;
    const personId = typeof row.person_id === "number" ? row.person_id : null;
    const what = typeof row.field === "string" ? `${row.field}, kept as it no longer is` : "kept as it no longer is";
    return personId === null ? { personId: null, name: `a ${change.tbl} row`, what } : { personId, name: this.personName(personId) ?? `person ${personId}`, what };
  }

  /**
   * The accounts `changes` added (by hand) that something now points at, a message, a call or a logged call an import
   * or an edit put on them since: taking one away would leave those pointing at nothing. Its counts never stop it.
   */
  accountsInUse(changes: readonly LoggedChange[]): LoggedChange[] {
    const added = changes.filter((c) => c.tbl === "import_person" && c.before === null);
    if (added.length === 0) return [];
    const children = (this.db.prepare("SELECT name FROM main.sqlite_master WHERE type = 'table'").all() as { name: string }[])
      .flatMap(({ name }) => (this.db.prepare(`PRAGMA foreign_key_list(${name})`).all() as { table: string; from: string }[])
        .filter((fk) => fk.table === "import_person" && name !== "import_person_stats").map((fk) => ({ name, column: fk.from })));
    return added.filter((c) => {
      const id = (JSON.parse(c.key) as number[])[0];
      return children.some(({ name, column }) => this.db.prepare(`SELECT 1 FROM ${name} WHERE ${column} = ? LIMIT 1`).get(id));
    });
  }

  /** The people a changed row is about. */
  peopleOf(change: LoggedChange): number[] {
    const rows = [change.before, change.after].filter((r): r is Row => r !== null);
    switch (change.tbl) {
      case "person":
        return [Number(rows[0].id)];
      case "person_tag":
      case "catch_up_person":
      case "group_unlink":
        return [Number(rows[0].person_id)];
      case "manual_call":
        return [...new Set(rows.map((r) => this.loggedCallPerson(r)).filter((id): id is number => id !== null))];
      case "import_person":
        return [...new Set(rows.map((r) => r.person_id).filter((id): id is number => typeof id === "number"))];
      default:
        return [];
    }
  }

  // --- the summary

  /**
   * Each person's before and after for what changed, from the rows and the tables as they are now (just after the
   * changeset). Tags and values renamed by the changeset show on everyone who has them.
   */
  people(changes: readonly LoggedChange[]): PersonChange[] {
    const of = (tbl: string) => changes.filter((c) => c.tbl === tbl);
    const { tagRows, tagNow, tagThen } = this.tags(changes);

    // Everyone touched, with the rows about them.
    const touched = new Set<number>();
    for (const change of changes) for (const id of this.peopleOf(change)) touched.add(id);
    const catchUpLines = this.catchUpLines(of("catch_up"), of("catch_up_person"));
    for (const id of catchUpLines.keys()) touched.add(id);
    const callLines = this.callLengthLines(of("call_length"));
    for (const id of callLines.keys()) touched.add(id);
    const mergedLines = this.mergedCallLines(of("call"));
    for (const id of mergedLines.keys()) touched.add(id);
    const loggedLines = this.manualCallLines(of("manual_call"));
    for (const id of loggedLines.keys()) touched.add(id);
    const noteLines = this.callNoteLines(of("call_note"));
    for (const id of noteLines.keys()) touched.add(id);
    const answeredLines = this.callAnsweredLines(of("call_answered"));
    for (const id of answeredLines.keys()) touched.add(id);
    const renamedTags = [...tagRows].filter(([, c]) => c.before && c.after && c.before.name !== c.after.name).map(([id]) => id);
    if (renamedTags.length > 0) {
      for (const row of this.db.prepare("SELECT person_id FROM person_tag WHERE tag_id IN (SELECT value FROM json_each(?))").all(JSON.stringify(renamedTags)) as
        { person_id: number }[]) touched.add(row.person_id);
    }

    const people: PersonChange[] = [];
    for (const id of touched) {
      const personRow = of("person").find((c) => JSON.parse(c.key)[0] === id);
      const now = this.db.prepare("SELECT name FROM person WHERE id = ?").get(id) as Row | undefined;
      const lines: FieldChange[] = [];
      if (personRow && personRow.before === null) lines.push({ what: "person", before: "", after: "added" });
      if (personRow && personRow.after === null) lines.push({ what: "person", before: "", after: "deleted" });
      if (personRow?.before && personRow.after) {
        for (const [column, what] of PERSON_COLUMNS) {
          const before = renderColumn(column, personRow.before[column]);
          const after = renderColumn(column, personRow.after[column]);
          if (before !== after) lines.push({ what, before, after });
        }
      }

      // Tags: now, and then (now without what the changeset gave, with what it took), each named as it was then and is now.
      const tagsNow = now ? (this.db.prepare("SELECT tag_id FROM person_tag WHERE person_id = ?").all(id) as { tag_id: number }[]).map((r) => r.tag_id) : [];
      const tagChanges = of("person_tag").filter((c) => JSON.parse(c.key)[0] === id);
      const tagsThen = new Set(tagsNow);
      for (const c of tagChanges) {
        const tagId = Number(JSON.parse(c.key)[1]);
        if (c.before === null) tagsThen.delete(tagId);
        if (c.after === null) tagsThen.add(tagId);
      }
      const tagList = (ids: Iterable<number>, name: typeof tagNow) =>
        [...ids].map((tagId) => name(tagId) ?? { name: `tag ${tagId}`, sort_order: Infinity })
          .sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name)).map((t) => t.name).join(", ");
      const tagsBefore = tagList(tagsThen, tagThen);
      const tagsAfter = tagList(tagsNow, tagNow);
      if (tagsBefore !== tagsAfter) lines.push({ what: "tags", before: tagsBefore, after: tagsAfter });

      // Accounts: those it gave them, and those it took.
      // An account added by hand has no before, and one an undo takes away again no after.
      const accountChanges = of("import_person").filter((c) => c.before?.person_id === id || c.after?.person_id === id);
      if (accountChanges.length > 0) {
        const accountsNow = (this.db.prepare("SELECT id FROM import_person WHERE person_id = ?").all(id) as { id: number }[]).map((r) => r.id);
        const accountsThen = new Set(accountsNow);
        const gone = new Map<number, Row>();
        for (const c of accountChanges) {
          const accountId = Number((JSON.parse(c.key) as number[])[0]);
          if (c.after?.person_id === id) accountsThen.delete(accountId);
          if (c.before?.person_id === id) accountsThen.add(accountId);
          if (c.after === null) gone.set(accountId, c.before!);
        }
        const before = this.accountList([...accountsThen], gone);
        const after = this.accountList(accountsNow);
        if (before !== after) lines.push({ what: "accounts", before, after });
      }

      // Group chats unlinked or linked again: one line each.
      for (const c of of("group_unlink").filter((c) => JSON.parse(c.key)[0] === id)) {
        const group = this.groupName(Number(JSON.parse(c.key)[1]));
        lines.push(c.after === null ? { what: "group chat", before: `unlinked from ${group}`, after: `linked through ${group}` }
          : { what: "group chat", before: `linked through ${group}`, after: `unlinked from ${group}` });
      }

      lines.push(...(catchUpLines.get(id) ?? []), ...(callLines.get(id) ?? []), ...(mergedLines.get(id) ?? []), ...(loggedLines.get(id) ?? []), ...(noteLines.get(id) ?? []), ...(answeredLines.get(id) ?? []));

      if (lines.length === 0) continue;
      const name = now ? String(now.name) : String(personRow?.before?.name ?? `person ${id}`);
      people.push({ id, name, changes: lines });
    }
    people.sort((a, b) => a.name.localeCompare(b.name) || a.id - b.id);
    return people;
  }

  /** What else the changeset changed: the tags, the order of them, people said to be different, group chats dropped or brought back, and who was taken out of one or put back. */
  lines(changes: readonly LoggedChange[]): string[] {
    const of = (tbl: string) => changes.filter((c) => c.tbl === tbl);
    const { tagRows } = this.tags(changes);
    const other: string[] = [];
    for (const c of tagRows.values()) {
      if (c.before === null) other.push(`added the tag "${c.after!.name}"`);
      else if (c.after === null) other.push(`deleted the tag "${c.before.name}"`);
      else if (c.before.name !== c.after.name) other.push(`renamed the tag "${c.before.name}" to "${c.after.name}"`);
    }
    if ([...tagRows.values()].some((c) => c.before && c.after && c.before.sort_order !== c.after.sort_order)) other.push("changed the tag order");
    for (const c of of("merge_proposal")) {
      const was = c.before?.status ?? null;
      const is = c.after?.status ?? null;
      const row = (c.after ?? c.before)!;
      const pair = `${this.keyName(String(row.left_key))} and ${this.keyName(String(row.right_key))}`;
      if (is === "rejected" && was !== "rejected") other.push(`said ${pair} are different people`);
      else if (was === "rejected" && is !== "rejected") other.push(`took back that ${pair} are different people`);
    }
    for (const c of of("conversation")) {
      other.push(`${c.after!.dropped_at === null ? "brought back" : "dropped"} ${this.groupName(Number(c.after!.id))}`);
    }
    // One line per person and group, though they were in it by two accounts.
    const members = new Set(of("conversation_member").map((c) => {
      const personId = this.accountPerson(Number(c.after!.account_id));
      const name = (personId === null ? null : this.personName(personId)) ?? `account ${c.after!.account_id}`;
      const group = this.groupName(Number(c.after!.conversation_id));
      return c.after!.removed_at === null ? `put ${name} back in ${group}` : `took ${name} out of ${group}`;
    }));
    other.push(...members);
    return other;
  }

  /** The tag rows the changeset changed, by tag, and each tag as it is now and as it was before it. */
  private tags(changes: readonly LoggedChange[]) {
    const tagRows = new Map(changes.filter((c) => c.tbl === "tag").map((c) => [Number((JSON.parse(c.key) as number[])[0]), c]));
    const tagNow = (id: number) => this.db.prepare("SELECT name, sort_order FROM tag WHERE id = ?").get(id) as { name: string; sort_order: number } | undefined;
    const tagThen = (id: number) => {
      const row = tagRows.get(id);
      return row ? (row.before ? { name: String(row.before.name), sort_order: Number(row.before.sort_order) } : undefined) : tagNow(id);
    };
    return { tagRows, tagNow, tagThen };
  }

  /**
   * For each catch-up the changeset changed, a line for everyone at it before or after: what it was for them, and
   * what it is ("2 hours, 4 Oct 2026", "2 hours, 4 Oct 2026, at 10" when they were less than fully involved), empty
   * where they were not at it.
   */
  private catchUpLines(rows: readonly LoggedChange[], people: readonly LoggedChange[]): Map<number, FieldChange[]> {
    const lines = new Map<number, FieldChange[]>();
    const keyOf = (c: LoggedChange) => (JSON.parse(c.key) as number[])[0];
    for (const id of new Set([...rows, ...people].map(keyOf))) {
      const row = rows.find((c) => keyOf(c) === id);
      const now = this.db.prepare("SELECT day, time, hours, note, others, trip_last_day, trip_end_time, trip_private_from, trip_private_to FROM catch_up WHERE id = ?").get(id) as Row | undefined;
      const then = row ? row.before : (now ?? null);
      // (SELECT *: an archive before involvement, as the migrations' tests undo on, has everyone fully at it.)
      const peopleNow = new Map((this.db.prepare("SELECT * FROM catch_up_person WHERE catch_up_id = ?").all(id) as { person_id: number; involvement?: number }[])
        .map((r) => [r.person_id, Number(r.involvement ?? INVOLVEMENT_FULL)]));
      const peopleThen = new Map(peopleNow);
      for (const c of people.filter((c) => keyOf(c) === id)) {
        const personId = (JSON.parse(c.key) as number[])[1];
        if (c.before === null) peopleThen.delete(personId);
        else peopleThen.set(personId, Number(c.before.involvement ?? INVOLVEMENT_FULL));
      }
      for (const personId of new Set([...peopleThen.keys(), ...peopleNow.keys()])) {
        const before = then && peopleThen.has(personId) ? describeCatchUp(then, peopleThen.get(personId)!) : "";
        const after = now && peopleNow.has(personId) ? describeCatchUp(now, peopleNow.get(personId)!) : "";
        if (before !== after) lines.set(personId, [...(lines.get(personId) ?? []), { what: HANGOUT.one, before, after }]);
      }
    }
    return lines;
  }

  /** For each call the changeset gave a length or took it from, a line for the person it was with: "call on 3 Mar 2026", "" to "25 min". */
  private callLengthLines(rows: readonly LoggedChange[]): Map<number, FieldChange[]> {
    const lines = new Map<number, FieldChange[]>();
    for (const change of rows) {
      const messageId = (JSON.parse(change.key) as number[])[0];
      const sentAt = (this.db.prepare("SELECT sent_at FROM message WHERE id = ?").get(messageId) as { sent_at: number } | undefined)?.sent_at;
      const length = (row: Row | null) => (row ? callDuration(Number(row.seconds)) : "");
      const line = { what: sentAt === undefined ? "call" : `call on ${catchUpWhen(dayKey(sentAt))}`, before: length(change.before), after: length(change.after) };
      for (const personId of this.callPeople(messageId)) lines.set(personId, [...(lines.get(personId) ?? []), line]);
    }
    return lines;
  }

  /**
   * For each call the changeset merged into another it was (doubleCalls.ts), or an undo brought back, a line for the
   * person it was with: "call, 3 Mar 2026, 7:00 pm", "kept twice" to "once"; and for one that took the other's length,
   * "call length, 3 Mar 2026, 7:00 pm", "" to "2 h 14 min".
   */
  private mergedCallLines(rows: readonly LoggedChange[]): Map<number, FieldChange[]> {
    const lines = new Map<number, FieldChange[]>();
    for (const { before, after } of rows) {
      const row = (before ?? after)!;
      const personId = this.accountPerson(Number(row.import_person_id));
      if (personId === null) continue;
      const when = `${catchUpWhen(dayKey(Number(row.at)))}, ${timeLabel(timeOfDay(Number(row.at)))}`;
      const length = (one: Row) => (Number(one.duration_seconds ?? 0) > 0 ? callDuration(Number(one.duration_seconds)) : "");
      const line = before && after
        ? { what: `call length, ${when}`, before: length(before), after: length(after) }
        : { what: `call, ${when}`, before: before ? "kept twice" : "once", after: before ? "once" : "kept twice" };
      if (line.before !== line.after) lines.set(personId, [...(lines.get(personId) ?? []), line]);
    }
    return lines;
  }

  /**
   * For each call the changeset logged, changed or deleted, a line for whoever it was with before and after (on an
   * account, its person as it is now): what it was for them ("25 min on FaceTime, 4 Oct 2026, 7:30 pm", "+2 others"
   * after when it had people unnamed, "at 10" after when they were less than fully involved) and what it is, empty
   * where it was not with them.
   */
  private manualCallLines(rows: readonly LoggedChange[]): Map<number, FieldChange[]> {
    const lines = new Map<number, FieldChange[]>();
    const platformOf = (row: Row) => typeof row.account_id === "number"
      ? (this.db.prepare("SELECT platform FROM import_person WHERE id = ?").get(row.account_id) as { platform: string } | undefined)?.platform ?? ""
      : String(row.app);
    const describe = (row: Row) => {
      const others = othersLabel(Number(row.others ?? 0));
      const involvement = involvementLabel(Number(row.involvement ?? INVOLVEMENT_FULL));
      return `${callDuration(Number(row.duration_seconds))} on ${callPlatformName(platformOf(row))}, ${catchUpWhen(Number(row.untimed ?? 0) === 1 && typeof row.day === "string" ? row.day : dayKey(Number(row.at)))}${Number(row.untimed ?? 0) === 1 ? "" : `, ${timeLabel(timeOfDay(Number(row.at)))}`}` +
        `${others ? `, ${others}` : ""}${involvement ? `, ${involvement}` : ""}${row.note ? `: ${String(row.note)}` : ""}`;
    };
    for (const change of rows) {
      const before = change.before && this.loggedCallPerson(change.before);
      const after = change.after && this.loggedCallPerson(change.after);
      for (const personId of new Set([before, after].filter((id): id is number => id !== null))) {
        const was = before === personId ? describe(change.before!) : "";
        const is = after === personId ? describe(change.after!) : "";
        if (was !== is) lines.set(personId, [...(lines.get(personId) ?? []), { what: "logged call", before: was, after: is }]);
      }
    }
    return lines;
  }

  /** For each imported call the changeset gave a note, changed it or took it away, a line for everyone on it: "call note, 3 Mar 2026", "" to "Talked about the move". */
  private callNoteLines(rows: readonly LoggedChange[]): Map<number, FieldChange[]> {
    const lines = new Map<number, FieldChange[]>();
    for (const change of rows) {
      const { at, people } = this.notedCall(change);
      const note = (row: Row | null) => (row ? String(row.note) : "");
      const line = { what: at === undefined ? "call note" : `call note, ${catchUpWhen(dayKey(at))}`, before: note(change.before), after: note(change.after) };
      for (const personId of people) lines.set(personId, [...(lines.get(personId) ?? []), line]);
    }
    return lines;
  }

  /**
   * For each imported call the changeset said was answered, missed or unknown, or set back, a line for everyone on it:
   * "call answered, 3 Mar 2026", "as its source says" to "missed".
   */
  private callAnsweredLines(rows: readonly LoggedChange[]): Map<number, FieldChange[]> {
    const lines = new Map<number, FieldChange[]>();
    for (const change of rows) {
      const { at, people } = this.notedCall(change);
      const answer = (row: Row | null) => (row && row.answered !== "" ? String(row.answered) : "as its source says");
      const line = { what: at === undefined ? "call answered" : `call answered, ${catchUpWhen(dayKey(at))}`, before: answer(change.before), after: answer(change.after) };
      for (const personId of people) lines.set(personId, [...(lines.get(personId) ?? []), line]);
    }
    return lines;
  }

  // --- who and what

  /** The stored call a call_copy row's id is a copy's of; undefined once it is gone. */
  private storedCall(copy: Row): Row | undefined {
    return this.db.prepare("SELECT import_person_id FROM call WHERE platform = ? AND platform_call_id = ? ORDER BY id").get(copy.platform, copy.platform_call_id) as Row | undefined;
  }

  /** The imported call a call_note or call_answered row is about: when it was, and who was on it (never the captain). */
  private notedCall(change: LoggedChange): { at: number | undefined; people: number[] } {
    const row = (change.before ?? change.after)!;
    if (row.message_id !== null) {
      const messageId = Number(row.message_id);
      const at = (this.db.prepare("SELECT sent_at FROM message WHERE id = ?").get(messageId) as { sent_at: number } | undefined)?.sent_at;
      return { at, people: this.callPeople(messageId) };
    }
    const rows = this.db
      .prepare(
        `SELECT c.at, ip.person_id FROM call c JOIN import_person ip ON ip.id = c.import_person_id JOIN person p ON p.id = ip.person_id AND p.is_self = 0
         WHERE c.platform = ? AND c.platform_call_id = ? ORDER BY c.id`,
      )
      .all(row.platform, row.platform_call_id) as { at: number; person_id: number }[];
    return { at: rows[0]?.at, people: [...new Set(rows.map((r) => r.person_id))] };
  }

  /**
   * Who a call record was with (never the captain): the people its attendees are, where the archive knows them (a group
   * chat's call the Discord call cache brought); else the person on the other side of its one-to-one chat.
   */
  private callPeople(messageId: number): number[] {
    const attendees = (this.db
      .prepare(
        `SELECT DISTINCT ip.person_id FROM call c JOIN import_person ip ON ip.id = c.import_person_id
         JOIN person p ON p.id = ip.person_id AND p.is_self = 0 WHERE c.message_id = ?`,
      )
      .all(messageId) as { person_id: number }[]).map((row) => row.person_id);
    if (attendees.length > 0) return attendees;
    return (this.db
      .prepare(
        `SELECT DISTINCT ip.person_id FROM message m JOIN conversation_member cm ON cm.conversation_id = m.conversation_id
         JOIN import_person ip ON ip.id = cm.account_id JOIN person p ON p.id = ip.person_id AND p.is_self = 0
         WHERE m.id = ? AND ip.is_self = 0`,
      )
      .all(messageId) as { person_id: number }[]).map((row) => row.person_id);
  }

  /** Accounts by number, as `platform "name"`; one no longer in the archive as `gone` has it (an account added by hand that an undo took away). */
  private accountList(ids: number[], gone: ReadonlyMap<number, Row> = new Map()): string {
    if (ids.length === 0) return "";
    const here = this.db
      .prepare("SELECT id, platform, display_name FROM import_person WHERE id IN (SELECT value FROM json_each(?))")
      .all(JSON.stringify(ids)) as { id: number; platform: string; display_name: string }[];
    return [...ids].sort((a, b) => a - b)
      .map((id) => here.find((a) => a.id === id) ?? gone.get(id))
      .filter((a): a is NonNullable<typeof a> => a !== undefined)
      .map((a) => `${a.platform} "${a.display_name}"`)
      .join(", ");
  }

  /** A proposal's side by name: person:<id> or account:<platform>:<key>. */
  private keyName(key: string): string {
    if (key.startsWith("person:")) return this.personName(Number(key.slice("person:".length))) ?? key;
    const [, platform, ...rest] = key.split(":");
    const row = this.db.prepare("SELECT display_name FROM import_person WHERE platform = ? AND key = ?").get(platform, rest.join(":")) as
      { display_name: string } | undefined;
    return row ? `${platform} "${row.display_name}"` : key;
  }

  /** A group chat as the change log names it: its number, and its title when it has one. */
  private groupName(id: number): string {
    const title = (this.db.prepare("SELECT title FROM conversation WHERE id = ?").get(id) as { title: string | null } | undefined)?.title;
    return `the group chat #${id}${title ? ` "${title}"` : ""}`;
  }

  private accountPerson(id: number): number | null {
    return (this.db.prepare("SELECT person_id FROM import_person WHERE id = ?").get(id) as { person_id: number | null } | undefined)?.person_id ?? null;
  }

  /** Who a logged call's row is with: its account's person (as the account is now), or its own. */
  private loggedCallPerson(row: Row): number | null {
    return typeof row.account_id === "number" ? this.accountPerson(row.account_id) : Number(row.person_id);
  }

  private personName(id: number): string | null {
    return (this.db.prepare("SELECT name FROM person WHERE id = ?").get(id) as { name: string } | undefined)?.name ?? null;
  }
}

function columnTitle(column: string): string {
  return PERSON_COLUMNS.find(([c]) => c === column)?.[1] ?? column.replace(/_json$/, "").replace(/_/g, " ");
}

function renderColumn(column: string, value: unknown): string {
  if (column === "aliases_json") return (JSON.parse(String(value ?? "[]")) as string[]).join(", ");
  if (column === "should_reach_out") return value === 1 ? "yes" : "no";
  return value === null || value === undefined ? "" : String(value);
}

/**
 * A catch-up row as a summary shows it: "2 hours, 4 Oct 2026: dinner at Ada's",
 * "2 hours, 4 Oct 2026, 7:30 pm" with a time, "+20 others" after the date when there were, and a trip from when it
 * began to when it ended with its private hours: "34 hours over 3 days, 4–6 Oct 2026, 6:00 pm to 2:00 pm, private
 * 12:00 am–10:00 am", and "at 10" after that when the person it is said for was less than fully involved.
 */
function describeCatchUp(row: Row, involvement: number): string {
  const note = row.note ? `: ${String(row.note)}` : "";
  const others = [othersLabel(Number(row.others ?? 0)), involvementLabel(involvement)].filter(Boolean).join(", ");
  const trip = tripOf(row);
  const time = typeof row.time === "string" ? `, ${timeLabel(row.time)}` : "";
  const ran = trip === null ? time : `${time} to ${timeLabel(trip.endTime)}, private ${timeLabel(trip.privateFrom)}–${timeLabel(trip.privateTo)}`;
  const days = trip === null ? 1 : catchUpDayCount({ day: String(row.day), trip });
  return `${catchUpTitle(Number(row.hours), days)}, ${catchUpWhen(String(row.day), trip?.lastDay ?? null)}${ran}${others ? `, ${others}` : ""}${note}`;
}

/** A catch-up row's trip when it was over several days; null for one on a single day, and in rows logged before there were any. */
function tripOf(row: Row): Trip | null {
  return typeof row.trip_last_day === "string"
    ? { lastDay: row.trip_last_day, endTime: String(row.trip_end_time), privateFrom: String(row.trip_private_from), privateTo: String(row.trip_private_to) }
    : null;
}
