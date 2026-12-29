// A session with the site host (session.ts), spoken to the container's own session process (remote/session.ts) run on
// this Mac in a temporary folder in place of the ssh: no host, no container, no network. The browser's requests need
// the container's Chromium and display, so they are left to the live check (docs/site-host.md).

import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect } from "effect";
import { afterAll, describe, expect, it, vi } from "vitest";

// The one login rule these tests' settings name: a made-up site's.
vi.mock("./vault.ts", async (real) => ({
  ...(await real<typeof import("./vault.ts")>()),
  ruleOf: () => ({ kind: "password", origins: ["https://example.org"], pages: [], signIn: "https://example.org/login", jobs: [], dailyLimit: 3, bridge: "site-host" }),
}));

import { siteSession, sshArgs } from "./session.ts";

const scratch = mkdtempSync(join(tmpdir(), "site-session-"));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

/** A session whose container is remote/session.ts on this Mac, its work folder `work`. */
const local = (work: string) => () =>
  spawn(process.execPath, ["--no-warnings", join(import.meta.dirname, "remote", "session.ts")], { stdio: ["pipe", "pipe", "pipe"], env: { ...process.env, SITE_WORK: work } });

const inSession = <A, E>(use: (session: Effect.Success<ReturnType<typeof siteSession>>) => Effect.Effect<A, E>) => {
  const work = mkdtempSync(join(scratch, "work-"));
  return { work, result: Effect.runPromise(Effect.result(Effect.scoped(Effect.flatMap(siteSession("made-up-host", local(work)), use)))) };
};

describe("a session with the site host", () => {
  it("runs a command in the session's folder: what it printed, both streams, and its exit code", async () => {
    const { work, result } = inSession((session) => session.run("pwd; echo out; echo err >&2; exit 3", 10));
    expect(await result).toMatchObject({ _tag: "Success", success: { exit: 3 } });
    const said = ((await result) as { success: { output: string } }).success.output;
    expect(said).toContain(work.replace(/^\/private/, ""));
    expect(said).toContain("out\n");
    expect(said).toContain("err\n");
  });

  it("fails a command that runs past its time as timed out, and keeps answering after it", async () => {
    const { result } = inSession((session) =>
      Effect.gen(function* () {
        const late = yield* Effect.flip(session.run("sleep 5", 0.2));
        const after = yield* session.run("echo still here", 10);
        return { late, after };
      }),
    );
    expect(await result).toMatchObject({ _tag: "Success", success: { late: { _tag: "SiteHostFailed", timedOut: true }, after: { output: "still here\n", exit: 0 } } });
  });

  it("brings a file of the session's folder out whole, in chunks, and refuses one outside it", async () => {
    const big = Buffer.alloc(1_300_000, 7);
    const outside = join(scratch, "outside.txt");
    writeFileSync(outside, "not the session's");
    const { work, result } = inSession((session) =>
      Effect.gen(function* () {
        writeFileSync(join(work, "video.mp4"), big);
        symlinkSync(outside, join(work, "link.txt"));
        const size = yield* session.readOut("video.mp4", join(scratch, "brought.mp4"), 10_000);
        const refused = yield* Effect.flip(session.readOut("../outside.txt", join(scratch, "nope"), 10_000));
        const linked = yield* Effect.flip(session.readOut("link.txt", join(scratch, "nope2"), 10_000));
        return { size, refused: refused.message, linked: linked.message };
      }),
    );
    expect(await result).toMatchObject({ _tag: "Success", success: { size: big.length, refused: "../outside.txt is not in the session's folder", linked: "link.txt is not in the session's folder" } });
    expect(readFileSync(join(scratch, "brought.mp4")).equals(big)).toBe(true);
  });

  it("lists, removes and brings out the session's files by name, refusing a name with a folder in it", async () => {
    const { work, result } = inSession((session) =>
      Effect.gen(function* () {
        writeFileSync(join(work, "slides.pdf"), "made-up");
        writeFileSync(join(work, ".hidden"), "not listed");
        const listed = yield* session.files;
        yield* session.remove("slides.pdf");
        const after = yield* session.files;
        const refused = yield* Effect.flip(session.remove("../outside.txt"));
        return { listed, after, refused: refused.message };
      }),
    );
    expect(await result).toMatchObject({ _tag: "Success", success: { listed: [{ name: "slides.pdf", size: 7 }], after: [], refused: '"../outside.txt" is no file\'s name' } });
  });

  it("refuses a login in a session that opens none, and a shell in a signed-in one", async () => {
    /** The container's session spoken to directly: each request's answer, in order. */
    const ask = (env: Record<string, string>, requests: object[]) =>
      new Promise<unknown[]>((done) => {
        const work = mkdtempSync(join(scratch, "raw-"));
        const child = spawn(process.execPath, ["--no-warnings", join(import.meta.dirname, "remote", "session.ts")], { stdio: ["pipe", "pipe", "ignore"], env: { ...process.env, SITE_WORK: work, ...env } });
        let said = "";
        child.stdout!.on("data", (chunk) => (said += chunk));
        child.once("close", () => done(said.trim().split("\n").map((line) => JSON.parse(line))));
        child.stdin!.end(requests.map((request) => JSON.stringify(request)).join("\n") + "\n");
      });
    expect(await ask({}, [{ id: 1, method: "browser.login", params: { site: "class-site" } }])).toEqual([
      { id: 1, error: { message: "this session opens no login: only a signed-in session signs in" } },
    ]);
    expect(await ask({ SITE_BROWSER: "made-up-host:9223", SITE_BRIDGE_KEY: join(scratch, "bridge.key") }, [{ id: 1, method: "run", params: { command: "true", seconds: 5 } }])).toEqual([
      { id: 1, error: { message: "a signed-in session runs no shell: list, remove and read its files by name" } },
    ]);
  });

  it("fails every request once the session has ended, saying so", async () => {
    const { result } = inSession((session) => Effect.flip(session.run("kill $PPID; sleep 1", 10).pipe(Effect.andThen(session.run("true", 10)))));
    expect(await result).toMatchObject({ _tag: "Success", success: { _tag: "SiteHostFailed", message: expect.stringMatching(/session ended/) } });
  });

  it("drops a read that timed out, and the chunks still arriving for it, writing none into the file it closed", async () => {
    const lateHost = String.raw`
      const readline = require("node:readline");
      const say = (message) => process.stdout.write(JSON.stringify(message) + "\n");
      readline.createInterface({ input: process.stdin }).on("line", (line) => {
        const { id, method } = JSON.parse(line);
        if (method === "files.list") say({ id, result: { files: [] } });
        else if (method === "run") say({ id, result: { output: "still here\n", exit: 0 } });
        else if (method === "read") setTimeout(() => {
          for (let n = 0; n < 5; n++) say({ id, chunk: Buffer.from("made-up bytes").toString("base64") });
          say({ id, result: { bytes: 65 } });
        }, 400);
      });`;
    const brought = join(scratch, "late.bin");
    const result = await Effect.runPromise(Effect.result(Effect.scoped(Effect.gen(function* () {
      const session = yield* siteSession("made-up-host", () => spawn(process.execPath, ["-e", lateHost], { stdio: ["pipe", "pipe", "pipe"] }));
      const late = yield* Effect.flip(session.readOut("export.zip", brought, 100));
      yield* Effect.sleep("700 millis");
      const after = yield* session.run("echo still here", 10);
      return { late, after };
    }))));
    expect(result).toMatchObject({ _tag: "Success", success: { late: { _tag: "SiteHostFailed", timedOut: true }, after: { output: "still here\n", exit: 0 } } });
    expect(readFileSync(brought).length).toBe(0);
  });

  it("tells a site host whose bridge is older than this version's sign-in to be brought up to date", async () => {
    // A bridge deployed before the sign-in read the page first: it knows no such request.
    const olderHost = String.raw`
      const readline = require("node:readline");
      const say = (message) => process.stdout.write(JSON.stringify(message) + "\n");
      readline.createInterface({ input: process.stdin }).on("line", (line) => {
        const { id, method } = JSON.parse(line);
        if (method === "files.list") say({ id, result: { files: [] } });
        else if (method === "browser.start") say({ id, result: {} });
        else say({ id, error: { message: "no request " + method } });
      });`;
    const result = await Effect.runPromise(Effect.result(Effect.scoped(Effect.gen(function* () {
      const session = yield* siteSession("made-up-host", () => spawn(process.execPath, ["-e", olderHost], { stdio: ["pipe", "pipe", "pipe"] }));
      const browser = yield* session.browser(1280, 900);
      return yield* Effect.flip(browser.asks("made-up-site"));
    }))));
    expect(result).toMatchObject({ _tag: "Success", success: { _tag: "SiteHostFailed", message: "the site host's bridge is of another version than this one's sign-in: bring the site host up to date (npm run site-host -- deploy <its ordinary alias>)" } });
  });

  it("asks ssh for no prompt and notices a lost connection", () => {
    expect(sshArgs("made-up-host")).toEqual(["-o", "BatchMode=yes", "-o", "ConnectTimeout=15", "-o", "ServerAliveInterval=30", "-o", "ServerAliveCountMax=4", "-T", "made-up-host"]);
  });
});
