// The google-calendar connector: every Google account signed in to (signIns.ts), each calendar he owns on it read
// through the Calendar API (api.ts), read-only, every event a plan (event.ts), never a thing that happened.
//
// Live, in the server, it goes round the accounts, each on its own: their calendars (a new one is read from the top),
// then for each calendar what changed since its last read (Google's sync token), or, the first time, every event a page
// at a time. Each page is one batch ending in a checkpoint, so one cut short is read again and nothing is lost: the
// cursor keeps, for each calendar, where in a first read it is and the sync token to ask from. A sync or page token
// Google no longer takes (410) reads that calendar from the top again. A read from the top that reaches its last page
// in one go says so, with every event's id it gave (plans-read-whole), so the plans Google deleted since go; one cut
// short and gone on with says nothing. Then it waits 15 minutes, looking every minute only at whether the sign-ins
// changed.
//
// An account Google no longer takes the sign-in of is "reconnect needed" and not asked again until it is signed in to
// again; the others carry on.
//
// `npm run archive -- import google-calendar` is one whole read by hand of every calendar of every account, each said
// read whole as it ends.

import { Duration, Effect, Semaphore } from "effect";
import { connectorError, whole, type Connector, type ConnectorError, type Emit } from "life-archive/sdk/connector.ts";
import { Clock, dayKey, timeOfDay, type SecretStoreError } from "life-archive/sdk/server.ts";
import type { PlansEvent } from "../../events.ts";
import { CALENDAR_API, GoogleCalendarApi, type CalendarError, type CalendarOptions } from "./api.ts";
import { planEvent } from "./event.ts";
import { manifest } from "./manifest.ts";
import { keychainSignIns, type SignIns } from "./signIns.ts";

const POLL_EVERY_MS = (manifest.cadence as { everyMs: number }).everyMs;
/** How often, between looks, the Keychain is asked whether an account was signed in to. */
const LOOK_EVERY_MS = 60_000;

export const TALLIES = {
  /** An event with no time that can be read. */
  unread: "plans-not-read",
} as const;

/** Where a calendar is: in a first read (the next page's token), or read whole (the token to ask what changed from). */
export interface CalendarCursor {
  pageToken: string | null;
  syncToken: string | null;
}

export interface Cursor {
  accounts: Record<string, Record<string, CalendarCursor>>;
}

/** A batch as it is made: its events, and how many could not be read. */
interface Batch {
  events: PlansEvent[];
  unread: number;
}

const write = (emit: Emit<PlansEvent>, batch: Batch) => async () => {
  for (const event of batch.events) await emit(event);
  if (batch.unread > 0) await emit({ kind: "tally", name: TALLIES.unread, count: batch.unread });
};

/** A page of events read into a batch; with `whole`, the ids of a read from the top this page ends, said with it. */
function batchOf(items: Parameters<typeof planEvent>[0][], account: string, calendar: string, whole: string[] | null = null): Batch {
  const batch: Batch = { events: [], unread: 0 };
  for (const item of items) {
    const event = planEvent(item, account, calendar);
    if (event) batch.events.push(event);
    else batch.unread++;
  }
  if (whole) batch.events.push({ kind: "plans-read-whole", account, calendar, ids: whole });
  return batch;
}

const said = (error: SecretStoreError) => connectorError(new Error(error.message));
const reconnect = (address: string) => `reconnect needed for ${address}: npm run module -- plans connect ${address}`;

/** Google's endpoints and pace for the tests; none set is Google's own. */
const calendarOptions = (sources: readonly string[], config: Record<string, unknown>): CalendarOptions => ({
  base: sources[0] ?? CALENDAR_API,
  ...(typeof config.tokenUrl === "string" ? { tokenUrl: config.tokenUrl } : {}),
  ...(typeof config.requestsPerMinute === "number" ? { requestsPerMinute: config.requestsPerMinute } : {}),
});

/** The account's calendars he owns, each said as a plans-calendar event. */
const calendarsOf = (api: GoogleCalendarApi, account: string) =>
  api.owned.pipe(
    Effect.map((calendars) => ({
      ids: calendars.map((calendar) => calendar.id),
      events: calendars.map((calendar): PlansEvent => ({ kind: "plans-calendar", account, calendar: calendar.id, name: calendar.summaryOverride ?? calendar.summary ?? "", primary: calendar.primary === true })),
    })),
  );

/** The connector, its sign-ins from `signInsOf` (the Keychain, unless a test names others). */
export function googleCalendarConnector(signInsOf: (config: Record<string, unknown>) => SignIns = (config) => keychainSignIns(config.keychain as string | undefined)): Connector<PlansEvent> {
  return {
    manifest,

    history: ({ sources, config, emit }) =>
      Effect.gen(function* () {
        const signIns = signInsOf(config);
        const accounts = yield* signIns.accounts.pipe(Effect.mapError(said));
        if (accounts.length === 0) return yield* connectorError(new Error("no Google account is signed in to yet: npm run module -- plans connect"));
        for (const account of accounts) {
          const signedIn = yield* signIns.account(account).pipe(Effect.mapError(said));
          if (!signedIn) continue;
          const api = new GoogleCalendarApi(signedIn, calendarOptions(sources, config));
          yield* Effect.gen(function* () {
            const calendars = yield* calendarsOf(api, account);
            yield* whole(write(emit, { events: calendars.events, unread: 0 }));
            for (const calendar of calendars.ids) {
              let pageToken: string | null = null;
              const seen: string[] = [];
              do {
                const page: { items: Parameters<typeof planEvent>[0][]; next: string | null } = yield* api.events(calendar, { pageToken, syncToken: null });
                seen.push(...page.items.map((item) => item.id));
                yield* whole(write(emit, batchOf(page.items, account, calendar, page.next === null ? seen : null)));
                pageToken = page.next;
              } while (pageToken);
            }
          }).pipe(Effect.mapError((error) => (error._tag === "ConnectorError" ? error : connectorError(error._tag === "CalendarUnauthorized" ? new Error(reconnect(account)) : error))));
        }
      }),

    sync: ({ sources, config, emit, cursor: last }) =>
      Effect.gen(function* () {
        const signIns = signInsOf(config);
        const accounts = new Map(Object.entries((last as Cursor | null)?.accounts ?? {}));
        const open = new Map<string, { api: GoogleCalendarApi; refreshToken: string }>();
        /** The sign-ins Google refused, by account: not asked with again. */
        const refused = new Map<string, string>();
        const one = Semaphore.makeUnsafe(1);

        /** A batch, its calendar moved on and the checkpoint, whole: so a cursor never runs ahead of what was applied. */
        const keep = (account: string, batch: Batch, calendars: Record<string, CalendarCursor>) =>
          one.withPermits(1)(
            whole(async () => {
              await write(emit, batch)();
              accounts.set(account, calendars);
              await emit({ kind: "checkpoint", cursor: { accounts: Object.fromEntries(accounts) } satisfies Cursor });
            }),
          );

        /** One calendar read up to date from where it is: a first read's pages, or what changed. */
        const calendarRound = (api: GoogleCalendarApi, account: string, calendar: string, calendars: Record<string, CalendarCursor>): Effect.Effect<void, CalendarError | ConnectorError> =>
          Effect.gen(function* () {
            /** The ids a read from the top begun in this round has given so far; null for any other read. */
            let seen: string[] | null = null;
            for (;;) {
              const at = calendars[calendar] ?? { pageToken: null, syncToken: null };
              if (at.pageToken === null && at.syncToken === null) seen = [];
              const asked = yield* Effect.result(api.events(calendar, at));
              if (asked._tag === "Failure") {
                // A sync or page token Google no longer takes: the calendar from the top again.
                if (asked.failure._tag === "CalendarGone" && asked.failure.status === 410 && (at.syncToken !== null || at.pageToken !== null)) {
                  calendars[calendar] = { pageToken: null, syncToken: null };
                  continue;
                }
                return yield* asked.failure;
              }
              const page = asked.success;
              seen?.push(...page.items.map((item) => item.id));
              // A first read keeps its sync token until its last page, so one cut short goes on where it was.
              calendars[calendar] = page.next !== null ? { pageToken: page.next, syncToken: at.syncToken } : { pageToken: null, syncToken: page.syncToken };
              yield* keep(account, batchOf(page.items, account, calendar, page.next === null ? seen : null), { ...calendars });
              if (page.next === null) return;
            }
          });

        /** One account's round: its calendars, then each one read up to date. Why it could not, or null. */
        const round = (account: string) =>
          Effect.gen(function* () {
            const signedIn = yield* signIns.account(account).pipe(Effect.mapError(said));
            if (!signedIn || refused.get(account) === signedIn.refreshToken) return { account, problem: reconnect(account), reconnect: true };
            if (open.get(account)?.refreshToken !== signedIn.refreshToken) open.set(account, { api: new GoogleCalendarApi(signedIn, calendarOptions(sources, config)), refreshToken: signedIn.refreshToken });
            const api = open.get(account)!.api;
            const outcome = yield* Effect.result(
              Effect.gen(function* () {
                const listed = yield* calendarsOf(api, account);
                // Calendars no longer his are no longer read; what was read of them stays.
                const calendars = Object.fromEntries(listed.ids.map((id) => [id, accounts.get(account)?.[id] ?? { pageToken: null, syncToken: null }]));
                yield* keep(account, { events: listed.events, unread: 0 }, calendars);
                for (const calendar of listed.ids) yield* calendarRound(api, account, calendar, calendars);
              }),
            );
            if (outcome._tag === "Success") return { account, problem: null, reconnect: false };
            const error = outcome.failure;
            if (error._tag === "ConnectorError") return yield* error;
            if (error._tag === "CalendarUnauthorized") refused.set(account, signedIn.refreshToken);
            return error._tag === "CalendarUnauthorized" ? { account, problem: reconnect(account), reconnect: true } : { account, problem: `${account}: ${error.message}`, reconnect: false };
          });

        let before: string | null = null;
        const say = (state: "connected" | "logged-out" | "error", detail: string) =>
          `${state}: ${detail}` === before ? Effect.void : whole(() => emit({ kind: "state", state, detail })).pipe(Effect.andThen(Effect.sync(() => void (before = `${state}: ${detail}`))));

        for (;;) {
          const listed = yield* signIns.accounts.pipe(Effect.mapError(said));
          const rounds = yield* Effect.forEach(listed, round, { concurrency: "unbounded" });
          const problems = rounds.flatMap(({ problem }) => (problem === null ? [] : [problem]));
          const now = yield* Clock.currentTimeMillis;
          if (listed.length === 0) yield* say("logged-out", "no Google account is signed in to yet: npm run module -- plans connect");
          else if (problems.length > 0) yield* say(rounds.some((one) => one.reconnect) ? "logged-out" : "error", problems.join("; "));
          else yield* say("connected", `${listed.length} ${listed.length === 1 ? "account" : "accounts"}, last look ${dayKey(now)} ${timeOfDay(now)}`);
          // Until the next look, only whether the sign-ins changed.
          const known = yield* signInsWord(signIns, listed);
          for (let waited = 0; waited < POLL_EVERY_MS; waited += LOOK_EVERY_MS) {
            yield* Effect.sleep(Duration.millis(LOOK_EVERY_MS));
            const now = yield* signIns.accounts.pipe(Effect.mapError(said));
            if ((yield* signInsWord(signIns, now)) !== known) break;
          }
        }
      }),
  };
}

/** The accounts and their sign-ins as one word, to tell whether any changed. */
const signInsWord = (signIns: SignIns, accounts: readonly string[]): Effect.Effect<string, ConnectorError> =>
  Effect.forEach(accounts, (address) => signIns.account(address).pipe(Effect.map((kept) => `${address} ${kept?.refreshToken ?? ""}`), Effect.mapError(said))).pipe(Effect.map((all) => all.join("\n")));

export const googleCalendar = googleCalendarConnector();
