// The Rankings page's routes (http.ts) over a database of the test's own with the made-up Fish board: the boards as the
// page draws them; each write answered with the boards as they now stand (an item placed, an item added, a ranking
// begun on the archive's day, the small hours the day before's); a write that breaks a rule refused with why, and
// nothing kept of it; nothing for another site's page, a write that is not the page's own (no Origin, a body not JSON),
// a write by GET or a read by POST, or an address the module has not.

import { createServer, request, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import type { DatabaseSync } from "node:sqlite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { calendarDayStart } from "life-archive/sdk/server.ts";
import { Context, openModuleDatabase, serve } from "life-archive/sdk/testing.ts";
import { MADE_UP_RANKER, writeMadeUpRankings } from "../fixtures/rankings.ts";
import { ITEMS_URL, PLACE_URL, RANKINGS_API, RANKINGS_URL, type RankingsAnswer } from "../wire.ts";
import { rankingsRoute } from "./http.ts";

let db: DatabaseSync;
let server: Server;
let port: number;

/** What the Rankings page sends with a request: its own site, and with a write its Origin, this server. */
const ownPage = () => ({ "sec-fetch-site": "same-origin", origin: `http://127.0.0.1:${port}` });
/** Noon on 9 December 2026 by the archive's clock (its day begins at 06:00: calendarDayStart), unless a test moves it. */
const NOON = calendarDayStart("2026-12-09") + 6 * 3_600_000;
let clock = NOON;

function call(path: string, method = "GET", body?: unknown, headers: Record<string, string> = ownPage()): Promise<{ status: number; body: Record<string, unknown> & RankingsAnswer }> {
  return new Promise((resolve, reject) => {
    const req = request({ host: "127.0.0.1", port, path, method, headers: { ...(body === undefined ? {} : { "content-type": "application/json" }), ...headers } }, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (chunk: Buffer) => chunks.push(chunk));
      res.on("end", () => resolve({ status: res.statusCode!, body: JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}") }));
    });
    req.on("error", reject);
    req.end(body === undefined ? undefined : JSON.stringify(body));
  });
}

beforeAll(async () => {
  db = openModuleDatabase(":memory:", (await import("./store.ts")).RANKINGS_DATABASE).db;
  writeMadeUpRankings(db, Date.parse("2026-12-09T09:00:00+11:00"));
  server = createServer(serve(Context.empty(), rankingsRoute(db, () => clock)));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  port = (server.address() as AddressInfo).port;
});

afterAll(async () => {
  await new Promise((resolve) => server.close(resolve));
  db.close();
});

const fish = (answer: RankingsAnswer) => answer.boards.find((board) => board.key === "fish")!;
const itemId = (answer: RankingsAnswer, name: string) => fish(answer).items.find((item) => item.name === name)!.id;

describe("the Rankings page's routes", () => {
  it("answer the boards as the page draws them", async () => {
    const { status, body } = await call(RANKINGS_API);
    expect(status).toBe(200);
    expect(body.boards.map((board) => [board.key, board.name, board.items.length, board.rankings.map((ranking) => ranking.ranker.name)])).toEqual([["fish", "Fish", 12, [null, MADE_UP_RANKER]]]);
  });

  it("place an item, answering the boards as they now stand", async () => {
    const before = (await call(RANKINGS_API)).body;
    const you = fish(before).rankings[0]!.ranker.id;
    const { status, body } = await call(PLACE_URL, "POST", { board: "fish", ranker: you, item: itemId(before, "Sardines"), tier: "B", between: "A", note: "on toast" });
    expect(status).toBe(200);
    expect(fish(body).rankings[0]!.places.find((place) => place.item === itemId(before, "Sardines"))).toEqual({ item: itemId(before, "Sardines"), tier: "B", between: "A", note: "on toast" });
  });

  it("add an item to a board, and begin someone's ranking on the day it is asked, every item not ranked yet", async () => {
    const added = await call(ITEMS_URL, "POST", { board: "fish", name: "Garfish" });
    expect(added.status).toBe(200);
    expect(fish(added.body).items.at(-1)!.name).toBe("Garfish");
    const begun = await call(RANKINGS_URL, "POST", { board: "fish", name: "Wren" });
    expect(begun.status).toBe(200);
    expect(fish(begun.body).rankings.map((ranking) => [ranking.ranker.name, ranking.day, ranking.places.length])).toEqual([
      [null, "2026-12-04", 12],
      [MADE_UP_RANKER, "2026-12-07", 11],
      ["Wren", "2026-12-09", 0],
    ]);
  });

  it("refuse a write that breaks a rule, saying why, and keep nothing of it", async () => {
    const before = (await call(RANKINGS_API)).body;
    const mira = fish(before).rankings[1]!.ranker.id;
    const refused = await call(PLACE_URL, "POST", { board: "fish", ranker: mira, item: itemId(before, "Eel"), tier: "S", between: "B", note: null });
    expect(refused.status).toBe(400);
    expect(refused.body.error).toMatch(/the one above or below S: not "B"/);
    expect((await call(ITEMS_URL, "POST", { board: "fish", name: "salmon" })).body.error).toBe("Fish has Salmon already");
    expect((await call(RANKINGS_URL, "POST", { board: "birds", name: "Wren" })).status).toBe(404);
    const you = await call(RANKINGS_URL, "POST", { board: "fish", name: "You" });
    expect([you.status, you.body.error]).toEqual([400, '"You" is the owner\'s own ranking: give the person\'s name']);
    expect((await call(PLACE_URL, "POST", { board: "fish", ranker: "Mira", item: 1, tier: "S" })).status).toBe(400);
    expect((await call(RANKINGS_API)).body).toEqual(before);
  });

  it("answer nothing to another site's page, a write by GET, a read by POST, or an address the module has not", async () => {
    expect((await call(RANKINGS_API, "GET", undefined, { "sec-fetch-site": "cross-site" })).status).toBe(403);
    expect((await call(PLACE_URL, "POST", { board: "fish" }, { origin: "https://elsewhere.example" })).status).toBe(403);
    expect((await call(PLACE_URL)).status).toBe(405);
    expect((await call(RANKINGS_API, "POST", {})).status).toBe(405);
    expect((await call(`${RANKINGS_API}/boards`)).status).toBe(404);
  });

  it("refuse a write that is not the page's own, keeping nothing: one with no Origin, or a body that is not JSON", async () => {
    const before = (await call(RANKINGS_API)).body;
    const write = { board: "fish", name: "Tess" };
    expect((await call(RANKINGS_URL, "POST", write, { "sec-fetch-site": "same-origin" })).status).toBe(403);
    expect((await call(RANKINGS_URL, "POST", write, { ...ownPage(), "content-type": "text/plain" })).status).toBe(400);
    expect((await call(RANKINGS_API)).body).toEqual(before);
  });

  it("date a ranking begun in the small hours the archive's day before, as the calendar's days begin at 06:00", async () => {
    clock = calendarDayStart("2026-12-10") - (5 * 60 + 20) * 60_000;
    try {
      const { body } = await call(RANKINGS_URL, "POST", { board: "fish", name: "Yara" });
      expect(fish(body).rankings.find((ranking) => ranking.ranker.name === "Yara")?.day).toBe("2026-12-09");
    } finally {
      clock = NOON;
    }
  });
});
