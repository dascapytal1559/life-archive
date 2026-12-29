// The module's Mac app, built for real from helper/main.swift (macOS only), and held to what keeps it from being a door
// to his photos: it takes a ticket and nothing else, speaks only to the address its build sealed in, does only what the
// server ordered on a ticket the server made, and refuses everything else before Photos is touched.
//
// It is built in a temporary folder under an identity of its own (never the archive's app, whose permission to read
// Photos is the captain's), and only its test order and load orders it must refuse are ever given: no order here
// touches a library or asks about Photos (which would put macOS's question on the screen).

import { execFile } from "node:child_process";
import { chmod, cp, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Queue } from "effect";
import { Context, Effect, serve } from "life-archive/sdk/server.ts";
import { deliverPath } from "../wire.ts";
import { binaryOf, buildHelper, helperCurrent } from "./helper.ts";
import { photosRoute } from "./http.ts";
import { PhotoMemory } from "./memory.ts";
import { Tickets, type LoadOrder, type LoadStep } from "./tickets.ts";

const run = promisify(execFile);

/** Runs the built app's program directly with `args`: how it ended. */
async function launch(app: string, args: readonly string[]): Promise<number> {
  try {
    await run(binaryOf(app), [...args], { timeout: 30_000 });
    return 0;
  } catch (error) {
    return (error as { code?: number }).code ?? -1;
  }
}

describe.skipIf(process.platform !== "darwin")("the Mac app that fetches a photo at full size", () => {
  let work: string, app: string, server: Server, elsewhere: Server;
  const memory = new PhotoMemory(), tickets = new Tickets();
  /** Every request the archive's server, and a program's own listener, received. */
  const seen: string[] = [], stolen: string[] = [];

  beforeAll(async () => {
    work = await mkdtemp(join(tmpdir(), "photos-helper-test-"));
    const route = photosRoute(memory, tickets, { record: () => {} }, async () => { throw new Error("not here"); });
    const handle = serve(Context.empty(), route);
    server = createServer((req, res) => { seen.push(`${req.method} ${req.url}`); handle(req, res); });
    elsewhere = createServer((req, res) => { stolen.push(`${req.method} ${req.url}`); res.end("{}"); });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    await new Promise<void>((resolve) => elsewhere.listen(0, "127.0.0.1", resolve));
    app = join(work, "helper-under-test.app");
    const build = { id: "local.life-archive.photos.test", deliver: `http://127.0.0.1:${(server.address() as AddressInfo).port}${deliverPath()}` };
    expect(await buildHelper(app, build)).toBe("built");
    expect(helperCurrent(app, build)).toBe(true);
    // Built for another port, it is not the app this server would launch.
    expect(helperCurrent(app, { ...build, deliver: `http://127.0.0.1:1${deliverPath()}` })).toBe(false);
  }, 240_000);

  afterAll(async () => {
    await new Promise((resolve) => server?.close(resolve));
    await new Promise((resolve) => elsewhere?.close(resolve));
    if (work) await rm(work, { recursive: true, force: true });
  });

  const foreign = () => `http://127.0.0.1:${(elsewhere.address() as AddressInfo).port}/x`;

  it("does the server's order on its ticket, and hands what it made to the server", async () => {
    const { ticket, arrives } = tickets.expect({ task: "test" }, 30_000);
    expect(await launch(app, [ticket])).toBe(0);
    const got = await arrives;
    expect(got.bytes.subarray(0, 2)).toEqual(Buffer.from([0xff, 0xd8]));
    expect(got.permission).toBeTruthy();
    expect(seen.filter((line) => line.includes(ticket))).toEqual([`POST ${deliverPath()}/${ticket}/claim`, expect.stringMatching(new RegExp(`^POST ${deliverPath()}/${ticket}\\?permission=`))]);
  });

  it("refuses to be pointed anywhere: no address is taken from its launcher, in the old form or the new", async () => {
    const { ticket, arrives } = tickets.expect({ task: "test" }, 30_000);
    const before = seen.length;
    expect(await launch(app, [ticket, foreign()])).toBe(64);
    expect(await launch(app, ["fetch", "A0000000-0000-4000-8000-000000000001/L0/001", "2560", foreign()])).toBe(64);
    expect(await launch(app, ["selftest", foreign()])).toBe(64);
    expect(await launch(app, ["check", foreign()])).toBe(64);
    expect(stolen).toEqual([]);
    expect(seen.length).toBe(before);
    tickets.cancel(ticket, new Error("done"));
    await expect(arrives).rejects.toThrow("done");
  });

  it("refuses a missing ticket, one of the wrong shape, and one the server did not make, before Photos is touched", async () => {
    const before = seen.length;
    expect(await launch(app, [])).toBe(64);
    expect(await launch(app, ["not-a-ticket"])).toBe(64);
    expect(await launch(app, ["A".repeat(48)])).toBe(64);
    expect(seen.length).toBe(before);
    // A ticket of the right shape the server never made: it asks, is refused, and does nothing more.
    const made = "0123456789abcdef".repeat(3);
    expect(await launch(app, [made])).toBe(65);
    expect(seen.slice(before)).toEqual([`POST ${deliverPath()}/${made}/claim`]);
    // A ticket already claimed (by whoever saw it first) is refused the same way.
    const { ticket, arrives } = tickets.expect({ task: "test" }, 30_000);
    tickets.claim(ticket);
    expect(await launch(app, [ticket])).toBe(65);
    tickets.cancel(ticket, new Error("done"));
    await expect(arrives).rejects.toThrow("done");
    expect(stolen).toEqual([]);
  });

  it("refuses a load's order naming what a load may not touch, before Photos is touched", async () => {
    const own = join(work, "own"), open = join(work, "open"), full = join(work, "full"), linked = join(work, "linked");
    for (const folder of [own, open, full]) await mkdir(folder);
    await chmod(own, 0o700); await chmod(open, 0o755); await chmod(full, 0o700);
    await writeFile(join(full, "something"), "");
    await symlink(own, linked);
    const library = join(work, "Made-up.photoslibrary");
    const refused: Array<Partial<LoadOrder>> = [
      { library: join(work, "Not a library"), into: own },
      { library: "Made-up.photoslibrary", into: own },
      // Written out by hand: join() would fold the ".." away, making an order the app does.
      { library: `${work}/x/../Made-up.photoslibrary`, into: own },
      { library, into: open },
      { library, into: full },
      { library, into: linked },
      { library, into: "relative" },
      { library, into: join(work, "nowhere") },
      { library, into: own, edge: 0 },
    ];
    for (const order of refused) {
      const steps = await Effect.runPromise(Queue.unbounded<LoadStep>());
      const ticket = tickets.open({ task: "load", edge: 288, ...order } as LoadOrder, steps);
      const before = seen.length;
      expect(await launch(app, [ticket]), JSON.stringify(order)).toBe(65);
      // It claimed its order and did nothing more: no word that macOS is asking, no copy, no batch.
      expect(seen.slice(before)).toEqual([`POST ${deliverPath()}/${ticket}/claim`]);
      tickets.close(ticket);
    }
    expect(stolen).toEqual([]);
  });

  it("is sealed: an address written into its Info.plist afterwards breaks its signature", async () => {
    const copy = join(work, "Changed.app");
    await cp(app, copy, { recursive: true });
    const plist = join(copy, "Contents", "Info.plist");
    await writeFile(plist, (await readFile(plist, "utf8")).replace(/<key>LifeArchiveDeliver<\/key><string>[^<]*/, `<key>LifeArchiveDeliver</key><string>${foreign()}`));
    await expect(run("/usr/bin/codesign", ["--verify", "--strict", app])).resolves.toBeDefined();
    await expect(run("/usr/bin/codesign", ["--verify", "--strict", copy])).rejects.toThrow();
  });
});
