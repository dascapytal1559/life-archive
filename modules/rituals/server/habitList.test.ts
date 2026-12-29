// The routes the Daily tab writes through (habitList.ts, http.ts), over the made-up store: the habit list read
// with its revisions, a habit added and renamed, a stale change refused in rituals' own words; a tick of today marking a
// habit done at the tap's moment and taking it back; a habit measured in seconds refused; only the page itself may
// post; and a new archive's list empty, its store made at its first habit and by no other write.
import { once } from "node:events";
import { existsSync, renameSync } from "node:fs";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { createServer, request, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { testingLifeArchive, type TestingLifeArchive } from "life-archive/sdk/testing.ts";
import { madeUpRitualsView, writeMadeUpRituals } from "../fixtures/rituals.ts";
import rituals from "../module.ts";
import { RITUALS_HABITS_API, RITUALS_TICK_API, type HabitListAnswer } from "../wire.ts";
import { Effect } from "life-archive/sdk/server.ts";
import { ritualsDashboardAnswer } from "./dashboard.ts";
import { ritualctl } from "./agents.ts";
import { changeHabits, habitListAnswer } from "./habitList.ts";
import { createRitualsApi } from "./http.ts";
import { readRitualsNow, ritualsRoot } from "./view.ts";

const NOW = Date.parse("2026-11-04T03:00:00Z");
let root: string;
let folder: string;
let server: Server;
let port: number;
let life: TestingLifeArchive;
let today: string;

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "life-archive-rituals-habit-list-"));
  folder = join(root, "archive");
  await mkdir(folder, { recursive: true });
  await writeMadeUpRituals(ritualsRoot(folder), NOW);
  today = (await madeUpRitualsView(NOW)).attachments.active_date;
  life = await testingLifeArchive(folder, rituals);
  server = createServer(createRitualsApi(life.module.context, { now: () => NOW }));
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  port = (server.address() as AddressInfo).port;
}, 60_000);

afterAll(async () => {
  await new Promise((resolve) => server.close(resolve));
  life.close();
  await rm(root, { recursive: true, force: true });
});

function ask(path: string, method = "GET", body?: unknown, headers: Record<string, string> = { origin: `http://localhost:${port}` }): Promise<{ status: number; body: any }> {
  return new Promise((resolve, reject) => {
    const out = request(
      { host: "127.0.0.1", port, path, method, headers: { host: `localhost:${port}`, "content-type": "application/json", ...headers } },
      (res) => {
        let text = "";
        res.on("data", (chunk) => (text += chunk));
        res.on("end", () => resolve({ status: res.statusCode!, body: text.startsWith("{") ? JSON.parse(text) : text }));
      },
    );
    out.on("error", reject);
    out.end(body === undefined ? undefined : JSON.stringify(body));
  });
}

const cellOf = (habit: string) => readRitualsNow(folder, NOW)!.daily.rows.find((row) => row.date === today)?.cells[habit];

describe("the habit list's route", () => {
  it("reads the list with each habit's revision, adds a habit, renames it, and refuses a stale change in rituals' words", async () => {
    const read = (await ask(RITUALS_HABITS_API)).body as HabitListAnswer;
    expect(read.state).toBe("ok");
    if (read.state !== "ok") return;
    expect(read.habits.map((habit) => habit.id)).toEqual(["water", "fruit", "yoga", "wall_sit", "diary", "lights_out"]);
    for (const habit of read.habits) expect(habit.revision).toBeGreaterThan(0);
    const added = (await ask(RITUALS_HABITS_API, "POST", { op: "add", name: "Cold shower", measure: "tick" })).body as HabitListAnswer;
    expect(added.state).toBe("ok");
    if (added.state !== "ok") return;
    const shower = added.habits.find((habit) => habit.id === "cold_shower")!;
    expect(shower).toMatchObject({ name: "Cold shower", measure: "tick", position: 6 });
    const renamed = (await ask(RITUALS_HABITS_API, "POST", { op: "change", id: "cold_shower", revision: shower.revision, patch: { name: "Cold rinse" } })).body as HabitListAnswer;
    expect(renamed.state === "ok" && renamed.habits.find((habit) => habit.id === "cold_shower")!.name).toBe("Cold rinse");
    const stale = (await ask(RITUALS_HABITS_API, "POST", { op: "change", id: "cold_shower", revision: shower.revision, patch: { name: "Again" } })).body;
    expect(stale).toMatchObject({ state: "refused", reason: expect.stringMatching(/Revision conflict/) });
    expect((await ask(RITUALS_HABITS_API, "POST", { op: "change", id: "cold_shower", revision: 1, patch: { measure: "seconds" } })).status).toBe(400);
  });

  it("ticks today's habit done at the tap's moment and takes the tick back", async () => {
    expect(cellOf("yoga")?.status).toBe("unreported");
    const done = await ask(RITUALS_TICK_API, "POST", { date: today, habit: "yoga", done: true });
    expect(done.status).toBe(200);
    expect(done.body).toMatchObject({ value: "done" });
    expect(cellOf("yoga")?.status).toBe("done");
    const event = readRitualsNow(folder, NOW)!.events.find((e) => e.date === today && e.habit === "yoga")!;
    // Done at the tap's moment, his own report, and told then too.
    expect(event).toMatchObject({ basis: "user_stated" });
    expect(Date.parse(event.done_at!)).toBe(Math.floor(NOW / 1000) * 1000);
    expect(Date.parse(event.received_at!)).toBe(Math.floor(NOW / 1000) * 1000);
    const back = await ask(RITUALS_TICK_API, "POST", { date: today, habit: "yoga", done: false });
    expect(back.status).toBe(200);
    // Not reported again, never a report of not done.
    expect(cellOf("yoga")?.status).toBe("unreported");
    expect(readRitualsNow(folder, NOW)!.events.some((e) => e.date === today && e.habit === "yoga")).toBe(false);
  });

  it("refuses a habit measured in seconds, a malformed tick, and a post from anywhere but the page", async () => {
    const held = await ask(RITUALS_TICK_API, "POST", { date: today, habit: "wall_sit", done: true });
    expect(held.status).toBe(400);
    expect(JSON.stringify(held.body)).toMatch(/measured in seconds/);
    expect((await ask(RITUALS_TICK_API, "POST", { date: today, habit: "yoga" })).status).toBe(400);
    expect((await ask(RITUALS_TICK_API, "POST", { date: today, habit: "yoga", done: true }, { origin: "https://elsewhere.example" })).status).toBe(403);
    expect((await ask(RITUALS_HABITS_API, "POST", { op: "add", name: "X", measure: "tick" }, { origin: "https://elsewhere.example" })).status).toBe(403);
  });

  it("answers that a change was saved when the list cannot be read after it, and keeps the list when only the calendar's refresh fails", async () => {
    const kept = join(root, "kept");
    await writeMadeUpRituals(ritualsRoot(kept), NOW);
    const store = join(ritualsRoot(kept), "data", "ritual.sqlite3");
    const failing = { folder: kept, calendar: { replace: () => { throw new Error("made-up calendar failure"); } } } as unknown as Parameters<typeof changeHabits>[0];
    const listed = await Effect.runPromise(changeHabits(failing, { op: "add", name: "Cold shower", measure: "tick" }));
    expect(listed.state === "ok" && listed.habits.some((habit) => habit.id === "cold_shower")).toBe(true);
    // The store goes as the calendar is refreshed, after ritualctl made the change: it was made, and the page is told so.
    const going = { folder: kept, calendar: { replace: () => renameSync(store, `${store}.away`) } } as unknown as Parameters<typeof changeHabits>[0];
    const saved = await Effect.runPromise(changeHabits(going, { op: "add", name: "Stretches", measure: "tick" }));
    expect(saved).toMatchObject({ state: "saved", reason: expect.stringMatching(/^Saved, but the list could not be read after it/) });
    renameSync(`${store}.away`, store);
    const after = await Effect.runPromise(habitListAnswer(kept));
    expect(after.state === "ok" && after.habits.some((habit) => habit.id === "stretches")).toBe(true);
  });

  it("makes a new archive's empty store at its first habit, and never replaces a store that has gone", async () => {
    const fresh = join(root, "fresh");
    await mkdir(fresh, { recursive: true });
    const other = await testingLifeArchive(fresh, rituals);
    try {
      // Before any: the tabs are told it is new (nothing to show yet), not that rituals is unavailable.
      expect(await Effect.runPromise(ritualsDashboardAnswer(fresh))).toEqual({ state: "new" });
      expect(await Effect.runPromise(habitListAnswer(fresh))).toEqual({ state: "ok", habits: [] });
      // Any write but a habit's has nothing to act on there: refused, and no store made for it.
      const put = { op: "ritual_put", date: today, patch: {}, request_id: "habit-list-test:put", source_text: "Made-up report." };
      expect(await Effect.runPromise(Effect.flip(ritualctl(fresh, put)))).toMatchObject({ message: expect.stringMatching(/unavailable/) });
      expect(existsSync(ritualsRoot(fresh))).toBe(false);
      const answer = await Effect.runPromise(changeHabits(other.module.context, { op: "add", name: "Glass of water", measure: "tick" }));
      expect(answer).toMatchObject({ state: "ok", habits: [{ id: "glass_of_water", name: "Glass of water" }] });
      expect(existsSync(join(ritualsRoot(fresh), "data", "ritual.sqlite3"))).toBe(true);
      // Its folder there without its store: refused, never a new empty one.
      await rm(join(ritualsRoot(fresh), "data", "ritual.sqlite3"));
      const gone = await Effect.runPromise(changeHabits(other.module.context, { op: "add", name: "Fruit", measure: "tick" }));
      expect(gone).toMatchObject({ state: "refused", reason: expect.stringMatching(/unavailable; no empty replacement was created/) });
    } finally {
      other.close();
    }
  });
});

