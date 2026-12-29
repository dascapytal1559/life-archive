// Events added to the owner's calendars (adding.ts, agents.ts's plans_calendars, plans_event_add and
// plans_event_remove), on a made-up Google Calendar alone (../fixtures/fakeGoogle.ts), never Google, served by the door
// itself over a folder of the test's own and driven by the official MCP client: only a key granted write:plans adds
// one; it goes on the calendar named, by name or id, with its times in his time zone (or the offset given), all day
// over the days given, inviting no one; nothing is asked of Google while the google-calendar connector is off, and
// nothing added to an account signed in to read alone; only an event the archive added is taken back; and the call log
// keeps an event's times, never its title, place or notes.

import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Effect, wallClock, type ConnectorStatus, type ModuleLive, type ModuleStore } from "life-archive/sdk/server.ts";
import { MCP_PATH, setClock, testingDoor, testingLifeArchive, type TestingLifeArchive } from "life-archive/sdk/testing.ts";
import { CalendarFailed, GoogleCalendarApi, type NewEvent } from "../connectors/google-calendar/api.ts";
import { memorySignIns } from "../connectors/google-calendar/signIns.ts";
import { fakeGoogle, type FakeGoogle } from "../fixtures/fakeGoogle.ts";
import { MADE_UP_ACCOUNT } from "../fixtures/plans.ts";
import plansModule from "../module.ts";
import { planRowsOf } from "../settings.ts";
import { addEvent, liveAdding, removeEvent, writableCalendars, type Adding } from "./adding.ts";
import { plansAgents } from "./agents.ts";

setClock({ timeZone: "Australia/Melbourne", locale: "en-AU" });

const READ = "https://www.googleapis.com/auth/calendar.readonly";
const BOTH = `${READ} https://www.googleapis.com/auth/calendar.events`;
const SIGNED_IN = { client: { id: "made-up-client", secret: "made-up-secret" }, refreshToken: "1//made-up-refresh" };
const FAMILY = "family-calendar@group.example.com";

let root: string;
let life: TestingLifeArchive;
let server: Server;
let url: string;
let google: FakeGoogle;
let writer: string;
let reader: string;
let calendarOn = true;
const signIns = memorySignIns({ [MADE_UP_ACCOUNT]: SIGNED_IN });

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "life-archive-plans-adding-"));
  google = await fakeGoogle(MADE_UP_ACCOUNT, [
    { id: MADE_UP_ACCOUNT, summary: "Riley Self", primary: true, accessRole: "owner" },
    { id: FAMILY, summary: "Family", accessRole: "writer" },
    { id: "shared-one@group.example.com", summary: "Shared", accessRole: "owner" },
    { id: "shared-two@group.example.com", summary: "Shared", accessRole: "owner" },
    { id: "holidays@group.example.com", summary: "Holidays", accessRole: "reader" },
  ], {});
  google.grants = BOTH;
  const host = { statuses: async () => [{ id: "google-calendar", enabled: calendarOn } as ConnectorStatus] };
  // The door's own adding asks again a millisecond after a lost answer, not the two seconds the archive waits: the
  // tests of a lost answer are of what the asking again finds, never of how long it waited.
  life = await testingLifeArchive(root, {
    ...plansModule,
    agents: ({ db, calendar }: ModuleStore & ModuleLive) => plansAgents(planRowsOf(db), calendar, liveAdding(host, signIns, { base: google.url, tokenUrl: google.tokenUrl, requestsPerMinute: 60_000_000, retryFirstMs: 1 })),
  } as never);
  const door = testingDoor(life);
  writer = door.keys.add("albert", ["write:plans"], Date.now());
  reader = door.keys.add("tester", [], Date.now());
  server = createServer((req, res) => void door.handler(req, res));
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}${MCP_PATH}`;
}, 60_000);

afterAll(async () => {
  server?.close();
  life?.close();
  await google?.close();
  await rm(root, { recursive: true, force: true });
});

async function connect(key: string): Promise<Client> {
  const client = new Client({ name: "test", version: "0" }, { versionNegotiation: { mode: "legacy" } });
  await client.connect(new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers: { authorization: `Bearer ${key}` } } }));
  return client;
}

async function call(client: Client, name: string, args: Record<string, unknown>): Promise<{ text: string; isError: boolean }> {
  const result = await client.callTool({ name, arguments: args });
  return { text: (result.content as Array<{ text?: string }>).map((c) => c.text ?? "").join("\n"), isError: result.isError === true };
}

const kept = () => life.module.db!.prepare("SELECT account, calendar, google_id, title, start_at, end_at, all_day, added_by, made, removed, removed_by FROM event_added ORDER BY id").all();
/** The id the archive chose for its event `event`, as Google keeps it. */
const idOf = (event: number) => (life.module.db!.prepare("SELECT google_id FROM event_added WHERE id = ?").get(event) as { google_id: string }).google_id;

describe("events added at the agents' door", () => {
  it("are offered to a key granted write:plans alone, taking one back said to erase; the calendars to every key", async () => {
    const granted = await connect(writer);
    const tools = (await granted.listTools()).tools.filter(({ name }) => ["plans_calendars", "plans_event_add", "plans_event_remove"].includes(name));
    expect(tools.map(({ name, annotations }) => [name, annotations?.destructiveHint])).toEqual([["plans_calendars", false], ["plans_event_add", false], ["plans_event_remove", true]]);
    await granted.close();
    const not = await connect(reader);
    const names = (await not.listTools()).tools.map(({ name }) => name);
    expect([names.includes("plans_calendars"), names.includes("plans_event_add")]).toEqual([true, false]);
    // Those he may add to: his own and one he may change, never one he may only see.
    expect(JSON.parse((await call(not, "plans_calendars", {})).text)).toEqual({
      calendars: [
        { account: MADE_UP_ACCOUNT, calendar: MADE_UP_ACCOUNT, name: "Riley Self", primary: true, owned: true, adds: true },
        { account: MADE_UP_ACCOUNT, calendar: FAMILY, name: "Family", primary: false, owned: false, adds: true },
        { account: MADE_UP_ACCOUNT, calendar: "shared-one@group.example.com", name: "Shared", primary: false, owned: true, adds: true },
        { account: MADE_UP_ACCOUNT, calendar: "shared-two@group.example.com", name: "Shared", primary: false, owned: true, adds: true },
      ],
    });
    await not.close();
  });

  it("adds an event at his time zone's times, or the offset given, inviting no one, and keeps its facts", async () => {
    const client = await connect(writer);
    const added = await call(client, "plans_event_add", { calendar: "riley self", title: "Coffee with Ada Sample", start: "2026-12-10T15:30", end: "2026-12-10T16:45", place: "the market hall", notes: "bring the book" });
    expect(added.isError).toBe(false);
    expect(JSON.parse(added.text)).toEqual({
      event: 1, calendar: "Riley Self", account: MADE_UP_ACCOUNT, title: "Coffee with Ada Sample", start: "2026-12-10T15:30:00+11:00", end: "2026-12-10T16:45:00+11:00",
      place: "the market hall", notes: true, invited: "no one", link: `https://calendar.example.com/event?eid=${idOf(1)}`,
      next: expect.stringContaining("reads it back as a plan"), undo: "plans_event_remove with event 1",
    });
    expect(idOf(1)).toMatch(/^[0-9a-v]{26}$/);
    expect(google.added.get(idOf(1))).toEqual({
      calendar: MADE_UP_ACCOUNT, sendUpdates: "none",
      event: { id: idOf(1), summary: "Coffee with Ada Sample", location: "the market hall", description: "bring the book", start: { dateTime: "2026-12-10T15:30:00", timeZone: "Australia/Melbourne" }, end: { dateTime: "2026-12-10T16:45:00", timeZone: "Australia/Melbourne" } },
    });
    // An offset given is kept as given, sent with its seconds (RFC 3339's date-time has them) when given without; a calendar by its id.
    const offset = JSON.parse((await call(client, "plans_event_add", { calendar: FAMILY, title: "Call", start: "2026-12-11T09:00:00+10:00", end: "2026-12-11T09:30+10:00" })).text);
    expect(offset).toMatchObject({ calendar: "Family", start: "2026-12-11T10:00:00+11:00", end: "2026-12-11T10:30:00+11:00", next: expect.stringContaining("does not own") });
    expect(google.added.get(idOf(2))!.event).toMatchObject({ start: { dateTime: "2026-12-11T09:00:00+10:00" }, end: { dateTime: "2026-12-11T09:30:00+10:00" } });
    expect(kept()[0]).toEqual({ account: MADE_UP_ACCOUNT, calendar: MADE_UP_ACCOUNT, google_id: idOf(1), title: "Coffee with Ada Sample", start_at: wallClock("2026-12-10", "15:30"), end_at: wallClock("2026-12-10", "16:45"), all_day: 0, added_by: "albert", made: 1, removed: null, removed_by: null });
    const calls = JSON.stringify(life.archive.coreDb.prepare("SELECT arguments_json FROM mcp_call WHERE tool = 'plans_event_add'").all());
    expect(calls).toContain("2026-12-10T15:30");
    expect(calls).not.toMatch(/Coffee|market|book|Call/);
    await client.close();
  });

  it("adds one all day over the days given, its last day included", async () => {
    const client = await connect(writer);
    const one = JSON.parse((await call(client, "plans_event_add", { calendar: "Riley Self", title: "Day off", start: "2026-12-24" })).text);
    expect(one).toMatchObject({ allDay: true, firstDay: "2026-12-24", lastDay: "2026-12-24" });
    const trip = JSON.parse((await call(client, "plans_event_add", { calendar: "Riley Self", title: "Trip", start: "2026-12-27", end: "2026-12-30" })).text);
    expect(google.added.get(idOf(trip.event))!.event).toMatchObject({ start: { date: "2026-12-27" }, end: { date: "2026-12-31" } });
    expect(google.added.get(idOf(one.event))!.event).toMatchObject({ start: { date: "2026-12-24" }, end: { date: "2026-12-25" } });
    await client.close();
  });

  it("refuses a calendar it cannot name, times it cannot read, and adds nothing", async () => {
    const client = await connect(writer);
    const before = google.writes.length;
    const at = { title: "Dentist", start: "2026-12-12T10:00", end: "2026-12-12T11:00" };
    expect(await call(client, "plans_event_add", { calendar: "Holidays", ...at })).toMatchObject({ isError: true, text: expect.stringContaining('no calendar of his is "Holidays"; those an event can be added to are: "Riley Self"') });
    expect(await call(client, "plans_event_add", { calendar: "shared", ...at })).toMatchObject({ isError: true, text: expect.stringContaining('"shared" names 2 calendars: give one\'s id') });
    for (const [times, said] of [
      [{ start: "2026-12-12T10:00" }, "needs its end"],
      [{ start: "2026-12-12T10:00", end: "2026-12-12T09:00" }, "end is after start"],
      [{ start: "2026-12-12T10:00", end: "2026-12-13" }, "end is a time"],
      [{ start: "next tuesday", end: "2026-12-13" }, "start is a day"],
      [{ start: "2026-12-12", end: "2026-12-11" }, "is before its first"],
      [{ start: "2026-02-30" }, "start is a day"],
    ] as const) expect(await call(client, "plans_event_add", { calendar: "Riley Self", title: "Dentist", ...times })).toMatchObject({ isError: true, text: expect.stringContaining(said) });
    expect(await call(client, "plans_event_add", { calendar: "Riley Self", ...at, title: "  " })).toMatchObject({ isError: true, text: expect.stringContaining("title is what the event is") });
    expect(google.writes.length).toBe(before);
    // A refusal is kept as its kind alone, never the calendars and accounts it names to the agent.
    const refused = life.archive.coreDb.prepare("SELECT error FROM mcp_call WHERE tool = 'plans_event_add' AND ok = 0").all() as Array<{ error: string }>;
    expect(new Set(refused.map((one) => one.error))).toEqual(new Set(["ToolRefused"]));
    await client.close();
  });

  it("takes back only an event it added, and leaves one he deleted as it is", async () => {
    const client = await connect(writer);
    expect(JSON.parse((await call(client, "plans_event_remove", { event: 2 })).text)).toEqual({ event: 2, title: "Call", removed: true });
    expect(google.added.has(idOf(2))).toBe(false);
    expect(JSON.parse((await call(client, "plans_event_remove", { event: 2 })).text)).toMatchObject({ removed: false, why: "it was taken back before" });
    google.added.delete(idOf(1));
    expect(JSON.parse((await call(client, "plans_event_remove", { event: 1 })).text)).toMatchObject({ removed: false, why: expect.stringContaining("he deleted it himself") });
    expect(JSON.parse((await call(client, "plans_event_remove", { event: 1 })).text)).toMatchObject({ removed: false, why: expect.stringContaining("he deleted it himself") });
    expect(await call(client, "plans_event_remove", { event: 99 })).toMatchObject({ isError: true, text: expect.stringContaining("only those plans_event_add added") });
    expect(kept().slice(0, 2).map((row) => (row as { removed: string }).removed)).toEqual(["not-there", "taken-back"]);
    expect(google.writes.filter((one) => one.startsWith("DELETE"))).toHaveLength(2);
    await client.close();
  });

  it("counts an event taken back whose deletion's answer was lost, and found gone when asked again, as taken back", async () => {
    const client = await connect(writer);
    const { event } = JSON.parse((await call(client, "plans_event_add", { calendar: "Riley Self", title: "Lost answer", start: "2026-12-14", end: "2026-12-14" })).text) as { event: number };
    google.lost = 1;
    expect(JSON.parse((await call(client, "plans_event_remove", { event })).text)).toEqual({ event, title: "Lost answer", removed: true });
    expect(google.lost).toBe(0);
    expect(life.module.db!.prepare("SELECT removed FROM event_added WHERE id = ?").get(event)).toEqual({ removed: "taken-back" });
    await client.close();
  }, 30_000);

  it("adds an event once when its answer is lost and it is asked again: Google says its id is taken", async () => {
    const client = await connect(writer);
    const before = google.added.size;
    google.lostAdds = 1;
    const added = JSON.parse((await call(client, "plans_event_add", { calendar: "Riley Self", title: "Lost add", start: "2026-12-20" })).text);
    expect(added).toMatchObject({ title: "Lost add", link: `https://calendar.example.com/event?eid=${idOf(added.event)}` });
    expect(google.added.size).toBe(before + 1);
    const posted = `POST /calendar/v3/calendars/${encodeURIComponent(MADE_UP_ACCOUNT)}/events`;
    expect(google.writes.slice(-2)).toEqual([posted, posted]);
    expect(kept().at(-1)).toMatchObject({ google_id: idOf(added.event), made: 1, removed: null });
    await client.close();
  }, 30_000);

  it("keeps an event whose adding's answer was lost, then refused when asked again: it may have been made, and is taken back by its number", async () => {
    const client = await connect(writer);
    const before = google.added.size;
    google.lostAdds = 1;
    google.refusedWrites = 1;
    const failed = await call(client, "plans_event_add", { calendar: "Riley Self", title: "Lost then refused", start: "2026-12-24" });
    expect(failed.isError).toBe(true);
    const number = (life.module.db!.prepare("SELECT max(id) AS id FROM event_added").get() as { id: number }).id;
    expect(failed.text).toContain(`it may have been added all the same, so it is kept as event ${number}`);
    expect(google.refusedWrites).toBe(0);
    expect(google.added.size).toBe(before + 1);
    expect(kept().at(-1)).toMatchObject({ title: "Lost then refused", made: 0, removed: null });
    expect(JSON.parse((await call(client, "plans_event_remove", { event: number })).text)).toEqual({ event: number, title: "Lost then refused", removed: true });
    await client.close();
  }, 30_000);

  it("says a taking back whose answer was lost, then refused when asked again, may have been done", async () => {
    const client = await connect(writer);
    const { event } = JSON.parse((await call(client, "plans_event_add", { calendar: "Riley Self", title: "Lost removal", start: "2026-12-25" })).text) as { event: number };
    google.lost = 1;
    google.refusedWrites = 1;
    const failed = await call(client, "plans_event_remove", { event });
    expect(failed.isError).toBe(true);
    expect(failed.text).toContain("it may have been done all the same");
    expect(failed.text).not.toContain("nothing was changed");
    expect(google.added.has(idOf(event))).toBe(false);
    await client.close();
  }, 30_000);

  it("keeps an event Google says it made, with no page, when reading it back after its lost answer fails", async () => {
    const client = await connect(writer);
    google.lostAdds = 1;
    google.readBackFails = 1;
    const added = JSON.parse((await call(client, "plans_event_add", { calendar: "Riley Self", title: "Unread add", start: "2026-12-23" })).text);
    expect(added).toMatchObject({ title: "Unread add", link: null, undo: `plans_event_remove with event ${added.event}` });
    expect(google.readBackFails).toBe(0);
    expect(google.added.has(idOf(added.event))).toBe(true);
    expect(kept().at(-1)).toMatchObject({ title: "Unread add", made: 1, removed: null });
    await client.close();
  }, 30_000);

  it("keeps an event whose answer never came, so it is taken back by its number; one Google refused is not kept", async () => {
    const db = life.module.db!;
    const live = liveAdding({ statuses: async () => [{ id: "google-calendar", enabled: true } as ConnectorStatus] }, signIns, { base: google.url, tokenUrl: google.tokenUrl, requestsPerMinute: 60_000_000 });
    const answering = (insert: (api: GoogleCalendarApi, calendar: string, event: NewEvent) => ReturnType<GoogleCalendarApi["insertEvent"]>): Adding => ({
      ...live,
      api: (address) => live.api(address).pipe(Effect.map((api) => api && Object.create(api, { insertEvent: { value: (calendar: string, event: NewEvent) => insert(api, calendar, event) } }) as typeof api)),
    });
    // Google makes it, and every answer is lost: the call fails, naming the event it may have made.
    const lost = answering((api, calendar, event) => api.insertEvent(calendar, event).pipe(Effect.andThen(Effect.fail(new CalendarFailed({ message: "could not reach Google for a new event", again: false, mayHaveDone: true })))));
    const failed = await Effect.runPromiseExit(addEvent(db, lost, { calendar: "Riley Self", title: "Never answered", start: "2026-12-21" }, "albert", Date.now()));
    const number = (db.prepare("SELECT max(id) AS id FROM event_added").get() as { id: number }).id;
    expect(JSON.stringify(failed)).toContain(`plans_event_remove with event ${number} takes it back`);
    expect(kept().at(-1)).toMatchObject({ title: "Never answered", made: 0, removed: null });
    expect(google.added.has(idOf(number))).toBe(true);
    expect(await Effect.runPromise(removeEvent(db, live, number, "albert", Date.now()))).toEqual({ event: number, title: "Never answered", removed: true });
    expect(google.added.has(idOf(number))).toBe(false);
    // One Google refused is not kept: nothing was made.
    const rows = kept().length;
    const refused = answering(() => Effect.fail(new CalendarFailed({ message: "Google answered 400 for a new event", again: false, status: 400 })));
    expect(JSON.stringify(await Effect.runPromiseExit(addEvent(db, refused, { calendar: "Riley Self", title: "Refused", start: "2026-12-22" }, "albert", Date.now())))).toContain("nothing was changed by it");
    expect(kept()).toHaveLength(rows);
    // One kept whose sending never reached Google is said so.
    const unsent = Number(db.prepare("INSERT INTO event_added (account, calendar, google_id, title, start_at, end_at, all_day, added_by, added_at, made) VALUES (?, ?, 'neverreachedgoogle', 'Unsent', 0, 1, 1, 'albert', 0, 0)").run(MADE_UP_ACCOUNT, MADE_UP_ACCOUNT).lastInsertRowid);
    expect(await Effect.runPromise(removeEvent(db, live, unsent, "albert", Date.now()))).toMatchObject({ removed: false, why: expect.stringContaining("never reached Google") });
  }, 30_000);

  it("keeps an event the archive took back as taken back when two takings-back of it overlap, and says so to the one that came second", async () => {
    const live = liveAdding({ statuses: async () => [{ id: "google-calendar", enabled: true } as ConnectorStatus] }, signIns, { base: google.url, tokenUrl: google.tokenUrl, requestsPerMinute: 60_000_000 });
    const heldAfterDelete = () => {
      let reached!: () => void, release!: () => void;
      const at = new Promise<void>((resolve) => { reached = resolve; });
      const gate = new Promise<void>((resolve) => { release = resolve; });
      const adding: Adding = {
        ...live,
        api: (address) => live.api(address).pipe(Effect.map((api) => api && Object.create(api, {
          deleteEvent: { value: (calendar: string, id: string) => api.deleteEvent(calendar, id).pipe(Effect.ensuring(Effect.promise(() => { reached(); return gate; }))) },
        }) as typeof api)),
      };
      return { adding, at, release };
    };
    const db = life.module.db!;
    const stored = (event: number) => db.prepare("SELECT removed, removed_by FROM event_added WHERE id = ?").get(event);
    const add = async (title: string) => (await Effect.runPromise(addEvent(db, live, { calendar: "Riley Self", title, start: "2026-12-24" }, "albert", Date.now()))).event;

    // The first has deleted it at Google and is still waiting to keep that when the second is asked: the second waits
    // for it, and answers what it did, never that he deleted it himself.
    const event = await add("Overlap");
    const first = heldAfterDelete();
    const taking = Effect.runPromise(removeEvent(db, first.adding, event, "albert", Date.now()));
    await first.at;
    const deletes = google.writes.filter((one) => one.startsWith("DELETE")).length;
    const second = Effect.runPromise(removeEvent(db, live, event, "tester", Date.now()));
    await new Promise((resolve) => setTimeout(resolve, 50));
    first.release();
    expect(await taking).toEqual({ event, title: "Overlap", removed: true });
    expect(await second).toEqual({ event, title: "Overlap", removed: false, why: "it was taken back before" });
    expect(google.writes.filter((one) => one.startsWith("DELETE")).length).toBe(deletes);
    expect(stored(event)).toEqual({ removed: "taken-back", removed_by: "albert" });
  });

  it("lists a calendar two accounts reach once, under the account that owns it, and adds to it", async () => {
    const live = liveAdding({ statuses: async () => [{ id: "google-calendar", enabled: true } as ConnectorStatus] }, signIns, { base: google.url, tokenUrl: google.tokenUrl, requestsPerMinute: 60_000_000 });
    const sharer = "sharer@example.com";
    const sharedWith = (api: NonNullable<Effect.Success<ReturnType<Adding["api"]>>>) =>
      Object.create(api, { writable: { value: api.writable.pipe(Effect.map((list) => list.filter((one) => one.accessRole !== "reader").map((one) => ({ ...one, primary: false, accessRole: "writer" })))) } }) as typeof api;
    const adding: Adding = {
      ...live,
      accounts: Effect.succeed([sharer, MADE_UP_ACCOUNT]),
      api: (address) => (address === sharer ? live.api(MADE_UP_ACCOUNT).pipe(Effect.map((api) => api && sharedWith(api))) : live.api(address)),
    };
    const { calendars } = await Effect.runPromise(writableCalendars(adding));
    expect(calendars).toHaveLength(4);
    expect(new Map(calendars.map((one) => [one.calendar, one.account]))).toEqual(new Map([
      [MADE_UP_ACCOUNT, MADE_UP_ACCOUNT],
      [FAMILY, sharer],
      ["shared-one@group.example.com", MADE_UP_ACCOUNT],
      ["shared-two@group.example.com", MADE_UP_ACCOUNT],
    ]));
    const added = await Effect.runPromise(addEvent(life.module.db!, adding, { calendar: MADE_UP_ACCOUNT, title: "Shared both ways", start: "2026-12-21" }, "albert", Date.now()));
    expect(added).toMatchObject({ account: MADE_UP_ACCOUNT, calendar: "Riley Self" });
  });

  it("lists a calendar its owner reaches only to read under an account that may add to it, still owned, and adds through that account", async () => {
    const live = liveAdding({ statuses: async () => [{ id: "google-calendar", enabled: true } as ConnectorStatus] }, signIns, { base: google.url, tokenUrl: google.tokenUrl, requestsPerMinute: 60_000_000 });
    const sharer = "sharer@example.com";
    type Api = NonNullable<Effect.Success<ReturnType<Adding["api"]>>>;
    const readOnly = (api: Api) => Object.create(api, { scopes: { value: Effect.succeed([]) } }) as Api;
    const sharedWith = (api: Api) =>
      Object.create(api, { writable: { value: api.writable.pipe(Effect.map((list) => list.filter((one) => one.accessRole !== "reader").map((one) => ({ ...one, primary: false, accessRole: "writer" })))) } }) as Api;
    const adding: Adding = {
      ...live,
      accounts: Effect.succeed([MADE_UP_ACCOUNT, sharer]),
      api: (address) => live.api(MADE_UP_ACCOUNT).pipe(Effect.map((api) => api && (address === sharer ? sharedWith(api) : readOnly(api)))),
    };
    const { calendars } = await Effect.runPromise(writableCalendars(adding));
    expect(calendars.find((one) => one.calendar === MADE_UP_ACCOUNT)).toMatchObject({ account: sharer, owned: true, adds: true });
    const added = await Effect.runPromise(addEvent(life.module.db!, adding, { calendar: MADE_UP_ACCOUNT, title: "Read-only owner", start: "2026-12-22" }, "albert", Date.now()));
    expect(added).toMatchObject({ account: sharer });
  });

  it("prefers an account that owns a calendar and may add to it over one it is only shared with, whatever account came before", async () => {
    const live = liveAdding({ statuses: async () => [{ id: "google-calendar", enabled: true } as ConnectorStatus] }, signIns, { base: google.url, tokenUrl: google.tokenUrl, requestsPerMinute: 60_000_000 });
    const sharer = "sharer@example.com";
    const owner = "owner@example.com";
    type Api = NonNullable<Effect.Success<ReturnType<Adding["api"]>>>;
    const readOnly = (api: Api) => Object.create(api, { scopes: { value: Effect.succeed([]) } }) as Api;
    const sharedWith = (api: Api) =>
      Object.create(api, { writable: { value: api.writable.pipe(Effect.map((list) => list.filter((one) => one.accessRole !== "reader").map((one) => ({ ...one, primary: false, accessRole: "writer" })))) } }) as Api;
    const adding: Adding = {
      ...live,
      accounts: Effect.succeed([MADE_UP_ACCOUNT, sharer, owner]),
      api: (address) => live.api(MADE_UP_ACCOUNT).pipe(Effect.map((api) => api && (address === owner ? api : address === sharer ? sharedWith(api) : readOnly(api)))),
    };
    const { calendars } = await Effect.runPromise(writableCalendars(adding));
    expect(calendars.filter((one) => one.calendar === MADE_UP_ACCOUNT)).toEqual([expect.objectContaining({ account: owner, owned: true, adds: true })]);
    const added = await Effect.runPromise(addEvent(life.module.db!, adding, { calendar: MADE_UP_ACCOUNT, title: "Owned twice", start: "2026-12-22" }, "albert", Date.now()));
    expect(added).toMatchObject({ account: owner });
  });

  it("adds nothing to an account signed in to read alone, and asks Google nothing while the connector is off", async () => {
    const client = await connect(writer);
    const before = google.writes.length;
    const asked = { calendar: "Riley Self", title: "Dentist", start: "2026-12-12T10:00", end: "2026-12-12T11:00" };
    // Signed in again, ticking reading alone: its new access token says so.
    google.grants = READ;
    await Effect.runPromise(signIns.setAccount(MADE_UP_ACCOUNT, { ...SIGNED_IN, refreshToken: "1//made-up-read-only" }));
    expect(await call(client, "plans_event_add", asked)).toMatchObject({ isError: true, text: expect.stringContaining(`npm run module -- plans connect ${MADE_UP_ACCOUNT}`) });
    expect(JSON.parse((await call(client, "plans_calendars", {})).text).calendars[0]).toMatchObject({ adds: false });
    google.grants = BOTH;
    calendarOn = false;
    const asked0 = google.requests;
    expect(await call(client, "plans_event_add", asked)).toMatchObject({ isError: true, text: expect.stringContaining("its google-calendar connector is switched off here") });
    expect(await call(client, "plans_calendars", {})).toMatchObject({ isError: true, text: expect.stringContaining("switched off here") });
    expect(await call(client, "plans_event_remove", { event: 3 })).toMatchObject({ isError: true, text: expect.stringContaining("switched off here") });
    calendarOn = true;
    expect([google.writes.length, google.requests]).toEqual([before, asked0]);
    await client.close();
  });

  it("says nothing was changed when the new event was never asked for, its access token not had", async () => {
    const live = liveAdding({ statuses: async () => [{ id: "google-calendar", enabled: true } as ConnectorStatus] }, signIns, { base: google.url, tokenUrl: google.tokenUrl, requestsPerMinute: 60_000_000 });
    let reached = 0;
    const adding: Adding = {
      ...live,
      api: () => Effect.sync(() => {
        if (++reached === 2) google.tokenBlank = 1;
        return new GoogleCalendarApi(SIGNED_IN, { base: google.url, tokenUrl: google.tokenUrl, requestsPerMinute: 60_000_000 });
      }),
    };
    const before = google.writes.length;
    const failed = await Effect.runPromise(Effect.flip(addEvent(life.module.db!, adding, { calendar: "Riley Self", title: "Never asked", start: "2026-12-23" }, "albert", Date.now())));
    expect([reached, google.tokenBlank, google.writes.length]).toEqual([2, 0, before]);
    expect(failed).toMatchObject({ _tag: "UnavailableError", message: "Google's answer holds no access token: nothing was changed by it, try again later" });
  });

  it("lists the calendars of the accounts it can read while another's cannot be read, and adds to those, saying which could not", async () => {
    const live = liveAdding({ statuses: async () => [{ id: "google-calendar", enabled: true } as ConnectorStatus] }, signIns, { base: google.url, tokenUrl: google.tokenUrl, requestsPerMinute: 60_000_000 });
    const revoked = "revoked@example.com";
    const adding: Adding = { ...live, accounts: Effect.succeed([revoked, MADE_UP_ACCOUNT]), api: (address) => (address === revoked ? Effect.fail({ message: "made-up sign-in refused" }) : live.api(address)) };
    const { calendars, unread } = await Effect.runPromise(writableCalendars(adding));
    expect(calendars.map((one) => one.name)).toEqual(["Riley Self", "Family", "Shared", "Shared"]);
    expect(unread).toEqual([{ account: revoked, why: "made-up sign-in refused" }]);
    const db = life.module.db!;
    const added = await Effect.runPromise(addEvent(db, adding, { calendar: "Family", title: "Picnic", start: "2026-12-20" }, "albert", Date.now()));
    expect(added).toMatchObject({ calendar: "Family", account: MADE_UP_ACCOUNT });
    const missing = await Effect.runPromise(Effect.flip(addEvent(db, adding, { calendar: "Elsewhere", title: "Picnic", start: "2026-12-20" }, "albert", Date.now())));
    expect(missing).toMatchObject({ _tag: "UnavailableError", message: expect.stringContaining(`${revoked}'s, which could not be read (made-up sign-in refused)`) });
  });
});
