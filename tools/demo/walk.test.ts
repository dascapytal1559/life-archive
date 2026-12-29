// The walk of a built demo (walk.ts) on a made-up build of a few files: what it says of a page that lands on the site's
// 404 page and of one that loads what its Content-Security-Policy refuses, and nothing of a page that does neither. The
// walk in headless Chrome is skipped, saying so, where Playwright's engine is not downloaded; the public demo's own walk
// is shipped/tools/demo/everyModule.test.ts's.

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { cspRefusal, walkBuilt } from "./walk.ts";

/** Why Chrome's headless engine cannot start here, or null when it can. */
const NO_ENGINE = await import("playwright-core").then(
  async ({ chromium }) => {
    try {
      await (await chromium.launch()).close();
      return null;
    } catch (error) {
      return (error as Error).message.split("\n")[0]!;
    }
  },
  (error: Error) => error.message,
);

describe("a console line of the Content-Security-Policy", () => {
  it("is a refusal when the browser writes it as an error, and not when the policy only reports", () => {
    const refused = `Loading the script 'https://cdn.example.invalid/pond.js' violates the following Content Security Policy directive: "script-src 'self'". The action has been blocked.`;
    expect(cspRefusal("error", `${refused}\n`)).toBe(refused);
    const older = `Refused to load the script 'https://cdn.example.invalid/pond.js' because it violates the following Content Security Policy directive: "script-src 'self'".`;
    expect(cspRefusal("error", older)).toBe(older);
    expect(cspRefusal("warning", refused)).toBeNull();
    expect(cspRefusal("error", `[Report Only] ${refused}`)).toBeNull();
    expect(cspRefusal("error", "Failed to load resource: the server responded with a status of 500")).toBeNull();
  });
});

if (NO_ENGINE !== null) it.skip(`the walk in a browser: not run, as Chrome's headless engine would not start (npx playwright-core install chromium-headless-shell downloads it): ${NO_ENGINE}`, () => {});

describe.skipIf(NO_ENGINE !== null)("the walk of a made-up build", () => {
  let out: string;

  beforeAll(() => {
    out = mkdtempSync(join(tmpdir(), "life-archive-walk-"));
    const page = (body: string) => `<!doctype html><html lang="en"><head><meta charset="UTF-8" /><title>pond</title></head><body><main>${body}</main></body></html>`;
    writeFileSync(join(out, "index.html"), page("the console"));
    writeFileSync(join(out, "404.html"), page("Nothing here."));
    writeFileSync(join(out, "_headers"), "/*\n  Content-Security-Policy: default-src 'self'; script-src 'self'\n");
    for (const [step, body] of [
      ["pond", `the pond<script src="https://cdn.example.invalid/pond.js"></script>`],
      ["reeds", "the reeds"],
    ]) {
      mkdirSync(join(out, "pages", step!), { recursive: true });
      writeFileSync(join(out, "pages", step!, "index.html"), page(body!));
    }
  });

  afterAll(() => rmSync(out, { recursive: true, force: true }));

  it("says of a page that lands on the site's 404 page, and of one that loads what its policy refuses, and nothing of the rest", async () => {
    // With a console, it opens /events first, which this build has no page for.
    const walked = await walkBuilt(out, { console: { on: [] } });
    expect(walked.problems).toEqual([
      "the core: /events is the site's 404 page: no page of the demo answers it",
      expect.stringMatching(/^the core: \/pages\/pond\/ loads what its Content-Security-Policy refuses: .*'https:\/\/cdn\.example\.invalid\/pond\.js'/),
    ]);
    expect(walked.visited).toContain(`${new URL(walked.visited[0]!).origin}/pages/reeds/`);
  }, 60_000);
});
