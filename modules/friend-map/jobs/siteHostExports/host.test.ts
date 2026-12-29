// The site host's side of the exports as this machine keeps it (host.ts): the export key, never made again over one
// already here, and a locked download brought home through a made-up `ssh` on the PATH that prints made-up bytes. A
// scratch folder, never the site host or the archive.

import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "@effect/vitest";
import { Effect } from "effect";
import { RoundHost } from "../cuaExports/round.ts";
import { roundJson, roundLogins } from "../cuaExports/roundRules.ts";
import { keyFile, lockKeys, siteHostLayer } from "./host.ts";

let scratch: string;
let dataDir: string;
let asked: string;
const path = process.env.PATH;
beforeEach(async () => {
  scratch = await mkdtemp(join(tmpdir(), "site-host-key-"));
  dataDir = join(scratch, "data");
  asked = join(scratch, "ssh-asked");
  const bin = join(scratch, "bin");
  await mkdir(bin);
  await writeFile(join(bin, "ssh"), `#!/bin/sh\necho asked >> "${asked}"\nprintf 'made-up locked bytes'\n`);
  await chmod(join(bin, "ssh"), 0o755);
  process.env.PATH = `${bin}${delimiter}${path}`;
});
afterEach(async () => {
  process.env.PATH = path;
  await rm(scratch, { recursive: true, force: true });
});

const copyOut = (to: string) =>
  Effect.gen(function* () {
    return yield* (yield* RoundHost).copyOut("instagram-quinn_madeup-2026-11-27-1.zip", to);
  }).pipe(Effect.provide(siteHostLayer("made-up-host", "gpt-sample", dataDir)));

describe("the site host's export key", () => {
  it("is made once, and its private half is never made again: a lost public half is written again from it", async () => {
    const first = await lockKeys(dataDir);
    expect(first.made).toBe(true);
    const privateKey = await readFile(keyFile(dataDir), "utf8");
    await rm(`${keyFile(dataDir)}.pub`);
    const again = await lockKeys(dataDir);
    expect(again).toEqual({ publicKey: first.publicKey, made: false });
    expect(await readFile(keyFile(dataDir), "utf8")).toBe(privateKey);
    expect(await readFile(`${keyFile(dataDir)}.pub`, "utf8")).toBe(first.publicKey);
  });

  it.live("is only read by a fetch: with none here, the fetch fails before it asks the host, and makes none", () =>
    Effect.gen(function* () {
      const failed = yield* Effect.flip(copyOut(join(scratch, "export.zip")));
      expect(failed.message).toMatch(/export key is not at/);
      expect(existsSync(keyFile(dataDir))).toBe(false);
      expect(existsSync(asked)).toBe(false);
    }),
  );
});

describe("a locked download brought home", () => {
  it.live("that cannot be written fails the fetch, and leaves nothing behind", () =>
    Effect.gen(function* () {
      yield* Effect.promise(() => lockKeys(dataDir));
      const to = join(scratch, "no-such-folder", "export.zip");
      const failed = yield* Effect.flip(copyOut(to));
      expect(failed.message).toMatch(/could not be written/);
      expect(existsSync(`${to}.locked`)).toBe(false);
    }),
  );
});

describe("the logins a round is handed", () => {
  const logins = { password: "made-up-meta", pin: "made-up-pin" };

  it("are only those its plan's tasks need: Meta's password for Facebook, Instagram or Messenger, Messenger's PIN for Messenger", () => {
    expect(roundLogins(logins, [])).toEqual([]);
    // Meta asks for the password again at Messenger's message storage too: a Messenger-only round is handed it.
    expect(roundLogins(logins, [{ platform: "messenger" }])).toEqual(["made-up-meta", "made-up-pin"]);
    expect(roundLogins(logins, [{ platform: "instagram" }, { platform: "discord" }])).toEqual(["made-up-meta"]);
    expect(roundLogins(logins, [{ platform: "discord" }])).toEqual([]);
    expect(roundLogins(logins, [{ platform: "facebook" }, { platform: "messenger" }, { platform: "instagram" }])).toEqual(["made-up-meta", "made-up-pin"]);
  });
});

describe("the rules a round on the site host is given", () => {
  it("name each platform's download names, as the bridge reads them back", () => {
    const json = JSON.parse(JSON.stringify(roundJson())) as { files: Record<string, string>; logins: unknown };
    expect(Object.keys(json.files)).toEqual(["instagram", "facebook", "messenger", "discord"]);
    expect(new RegExp(json.files.messenger!).test("messages-1.zip")).toBe(true);
    expect(new RegExp(json.files.messenger!).test("facebook-made.up-2026-11-30-abc.zip")).toBe(false);
    expect(json.logins).toEqual({ password: "facebook", pin: "messenger-pin" });
  });
});
