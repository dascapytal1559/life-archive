// A stop's link from end to end: the holder (exportBrowser/ownerStop.ts) waiting on its socket, and the archive's server
// in front of it (stop.ts), asked over HTTP as the page asks. Intent, from what its owner approved: the link is random,
// for that stop alone, opens for them alone and not for whatever relays it, and is dead once the stop is over; the note
// names the site that asks, and what another site asks is put to nobody; a tap in
// the site's own app needs no page; nothing is shown or taken while another program is connected to the browser; a code
// typed there clears the site and is said nowhere; and nothing typed at a stop, there or in the window, is left for
// whoever drives the tab next. The site's part is the made-up sign-in's, in Chrome's headless engine
// (fixtures/signInLab.ts), and the phones are made up; the tests above the lab's drive no browser.

import { once } from "node:events";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { createServer, request, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Cause, Effect, Exit, Fiber } from "effect";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, onTestFinished, vi } from "vitest";
import type { ActAnswer, ActsSent, StopAct, StopState } from "../../viewer/stopWire.ts";
import { RunFailed } from "../childProcess.ts";
import type { ExportBrowser } from "../exportBrowser/browser.ts";
import type { OwnersPhones } from "../exportBrowser/ownersPhone.ts";
import { stopLook } from "../exportBrowser/ownersSignIn.ts";
import { type OwnerStop, ownerStop, STOP_SOCKET } from "../exportBrowser/ownerStop.ts";
import type { NoHeadlessBrowser } from "../fixtures/headlessBrowser.ts";
import { inLab, type SignInLab, signInLab } from "../fixtures/signInLab.ts";
import { handler } from "../jsonApi.ts";
import { Notifier } from "../notifier/notifier.ts";
import { hashed, roundBridge } from "../siteHost/remote/bridgeCore.ts";
import { Cdp } from "../siteHost/remote/cdp.ts";
import { stopRoute } from "./stop.ts";

/** The archive's name on a made-up tailnet, and its owner's phone there, at an address set aside for examples: one in Tailscale's own range reads as a real device's to the privacy check. */
const HOST = "archive.tail1234.ts.net";
const PHONE = "192.0.2.7";
const PHONES: OwnersPhones = { origin: `https://${HOST}`, addresses: new Set([PHONE]) };

let lab: SignInLab | NoHeadlessBrowser | undefined;
let folder: string;
let server: Server;
beforeAll(async () => {
  lab = await signInLab();
}, 60_000);
afterAll(() => (lab && "close" in lab ? lab.close() : undefined));
beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), "stop-"));
  const route = await Effect.runPromise(handler(stopRoute(folder, (_req, res) => void res.end("the page"), async () => PHONES)));
  server = createServer((req, res) => void route(req, res)).listen(0, "127.0.0.1");
  await once(server, "listening");
});
afterEach(async () => {
  server.closeAllConnections();
  await new Promise((done) => server.close(done));
  await rm(folder, { recursive: true, force: true });
});

/** The path of a note's link. */
const linkIn = (note: string) => new RegExp(`${PHONES.origin}(/\\S+)`).exec(note)?.[1] ?? "/none";

/** A request to this test's server, as Tailscale Serve hands on the phone's unless `headers` say otherwise (an undefined one is not sent). */
const ask = (method: string, path: string, body: object | null = null, headers: Record<string, string | undefined> = {}) =>
  new Promise<{ status: number; text: string }>((done, fail) => {
    const sent = Object.fromEntries(Object.entries({ host: HOST, "x-forwarded-for": PHONE, "content-type": "application/json", ...headers }).filter(([, value]) => value !== undefined));
    request({ host: "127.0.0.1", port: (server.address() as AddressInfo).port, method, path, agent: false, headers: sent as Record<string, string> }, (answer) => {
      let text = "";
      answer.setEncoding("utf8").on("data", (chunk) => (text += chunk)).on("end", () => done({ status: answer.statusCode!, text }));
    }).on("error", fail).end(body ? JSON.stringify(body) : undefined);
  });
const get = (path: string, headers?: Record<string, string | undefined>) => ask("GET", path, null, headers);
/** What an owner who was shown `site` does. */
const actAt = async (link: string, site: string, ...acts: StopAct[]) => JSON.parse((await ask("POST", `${link}/act`, { site, acts } satisfies ActsSent)).text) as ActAnswer;
const act = (link: string, ...acts: StopAct[]) => actAt(link, SITE.name, ...acts);
const begin = async (link: string) => JSON.parse((await ask("POST", `${link}/begin`, { width: 390, height: 600 })).text) as ActAnswer;
const stateOf = async (link: string, after: number) => JSON.parse((await get(`${link}/state?after=${after}`)).text) as StopState;
/** The stop's state once `right` of it, each change waited for as the page waits. */
const stateWhen = async (link: string, right: (state: StopState) => boolean, after = 0): Promise<StopState> => {
  const state = await stateOf(link, after);
  return right(state) ? state : stateWhen(link, right, state.version);
};

/** The made-up site of a stop that drives no browser. */
const SITE = { name: "Made-up", origins: ["https://login.example.com"], domains: ["example.com"] };
/** Where the lab's tab is, and its site as a stop is given it. */
const at = ({ tab, port, site }: SignInLab): Partial<OwnerStop> & { readonly port: number } => ({ port, targetId: tab.targetId, sites: [{ name: "Made-up", origins: [site.origin], domains: [] }], where: () => tab.where() });

/** A stop's browser when none runs: gone as soon as it is to be quit, with no process of the machine's looked for. */
const NO_BROWSER = { quit: async () => true };

/** A stop waited for, by the browser at `port` (none, unless the lab's): its first note ("" when it ended with none), its link, the note after, and what it said. */
async function stopped(given: Partial<OwnerStop> & { readonly port?: number }) {
  const said: string[] = [];
  const takers: Array<(text: string) => void> = [];
  const [first, after] = [0, 1].map(() => new Promise<string>((done) => void takers.push(done))) as [Promise<string>, Promise<string>];
  const browser: ExportBrowser = { app: "", folder, profile: folder, downloads: folder, port: given.port ?? 0, doorPort: 0 };
  const fiber = Effect.runFork(ownerStop({
    browser, targetId: "made-up", sites: [SITE], where: async () => ({ address: `${SITE.origins[0]}/`, domain: "example.com" }), until: Date.now() + 60_000, lookMs: 20,
    look: async () => "code", guard: async () => {}, phones: async () => PHONES, say: (line) => said.push(line), ...(given.port === undefined && NO_BROWSER), ...given,
  }).pipe(Effect.provideService(Notifier, { note: (_id, text) => Effect.sync(() => takers.shift()?.(text)) })));
  // A test that failed leaves no stop on the tab the next one uses.
  onTestFinished(() => leave(fiber));
  const note = await Promise.race([first, Effect.runPromise(Fiber.await(fiber)).then(() => "")]);
  return { fiber, said, note, link: linkIn(note), after };
}
const leave = async (fiber: Fiber.Fiber<unknown>): Promise<void> => Effect.runPromise(Fiber.interrupt(fiber));

it("opens a stop's page by its own link alone, while it waits: not by one character less, nor an earlier stop's, nor once it is over", async () => {
  let asks: "code" | null = "code";
  const first = await stopped({ look: async () => asks });
  expect((await get(first.link)).text).toBe("the page");
  const [other, never] = await Promise.all([`${first.link.slice(0, -1)}${first.link.endsWith("A") ? "Q" : "A"}`, `/life-archive/stop/${"A".repeat(43)}`].map((path) => get(path)));
  expect([other!.status, never!.status]).toEqual([404, 404]);
  expect(other!.text).toBe(never!.text);
  expect((await ask("POST", `${first.link}/act`, { site: SITE.name, acts: [{ do: "code", code: "482913" }] }, { origin: "https://elsewhere.example" })).status).toBe(403);

  asks = null;
  expect(await Effect.runPromise(Fiber.join(first.fiber))).toEqual({ finished: true });
  expect((await get(first.link)).status).toBe(404);
  const second = await stopped({});
  expect(second.link).not.toBe(first.link);
  expect([(await get(first.link)).status, (await get(second.link)).status]).toEqual([404, 200]);
  await leave(second.fiber);
  expect((await get(second.link)).status).toBe(404);
});

it("opens for the owner's phone alone: a program that read the note, on the archive's machine or another, is shown and given nothing", async () => {
  const { fiber, link } = await stopped({});
  const others = [
    { "x-forwarded-for": undefined },
    { "x-forwarded-for": "192.0.2.1" },
    { "x-forwarded-for": `${PHONE}, 192.0.2.1` },
    { host: "127.0.0.1:4691" },
  ];
  for (const headers of others) {
    const answers = [await get(link, headers), await get(`${link}/state?after=0`, headers), await ask("POST", `${link}/act`, { site: SITE.name, acts: [{ do: "done" }] }, headers)];
    expect(answers.map((answer) => answer.status), JSON.stringify(headers)).toEqual([404, 404, 404]);
    expect(answers[0]!.text).toContain("This opens on your phone");
  }
  expect((await stateOf(link, 0)).asks).toBe("code");
  await leave(fiber);
});

it("tells its owner of the site the tab is at, asks nobody for what any other asks, and takes nothing while the tab is at one", async () => {
  const other = { name: "Made-up too", origins: ["https://www.example.org"], domains: ["example.org"] };
  const ELSEWHERE = { address: "https://elsewhere.example/login", domain: "elsewhere.example" };
  let where: { address: string; domain: string } | null = ELSEWHERE;
  const given: Partial<OwnerStop> = { sites: [SITE, other], where: async () => where ?? Promise.reject(new Error("the page does not say")) };
  for (const from of [ELSEWHERE, null]) {
    where = from;
    const none = await stopped(given);
    expect([none.note, await Effect.runPromise(Fiber.join(none.fiber))]).toEqual(["", { finished: false }]);
  }

  where = { address: "https://id.example.org/", domain: "example.org" };
  const { fiber, link, note } = await stopped(given);
  expect(note).toMatch(/^Made-up too asks for a code/);
  where = ELSEWHERE;
  const gone = await stateWhen(link, (state) => state.held !== null);
  expect(gone.held).toBe("The page has gone to another site (elsewhere.example), so nothing is shown or taken here until it is back at Made-up too.");
  expect(await act(link, { do: "code", code: "482913" })).toEqual({ problem: "Nothing was sent." });
  where = { address: "https://verify.example.com/", domain: "example.com" };
  expect(await stateWhen(link, (state) => state.held === null, gone.version)).toMatchObject({ site: "Made-up" });
  await leave(fiber);
});

it("is not over because the page the tab went on to asks nothing: only once its own site asks nothing more", async () => {
  const HERE = { address: `${SITE.origins[0]}/`, domain: "example.com" };
  let where: typeof HERE | null = HERE;
  let looks = 0;
  let asks: "code" | "gone" | "puzzle" | null = "code";
  const { fiber, link } = await stopped({
    where: async () => (looks++, where ?? Promise.reject(new Error("the page does not say"))),
    // The tab goes on while the page is being read.
    look: async () => (asks === "gone" ? ((where = { address: "https://elsewhere.example/", domain: "elsewhere.example" }), null) : asks),
  });
  asks = "gone";
  const gone = await stateWhen(link, (state) => state.held !== null || state.phase !== "waiting");
  expect(gone).toMatchObject({ phase: "waiting", held: expect.stringMatching(/^The page has gone to another site/) });
  // Nor is what it asks there taken for what its own site does.
  for (const [at, there] of [[where, "puzzle"], [null, null]] as const) {
    [where, asks] = [at, there];
    const before = looks;
    await vi.waitFor(() => expect(looks).toBeGreaterThan(before + 3));
    expect(await stateOf(link, 0)).toMatchObject({ phase: "waiting", asks: "code" });
  }
  where = HERE;
  expect(await Effect.runPromise(Fiber.join(fiber))).toEqual({ finished: true });
});

it("makes no page for a tap in the site's own app, and makes one when the site asks for a code after all", async () => {
  let asks: "app" | "code" = "app";
  const tap = await stopped({ look: async () => asks });
  expect(tap.note).toMatch(/^Made-up waits for you to approve the sign-in in its own app/);
  expect(tap.note).not.toContain("http");
  expect(existsSync(join(folder, STOP_SOCKET))).toBe(false);
  asks = "code";
  expect((await get(linkIn(await tap.after))).status).toBe(200);
  await leave(tap.fiber);
});

it("tells its owner of what is asked now alone, however long the inbox was gone: never of what was asked before it, nor while the tab is away, nor with a page or a window for a tap", async () => {
  const other = { name: "Made-up too", origins: ["https://www.example.org"], domains: ["example.org"] };
  const HOME = { address: "https://login.example.com/", domain: "example.com" };
  const AWAY = { address: "https://elsewhere.example/login", domain: "elsewhere.example" };
  const TOO = { address: "https://www.example.org/", domain: "example.org" };
  const TAP = /^Made-up waits for you to approve the sign-in in its own app, for the captain\. They tap it there, and need nothing else\. It waits/;
  for (const [phones, code, puzzle] of [
    [PHONES, /^Made-up asks for a code: https:/, /^Made-up too shows a puzzle to solve: https:/],
    [null, /^Made-up asks for a code, for the captain\. They finish it in the export browser's window/, /^Made-up too shows a puzzle to solve, for the captain\. They finish it in the export browser's window/],
  ] as const) {
    let now: { where: { address: string; domain: string }; asks: "app" | "code" | "puzzle" | null; leaves?: true } = { where: HOME, asks: "app" };
    let takes = false;
    let tried: string[] = [];
    const taken: string[] = [];
    let looks = 0;
    /** The tab went away during the look, and is back by the next. */
    let left = false;
    const fiber = Effect.runFork(ownerStop({
      browser: { app: "", folder, profile: folder, downloads: folder, port: 0, doorPort: 0 }, targetId: "made-up", sites: [SITE, other], where: async () => (left ? AWAY : now.where), until: Date.now() + 60_000, lookMs: 5, noteAgainMs: 5,
      look: async () => ((left = now.leaves === true), now.asks ?? Promise.reject(new Error("the page does not answer"))),
      guard: async () => void ((left = false), looks++), phones: async () => phones, say: () => {}, ...NO_BROWSER,
    }).pipe(Effect.provideService(Notifier, { note: (_id, text) => Effect.suspend(() => {
      tried.push(text);
      if (takes) taken.push(text);
      return takes ? Effect.void : Effect.fail(new RunFailed({ message: "no inbox" }));
    }) })));
    onTestFinished(() => leave(fiber));
    /** What is tried from the second look after a change to the tenth: a look, and a try, may be under way as it comes. */
    const triedAt = async (next: typeof now) => {
      now = next;
      const settled = looks + 2;
      await vi.waitFor(() => expect(looks).toBeGreaterThanOrEqual(settled), { interval: 1, timeout: 20_000 });
      tried = [];
      await vi.waitFor(() => expect(looks).toBeGreaterThanOrEqual(settled + 8), { interval: 1, timeout: 20_000 });
      return tried;
    };
    const only = (texts: string[], right: RegExp) => {
      expect(texts.length).toBeGreaterThan(0);
      expect(texts.filter((text) => !right.test(text))).toEqual([]);
    };
    only(await triedAt({ where: HOME, asks: "app" }), TAP);
    expect(await triedAt({ where: AWAY, asks: "app" })).toEqual([]);
    expect(await triedAt({ where: HOME, asks: "app", leaves: true })).toEqual([]);
    only(await triedAt({ where: HOME, asks: "code" }), code);
    expect(await triedAt({ where: AWAY, asks: "code" })).toEqual([]);
    only(await triedAt({ where: HOME, asks: "app" }), TAP);
    // From one site to the other at once: each try from the change on names what its site asks.
    tried = [];
    now = { where: TOO, asks: "puzzle" };
    await vi.waitFor(() => expect(tried.some((text) => puzzle.test(text))).toBe(true), { interval: 1, timeout: 20_000 });
    expect(tried.filter((text) => !TAP.test(text) && !puzzle.test(text))).toEqual([]);

    // Not looked at there yet: what the site before it asked is said of it neither in a note nor on the page.
    const link = linkIn(tried.at(-1)!);
    await triedAt({ where: HOME, asks: "app" });
    expect(await triedAt({ where: TOO, asks: null })).toEqual([]);
    if (phones) expect(await stateOf(link, 0)).toMatchObject({ site: "Made-up too", asks: null });

    // The inbox is back as the tab is away: told once it is back at a site of the stop's, once of the tap and once of the other way, which does for a tap as well.
    await triedAt({ where: AWAY, asks: "app" });
    takes = true;
    for (const [next, right] of [[AWAY, null], [HOME, TAP], [HOME, null]] as const) {
      await triedAt({ where: next, asks: "app" });
      expect(taken.splice(0).map((text) => right?.test(text))).toEqual(right ? [true] : []);
    }
    for (const [asks, right] of [["code", code], ["app", null], ["code", null]] as const) {
      await triedAt({ where: HOME, asks });
      expect(taken.splice(0).map((text) => right?.test(text))).toEqual(right ? [true] : []);
    }
    await leave(fiber);
  }
});

it("tells its owner, of a company's sites that ask in turn, only what a round's reader read there just now: nothing of one that asks nothing yet or no longer, and each one's own tap once, unless they have a page or the window; and is over once one page asked nothing twice running", async () => {
  const [HOME, TOO] = [["Made-up", "https://login.example.com/", "example.com"], ["Made-up too", "https://www.example.org/", "example.org"]] as const;
  const other = { name: TOO[0], origins: ["https://www.example.org"], domains: [TOO[2]] };
  type Turn = readonly [at: typeof HOME | typeof TOO, asks: "app" | "code" | null | "unread", goes?: typeof TOO];
  /** A round's stop whose model said it waits for a tap, the page as each of `turns` says at one look after another (`goes`: the tab goes on there during it): the notes its inbox kept (one for an id) since the turn `inboxFrom`, what its page said at the end of each look, and how it had ended by the last (null: it had not). */
  const round = async (phones: OwnersPhones | null, turns: readonly Turn[], { from = turns[0]!, inboxFrom = 0 }: { from?: Turn; inboxFrom?: number } = {}) => {
    let [[, address, domain], asks, goes] = from;
    const look = await stopLook({ url: async () => address, ownersAsk: async () => (goes && ([, address, domain] = goes), asks === "unread" ? Promise.reject(new Error("the page does not answer")) : asks), asksPassword: async () => false }, "app");
    const notes = new Map<string, string>();
    let link = "/none";
    let turned = -1;
    let go = () => {};
    let came = () => {};
    const fiber = Effect.runFork(ownerStop({
      browser: { app: "", folder, profile: folder, downloads: folder, port: 0, doorPort: 0 }, targetId: "made-up", sites: [SITE, other], where: async () => ({ address, domain }), look, until: Date.now() + 60_000, lookMs: 5, noteAgainMs: 1,
      guard: () => new Promise<void>((next) => ((go = next), came())), phones: async () => phones, say: () => {}, ...NO_BROWSER,
    }).pipe(Effect.provideService(Notifier, { note: (id, text) => Effect.suspend(() => {
      if (turned < inboxFrom) return Effect.fail(new RunFailed({ message: "no inbox" }));
      if (!notes.has(id)) notes.set(id, text);
      link = text.includes(PHONES.origin) ? linkIn(text) : link;
      return Effect.void;
    }) })));
    onTestFinished(() => leave(fiber));
    const over = Effect.runPromise(Fiber.await(fiber)).then((exit) => (Exit.isSuccess(exit) ? exit.value : "failed"));
    const nextLook = () => Promise.race([over, new Promise<null>((done) => (came = () => done(null)))]);
    let ended = await nextLook();
    const shown: Array<readonly [string, string | null]> = [];
    for (const turn of turns) {
      [[, address, domain], asks, goes] = turn;
      turned++;
      const looked = nextLook();
      go();
      ended = await looked;
      if (link !== "/none" && ended === null) shown.push(await stateOf(link, 0).then((state) => [state.site, state.asks] as const));
    }
    await leave(fiber);
    return { notes: [...notes.values()].map((text) => text.split(/[,:]/)[0]), shown, ended };
  };
  const [TAP, TAP_TOO] = [HOME, TOO].map(([name]) => `${name} waits for you to approve the sign-in in its own app`);
  for (const phones of [PHONES, null]) {
    const over = { shown: [], ended: { finished: true } };
    const waits = { shown: [], ended: null };
    // Once its site asked for a tap, the next one asks nothing: read twice before that is the end of it.
    expect(await round(phones, [[HOME, "app"], [TOO, null], [TOO, null]])).toEqual({ notes: [TAP], ...over });
    // Twice at one page, with nothing between: a page on its way to another, or one not read, says nothing of either.
    expect(await round(phones, [[HOME, "app"], [HOME, null], [HOME, "unread"], [HOME, null]])).toEqual({ notes: [TAP], ...waits });
    expect(await round(phones, [[HOME, "app"], [HOME, null], [HOME, "unread"], [HOME, null], [HOME, null]])).toEqual({ notes: [TAP], ...over });
    expect(await round(phones, [[HOME, "app"], [HOME, null], [TOO, null]])).toEqual({ notes: [TAP], ...waits });
    // The inbox is back as the page asks nothing, or is not read: the tap it asked for before is asked of nobody, until it is asked again.
    for (const then of [null, "unread"] as const) {
      expect(await round(phones, [[HOME, "app"], [HOME, then]], { inboxFrom: 1 })).toEqual({ notes: [], ...waits });
      expect(await round(phones, [[HOME, "app"], [HOME, then], [HOME, "app"]], { inboxFrom: 1 })).toEqual({ notes: [TAP], ...waits });
    }
    // What the round said of a page that could not be read is no word of the next page.
    expect(await round(phones, [[HOME, null], [TOO, null], [TOO, null]])).toEqual({ notes: [TAP], ...over });
    expect(await round(phones, [[TOO, null], [TOO, null]], { from: [HOME, null] })).toEqual({ notes: [], ...over });
    // Read as the tab went on, it is not known whose it is.
    expect(await round(phones, [[HOME, "app", TOO], [HOME, null]], { from: [HOME, null] })).toEqual({ notes: [], ...waits });
    expect(await round(phones, [[HOME, "app"], [TOO, "app"], [TOO, "app"], [HOME, "app"], [TOO, "app"]])).toEqual({ notes: [TAP, TAP_TOO], ...waits });
    // The first look at a code makes the page, and the second tells of it.
    expect(await round(phones, [[HOME, "code"], [HOME, "code"], [TOO, null], [TOO, "app"], [TOO, "app"], [HOME, "app"]])).toEqual({
      notes: ["Made-up asks for a code"],
      shown: phones ? [["Made-up", "code"], ["Made-up too", null], ["Made-up too", "app"], ["Made-up too", "app"], ["Made-up", "app"]] : [],
      ended: null,
    });
  }
});

it("makes no page when the owner has no phone it could open on: the note names the browser's window", async () => {
  const { fiber, note } = await stopped({ phones: async () => null });
  expect(note).toMatch(/^Made-up asks for a code/);
  expect(note).toContain("the export browser's window");
  expect(note).not.toContain("http");
  expect(existsSync(join(folder, STOP_SOCKET))).toBe(false);
  await leave(fiber);
});

it("shows nothing and takes nothing while another program is connected to the browser", async () => {
  // Port 0 answers no DevTools: had the view been opened, the answer would say the browser did not take it.
  const { fiber, link } = await stopped({ guard: async () => { throw new Error("another program is connected"); } });
  expect(await stateOf(link, 0)).toMatchObject({ phase: "waiting", picture: null, held: expect.stringMatching(/^Another program is connected/) });
  expect(await act(link, { do: "code", code: "482913" })).toEqual({ problem: "Nothing was sent." });
  const last = stateOf(link, 99);
  await leave(fiber);
  expect(await last).toMatchObject({ phase: "ended", picture: null });
});

it("does nothing sent after Done: it was meant for the page that asked, not for the one there now", async () => {
  // Port 0 again: a code that was tried would be answered with the browser's own failure.
  const { fiber, link } = await stopped({});
  expect(await act(link, { do: "done" }, { do: "code", code: "482913" })).toEqual({ problem: "The site still asks for something." });
  await leave(fiber);
});

const page = inLab(() => lab);
/** The lab's tab at the made-up site's `stop`, and that stop waited for. */
const stopAt = async (here: SignInLab, stop: string, given: Partial<OwnerStop> = {}) => {
  const { open, tab } = here;
  await open(`shape=stop&stop=${stop}`);
  // The site draws what it asks a moment after its page is there.
  await vi.waitFor(async () => expect(await tab.ownersAsk()).toBe("code"), { timeout: 10_000 });
  return stopped({ ...at(here), look: () => tab.ownersAsk(), ...given });
};

page("a code typed in the plain box clears the site, and is said nowhere", async (here) => {
  const { fiber, link, said, note } = await stopAt(here, "code");
  expect(await begin(link)).toEqual({ problem: null });
  expect(await act(link, { do: "code", code: "482913" })).toEqual({ problem: null });
  expect(await Effect.runPromise(Fiber.join(fiber))).toEqual({ finished: true });
  expect(here.received()).toEqual([{ what: "code", value: "482913" }, { what: "cleared", value: "code" }]);
  expect(`${said.join("\n")}${note}`).not.toMatch(/482913/);
});

// Finding who is connected to the browser takes up to seconds, and the tab goes on meanwhile.
page("nothing typed is put in once the tab has gone on during the check before it, to another site or to another of the stop's own", async (here) => {
  for (const [address, held] of [["https://elsewhere.example/login", /^The page has gone to another site \(elsewhere\.example\)/], ["https://www.example.org/login", /^The page has gone on to Made-up too\./]] as const) {
    let where = { address: here.site.origin, domain: "" };
    let going = false;
    const { fiber, link } = await stopAt(here, "code", {
      lookMs: 60_000, sites: [...at(here).sites!, { name: "Made-up too", origins: ["https://www.example.org"], domains: ["example.org"] }],
      where: async () => where, guard: async () => void (going && (where = { address, domain: "" })),
    });
    await begin(link);
    const { cdp, sessionId } = here.tab.devtools();
    await cdp.send("Runtime.evaluate", { expression: `document.querySelector("input").focus()` }, sessionId);
    going = true;
    // Typing is checked once, so the tab goes on during the one check there is; the code after it is refused as held.
    for (const one of [{ do: "type", text: "4829" }, { do: "code", code: "482913" }] as const) expect(await act(link, one)).toEqual({ problem: "Nothing was sent." });
    expect((await stateOf(link, 0)).held).toMatch(held);
    expect(Object.values(await here.values())).toEqual([""]);
    expect(here.received()).toEqual([]);
    await leave(fiber);
  }
});

// The owner's page names who receives what they type there, and the look at the tab changes that name by itself.
page("what is done at one site is never put in once the page names another, though the look has let that one in since", async (here) => {
  const origin = here.site.origin;
  let where = { address: origin, domain: "" };
  let mine = false;
  let go = () => {};
  const hold = new Promise<void>((now) => (go = now));
  let checked = () => {};
  const checking = new Promise<void>((now) => (checked = now));
  // One picture, and no other until the tab is asked for one once it has moved, so no check of a picture sees the move before the look does.
  let casts = 0;
  let frames = 0;
  let moved = false;
  let drawn = false;
  const { on, send } = Cdp.prototype;
  const pictures = vi.spyOn(Cdp.prototype, "on").mockImplementation(function (this: Cdp, method, session, hear) {
    return on.call(this, method, session, method !== "Page.screencastFrame" ? hear : (frame) => void ((frames++ === 0 || drawn) && hear(frame)));
  });
  const asked = vi.spyOn(Cdp.prototype, "send").mockImplementation(function (this: Cdp, method, ...rest) {
    if (method === "Page.startScreencast") (casts++, (drawn = moved));
    return send.call(this, method, ...rest);
  });
  onTestFinished(() => (pictures.mockRestore(), asked.mockRestore()));
  const { fiber, link } = await stopAt(here, "code", {
    sites: [...at(here).sites!, { name: "Made-up too", origins: ["https://www.example.org"], domains: ["example.org"] }],
    where: async () => where,
    // The check just after something typed is said to go in is that thing's own: it alone is slow, and the look goes on.
    typing: { typed: () => void (mine = true), handBack: async () => {} },
    guard: async () => {
      if (!mine) return;
      mine = false;
      checked();
      await hold;
    },
  });
  await begin(link);
  const { cdp, sessionId } = here.tab.devtools();
  await cdp.send("Runtime.evaluate", { expression: `document.querySelector("input").focus()` }, sessionId);
  const shown = await stateWhen(link, (state) => state.picture !== null);
  // The view asks for one more by itself once its picture has settled.
  await vi.waitFor(() => expect(casts).toBe(2), { timeout: 10_000 });
  const typed = act(link, { do: "type", text: "4829" });
  await checking;
  const queued = act(link, { do: "code", code: "482913" });
  moved = true;
  where = { address: "https://www.example.org/login", domain: "" };
  // Nor is the picture of the first, or its host, kept under the second's name.
  expect(await stateWhen(link, (state) => state.site !== "Made-up", shown.version)).toMatchObject({ site: "Made-up too", held: null, picture: null, at: null });
  const later = act(link, { do: "done" });
  go();
  const problem = "The page has gone on to Made-up too, so nothing was sent.";
  expect(await Promise.all([typed, queued, later])).toEqual([{ problem }, { problem }, { problem }]);
  expect(Object.values(await here.values())).toEqual([""]);
  expect(here.received()).toEqual([]);

  expect(await stateWhen(link, (state) => state.picture !== null)).toMatchObject({ site: "Made-up too", at: "www.example.org" });
  expect(await actAt(link, "Made-up too", { do: "type", text: "4829" })).toEqual({ problem: null });
  await vi.waitFor(async () => expect(Object.values(await here.values())).toEqual(["4829"]));
  await leave(fiber);
});

/** Whether there is red, green and blue in `jpeg`'s last corner, as the browser draws it. */
const corner = async ({ tab }: SignInLab, jpeg: string) => {
  const { cdp, sessionId } = tab.devtools();
  return ((await cdp.send("Runtime.evaluate", { awaitPromise: true, returnByValue: true, expression: `(async () => {
    const image = new Image(); image.src = "data:image/jpeg;base64,${jpeg}"; await image.decode();
    const ink = Object.assign(document.createElement("canvas"), { width: image.width, height: image.height }).getContext("2d"); ink.drawImage(image, 0, 0);
    return [...ink.getImageData(image.width - 5, image.height - 5, 1, 1).data].slice(0, 3).map((part) => part > 128);
  })()` }, sessionId)) as { result: { value: boolean[] } }).result.value;
};

// Chrome's own yes to each does not say that the picture goes on, and the last one drawn is kept through a new beginning:
// only a change of the page's made after both shows it. Each beginning draws the page once as well, so one change is not enough.
page("the picture asked for as it settles and by the phone at once goes on for both", async (here) => {
  let gated = false;
  let stops = 0;
  const held: Array<() => void> = [];
  const { send } = Cdp.prototype;
  const asked = vi.spyOn(Cdp.prototype, "send").mockImplementation(function (this: Cdp, method, ...rest) {
    if (gated && method === "Page.stopScreencast") stops++;
    return send.call(this, method, ...rest);
  });
  onTestFinished(() => void asked.mockRestore());
  const { fiber, link } = await stopAt(here, "code", {
    lookMs: 60_000,
    // The check before a picture is begun, which comes once the one before is stopped, waits for the other's.
    guard: async () => {
      if (stops === 0) return;
      stops--;
      await new Promise<void>((go) => held.push(go));
    },
  });
  onTestFinished(() => held.forEach((go) => go()));
  expect(await begin(link)).toEqual({ problem: null });
  await stateWhen(link, (state) => state.picture !== null);
  gated = true;
  await vi.waitFor(() => expect(held).toHaveLength(1), { timeout: 10_000 });
  const again = begin(link);
  await vi.waitFor(() => expect(held).toHaveLength(2), { timeout: 10_000 });
  gated = false;
  for (const go of held) go();
  expect(await again).toEqual({ problem: null });
  const { cdp, sessionId } = here.tab.devtools();
  let shown = await stateOf(link, 0);
  for (const [colour, parts] of [["#f00", [true, false, false]], ["#0f0", [false, true, false]], ["#00f", [false, false, true]], ["#ff0", [true, true, false]]] as const) {
    await cdp.send("Runtime.evaluate", { expression: `document.documentElement.style.background = "${colour}"` }, sessionId);
    await vi.waitFor(async () => {
      shown = await stateOf(link, shown.version);
      expect(await corner(here, shown.picture!), colour).toEqual(parts);
    }, { timeout: 10_000 });
  }
  await leave(fiber);
});

page("a stop that ends as a code goes in sends none of it", async (here) => {
  let hold: Promise<void> | null = null;
  let asked = () => {};
  const held = new Promise<void>((now) => (asked = now));
  const { fiber, link } = await stopAt(here, "code", { guard: async () => { if (hold) (asked(), await hold); } });
  let go = () => {};
  hold = new Promise<void>((now) => (go = now));
  const answer = act(link, { do: "code", code: "482913" });
  await held;
  // A page that watches: one that never asked is not waited for as the stop ends.
  const last = stateOf(link, (await stateOf(link, 0)).version);
  const left = leave(fiber);
  expect(await last).toMatchObject({ phase: "ended" });
  go();
  expect(await answer).toEqual({ problem: "This stop is over, so nothing was sent." });
  await left;
  expect(here.received()).toEqual([]);
});

page("the picture comes back by itself once the other program is gone, though the page has not changed", async (here) => {
  let other = true;
  const { fiber, link } = await stopAt(here, "code", { guard: async () => { if (other) throw new Error("another program is connected"); } });
  expect(await begin(link)).toEqual({ problem: null });
  for (const _ of ["the first time", "again"]) {
    other = false;
    const shown = await stateWhen(link, (state) => state.held === null && state.picture !== null);
    other = true;
    // Nor the host of the picture it had: the tab may be at another once it is back.
    expect(await stateWhen(link, (state) => state.held !== null, shown.version)).toMatchObject({ picture: null, at: null });
  }
  await leave(fiber);
});

page("a tab the browser stopped answering for is shown again before anything is taken from it as it was", async (here) => {
  const { fiber, link } = await stopAt(here, "code");
  await begin(link);
  const shown = await stateWhen(link, (state) => state.picture !== null);
  // The tab may be drawn once more before the browser stops answering.
  const next = stateWhen(link, (state) => state.at === null, shown.version);
  let read = () => {};
  const lostRead = new Promise<void>((now) => (read = now));
  const send = Cdp.prototype.send;
  const failing = vi.spyOn(Cdp.prototype, "send").mockImplementation(async function (this: Cdp, method, ...rest) {
    if (method === "Input.insertText") throw new Error("the browser went away");
    // Not drawn anew before what the page has until then is read.
    if (method === "Page.startScreencast") await lostRead;
    return send.call(this, method, ...rest);
  });
  onTestFinished(() => failing.mockRestore());
  onTestFinished(() => read());
  const answered = act(link, { do: "type", text: "4829" });
  const lost = await next;
  read();
  expect(lost.picture).toBeNull();
  expect(await answered).toEqual({ problem: "The browser did not take that. Try again." });
  expect(await stateWhen(link, (state) => state.picture !== null, lost.version)).toMatchObject({ at: new URL(here.site.origin).host });
  await leave(fiber);
});

/** What the framed code box holds, which the page itself cannot look into. */
const framedText = async ({ values }: SignInLab) => (await values("iframe"))["Verification code"];
/** Where that box is, once it is there and the tab is drawn, as its owner first sees it, in the page's own pixels and as a share of the picture. */
const framedBox = async (here: SignInLab, link: string) => {
  // A tap sent sooner may land in the page around the frame: the phone's page takes none before it has a picture.
  await begin(link);
  await stateWhen(link, (state) => state.picture !== null);
  await vi.waitFor(async () => expect(await framedText(here)).toBe(""), { timeout: 10_000 });
  const { cdp, sessionId } = here.tab.devtools();
  // The box is 100 across and 97 down in the made-up site's frame.
  const { result } = (await cdp.send("Runtime.evaluate", { expression: `(({ x, y }) => ({ x: x + 100, y: y + 97, wide: innerWidth, tall: innerHeight }))(document.querySelector("iframe").getBoundingClientRect())`, returnByValue: true }, sessionId)) as { result: { value: { x: number; y: number; wide: number; tall: number } } };
  const { x, y, wide, tall } = result.value;
  await vi.waitFor(async () => {
    await cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y }, sessionId);
    expect(await here.overFramedBox()).toBe(true);
  }, { timeout: 10_000 });
  return { x, y, tap: { do: "tap", x: x / wide, y: y / tall } as const };
};

page("a code goes into a frame of another site's once its box is tapped, and into none before", async (here) => {
  const { fiber, link } = await stopAt(here, "framed-code");
  const { tap } = await framedBox(here, link);
  const code = { do: "code", code: "482913" } as const;
  expect((await act(link, code)).problem).toMatch(/^No single box for a code/);
  expect(await act(link, tap, code)).toEqual({ problem: null });
  await vi.waitFor(() => expect(here.received()).toContainEqual({ what: "code", value: "482913" }), { timeout: 10_000 });
  await leave(fiber);
});

page("half a code left in a frame's box when the wait ends is gone from the tab before anyone else reads it", async (here) => {
  const { fiber, link } = await stopAt(here, "framed-code");
  expect(await act(link, (await framedBox(here, link)).tap)).toEqual({ problem: null });
  // Typed once the box has the focus, as its owner sees it do: Chrome says a tap was taken before the frame has it.
  await vi.waitFor(async () => expect(await here.tab.focusedFrame()).not.toBeNull(), { timeout: 10_000 });
  expect(await act(link, { do: "type", text: "4829" })).toEqual({ problem: null });
  await vi.waitFor(async () => expect(await framedText(here)).toBe("4829"), { timeout: 10_000 });
  await leave(fiber);
  expect(await here.tab.url()).toBe("about:blank");
  expect(JSON.stringify(await here.tab.read(null, null, () => false))).not.toContain("4829");
});

page("a frame that could not be watched is taken for one its owner typed in, though the page removed it since: a finished stop's tab is cleared all the same", async (here) => {
  const send = Cdp.prototype.send;
  let own: string | undefined;
  // The tab's own page is watched first, and each frame of another site's by a session of its own.
  const failing = vi.spyOn(Cdp.prototype, "send").mockImplementation(function (this: Cdp, method, params, sessionId) {
    if (method === "Page.addScriptToEvaluateOnNewDocument" && sessionId !== (own ??= sessionId)) return Promise.reject(new Error("the frame is busy"));
    return send.call(this, method, params, sessionId);
  });
  onTestFinished(() => failing.mockRestore());
  const { cdp, sessionId } = here.tab.devtools();
  for (const removed of [false, true]) {
    own = undefined;
    let asks: "code" | null = "code";
    const { fiber, link } = await stopAt(here, "framed-code", { look: async () => asks });
    const { x, y } = await framedBox(here, link);
    // Typed in the browser's own window.
    for (const type of ["mousePressed", "mouseReleased"]) await cdp.send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 }, sessionId);
    await vi.waitFor(async () => expect(await here.tab.focusedFrame()).not.toBeNull(), { timeout: 10_000 });
    await cdp.send("Input.insertText", { text: "4829" }, sessionId);
    await vi.waitFor(async () => expect(await framedText(here)).toBe("4829"), { timeout: 10_000 });
    // The page may have taken what was typed there into itself by then.
    if (removed) await cdp.send("Runtime.evaluate", { expression: `document.querySelector("iframe").remove()` }, sessionId);
    asks = null;
    expect(await Effect.runPromise(Fiber.join(fiber))).toEqual({ finished: true });
    expect(await here.tab.url(), `the frame ${removed ? "removed" : "there"}`).toBe("about:blank");
  }
});

page("asks before each picture whether another program is connected, and shows nothing from then on, though the page never stops changing and the next look is far off", async (here) => {
  let other = false;
  let asked = 0;
  const { fiber, link } = await stopAt(here, "code", { lookMs: 60_000, guard: async () => { asked++; if (other) throw new Error("another program is connected"); } });
  const { cdp, sessionId } = here.tab.devtools();
  await cdp.send("Runtime.evaluate", { expression: `document.body.append(document.createElement("output")); setInterval(() => (document.querySelector("output").textContent = Date.now()), 30)` }, sessionId);
  await begin(link);
  let shown = await stateWhen(link, (state) => state.picture !== null);
  let pictures = 1;
  for (; pictures < 15; pictures++) shown = await stateWhen(link, (state) => state.picture !== null, shown.version);
  expect(asked).toBeGreaterThanOrEqual(pictures);
  other = true;
  const held = await stateWhen(link, (state) => state.held !== null, shown.version);
  // The page goes on changing, and no change of it is told.
  const later = stateOf(link, held.version);
  await leave(fiber);
  expect([held.picture, (await later).phase]).toEqual([null, "ended"]);
});

/** The lab's tab at a made-up page of `html`, its code box with the focus, and a stop at it that `finish` ends. */
const askAt = async (here: SignInLab, html: string, given: Partial<OwnerStop> = {}) => {
  const { open, tab } = here;
  let asks: "code" | null = "code";
  await open(`shape=html&html=${encodeURIComponent(html)}`);
  await vi.waitFor(async () => expect(await tab.ownersAsk()).toBe("code"), { timeout: 10_000 });
  const stop = await stopped({ ...at(here), look: async () => asks, ...given });
  const { cdp, sessionId } = tab.devtools();
  await cdp.send("Runtime.evaluate", { expression: `document.querySelector("#code").focus()` }, sessionId);
  return {
    ...stop,
    /** Typed in the browser's own window: by another way than the page on the phone. */
    type: (text: string) => cdp.send("Input.insertText", { text }, sessionId),
    finish: async () => {
      asks = null;
      expect(await Effect.runPromise(Fiber.join(stop.fiber))).toEqual({ finished: true });
    },
  };
};
const CODE_BOX = `<label>Enter the code we sent you <input id="code" oninput="const code = this.value; this.value = ''; %"></label><p id="said"></p>`;

page("a picture drawn before the tab went on is not shown as the page it went to, whether the tab goes on as the picture is asked about or as it is on its way", async (here) => {
  const { origin } = here.site;
  const other = origin.replace("127.0.0.1", "localhost");
  const { cdp, sessionId } = here.tab.devtools();
  let going: "asked about" | "on its way" | null = null;
  const goesOn = async () => {
    going = null;
    await here.open(`${other}/i/flow/login?shape=password-only`);
  };
  const on = Cdp.prototype.on;
  let view: Cdp | undefined;
  let went = () => {};
  const late = vi.spyOn(Cdp.prototype, "on").mockImplementation(function (this: Cdp, method, session, hear) {
    if (method === "Page.screencastFrame") {
      view = this;
      return on.call(this, method, session, (frame) => {
        if (going !== "on its way") return hear(frame);
        // Chrome sends it after it says that the tab went on.
        void Promise.all([new Promise<void>((now) => (went = now)), goesOn()]).then(() => hear(frame));
      });
    }
    return on.call(this, method, session, method !== "Page.frameNavigated" ? hear : (gone) => {
      hear(gone);
      if (view === this || view === undefined) went();
    });
  });
  onTestFinished(() => late.mockRestore());
  for (const when of ["asked about", "on its way"] as const) {
    const { fiber, link } = await askAt(here, `<style>html { background: #f00 }</style><label>Enter the code we sent you <input id="code"></label><output></output>`, {
      lookMs: 60_000, sites: [{ name: "Made-up", origins: [origin, other], domains: [] }],
      guard: async () => (going === "asked about" ? goesOn() : undefined),
    });
    // Drawn anew all the time, so each check from the first picture on is of a picture.
    await cdp.send("Runtime.evaluate", { expression: `setInterval(() => (document.querySelector("output").textContent = Date.now()), 30)` }, sessionId);
    await begin(link);
    let before = await stateWhen(link, (state) => state.picture !== null);
    // Laid out for the phone, the page is blank there until it is painted.
    while ((await corner(here, before.picture!))[1]) before = await stateWhen(link, (state) => state.picture !== null, before.version);
    expect([before.at, await corner(here, before.picture!)], when).toEqual([new URL(origin).host, [true, false, false]]);
    going = when;
    const after = await stateWhen(link, (state) => state.picture !== null && state.at !== before.at, before.version);
    expect([after.at, await corner(here, after.picture!)], when).toEqual([new URL(other).host, [true, true, true]]);
    await leave(fiber);
  }
});

page("a round goes on with none of what its owner typed at a finished stop, in the window as well, wherever the page repeats it", async (here) => {
  for (const repeats of ["document.getElementById('said').textContent = code", "document.title = code", "location.hash = code", "location.href = '/i/flow/login?shape=html&html=' + code"]) {
    let asks: "code" | null = "code";
    await here.open(`shape=html&html=${encodeURIComponent(CODE_BOX.replace("%", repeats))}`);
    await vi.waitFor(async () => expect(await here.tab.ownersAsk()).toBe("code"), { timeout: 10_000 });
    let stop: Awaited<ReturnType<typeof stopped>> | undefined;
    const round = roundBridge({
      name: "made-up-bridge", folder, rules: { pages: {}, open: [here.site.origin], logins: {}, files: { instagram: /^export-[a-z]+\.zip$/ } },
      downloads: { list: async () => [], find: () => null, keep: hashed, told: { downloads: "made up", report: "" } },
      tab: async () => here.tab, logins: { login: () => { throw new Error("no login in this test"); } }, say: () => {},
      ownerStop: () => async () => Effect.runPromise(Fiber.join((stop = await stopped({ ...at(here), look: async () => asks })).fiber)),
    });
    await round.call("report", { kind: "needs-user", platform: "instagram", stop: "code" });
    await vi.waitFor(() => expect(stop).toBeDefined());
    const { cdp, sessionId } = here.tab.devtools();
    // On another page than the one the stop began at, for some.
    if (repeats.startsWith("location")) await here.open(here.site.page(`shape=html&html=${encodeURIComponent(CODE_BOX.replace("%", repeats))}`));
    await vi.waitFor(async () => expect(await here.tab.ownersAsk()).toBe("code"), { timeout: 10_000 });
    await cdp.send("Runtime.evaluate", { expression: `document.querySelector("#code").focus()` }, sessionId);
    await cdp.send("Input.insertText", { text: "4829" }, sessionId);
    const repeated = async () => ((await cdp.send("Runtime.evaluate", { expression: "`${document.title} ${location.href} ${document.body?.textContent}`", returnByValue: true }, sessionId)) as { result: { value: string } }).result.value;
    await vi.waitFor(async () => expect(await repeated(), repeats).toContain("4829"), { timeout: 10_000 });
    asks = null;
    await vi.waitFor(async () => expect(await round.call("wait", { seconds: 1 })).toMatchObject({ captain: "finished" }), { timeout: 10_000 });
    expect(await round.call("read_page", { query: "4829" }), repeats).toMatchObject({ nodes: [] });
    expect(await here.tab.url()).toBe("about:blank");
  }
});

page("a finished stop's tab stays as it is when nothing was typed there: a box ticked is no typing", async (here) => {
  const stop = await askAt(here, `<label>Enter the code we sent you <input id="code"></label><input value="4000 0012 3456"><input type="checkbox" style="position: fixed; inset: 0 auto auto 0; width: 90px; height: 90px; margin: 0" onchange="document.title = 'ticked'">`);
  const { cdp, sessionId } = here.tab.devtools();
  for (const type of ["mousePressed", "mouseReleased"]) await cdp.send("Input.dispatchMouseEvent", { type, x: 40, y: 40, button: "left", clickCount: 1 }, sessionId);
  const title = async () => ((await cdp.send("Runtime.evaluate", { expression: "document.title", returnByValue: true }, sessionId)) as { result: { value: string } }).result.value;
  await vi.waitFor(async () => expect(await title()).toBe("ticked"));
  await stop.finish();
  expect(await here.tab.url()).toMatch(/shape=html/);
});

// The gift card check's: it presses the page's button once its puzzle is solved, by an answer typed in or not.
page("a finished stop leaves its tab, typed in or not, to a caller that closes it itself", async (here) => {
  const stop = await askAt(here, `<label>Enter the code we sent you <input id="code"></label>`, { typing: null });
  await stop.type("4829");
  await stop.finish();
  expect(await here.tab.url()).toMatch(/shape=html/);
});

it("a tab that can neither be cleared nor quit fails the stop, finished or not, so whoever waits for it never goes on", async () => {
  // Port 0 answers no DevTools, so nothing can be cleared there.
  for (const finishes of [true, false]) {
    let asks: "code" | null = "code";
    const { fiber } = await stopped({ look: async () => asks, until: Date.now() + 1000, quit: async () => false });
    if (finishes) asks = null;
    const exit = await Effect.runPromise(Fiber.await(fiber));
    expect(Exit.hasDies(exit) && String(Cause.squash(exit.cause))).toContain("the browser would not quit");
  }
});
