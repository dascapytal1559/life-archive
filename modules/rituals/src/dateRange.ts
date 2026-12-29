// The `from` and `to` of a read over a date range, checked once for every read that takes them.
import { Effect } from "effect";
import { reject } from "./errors.ts";
import { dateToDays } from "./instants.ts";
import { date, type Row } from "./records.ts";

/** The range reads' other fields, by op: what a read of `from` and `to` takes besides them (src/help.ts's reads). */
const RANGE_OPTIONS: Record<string, ReadonlyArray<string>> = {
  rituals: [],
  ritual_status: ["as_of"],
  attachment_days: ["ritual"],
  workouts: ["type", "group_by"],
  habit_events: ["habit"],
  weekly_target_entries: ["target_id"],
};

/**
 * The `from` and `to` of a range read. A refusal for a missing field names it, names any field the read does not take
 * (`date`, say) and gives the shape, so a caller corrects it in one step; a field that is not a calendar date names itself.
 */
export const dateRange = (req: Row) =>
  Effect.gen(function* () {
    const missing = ["from", "to"].filter((field) => req[field] === undefined);
    if (missing.length > 0) {
      const op = String(req.op);
      const taken = ["op", "from", "to", ...(RANGE_OPTIONS[op] ?? [])];
      const unknown = Object.keys(req).filter((field) => !taken.includes(field));
      return yield* Effect.fail(
        reject(
          `${op} needs from and to, each a calendar date: {"op":"${op}","from":"YYYY-MM-DD","to":"YYYY-MM-DD"}` +
            `; missing ${missing.join(", ")}` +
            (unknown.length > 0 ? `; no field ${unknown.join(", ")}` : ""),
        ),
      );
    }
    const start = yield* date(req.from, "from");
    const end = yield* date(req.to, "to");
    if (start > end || dateToDays(end) - dateToDays(start) > 3660) {
      return yield* Effect.fail(reject("Invalid or excessive date range"));
    }
    return [start, end] as const;
  });
