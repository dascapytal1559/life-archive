// Instagram's previews (../instagram.ts) asked from the visits' host (host.ts: this Mac or the site host).
// One post's try is one session with the host (get.ts): its embed page and then its picture, each one curl there,
// logged out, only https, at most 15 s of Instagram's time. When the host cannot be reached before Instagram is asked
// the try is unreachable: the post waits for it (worker.ts), never asked another way.

import { Effect } from "effect";
import { type InstagramPace, type InstagramTry, tryInstagram, type TryWants } from "../instagram.ts";
import { type SiteRules, hostSiteGet } from "./get.ts";
import type { Reach } from "./host.ts";

/** Instagram's curl: https only, 15 s of its time for one answer. */
export const INSTAGRAM_RULES: SiteRules = { httpToo: false, seconds: 15, name: "Instagram" };

/** One try at Instagram's post `code` from the visits' host (see the top): its page and picture in one session, its folders removed after. */
export const tryInstagramOnHost = (code: string, pace: InstagramPace, wants: TryWants, reach: Reach): Effect.Effect<InstagramTry> =>
  Effect.scoped(
    Effect.gen(function* () {
      const reached = yield* Effect.result(hostSiteGet(reach, INSTAGRAM_RULES));
      if (reached._tag === "Failure") return { outcome: "unreachable" as const, note: reached.failure.message };
      return yield* tryInstagram(code, reached.success, pace, wants);
    }),
  );
