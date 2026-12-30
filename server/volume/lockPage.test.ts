// The page that takes the passphrase, over HTTP, with a stand-in for diskutil's work (work.ts), which takes one
// passphrase. The owner's ask: one line that says it is locked and what waits, a form a phone's password manager knows,
// the passphrase never logged, only the archive's own page posting to it, and every other call told it is locked.

import { request } from "node:http";
import type { AddressInfo } from "node:net";
import { createServer } from "node:net";
import { Deferred, Effect, Fiber } from "effect";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { serveLockPage, type VolumeWork } from "./lockPage.ts";
import { NotUnlocked, type PageState } from "./work.ts";

const NAME = "your-mac.tail1234.ts.net:8443";
const PASSPHRASE = "made-up words, & more = 1";

let state: PageState;
let tried: string[];
let logged: string[];
let opened: boolean;
let port: number;
/** What an unlock leaves: an archive there, or a volume that has none yet. */
let after: PageState;
let stop: () => Promise<unknown>;

const work: VolumeWork = {
  state: Effect.sync(() => state),
  isOpen: () => state.is === "open" || state.is === "no-archive",
  setPassphrase: (passphrase) => Effect.sync(() => void (tried.push(`set ${passphrase}`), (state = { is: "locked" }))),
  unlock: (passphrase) =>
    Effect.suspend(() => {
      tried.push(passphrase);
      return passphrase === PASSPHRASE ? Effect.sync(() => void (state = after)) : Effect.fail(new NotUnlocked({ message: "That passphrase is not right.", detail: "exit 1" }));
    }),
};

const freePort = () =>
  new Promise<number>((resolve) => {
    const server = createServer().listen(0, "127.0.0.1", () => {
      const { port } = server.address() as AddressInfo;
      server.close(() => resolve(port));
    });
  });

beforeEach(async () => {
  vi.stubEnv("LIFE_ARCHIVE_ALLOWED_HOSTS", `${NAME}, archive.example.com`);
  vi.stubEnv("LIFE_ARCHIVE_WAITING", "Backup, exports and Albert");
  [state, after] = [{ is: "locked" }, { is: "open" }];
  [tried, logged, opened] = [[], [], false];
  port = await freePort();
  const up = Deferred.makeUnsafe<void>();
  const serving = Effect.runFork(
    Effect.scoped(
      serveLockPage({ port, work, log: (line) => void logged.push(line), opened: Effect.sync(() => void (opened = true)) }).pipe(
        Effect.andThen(Deferred.succeed(up, undefined)),
        Effect.andThen(Effect.never),
      ),
    ),
  );
  await Effect.runPromise(Deferred.await(up));
  stop = () => Effect.runPromise(Fiber.interrupt(serving));
});

afterEach(async () => {
  await stop();
  vi.unstubAllEnvs();
});

/** What a browser at the archive's tailnet name is answered. */
function ask(path: string, { host = NAME, headers = {}, form }: { host?: string; headers?: Record<string, string>; form?: string } = {}): Promise<{ status: number; body: string; location?: string }> {
  return new Promise((resolve, reject) => {
    const posting = form === undefined ? {} : { "content-type": "application/x-www-form-urlencoded", origin: `https://${host}` };
    const req = request({ host: "127.0.0.1", port, path, method: form === undefined ? "GET" : "POST", headers: { host, accept: "text/html", ...posting, ...headers } }, (res) => {
      let body = "";
      res.setEncoding("utf8").on("data", (chunk: string) => (body += chunk));
      res.on("end", () => resolve({ status: res.statusCode!, body, location: res.headers.location }));
    });
    req.on("error", reject).end(form);
  });
}
const passphrase = (value: string) => new URLSearchParams({ username: "Life archive", password: value }).toString();

it("says in one line that it is locked and what waits, and asks for the passphrase it already has", async () => {
  const { status, body } = await ask("/life-archive/friends/");
  expect(status).toBe(200);
  expect(body).toContain("<h1>The archive is locked</h1>\n<p>Backup, exports and Albert wait until you unlock. Nothing is lost.</p>");
  expect(body).toMatch(/<form method="post" action="\/life-archive\/unlock">[^]*autocomplete="username"[^]*type="password" name="password" autocomplete="current-password"/);
});

it("asks a volume with none for a new passphrase, then for that one to unlock it", async () => {
  state = { is: "no-passphrase", mounted: true };
  expect((await ask("/life-archive/")).body).toMatch(/action="\/life-archive\/set-passphrase">[^]*autocomplete="new-password"/);
  expect(await ask("/life-archive/set-passphrase", { form: passphrase(PASSPHRASE) })).toMatchObject({ status: 303, location: "/life-archive/" });
  expect((await ask("/life-archive/")).body).toMatch(/<h1>The passphrase is set<\/h1>[^]*autocomplete="current-password"/);
  expect(opened).toBe(false);
});

it("hands on the passphrase as it was typed, opens on the right one alone, and logs neither", async () => {
  const wrong = await ask("/life-archive/unlock", { form: passphrase("made-up <b>wrong</b> words") });
  expect(wrong.status).toBe(422);
  expect(wrong.body).toContain('<p class="wrong" id="wrong" role="alert">That passphrase is not right.</p>');
  expect(opened).toBe(false);
  expect((await ask("/life-archive/unlock", { form: passphrase(PASSPHRASE) })).body).toContain("<h1>The archive is unlocked</h1>");
  await vi.waitFor(() => expect(opened).toBe(true));
  expect(tried).toEqual(["made-up <b>wrong</b> words", PASSPHRASE]);
  expect(logged).toEqual(["not unlocked: That passphrase is not right. (exit 1)", "unlocked from the page"]);
  expect(wrong.body).not.toContain("<b>wrong</b>");
});

// The owner's ask: the page alone brings the archive back from a phone, so it says what stands in the way and what mends
// it, and never that the archive is locked when only its folder is gone.
it("shows why an unlock beside another disk failed, and says of a volume whose key is held only that it is not open", async () => {
  state = { is: "elsewhere", at: "/Volumes/LabArchive 1" };
  expect((await ask("/life-archive/")).body).toContain("then restart the Mac. Nothing is lost.");
  const failed = await ask("/life-archive/unlock", { form: passphrase("made-up wrong words") });
  expect(failed.body).toContain('<h1>Another disk is in the archive\'s place</h1>\n<p class="wrong" role="alert">That passphrase is not right.</p>');
  state = { is: "unmounted" };
  expect((await ask("/life-archive/")).body).toMatch(/<h1>The archive is not open<\/h1>[^]*autocomplete="current-password"/);
});

// The first unlock of a volume just set up: its owner is told what is next, never left at a page that waits for the archive.
it("says the disk is ready when it opens with no archive there yet, and goes on answering", async () => {
  after = { is: "no-archive" };
  expect(await ask("/life-archive/unlock", { form: passphrase(PASSPHRASE) })).toMatchObject({ status: 303, location: "/life-archive/" });
  await vi.waitFor(() => expect(opened).toBe(true));
  const { body } = await ask("/life-archive/");
  expect(body).toContain("<h1>The archive's disk is ready</h1>");
  expect(body).not.toMatch(/class="ring"|<form/);
  const api = await ask("/life-archive/api/people", { headers: { accept: "application/json" } });
  expect([api.status, JSON.parse(api.body).error]).toEqual([503, "The archive's disk is unlocked and its data is not there yet, so nothing was read or written."]);
});

// The owner's ask: the page is on the tailnet only. The server admits other names, which a public proxy may serve.
it("answers at the tailnet name alone, of the names the server admits", async () => {
  expect((await ask("/life-archive/", { host: "archive.example.com" })).status).toBe(403);
  expect((await ask("/life-archive/unlock", { host: "archive.example.com", form: passphrase(PASSPHRASE) })).status).toBe(403);
  expect(tried).toEqual([]);
});

describe("a passphrase from anywhere but the archive's own page", () => {
  it.each([
    ["the same name at another port", { headers: { origin: "https://your-mac.tail1234.ts.net" } }],
    ["another site", { headers: { origin: "https://evil.example" } }],
    ["another site's form, by the browser's word", { headers: { "sec-fetch-site": "cross-site" } }],
    ["a name that is not the archive's", { host: "evil.example" }],
  ])("is refused from %s, and the volume is not asked", async (_from, options) => {
    expect((await ask("/life-archive/unlock", { form: passphrase(PASSPHRASE), ...options })).status).toBe(403);
    expect(tried).toEqual([]);
  });
});

it("tells every other call that it is locked, an agent's in the shape its client reads", async () => {
  const sentence = `The archive is locked, so nothing was read or written: unlock it at https://${NAME}/life-archive/.`;
  const api = await ask("/life-archive/api/people", { headers: { accept: "application/json" } });
  expect([api.status, JSON.parse(api.body)]).toEqual([503, { error: sentence }]);
  const mcp = await ask("/life-archive/mcp", { form: "{}", headers: { accept: "application/json" } });
  expect([mcp.status, JSON.parse(mcp.body)]).toEqual([503, { jsonrpc: "2.0", id: null, error: { code: -32000, message: sentence } }]);
});
