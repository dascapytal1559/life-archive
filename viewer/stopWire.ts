// The stop page's words with the export browser's holder (server/exportBrowser/ownerStop.ts; docs/data.md's "A stop on
// your phone"): what the page is told of the stop that waits and its tab, and what it sends the tab. The archive's
// server (server/archive/stop.ts) hands each on and reads none.

import type { OwnersAsk } from "../server/siteHost/remote/ownerAsks.ts";
import { VIEWER_BASE } from "./wire.ts";

export type { OwnersAsk };

/** Where a stop's page is: a step below this, its link's token. */
export const STOP_PATH = `${VIEWER_BASE}/stop`;

/** What a site asks, as its owner reads it after the site's name, on the page and in the note alike. */
export const ASKS: Record<OwnersAsk, string> = {
  "sign-in": "asks you to sign in",
  code: "asks for a code",
  app: "waits for you to approve the sign-in in its own app",
  puzzle: "shows a puzzle to solve",
  check: "asks whether it is you",
  other: "asks for something only you can give",
};

/** A stop as its page is told it, each time anything of it changes. */
export interface StopState {
  /** Grows with every change: the page asks for what comes after the one it has. */
  readonly version: number;
  /** waiting; finished, the page asks nothing more; ended, its wait ran out. */
  readonly phase: "waiting" | "finished" | "ended";
  readonly site: string;
  /** Null while that is not known: the tab has gone on to this site, and no look has said what it asks. */
  readonly asks: OwnersAsk | null;
  /** When its wait ends, in milliseconds. */
  readonly until: number;
  /** The host the tab was at as the picture there is now was drawn (a page without an address bar says so itself); null while there is none. */
  readonly at: string | null;
  /** Why nothing is shown or taken now (another program is connected to the browser, or the tab is at another site); null when all is well. */
  readonly held: string | null;
  /** The tab's picture, a JPEG in base64, when it changed since the version asked after; null when it did not. */
  readonly picture: string | null;
}

/** A place on the tab's picture: how far across and down it, 0 to 1. */
export interface At {
  readonly x: number;
  readonly y: number;
}

/** One thing done on the page, in the order it was. */
export type StopAct =
  | ({ readonly do: "tap" } & At)
  /** The page moved under a finger, by this much of the picture's width and height. */
  | ({ readonly do: "scroll"; readonly dx: number; readonly dy: number } & At)
  | ({ readonly do: "press" | "move" | "lift" } & At)
  | { readonly do: "type"; readonly text: string }
  | { readonly do: "key"; readonly key: "Enter" | "Backspace" | "Tab" }
  | { readonly do: "code"; readonly code: string }
  /** The owner says it is finished: the page is looked at now. */
  | { readonly do: "done" };

/** What the page sends: the acts, and the site it showed its owner as they did them. One done at another than the stop is at now is not done. */
export interface ActsSent {
  readonly site: string;
  readonly acts: readonly StopAct[];
}

/** The answer to a batch of acts: null when each was done, else why one was not, in words for the page. */
export interface ActAnswer {
  readonly problem: string | null;
}

/** The most characters one act may carry, and the most acts one request may. */
export const MOST_TEXT = 500;
export const MOST_ACTS = 100;
