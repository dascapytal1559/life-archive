// The viewer's reads (server/viewer/tab.ts's Reads) over a calendar a test builds by hand rather than through Archive:
// built in the test's folder from the rows it gives by module (server/calendar/push.ts's rebuild), then opened
// read-only as the server opens it (server/viewer/connection.ts); `close` closes the reads and the calendar. A module's
// tests read through sdk/testing.ts's testingLifeArchive instead, its database among the reads.

import { join } from "node:path";
import { CALENDAR_FILE, openCalendar, type CalendarDb } from "../calendar/db.ts";
import type { Owners } from "../calendar/owners.ts";
import { CalendarPush } from "../calendar/push.ts";
import type { CalendarRow } from "../calendar/rows.ts";
import { closeReads, openReads } from "../viewer/connection.ts";
import type { Reads } from "../viewer/tab.ts";

export interface TestReads {
  reads: Reads;
  /** The calendar's pushes, for a test that pushes by hand. */
  calendar: CalendarPush;
  close: () => void;
}

/** The reads over a calendar in the folder `folder`, built from `modules`' rows (by module id), their owners `owners`. */
export function testReads(folder: string, modules: ReadonlyMap<string, () => CalendarRow[]> = new Map(), owners: Owners = new Map()): TestReads {
  const calendarFile = join(folder, CALENDAR_FILE);
  const calendarDb: CalendarDb = openCalendar(calendarFile);
  const calendar = new CalendarPush(calendarDb, modules);
  calendar.rebuild();
  const reads = openReads(calendarFile, owners);
  return {
    reads,
    calendar,
    close: () => {
      closeReads(reads);
      calendarDb.close();
    },
  };
}
