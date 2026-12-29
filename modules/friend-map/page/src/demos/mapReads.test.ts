// What the map is drawn from (mapReads.ts: the map, the settings and the tags), over the server's routes
// (archiveHttp.ts, appHttp.ts). The map and the tags are downloaded once for each state of the archive (useArchive.ts's
// keptForVersion): the page's entry, the view and a query run in the page (a backend without `query`, as the demo's) all
// share each answer, asked while it is on its way or after it has come; every change the page is told of
// (archiveChanged) has the next to ask download it again; a failure is not kept (the settings then the defaults, saying
// why, as before); and the archived people a query reveals, which only a backend running queries answers, are asked
// each time. The settings, a file edited by hand, are downloaded for each view: the opening one takes those the entry
// asked for, and every later one asks again. The event stream opens where the handshake says (its `since`), so a page
// load downloads the map once, and a change that landed before the stream opened is told of by it (the server's half
// in ../../../server/changeStream.test.ts).

import { afterAll, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { provideApp } from "../appApi.ts";
import { httpApp } from "../appHttp.ts";
import { provideArchive } from "../archiveApi.ts";
import { httpArchive } from "../archiveHttp.ts";
import { contract, shakeHands, takeContract } from "../contract/handshake.ts";
import { DEFAULT_SETTINGS } from "../settings.ts";
import { archiveChanged, followArchive, onArchiveChanged } from "../useArchive.ts";
import { mapReads, openingReads } from "./mapReads.ts";

const MAP = { people: [], generatedAt: 1, gapDays: 30, archivedCount: 0, groups: [], unlinks: [], catchUps: [], callDays: [] };
const ANSWERS: Record<string, unknown> = {
  "/api/archive/relationships": MAP,
  "/api/archive/tags": [{ name: "climbing", count: 2 }],
  "/api/archive/people": { people: [] },
  "/api/settings": { settings: DEFAULT_SETTINGS, problems: [] },
};

/** The event streams the page opened, as a browser's EventSource (the server's GET /api/archive/events), by address. */
const streams: Array<EventTarget & { url: string }> = [];
class Stream extends EventTarget {
  readonly url: string;
  constructor(url: string) {
    super();
    this.url = url;
    streams.push(this);
  }
  close() {}
}

/** Every path asked of the backend, and the paths that answer with a failure for now. */
const asked: string[] = [];
const down = new Set<string>();
const everything = contract();

beforeAll(() => {
  vi.stubGlobal("document", new EventTarget());
  vi.stubGlobal("EventSource", Stream);
  vi.stubGlobal("fetch", async (url: string) => {
    asked.push(url);
    const body = down.has(url.replace(/\?.*$/, "")) ? undefined : ANSWERS[url.replace(/\?.*$/, "")];
    return body === undefined
      ? new Response(JSON.stringify({ error: "down for a moment" }), { status: 500 })
      : new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
  });
  provideArchive(httpArchive);
  provideApp(httpApp);
});
beforeEach(() => {
  asked.splice(0);
  down.clear();
  takeContract(everything);
  // Whatever an earlier test left kept is of an earlier state of the archive.
  archiveChanged();
});
afterAll(() => {
  takeContract(everything);
  vi.unstubAllGlobals();
});

/** How many times each was asked for, by its path. */
const counted = () => asked.reduce<Record<string, number>>((all, url) => ({ ...all, [url]: (all[url] ?? 0) + 1 }), {});
const ONCE_EACH = { "/api/archive/relationships": 1, "/api/archive/tags": 1, "/api/settings": 1 };

test("the map and the tags are downloaded once, for whoever asks while they are on their way and after they have come", async () => {
  const [[map, , tags], second] = await Promise.all([mapReads(), mapReads()]);
  expect(second[0]).toBe(map);
  expect(second[2]).toBe(tags);
  const later = await mapReads();
  expect(later[0]).toBe(map);
  expect(later[2]).toBe(tags);
  expect(counted()).toEqual({ ...ONCE_EACH, "/api/settings": 3 });
});

test("the opening view takes the settings the entry asked for; a view opened after asks again, so a hand edit shows", async () => {
  ANSWERS["/api/settings"] = { settings: DEFAULT_SETTINGS, problems: [] };
  const opening = openingReads();
  ANSWERS["/api/settings"] = { settings: { ...DEFAULT_SETTINGS, closenessHalfLifeDays: 7 }, problems: [] };
  await opening;
  const [, first] = await mapReads();
  expect(first.settings).toEqual(DEFAULT_SETTINGS);
  expect(counted()).toEqual(ONCE_EACH);
  const [, next] = await mapReads();
  expect(next.settings.closenessHalfLifeDays).toBe(7);
  expect(counted()).toEqual({ ...ONCE_EACH, "/api/settings": 2 });
  ANSWERS["/api/settings"] = { settings: DEFAULT_SETTINGS, problems: [] };
});

test("a query run in the page reads the map already downloaded", async () => {
  takeContract({ ...everything, capabilities: everything.capabilities.filter((capability) => capability !== "query") });
  await mapReads();
  await httpArchive.query("", []);
  expect(counted()).toEqual({ ...ONCE_EACH, "/api/archive/people": 1 });
});

test("a change the page is told of has the next to ask download each again", async () => {
  const before = await mapReads();
  archiveChanged("messages");
  const after = await mapReads();
  after.forEach((answer, i) => expect(answer).not.toBe(before[i]));
  expect(counted()).toEqual({ "/api/archive/relationships": 2, "/api/archive/tags": 2, "/api/settings": 2 });
});

test("a failure is not kept: the next to ask asks again", async () => {
  down.add("/api/archive/relationships");
  down.add("/api/settings");
  await expect(httpArchive.relationships()).rejects.toThrow(/failed \(500\)/);
  // The settings, out of reach, are the defaults, saying why.
  expect((await httpApp.settings()).problems).toEqual([expect.stringMatching(/could not load the settings/)]);
  down.clear();
  await expect(httpArchive.relationships()).resolves.toMatchObject({ gapDays: 30 });
  expect((await httpApp.settings()).problems).toEqual([]);
  expect(counted()).toEqual({ "/api/archive/relationships": 2, "/api/settings": 2 });
});

test("the archived people a query reveals are asked each time, of a backend that runs queries", async () => {
  await mapReads("tag:climbing", true);
  await mapReads("tag:climbing", true);
  expect(counted()["/api/archive/relationships?q=tag%3Aclimbing&reveal=archive"]).toBe(2);
});

test("a page load downloads the map once, and opens the event stream where the handshake says, to hear what landed before it opened", async () => {
  // The handshake (main.tsx), then what its opening view is drawn from, then the stream, once the shell is drawn.
  expect(await shakeHands({ contract: async () => ({ ...everything, since: "7.3" }) })).toBeNull();
  await openingReads();
  const [opened] = await mapReads();
  const reloaded = vi.fn();
  const stopListening = onArchiveChanged(reloaded);
  const stopFollowing = followArchive();
  expect(streams.at(-1)!.url).toBe("/api/archive/events?since=7.3");
  streams.at(-1)!.dispatchEvent(new Event("open"));
  expect(reloaded).not.toHaveBeenCalled();
  expect(counted()).toEqual(ONCE_EACH);
  // A CLI edit after the handshake, before the stream opened: the server, starting from 7.3, tells of it at its first look.
  ANSWERS["/api/archive/relationships"] = { ...MAP, generatedAt: 2 };
  streams.at(-1)!.dispatchEvent(new Event("people"));
  expect(reloaded).toHaveBeenCalledTimes(1);
  const [map] = await mapReads();
  expect(map).not.toBe(opened);
  expect(map.generatedAt).toBe(2);
  stopFollowing();
  stopListening();
  ANSWERS["/api/archive/relationships"] = MAP;
});
