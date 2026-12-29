// A demo site at an address of its own (a custom domain on its Cloudflare Pages project) is at that address alone: every
// *.pages.dev address of its project (the project's own, and each deployment's, <hash>.<project>.pages.dev) either
// sends there or answers nothing, as the site says (PagesDev):
//
//   send  a permanent redirect (301) to the same path and query at the site's address. The public demo's (deploy.ts),
//         the captain's words of 2 December 2026: "we dont need this url anymore. host it at
//         life-archive.dascapytal.com for now".
//   off   a 404 with nothing of the site in it, no link to the site's address either: the address is switched off.
//         Friend Map's own site's (its demo-site.json, moduleSite.ts), the captain's choice of 7 December 2026, asked
//         whether friend-map-demo.pages.dev should send on, keep serving, or "Switch it off so it no longer answers."
//
// It is the site's _worker.js (Pages' "advanced mode"), which the build writes into the folder it deploys (site.ts's
// writeSite) and Pages runs before every request: a *.pages.dev host is answered here, and every other request is the
// site's files as before, through env.ASSETS, the same files, _redirects, _headers and 404s. A Pages Function middleware
// (functions/_middleware.js) would do the same, but wrangler reads functions/ from the folder it is run in, the
// checkout's root, which every demo site's deploy shares, so it would go to every site alike; the _worker.js goes only
// in the build of the site that names an address, with that site's answer. Cloudflare's own ways are set on the account
// and held by no test: a Bulk Redirect (send), or Cloudflare Access over the project's previews (a sign-in page, not
// nothing, and not the project's own address).
//
// The worker runs only in the deployments that hold it: a deployment made before it still answers at its own address
// with its own old site until it is deleted (docs/demo.md's "At its domain alone").

import { writeFile } from "node:fs/promises";
import { join } from "node:path";

/** The file Pages runs before every request, at the deployed folder's root (never served itself). */
export const WORKER_FILE = "_worker.js";

/** What a site at an address of its own answers on its project's *.pages.dev addresses (see the top). */
export type PagesDev = { readonly answer: "send"; readonly address: string } | { readonly answer: "off" };

/** The words a site's settings name each answer by (a module's demo-site.json's `pagesDev`). */
export const PAGES_DEV_ANSWERS = ["send", "off"] as const satisfies readonly PagesDev["answer"][];

/** Why `address` cannot be a site's own address, or null: it must be an https origin alone (no path, query or port), not a pages.dev one. */
export function addressRefusal(address: string): string | null {
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    return `${JSON.stringify(address)} is not an address`;
  }
  if (url.protocol !== "https:" || url.port !== "" || url.origin !== address) return `${address} is not a site's own address: an https origin alone, as https://example.org, with no path, query or port`;
  if (url.hostname.endsWith(".pages.dev")) return `${address} is a pages.dev address, which this answers for`;
  return null;
}

/** A *.pages.dev request's answer in the worker, as its source: a redirect to the site's address, or a bare 404. */
function pagesDevAnswer(pagesDev: PagesDev): { readonly head: string; readonly answer: string } {
  if (pagesDev.answer === "off") {
    return {
      head: `// Every *.pages.dev address of this site's Cloudflare Pages project is switched off: a 404 with nothing of the site\n// in it;`,
      answer: `new Response("Not found\\n", { status: 404, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex" } })`,
    };
  }
  const refusal = addressRefusal(pagesDev.address);
  if (refusal) throw new Error(refusal);
  return {
    head: `// The site is at ${pagesDev.address} alone: every *.pages.dev address of its Cloudflare Pages project is sent there, the\n// same path and query, for good (301);`,
    answer: `Response.redirect(${JSON.stringify(pagesDev.address)} + url.pathname + url.search, 301)`,
  };
}

/** The _worker.js that answers the site's *.pages.dev addresses as `pagesDev` says (see the top). */
export function oneAddressWorker(pagesDev: PagesDev): string {
  const { head, answer } = pagesDevAnswer(pagesDev);
  return `${head} every other request is the site's files (tools/demo/oneAddress.ts).
export default {
  fetch(request, env) {
    const url = new URL(request.url);
    if (url.hostname.endsWith(".pages.dev")) return ${answer};
    return env.ASSETS.fetch(request);
  },
};
`;
}

/** Writes the _worker.js that answers the built site at `out`'s *.pages.dev addresses as `pagesDev` says. */
export async function writeOneAddress(out: string, pagesDev: PagesDev): Promise<void> {
  await writeFile(join(out, WORKER_FILE), oneAddressWorker(pagesDev));
}
