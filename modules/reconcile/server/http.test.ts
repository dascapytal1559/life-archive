// The day reconcile's routes (http.ts) and its tools at the agents' door (agents.ts), over a store in memory and the
// made-up day with stand-ins for the AI and the modules it reads (../testing/standIns.ts): its commands taken from this
// Mac alone, never from a page; what it did on a day and on one event, for the archive's own pages and no other site's;
// a photo taken out of its event; every day with a conflict still open listed; a conflict settled from the page and
// from an agent, once; and the nightly switch.

import { createServer, request, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { DatabaseSync } from "node:sqlite";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { Context, Effect, serve, wallClock } from "life-archive/sdk/server.ts";
import { AiService, NO_AI } from "life-archive/sdk/testing.ts";
import { madeUpDayAi, MADE_UP_LUNCH } from "../fixtures/madeUpDay.ts";
import { ExerciseSessions, JournalDays, LogbookEntries, PhotoPictures, type ExerciseSession, type LoggedEntry } from "../services.ts";
import { standInCalendar, standInJournal, standInLogbook, standInPhotos, standInWorkouts, type MadeUpPhoto } from "../testing/standIns.ts";
import { dayPath, daysPath, entryPath, RECONCILE_API, type DayPlan, type DayRunShown, type EntrySources, type ReconcileDay, type ReconcileDays } from "../wire.ts";
import { reconcileAgents } from "./agents.ts";
import { RECONCILE_DATABASE } from "./db.ts";
import { ReconcileHere } from "./here.ts";
import { reconcileRoute } from "./http.ts";

const DAY = "2026-12-14";
const TIMES = ["10:05", "12:40", "16:20", "19:05", "19:08", "19:12", "19:45", "06:55", "15:40"];
const PHOTOS: MadeUpPhoto[] = TIMES.map((time, at) => ({ id: `MADE-UP-DAY-${String(at).padStart(2, "0")}`, taken: wallClock(DAY, time) }));
const DINNER: LoggedEntry = { key: { module: "logbook", origin: "logbook", nativeId: "entry/7" }, kind: "meal", what: "Dinner", day: DAY, time: "19:00", at: wallClock(DAY, "19:00"), timeBasis: "user_stated", toldAt: 1, note: "A made-up note: miso salmon with a green salad." };
const RUN: ExerciseSession = {
  key: { module: "exercise", origin: "polar", nativeId: "MadeUpRecent0" }, copies: [{ module: "exercise", origin: "polar", nativeId: "MadeUpRecent0" }],
  family: "run", start: wallClock(DAY, "06:41"), end: wallClock(DAY, "07:13"),
};

let server: Server;
let port: number;
let here: ReconcileHere;
let services: Context.Context<never>;
const logbook = standInLogbook([{ ...DINNER }]);
const calendar = standInCalendar({ times: { MadeUpRecent0: RUN.start }, entries: logbook.entries });

const PAGE = { "sec-fetch-site": "same-origin" };
interface Answer { status: number; body: unknown }
function call(path: string, { method = "GET", headers = PAGE as Record<string, string>, body = undefined as unknown } = {}): Promise<Answer> {
  return new Promise((resolve, reject) => {
    const text = body === undefined ? undefined : JSON.stringify(body);
    const req = request({ host: "127.0.0.1", port, path, method, headers: { ...headers, ...(text === undefined ? {} : { "content-type": "application/json" }) } }, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (chunk: Buffer) => chunks.push(chunk));
      res.on("end", () => resolve({ status: res.statusCode!, body: JSON.parse(Buffer.concat(chunks).toString("utf8") || "null") }));
    });
    req.on("error", reject);
    req.end(text);
  });
}
const command = (name: string, body: unknown) => call(`${RECONCILE_API}/${name}`, { method: "POST", headers: {}, body });

beforeAll(async () => {
  // A run stamps the clock's time, and one at or after its day's close (when the next calendar day begins) is the day
  // done (schedule.ts, dayDone). Pinned to the made-up day's evening, the runs here are of a day not yet done on any date.
  vi.useFakeTimers({ now: wallClock(DAY, "22:00"), toFake: ["Date"] });
  const db = new DatabaseSync(":memory:");
  for (const step of RECONCILE_DATABASE.migrations) db.exec(step);
  here = new ReconcileHere(db, NO_AI, () => Effect.die("never looked"), calendar, () => {});
  here.standIn(madeUpDayAi);
  const photos = standInPhotos(PHOTOS);
  const journal = Effect.runSync(Effect.gen(function* () { return yield* JournalDays; }).pipe(Effect.provide(standInJournal({ [DAY]: `# A made-up day\n\n${MADE_UP_LUNCH}\n` }))));
  services = Context.make(AiService, NO_AI).pipe(
    Context.add(LogbookEntries, logbook.service), Context.add(PhotoPictures, photos.service), Context.add(JournalDays, journal),
    Context.add(ExerciseSessions, standInWorkouts([RUN]).service),
  ) as Context.Context<never>;
  server = createServer(serve(services as never, reconcileRoute(() => here, calendar as never)));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  port = (server.address() as AddressInfo).port;
});

afterAll(async () => {
  await new Promise((resolve) => server.close(resolve));
  vi.useRealTimers();
});

describe("the reconcile's routes", () => {
  it("take its commands from this Mac alone: never from a page, and only as a POST", async () => {
    expect((await call(`${RECONCILE_API}/run`, { method: "POST", body: { day: DAY } })).status).toBe(403);
    expect((await call(`${RECONCILE_API}/nightly`, { method: "POST", headers: { origin: `http://127.0.0.1:${port}` }, body: { on: true } })).status).toBe(403);
    expect((await call(`${RECONCILE_API}/run`, { headers: {} })).status).toBe(405);
    expect((await command("run", { day: "yesterday" })).status).toBe(400);
    expect(logbook.added).toEqual([]);
  });

  it("answer a dry run's plan with nothing done, then a run's counts, and the nightly switch", async () => {
    const would = await command("run", { day: DAY, dryRun: true });
    expect(would.status).toBe(200);
    expect((would.body as DayPlan).counts).toMatchObject({ joined: 4, alone: 0, conflicts: 1 });
    expect(logbook.added).toEqual([]);
    const ran = await command("run", { day: DAY });
    expect(ran.body as DayRunShown).toMatchObject({ day: DAY, joined: 4, alone: 0, attached: 1, conflicts: 1, error: null, done: false });
    expect((await command("nightly", { on: "yes" })).status).toBe(400);
    expect((await command("nightly", { on: true })).body).toEqual({ nightly: true });
    const days = (await call(daysPath())).body as ReconcileDays;
    expect(days).toMatchObject({ nightly: true, days: [{ day: DAY, run: { day: DAY, joined: 4, conflicts: 1 }, open: 1 }] });
    await command("nightly", { on: false });
  });

  it("show the archive's own pages a day's events with their sources and its conflicts, and an event's sources; another site's page nothing", async () => {
    expect((await call(dayPath(DAY), { headers: { "sec-fetch-site": "cross-site" } })).status).toBe(403);
    const day = (await call(dayPath(DAY))).body as ReconcileDay;
    expect(day.events.map((event) => [event.kind, event.label, event.confidence, event.sources.filter((one) => one.role === "attached").length])).toEqual([
      ["exercise", "A made-up event", null, 1],
      ["meal", "Dinner", "agree", 4],
    ]);
    expect(day.events[1]!.sources.find((one) => one.role === "attached")!.photo).toEqual({ id: "MADE-UP-DAY-03", taken: wallClock(DAY, "19:05"), thumb: "/made-up/thumb/MADE-UP-DAY-03" });
    expect(day.conflicts).toEqual([expect.objectContaining({ kind: "meal", answers: [expect.objectContaining({ answer: "one" }), expect.objectContaining({ answer: "two" })], photos: [expect.objectContaining({ id: "MADE-UP-DAY-01" })] })]);
    const sources = (await call(entryPath(DINNER.key))).body as EntrySources;
    expect(sources.sources.filter((one) => one.role === "attached").map((one) => one.photo!.id)).toEqual(["MADE-UP-DAY-03", "MADE-UP-DAY-04", "MADE-UP-DAY-05", "MADE-UP-DAY-06"]);
  });

  it("take a photo out of its event at his word, and keep it out", async () => {
    const salmon = (((await call(dayPath(DAY))).body as ReconcileDay).events[1]!.sources).find((one) => one.photo?.id === "MADE-UP-DAY-05")!;
    expect((await call(`${RECONCILE_API}/sources/${salmon.id}/remove`, { method: "POST", headers: { "sec-fetch-site": "cross-site" } })).status).toBe(403);
    const after = await call(`${RECONCILE_API}/sources/${salmon.id}/remove`, { method: "POST" });
    expect(after.status).toBe(200);
    expect((after.body as ReconcileDay).events[1]!.sources.map((one) => one.photo?.id)).not.toContain("MADE-UP-DAY-05");
    expect((await call(`${RECONCILE_API}/sources/${salmon.id}/remove`, { method: "POST" })).status).toBe(404);
    await command("run", { day: DAY });
    expect(here.store.keptOut("meal").has("MADE-UP-DAY-05")).toBe(true);
    expect(here.store.linksOn(DAY).map((link) => link.uuid)).not.toContain("MADE-UP-DAY-05");
  });

  // An entry made a medical report is kept off every page (the captain, 28 December 2026: "for medical reporting we don't show on calendar").
  it("show none of his held words of an entry kept off the calendar, on its day or its own, and show them again once it is put back", async () => {
    const words = "The made-up salmon was too salty.";
    const { item } = here.store.held.hold({ id: "made-up-held", asks: words }, { words, about: "", day: DAY, time: null, timeBasis: null, toldAt: 1 }, "made-up-agent", 1);
    here.store.held.place(item!, DINNER.key, "joined", 2);
    const shown = async () => [JSON.stringify((await call(dayPath(DAY))).body), JSON.stringify((await call(entryPath(DINNER.key))).body)].map((page) => page.includes(words));
    expect(await shown()).toEqual([true, true]);
    calendar.gone.add(DINNER.key.nativeId);
    expect(await shown()).toEqual([false, false]);
    calendar.gone.delete(DINNER.key.nativeId);
    expect(await shown()).toEqual([true, true]);
    here.store.held.remove({ id: "made-up-held-off", asks: words }, item!.id, 3);
  });

  it("list every day with a conflict still open beside the days run, one with no run (its plans alone run) too, each by what waits now", async () => {
    const told = { went: "yes" as const, words: "Went to the made-up talk.", source: "journal" as const, saidAt: 4, planId: 3 };
    const plan = { module: "plans", origin: "plans", nativeId: "plan/3" };
    here.store.keepConflicts("2026-06-01", ["plan"], [{ kind: "plan", day: "2026-06-01", event: plan, photos: [], title: "Made-up talk", told, data: "his phone 3.2 km away" }], 5);
    const days = (await call(daysPath())).body as ReconcileDays;
    expect(days.days.map((one) => [one.day, one.run?.day ?? null, one.open])).toEqual([[DAY, DAY, 1], ["2026-06-01", null, 1]]);
    const june = (await call(dayPath("2026-06-01"))).body as ReconcileDay;
    expect(june).toMatchObject({ run: null, conflicts: [expect.objectContaining({ kind: "plan" })] });
    here.store.answer(june.conflicts[0]!.id, "went", plan);
    expect(((await call(daysPath())).body as ReconcileDays).days.map((one) => one.day)).toEqual([DAY]);
  });
});

describe("the reconcile's tools", () => {
  const tools = () => reconcileAgents(() => here, calendar).tools;
  const run = (name: string, input: Record<string, unknown>) =>
    Effect.runPromise(Effect.exit((tools().find((tool) => tool.name === name)!.run as unknown as (input: unknown) => Effect.Effect<Record<string, unknown>, Error, never>)(input)).pipe(Effect.provide(services)));

  it("say how each day went, a day that never ran too, with the conflicts to ask and their photos' ids; at most fourteen days", async () => {
    const answer = await run("reconcile_day", { from: DAY, to: "2026-12-15" });
    expect(answer._tag).toBe("Success");
    const { days } = (answer as unknown as { value: { days: Array<Record<string, unknown>> } }).value;
    expect(days[0]).toMatchObject({ day: DAY, ran: true, done: false, error: null, conflicts: [expect.objectContaining({ kind: "meal", photos: [{ id: "MADE-UP-DAY-01", taken: expect.stringMatching(/^2026-12-14T12:40/) }] })] });
    expect(days[1]).toEqual({ day: "2026-12-15", ran: false, conflicts: [] });
    expect((await run("reconcile_day", { from: "2026-12-01", to: "2026-12-20" }))._tag).toBe("Failure");
    expect(tools().find((tool) => tool.name === "reconcile_settle")!.access).toBe("write");
    expect(tools().find((tool) => tool.name === "reconcile_day")!.access).toBe("facts");
  });

  it("settle a conflict at his word, once, and keep his words out of the call log", async () => {
    const [conflict] = here.store.conflictsOn(DAY).filter((one) => one.answer === null);
    const settleTool = tools().find((tool) => tool.name === "reconcile_settle")!;
    expect(settleTool.scope!({ conflict: conflict!.id, answer: "one", words: "It was the made-up noodle place." } as never, 0)).toEqual({ conflict: conflict!.id, answer: "one" });
    expect((await run("reconcile_settle", { conflict: conflict!.id, answer: "went" }))._tag).toBe("Failure");
    expect(await run("reconcile_settle", { conflict: conflict!.id, answer: "one", words: "It was the made-up noodle place." })).toMatchObject({ _tag: "Success", value: { conflict: conflict!.id, day: DAY, kind: "meal", answered: "one" } });
    expect(logbook.added.at(-1)!.entry).toMatchObject({ what: "Lunch", time: "12:40", note: MADE_UP_LUNCH });
    expect((await run("reconcile_settle", { conflict: conflict!.id, answer: "two" }))._tag).toBe("Failure");
    expect((await call(`${RECONCILE_API}/conflicts/${conflict!.id}/settle`, { method: "POST", body: { answer: "two" } })).status).toBe(400);
    expect((await call(`${RECONCILE_API}/conflicts/999/settle`, { method: "POST", body: { answer: "two" } })).status).toBe(404);
  });
});
