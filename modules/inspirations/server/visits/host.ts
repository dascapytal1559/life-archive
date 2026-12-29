// Where the inspirations' visits to sites run (all but an X post's, read on this Mac through FxTwitter: ../xPosts.ts):
// one of two hosts, chosen by the module's setting `visits`:
//
//   "mac"        this Mac (macHost.ts), the default: commands in a folder of the visits' own with a bare environment, a
//                pinned yt-dlp, and a headless Chrome with a throwaway profile, signed in to nothing and apart from the
//                owner's own
//   "site-host"  the site host (siteHost.ts; docs/site-host.md): a Linux machine reached by ssh, one container of its
//                own for each session, thrown away as it ends, holding curl, a pinned yt-dlp and Chromium
//
// A fetch, a download and each preview's try open one host for their length (a scope) and ask it for three things: a
// shell command in it, a file of it brought to this Mac, and its browser. What they do with those, and every message
// they write, is the same on each: the host gives its own words for where it is ("this Mac", "the site host").

import { Data, type Effect, type Scope } from "effect";

/**
 * What went wrong on the visits' host, said as it is; `timedOut` when a step ran past the time it was given, which is a
 * configuration error to fix (its budget, or what hung), never a reason to try again by itself.
 */
export class VisitFailed extends Data.TaggedError("VisitFailed")<{ readonly message: string; readonly timedOut?: boolean }> {}

/** A time as a failure says it: "90 s", "4 minutes". */
export const longTime = (ms: number): string => (ms < 120_000 ? `${Math.round(ms / 1000)} s` : `${Math.round(ms / 60_000)} minutes`);

/** A shell word, quoted for /bin/sh. */
export const sh = (word: string): string => `'${word.replace(/'/g, `'\\''`)}'`;

/** A page as a host's browser shows it. */
export interface PageLook {
  /** Its semantic outline: one node a line, `- link "View profile" [focusable=true]`, two spaces a level (page.ts reads it). */
  readonly outline: string;
  readonly title: string | null;
  /** The nodes that matched the look's query, by the ref a click names. */
  readonly refs: ReadonlyArray<{ readonly ref: string; readonly role: string; readonly name: string | null }>;
  /** A PNG of the tab, base64, when one was asked for and given. */
  readonly image: string | null;
}

/** A host's browser, for the length of the scope it was opened in: one tab, signed in to nothing. */
export interface HostBrowser {
  /** The tab opens `url`: a refusal (the browser's own words) when it would not. */
  readonly navigate: (url: string) => Effect.Effect<{ readonly refusal?: string }, VisitFailed>;
  /** The tab as it is: its outline, and its picture when `screenshot`; the nodes matching `query` as refs. */
  readonly look: (options: { readonly query?: string; readonly screenshot: boolean }) => Effect.Effect<PageLook, VisitFailed>;
  /** A click on the node a ref of the last look names. */
  readonly click: (ref: string) => Effect.Effect<void, VisitFailed>;
}

/** A host the visits run on, for as long as the scope it was reached in lasts. */
export interface VisitHost {
  /** What its messages call it: "this Mac", "the site host". */
  readonly name: string;
  /** Where a command ran, as a message starts: "on this Mac", "on the site host". */
  readonly at: string;
  /**
   * A shell command there (`what` names it in a failure), given `seconds`: what it printed, or why it failed; past its
   * time a timedOut failure, a configuration error to fix rather than a reason to try again.
   */
  readonly run: (command: string, seconds: number, what?: string) => Effect.Effect<string, VisitFailed>;
  /** The file `path` there brought into `folder` on this Mac, given `ms`: where it is now. */
  readonly bringOut: (path: string, folder: string, ms: number) => Effect.Effect<string, VisitFailed>;
  /** yt-dlp there, pinned (ytdlp.ts's version): fetched and checked first when the host does not hold it. The command that runs it. */
  readonly ytDlp: Effect.Effect<string, VisitFailed>;
  /** Its browser, opened for the scope with a profile of its own, new each time, and closed as it ends. */
  readonly browser: Effect.Effect<HostBrowser, VisitFailed, Scope.Scope>;
}

/** How a visit reaches its host: opened for the scope, a VisitFailed when it cannot be. */
export type Reach = () => Effect.Effect<VisitHost, VisitFailed, Scope.Scope>;

/** The hosts the module's `visits` setting chooses between. */
export const VISIT_HOSTS = ["mac", "site-host"] as const;
export type Visits = (typeof VISIT_HOSTS)[number];
