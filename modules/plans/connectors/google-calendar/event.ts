// An event as Google Calendar gives it (api.ts's EVENT_FIELDS), read into the module's own (../../events.ts): a plan,
// or that it is no longer one. Only events that are plans of his are kept: a default event or one Gmail made from an
// email (a booking); a working location, focus time, out of office or a contact's birthday is no plan, and is said gone
// (nothing, when it was never kept). A cancelled one, or one of a repeating event's days cancelled, is gone.

import { wallClock } from "life-archive/sdk/server.ts";
import type { Answer, PlansEvent } from "../../events.ts";
import type { GoogleEvent, GoogleTime } from "./api.ts";

/** The kinds of Google event that are plans: Google's own default, and those Gmail makes from an email. */
const PLAN_TYPES = new Set([undefined, "default", "fromGmail"]);

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** An instant of a time Google gives, ms; for an all-day one its day's start in the archive's zone. Null when it cannot be read. */
function instantOf(time: GoogleTime | undefined): number | null {
  if (time?.dateTime) {
    const at = Date.parse(time.dateTime);
    return Number.isFinite(at) ? at : null;
  }
  return time?.date && DAY.test(time.date) ? wallClock(time.date, "00:00") : null;
}

/** His answer: his own event when no one else is on it or he made it; else what he said. */
function answerOf(event: GoogleEvent): Answer {
  const attendees = event.attendees ?? [];
  const self = attendees.find((attendee) => attendee.self);
  if (attendees.length === 0 || !self || self.organizer || event.organizer?.self) return "own";
  if (self.responseStatus === "accepted" || self.responseStatus === "tentative" || self.responseStatus === "declined") return self.responseStatus;
  return "not-answered";
}

/** Event `event` of calendar `calendar` in `account`, as the module keeps it: a plan, or gone; null for one that cannot be read (no times). */
export function planEvent(event: GoogleEvent, account: string, calendar: string): PlansEvent | null {
  const gone: PlansEvent = { kind: "plans-gone", account, calendar, id: event.id };
  if (event.status === "cancelled" || !PLAN_TYPES.has(event.eventType)) return gone;
  const start = instantOf(event.start);
  const end = instantOf(event.end);
  if (start === null || end === null || end < start) return null;
  const allDay = event.start?.date && event.end?.date && !event.start.dateTime ? { startDay: event.start.date, endDay: event.end.date } : null;
  if (allDay && allDay.startDay >= allDay.endDay) return null;
  const updated = Date.parse(event.updated ?? "");
  return {
    kind: "plans-event",
    account,
    calendar,
    id: event.id,
    status: event.status === "tentative" ? "tentative" : "confirmed",
    title: (event.summary ?? "").trim(),
    location: (event.location ?? "").trim(),
    start,
    end,
    allDay,
    answer: answerOf(event),
    others: (event.attendees ?? []).filter((attendee) => !attendee.self && !attendee.resource).length,
    recurring: event.recurringEventId !== undefined,
    fromGmail: event.eventType === "fromGmail",
    free: event.transparency === "transparent",
    updated: Number.isFinite(updated) ? updated : 0,
  };
}
