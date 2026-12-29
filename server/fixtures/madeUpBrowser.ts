// A made-up export browser for the tests (server/exportBrowser/browser.test.ts, hold.test.ts): a process on the
// browser's profile that answers at its DevTools port as Chrome does (unless quiet), and ends when it is asked to close,
// so the browser's code tells it from one opened by hand and quits it as it would Chrome. Scratch folders alone, never
// the archive.

import { type ChildProcess, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, writeFile } from "node:fs/promises";
import { type AddressInfo, createServer } from "node:net";
import { dirname, join } from "node:path";
import { browserFlags, type ExportBrowser, exportBrowser } from "../exportBrowser/browser.ts";

/** A port no one listens on now. */
export async function freePort(): Promise<number> {
  const server = createServer().listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address() as AddressInfo;
  server.close();
  await once(server, "close");
  return port;
}

/**
 * The export browser of a scratch archive's folder, on free ports (its DevTools' and its door's). Its app is a
 * program that is not there until madeUpProgram puts it: a test's job before that is refused ("no-app") rather than
 * open any app of the machine's.
 */
export const scratchBrowser = async (dataDir: string): Promise<ExportBrowser> => exportBrowser(dataDir, { app: join(dataDir, "made-up-app"), port: await freePort(), doorPort: await freePort() });

/**
 * The made-up browser's program, put at `browser.app` for a job to start: answering as DevTools does unless `quiet`, and
 * ending when it is asked to close.
 */
export async function madeUpProgram(browser: ExportBrowser, scratch: string, quiet = false): Promise<string> {
  const file = join(scratch, "made-up-browser.mjs");
  await writeFile(file, `
    import { createServer } from "node:http";
    const server = createServer((req, res) => ${quiet ? "res.writeHead(404).end()" : 'res.end(JSON.stringify({ webSocketDebuggerUrl: "ws://127.0.0.1:" + server.address().port + "/devtools" }))'});
    server.on("upgrade", () => process.exit(0));
    server.listen(Number(process.argv.find((arg) => arg.startsWith("--remote-debugging-port=")).split("=")[1]), "127.0.0.1", () => console.log("up"));
  `);
  await mkdir(dirname(browser.app), { recursive: true });
  await writeFile(browser.app, `#!/bin/sh\nexec ${JSON.stringify(process.execPath)} ${JSON.stringify(file)} "$@"\n`, { mode: 0o755 });
  return file;
}

/**
 * A browser a job left running on `browser`'s profile and port, with `flags` (a job's as they are now, unless a
 * test's), from the made-up program: a job that takes the browser quits it and starts its own from the same.
 */
export async function madeUpBrowser(browser: ExportBrowser, scratch: string, quiet = false, flags = browserFlags(browser)): Promise<{ child: ChildProcess; ended: Promise<unknown> }> {
  const child = spawn(process.execPath, [await madeUpProgram(browser, scratch, quiet), ...flags], { stdio: ["ignore", "pipe", "inherit"] });
  const ended = once(child, "exit");
  await once(child.stdout!, "data");
  return { child, ended };
}

/** A browser on `browser`'s profile opened by hand: no DevTools. */
export async function byHand(browser: ExportBrowser): Promise<ChildProcess> {
  const child = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)", "--", `--user-data-dir=${browser.profile}`], { stdio: "ignore" });
  await once(child, "spawn");
  return child;
}
