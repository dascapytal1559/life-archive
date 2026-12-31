// The export browser's tab made fit to hand back once its owner has finished a stop on it (ownerStop.ts), or has not:
// whoever drives it next, an agent or a round, finds nothing the owner typed in it.
//
//   watched    from before the owner is told until the stop is over, in every frame of the tab, whatever page it goes
//              to: whether they typed, from their phone or in the browser's own window. In a world of the page's own
//              scripts can't reach, so a page neither sees it nor stops it
//   blank      a tab they typed in, one they did not finish, or one not watched in each of its frames goes to
//              about:blank, and its history is let go, which would bring its pages back. A page may show what was typed
//              anywhere (its words, its title, its address), so none it was typed in is read to see whether it is clean
//   quit       a tab that will not go there takes the whole browser with it: the next step then finds no browser,
//              rather than the owner's code. One that will not quit either fails the stop (TabNotCleared), and
//              whatever kept the agents out goes on keeping them out
//
// What was typed never leaves the page: only that something was.

import { Effect, type Scope } from "effect";
import { Tab } from "../siteHost/remote/browser.ts";
import type { Cdp } from "../siteHost/remote/cdp.ts";
import { answering, BrowserUnavailable, type ExportBrowser, quitBrowser } from "./browser.ts";

const WORLD = "life-archive-typing";
/** What the watch in a page calls once something is typed there. */
const TYPED = "lifeArchiveTyped";
const ANSWER_MS = 10_000;
const BLANK_MS = 5000;

/** The tab may still hold what its owner typed, in a browser that is still running: nobody may be given it. */
export class TabNotCleared extends Error {}

/** Runs in the page, so it uses nothing of this file's. */
function watch(typed: string): void {
  let untold = false;
  let tell = (_said: string): void => void (untold = true);
  // The browser puts it here a moment after the page is: what was typed by then is told once it has, a call before that being dropped.
  Object.defineProperty(globalThis, typed, {
    set: (put: typeof tell) => {
      tell = put;
      if (untold) queueMicrotask(() => tell(""));
    },
  });
  addEventListener("input", (event) => {
    const one = event.composedPath()[0];
    // A box ticked or a slider moved is no typing, and a puzzle is made of them; no text field but the plainest says so by its event.
    const isText = event instanceof InputEvent || (one instanceof Element && one.matches("textarea, select, input:not([type=button], [type=checkbox], [type=color], [type=file], [type=image], [type=radio], [type=range], [type=reset], [type=submit])"));
    if (event.isTrusted && isText) tell("");
  }, true);
}

export interface TypingWatch {
  /** Something of the owner's goes into the tab, whether or not its page is seen to take it. */
  readonly typed: () => void;
  /** The tab made fit to hand back (see the top), and the watch ended; throws TabNotCleared when it could not be. `finished`: whether the page asks nothing more. */
  readonly handBack: (finished: boolean) => Promise<void>;
}

/**
 * Every session of the tab's own frames, those another process draws among them, watched from now: `typed` is told, and
 * once what is returned has answered it has been, of all that was typed so far. That fails when any of them was there
 * unwatched, though it is gone by then, or one there now does not say.
 */
async function watched(cdp: Cdp, pageSession: string, typed: () => void): Promise<() => Promise<void>> {
  /** The frames another process draws, by session, each with its watch as it was begun. */
  const framed = new Map<string, Promise<void>>();
  /** A page of the tab's was there with no watch in it. It stays so once that page is gone: what was typed in a frame, the page around it may repeat. */
  let missed = false;
  /** The watches being put in a page now, each by its session. */
  const arming = new Set<{ readonly sessionId: string }>();
  const arm = (sessionId: string, began: Promise<unknown>) => {
    const one = { sessionId };
    arming.add(one);
    began.then(() => arming.delete(one), () => (missed = true));
  };
  // Chrome puts a binding only in the pages there now, unless Runtime is enabled for good, which a page can tell: so again for each page.
  const bind = (sessionId: string) => cdp.send("Runtime.addBinding", { name: TYPED, executionContextName: WORLD }, sessionId);
  const take = async (sessionId: string): Promise<void> => {
    cdp.on("Target.attachedToTarget", sessionId, (params) => {
      const type = (params.targetInfo as { type?: string } | undefined)?.type;
      if (type !== "iframe" || typeof params.sessionId !== "string") return;
      const began = take(params.sessionId);
      arm(params.sessionId, began);
      framed.set(params.sessionId, began);
    });
    cdp.on("Target.detachedFromTarget", sessionId, (params) => {
      framed.delete(String(params.sessionId));
      if ([...arming].some((one) => one.sessionId === params.sessionId)) missed = true;
    });
    cdp.on("Page.frameNavigated", sessionId, () => arm(sessionId, bind(sessionId)));
    cdp.on("Runtime.bindingCalled", sessionId, (params) => params.name === TYPED && typed());
    await cdp.send("Page.enable", {}, sessionId);
    await cdp.send("Page.addScriptToEvaluateOnNewDocument", { source: `(${watch.toString()})(${JSON.stringify(TYPED)})`, worldName: WORLD, runImmediately: true }, sessionId);
    await bind(sessionId);
    await cdp.send("Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: false, flatten: true }, sessionId);
  };
  await take(pageSession);
  // What a binding lets a page tell comes after its own answer, and before the next one.
  const told = async (sessionId: string, began?: Promise<void>) => {
    await began;
    await bind(sessionId);
    await cdp.send("Page.getFrameTree", {}, sessionId);
  };
  return async () => {
    await told(pageSession);
    // One that comes meanwhile is asked too: a Map is gone through to its last.
    for (const [sessionId, began] of framed) await told(sessionId, began).catch((error: unknown) => {
      if (framed.has(sessionId)) throw error;
    });
    if (missed) throw new Error("a page of the tab's was not watched");
  };
}

/** The tab watched for the scope's life (watchTyping), then handed back as `finished` says then: a defect of the scope's when it could not be cleared, for no caller to go on past. */
export const typingWatched = (browser: ExportBrowser, targetId: string, say: (line: string) => void, finished: () => boolean, quit?: () => Promise<boolean>): Effect.Effect<TypingWatch, never, Scope.Scope> =>
  Effect.acquireRelease(Effect.promise(() => watchTyping(browser, targetId, say, quit)), (watch) => Effect.promise(() => watch.handBack(finished())));

/** The tab `targetId` of `browser` watched for its owner typing in it, by a connection of this process's own. `quit`: quitBrowser's, unless a test's. */
async function watchTyping(browser: ExportBrowser, targetId: string, say: (line: string) => void, quit: () => Promise<boolean> = () => quitBrowser(browser)): Promise<TypingWatch> {
  const connect = async () => {
    const socket = await answering(browser);
    if (!socket) throw new BrowserUnavailable({ reason: "no-devtools", message: "the export browser does not answer" });
    return Tab.chosenTab(socket, () => targetId, { openMs: ANSWER_MS, answerMs: ANSWER_MS });
  };
  let tab: Tab | null = null;
  let any = false;
  let settled: (() => Promise<void>) | null = null;
  try {
    tab = await connect();
    const { cdp, sessionId } = tab.devtools();
    settled = await watched(cdp, sessionId, () => (any = true));
  } catch {
    // Not watched, so not taken as untouched below.
    tab?.detach();
    tab = null;
  }

  const blank = async (on: Tab): Promise<void> => {
    const { cdp, sessionId } = on.devtools();
    const answer = (accept: boolean) => void cdp.send("Page.handleJavaScriptDialog", { accept }, sessionId).catch(() => {});
    // Only the page's asking whether to leave it is answered yes: anything else it asks is its owner's to agree to.
    const off = cdp.on("Page.javascriptDialogOpening", sessionId, ({ type }) => answer(type === "beforeunload"));
    try {
      // One that was open already holds everything up, and what it asks is not known.
      answer(false);
      const gone = cdp.once("Page.loadEventFired", sessionId, BLANK_MS);
      await cdp.send("Page.navigate", { url: "about:blank" }, sessionId);
      await gone;
      if ((await on.url()) !== "about:blank") throw new Error("the tab stayed where it was");
      await cdp.send("Page.resetNavigationHistory", {}, sessionId);
    } finally {
      off();
    }
  };

  return {
    typed: () => (any = true),
    handBack: async (finished) => {
      try {
        if (finished && tab && settled) {
          const heard = await settled().then(() => true, () => false);
          if (heard && !any) return;
        }
        const goes = async () => {
          if (tab && (await blank(tab).then(() => true, () => false))) return true;
          // A connection that ended is no reason to end the browser: once more, on a new one.
          tab?.detach();
          tab = await connect().catch(() => null);
          return tab !== null && (await blank(tab).then(() => true, () => false));
        };
        if (await goes()) return say("the tab was sent to about:blank, so nothing typed at this stop is left in it");
        say("the tab could not be sent to about:blank, so the browser is quit, for nothing typed at this stop to be left for whoever drives it next");
        if (!(await quit())) throw new TabNotCleared("the tab could not be sent to about:blank, and the browser would not quit: what was typed at this stop may still be in it");
      } finally {
        tab?.detach();
      }
    },
  };
}
