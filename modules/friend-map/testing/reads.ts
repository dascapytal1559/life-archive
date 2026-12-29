// The viewer's reads over a friend map archive a test built by hand (openArchive and the module's writer, rather than
// through a whole life archive): the calendar beside it built from friend map's rows (the calendar's rebuild), and
// everything opened read-only as the server opens it, friend map's archive as its tables read it; `close` closes what
// it opened.

import { dirname, join } from "node:path";
import type { Db } from "life-archive/sdk/server.ts";
import { CALENDAR_FILE, CalendarPush, closeReads, openCalendar, openReads, type TestReads } from "life-archive/sdk/testing.ts";
import friendMapModule from "../module.ts";
import { everyRow } from "../server/calendarPush.ts";
import { friendMapOwner } from "../server/calendarRows.ts";

export type { TestReads };

/** The reads over the archive `db` (a file's), with the calendar built beside it. */
export function friendMapReads(db: Db): TestReads {
  const file = db.location()!;
  const folder = dirname(file);
  const calendarDb = openCalendar(join(folder, CALENDAR_FILE));
  const calendar = new CalendarPush(calendarDb, new Map([["friend-map", () => everyRow(db)]]));
  calendar.rebuild();
  const reads = openReads(join(folder, CALENDAR_FILE), new Map([["friend-map", friendMapOwner(db)]]), new Map([["friend-map", { file, open: friendMapModule.database!.reads }]]));
  return {
    reads,
    calendar,
    close: () => {
      closeReads(reads);
      calendarDb.close();
    },
  };
}
