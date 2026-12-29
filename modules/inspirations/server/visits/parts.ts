// What a fetch (fetch.ts) could not get, part by part, and why: kept with what was seen (seen.ts) and told to an agent
// (agents.ts). A fetch keeps everything it made, whatever else failed: a part it could not get is listed here, never
// lost with the rest. "Nothing to hear" (a sound with no words: music, other sounds, silence) is not missing: it is a
// transcript made, with no words in it. A part that ran past the time its step was given is a configuration error
// (the step's budget, or a program that hung): logged as one, and never tried again by itself.

import { Schema } from "effect";

/**
 * The parts a fetch makes: the page's pictures, an Instagram post's own picture files (`originals`: missing when
 * screenshots of its page stand for them), the video, its frames, its transcript, and its sound heard.
 */
export const FETCH_PARTS = ["pictures", "originals", "video", "frames", "transcript", "sound"] as const;
export type FetchPart = (typeof FETCH_PARTS)[number];

/**
 * Why a part is missing: it failed (a fetch may try it again), it ran past its time (a configuration error to fix
 * first), or nothing on this Mac can make it (its program or model not set up).
 */
export const MISSING_CAUSES = ["failed", "timed out", "not set up"] as const;
export type MissingCause = (typeof MISSING_CAUSES)[number];

/** A part a fetch could not get, why, and its cause. */
export interface MissingPart {
  readonly part: FetchPart;
  readonly why: string;
  readonly cause: MissingCause;
}

/** What a step that may make nothing says instead: why, and its cause; "no sound" when there was nothing for it (not missing). */
export interface Unmade {
  readonly why: string;
  readonly cause: MissingCause | "no sound";
}

/** The cause of a failure that may have run out of time. */
export const causeOf = (error: { readonly timedOut?: boolean }): MissingCause => (error.timedOut ? "timed out" : "failed");

/** The line kept as the item's note: each missing part's why, in order; null when it got everything. */
export const noteOf = (missing: readonly MissingPart[]): string | null => missing.map((m) => m.why).join("; ") || null;

const MissingList = Schema.Array(Schema.Struct({ part: Schema.Literals(FETCH_PARTS), why: Schema.String, cause: Schema.Literals(MISSING_CAUSES) }));

/** The missing parts as kept (JSON), or null for a fetch kept before they were (its note alone says what it lacks). */
export function readMissing(json: string | null): MissingPart[] | null {
  if (json === null) return null;
  try {
    return [...Schema.decodeUnknownSync(MissingList)(JSON.parse(json))];
  } catch {
    return null;
  }
}
