// The site host's browser, as a session (session.ts) drives it: one tab, read from its accessibility tree (outline.ts),
// never its page's source. Two ways to have it:
//
//   launch   a Chromium of the session's own, on a display of its own, with a profile made in its work folder and
//            thrown away with it: the logged-out visits'
//   attach   the signed-in set's Chromium, already running in its own container (browserd.ts) with the profile its
//            sign-ins live in, reached through its DevTools forwarder; the session takes its tab, and leaves the
//            browser running when it ends. Its downloads go to the folder the two containers share.
//
// What a tab does: open an address, show its outline (and its picture), click a node of it, and, attached, sign in
// with a site's saved login (login.ts): the sign-in loop (signIn.ts) reads what the page asks for and answers it, only
// on the addresses that login is for, never handing its value to anyone. Plain TypeScript run by Node's own type
// stripping, with no package (session.ts says why).

import { type ChildProcess, spawn } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import type { Readable, Writable } from "node:stream";
import { type Box, codeRow, type Dialog, kindOf, NOT_BOXES, type Seen, usable, type Want } from "./asks.ts";
import { type CardFilled, type CardRule, fillCard, type OneTimeCard } from "./cardFill.ts";
import { Cdp, type CdpDeadlines, forwarderToken, Refused, TOKEN_HEADER } from "./cdp.ts";
import { centre, Frame } from "./frame.ts";
import type { SavedLogin } from "./login.ts";
import { actionable, type AxNode, dialogLabel, matching, type Outline, outline } from "./outline.ts";
import { ownersAsk, type OwnersAsk, type PageWords } from "./ownerAsks.ts";
import { look, type Look, type SealedFor, SIGN_IN_TIMES, signIn, type SignInAnswer, type SignInOptions, type SignInPage, type Where } from "./signIn.ts";

/** How long a navigation waits for the page's load before it answers anyway. */
const NAVIGATE_WAIT_MS = 20_000;
/** The most boxes of a page the sign-in reader takes: a page of more is read by its first ones. */
const MAX_BOXES = 300;
/** How long a local browser's page is given to draw a frame as it is taken, before the browser is refused. */
const FRAME_WAIT_MS = 3000;
/** How long a stopped page's requests are given to be said ended before its tab is sent on: one busy in a script says nothing. */
const STOP_WAIT_MS = 1000;
/** How long a tab is given to reach about:blank. */
const BLANK_WAIT_MS = 5000;
/** How long a page is given to say where it is: one that holds everything up with a question of its own (confirm) says nothing. */
const WHERE_WAIT_MS = 5000;
/** The words of a dialog's button that sends a password box no form holds, as a person reads them. */
const SEND_WORDS = ["continue", "submit", "confirm", "done", "next", "log in"];
/** The keys pressKey presses, as DevTools takes them. */
const KEYS = { Enter: { windowsVirtualKeyCode: 13, text: "\r" }, Backspace: { windowsVirtualKeyCode: 8, text: "" }, Tab: { windowsVirtualKeyCode: 9, text: "" } } as const;
const CHROMIUM = process.env.SITE_CHROMIUM ?? "/usr/bin/chromium";
const DISPLAY = ":99";

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** A tab's requests that carry a body, as Tab.watchRequests watches them. */
export interface RequestWatch {
  /** No request is taken in from now; those taken in already are still watched until they end. */
  readonly stop: () => void;
  /** How many of them have not ended. */
  readonly going: () => number;
  /** Once every one of them has ended (a redirect's last hop with it), or `ms` have passed: whether they all did. */
  readonly settled: (ms: number) => Promise<boolean>;
  /**
   * The page's requests cancelled and the tab sent to about:blank. Two kinds go on all the same: a beacon, still counted
   * as going, and one of a page the tab had left already, still counted too. A fetch the page asked to outlive it
   * (keepalive) also goes on, but Chrome says it ended and marks it in no way, so it is counted as ended.
   */
  readonly cancel: () => Promise<void>;
  /** Nothing more watched. */
  readonly end: () => void;
}

/** Chromium's flags for both kinds: no sync, no saved passwords, no first-run questions. */
export const CHROMIUM_FLAGS = [
  "--lang=en-US",
  "--no-first-run",
  "--no-default-browser-check",
  "--disable-sync",
  "--password-store=basic",
  "--disable-features=Translate,MediaRouter,OptimizationHints",
  "--disable-dev-shm-usage",
  "--window-position=0,0",
];

/** Xvfb on `display`, waited for until its socket is there. */
export async function startDisplay(display: string): Promise<ChildProcess> {
  const server = spawn("Xvfb", [display, "-screen", "0", "1600x1200x24", "-nolisten", "tcp"], { stdio: "ignore" });
  for (let i = 0; i < 50 && !existsSync(`/tmp/.X11-unix/X${display.slice(1)}`); i++) await sleep(100);
  return server;
}

/**
 * The guard of a round's reads (Tab.read's `isGuarded`): every page is guarded but those under one of `open`, each an
 * origin or an origin and a path. A page (its origin and path) is under one when it is that place or a path below it,
 * so `https://example.org` opens `https://example.org/` and `https://example.org/a`, never `https://example.org.evil.test/`.
 */
export function guardedBut(open: readonly string[]): (page: string) => boolean {
  const roots = open.map((place) => (place.endsWith("/") ? place : `${place}/`));
  return (page) => !roots.some((root) => page === root.slice(0, -1) || page.startsWith(root));
}

/**
 * Whether the page `send` reaches (DevTools' Runtime.evaluate) draws a frame within `ms`: its requestAnimationFrame
 * fires. A page that draws none still runs its timers and says it is visible, but a dialog that opens with an
 * animation never opens in it, and a click waits on a frame that never comes.
 */
export async function drawsFrames(send: (method: string, params: Record<string, unknown>) => Promise<Record<string, unknown>>, ms = FRAME_WAIT_MS): Promise<boolean> {
  const { result } = (await send("Runtime.evaluate", {
    expression: `new Promise((done) => { requestAnimationFrame(() => done(true)); setTimeout(() => done(false), ${ms}); })`,
    awaitPromise: true,
    returnByValue: true,
  })) as { result?: { value?: unknown } };
  return result?.value === true;
}

/**
 * Where the page `send` reaches is. The name it is registered under is the browser's own reading, by the public suffix
 * list it ships: a neighbour on a name many share (github.io, com.au) is another site, and such a name, or an IP
 * address, is under none.
 */
export async function whereOf(send: (method: "Page.getFrameTree") => Promise<unknown>): Promise<Where> {
  let timer: ReturnType<typeof setTimeout>;
  const late = new Promise<never>((_, fail) => (timer = setTimeout(() => fail(new Refused("the page does not say where it is")), WHERE_WAIT_MS)));
  try {
    const { frameTree: { frame } } = (await Promise.race([send("Page.getFrameTree"), late])) as { frameTree: { frame: { url: string; domainAndRegistry?: string } } };
    return { address: frame.url, domain: frame.domainAndRegistry ?? "" };
  } finally {
    clearTimeout(timer!);
  }
}

export class Tab {
  private last: Outline | null = null;
  /** The DOM nodes (by backend id) of every box a login was typed into: an outline writes nothing under them. */
  private readonly typed = new Set<number>();
  private readonly cdp: Cdp;
  private readonly sessionId: string;
  /** By host, the name it is registered under, of those `where` found the tab at. */
  private readonly registeredAs = new Map<string, string>();
  /** Its DevTools target's id, the same for every program connected to its browser. */
  readonly targetId: string;
  /** What to stop as the session ends: a launched browser's processes; nothing of an attached one's. */
  readonly processes: readonly ChildProcess[];

  /** The tab's own document, which a login is typed into. */
  private readonly page: Frame;

  private constructor(cdp: Cdp, sessionId: string, targetId: string, processes: ChildProcess[]) {
    this.page = new Frame(cdp, sessionId, this.typed);
    this.cdp = cdp;
    this.sessionId = sessionId;
    this.targetId = targetId;
    this.processes = processes;
  }

  /**
   * Its first page target, taken over (one made when there is none); with `choose`, the page it picks of those open,
   * none made (it throws Refused, saying why, when none or more than one is the one).
   */
  private static async take(cdp: Cdp, processes: ChildProcess[], choose?: (pages: ReadonlyArray<{ targetId: string; url: string }>) => string): Promise<Tab> {
    let page: { targetId?: string } | undefined;
    for (let i = 0; i < 50 && !page; i++) {
      const { targetInfos } = (await cdp.send("Target.getTargets")) as { targetInfos?: Array<{ targetId?: string; type?: string; url?: string }> };
      if (choose) {
        page = { targetId: choose((targetInfos ?? []).flatMap((target) => (target.type === "page" && target.targetId ? [{ targetId: target.targetId, url: target.url ?? "" }] : []))) };
        break;
      }
      page = targetInfos?.find((target) => target.type === "page");
      if (!page && i === 10) page = (await cdp.send("Target.createTarget", { url: "about:blank" })) as { targetId?: string };
      if (!page) await sleep(100);
    }
    if (!page?.targetId) throw new Refused("the browser has no tab");
    const { sessionId } = (await cdp.send("Target.attachToTarget", { targetId: page.targetId, flatten: true })) as { sessionId: string };
    await cdp.send("Page.enable", {}, sessionId);
    return new Tab(cdp, sessionId, page.targetId, processes);
  }

  /** A Chromium of the session's own (see the top), its profile in `profile`, `width` by `height`. */
  static async launch(width: number, height: number, profile: string, home: string): Promise<Tab> {
    const display = await startDisplay(DISPLAY);
    mkdirSync(profile, { recursive: true });
    const chromium = spawn(CHROMIUM, ["--remote-debugging-pipe", `--user-data-dir=${profile}`, `--window-size=${width},${height}`, ...CHROMIUM_FLAGS, "about:blank"], {
      stdio: ["ignore", "ignore", "pipe", "pipe", "pipe"],
      env: { ...process.env, DISPLAY, HOME: home },
    });
    let stderr = "";
    chromium.stderr!.on("data", (chunk: Buffer) => (stderr = (stderr + chunk.toString("utf8")).slice(-2000)));
    const cdp = Cdp.overPipe(chromium.stdio[3] as Writable, chromium.stdio[4] as Readable);
    const exited = new Promise<never>((_, fail) => chromium.once("close", (code) => fail(new Refused(`the browser stopped (exit ${code}): ${stderr.trim().split("\n").slice(-3).join(" ")}`))));
    return Promise.race([Tab.take(cdp, [display, chromium]), exited]);
  }

  /**
   * The signed-in set's running Chromium at `endpoint` (host:port of its forwarder), each request bearing its token
   * (cdp.ts's forwarderToken), its downloads into `downloads` as it sees them; with `token` null, a browser that takes
   * none (local's).
   */
  static async attach(endpoint: string, downloads: string | null, token: string | null = forwarderToken()): Promise<Tab> {
    const headers: Record<string, string> = token === null ? {} : { [TOKEN_HEADER]: token };
    const version = await fetch(`http://${endpoint}/json/version`, { headers }).then((answer) => answer.json() as Promise<{ webSocketDebuggerUrl?: string }>).catch(() => ({}) as { webSocketDebuggerUrl?: string });
    const path = version.webSocketDebuggerUrl ? new URL(version.webSocketDebuggerUrl).pathname : null;
    if (!path) throw new Refused(`the browser does not answer at ${endpoint}${token === null ? "" : ", or refuses its token: is its container running?"}`);
    const cdp = await Cdp.overSocket(`ws://${endpoint}${path}`, headers);
    if (downloads) await cdp.send("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: downloads, eventsEnabled: false });
    return Tab.take(cdp, []);
  }

  /**
   * A browser of this machine's own at `endpoint` (127.0.0.1:<port>: launched with --remote-debugging-port and a profile
   * of its own, never anyone's everyday browser), its first tab taken, its downloads into `downloads`. Its window is
   * minimized, out of everyone's way, and its page kept believing it has the focus and never frozen, so a page that
   * waits to be looked at (Meta's export pages) still loads there, or with the screen locked. Its page must draw
   * (drawsFrames): a browser whose page draws no frame, as Chrome's does with the display asleep unless it was started
   * to (the export browser's browserFlags), is refused, saying why, rather than driven blind.
   */
  static async local(endpoint: string, downloads: string): Promise<Tab> {
    const tab = await Tab.attach(endpoint, downloads, null);
    const { windowId } = (await tab.cdp.send("Browser.getWindowForTarget", { targetId: tab.targetId })) as { windowId: number };
    await tab.cdp.send("Browser.setWindowBounds", { windowId, bounds: { windowState: "minimized" } });
    await tab.cdp.send("Emulation.setFocusEmulationEnabled", { enabled: true }, tab.sessionId);
    await tab.cdp.send("Page.setWebLifecycleState", { state: "active" }, tab.sessionId);
    if (!(await drawsFrames((method, params) => tab.cdp.send(method, params, tab.sessionId)))) {
      tab.detach();
      throw new Refused("the browser's page draws no frames, so its dialogs would never open (Chrome stops drawing while the display sleeps unless started with --disable-frame-rate-limit)");
    }
    return tab;
  }

  /** The tab's window put back in front of its owner (a local browser's is minimized as it is taken): for what only he can give, a code say. */
  async show(): Promise<void> {
    const { windowId } = (await this.cdp.send("Browser.getWindowForTarget", { targetId: this.targetId })) as { windowId: number };
    await this.cdp.send("Browser.setWindowBounds", { windowId, bounds: { windowState: "normal" } });
    await this.cdp.send("Page.bringToFront", {}, this.sessionId);
  }

  /**
   * A tab of a browser already running, reached at its DevTools address `socket` (ws://127.0.0.1:<port>/devtools/
   * browser/<id>): the one page of those open that `choose` picks, within `deadlines` (cdp.ts's CdpDeadlines). The card
   * fill takes it (fillCard), and the live view and the typing watch of a tab its owner finishes (exportBrowser/liveView.ts, handBack.ts); each lets it go
   * as it found it.
   */
  static async chosenTab(socket: string, choose: (pages: ReadonlyArray<{ targetId: string; url: string }>) => string, deadlines: CdpDeadlines = {}): Promise<Tab> {
    const cdp = await Cdp.overSocket(socket, {}, deadlines);
    try {
      return await Tab.take(cdp, [], choose);
    } catch (error) {
      cdp.close();
      throw error;
    }
  }

  /** A one-time card typed into the tab's checkout, only where `rule` allows (cardFill.ts); nothing sent. */
  async fillCard(card: OneTimeCard, rule: CardRule): Promise<CardFilled> {
    return fillCard({ cdp: this.cdp, page: this.page, address: async () => (await this.address()).url ?? "" }, card, rule);
  }

  /** The tab's DevTools session, for the live view and the typing watch of it (exportBrowser/liveView.ts, handBack.ts), each on a connection of its own. */
  devtools(): { readonly cdp: Cdp; readonly sessionId: string } {
    return { cdp: this.cdp, sessionId: this.sessionId };
  }

  /** Lets an attached browser go (the tab left as it is); a launched one stops with its processes. */
  detach(): void {
    void this.cdp.send("Target.detachFromTarget", { sessionId: this.sessionId }).catch(() => {}).finally(() => this.cdp.close());
  }

  async navigate(url: string): Promise<{ refusal?: string }> {
    if (!/^https?:\/\//.test(url)) return { refusal: `${url.slice(0, 100)} is not an http or https address` };
    const loaded = this.cdp.once("Page.loadEventFired", this.sessionId, NAVIGATE_WAIT_MS);
    const said = (await this.cdp.send("Page.navigate", { url }, this.sessionId)) as { errorText?: string };
    if (said.errorText) return { refusal: said.errorText };
    await loaded;
    return {};
  }

  /** The tab's address now; "" when it has none. */
  async url(): Promise<string> {
    return (await this.address()).url ?? "";
  }

  /** Where the tab is, for whoever must know whose site that is. */
  async where(): Promise<Where> {
    const where = await whereOf((method) => this.cdp.send(method, {}, this.sessionId));
    if (where.domain !== "") this.registeredAs.set(new URL(where.address).hostname, where.domain);
    return where;
  }

  /** The names the hosts of `origins` are registered under, of those `where` has found the tab at: the browser says it of no other. */
  registered(origins: readonly string[]): string[] {
    return origins.flatMap((origin) => this.registeredAs.get(new URL(origin).hostname) ?? []);
  }

  /**
   * The tab's address now, for a tool that lists tabs by address alone to find it by; "" when it has none. A blank tab
   * is first given a fragment no other tab has, since every blank tab is at the same address.
   */
  async findableAddress(): Promise<string> {
    const url = await this.url();
    if (url.split("#")[0] !== "about:blank") return url;
    const own = `about:blank#sign-in-${this.targetId}`;
    // A tab that would not go there is then found by no tool, which says so, rather than another blank one taken for it.
    if (url !== own) await this.cdp.send("Page.navigate", { url: own }, this.sessionId).catch(() => {});
    return own;
  }

  /**
   * The tab's requests that carry a body (a form's post, a script's), watched from now until `stop` (see RequestWatch):
   * a login is sent in one, and a redirect that keeps its method and body (307, 308) sends it again, as the same
   * request. DevTools hands this side no body (maxPostDataSize 0): only that there is one.
   */
  async watchRequests(): Promise<RequestWatch> {
    /** Each one's id, and its kind (DevTools' ResourceType). */
    const going = new Map<string, string>();
    let taking = true;
    let waiters: Array<() => void> = [];
    const ended = (params: Record<string, unknown>) => {
      if (!going.delete(String(params.requestId))) return;
      if (going.size > 0) return;
      for (const done of waiters) done();
      waiters = [];
    };
    const off = [
      this.cdp.on("Network.requestWillBeSent", this.sessionId, (params) => {
        const request = params.request as { hasPostData?: boolean; postData?: string } | undefined;
        if (taking && (request?.hasPostData || request?.postData !== undefined)) going.set(String(params.requestId), String(params.type));
      }),
      this.cdp.on("Network.loadingFinished", this.sessionId, ended),
      this.cdp.on("Network.loadingFailed", this.sessionId, (params) => {
        // Chrome says a beacon is cancelled as its page stops, but goes on sending it.
        if (params.canceled === true && going.get(String(params.requestId)) === "Ping") return;
        ended(params);
      }),
    ];
    await this.cdp.send("Network.enable", { maxPostDataSize: 0 }, this.sessionId);
    const settled = (ms: number): Promise<boolean> =>
      going.size === 0
        ? Promise.resolve(true)
        : new Promise((done) => {
          const timer = setTimeout(() => done(going.size === 0), ms);
          waiters.push(() => {
            clearTimeout(timer);
            done(true);
          });
        });
    return {
      stop: () => void (taking = false),
      going: () => going.size,
      settled,
      cancel: async () => {
        // Stopped before the tab leaves: Chrome may keep the page it leaves whole, to go back to (its back/forward cache),
        // and a script's request of a page kept so stays on its way. Their ends are waited for here, not once it has
        // left: Chrome may say nothing more of a script's request then.
        void this.cdp.send("Page.stopLoading", {}, this.sessionId).catch(() => {});
        await settled(STOP_WAIT_MS);
        // A tab on its way to a page has no address yet (url), and one without cannot be handed back.
        const blank = this.cdp.once("Page.loadEventFired", this.sessionId, BLANK_WAIT_MS);
        await this.cdp.send("Page.navigate", { url: "about:blank" }, this.sessionId).catch(() => {});
        await blank;
      },
      end: () => {
        for (const listening of off) listening();
        void this.cdp.send("Network.disable", {}, this.sessionId).catch(() => {});
      },
    };
  }

  private async address(): Promise<{ title: string | null; url: string | null }> {
    const { targetInfo } = (await this.cdp.send("Target.getTargetInfo", { targetId: this.targetId })) as { targetInfo?: { title?: string; url?: string } };
    return { title: targetInfo?.title ?? null, url: targetInfo?.url ?? null };
  }

  /** The tab as it is: its outline, title and address; refs for the nodes matching `query`, or every actionable one when `all`. */
  async look(query: string | undefined, all: boolean, screenshot: boolean) {
    const { nodes } = (await this.cdp.send("Accessibility.getFullAXTree", {}, this.sessionId)) as { nodes: AxNode[] };
    const read = outline(nodes, this.typed);
    this.last = read;
    const at = await this.address();
    const chosen = query ? matching(read, query) : all ? actionable(read) : [];
    const refs = chosen.map(({ ref, role, name, url, checked, disabled }) => ({ ref, role, name, ...(url ? { url } : {}), ...(checked === undefined ? {} : { checked }), ...(disabled ? { disabled } : {}) }));
    const image = screenshot ? ((await this.cdp.send("Page.captureScreenshot", { format: "png" }, this.sessionId)) as { data?: string }).data : undefined;
    return { outline: read.text, cut: read.cut, ...at, refs, ...(image ? { image } : {}) };
  }

  async click(ref: string): Promise<Record<string, never>> {
    const node = this.last?.nodes.find((one) => one.ref === ref);
    if (!node || node.backendNodeId === null) throw new Refused(`no node ${ref} in the last look`);
    await this.cdp.send("DOM.scrollIntoViewIfNeeded", { backendNodeId: node.backendNodeId }, this.sessionId);
    const { quads } = (await this.cdp.send("DOM.getContentQuads", { backendNodeId: node.backendNodeId }, this.sessionId)) as { quads?: number[][] };
    const quad = quads?.[0];
    if (!quad || quad.length < 8) throw new Refused(`${ref} is not on the page`);
    const { x, y } = centre(quad);
    for (const type of ["mouseMoved", "mousePressed", "mouseReleased"]) {
      await this.cdp.send("Input.dispatchMouseEvent", { type, x, y, button: type === "mouseMoved" ? "none" : "left", clickCount: type === "mouseMoved" ? 0 : 1 }, this.sessionId);
    }
    return {};
  }

  /**
   * The tab read the way a round may read it: its title and its address (origin and path alone), and the nodes of its
   * outline that match `query` (by name, any case, or by role), or that sit in the node `within` names. On a guarded page
   * (`isGuarded` of its origin and path, read both before and after its tree: a page whose background is someone's
   * conversations), only what is in a dialog or a menu is given, and outside them buttons and menu items alone, their
   * names cut short: never a chat, a preview or a name in a list.
   */
  async read(query: string | null, within: string | null, isGuarded: (page: string) => boolean, max = 400) {
    const placeOf = (address: string | null) => {
      try {
        const url = new URL(address ?? "");
        return url.origin + url.pathname;
      } catch {
        return "";
      }
    };
    const before = placeOf((await this.address()).url);
    const { nodes } = (await this.cdp.send("Accessibility.getFullAXTree", {}, this.sessionId)) as { nodes: AxNode[] };
    const read = outline(nodes, this.typed);
    this.last = read;
    const at = await this.address();
    const place = placeOf(at.url);
    const guarded = isGuarded(before) || isGuarded(place);
    // Which nodes sit in a dialog or a menu: each node's nearest such ancestor, by depth.
    const enclosing: Array<number | null> = [];
    const open: Array<{ depth: number; index: number }> = [];
    read.nodes.forEach((node, i) => {
      while (open.length > 0 && open.at(-1)!.depth >= node.depth) open.pop();
      enclosing.push(open.length > 0 ? open[0]!.index : null);
      if (["dialog", "alertdialog", "menu", "menubar", "listbox"].includes(node.role)) open.push({ depth: node.depth, index: i });
    });
    const inside = (i: number) => enclosing[i] !== null || ["dialog", "alertdialog", "menu"].includes(read.nodes[i]!.role);
    let chosen = read.nodes.map((node, i) => ({ node, i }));
    if (within) {
      const start = read.nodes.findIndex((node) => node.ref === within);
      if (start < 0) throw new Refused(`no node ${within} in the page`);
      const end = read.nodes.findIndex((node, i) => i > start && node.depth <= read.nodes[start]!.depth);
      chosen = chosen.slice(start, end < 0 ? undefined : end);
    }
    if (query) {
      const wanted = query.toLowerCase();
      chosen = chosen.filter(({ node }) => node.role === wanted || (node.name !== null && node.name.toLowerCase().includes(wanted)));
    }
    if (guarded) {
      if (!query && !within) throw new Refused("this page shows someone's conversations behind its settings: read it with a query, or within a dialog");
      chosen = chosen.filter(({ node, i }) => inside(i) || node.role === "button" || node.role === "menuitem").map(({ node, i }) => ({ node: inside(i) ? node : { ...node, name: node.name === null ? null : node.name.slice(0, 60) }, i }));
    }
    const cut = chosen.length > max;
    return {
      title: guarded ? null : at.title,
      page: place,
      cut,
      nodes: chosen.slice(0, max).map(({ node }) => ({ ref: node.ref, role: node.role, name: node.name, depth: node.depth, ...(node.checked === undefined ? {} : { checked: node.checked }), ...(node.disabled ? { disabled: true } : {}) })),
    };
  }

  /** `text` typed into the box a ref of the last read names, in place of what it holds; never into a password box. */
  async typeText(ref: string, text: string): Promise<Record<string, never>> {
    const node = this.last?.nodes.find((one) => one.ref === ref);
    if (!node || node.backendNodeId === null) throw new Refused(`no node ${ref} in the last read`);
    const { node: described } = (await this.cdp.send("DOM.describeNode", { backendNodeId: node.backendNodeId }, this.sessionId)) as { node: { attributes?: string[] } };
    const attributes = described.attributes ?? [];
    for (let i = 0; i < attributes.length; i += 2) {
      if (attributes[i] === "type" && attributes[i + 1]?.toLowerCase() === "password") throw new Refused("that is a password box: its password is typed by the bridge alone");
    }
    await this.page.replaceText({ backendNodeId: node.backendNodeId }, text);
    return {};
  }

  /**
   * The page's boxes and dialogs as the sign-in reader takes them (asks.ts's Seen), from its DOM, read whole with its
   * shadow roots, and its accessibility tree: each box's marks, whether it is shown and takes the focus, and the form
   * and dialogs it sits in. A frame's boxes are marked as a frame's and never looked at further. Facts and labels
   * alone: no box's value is read.
   */
  private async seen(): Promise<Seen> {
    await this.page.styledOn();
    type DomNode = { nodeId: number; backendNodeId: number; nodeType: number; nodeName: string; attributes?: string[]; children?: DomNode[]; shadowRoots?: DomNode[]; contentDocument?: DomNode };
    const { root } = (await this.cdp.send("DOM.getDocument", { depth: -1, pierce: true }, this.sessionId)) as { root: DomNode };
    const { nodes } = (await this.cdp.send("Accessibility.getFullAXTree", {}, this.sessionId)) as { nodes: AxNode[] };
    const ax = new Map<number, AxNode>();
    const labels = new Map<number, string | null>();
    for (const node of nodes) {
      if (node.ignored || node.backendDOMNodeId === undefined) continue;
      ax.set(node.backendDOMNodeId, node);
      if (["dialog", "alertdialog"].includes(String(node.role?.value))) labels.set(node.backendDOMNodeId, dialogLabel(nodes, node));
    }
    const said = (node: AxNode | undefined, name: string): unknown => node?.properties?.find((property) => property.name === name)?.value?.value;

    interface Place { readonly inFrame: boolean; readonly inert: boolean; readonly form: number | null; readonly dialogs: readonly number[] }
    const found: Array<{ node: DomNode; attributes: Record<string, string>; place: Place }> = [];
    const dialogNodes: DomNode[] = [];
    const formsById = new Map<string, number>();
    let frames = 0;
    // Depth first, by a stack, in the order the page holds them.
    const stack: Array<{ node: DomNode; place: Place }> = [{ node: root, place: { inFrame: false, inert: false, form: null, dialogs: [] } }];
    while (stack.length > 0) {
      const { node, place: above } = stack.pop()!;
      let place = above;
      if (node.nodeType === 1) {
        const attributes: Record<string, string> = {};
        for (let i = 0; i + 1 < (node.attributes?.length ?? 0); i += 2) attributes[node.attributes![i]!.toLowerCase()] = node.attributes![i + 1]!;
        if ("inert" in attributes) place = { ...place, inert: true };
        if (node.nodeName === "FORM") {
          place = { ...place, form: node.backendNodeId };
          if (attributes.id && !place.inFrame) formsById.set(attributes.id, node.backendNodeId);
        }
        if (labels.has(node.backendNodeId)) {
          place = { ...place, dialogs: [node.backendNodeId, ...place.dialogs] };
          dialogNodes.push(node);
        }
        if ((node.nodeName === "IFRAME" || node.nodeName === "FRAME") && !place.inFrame) frames++;
        if (node.nodeName === "INPUT" && !NOT_BOXES.has((attributes.type ?? "text").toLowerCase()) && found.length < MAX_BOXES) found.push({ node, attributes, place });
      }
      const below = [...(node.shadowRoots ?? []), ...(node.children ?? [])];
      for (let i = below.length - 1; i >= 0; i--) stack.push({ node: below[i]!, place });
      if (node.contentDocument) stack.push({ node: node.contentDocument, place: { inFrame: true, inert: place.inert, form: null, dialogs: [] } });
    }

    const page = found.length || dialogNodes.length ? await this.page.pageArea() : null;
    const boxes: Box[] = [];
    for (const { node, attributes, place } of found) {
      const own = ax.get(node.backendNodeId);
      const name = typeof own?.name?.value === "string" ? own.name.value.replace(/\s+/g, " ").trim() : "";
      boxes.push({
        backend: node.backendNodeId,
        type: (attributes.type ?? "text").toLowerCase() || "text",
        name: attributes.name ?? "",
        id: attributes.id ?? "",
        autocomplete: (attributes.autocomplete ?? "").toLowerCase().split(/\s+/).filter(Boolean),
        label: name || attributes["aria-label"] || attributes.placeholder || "",
        maxlength: /^\d+$/.test(attributes.maxlength ?? "") ? Number(attributes.maxlength) : null,
        shown: place.inFrame ? false : await this.page.shown(node.nodeId, page),
        focusable: said(own, "focusable") === true,
        disabled: "disabled" in attributes || said(own, "disabled") === true,
        readonly: "readonly" in attributes || said(own, "readonly") === true,
        inert: place.inert,
        inFrame: place.inFrame,
        form: attributes.form !== undefined ? (formsById.get(attributes.form) ?? null) : place.form,
        dialogs: place.dialogs,
      });
    }
    const dialogs: Dialog[] = [];
    for (const node of dialogNodes) dialogs.push({ backend: node.backendNodeId, label: labels.get(node.backendNodeId) ?? null, shown: await this.page.shown(node.nodeId, page) });
    return { boxes, dialogs, frames };
  }

  /** The words of the page's alerts (role=alert, or announced at once), inside the element `within` (by its backend id) or anywhere in the page; null when it shows none. */
  private async alerts(within: number | null): Promise<string | null> {
    const read = `function () {
      const said = [...this.querySelectorAll('[role=alert], [aria-live=assertive]')].map((one) => (one.innerText || one.textContent || '').replace(/\\s+/g, ' ').trim()).filter(Boolean);
      return [...new Set(said)].join(' / ').slice(0, 300);
    }`;
    let value: unknown;
    if (within === null) {
      ({ result: { value } } = (await this.cdp.send("Runtime.evaluate", { expression: `(${read}).call(document)`, returnByValue: true }, this.sessionId)) as { result: { value?: unknown } });
    } else {
      const { object } = (await this.cdp.send("DOM.resolveNode", { backendNodeId: within }, this.sessionId).catch(() => ({ object: null }))) as { object: { objectId?: string } | null };
      if (!object?.objectId) return null;
      ({ result: { value } } = (await this.cdp.send("Runtime.callFunctionOn", { objectId: object.objectId, functionDeclaration: read, returnByValue: true }, this.sessionId).catch(() => ({ result: {} }))) as { result: { value?: unknown } });
      await this.cdp.send("Runtime.releaseObject", { objectId: object.objectId }, this.sessionId).catch(() => {});
    }
    return typeof value === "string" && value ? value : null;
  }

  /** The page's words and the frames it shows, as ownerAsks.ts reads them: a frame off the page or hidden is none. */
  private async words(): Promise<PageWords> {
    const expression = `(() => {
      const shown = (frame) => {
        const at = frame.getBoundingClientRect();
        const style = getComputedStyle(frame);
        return at.width >= 40 && at.height >= 40 && at.right > 0 && at.bottom + scrollY > 0 && style.visibility !== "hidden" && style.display !== "none" && Number(style.opacity) > 0.05;
      };
      return { text: (document.body?.innerText ?? "").slice(0, 5000), frames: [...document.querySelectorAll("iframe")].filter(shown).map((frame) => frame.src) };
    })()`;
    const { result } = (await this.cdp.send("Runtime.evaluate", { expression, returnByValue: true }, this.sessionId)) as { result?: { value?: PageWords } };
    // A page that could not be read is not one that asks nothing.
    if (!result?.value) throw new Refused("the page's words could not be read");
    return result.value;
  }

  /**
   * What the page asks that only its owner can give: a code, when it shows a code box they could type into, else what
   * its words and frames say (ownerAsks.ts); null when nothing.
   */
  async ownersAsk(): Promise<OwnersAsk | null> {
    try {
      if ((await this.seen()).boxes.some((box) => usable(box) && kindOf(box) === "code")) return "code";
    } finally {
      await this.page.unstyled();
    }
    return ownersAsk(await this.words());
  }

  /** Whether the page asks for a password: it shows a password box a person could type into. */
  async asksPassword(): Promise<boolean> {
    try {
      return (await this.seen()).boxes.some((box) => usable(box) && kindOf(box) === "password");
    } finally {
      await this.page.unstyled();
    }
  }

  /**
   * A code its owner gave, typed where the page asks for it (asks.ts's codeRow: its one code box, or a character into each
   * of one row's), and sent as a sign-in's PIN is (the box given time to send itself, then Enter, then its dialog's
   * button). A page with no code box of its own, as one that asks in a frame, has it typed into the frame `chosen`, which
   * the owner picked, while that has the focus, and Enter pressed there. `guard` is asked before each value goes in and
   * before each send. Whether the page had one place for it: nothing is typed when it had none, or more than one.
   */
  async giveCode(code: string, guard: () => Promise<unknown>, chosen: number | null): Promise<boolean> {
    let boxes: Box[];
    try {
      boxes = (await this.seen()).boxes.filter((box) => usable(box) && kindOf(box) === "code");
    } finally {
      await this.page.unstyled();
    }
    if (boxes.length === 0) {
      // Asked after the guard each time: the focus may have moved while that was.
      const isThere = async () => (await guard(), chosen !== null && (await this.focusedFrame()) === chosen);
      if (!(await isThere())) return false;
      await this.cdp.send("Input.insertText", { text: code }, this.sessionId);
      if (await isThere()) await this.pressKey("Enter");
      return true;
    }
    const row = codeRow(boxes, code);
    if (!row) return false;
    for (const [n, box] of row.entries()) {
      await guard();
      await this.page.typeInto({ backendNodeId: box.backend }, row.length === 1 ? code : code[n]!);
    }
    const last = row.at(-1)!.backend;
    const still = () => this.page.holds({ backendNodeId: last }).catch(() => false);
    await sleep(SIGN_IN_TIMES.selfSendMs);
    if (!(await still())) return true;
    await guard();
    if (await this.page.pressEnterIn({ backendNodeId: last })) {
      await sleep(SIGN_IN_TIMES.buttonMs);
      if (await still()) {
        await guard();
        if (await still()) await this.pressSendButtonOf(last);
      }
    }
    return true;
  }

  /** The frame with the page's focus, by its element's backend id; null when none has it. */
  async focusedFrame(): Promise<number | null> {
    const expression = `(() => {
      let at = document.activeElement;
      while (at?.shadowRoot?.activeElement) at = at.shadowRoot.activeElement;
      return at?.matches("iframe, frame") ? at : null;
    })()`;
    const { result } = (await this.cdp.send("Runtime.evaluate", { expression }, this.sessionId)) as { result?: { objectId?: string } };
    if (!result?.objectId) return null;
    const { node } = (await this.cdp.send("DOM.describeNode", { objectId: result.objectId }, this.sessionId)) as { node: { backendNodeId: number } };
    await this.cdp.send("Runtime.releaseObject", { objectId: result.objectId }, this.sessionId).catch(() => {});
    return node.backendNodeId;
  }

  /** A key pressed and let go wherever the page's focus is. */
  async pressKey(key: "Enter" | "Backspace" | "Tab"): Promise<void> {
    const { windowsVirtualKeyCode, text } = KEYS[key];
    const down = { key, code: key, windowsVirtualKeyCode };
    await this.cdp.send("Input.dispatchKeyEvent", { type: "rawKeyDown", ...down }, this.sessionId);
    if (text) await this.cdp.send("Input.dispatchKeyEvent", { type: "char", key, text }, this.sessionId);
    await this.cdp.send("Input.dispatchKeyEvent", { type: "keyUp", ...down }, this.sessionId);
  }

  /** The tab as the sign-in loop drives it (signIn.ts's SignInPage): a box is cleared only with the focus on it, so no key meant for it lands anywhere else. */
  private signInPage(): SignInPage {
    return {
      address: async () => (await this.address()).url ?? "",
      where: () => this.where(),
      registered: (origins) => this.registered(origins),
      seen: () => this.seen(),
      alerts: (within) => this.alerts(within),
      type: async (box, value) => void (await this.page.typeInto({ backendNodeId: box }, value)),
      enter: (box) => this.page.pressEnterIn({ backendNodeId: box }),
      pressSend: (box) => this.pressSendButtonOf(box),
      clear: (box) => this.page.clear({ backendNodeId: box }),
      owners: async () => ownersAsk(await this.words()),
    };
  }

  /**
   * `login` typed into the page by the sign-in loop (signIn.ts, which says its rules): only where it was sealed for
   * (login.ts's refusedAt, the page read here, never taken from the caller), only into boxes of the page's own document
   * that are shown and take the focus, its password or PIN at most once. The answer says how it ended and what was
   * typed, never with what: accepted, the page took it; or stopped, with why and what the page showed.
   */
  async login(login: SavedLogin, options: SignInOptions = {}): Promise<SignInAnswer> {
    try {
      return await signIn(this.signInPage(), login, options);
    } finally {
      await this.page.unstyled();
    }
  }

  /** What the page asks of a login that is `want`, sealed for `sealed`, with none in hand (signIn.ts's look): nothing is typed. */
  async asks(sealed: SealedFor, want: Want, options: SignInOptions = {}): Promise<Look> {
    try {
      return await look(this.signInPage(), sealed, want, options);
    } finally {
      await this.page.unstyled();
    }
  }

  /**
   * The button that sends the dialog the box is in, pressed once as a person would: the dialog's first shown button
   * whose words are one of SEND_WORDS. Nothing pressed when there is none, the box is in no dialog, or a form holds it
   * (Enter has sent a form's box, so a page that keeps it, a slow server or a wrong password, is never sent it again).
   */
  private async pressSendButtonOf(backendNodeId: number): Promise<void> {
    const { object } = (await this.cdp.send("DOM.resolveNode", { backendNodeId }, this.sessionId).catch(() => ({ object: null }))) as { object: { objectId?: string } | null };
    if (!object?.objectId) return;
    const find = `function (words) {
      const within = this.form ? null : this.closest('[role=dialog], dialog');
      if (!within) return null;
      const said = (el) => (el.getAttribute('aria-label') || el.textContent || el.value || '').replace(/\\s+/g, ' ').trim().toLowerCase();
      const shown = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden' && el.getAttribute('aria-disabled') !== 'true' && !el.disabled; };
      return [...within.querySelectorAll('button, [role=button], input[type=submit]')].find((el) => words.includes(said(el)) && shown(el)) ?? null;
    }`;
    const found = (await this.cdp.send("Runtime.callFunctionOn", { objectId: object.objectId, functionDeclaration: find, arguments: [{ value: SEND_WORDS }] }, this.sessionId).catch(() => ({ result: {} }))) as { result: { objectId?: string } };
    await this.cdp.send("Runtime.releaseObject", { objectId: object.objectId }, this.sessionId).catch(() => {});
    if (!found.result.objectId) return;
    const { quads } = (await this.cdp.send("DOM.getContentQuads", { objectId: found.result.objectId }, this.sessionId).catch(() => ({ quads: [] }))) as { quads: number[][] };
    await this.cdp.send("Runtime.releaseObject", { objectId: found.result.objectId }, this.sessionId).catch(() => {});
    const quad = quads[0];
    if (!quad || quad.length < 8) return;
    const { x, y } = centre(quad);
    for (const type of ["mouseMoved", "mousePressed", "mouseReleased"]) {
      await this.cdp.send("Input.dispatchMouseEvent", { type, x, y, button: type === "mouseMoved" ? "none" : "left", clickCount: type === "mouseMoved" ? 0 : 1 }, this.sessionId);
    }
  }
}
