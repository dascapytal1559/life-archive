// The logbook's command (module.ts's `commands`), `npm run archive -- logbook-kept-aside [--apply]`: the entries a
// Delete on the Events page kept aside before erasing came (18 November 2026, about sixteen hours of it), each still
// holding what it was, his note and its edits, out of every read but the record of edits, whose Undo still puts it
// back. They were deleted under that promise, so nothing erases them by itself: the command lists them by what may be
// said of them (number, day, time, and when deleted; never a word of them), and with --apply, on the owner's word,
// erases each through the same erase as Delete (writes.ts: a trace kept, its words and edits overwritten, and the
// calendar's forget, which blanks the core's record of it). No backup is taken first: one would keep the words the
// command is asked to erase.

import { dayKey, timeOfDay } from "life-archive/sdk/server.ts";
import type { KeptAside, Logbook } from "./logbook.ts";
import type { LogbookWrites } from "./writes.ts";

export const KEPT_ASIDE_COMMAND = "logbook-kept-aside";

export const KEPT_ASIDE_HELP = `  ${KEPT_ASIDE_COMMAND} [--apply]          the logbook's entries a Delete on the Events page kept aside before erasing came
                                        (18 November 2026), with their words and edits: how many, and each one's
                                        number, day and when it was deleted, never a word of it; --apply erases each
                                        for good, as Delete does now (a trace kept that it was)`;

/** One kept-aside entry in a line: its number, its day and time, and when it was deleted. */
const line = (entry: KeptAside): string =>
  `  entry ${entry.id}, of ${entry.day}${entry.time === null ? "" : ` ${entry.time}`}, deleted ${dayKey(entry.deletedAt)} ${timeOfDay(entry.deletedAt)}`;

const many = (n: number): string => (n === 1 ? "1 entry" : `${n} entries`);

/** `logbook-kept-aside`: lists the entries kept aside, or with `apply` erases them; each line through `print`. */
export function keptAsideCommand(logbook: Logbook, writes: LogbookWrites, { apply }: { apply: boolean }, now: number, print: (line: string) => void = console.log): void {
  const kept = logbook.keptAside();
  if (kept.length === 0) {
    print("No logbook entry deleted on the Events page before erasing came is kept aside: nothing to erase.");
    return;
  }
  if (!apply) {
    print(`${many(kept.length)} deleted on the Events page before erasing came (18 November 2026) ${kept.length === 1 ? "is" : "are"} still kept aside, with ${kept.length === 1 ? "its" : "their"} words and edits; the record of edits' Undo still puts each back:`);
    for (const entry of kept) print(line(entry));
    print(`npm run archive -- ${KEPT_ASIDE_COMMAND} --apply erases ${kept.length === 1 ? "it" : "them"} for good, as Delete on the Events page does.`);
    return;
  }
  const erased = kept.filter((entry) => writes.erase(entry.id, now, { keptAside: true }) !== null);
  print(`Erased ${many(erased.length)} kept aside for good (${erased.map((entry) => entry.id).join(", ")}): a trace kept that each was, nothing of what it said.`);
}
