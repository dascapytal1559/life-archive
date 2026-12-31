// A stop only the export browser's owner can finish (docs/data.md's "A stop on your phone"): a site asks for a code, a
// tap in its own app, a puzzle or "was this you?", and the job that holds the browser waits here for them to give it.
//
//   the note       says which site and what it asks. A tap in the site's own app needs nothing else: no page is made.
//                  Anything else carries a link to a page at the archive's own address, for their phone; with no phone
//                  of theirs on this machine's Tailscale (ownersPhone.ts), it says the browser's window instead
//   the page       that one tab, live (liveView.ts). This process answers for it on a socket in the browser's folder
//                  (STOP_SOCKET: the folder is its owner's alone), and the archive's server hands on to it whatever comes
//                  below STOP_PATH (server/archive/stop.ts). DevTools' port and the agents' door stay on loopback
//   the link       a random token, made for this stop, known to the note and this process alone. The archive's server
//                  answers it to the owner's phones and to nothing else that reads the note. Once the stop is over the
//                  socket is gone, and nothing answers it again
//   meanwhile      the page is looked at (`look`) until it asks nothing more or `until` comes. That it asks something
//                  else (a code in place of a tap) is said on the page, which is made then if there was none
//
// Its owner is told, the page shown, and anything done on it put in, only while the tab is at one of the stop's `sites`,
// whose name they are told it by: a tab that is at none as the stop begins ends it, with nobody asked. And no agent sees
// any of it: the page is shown and taken from only while `guard` finds no other program connected to the browser. Both
// are asked anew for each picture and each act, and an act is put in only at the site their page named as they did it.
// The caller keeps its own agent's tools shut out as well (an agents' session's door shut, a round's tools refused). What
// is typed is in memory alone, never said nor written, and nothing of it is left in the tab the caller goes on with,
// however the stop ended and wherever it was typed (handBack.ts).
//
// The window on the machine that runs the browser stays the other way to finish it: `look` sees that just as well.

import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { rm } from "node:fs/promises";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { join } from "node:path";
import { Deferred, Effect, type Scope } from "effect";
import { type ActAnswer, type ActsSent, ASKS, MOST_ACTS, MOST_TEXT, type OwnersAsk, STOP_PATH, type StopAct, type StopState } from "../../viewer/stopWire.ts";
import { Notifier } from "../notifier/notifier.ts";
import { onItsSite, type Site, type Where } from "../siteHost/remote/signIn.ts";
import type { ExportBrowser } from "./browser.ts";
import { onlyUs } from "./clients.ts";
import { type TypingWatch, typingWatched } from "./handBack.ts";
import { type LiveView, openLiveView, type Place } from "./liveView.ts";
import { ownersPhones, type OwnersPhones } from "./ownersPhone.ts";

/** The stop's socket, in the browser's folder: as short as the session's, since a socket's path has a bound (104 bytes on macOS). */
export const STOP_SOCKET = "stop.sock";
/** How long a request for what comes next waits for something to. */
export const HOLD_MS = 20_000;
/** How long between two looks at the page. */
const LOOK_MS = 3_000;
/** A note that could not be sent is sent again after this long. */
const NOTE_AGAIN_MS = 60_000;
/** How long a phone that was watching is given to hear that the stop is over. */
const GOODBYE_MS = 3_000;
/** The most bytes of a request from the page. */
export const MOST_BODY = 64 * 1024;

/** A site a stop may be at, as its owner knows it, and where it is (signIn.ts's onItsSite). */
export interface StopSite extends Site {
  readonly name: string;
}

/** What a look at the page finds: what it asks; null, it asks nothing more; or "unsure", this look alone cannot tell. */
export type Looked = OwnersAsk | "unsure" | null;

export interface OwnerStop {
  readonly browser: ExportBrowser;
  /** The tab, by its DevTools target. */
  readonly targetId: string;
  /** The sites the tab may be at while its owner answers: more than one where a company's ask for each other. */
  readonly sites: readonly StopSite[];
  /** Where the tab is now (Tab.where). */
  readonly where: () => Promise<Where>;
  /** When the wait ends, in milliseconds. */
  readonly until: number;
  /** Looks at the page now. `done`: they say they have finished, which is all there is to go by on a page no look can read. */
  readonly look: (done: boolean) => Promise<Looked>;
  /** Throws while anything but this process is connected to the browser (clients.ts's onlyUs, unless given). */
  readonly guard?: () => Promise<void>;
  /** Where each step is said: never the link, nor anything typed. */
  readonly say: (line: string) => void;
  /** The watch of a caller that goes on in the tab itself once the stop is over, and hands it back in its own time (handBack.ts); the stop's own, unless given. Null when the caller closes the tab itself, so nobody is handed it. */
  readonly typing?: TypingWatch | null;
  /** The phones its page opens on: Tailscale's answer (ownersPhones), unless a test's. */
  readonly phones?: () => Promise<OwnersPhones | null>;
  /** How a tab that cannot be cleared takes the browser with it (quitBrowser), unless a test's. */
  readonly quit?: () => Promise<boolean>;
  readonly lookMs?: number;
  readonly noteAgainMs?: number;
}

export interface OwnerStopEnd {
  /** Whether the page asks nothing more. The tab may be at about:blank all the same (handBack.ts). */
  readonly finished: boolean;
}

const digest = (text: string) => createHash("sha256").update(text).digest();
const wordsOf = (error: unknown) => (error instanceof Error ? error.message : String(error));
const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;
const isShare = (value: unknown) => typeof value === "number" && value >= 0 && value <= 1;
const isText = (value: unknown) => typeof value === "string" && value.length > 0 && value.length <= MOST_TEXT;

/** `given` as acts, or null when it is not a list of them. */
export function actsOf(given: unknown): StopAct[] | null {
  if (!Array.isArray(given) || given.length > MOST_ACTS) return null;
  const right = given.every((act: unknown) => {
    if (!isObject(act)) return false;
    switch (act.do) {
      case "tap": case "press": case "move": case "lift":
        return isShare(act.x) && isShare(act.y);
      case "scroll":
        return isShare(act.x) && isShare(act.y) && typeof act.dx === "number" && typeof act.dy === "number" && Math.abs(act.dx) <= 5 && Math.abs(act.dy) <= 5;
      case "type":
        return isText(act.text);
      case "code":
        return isText(act.code) && String(act.code).trim() !== "";
      case "key":
        return act.key === "Enter" || act.key === "Backspace" || act.key === "Tab";
      default:
        return act.do === "done";
    }
  });
  return right ? (given as StopAct[]) : null;
}

/** The page of a stop: its link's token, and what it says. */
interface StopPage {
  readonly token: string;
  /** Where the tab is, and why it is held. What another site asks is not known until `asks` says. */
  readonly tell: (now: Told) => void;
  readonly asks: (asks: OwnersAsk) => void;
}

/** How a stop's owner finishes it: a tap in the site's own app, the stop's page, or the browser's window. */
type Way = "app" | "page" | "window";

/** What of a stop's state is known before the page is read. */
type Told = Pick<StopState, "site" | "held">;

/** The tab is at none of the stop's sites, or does not say where it is: `message` is said on the page. */
class NotTheSite extends Error {}

/** The one of `sites` the tab is at, by its name, and the tab's host; throws NotTheSite, naming `last`, when it is at none. */
const siteAt = async ({ sites, where }: OwnerStop, last: string): Promise<Place> => {
  const now = await where().catch(() => null);
  if (now === null) throw new NotTheSite("The page does not answer just now, so nothing is shown or taken here until it does.");
  const site = sites.find((one) => onItsSite(one, now));
  const host = URL.canParse(now.address) ? new URL(now.address).host : "";
  if (site) return { name: site.name, host };
  throw new NotTheSite(`The page has gone to another site${host ? ` (${host})` : ""}, so nothing is shown or taken here until it is back at ${last}.`);
};

/** Why nothing is shown or taken, while another program is connected to the browser. */
const HELD = "Another program is connected to the browser, so nothing is shown or taken here until it is gone.";
const heldBy = (error: unknown) => (error instanceof NotTheSite ? error.message : HELD);
/** Why an act was not done while the page says why it is held. */
const NOT_SENT = "Nothing was sent.";
/** Why an act of a stop that is over was not done. */
const OVER = "This stop is over, so nothing was sent.";

const json = (response: ServerResponse, status: number, body: unknown) => {
  response.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }).end(JSON.stringify(body));
};

const bodyOf = async (request: IncomingMessage): Promise<unknown> => {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    size += (chunk as Buffer).length;
    if (size > MOST_BODY) return null;
    chunks.push(chunk as Buffer);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown;
  } catch {
    return null;
  }
};

/**
 * The page served on the stop's socket for the scope's life, beginning as `first` says. `done` is the owner saying it is
 * finished: whether the page then asks nothing more. As it closes, a phone watching is told how it ended (`finished`),
 * and what it had asked for and was not yet done is not done.
 */
const servePage = (stop: OwnerStop, first: Told & Pick<StopState, "asks">, typing: TypingWatch | null, guard: () => Promise<Place>, done: () => Promise<boolean>, finished: () => boolean): Effect.Effect<StopPage, { readonly message: string }, Scope.Scope> =>
  Effect.map(Effect.acquireRelease(Effect.tryPromise({
    try: async () => {
      const token = randomBytes(32).toString("base64url");
      const expected = digest(token);
      let state: StopState = { version: 1, phase: "waiting", until: stop.until, picture: null, at: null, ...first };
      let pictured = 0;
      let waiting: Array<() => void> = [];
      let watched = 0;
      let polls = 0;
      const change = (next: Partial<StopState>) => {
        state = { ...state, ...next, version: state.version + 1 };
        if (next.picture) pictured = state.version;
        for (const wake of waiting) wake();
        waiting = [];
      };

      let view: LiveView | null = null;
      let shape: { width: number; height: number } | null = null;
      /** What the page has until the tab is drawn anew: no picture, nor the host of an old one. */
      const UNDRAWN = { picture: null, at: null };
      const hold = (next: Partial<StopState>) => {
        change({ ...next, ...UNDRAWN });
        void inTurn(async () => view?.pause());
      };
      const waits = () => state.phase === "waiting" && Date.now() < stop.until;
      /** Why nothing is done now for an owner who was shown `seen`; null when it may be. */
      const refused = (seen: string): string | null =>
        !waits() ? OVER : state.held !== null ? NOT_SENT : seen !== state.site ? `The page has gone on to ${state.site}, so nothing was sent.` : null;
      /** Asked just before the tab is shown, or touched for an owner who was shown `seen`, so a stop that ended, a program that connected or a tab that went on since the last look stops it all the same. Answers where the tab is. */
      const allow = async (seen?: string): Promise<Place> => {
        const now = waits() ? await guard().catch(heldBy) : HELD;
        const held = typeof now === "string" ? now : now.name !== state.site ? `The page has gone on to ${now.name}. It is shown here in a moment.` : null;
        if (waits() && held !== null && held !== state.held) hold({ held });
        const why = refused(seen ?? state.site);
        if (why !== null || typeof now === "string") throw new Error(why ?? NOT_SENT);
        return now;
      };
      const dropView = async () => {
        const old = view;
        view = null;
        await old?.close();
      };
      const theView = async () => {
        if (view) return view;
        view = await openLiveView(stop.browser, stop.targetId, allow, (picture, { name, host }) => {
          if (refused(name) === null) change({ picture, at: host });
        });
        if (shape) await view.begin(shape.width, shape.height);
        return view;
      };
      /** What the page has until the tab is connected to anew, since the browser failed. */
      const failed = async () => {
        await dropView().catch(() => {});
        change(UNDRAWN);
      };

      let turn: Promise<unknown> = Promise.resolve();
      /** `work` once all before it is done, so taps and keys land in the order they were made. */
      const inTurn = <A>(work: () => Promise<A>): Promise<A> => {
        const next = turn.then(work);
        turn = next.catch(() => {});
        return next;
      };
      const act = async (acts: readonly StopAct[], seen: string): Promise<string | null> => {
        for (const one of acts) {
          const before = refused(seen);
          if (before !== null) return before;
          // Whatever was sent after it was meant for the page that asked, not for the one there now.
          if (one.do === "done") return (await done()) ? null : "The site still asks for something.";
          try {
            if (one.do === "type" || one.do === "code") typing?.typed();
            const problem = await (await theView()).act(one, () => allow(seen));
            if (problem) return problem;
          } catch {
            const why = refused(seen);
            if (why !== null) return why;
            await failed();
            await theView().catch(() => {});
            return "The browser did not take that. Try again.";
          }
        }
        return null;
      };
      const begin = async (): Promise<string | null> => {
        if (!waits()) return OVER;
        // Drawn once the other program is gone (tell).
        if (state.held !== null) return null;
        try {
          const had = view !== null;
          const now = await theView();
          if (had && shape) await now.begin(shape.width, shape.height);
          return null;
        } catch {
          if (!waits()) return OVER;
          if (state.held !== null) return null;
          await failed();
          return "The browser does not answer. Trying again.";
        }
      };

      const answer = async (request: IncomingMessage, response: ServerResponse): Promise<void> => {
        const url = new URL(request.url ?? "/", "http://stop");
        const [, given = "", step = "", more] = url.pathname.split("/");
        if (!timingSafeEqual(digest(given), expected) || more !== undefined) return void response.writeHead(404).end();
        if (request.method === "GET" && step === "") return void response.writeHead(204).end();
        if (request.method === "GET" && step === "state") {
          polls++;
          watched = Date.now();
          const after = Number(url.searchParams.get("after")) || 0;
          if (state.version <= after && state.phase === "waiting") {
            await new Promise<void>((wake) => {
              const timer = setTimeout(wake, HOLD_MS);
              const now = () => (clearTimeout(timer), wake());
              waiting.push(now);
              response.once("close", now);
            });
          }
          watched = Date.now();
          return json(response, 200, { ...state, picture: state.held === null && state.phase === "waiting" && pictured > after ? state.picture : null } satisfies StopState);
        }
        if (request.method !== "POST" || state.phase !== "waiting") return void response.writeHead(404).end();
        const body = await bodyOf(request);
        if (!waits()) return void response.writeHead(404).end();
        if (step === "begin") {
          const { width, height } = isObject(body) ? body : {};
          if (typeof width !== "number" || typeof height !== "number" || !(width >= 100 && width <= 10_000 && height >= 100 && height <= 10_000)) return json(response, 400, { error: "begin takes the picture's width and height" });
          shape = { width, height };
          return json(response, 200, { problem: await inTurn(begin) } satisfies ActAnswer);
        }
        if (step === "act") {
          const { site, acts: sent } = isObject(body) ? (body as Partial<ActsSent>) : {};
          const acts = actsOf(sent);
          if (!acts || typeof site !== "string") return json(response, 400, { error: "act takes a list of acts, and the site they were done at" });
          return json(response, 200, { problem: refused(site) ?? (await inTurn(() => act(acts, site))) } satisfies ActAnswer);
        }
        response.writeHead(404).end();
      };

      const file = join(stop.browser.folder, STOP_SOCKET);
      await rm(file, { force: true });
      const server = createServer((request, response) => void answer(request, response).catch(() => {
        if (!response.headersSent) response.writeHead(500);
        response.end();
      }));
      await new Promise<void>((listening, fail) => server.once("error", fail).listen(file, listening));

      return {
        page: { token, asks: (asks) => void (state.asks !== asks && change({ asks })), tell: (now) => {
          if (state.site === now.site && state.held === now.held) return;
          const next = { ...now, asks: state.site === now.site ? state.asks : null };
          if (next.held !== null) return hold(next);
          // A picture of the site it was at is none of the one it is at now.
          const anew = state.held !== null || state.site !== next.site;
          change(anew ? { ...next, ...UNDRAWN } : next);
          // The tab's picture is asked for again: a page that does not change draws no other.
          if (anew && shape) void inTurn(begin);
        } } satisfies StopPage,
        close: async () => {
          const over = finished();
          const hearing = waiting.length > 0;
          change({ phase: over ? "finished" : "ended", ...UNDRAWN });
          if (!hearing && Date.now() - watched < 2 * GOODBYE_MS) {
            const heard = Date.now();
            const before = polls;
            while (polls === before && Date.now() - heard < GOODBYE_MS) await new Promise((next) => setTimeout(next, 50));
          }
          server.close();
          await turn;
          await dropView().catch(() => {});
          server.closeIdleConnections();
          await rm(file, { force: true });
        },
      };
    },
    catch: (error) => ({ message: wordsOf(error) }),
  }), ({ close }) => Effect.promise(() => close().catch(() => {}))), ({ page }) => page);

/** A stop waited for (see the top): whether its owner finished it. */
export const ownerStop = (stop: OwnerStop): Effect.Effect<OwnerStopEnd, never, Notifier> =>
  Effect.gen(function* () {
    let over = false;
    /** The site the tab was last at. */
    let site = stop.sites[0]!.name;
    /** Whether the tab was at one of the stop's sites, so its owner is asked. */
    let begun = false;
    /** Whoever said it is finished, each told once the next look is over; none is left waiting as the page closes, which waits for them. */
    const asked: Array<(finished: boolean) => void> = [];
    let closing = false;
    const end = yield* Effect.scoped(Effect.gen(function* () {
      // Before the owner is told, and ended after the page is closed: nothing is typed unwatched, nor after the tab is read as clean.
      const typing = stop.typing === undefined ? yield* typingWatched(stop.browser, stop.targetId, stop.say, () => over, stop.quit) : stop.typing;
      const againMs = stop.noteAgainMs ?? NOTE_AGAIN_MS;
      const alone = stop.guard ?? (() => onlyUs(stop.browser.port));
      const guard = async () => {
        // The site last: finding who is connected takes long enough for the tab to go on meanwhile.
        await alone();
        return siteAt(stop, site);
      };
      const id = `export-browser-stop-${randomBytes(6).toString("hex")}`;
      const minutes = () => Math.max(1, Math.round((stop.until - Date.now()) / 60_000));
      const waits = () => `It waits ${minutes()} more minute${minutes() === 1 ? "" : "s"}.`;

      let wake = Deferred.makeUnsafe<void>();
      const done = () => new Promise<boolean>((heard) => {
        if (closing) return heard(over);
        asked.push(heard);
        Deferred.doneUnsafe(wake, Effect.void);
      });

      let page: StopPage | null = null;
      /** The link to the page; null: there can be none. Not known before a page is needed. */
      let link: string | null | undefined;
      /** The notes that were taken, by their ids. The page's and the window's do for whatever is asked next; a tap's for that site's own app alone. */
      const taken = new Set<string>();
      let sendFrom = 0;
      /** The owner told that `site` asks this and how to finish it, unless they were; again after a while when the note is not taken, since one that goes nowhere leaves them waiting on nothing. */
      const tell = (asks: OwnersAsk) => Effect.gen(function* () {
        const words = `${site} ${ASKS[asks]}`;
        const way: Way = asks === "app" ? "app" : link ? "page" : "window";
        const ids = { app: `${id}-app-${stop.sites.findIndex((one) => one.name === site)}`, page: id, window: `${id}-window` };
        if (Date.now() < sendFrom || [ids[way], ids.page, ids.window].some((one) => taken.has(one))) return;
        const note = {
          app: `${words}, for the captain. They tap it there, and need nothing else.`,
          // The link comes first: a Mac's own notification shows the first 200 characters alone (notifier.ts).
          page: `${words}: ${link} The captain finishes it on that page, from their phone, where alone it opens: hand it on as it is. The export browser's window does as well, on the computer that runs it.`,
          window: `${words}, for the captain. They finish it in the export browser's window, on the computer that runs it: there is no page for their phone.`,
        }[way];
        const sent = yield* Effect.result(Effect.flatMap(Notifier, (notifier) => notifier.note(ids[way], `${note} ${waits()}`)));
        if (sent._tag === "Success") {
          taken.add(ids[way]);
          return stop.say(`${words}: ${{ app: "the owner was told, and needs no page for it", page: "the owner was sent a page for it", window: "the owner was told to finish it in the browser's window" }[way]}`);
        }
        sendFrom = Date.now() + againMs;
        stop.say(`${words}: the owner's note could not be sent, and is tried again in ${againMs / 1000} seconds if it is still asked`);
      });
      for (;;) {
        // Before this look: who says it is finished during it is answered by the next one.
        wake = Deferred.makeUnsafe<void>();
        const hearers = asked.length;
        const notAlone = yield* Effect.promise(() => alone().then(() => null, () => HELD));
        /** Why the tab is at none of the stop's sites, when it is not: what is asked there is not put to them as theirs. */
        const elsewhere = yield* Effect.promise(() => siteAt(stop, site).then(({ name }) => ((site = name), null), (error: NotTheSite) => error.message));
        if (elsewhere !== null && !begun) {
          stop.say(`the tab is not at ${site}, so nobody is asked for anything`);
          return false;
        }
        begun = true;
        const held = elsewhere ?? notAlone;
        page?.tell({ site, held });

        // All that is said of the page, and whether it is over, is by this look alone: never by one before it, nor by one of a page of another site's, or read as the tab went on to one.
        const read = elsewhere === null ? yield* Effect.promise(() => stop.look(hearers > 0).catch(() => "unsure" as const)) : "unsure";
        const asks = read !== "unsure" && (yield* Effect.promise(() => siteAt(stop, site).then(({ name }) => name === site, () => false))) ? read : "unsure";
        over = asks === null;
        for (const heard of asked.splice(0, hearers)) heard(over);
        if (asks === null) return true;
        if (asks !== "unsure") {
          page?.asks(asks);
          if (asks !== "app" && link === undefined) {
            const phones = yield* Effect.promise(stop.phones ?? ownersPhones);
            const served = phones && (yield* Effect.result(servePage(stop, { site, asks, held }, typing, guard, done, () => over)));
            if (served?._tag === "Success") page = served.success;
            else stop.say(served ? `the page for the owner's phone could not be made (${served.failure.message})` : "no phone of the owner's is on this computer's Tailscale");
            link = phones && page ? `${phones.origin}${STOP_PATH}/${page.token}` : null;
            // Making it took a while: what is asked is read anew before the owner is told.
            continue;
          }
          yield* tell(asks);
        }
        yield* Effect.raceFirst(Effect.sleep(stop.lookMs ?? LOOK_MS), Deferred.await(wake));
      }
    }).pipe(
      Effect.timeoutOrElse({ duration: Math.max(0, stop.until - Date.now()), orElse: () => Effect.succeed(false) }),
      Effect.ensuring(Effect.sync(() => {
        closing = true;
        for (const heard of asked) heard(over);
      })),
    ));
    if (begun) stop.say(end ? `${site} asks nothing more` : `${site} still asked when the wait ended`);
    return { finished: end };
  });
