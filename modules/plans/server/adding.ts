// Events an agent adds to the owner's Google calendars, through the archive's own sign-in to them (the plans_calendars,
// plans_event_add and plans_event_remove tools, agents.ts). The captain, 6 December 2026: "drafting emails and adding
// calendar events. yes, Albert should be able to do that", through the archive's own Google connection.
//
// An event is added with the Calendar API (connectors/google-calendar/api.ts's insertEvent) to a calendar he owns or may
// change the events of, by its name or id, telling no one (no one is invited, no update is sent): its title, its times
// (a day or days for one all day; else a start and end, in the archive's time zone unless an offset is given), its
// place and his notes. Each is kept in plans.sqlite's `event_added` (which calendar, its id, its title and times, which
// agent and when), and only an event kept there can be taken back here, so nothing else on his calendars is ever
// deleted. One on a calendar the connector reads (one he owns) comes back as a plan with its next read, as any event
// does: a plan, never a thing that happened.
//
// Every event added can be taken back, even one whose answer from Google was lost: its id is chosen here before it is
// sent (api.ts's newEventId), and it is kept, not yet made, before it is sent. Asked again, Google answers that the id
// is taken (409), which says it was made the first time. Adding an event and taking it back are done one call at a
// time for each event (oneAtATime), so two calls that overlap each answer what truly happened.
//
// The archive writes only through the sign-ins it reads by: while the google-calendar connector is switched off here (a
// testing folder, a test's own), nothing is added or asked of Google, so a test or a trial never reaches his calendars.

import type { DatabaseSync } from "node:sqlite";
import { Semaphore } from "effect";
import { addDays, Effect, isDay, isoAt, TIME_ZONE, ToolRefused, UnavailableError, wallClock, type ModuleHost } from "life-archive/sdk/server.ts";
import { EVENTS, GoogleCalendarApi, newEventId, type CalendarError, type CalendarOptions, type GoogleCalendar, type NewEvent } from "../connectors/google-calendar/api.ts";
import { manifest } from "../connectors/google-calendar/manifest.ts";
import type { SignIns } from "../connectors/google-calendar/signIns.ts";

/** What adding an event needs of the running archive. */
export interface Adding {
  /** Why no event may be added from this archive now (the google-calendar connector switched off here), or null. */
  readonly closed: Effect.Effect<string | null>;
  /** The Google accounts signed in to. */
  readonly accounts: Effect.Effect<string[], { readonly message: string }>;
  /** The account `address`'s calendars as the archive is signed in to them, or null when it is not. */
  api(address: string): Effect.Effect<GoogleCalendarApi | null, { readonly message: string }>;
}

/**
 * Adding as the running archive does it: the accounts the Keychain's sign-ins name (`signIns`), each reached as Google's
 * own Calendar API (or the made-up one `options` names, in the tests), and closed while `host` says the google-calendar
 * connector is switched off.
 */
export function liveAdding(host: Pick<ModuleHost, "statuses">, signIns: SignIns, options: CalendarOptions = {}): Adding {
  // One API an account, kept while its sign-in is the same, so its access token and pace are kept with it.
  const open = new Map<string, { refreshToken: string; api: GoogleCalendarApi }>();
  return {
    closed: Effect.tryPromise(() => host.statuses()).pipe(
      Effect.map((statuses) => (statuses.find((status) => status.id === manifest.id)?.enabled ? null : `its ${manifest.id} connector is switched off here, so it reads no calendar and writes to none`)),
      Effect.catch(() => Effect.succeed("the archive is not open")),
    ),
    accounts: signIns.accounts,
    api: (address) =>
      signIns.account(address).pipe(
        Effect.map((signedIn) => {
          if (signedIn === null) return null;
          const kept = open.get(address);
          if (kept?.refreshToken === signedIn.refreshToken) return kept.api;
          const api = new GoogleCalendarApi(signedIn, options);
          open.set(address, { refreshToken: signedIn.refreshToken, api });
          return api;
        }),
      ),
  };
}

const connect = (account: string) => `npm run module -- plans connect ${account}`;

/**
 * A Calendar API error as the agent is told it: a sign-in to mend by name, else Google's status alone, and whether
 * anything may have changed (a request Google refused, or one never sent for want of an access token, changed nothing;
 * one whose answer never came, or failed on Google's side, may have).
 */
const told = (account: string, changing = true) => (error: CalendarError) =>
  error._tag === "CalendarUnauthorized"
    ? new ToolRefused({ message: `Google refused the archive's sign-in to ${account}'s calendars for this: the owner signs in again, allowing events, with \`${connect(account)}\`` })
    : changing && mayHaveChanged(error)
      ? new UnavailableError(`${error.message}: it may have been done all the same, so look at his calendar before asking again`)
      : new UnavailableError(`${error.message}: nothing was changed by it, try again later`);

/** A calendar an event may be added to, as an agent reads it. */
export interface Writable {
  account: string;
  calendar: string;
  name: string;
  primary: boolean;
  /** Whether he owns it (else he may change its events): only one he owns is read back as plans. */
  owned: boolean;
  /** Whether the account's sign-in allows adding events. */
  adds: boolean;
}

/** An account signed in to whose calendars could not be read now, and why. */
export interface Unread {
  account: string;
  why: string;
}

/** The calendars of the account `account` an event may be added to, as its sign-in reaches them. */
const calendarsOf = (adding: Adding, account: string) =>
  Effect.gen(function* () {
    const api = yield* adding.api(account).pipe(Effect.mapError((error) => new UnavailableError(error.message)));
    if (api === null) return [];
    const adds = (yield* api.scopes.pipe(Effect.mapError(told(account, false)))).includes(EVENTS);
    const listed: GoogleCalendar[] = yield* api.writable.pipe(Effect.mapError(told(account, false)));
    return listed.map((one): Writable => ({ account, calendar: one.id, name: one.summaryOverride ?? one.summary ?? one.id, primary: one.primary ?? false, owned: one.accessRole === "owner", adds }));
  });

/**
 * One entry per calendar, where two accounts reach the same one (a calendar shared with him): an account whose sign-in
 * adds events, the one that owns it first; owned when any account owns it.
 */
const oncePerCalendar = (calendars: readonly Writable[]): Writable[] => {
  const rank = (one: Writable) => (one.adds ? 2 : 0) + (one.owned ? 1 : 0);
  const kept = new Map<string, Writable>();
  const owned = new Set<string>();
  for (const one of calendars) {
    const before = kept.get(one.calendar);
    if (before === undefined || rank(one) > rank(before)) kept.set(one.calendar, one);
    if (one.owned) owned.add(one.calendar);
  }
  return [...kept.values()].map((one) => ({ ...one, owned: owned.has(one.calendar) }));
};

/** Every calendar of every account signed in to that an event may be added to, and each account whose calendars could not be read now, with why. */
export const writableCalendars = (adding: Adding) =>
  Effect.gen(function* () {
    const closed = yield* adding.closed;
    if (closed !== null) return yield* new ToolRefused({ message: `no calendar is asked of Google from this archive: ${closed}` });
    const accounts = yield* adding.accounts.pipe(Effect.mapError((error) => new UnavailableError(error.message)));
    const calendars: Writable[] = [];
    const unread: Unread[] = [];
    for (const account of accounts) {
      const read = yield* Effect.result(calendarsOf(adding, account));
      if (read._tag === "Success") calendars.push(...read.success);
      else unread.push({ account, why: read.failure.message });
    }
    return { calendars: oncePerCalendar(calendars), unread };
  });

/** An event as the tool is asked for it. */
export interface EventAsked {
  calendar: string;
  title: string;
  start: string;
  end?: string;
  place?: string;
  notes?: string;
}

/** A time the agent gives: a day (all day), a wall-clock time in the archive's zone, or an instant with its offset. */
type Given = { day: string } | { wall: string; at: number } | { instant: string; at: number };

const WALL = /^(\d{4}-\d{2}-\d{2})T([01]\d|2[0-3]):([0-5]\d)(?::00)?$/;
const INSTANT = /^(\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d)(:[0-5]\d)?(\.\d+)?(Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/;

function given(text: string): Given | null {
  const trimmed = text.trim();
  if (isDay(trimmed)) return { day: trimmed };
  const wall = WALL.exec(trimmed);
  if (wall && isDay(wall[1]!)) return { wall: `${wall[1]}T${wall[2]}:${wall[3]}:00`, at: wallClock(wall[1]!, `${wall[2]}:${wall[3]}`) };
  const instant = INSTANT.exec(trimmed);
  if (instant && isDay(trimmed.slice(0, 10)) && !Number.isNaN(Date.parse(trimmed))) return { instant: `${instant[1]}${instant[2] ?? ":00"}${instant[3] ?? ""}${instant[4]}`, at: Date.parse(trimmed) };
  return null;
}

const googleTime = (time: Exclude<Given, { day: string }>) => ("wall" in time ? { dateTime: time.wall, timeZone: TIME_ZONE } : { dateTime: time.instant });

/** The calendar `named` names among `calendars`, by its id or its name in any case; else why not, which may be among the accounts `unread`. */
function calendarNamed(calendars: readonly Writable[], unread: readonly Unread[], named: string): Writable | ToolRefused | UnavailableError {
  const wanted = named.trim().toLowerCase();
  const byId = calendars.filter((one) => one.calendar.toLowerCase() === wanted);
  const found = byId.length > 0 ? byId : calendars.filter((one) => one.name.trim().toLowerCase() === wanted);
  const listed = calendars.map((one) => `${JSON.stringify(one.name)} (${one.account}${one.name === one.calendar ? "" : `, id ${one.calendar}`})`).join(", ");
  if (found.length === 1) return found[0]!;
  if (found.length > 1) return new ToolRefused({ message: `${JSON.stringify(named)} names ${found.length} calendars: give one's id. They are: ${listed}` });
  if (unread.length > 0) return new UnavailableError(`no calendar the archive could read now is ${JSON.stringify(named)}, and it may be one of ${unread.map((one) => `${one.account}'s, which could not be read (${one.why})`).join("; ")}`);
  return new ToolRefused({ message: calendars.length === 0 ? "the archive is signed in to no calendar an event can be added to" : `no calendar of his is ${JSON.stringify(named)}; those an event can be added to are: ${listed}` });
}

/** Adds the event `asked` for agent `agent` at `now`: what was added, with its page and its undo. */
export const addEvent = (db: DatabaseSync, adding: Adding, asked: EventAsked, agent: string, now: number) =>
  Effect.gen(function* () {
    const title = asked.title.replace(/\s+/g, " ").trim();
    if (title === "") return yield* new ToolRefused({ message: "title is what the event is: give it" });
    const start = given(asked.start);
    if (start === null) return yield* new ToolRefused({ message: "start is a day (YYYY-MM-DD, for one all day) or a time (YYYY-MM-DDTHH:MM, his time zone's, or with its offset)" });
    const id = newEventId();
    let event: NewEvent;
    let span: { startAt: number; endAt: number; allDay: boolean; said: { start: string; end: string } };
    if ("day" in start) {
      const last = asked.end === undefined ? start.day : asked.end.trim();
      if (!isDay(last)) return yield* new ToolRefused({ message: "an all-day event's end is its last day, YYYY-MM-DD" });
      if (last < start.day) return yield* new ToolRefused({ message: `its last day (${last}) is before its first (${start.day})` });
      event = { id, summary: title, start: { date: start.day }, end: { date: addDays(last, 1) } };
      span = { startAt: wallClock(start.day, "00:00"), endAt: wallClock(addDays(last, 1), "00:00"), allDay: true, said: { start: start.day, end: last } };
    } else {
      if (asked.end === undefined) return yield* new ToolRefused({ message: "an event with a start time needs its end (a time, as its start is)" });
      const end = given(asked.end);
      if (end === null || "day" in end) return yield* new ToolRefused({ message: "end is a time, YYYY-MM-DDTHH:MM (his time zone's) or with its offset, as its start is" });
      if (end.at <= start.at) return yield* new ToolRefused({ message: "end is after start" });
      event = { id, summary: title, start: googleTime(start), end: googleTime(end) };
      span = { startAt: start.at, endAt: end.at, allDay: false, said: { start: isoAt(start.at), end: isoAt(end.at) } };
    }
    const place = asked.place?.trim();
    const notes = asked.notes?.trim();
    if (place) event.location = place;
    if (notes) event.description = notes;

    const { calendars, unread } = yield* writableCalendars(adding);
    const calendar = calendarNamed(calendars, unread, asked.calendar);
    if (calendar instanceof ToolRefused || calendar instanceof UnavailableError) return yield* calendar;
    if (!calendar.adds) return yield* new ToolRefused({ message: `the archive was signed in to ${calendar.account}'s calendars to read them alone, so no event can be added: the owner signs in again, allowing events, with \`${connect(calendar.account)}\`` });
    const api = yield* adding.api(calendar.account).pipe(Effect.mapError((error) => new UnavailableError(error.message)));
    if (api === null) return yield* new ToolRefused({ message: `the archive is not signed in to ${calendar.account}` });
    const { number, made } = yield* oneAtATime(db, id, sendKept(db, api, calendar, event, span, agent, now));
    return {
      event: number,
      calendar: calendar.name,
      account: calendar.account,
      title,
      ...(span.allDay ? { allDay: true, firstDay: span.said.start, lastDay: span.said.end } : { start: span.said.start, end: span.said.end }),
      ...(place ? { place } : {}),
      ...(notes ? { notes: true } : {}),
      invited: "no one",
      link: made.link,
      next: calendar.owned
        ? "On his Google calendar now; the archive reads it back as a plan within 15 minutes, a plan and never a thing that happened."
        : "On his Google calendar now; it is a calendar he does not own, which the archive does not read as plans.",
      undo: `plans_event_remove with event ${number}`,
    };
  });

/**
 * Sends `event` to `calendar`, kept first as not yet made: its number and its page once Google says it was made. One
 * Google refused, or never asked for want of an access token, is forgotten, nothing having been made; one whose answer
 * was lost stays kept, not made, so it can be taken back, and the agent is told its number.
 */
const sendKept = (db: DatabaseSync, api: GoogleCalendarApi, calendar: Writable, event: NewEvent, span: { startAt: number; endAt: number; allDay: boolean }, agent: string, now: number) =>
  Effect.gen(function* () {
    const number = Number(
      db.prepare("INSERT INTO event_added (account, calendar, google_id, title, start_at, end_at, all_day, added_by, added_at, made) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0)")
        .run(calendar.account, calendar.calendar, event.id, event.summary, span.startAt, span.endAt, span.allDay ? 1 : 0, agent, now).lastInsertRowid,
    );
    const made = yield* api.insertEvent(calendar.calendar, event).pipe(
      Effect.tapError((error) => Effect.sync(() => {
        if (!mayHaveChanged(error)) db.prepare("DELETE FROM event_added WHERE id = ?").run(number);
      })),
      Effect.mapError((error) =>
        mayHaveChanged(error)
          ? new UnavailableError(`${error.message}: it may have been added all the same, so it is kept as event ${number}; plans_event_remove with event ${number} takes it back if it was, so look at his calendar before asking again`)
          : told(calendar.account)(error),
      ),
    );
    db.prepare("UPDATE event_added SET made = 1 WHERE id = ?").run(number);
    return { number, made };
  });

/** Whether a Calendar API error leaves a change asked for perhaps done: an asking of it whose answer never came or that Google failed. */
const mayHaveChanged = (error: CalendarError) => error._tag === "CalendarFailed" && error.mayHaveDone === true;

/** Takes back event `id`, one the archive added, for agent `agent` at `now`: whether it was still there to take back. */
export const removeEvent = (db: DatabaseSync, adding: Adding, id: number, agent: string, now: number) =>
  Effect.gen(function* () {
    const found = db.prepare("SELECT google_id FROM event_added WHERE id = ?").get(id) as { google_id: string } | undefined;
    if (!found) return yield* notAdded(id);
    // Read again once no other call is adding or taking back this event, so each answers what it found.
    return yield* oneAtATime(db, found.google_id, takeBack(db, adding, id, agent, now));
  });

/** removeEvent's taking back, while no other call adds or takes back the event. */
const takeBack = (db: DatabaseSync, adding: Adding, id: number, agent: string, now: number) =>
  Effect.gen(function* () {
    const row = db.prepare("SELECT account, calendar, google_id, title, made, removed FROM event_added WHERE id = ?").get(id) as { account: string; calendar: string; google_id: string; title: string; made: number; removed: string | null } | undefined;
    if (!row) return yield* notAdded(id);
    if (row.removed !== null) return removedBefore(id, row.title, row.removed);
    const closed = yield* adding.closed;
    if (closed !== null) return yield* new ToolRefused({ message: `no event is taken back from this archive: ${closed}` });
    const api = yield* adding.api(row.account).pipe(Effect.mapError((error) => new UnavailableError(error.message)));
    if (api === null) return yield* new ToolRefused({ message: `the archive is not signed in to ${row.account} any more` });
    const gone = yield* api.deleteEvent(row.calendar, row.google_id).pipe(
      Effect.as(false),
      Effect.catchTag("CalendarGone", () => Effect.succeed(true)),
      Effect.mapError(told(row.account)),
    );
    if (!gone) {
      db.prepare("UPDATE event_added SET removed = 'taken-back', removed_by = ?, removed_at = ? WHERE id = ? AND removed IS NOT 'taken-back'").run(agent, now, id);
      return { event: id, title: row.title, removed: true };
    }
    if (db.prepare("UPDATE event_added SET removed = 'not-there', removed_by = ?, removed_at = ? WHERE id = ? AND removed IS NULL").run(agent, now, id).changes === 0) {
      const { removed } = db.prepare("SELECT removed FROM event_added WHERE id = ?").get(id) as { removed: string };
      return removedBefore(id, row.title, removed);
    }
    return row.made ? removedBefore(id, row.title, "not-there") : { event: id, title: row.title, removed: false, why: "it is not on his calendar: its adding never reached Google, or he deleted it himself" };
  });

const notAdded = (id: number) => new ToolRefused({ message: `there is no event ${id} the archive added: only those plans_event_add added are taken back here` });

/** One lock an event (by its id at Google) a database: adding it and taking it back are done one call at a time. */
const locks = new WeakMap<DatabaseSync, Map<string, Semaphore.Semaphore>>();

/** Runs `effect` while no other call adds or takes back event `googleId` of `db`. */
function oneAtATime<A, E, R>(db: DatabaseSync, googleId: string, effect: Effect.Effect<A, E, R>): Effect.Effect<A, E, R> {
  let held = locks.get(db);
  if (!held) locks.set(db, (held = new Map()));
  let lock = held.get(googleId);
  if (!lock) held.set(googleId, (lock = Semaphore.makeUnsafe(1)));
  return Semaphore.withPermit(lock)(effect);
}

const removedBefore = (id: number, title: string, removed: string) => ({
  event: id,
  title,
  removed: false,
  why: removed === "taken-back" ? "it was taken back before" : "it is no longer on his calendar: he deleted it himself",
});
