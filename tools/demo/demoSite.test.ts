// What a demo's pages may load (demoSite.ts's demoCsp, which site.ts writes into _headers): Cloudflare's Web Analytics
// beacon, as Pages writes it into each page it serves, loads and reports, and nothing else of another site's does.

import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { demoCsp, WEB_ANALYTICS } from "./demoSite.ts";
import { writeSite } from "./site.ts";

const SITE = "https://demo.example.org";
// The beacon's address as Pages wrote it into the public demos' pages on 7 December 2026 (its version's path changes).
const BEACON = "https://static.cloudflareinsights.com/beacon.min.js/vce701823e78c4301a35b7e07294d87301792088814092";

/** The policy's directives, each with its sources. */
function directives(policy: string): Map<string, string[]> {
  return new Map(policy.split(";").map((part) => part.trim().split(/\s+/)).map(([name, ...sources]) => [name!, sources]));
}

/**
 * Whether the policy lets a page at SITE load `url` under `directive` (falling back to default-src as browsers do), by
 * the sources this policy uses: 'self', a scheme (data:, blob:), and an origin alone, which allows every path under it.
 */
function allows(policy: string, directive: string, url: string): boolean {
  const all = directives(policy);
  const sources = all.get(directive) ?? all.get("default-src") ?? [];
  const { origin, protocol } = new URL(url, SITE);
  return sources.some((source) => (source === "'self'" ? origin === SITE : source.endsWith(":") ? source === protocol : source === origin));
}

describe("a demo's Content-Security-Policy", () => {
  const policy = demoCsp();

  it("lets Cloudflare's Web Analytics beacon load, as Pages writes it into a page", () => {
    expect(allows(policy, "script-src", BEACON)).toBe(true);
  });

  it("lets the beacon report a visit, to the site's own /cdn-cgi/rum or to Cloudflare's", () => {
    expect(allows(policy, "connect-src", "/cdn-cgi/rum?req")).toBe(true);
    expect(allows(policy, "connect-src", `${WEB_ANALYTICS.report}/cdn-cgi/rum`)).toBe(true);
  });

  it("lets nothing else of another site's in: the beacon's origin only for scripts, its report's only for connections", () => {
    const outside = [...directives(policy)].flatMap(([name, sources]) => sources.filter((source) => /^https?:\/\//.test(source)).map((source) => `${name} ${source}`));
    expect(outside).toEqual([`script-src ${WEB_ANALYTICS.script}`, `connect-src ${WEB_ANALYTICS.report}`]);
    expect(allows(policy, "script-src", "https://elsewhere.example/beacon.min.js")).toBe(false);
    expect(allows(policy, "script-src", `${WEB_ANALYTICS.report}/beacon.min.js`)).toBe(false);
    expect(allows(policy, "connect-src", `${WEB_ANALYTICS.script}/cdn-cgi/rum`)).toBe(false);
    for (const directive of ["img-src", "style-src", "font-src", "frame-src", "worker-src"]) expect(allows(policy, directive, BEACON), directive).toBe(false);
  });

  it("is what the site's _headers gives every page", async () => {
    const out = mkdtempSync(join(tmpdir(), "life-archive-demo-csp-"));
    try {
      await writeSite(out, { withConsole: false, home: "/pages/made-up/" });
      expect(readFileSync(join(out, "_headers"), "utf8")).toContain(`/*\n  Content-Security-Policy: ${policy}\n`);
    } finally {
      rmSync(out, { recursive: true, force: true });
    }
  });
});
