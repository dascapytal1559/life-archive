// One tab of the export browser, live, for its owner to finish what it stopped at from their phone (ownerStop.ts):
// its picture as Chrome draws it (DevTools' screencast, which draws a minimized window's tab too), and their taps, drags
// and typing put into it. Its own DevTools connection, from the process that holds the browser, so the check of who is
// connected (clients.ts) counts it as that holder's.
//
// The tab is laid out at the phone's shape while it is viewed, and put back after. Input is the mouse's: the browser has
// no touch screen, and a page that asks for one mouse alone (a puzzle's slider) answers it.
//
// Whether it may is asked before each picture is begun or handed on and before each thing is done, never once for
// several: `allow` answers where the tab is, and throws once the stop is over, while the tab is at none of the stop's
// sites, or while another program is connected to the browser. Nothing here says or keeps what is typed or shown: the
// last picture is in memory alone, and goes with the view.
//
// A plain native helper (docs/effect.md, "Which side of the rule"): one connection, closed with the view.

import { Tab } from "../siteHost/remote/browser.ts";
import type { At, StopAct } from "../../viewer/stopWire.ts";
import { answering, BrowserUnavailable, type ExportBrowser } from "./browser.ts";

/** The narrowest a phone's tab is laid out, in the page's own pixels: reCAPTCHA's pictures are 400 wide. */
const NARROWEST = 440;
const WIDEST = 1280;
const TALLEST = 1600;
/** Pictures are drawn at twice the page's pixels, as a phone's screen shows them. */
const DENSITY = 2;
/** The least time between two pictures. Chrome sends the next only once the last is acknowledged, and the export browser draws with no limit on its rate. */
const PICTURE_MS = 60;
/** How long after the last picture one more is asked for: Chrome drops a frame drawn while two are unacknowledged. */
const SETTLE_MS = 400;
/** How far ahead of the clock a picture's own time may be: Chrome gives the moment it expects it on the screen, not the one it was drawn at. */
const AHEAD_MS = 100;
/** How long the view waits for the browser's answer to one request before it gives the connection up. */
const ANSWER_MS = 20_000;

/** Where the tab is: the stop's site, by its name, and the host. */
export interface Place {
  readonly name: string;
  readonly host: string;
}

export interface LiveView {
  /** The tab laid out for a screen of this shape, and its picture begun: the one there now is sent, whether or not it was before. */
  readonly begin: (width: number, height: number) => Promise<void>;
  /** No picture drawn until it is begun again. */
  readonly pause: () => Promise<void>;
  /** One act done, as its own `allow` lets it. What was wrong, in words for the page, or null. */
  readonly act: (act: Exclude<StopAct, { do: "done" }>, allow: () => Promise<unknown>) => Promise<string | null>;
  /** The tab's layout put back and the connection closed. */
  readonly close: () => Promise<void>;
}

/** The tab `targetId` of `browser` viewed live, each new picture (base64 JPEG) handed to `picture` with where the tab was as it was drawn, nothing begun or handed on but as `allow` lets it (see the top). */
export async function openLiveView(browser: ExportBrowser, targetId: string, allow: () => Promise<Place>, picture: (jpeg: string, place: Place) => void): Promise<LiveView> {
  const socket = await answering(browser);
  if (!socket) throw new BrowserUnavailable({ reason: "no-devtools", message: "the export browser does not answer" });
  const tab = await Tab.chosenTab(socket, () => targetId, { openMs: ANSWER_MS, answerMs: ANSWER_MS });
  const { cdp, sessionId } = tab.devtools();
  const send = (method: string, params: Record<string, unknown> = {}) => cdp.send(method, params, sessionId);
  try {
    await send("Emulation.setFocusEmulationEnabled", { enabled: true });
  } catch (error) {
    tab.detach();
    throw error;
  }

  let size = { width: 0, height: 0 };
  let last = "";
  let frames = 0;
  let shown = 0;
  let settling: ReturnType<typeof setTimeout> | null = null;
  /** The next picture is the one asked for once things settled: it asks for no other. */
  let settled = false;
  /** The frame the owner chose by a tap: a code may go into it, though its boxes cannot be read. */
  let chosenFrame: number | null = null;

  const still = async () => {
    if (settling) clearTimeout(settling);
    settling = null;
    await send("Page.stopScreencast").catch(() => {});
  };
  const cast = async () => {
    await still();
    await allow();
    // Stopped again in the same breath: another may have been begun while this one was asked about (the settled picture's,
    // a new shape's), and Chrome refuses one begun over it.
    await Promise.all([still(), send("Page.startScreencast", { format: "jpeg", quality: 70, maxWidth: size.width * DENSITY, maxHeight: size.height * DENSITY })]);
  };
  /** The time of the first picture that is surely of the page the tab is at. One of the page it left may come after it went, since Chrome packs a picture before it sends it; one of the new page left out for being too early is asked for again (SETTLE_MS). */
  let since = 0;
  const offWent = cdp.on("Page.frameNavigated", sessionId, ({ frame }) => {
    if ((frame as { parentId?: string }).parentId !== undefined) return;
    since = Date.now() + AHEAD_MS;
    settled = false;
  });
  const offFrames = cdp.on("Page.screencastFrame", sessionId, (frame) => {
    if (settling) clearTimeout(settling);
    settling = null;
    if (settled) settled = false;
    else settling = setTimeout(() => {
      settled = true;
      void cast().catch(() => {});
    }, SETTLE_MS);
    const turn = ++frames;
    const drawn = ((frame.metadata as { timestamp?: number }).timestamp ?? Date.now() / 1000) * 1000;
    const show = async () => {
      const place = await allow();
      if (drawn < since) return;
      const jpeg = String(frame.data);
      // Two may be asked about at once, and the later one let through first.
      if (turn < shown || `${place.host} ${jpeg}` === last) return;
      shown = turn;
      last = `${place.host} ${jpeg}`;
      picture(jpeg, place);
    };
    // One not allowed is dropped. Chrome draws the next only once this is acknowledged, so it is asked for no faster than it is let through.
    void show().catch(() => {}).then(() => setTimeout(() => void send("Page.screencastFrameAck", { sessionId: frame.sessionId }).catch(() => {}), PICTURE_MS));
  });

  const at = ({ x, y }: At) => ({ x: Math.round(x * size.width), y: Math.round(y * size.height) });
  const mouse = (type: string, place: At, more: Record<string, unknown> = {}) => send("Input.dispatchMouseEvent", { type, ...at(place), ...more });
  const press = (place: At) => mouse("mousePressed", place, { button: "left", buttons: 1, clickCount: 1 });
  const lift = async (place: At) => {
    await mouse("mouseReleased", place, { button: "left", buttons: 0, clickCount: 1 });
    // A tap that sent the tab on leaves no page to ask.
    chosenFrame = await tab.focusedFrame().catch(() => null);
  };

  return {
    begin: async (width, height) => {
      const wide = Math.min(WIDEST, Math.max(NARROWEST, Math.round(width)));
      size = { width: wide, height: Math.min(TALLEST, Math.max(200, Math.round((height * wide) / width))) };
      await allow();
      await send("Emulation.setDeviceMetricsOverride", { width: size.width, height: size.height, deviceScaleFactor: DENSITY, mobile: false });
      last = "";
      await cast();
    },
    pause: still,
    act: async (act, allowed) => {
      await allowed();
      switch (act.do) {
        case "tap":
          await mouse("mouseMoved", act);
          await press(act);
          await lift(act);
          return null;
        case "scroll":
          await mouse("mouseWheel", act, { deltaX: Math.round(-act.dx * size.width), deltaY: Math.round(-act.dy * size.height) });
          return null;
        case "press":
          await mouse("mouseMoved", act);
          await press(act);
          return null;
        case "move":
          await mouse("mouseMoved", act, { button: "left", buttons: 1 });
          return null;
        case "lift":
          await lift(act);
          return null;
        case "type":
          await send("Input.insertText", { text: act.text });
          return null;
        case "key":
          await tab.pressKey(act.key);
          return null;
        case "code":
          return (await tab.giveCode(act.code, allowed, chosenFrame)) ? null : "No single box for a code could be told apart on the page, so nothing was sent. Tap the box in the picture, then type the code in the field below it.";
      }
    },
    close: async () => {
      offWent();
      offFrames();
      await still();
      await send("Emulation.clearDeviceMetricsOverride").catch(() => {});
      tab.detach();
    },
  };
}
