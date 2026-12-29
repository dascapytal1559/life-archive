// The google-calendar connector, on a made-up Google Calendar alone (../fixtures/fakeGoogle.ts), never Google: an event
// read into a plan or said gone, the sign-in's scope and account checked, the fields asked for, and the live sync: a
// first read a page at a time, then only what changed, a cancellation, a sync or page token Google no longer takes, and
// a read from the top said read whole only when it ran to its last page in one go.

import { afterAll, describe, expect, it } from "@effect/vitest";
import { Effect, Fiber } from "effect";
import { TestClock } from "effect/testing";
import { setClock, validateEvent, type ConnectorEvent } from "life-archive/sdk/testing.ts";
import { wallClock } from "life-archive/sdk/server.ts";
import { PLANS_KINDS, type PlansEvent } from "../events.ts";
import { fakeGoogle, type FakeGoogle } from "../fixtures/fakeGoogle.ts";
import { EVENT_FIELDS, EVENTS, GoogleCalendarApi, READ_ONLY, SCOPES, type GoogleEvent } from "./google-calendar/api.ts";
import { connect } from "./google-calendar/connect.ts";
import { planEvent } from "./google-calendar/event.ts";
import { googleCalendarConnector, type Cursor } from "./google-calendar/read.ts";
import { memorySignIns, type SignedIn } from "./google-calendar/signIns.ts";

setClock({ timeZone: "Australia/Melbourne", locale: "en-AU" });

const ACCOUNT = "riley.self@example.com";
const SIGNED_IN: SignedIn = { client: { id: "made-up-client", secret: "made-up-secret" }, refreshToken: "1//made-up-refresh" };
const open: FakeGoogle[] = [];
afterAll(async () => {
  for (const fake of open) await fake.close();
});

const event = (id: string, more: Partial<GoogleEvent> = {}): GoogleEvent => ({
  id, status: "confirmed", summary: `Plan ${id}`, location: "Sampletown Park", start: { dateTime: "2026-11-30T18:15:00+11:00" }, end: { dateTime: "2026-11-30T19:30:00+11:00" },
  updated: "2026-11-20T01:00:00Z", ...more,
});

describe("an event from Google Calendar", () => {
  it("is a plan: its times, what and where it says, his answer and how many others, checked as the host checks it", () => {
    const read = planEvent(
      event("e1", { attendees: [{ self: true, responseStatus: "accepted" }, { responseStatus: "accepted" }, { resource: true, responseStatus: "accepted" }], recurringEventId: "r1", transparency: "transparent" }),
      ACCOUNT, ACCOUNT,
    );
    expect(read).toEqual({
      kind: "plans-event", account: ACCOUNT, calendar: ACCOUNT, id: "e1", status: "confirmed", title: "Plan e1", location: "Sampletown Park",
      start: Date.parse("2026-11-30T07:15:00Z"), end: Date.parse("2026-11-30T08:30:00Z"), allDay: null, answer: "accepted", others: 1, recurring: true, fromGmail: false, free: true,
      updated: Date.parse("2026-11-20T01:00:00Z"),
    });
    expect(validateEvent(read!, PLANS_KINDS)).toEqual({ event: read });
  });

  it("reads an all-day one by its days, in the archive's zone", () => {
    const read = planEvent(event("e2", { start: { date: "2026-12-01" }, end: { date: "2026-12-03" } }), ACCOUNT, ACCOUNT) as Extract<PlansEvent, { kind: "plans-event" }>;
    expect(read.allDay).toEqual({ startDay: "2026-12-01", endDay: "2026-12-03" });
    expect(read.start).toBe(wallClock("2026-12-01", "00:00"));
    expect(read.end).toBe(wallClock("2026-12-03", "00:00"));
  });

  it("is his own when he made it or no one else is on it; not answered when he has not said", () => {
    expect(planEvent(event("a"), ACCOUNT, ACCOUNT)).toMatchObject({ answer: "own", others: 0 });
    expect(planEvent(event("b", { organizer: { self: true }, attendees: [{ self: true, organizer: true }, {}] }), ACCOUNT, ACCOUNT)).toMatchObject({ answer: "own", others: 1 });
    expect(planEvent(event("c", { attendees: [{ self: true, responseStatus: "needsAction" }, {}] }), ACCOUNT, ACCOUNT)).toMatchObject({ answer: "not-answered" });
    expect(planEvent(event("d", { attendees: [{ self: true, responseStatus: "declined" }, {}] }), ACCOUNT, ACCOUNT)).toMatchObject({ answer: "declined" });
  });

  it("is gone when cancelled, or when it is no plan (a working location, focus time, out of office, a birthday)", () => {
    expect(planEvent(event("x", { status: "cancelled" }), ACCOUNT, ACCOUNT)).toEqual({ kind: "plans-gone", account: ACCOUNT, calendar: ACCOUNT, id: "x" });
    for (const eventType of ["workingLocation", "focusTime", "outOfOffice", "birthday"]) expect(planEvent(event("y", { eventType }), ACCOUNT, ACCOUNT)?.kind).toBe("plans-gone");
    expect(planEvent(event("z", { eventType: "fromGmail" }), ACCOUNT, ACCOUNT)).toMatchObject({ kind: "plans-event", fromGmail: true });
  });

  it("is nothing when its times cannot be read", () => {
    expect(planEvent(event("t", { start: {}, end: {} }), ACCOUNT, ACCOUNT)).toBeNull();
  });
});

describe("signing in", () => {
  const signInTo = (fake: FakeGoogle, address: string | null) =>
    Effect.gen(function* () {
      const signIns = memorySignIns();
      // The browser, as Google sends it back: straight to the sign-in's own address with a code and its state.
      const open = (url: string) =>
        Effect.promise(async () => {
          const asked = new URL(url);
          expect(asked.searchParams.get("scope")).toBe(SCOPES.join(" "));
          const back = new URL(asked.searchParams.get("redirect_uri")!);
          back.search = new URLSearchParams({ code: "made-up-code", state: asked.searchParams.get("state")! }).toString();
          await fetch(back);
        });
      const outcome = yield* Effect.result(connect({ signIns, address, client: SIGNED_IN.client, open, log: () => {}, authorizeUrl: `${fake.url}/authorize`, tokenUrl: fake.tokenUrl, base: fake.url, waitMs: 10_000 }));
      return { outcome, accounts: yield* signIns.accounts };
    });

  it.effect("keeps the sign-in when Google granted reading calendars and adding events, or reading alone, for the account named", () =>
    Effect.gen(function* () {
      const fake = yield* Effect.promise(() => fakeGoogle(ACCOUNT, [], {}));
      open.push(fake);
      fake.grants = `${EVENTS} ${READ_ONLY}`;
      const both = yield* signInTo(fake, ACCOUNT);
      expect(both.outcome._tag === "Success" && both.outcome.success).toEqual({ address: ACCOUNT, events: true });
      expect(both.accounts).toEqual([ACCOUNT]);
      fake.grants = READ_ONLY;
      const reading = yield* signInTo(fake, ACCOUNT);
      expect(reading.outcome._tag === "Success" && reading.outcome.success).toEqual({ address: ACCOUNT, events: false });
    }),
  );

  it.effect("keeps nothing when Google granted more than was asked, or not reading, or another account", () =>
    Effect.gen(function* () {
      const fake = yield* Effect.promise(() => fakeGoogle(ACCOUNT, [], {}));
      open.push(fake);
      const other = yield* signInTo(fake, "bo.example@example.com");
      expect(other.outcome._tag === "Failure" && other.outcome.failure.message).toMatch(/not bo.example@example.com/);
      expect(other.accounts).toEqual([]);
      fake.grants = `${READ_ONLY} https://www.googleapis.com/auth/calendar`;
      const more = yield* signInTo(fake, ACCOUNT);
      expect(more.outcome._tag === "Failure" && more.outcome.failure.message).toMatch(/granted more than seeing your calendars/);
      expect(more.accounts).toEqual([]);
      fake.grants = EVENTS;
      const writing = yield* signInTo(fake, ACCOUNT);
      expect(writing.outcome._tag === "Failure" && writing.outcome.failure.message).toMatch(/did not grant seeing your calendars/);
      expect(writing.accounts).toEqual([]);
    }),
  );
});

describe("an event taken back", () => {
  it.effect("is found gone, not taken back, when only new access tokens failed before its deletion was ever asked", () =>
    Effect.gen(function* () {
      const fake = yield* Effect.promise(() => fakeGoogle(ACCOUNT, [{ id: ACCOUNT, summary: "Riley Self", primary: true, accessRole: "owner" }], {}));
      open.push(fake);
      fake.grants = `${READ_ONLY} ${EVENTS}`;
      fake.tokenFails = 6;
      const api = new GoogleCalendarApi(SIGNED_IN, { base: fake.url, tokenUrl: fake.tokenUrl, requestsPerMinute: 60_000_000 });
      const fiber = yield* api.deleteEvent(ACCOUNT, "he-deleted-it").pipe(Effect.flip, Effect.forkChild({ startImmediately: true }));
      for (let step = 0; step < 40 && fiber.pollUnsafe() === undefined; step++) {
        yield* Effect.promise(() => new Promise((resolve) => setTimeout(resolve, 15)));
        yield* TestClock.adjust("10 seconds");
      }
      const error = yield* Fiber.join(fiber);
      expect([error._tag, fake.tokenFails, fake.writes]).toEqual(["CalendarGone", 0, [`DELETE /calendar/v3/calendars/${encodeURIComponent(ACCOUNT)}/events/he-deleted-it`]]);
    }));
});

describe("the live sync", () => {
  const live = (fake: FakeGoogle, written: ConnectorEvent<PlansEvent>[], cursor: Cursor | null = null) =>
    googleCalendarConnector(() => memorySignIns({ [ACCOUNT]: SIGNED_IN })).sync!({
      sources: [fake.url], config: { tokenUrl: fake.tokenUrl, requestsPerMinute: 60_000_000 }, mediaDir: "/nowhere", cursor, onCommand: () => {},
      emit: async (one) => void written.push(one),
    });
  const until = (written: ConnectorEvent<PlansEvent>[], done: () => boolean) =>
    Effect.promise(async () => {
      for (let n = 0; n < 500 && !done(); n++) await new Promise((resolve) => setTimeout(resolve, 10));
      expect(done()).toBe(true);
    });
  const lastCursor = (written: ConnectorEvent<PlansEvent>[]) => (written.filter((one) => one.kind === "checkpoint").at(-1) as { cursor: Cursor }).cursor;
  const plans = (written: ConnectorEvent<PlansEvent>[]) => written.filter((one) => one.kind === "plans-event").map((one) => (one as { id: string }).id);
  const readWhole = (written: ConnectorEvent<PlansEvent>[]) => written.filter((one) => one.kind === "plans-read-whole").map((one) => (one as { ids: string[] }).ids);

  it.live("reads each calendar he owns a page at a time, then only what changed, and a cancellation as gone", () =>
    Effect.gen(function* () {
      const fake = yield* Effect.promise(() => fakeGoogle(ACCOUNT, [{ id: ACCOUNT, summary: "Riley Self", primary: true, accessRole: "owner" }], { [ACCOUNT]: [event("e1"), event("e2"), event("e3")] }));
      open.push(fake);
      const written: ConnectorEvent<PlansEvent>[] = [];
      const fiber = yield* live(fake, written).pipe(Effect.forkChild({ startImmediately: true }));
      yield* until(written, () => written.some((one) => one.kind === "state"));
      yield* Fiber.interrupt(fiber);
      expect(written.find((one) => one.kind === "plans-calendar")).toEqual({ kind: "plans-calendar", account: ACCOUNT, calendar: ACCOUNT, name: "Riley Self", primary: true });
      expect(plans(written)).toEqual(["e1", "e2", "e3"]);
      // Two pages, a checkpoint after each; only the fields kept were asked for.
      expect(fake.asked.map(({ pageToken, syncToken }) => [pageToken, syncToken])).toEqual([[null, null], ["1:0:2", null]]);
      // Read from the top to its last page: every event's id said, after the last page's events.
      expect(readWhole(written)).toEqual([["e1", "e2", "e3"]]);
      expect(written.findIndex((one) => one.kind === "plans-read-whole")).toBeGreaterThan(written.findLastIndex((one) => one.kind === "plans-event"));
      expect(fake.asked.every(({ fields }) => fields === EVENT_FIELDS)).toBe(true);
      const cursor = lastCursor(written);
      expect(cursor.accounts[ACCOUNT][ACCOUNT]).toEqual({ pageToken: null, syncToken: "1:1" });

      // Changed since: one renamed, one cancelled; only those are read.
      fake.put(ACCOUNT, event("e2", { summary: "Renamed" }));
      fake.put(ACCOUNT, { id: "e3", status: "cancelled" });
      const again: ConnectorEvent<PlansEvent>[] = [];
      const second = yield* live(fake, again, cursor).pipe(Effect.forkChild({ startImmediately: true }));
      yield* until(again, () => again.some((one) => one.kind === "state"));
      yield* Fiber.interrupt(second);
      expect(fake.asked.at(-1)).toMatchObject({ syncToken: "1:1" });
      expect(again.filter((one) => one.kind === "plans-event" || one.kind === "plans-gone").map((one) => [one.kind, (one as { id: string }).id])).toEqual([["plans-event", "e2"], ["plans-gone", "e3"]]);
      expect(readWhole(again)).toEqual([]);

      // A sync token Google no longer takes: the calendar from the top again.
      fake.expireTokens();
      const third: ConnectorEvent<PlansEvent>[] = [];
      const fiber3 = yield* live(fake, third, lastCursor(again)).pipe(Effect.forkChild({ startImmediately: true }));
      yield* until(third, () => third.some((one) => one.kind === "state"));
      yield* Fiber.interrupt(fiber3);
      expect(plans(third)).toEqual(["e1", "e2"]);
      expect(readWhole(third)).toEqual([["e1", "e2", "e3"]]);
      expect(lastCursor(third).accounts[ACCOUNT][ACCOUNT].syncToken).toBe("2:3");
    }),
  );

  it.live("reads from the top again a first read cut short whose page token Google no longer takes, and says nothing read whole of one gone on with", () =>
    Effect.gen(function* () {
      const fake = yield* Effect.promise(() => fakeGoogle(ACCOUNT, [{ id: ACCOUNT, summary: "Riley Self", primary: true, accessRole: "owner" }], { [ACCOUNT]: [event("e1"), event("e2"), event("e3")] }));
      open.push(fake);
      const cutShort: Cursor = { accounts: { [ACCOUNT]: { [ACCOUNT]: { pageToken: "1:0:2", syncToken: null } } } };
      // Gone on with where it was: the last page alone, and nothing said read whole.
      const resumed: ConnectorEvent<PlansEvent>[] = [];
      const first = yield* live(fake, resumed, cutShort).pipe(Effect.forkChild({ startImmediately: true }));
      yield* until(resumed, () => resumed.some((one) => one.kind === "state"));
      yield* Fiber.interrupt(first);
      expect([plans(resumed), readWhole(resumed)]).toEqual([["e3"], []]);

      // The page token expired while the server was down: from the top, and read whole.
      fake.expireTokens();
      const written: ConnectorEvent<PlansEvent>[] = [];
      const second = yield* live(fake, written, cutShort).pipe(Effect.forkChild({ startImmediately: true }));
      yield* until(written, () => written.some((one) => one.kind === "state"));
      yield* Fiber.interrupt(second);
      expect(written.find((one) => one.kind === "state")).toMatchObject({ state: "connected" });
      expect([plans(written), readWhole(written)]).toEqual([["e1", "e2", "e3"], [["e1", "e2", "e3"]]]);
      expect(lastCursor(written).accounts[ACCOUNT][ACCOUNT]).toEqual({ pageToken: null, syncToken: "2:1" });
    }),
  );

  it.live("says when no account is signed in to", () =>
    Effect.gen(function* () {
      const written: ConnectorEvent<PlansEvent>[] = [];
      const fiber = yield* googleCalendarConnector(() => memorySignIns()).sync!({ sources: ["http://127.0.0.1:9"], config: {}, mediaDir: "/nowhere", cursor: null, onCommand: () => {}, emit: async (one) => void written.push(one) }).pipe(Effect.forkChild({ startImmediately: true }));
      yield* until(written, () => written.length > 0);
      yield* Fiber.interrupt(fiber);
      expect(written[0]).toMatchObject({ kind: "state", state: "logged-out" });
    }),
  );
});
