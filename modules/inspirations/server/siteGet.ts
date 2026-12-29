// How the preview worker asks a site anything: one GET at a time through a SiteGet, which is curl on the visits' host
// (visits/get.ts, visits/host.ts: this Mac by default, in a folder of the visits' own), or, for an X post, this Mac's
// reader of FxTwitter and X's media alone (fxtwitter.ts). Both kinds of preview read their sites through it:
// Instagram's embed pages and pictures (instagram.ts) and every other link's oEmbed or page (previews.ts). The worker
// is given one, and a test gives a made-up site.

import { Data, type Effect } from "effect";

/** What a site answered one GET with: its status, where a redirect sends it (its Location), its type, and its body's first bytes. */
export interface SiteAnswer {
  readonly status: number;
  readonly location: string | null;
  /** Its Content-Type, when it said one. */
  readonly contentType?: string | null;
  readonly body: Uint8Array;
}

/** The request failed on its way: the site could not be reached from the host, or its answer could not be read. */
export class Failed extends Data.TaggedError("Failed")<{ readonly message: string }> {}
/** The host could not be reached before the site was asked: nothing was asked, so the request waits for the host. */
export class Unreachable extends Data.TaggedError("Unreachable")<{ readonly message: string }> {}
/** The host was lost after the site answered: the site was asked, so it counts as a failed fetch. */
export class Lost extends Data.TaggedError("Lost")<{ readonly message: string }> {}

/**
 * One GET: `link`, with `headers` and no cookie, never following a redirect (its caller checks each), its body read to
 * at most `max` + 1 bytes (so one longer than `max` is known to be), in a time limit of its own.
 */
export type SiteGet = (link: string, headers: Readonly<Record<string, string>>, max: number) => Effect.Effect<SiteAnswer, Unreachable | Lost | Failed>;
