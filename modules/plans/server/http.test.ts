// The two buttons in a plan's drawer (http.ts, went.ts), over the made-up plans and the made-up shared calendar, as the
// page asks for them. The captain's approved plan (21 December 2026): "'I went' and 'Did not go' in a plan's drawer, with
// undo", which bring back an event left out with nothing to back it, or take one off.

import { mkdtemp, rm } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { Context, serve, setClock, testingLifeArchive, type TestingLifeArchive } from "life-archive/sdk/testing.ts";
import { writeMadeUpPlans, writeMadeUpSharedCalendar } from "../fixtures/plans.ts";
import plansModule from "../module.ts";
import { PLANS, PLANS_API, wentUrl, type WentAnswer } from "../wire.ts";
import { plansRoute } from "./http.ts";
import type { PlanRows } from "./plans.ts";
import { hisWordsOn } from "./words.ts";

setClock({ timeZone: "Australia/Melbourne", locale: "en-AU" });

let root: string;
let life: TestingLifeArchive;
let server: Server;
let base: string;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), `${PLANS}-http-`));
  life = await testingLifeArchive(root, plansModule);
  writeMadeUpPlans(life.module.db!, root);
  writeMadeUpSharedCalendar(life.module.db!, root);
  const rows: PlanRows = { db: life.module.db!, unprovenFrom: () => "2000-01-01", backedOnly: [{ calendar: "Riley and Ada" }] };
  server = createServer(serve(Context.empty(), plansRoute(rows, life.module.context.calendar)));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterEach(async () => {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  life.close();
  await rm(root, { recursive: true, force: true });
});

const idOf = (title: string) => (life.module.db!.prepare("SELECT id FROM plan WHERE title = ?").get(title) as { id: number }).id;
const standing = (title: string) => life.archive.calendar.sink.rowsOf(PLANS).find((row) => row.facts.title === title)?.facts.standing;
const asked = async (plan: number) => ((await (await fetch(base + wentUrl(plan))).json()) as WentAnswer).said;
const press = (step: string, body: object, headers: Record<string, string> = {}) => fetch(`${base}${PLANS_API}/${step}`, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });

it("bring back an event left out, take it off, and undo each, its words kept from a look for its venue", async () => {
  const concert = idOf("Choir concert");
  expect(await asked(concert)).toEqual({ went: null, by: null, journalDay: null });
  expect(await (await press("went", { plan: concert, went: "yes" })).json()).toEqual({ said: { went: "yes", by: "page", journalDay: null } });
  expect(standing("Choir concert")).toBe("confirmed");
  // A look for its venue that found none stands: nothing he pressed names one.
  expect([...hisWordsOn(life.module.db!, [concert]).keys()]).toEqual([]);
  await press("went", { plan: concert, went: "no" });
  expect(standing("Choir concert")).toBe("missed");
  expect(await (await press("went/undo", { plan: concert })).json()).toMatchObject({ said: { went: "yes", by: "page" } });
  expect(await (await press("went/undo", { plan: concert })).json()).toMatchObject({ said: { went: null } });
  expect(standing("Choir concert")).toBe("planned");
});

it("take nothing back but what he pressed, say nothing of an event yet to begin, and answer no page but the archive's own", async () => {
  const [dinner, games] = [idOf("Dinner with Ada Sample"), idOf("Games night")];
  expect(await asked(dinner)).toMatchObject({ went: "yes", by: "agent" });
  expect((await press("went/undo", { plan: dinner })).status).toBe(400);
  expect(await asked(dinner)).toMatchObject({ went: "yes", by: "agent" });
  expect(await asked(games)).toBeNull();
  expect((await press("went", { plan: games, went: "yes" })).status).toBe(400);
  expect((await press("went", { plan: dinner, went: "no" }, { origin: "https://elsewhere.example" })).status).toBe(403);
  expect(await asked(dinner)).toMatchObject({ went: "yes" });
});
