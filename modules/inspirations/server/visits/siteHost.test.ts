// The inspirations' visits on the site host (siteHost.ts), against a made-up session (never the real host, no ssh, no
// network): its commands' failures said as this Mac's are, a file brought out, and a whole fetch of a page through its
// browser, read from an outline shaped as the site host writes one.

import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect, Layer } from "effect";
import { afterAll, describe, expect, it } from "vitest";
import { type Look, SiteHostFailed, type SiteSession, VoiceTools } from "life-archive/sdk/server.ts";
import { madeUpJpeg, noX } from "../../fixtures/madeUpSites.ts";
import { fetchOnHost, type FetchSetup } from "./fetch.ts";
import { siteHostOf } from "./siteHost.ts";

const scratch = mkdtempSync(join(tmpdir(), "made-up-site-host-"));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

/** A made-up session: each command answered by `answer`, each file brought out with `bytes`, its browser showing `page`. */
function madeUpSession(answer: (command: string) => { output: string; exit: number } | "late", page: Look, bytes = new Uint8Array([1, 2, 3])) {
  const ran: string[] = [];
  const visited: string[] = [];
  const session: SiteSession = {
    run: (command, seconds) =>
      Effect.gen(function* () {
        ran.push(command);
        const said = answer(command);
        if (said === "late") return yield* new SiteHostFailed({ message: `it took longer than the ${seconds} s it was given`, timedOut: true });
        return said;
      }),
    readOut: (_path, file) => Effect.sync(() => (writeFileSync(file, bytes), bytes.length)),
    files: Effect.succeed([]),
    remove: () => Effect.void,
    browser: () =>
      Effect.succeed({
        navigate: (url) => Effect.sync(() => (visited.push(url), {})),
        look: (options = {}) => Effect.succeed({ ...page, ...(options.screenshot ? {} : { image: undefined }) }),
        click: () => Effect.void,
        login: () => Effect.die("a logged-out visit signs in to nothing"),
      }),
  };
  return { session, ran, visited };
}

/** No voice tools: a page has no sound, so a fetch of one never asks for them. */
const noVoice = Layer.succeed(VoiceTools, {
  probeSeconds: () => Effect.die("a page has no sound"),
  osw: () => Effect.die("a page has no sound"),
  nemotronMissing: "a page has no sound",
  diarize: () => Effect.die("a page has no sound"),
  nemotron: () => Effect.die("a page has no sound"),
});

const PAGE: Look = {
  outline: ['- heading "Made-up studio"', "- generic", '  - statictext "Glazes fired at the made-up kiln."', '- link "About" [focusable=true]'].join("\n"),
  cut: false,
  title: "Made-up studio",
  url: "https://example.com/made-up-studio",
  refs: [],
  image: Buffer.from(madeUpJpeg(40)).toString("base64"),
};

describe("the site host as the visits' host", () => {
  it("says a command's failure and its running out of time as this Mac's are said, from the site host", async () => {
    const { session } = madeUpSession((command) => (command.startsWith("sleep") ? "late" : { output: "one\ntwo\nyt-dlp: ERROR: gone\n", exit: 1 }), PAGE);
    const host = siteHostOf(session);
    expect(await Effect.runPromise(Effect.flip(host.run("yt-dlp --x", 60, "yt-dlp")))).toMatchObject({ message: "on the site host, yt-dlp failed: one two yt-dlp: ERROR: gone" });
    expect(await Effect.runPromise(Effect.flip(host.run("sleep 9", 1, "sleep")))).toMatchObject({ message: "on the site host, sleep took longer than the 1 s it was given", timedOut: true });
    expect(await Effect.runPromise(host.ytDlp)).toBe("/usr/local/bin/yt-dlp");
  });

  it("brings a file out into the folder it is given, by its own name", async () => {
    const { session } = madeUpSession(() => ({ output: "", exit: 0 }), PAGE, new Uint8Array([9, 8, 7]));
    const folder = mkdtempSync(join(scratch, "out-"));
    const path = await Effect.runPromise(siteHostOf(session).bringOut("/work/inspirations/work/x/video.mp4", folder, 1000));
    expect(path).toBe(join(folder, "video.mp4"));
    expect([...readFileSync(path)]).toEqual([9, 8, 7]);
  });

  it("fetches a page through its browser: the address opened, the page read from its outline, its screenshot kept", async () => {
    const { session, visited } = madeUpSession(() => ({ output: "", exit: 0 }), PAGE);
    const folder = mkdtempSync(join(scratch, "fetch-"));
    const lines: string[] = [];
    const setup: FetchSetup = { reach: () => Effect.succeed(siteHostOf(session)), x: noX, frames: 2, listener: { missing: "not on this made-up Mac", cli: "", model: "", projector: "", lock: null }, log: (line) => lines.push(line) };
    const fetched = await Effect.runPromise(Effect.scoped(fetchOnHost("https://example.com/made-up-studio", "web", folder, setup)).pipe(Effect.provide(noVoice)));
    expect(visited).toEqual(["https://example.com/made-up-studio"]);
    expect(fetched).toMatchObject({ kind: "page", text: "Made-up studio\n\nMade-up studio Glazes fired at the made-up kiln.", missing: [] });
    expect(fetched.files).toEqual([{ path: join(folder, "picture-1.png"), name: "picture-1.png", mime: "image/png" }]);
    expect(lines[0]).toBe("fetching https://example.com/made-up-studio on the site host (https://example.com/made-up-studio, read as page)");
  }, 20_000);

  it("refuses links to this computer or hosts resolving to private addresses before reaching the host", async () => {
    let reached = false;
    const folder = mkdtempSync(join(scratch, "refused-"));
    const base: FetchSetup = {
      reach: () => Effect.sync(() => ((reached = true), siteHostOf(madeUpSession(() => ({ output: "", exit: 0 }), PAGE).session))),
      x: noX,
      frames: 2,
      listener: { missing: "not on this made-up Mac", cli: "", model: "", projector: "", lock: null },
      log: () => {},
    };
    const localFail = await Effect.runPromise(Effect.flip(Effect.scoped(fetchOnHost("http://127.0.0.1:4650/api", "web", folder, base)).pipe(Effect.provide(noVoice))));
    expect(localFail.message).toMatch(/not a link the archive fetches/);
    for (const privateIp of ["127.0.0.1", "10.0.0.1", "192.168.1.5", "169.254.169.254", "::1", "::ffff:127.0.0.1", "fd00::1"]) {
      const dnsFail = await Effect.runPromise(
        Effect.flip(Effect.scoped(fetchOnHost("https://example.com/made-up", "web", folder, { ...base, lookup: async () => [privateIp] })).pipe(Effect.provide(noVoice))),
      );
      expect(dnsFail.message, privateIp).toMatch(/private network/);
    }
    expect(reached).toBe(false);
  });
});
