// The Google Calendar API (https://developers.google.com/workspace/calendar/api/v3/reference), as the owner's own
// OAuth client: only the requests the archive makes. The connector reads, with the read-only scope; an agent adds an
// event and takes back one the archive added, with the events scope (../../server/adding.ts), never inviting anyone.
//
//   GET    /calendar/v3/calendars/primary            the account's own calendar, whose id is the account's address
//   GET    /calendar/v3/users/me/calendarList        the calendars on the account's list: those he owns, or those he
//                                                    may add events to
//   GET    /calendar/v3/calendars/{id}/events        a calendar's events, a page at a time, each day of a repeating
//                                                    event on its own (singleEvents), deleted ones too (so a
//                                                    cancellation is seen); with the sync token of the last full read,
//                                                    only what changed since, and 410 once Google no longer takes that
//                                                    token
//   POST   /calendar/v3/calendars/{id}/events        a new event by an id the archive chose, telling no one
//                                                    (sendUpdates=none); 409 when an event has that id, made already
//   GET    /calendar/v3/calendars/{id}/events/{id}   that event's page, when it was made already
//   DELETE /calendar/v3/calendars/{id}/events/{id}   an event taken back for good, telling no one; 404 or 410 once it is
//                                                    not there
//
// An event is asked for with the fields the archive keeps alone (EVENT_FIELDS): never its description, its
// attachments, or who else is on it, only whether each one on it is him, a room, and his answer. Requests are spaced
// (Pace); a limit reached or Google failing is asked again, later each time. Errors say Google's status and its reason
// word alone, never what it answered.

import { Clock, Data, Duration, Effect, Schedule } from "effect";
import type { SignedIn } from "./signIns.ts";

/** Where the Calendar API answers, and where a refresh token is exchanged. */
export const CALENDAR_API = "https://www.googleapis.com";
export const TOKEN_URL = "https://oauth2.googleapis.com/token";
/** Reading his calendars and their events: what the connector needs, and what a sign-in must grant. */
export const READ_ONLY = "https://www.googleapis.com/auth/calendar.readonly";
/** Adding, changing and deleting events on the calendars he may write to: what adding an event needs. */
export const EVENTS = "https://www.googleapis.com/auth/calendar.events";
/** The scopes a sign-in asks for. */
export const SCOPES = [READ_ONLY, EVENTS] as const;

const REQUEST_TIMEOUT_MS = 120_000;
/** The most requests a minute, well under Google's per-user limit. */
export const REQUESTS_PER_MINUTE = 300;
/** The most events Google gives in one page. */
const PAGE = 2500;
/** How long the first asking again waits: each one after it waits twice as long as the one before. */
const RETRY_FIRST_MS = 2000;

/** The fields of an event the archive asks for: what it keeps, and nothing more. */
export const EVENT_FIELDS =
  "items(id,status,summary,location,start,end,recurringEventId,attendees(self,resource,organizer,responseStatus),organizer(self),transparency,eventType,updated),nextPageToken,nextSyncToken";

/** Google no longer takes the sign-in: the owner signs in again. */
export class CalendarUnauthorized extends Data.TaggedError("CalendarUnauthorized")<{ readonly message: string }> {}
/** A sync token Google no longer takes (410), or a calendar no longer there (404): read it whole again, or let it go. */
export class CalendarGone extends Data.TaggedError("CalendarGone")<{ readonly message: string; readonly status: number }> {}
/**
 * Anything else that went wrong asking Google; `mayHaveDone` when a change was asked and one asking of it may have been done (its answer lost, or Google failing),
 * whatever the last asking answered.
 */
export class CalendarFailed extends Data.TaggedError("CalendarFailed")<{ readonly message: string; readonly again: boolean; readonly status?: number; readonly mayHaveDone?: true }> {}

export type CalendarError = CalendarUnauthorized | CalendarGone | CalendarFailed;

/** A time as Google gives an event's start or end: a day for an all-day event, else an instant. */
export interface GoogleTime {
  date?: string;
  dateTime?: string;
  timeZone?: string;
}

/** An event as Google gives it, with EVENT_FIELDS alone. */
export interface GoogleEvent {
  id: string;
  status?: string;
  summary?: string;
  location?: string;
  start?: GoogleTime;
  end?: GoogleTime;
  recurringEventId?: string;
  attendees?: Array<{ self?: boolean; resource?: boolean; organizer?: boolean; responseStatus?: string }>;
  organizer?: { self?: boolean };
  transparency?: string;
  eventType?: string;
  updated?: string;
}

/** A calendar on the account's list. */
export interface GoogleCalendar {
  id: string;
  summary?: string;
  summaryOverride?: string;
  primary?: boolean;
  accessRole?: string;
  deleted?: boolean;
}

/** Spaces the requests: each waits for those before it. */
class Pace {
  private readonly every: number;
  private next = 0;

  constructor(perMinute: number) {
    this.every = 60_000 / perMinute;
  }

  readonly take: Effect.Effect<void> = Effect.suspend(() =>
    Effect.gen({ self: this }, function* () {
      const now = yield* Clock.currentTimeMillis;
      const wait = Math.max(0, this.next - now);
      this.next = Math.max(now, this.next) + this.every;
      if (wait > 0) yield* Effect.sleep(Duration.millis(wait));
    }),
  );
}

/** Google's word for why, when it is one word and nothing else: never a sentence, which could quote what was asked. */
async function reasonOf(res: Response): Promise<string | null> {
  const body = (await res.json().catch(() => null)) as { error?: unknown } | null;
  const error = body?.error;
  const word = typeof error === "string" ? error : ((error as { errors?: Array<{ reason?: unknown }> } | undefined)?.errors?.[0]?.reason ?? (error as { status?: unknown } | undefined)?.status);
  return typeof word === "string" && /^[A-Za-z_]{1,60}$/.test(word) ? word : null;
}

const asked = (url: string, init: RequestInit, what: string): Effect.Effect<Response, CalendarFailed> =>
  Effect.tryPromise({
    try: (signal) => fetch(url, { ...init, redirect: "error", signal: AbortSignal.any([signal, AbortSignal.timeout(REQUEST_TIMEOUT_MS)]) }),
    catch: () => new CalendarFailed({ message: `could not reach Google for ${what}`, again: true }),
  });

/**
 * Asked again five times, when that may help: `firstMs` after it first failed, then twice as long each time (after 2,
 * 4, 8, 16 and 32 seconds, with RETRY_FIRST_MS).
 */
const persistently = (firstMs: number) => <A>(request: Effect.Effect<A, CalendarError>): Effect.Effect<A, CalendarError> =>
  Effect.retry(request, { schedule: Schedule.exponential(Duration.millis(firstMs)), times: 5, while: (error) => error._tag === "CalendarFailed" && error.again });

/** The scopes Google says it granted, its space-separated `scope`. */
export const scopesOf = (scope: unknown): string[] => (typeof scope === "string" ? scope.split(/\s+/).filter(Boolean) : []);

/** A new access token for the sign-in, how long it lasts, and the scopes it was granted; asked again from `retryFirstMs` after a failure (persistently). */
export const accessToken = (tokenUrl: string, { client, refreshToken }: SignedIn, retryFirstMs = RETRY_FIRST_MS): Effect.Effect<{ token: string; forMs: number; scopes: string[] }, CalendarError> =>
  Effect.gen(function* () {
    const body = new URLSearchParams({ client_id: client.id, client_secret: client.secret, refresh_token: refreshToken, grant_type: "refresh_token" });
    const res = yield* asked(tokenUrl, { method: "POST", body }, "a new access token");
    if (!res.ok) {
      const reason = yield* Effect.promise(() => reasonOf(res));
      if (reason === "invalid_grant" || reason === "invalid_client" || reason === "unauthorized_client" || reason === "deleted_client") return yield* new CalendarUnauthorized({ message: `Google no longer takes the sign-in (${reason})` });
      return yield* new CalendarFailed({ message: `Google answered ${res.status}${reason ? ` (${reason})` : ""} for a new access token`, again: res.status === 429 || res.status >= 500, status: res.status });
    }
    const answer = yield* Effect.tryPromise({ try: () => res.json() as Promise<{ access_token?: unknown; expires_in?: unknown; scope?: unknown }>, catch: () => new CalendarFailed({ message: "Google's new access token could not be read", again: true }) });
    if (typeof answer.access_token !== "string") return yield* new CalendarFailed({ message: "Google's answer holds no access token", again: false });
    return { token: answer.access_token, forMs: (typeof answer.expires_in === "number" ? answer.expires_in : 3600) * 1000, scopes: scopesOf(answer.scope) };
  }).pipe(persistently(retryFirstMs));

export interface CalendarOptions {
  /** Google's endpoints (made-up ones in the tests). */
  base?: string;
  tokenUrl?: string;
  requestsPerMinute?: number;
  /**
   * How long the first asking again waits, in milliseconds, each one after it twice as long (RETRY_FIRST_MS unless a
   * test's: a test of what an asking again finds does not wait out those two seconds).
   */
  retryFirstMs?: number;
}

/** One account's calendars, read as `signedIn`. Its access token is held in memory alone, for the hour each lasts. */
export class GoogleCalendarApi {
  private readonly signedIn: SignedIn;
  private readonly base: string;
  private readonly tokenUrl: string;
  private readonly pace: Pace;
  private readonly retryFirstMs: number;
  private held: { token: string; until: number; scopes: string[] } | null = null;

  constructor(signedIn: SignedIn, { base = CALENDAR_API, tokenUrl = TOKEN_URL, requestsPerMinute = REQUESTS_PER_MINUTE, retryFirstMs = RETRY_FIRST_MS }: CalendarOptions = {}) {
    this.signedIn = signedIn;
    this.base = base;
    this.tokenUrl = tokenUrl;
    this.pace = new Pace(requestsPerMinute);
    this.retryFirstMs = retryFirstMs;
  }

  private token(): Effect.Effect<{ token: string; scopes: string[] }, CalendarError> {
    return Effect.gen({ self: this }, function* () {
      const now = yield* Clock.currentTimeMillis;
      if (!this.held || this.held.until < now) {
        const { token, forMs, scopes } = yield* accessToken(this.tokenUrl, this.signedIn, this.retryFirstMs);
        // A minute early, so one is never used as it runs out.
        this.held = { token, until: now + forMs - 60_000, scopes };
      }
      return this.held;
    });
  }

  /** The scopes the sign-in holds, as Google said with its latest access token. */
  readonly scopes: Effect.Effect<string[], CalendarError> = Effect.suspend(() => this.token().pipe(Effect.map(({ scopes }) => scopes)));

  private get<T>(path: string, query: Record<string, string>, what: string): Effect.Effect<T, CalendarError> {
    return this.request<T>("GET", path, query, null, what);
  }

  /** One request, answered as JSON (null for an answer with none, a deletion's, or for a change an earlier asking made); retried when that may help. */
  private request<T>(method: "GET" | "POST" | "DELETE", path: string, query: Record<string, string>, body: unknown, what: string): Effect.Effect<T, CalendarError> {
    const url = new URL(`/calendar/v3/${path}`, this.base);
    url.search = new URLSearchParams(query).toString();
    const once = (retoken: boolean, mayHaveDone: () => void = () => {}): Effect.Effect<T, CalendarError> =>
      Effect.gen({ self: this }, function* () {
        const { token } = yield* this.token();
        yield* this.pace.take;
        const headers = { Authorization: `Bearer ${token}`, Accept: "application/json", ...(body === null ? {} : { "Content-Type": "application/json" }) };
        const reply: { value: T } | { retoken: true } = yield* Effect.gen(function* () {
          const res = yield* asked(url.toString(), { method, headers, ...(body === null ? {} : { body: JSON.stringify(body) }) }, what);
          if (res.status === 204) return { value: null as T };
          if (res.ok) return { value: yield* Effect.tryPromise({ try: () => res.json() as Promise<T>, catch: () => new CalendarFailed({ message: `Google's answer for ${what} could not be read`, again: true }) }) };
          const reason = yield* Effect.promise(() => reasonOf(res));
          if (res.status === 401 && retoken) return { retoken: true as const };
          if (res.status === 401 || reason === "insufficientPermissions") return yield* new CalendarUnauthorized({ message: `Google refused the sign-in (${res.status}) for ${what}` });
          if (res.status === 404 || res.status === 410) return yield* new CalendarGone({ message: `Google has no ${what} (${res.status})`, status: res.status });
          const limited = res.status === 429 || (res.status === 403 && /rateLimitExceeded/i.test(reason ?? ""));
          return yield* new CalendarFailed({ message: `Google answered ${res.status}${reason ? ` (${reason})` : ""} for ${what}`, again: limited || res.status >= 500, status: res.status });
        }).pipe(Effect.tapError((error) => Effect.sync(() => {
          if (error._tag === "CalendarFailed" && (error.status === undefined || error.status >= 500)) mayHaveDone();
        })));
        if ("value" in reply) return reply.value;
        this.held = null;
        return yield* once(false, mayHaveDone);
      });
    if (method === "GET") return once(true).pipe(persistently(this.retryFirstMs));
    // A new event carries the id the archive chose for it, and a deletion names its event, so either is asked again
    // after one whose answer was lost, or that failed on Google's side; and that one may have done it: a new event's id
    // then taken (409), or the event deleted already gone, is done, answered null. Failing at last after such an asking,
    // it fails as maybe done, whatever the last one answered.
    const doneBefore = (error: CalendarError) => (method === "POST" ? error._tag === "CalendarFailed" && error.status === 409 : error._tag === "CalendarGone");
    return Effect.suspend(() => {
      let mayHaveDone = false;
      const attempt = Effect.suspend(() => {
        const after = mayHaveDone;
        return once(true, () => { mayHaveDone = true; }).pipe(
          Effect.catchIf(doneBefore, (error) => (after ? Effect.succeed(null as T) : Effect.fail(error))),
        );
      });
      return attempt.pipe(
        persistently(this.retryFirstMs),
        Effect.mapError((error) => (mayHaveDone ? new CalendarFailed({ message: error.message, again: false, mayHaveDone: true }) : error)),
      );
    });
  }

  /** The account's own calendar: its id is the account's address. */
  readonly primary = Effect.suspend(() => this.get<{ id: string; summary?: string }>("calendars/primary", { fields: "id,summary" }, "the account's own calendar"));

  /** The calendars he owns on the account's list, the primary first. */
  readonly owned: Effect.Effect<GoogleCalendar[], CalendarError> = Effect.suspend(() =>
    Effect.gen({ self: this }, function* () {
      const calendars: GoogleCalendar[] = [];
      let pageToken: string | null = null;
      do {
        const page: { items?: GoogleCalendar[]; nextPageToken?: string } = yield* this.get<{ items?: GoogleCalendar[]; nextPageToken?: string }>(
          "users/me/calendarList",
          { minAccessRole: "owner", showHidden: "true", fields: "items(id,summary,summaryOverride,primary,accessRole,deleted),nextPageToken", ...(pageToken ? { pageToken } : {}) },
          "the list of calendars",
        );
        calendars.push(...(page.items ?? []).filter((calendar) => !calendar.deleted));
        pageToken = page.nextPageToken ?? null;
      } while (pageToken);
      return calendars.sort((a, b) => Number(b.primary ?? false) - Number(a.primary ?? false) || a.id.localeCompare(b.id));
    }),
  );

  /**
   * A page of calendar `calendar`'s events: from the top, or from `pageToken`, or only what changed since `syncToken`;
   * the next page's token, or, on the last page, the sync token to ask from next time.
   */
  events(calendar: string, at: { pageToken: string | null; syncToken: string | null }): Effect.Effect<{ items: GoogleEvent[]; next: string | null; syncToken: string | null }, CalendarError> {
    const query = {
      singleEvents: "true", showDeleted: "true", maxResults: String(PAGE), fields: EVENT_FIELDS,
      ...(at.syncToken ? { syncToken: at.syncToken } : {}),
      ...(at.pageToken ? { pageToken: at.pageToken } : {}),
    };
    return this.get<{ items?: GoogleEvent[]; nextPageToken?: string; nextSyncToken?: string }>(`calendars/${encodeURIComponent(calendar)}/events`, query, "a calendar's events").pipe(
      Effect.map((page) => ({ items: page.items ?? [], next: page.nextPageToken ?? null, syncToken: page.nextSyncToken ?? null })),
    );
  }

  /** The calendars on the account's list he may add events to (he owns them, or may change their events), the primary first. */
  readonly writable: Effect.Effect<GoogleCalendar[], CalendarError> = Effect.suspend(() =>
    Effect.gen({ self: this }, function* () {
      const calendars: GoogleCalendar[] = [];
      let pageToken: string | null = null;
      do {
        const page: { items?: GoogleCalendar[]; nextPageToken?: string } = yield* this.get<{ items?: GoogleCalendar[]; nextPageToken?: string }>(
          "users/me/calendarList",
          { minAccessRole: "writer", fields: "items(id,summary,summaryOverride,primary,accessRole,deleted),nextPageToken", ...(pageToken ? { pageToken } : {}) },
          "the list of calendars",
        );
        calendars.push(...(page.items ?? []).filter((calendar) => !calendar.deleted));
        pageToken = page.nextPageToken ?? null;
      } while (pageToken);
      return calendars.sort((a, b) => Number(b.primary ?? false) - Number(a.primary ?? false) || a.id.localeCompare(b.id));
    }),
  );

  /**
   * Adds `event` to calendar `calendar` by the id it carries, telling no one: its page. Made by an asking whose answer
   * was lost, it is read back for its page; made all the same when that read fails, with no page.
   */
  insertEvent(calendar: string, event: NewEvent): Effect.Effect<{ link: string | null }, CalendarError> {
    const events = `calendars/${encodeURIComponent(calendar)}/events`;
    return this.request<{ htmlLink?: string } | null>("POST", events, { sendUpdates: "none", fields: "id,htmlLink" }, event, "a new event").pipe(
      Effect.flatMap((made) =>
        made === null
          ? this.get<{ htmlLink?: string }>(`${events}/${encodeURIComponent(event.id)}`, { fields: "id,htmlLink" }, "the new event").pipe(Effect.catch(() => Effect.succeed<{ htmlLink?: string }>({})))
          : Effect.succeed(made),
      ),
      Effect.map((made) => ({ link: made.htmlLink ?? null })),
    );
  }

  /** Takes event `id` of calendar `calendar` back for good, telling no one; CalendarGone when it is not there. */
  deleteEvent(calendar: string, id: string): Effect.Effect<void, CalendarError> {
    return this.request<null>("DELETE", `calendars/${encodeURIComponent(calendar)}/events/${encodeURIComponent(id)}`, { sendUpdates: "none" }, null, "the event").pipe(Effect.asVoid);
  }
}

/**
 * A new event as Google takes it: the id the archive chose for it (newEventId), its title, its place and notes when
 * given, and its times, a day for an all-day one.
 */
export interface NewEvent {
  id: string;
  summary: string;
  location?: string;
  description?: string;
  start: GoogleTime;
  end: GoogleTime;
}

/**
 * An id for a new event, chosen before it is sent so that asking again never makes a second: 26 of Google's base32hex
 * characters (0-9 and a-v, as its event ids take), 130 random bits.
 */
export function newEventId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(26));
  return Array.from(bytes, (byte) => "0123456789abcdefghijklmnopqrstuv"[byte & 31]).join("");
}
