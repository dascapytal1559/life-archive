// A settings file that still switches a module this checkout no longer has (Shopping, removed in November 2026) starts
// the archive's server all the same: the switch is said so and switches nothing, as server/modules/loader.ts's
// checkSwitches has it for any module another checkout may have. The archive's server (main.ts) on a made-up archive.

import { spawn, type ChildProcess } from "node:child_process";
import { chmod, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const MAIN = fileURLToPath(new URL("./main.ts", import.meta.url));
const FAKE_CODEX = fileURLToPath(new URL("./fixtures/fake-codex.ts", import.meta.url));

let root: string;
let server: ChildProcess | null;
let log: string;

/** A port nothing listens on. */
async function freePort(): Promise<number> {
  const probe = createServer();
  await new Promise<void>((resolve) => probe.listen(0, "127.0.0.1", resolve));
  const { port } = probe.address() as AddressInfo;
  await new Promise((resolve) => probe.close(resolve));
  return port;
}

/** Resolves once `check` holds, looking every 50 ms for up to 30 s. */
async function until(check: () => boolean, what: string): Promise<void> {
  for (let i = 0; i < 600; i++) {
    if (check()) return;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(`timed out waiting for ${what}; the server's log:\n${log}`);
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "life-archive-module-switch-"));
  // `codex` on the server's PATH is the stand-in (fixtures/fake-codex.ts), as main.test.ts has it.
  await mkdir(join(root, "bin"));
  await mkdir(join(root, "codex"));
  await writeFile(join(root, "bin", "codex"), `#!/bin/sh\nexec "${process.execPath}" "${FAKE_CODEX}" "${join(root, "codex")}" "$@"\n`);
  await chmod(join(root, "bin", "codex"), 0o755);
  server = null;
  log = "";
});

afterEach(async () => {
  server?.kill("SIGKILL");
  await rm(root, { recursive: true, force: true });
});

describe("a switch of a module this checkout no longer has", { timeout: 90_000 }, () => {
  it("starts the server, says so, and switches nothing", async () => {
    const settings = join(root, "settings.json");
    await writeFile(settings, JSON.stringify({ timeZone: "Etc/GMT", locale: "en-AU", pages: "all", modules: { shopping: true } }));
    const port = await freePort();
    server = spawn(process.execPath, ["--no-warnings", MAIN], {
      env: { ...process.env, LIFE_ARCHIVE_DATA: join(root, "data"), LIFE_ARCHIVE_SETTINGS: settings, LIFE_ARCHIVE_URL: `http://127.0.0.1:${port}`, PATH: `${join(root, "bin")}:${process.env.PATH}` },
      stdio: ["ignore", "pipe", "pipe"],
    });
    server.stdout!.on("data", (chunk) => (log += chunk));
    server.stderr!.on("data", (chunk) => (log += chunk));
    await until(() => log.includes("The archive's server running at"), "the server to start");
    expect(log).toContain(`the settings' modules name "shopping", of a module this checkout does not have, so it switches nothing here`);
    const at = `http://127.0.0.1:${port}`;
    expect((await fetch(`${at}/life-archive/api/m/shopping`)).status).toBe(404);
    const told = (await (await fetch(`${at}/life-archive/api/settings`)).json()) as { modules: Record<string, boolean> };
    expect(told.modules).not.toHaveProperty("shopping");
  });
});
