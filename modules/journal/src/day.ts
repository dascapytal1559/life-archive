// The journal's day, which it files by (jobs/voice-journal/, server/agents.ts's journal_save): the archive's calendar
// day (the SDK's calendarDayOf), which closes at 06:00 the next morning while that morning's night is not in, and once
// it is at the night's sleep (src/dayCloses.ts), so a recording after midnight belongs to the evening before, and one
// at 07:04 before he went to sleep that morning does too, as rituals' days do (modules/rituals/HANDOFF.md's journal
// contract). A day filed by its tentative 06:00 that a night then moves is re-filed (server/refile.ts). The voice
// journal's clock times (its night window and its 06:00 pass, jobs/voice-journal/arrival.ts) keep DAY_STARTS_AT.

import { calendarDayOf, dayKey, timeOfDay } from "life-archive/sdk/server.ts";

/** The wall clock a day closes at while its morning's night is not in, and the voice journal's night ends. */
export const DAY_STARTS_AT = "06:00";

/** The journal day of the instant `ms`: the calendar day it is in. */
export const journalDayAt = (ms: number): string => calendarDayOf(ms);

/**
 * Why `ms` is on journalDayAt's day, said after its time ("Sent 00:39 on 2026-11-12, before 06:00, so ..."): nothing
 * when that is the date it was on and after 06:00.
 */
export function dayBasis(ms: number): string {
  const early = timeOfDay(ms) < DAY_STARTS_AT;
  if (journalDayAt(ms) === dayKey(ms)) return early ? ", after he woke that morning" : "";
  return early ? `, before ${DAY_STARTS_AT}` : ", before he went to sleep that morning";
}
