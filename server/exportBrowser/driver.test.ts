// The page driver on a made-up form in headless Chrome, reached at a DevTools port as the export browser is: the number and
// PIN land in the boxes their labels name and nowhere else, a label two boxes share is refused with nothing typed, and a
// page with no reCAPTCHA says so. Skipped, saying so, where Chrome's headless engine would not start (as walk.test.ts).

import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { drivePage } from "./driver.ts";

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

const FORM = `<!doctype html><title>Check a card</title><main>
<label>card number (17 digits)<input id="n" type="text"></label>
<label>PIN (4 digits)<input id="p" type="password"></label>
<button onclick="document.getElementById('out').textContent='n='+n.value+' p='+p.value">Check card balance</button>
<p id="out"></p></main>`;
const TWINS = `<!doctype html><title>Twins</title><label>PIN (4 digits)<input type="text"></label><label>PIN (4 digits)<input type="text"></label>`;

if (NO_ENGINE !== null) it.skip(`the page driver: not run, as Chrome's headless engine would not start (npx playwright-core install chromium-headless-shell downloads it): ${NO_ENGINE}`, () => {});

describe.skipIf(NO_ENGINE !== null)("the page driver", () => {
  let site: Server;
  let base: string;
  let close: () => Promise<void>;
  let port: number;

  beforeAll(async () => {
    site = createServer((request, answer) => {
      answer.setHeader("Content-Type", "text/html");
      answer.end(request.url === "/twins" ? TWINS : FORM);
    });
    await new Promise<void>((done) => site.listen(0, "127.0.0.1", done));
    base = `http://127.0.0.1:${(site.address() as AddressInfo).port}`;
    const { chromium } = await import("playwright-core");
    const probe = createServer();
    await new Promise<void>((done) => probe.listen(0, "127.0.0.1", done));
    port = (probe.address() as AddressInfo).port;
    await new Promise((done) => probe.close(done));
    const browser = await chromium.launch({ args: [`--remote-debugging-port=${port}`] });
    close = () => browser.close();
  });

  afterAll(async () => {
    await close?.();
    site?.close();
  });

  it("types each value into the box its label names, shows the boxes and button, and reads no robot box on a plain page", async () => {
    const page = await drivePage(port, 10_000);
    try {
      await page.open(`${base}/form`, 10_000);
      expect(await page.shown()).toEqual({ boxes: ["card number (17 digits)", "PIN (4 digits)"], buttons: ["Check card balance"] });
      expect(page.place()).toBe(`${base}/form`);
      await page.type("card number (17 digits)", "00001234591043217");
      await page.type("PIN (4 digits)", "5501");
      expect(await page.robotBox()).toBe("none");
      await page.press("Check card balance");
      expect(await page.text()).toContain("n=00001234591043217 p=5501");
    } finally {
      await page.close();
    }
  });

  it("refuses to type into a label that two boxes share", async () => {
    const page = await drivePage(port, 10_000);
    try {
      await page.open(`${base}/twins`, 10_000);
      await expect(page.type("PIN (4 digits)", "5501")).rejects.toThrow(/2 text boxes/);
    } finally {
      await page.close();
    }
  });
});
