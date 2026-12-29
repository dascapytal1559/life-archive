// How a built demo's site is served (docs/demo.md), wherever it is: on Cloudflare Pages (site.ts writes its
// _headers) and on this machine to look at (serve.ts): the types of its files, and what a browser may load in
// its pages.

/** The types of a demo's files, by their extension. */
export const FILE_TYPES: Readonly<Record<string, string>> = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8",
  ".wasm": "application/wasm", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp", ".woff2": "font/woff2",
  ".pbf": "application/x-protobuf", ".mvt": "application/vnd.mapbox-vector-tile", ".gz": "application/gzip",
  ".wav": "audio/wav", ".glb": "model/gltf-binary",
};

/**
 * Cloudflare's Web Analytics, the public demos' cookieless count of visits: Pages writes its beacon into every page it
 * serves (a module script from `script`, with its integrity hash), and the beacon reports each visit to the site's own
 * /cdn-cgi/rum, or, in a version of it that names no version of its own, to `report`'s (Cloudflare's "Content Security
 * Policy (CSP)" for Web Analytics names these two origins). Nothing else of another site's is let in.
 */
export const WEB_ANALYTICS = { script: "https://static.cloudflareinsights.com", report: "https://cloudflareinsights.com" } as const;

/**
 * What a browser may load in a demo's pages: their own site's files, SQLite's WebAssembly, the console's frame of
 * friend-map's page, and Cloudflare's Web Analytics beacon and its report (WEB_ANALYTICS), nothing else of another site's.
 */
export function demoCsp(): string {
  const own = "'self'";
  return [
    `default-src ${own}`,
    `script-src ${own} 'wasm-unsafe-eval' ${WEB_ANALYTICS.script}`,
    `style-src ${own} 'unsafe-inline'`,
    `img-src ${own} data: blob:`,
    `font-src ${own} data:`,
    `connect-src ${own} data: blob: ${WEB_ANALYTICS.report}`,
    `worker-src ${own} blob:`,
    `frame-src ${own}`,
    // Browsers match the pages framing one by their origin alone, so this one is the site's, never a path.
    "frame-ancestors 'self'",
    "base-uri 'none'",
    "form-action 'none'",
    "object-src 'none'",
  ].join("; ");
}

/** The rest of a demo page's headers: no referrer, no devices, nothing guessed of a file's type. */
export const DEMO_HEADERS: ReadonlyArray<readonly [string, string]> = [
  ["X-Content-Type-Options", "nosniff"],
  ["Referrer-Policy", "no-referrer"],
  ["Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=(), usb=()"],
];
