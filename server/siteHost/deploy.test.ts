// The site host's authorized_keys line for a key of the archive's machine (deploy.ts's keyLine): the gate alone, and
// never a second key let in beside it without the gate; the script that puts it in (keyInstallScript), run by bash
// over a made-up authorized_keys in a temporary home; and the image's files, every one its code needs, run from them
// alone in a temporary folder. Made-up keys only.

import { spawn, spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { IMAGE_FILES, keyInstallScript, keyLine } from "./deploy.ts";

const KEY = "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIMadeUpKeyMadeUpKeyMadeUpKeyMadeUp made-up@example";
const OTHER = "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIOtherMadeUpKeyOtherMadeUpKeyOther other@example";

describe("a key's line for the site host", () => {
  it("lets the one key in to its gate alone, from where it is told", () => {
    expect(keyLine("/home/made-up", `${KEY}\n`, "100.64.0.0/10", "signed-in-gate")).toBe(`from="100.64.0.0/10",restrict,command="/home/made-up/hosted/site-visits/signed-in-gate" ${KEY}`);
  });

  it.each([
    ["two keys", `${KEY}\n${OTHER}\n`],
    ["no key", "\n"],
    ["a key with options of its own", `command="/bin/sh" ${KEY}`],
  ])("refuses a key file holding %s", (_what, file) => {
    expect(() => keyLine("/home/made-up", file, null)).toThrow("the key file must hold one public key on one line");
  });
});

describe("putting a key's line in the site host's authorized_keys", () => {
  const install = (before: string | null, line: string) => {
    const home = mkdtempSync(join(tmpdir(), "deploy-keys-"));
    try {
      if (before !== null) {
        mkdirSync(join(home, ".ssh"));
        writeFileSync(join(home, ".ssh", "authorized_keys"), before);
      }
      const ran = spawnSync("bash", ["-c", keyInstallScript(line)], { env: { HOME: home, PATH: process.env.PATH }, encoding: "utf8" });
      return { said: ran.stdout.trim(), status: ran.status, after: readFileSync(join(home, ".ssh", "authorized_keys"), "utf8") };
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  };
  const gated = keyLine("/home/made-up", KEY, "100.64.0.0/10");

  it("takes out every other line of the same key, with whatever options, and leaves other keys as they were", () => {
    const before = `${OTHER}\n${KEY}\nrestrict,command="/home/made-up/hosted/site-visits/gate" ${KEY}\n`;
    expect(install(before, gated)).toEqual({ said: "the key: added, for the gate alone", status: 0, after: `${OTHER}\n${gated}\n` });
  });

  it("adds the line to a home with no authorized_keys yet", () => {
    expect(install(null, gated)).toEqual({ said: "the key: added, for the gate alone", status: 0, after: `${gated}\n` });
  });

  it("changes nothing when the line is already the key's only one", () => {
    const before = `${OTHER}\n${gated}\n`;
    expect(install(before, gated)).toEqual({ said: "the key: there already", status: 0, after: before });
  });
});

describe("the image's files", () => {
  const remote = join(import.meta.dirname, "remote");
  const code = IMAGE_FILES.filter((file) => file.endsWith(".ts"));
  let image: string;
  let handover: Server;
  beforeAll(async () => {
    image = mkdtempSync(join(tmpdir(), "deploy-image-"));
    mkdirSync(join(image, "app"));
    mkdirSync(join(image, "vault"));
    for (const file of code) copyFileSync(join(remote, file), join(image, "app", file));
    writeFileSync(join(image, "app", "package.json"), '{"type": "module"}');
    handover = createServer((_req, res) => res.end("took 0"));
    await new Promise<void>((resolve) => handover.listen(0, "127.0.0.1", resolve));
  });
  afterAll(() => {
    handover.close();
    rmSync(image, { recursive: true, force: true });
  });

  /** An entry point run as the image runs it, from its files alone, with nothing it needs to go on past its start: how it ended, and what it said. */
  const run = (file: string) =>
    new Promise<{ code: number | null; said: string }>((resolve, reject) => {
      const env = { PATH: process.env.PATH, HOME: image, SITE_WORK: join(image, "work"), ROUND_HANDOVER_PORT: String((handover.address() as AddressInfo).port) };
      const child = spawn(process.execPath, ["--disable-warning=ExperimentalWarning", join(image, "app", file), join(image, "vault")], { env, stdio: ["pipe", "pipe", "pipe"] });
      let said = "";
      child.stdout.on("data", (chunk) => (said += chunk));
      child.stderr.on("data", (chunk) => (said += chunk));
      child.on("error", reject);
      child.on("close", (code) => resolve({ code, said }));
      child.stdin.on("error", () => undefined);
      child.stdin.end();
    });

  it.each([
    ["roundBridge.ts", 2, "no round's token"],
    ["session.ts", 0, ""],
    ["browserd.ts", 1, "the signed-in browser's token"],
    ["handover.ts", 0, "took 0"],
    ["makeKey.ts", 0, "the vault's key: made"],
  ])("hold all that %s loads", async (file, code, words) => {
    const { code: ended, said } = await run(file);
    expect(said).not.toContain("ERR_MODULE_NOT_FOUND");
    expect(said).toContain(words);
    expect(ended).toBe(code);
  });

  it("are each copied into the image by its Dockerfile", () => {
    const instructions = readFileSync(join(remote, "Dockerfile"), "utf8").replace(/^\s*#.*\n/gm, "").replace(/\\\n/g, " ").split("\n").map((line) => line.trim().split(/\s+/));
    const copied = instructions.flatMap(([word, ...args]) => (word === "COPY" && args.at(-1) === "/app/" ? args.slice(0, -1) : []));
    expect(copied.sort()).toEqual([...code].sort());
  });
});
