// A demo site kept at an address of its own (oneAddress.ts): the _worker.js the build writes, run as Pages runs it,
// answers every *.pages.dev address as the site says, sent there for good or switched off, and hands every other request
// to the site's files.

import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { addressRefusal, oneAddressWorker, type PagesDev, WORKER_FILE, writeOneAddress } from "./oneAddress.ts";

type Worker = { fetch: (request: Request, env: { ASSETS: { fetch: (request: Request) => Promise<Response> } }) => Response | Promise<Response> };

const ADDRESS = "https://demo.example.org";
let scratch: string;

beforeAll(() => {
  scratch = mkdtempSync(join(tmpdir(), "life-archive-one-address-"));
});

afterAll(() => rmSync(scratch, { recursive: true, force: true }));

/** The very file the build writes for `pagesDev`, imported as Pages runs it: a module whose default export answers each request. */
async function workerOf(pagesDev: PagesDev): Promise<Worker> {
  const out = mkdtempSync(join(scratch, "site-"));
  await writeOneAddress(out, pagesDev);
  const file = join(out, "worker.mjs");
  writeFileSync(file, readFileSync(join(out, WORKER_FILE)));
  return ((await import(/* @vite-ignore */ pathToFileURL(file).href)) as { default: Worker }).default;
}

/** What `worker` answers `url`, and whether it asked the site's files. */
async function answer(worker: Worker, url: string, init?: RequestInit): Promise<{ response: Response; asked: Request[] }> {
  const asked: Request[] = [];
  const files = vi.fn(async (request: Request) => {
    asked.push(request);
    return new Response("the site's file", { status: 200, headers: { "x-from": "assets" } });
  });
  const response = await worker.fetch(new Request(url, init), { ASSETS: { fetch: files } });
  return { response, asked };
}

/** The project's own pages.dev address, a deployment's and a branch's. */
const PAGES_DEV_HOSTS = ["orchard-demo.pages.dev", "1a2b3c4d.orchard-demo.pages.dev", "main.orchard-demo.pages.dev"];

/** Its own address, and any other host, are the site's files, the request as it came, whatever its pages.dev ones answer. */
async function servesItsFiles(worker: Worker): Promise<void> {
  for (const url of ["https://demo.example.org/events", "http://127.0.0.1:4680/", "https://pages.dev.example.org/x"]) {
    const { response, asked } = await answer(worker, url);
    expect(response.status, url).toBe(200);
    expect(response.headers.get("x-from"), url).toBe("assets");
    expect(asked.map((request) => request.url), url).toEqual([url]);
  }
}

describe("a demo site whose pages.dev addresses send to its own", () => {
  let worker: Worker;
  beforeAll(async () => {
    worker = await workerOf({ answer: "send", address: ADDRESS });
  });

  it("sends its project's pages.dev address there for good, the same path and query, never asking for a file", async () => {
    const { response, asked } = await answer(worker, "https://orchard-demo.pages.dev/rituals/weekly?day=2026-12-01");
    expect(response.status).toBe(301);
    expect(response.headers.get("location")).toBe("https://demo.example.org/rituals/weekly?day=2026-12-01");
    expect(asked).toEqual([]);
    expect((await answer(worker, "https://orchard-demo.pages.dev/")).response.headers.get("location")).toBe("https://demo.example.org/");
    expect((await answer(worker, "https://orchard-demo.pages.dev/pages/garden/beds")).response.headers.get("location")).toBe("https://demo.example.org/pages/garden/beds");
  });

  it("sends each deployment's own pages.dev address, and a branch's, there too, whatever the method", async () => {
    for (const host of PAGES_DEV_HOSTS) {
      const { response, asked } = await answer(worker, `https://${host}/events?x=1`, { method: "HEAD" });
      expect(response.status, host).toBe(301);
      expect(response.headers.get("location"), host).toBe("https://demo.example.org/events?x=1");
      expect(asked, host).toEqual([]);
    }
  });

  it("answers its own address, and any other host, with the site's files, the request as it came", async () => {
    await servesItsFiles(worker);
  });
});

describe("a demo site whose pages.dev addresses are switched off", () => {
  let worker: Worker;
  beforeAll(async () => {
    worker = await workerOf({ answer: "off" });
  });

  it("answers every pages.dev address of its project, any path and method, with a bare 404: nothing of the site, no way on to it", async () => {
    for (const host of PAGES_DEV_HOSTS) {
      for (const [path, method] of [["/", "GET"], ["/pages/garden/beds?x=1", "GET"], ["/", "HEAD"], ["/api/settings", "POST"]] as const) {
        const { response, asked } = await answer(worker, `https://${host}${path}`, { method });
        const at = `${method} ${host}${path}`;
        expect(response.status, at).toBe(404);
        expect(response.headers.get("location"), at).toBeNull();
        expect(response.headers.get("content-type"), at).toBe("text/plain; charset=utf-8");
        expect(response.headers.get("cache-control"), at).toBe("no-store");
        expect(response.headers.get("x-robots-tag"), at).toBe("noindex");
        expect(await response.text(), at).toBe("Not found\n");
        expect(asked, at).toEqual([]);
      }
    }
  });

  it("answers its own address, and any other host, with the site's files, the request as it came", async () => {
    await servesItsFiles(worker);
  });
});

describe("a site's own address", () => {
  it("is an https origin alone, never a pages.dev one, or no worker that sends there is written", () => {
    expect(addressRefusal(ADDRESS)).toBeNull();
    for (const wrong of ["http://demo.example.org", "https://demo.example.org/", "https://demo.example.org/events", "https://demo.example.org:8443", "demo.example.org", "https://orchard-demo.pages.dev"]) {
      expect(addressRefusal(wrong), wrong).not.toBeNull();
      expect(() => oneAddressWorker({ answer: "send", address: wrong }), wrong).toThrow();
    }
  });
});
