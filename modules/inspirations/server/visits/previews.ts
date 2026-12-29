// Every other link's preview (../previews.ts: YouTube's public oEmbed, any other page's meta tags; an X post's is read
// on this Mac through FxTwitter instead) asked from the visits' host (host.ts: this Mac or the site
// host). One preview is one session with the host (get.ts): each request, its redirects included, one curl there,
// logged out, http or https, at most 8 s of the site's time. When the host cannot be reached before the site is asked,
// the preview fails Unreachable and waits for it (worker.ts), never asked another way.

import { Effect } from "effect";
import { fetchPreview, type PreviewFailed, type PreviewFound } from "../previews.ts";
import type { Unreachable } from "../siteGet.ts";
import type { PreviewWork } from "../store.ts";
import { type SiteRules, hostSiteGet } from "./get.ts";
import type { Reach } from "./host.ts";

/** A preview's curl: http or https (mayFetch's links), 8 s of the site's time for one answer, as the Mac's fetch had. */
export const PREVIEW_RULES: SiteRules = { httpToo: true, seconds: 8 };

/** The preview of `work`'s link, asked from the host `reach` reaches (see the top): its requests in one session, its folders removed after. */
export const previewOnHost = (work: PreviewWork, reach: Reach): Effect.Effect<PreviewFound, PreviewFailed | Unreachable> =>
  Effect.scoped(Effect.flatMap(hostSiteGet(reach, PREVIEW_RULES), (get) => fetchPreview(work, { get })));
