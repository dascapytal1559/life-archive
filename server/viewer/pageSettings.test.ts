import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { Effect } from "effect";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { serve } from "../jsonApi.ts";
import { archiveServer } from "../archive/server.ts";
import { SETTINGS_API, type PageSettings } from "../../viewer/wire.ts";
import { MODULE_LIST_API, type ModulesAnswer } from "../../viewer/modulesWire.ts";
import { moduleListRoute, pageSettingsRoute } from "./pageSettings.ts";

const SETTINGS: PageSettings = {
  timeZone: "Asia/Tokyo", locale: "en-AU", mapLanguage: "en",
  modules: { health: false, garden: true }, moduleSettings: { garden: { url: "https://garden.example/" } },
  coreOnly: null,
};

/** The made-up answer the module list route makes at each request, counted. */
let asked = 0;
const ANSWER = (): ModulesAnswer => ({ sdk: "1.5.0", started: `2026-11-19T08:00:0${asked++}.000Z`, coreOnly: null, attention: "none", modules: [], removed: [] }) as unknown as ModulesAnswer;

describe("GET /life-archive/api/settings", () => {
  let server: Server;
  let origin: string;

  beforeAll(async () => {
    const context = await Effect.runPromise(Effect.context<never>());
    const unavailable = () => {
      throw new Error("not this route");
    };
    server = archiveServer({
      hosts: [],
      viewer: { api: unavailable, page: unavailable, settings: serve(context, pageSettingsRoute(SETTINGS)), moduleList: serve(context, moduleListRoute(ANSWER)) },
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  it("answers what the page opens on, with no archive behind it", async () => {
    const res = await fetch(`${origin}${SETTINGS_API}`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(SETTINGS);
  });

  it("only reads, and only for its own page", async () => {
    expect((await fetch(`${origin}${SETTINGS_API}`, { method: "POST" })).status).toBe(405);
    expect((await fetch(`${origin}${SETTINGS_API}`, { headers: { "sec-fetch-site": "cross-site" } })).status).toBe(403);
  });
});

describe("GET /life-archive/api/modules", () => {
  let server: Server;
  let origin: string;

  beforeAll(async () => {
    const context = await Effect.runPromise(Effect.context<never>());
    const unavailable = () => {
      throw new Error("not this route");
    };
    server = archiveServer({ hosts: [], viewer: { api: unavailable, page: unavailable, moduleList: serve(context, moduleListRoute(ANSWER)) } });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  it("answers the core's own route, made afresh at each request, with no archive behind it", async () => {
    const first = (await (await fetch(`${origin}${MODULE_LIST_API}`)).json()) as ModulesAnswer;
    const second = (await (await fetch(`${origin}${MODULE_LIST_API}`)).json()) as ModulesAnswer;
    expect(first.attention).toBe("none");
    expect(second.started).not.toBe(first.started);
  });

  it("only reads, and only for its own page", async () => {
    expect((await fetch(`${origin}${MODULE_LIST_API}`, { method: "POST" })).status).toBe(405);
    expect((await fetch(`${origin}${MODULE_LIST_API}`, { headers: { "sec-fetch-site": "cross-site" } })).status).toBe(403);
  });
});
