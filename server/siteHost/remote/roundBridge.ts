// A round's bridge on the site host (docs/site-host.md's "Rounds"): the only way a round (a model run in its own
// container, round-gate verbs in signed-in-gate.sh) reaches the signed-in browser. bridgeCore.ts's tools, served as an
// MCP server on the set's private network, answering each POST to /mcp with JSON (MCP's streamable HTTP, no event
// stream), for as long as the round runs, and only a request bearing the round's token (ROUND_TOKEN, made by the gate
// for this round alone and given to the round, never to the browser, whose pages share the bridge's other network).
// What it lets a round do is what the round's job wrote in STATE/round.json, and nothing more:
//
//   {"pages": {"<name>": "https://..."}, "open": ["https://<origin>[/<path>]"], "logins": {"password": "<site>", "pin": "<site>"},
//    "files": {"<platform>": "<pattern>"}}
//
// Its downloads are the files the browser saved this round (DOWNLOADS): `downloads` lists every one, names and sizes;
// a report's files are hashed, each locked (lock.ts) to the archive machine's key in STATE/receiver.pem as
// LOCKED/<name>.locked, all or none, and their readable copies deleted once the event naming them is written.
//
// The logins are handed over sealed (seal.ts) by the archive's machine as the round starts: the gate passes them, on
// its own input, to HANDOVER_PORT on this container's loopback alone (handover.ts), where they stay in memory until the
// container ends; they are opened with the bridge's key (vault/bridge.key) only at the moment one is typed. Each fill
// and each refusal of one is written to STATE/fills.jsonl, which the archive's machine reads into its trail.
// The round never holds a password, a cookie or an export: it has no folder of the bridge's. Plain TypeScript run by
// Node's own type stripping, with no package (session.ts says why).

import { timingSafeEqual } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { readdir, rm, stat } from "node:fs/promises";
import { createServer, type IncomingMessage } from "node:http";
import { join } from "node:path";
import { hashed, type RoundDownloads, type RoundRules, roundBridge } from "./bridgeCore.ts";
import { Tab } from "./browser.ts";
import { lockFile } from "./lock.ts";
import { handedLogins } from "./login.ts";

const BROWSER = process.env.SITE_BROWSER ?? "";
const HANDED = new Map<string, Buffer>();
/** Where the gate hands the round's sealed logins over: this container's loopback alone, never the round's network. */
export const HANDOVER_PORT = Number(process.env.ROUND_HANDOVER_PORT ?? 8841);
/** The round's downloads, as both this container and the browser's see them. */
const DOWNLOADS = process.env.ROUND_DOWNLOADS ?? "/downloads/round";
const LOCKED = process.env.ROUND_LOCKED ?? "/locked";
const STATE = process.env.ROUND_STATE ?? "/state";
const PORT = Number(process.env.ROUND_PORT ?? 8840);
const TOKEN = Buffer.from(`Bearer ${process.env.ROUND_TOKEN ?? ""}`);

/** The round's rules, as its job wrote them; a platform whose pattern is not a string has no downloads to report. */
function rules(): RoundRules {
  const said = JSON.parse(readFileSync(join(STATE, "round.json"), "utf8")) as { pages?: Record<string, string>; open?: string[]; logins?: { password?: string; pin?: string }; files?: Record<string, unknown> };
  const pages = Object.fromEntries(Object.entries(said.pages ?? {}).filter(([, url]) => /^https:\/\//.test(url)));
  const files = typeof said.files === "object" && said.files !== null ? Object.entries(said.files).filter((entry): entry is [string, string] => typeof entry[1] === "string") : [];
  return { pages, open: (said.open ?? []).filter((place) => /^https:\/\/[^/]+/.test(place)), logins: said.logins ?? {}, files: Object.fromEntries(files.map(([platform, pattern]) => [platform, new RegExp(pattern)])) };
}

const say = (line: string) => console.error(`${new Date().toISOString()} ${line}`);

if ((process.env.ROUND_TOKEN ?? "").length < 32) {
  say("the round's bridge: no round's token (ROUND_TOKEN, 32 characters or more): not started");
  process.exit(2);
}

/** Whether a request bears the round's token. */
const bearsToken = (request: IncomingMessage): boolean => {
  const said = Buffer.from(request.headers.authorization ?? "");
  return said.length === TOKEN.length && timingSafeEqual(said, TOKEN);
};

/** The browser's downloads this round, every one listed; a reported one locked to the receiver's key, its readable copy deleted once the event is written. */
const downloads: RoundDownloads = {
  list: async () => {
    const names = (await readdir(DOWNLOADS)).filter((one) => !one.startsWith("."));
    return Promise.all(names.map(async (one) => ({ name: one, bytes: (await stat(join(DOWNLOADS, one))).size, finished: !/\.(crdownload|part|tmp)$/.test(one) })));
  },
  find: (name) => (!name || name.includes("/") || name.startsWith(".") || !existsSync(join(DOWNLOADS, name)) ? null : join(DOWNLOADS, name)),
  keep: async (files) => {
    const receiver = readFileSync(join(STATE, "receiver.pem"), "utf8");
    const done = await hashed(files);
    const written: string[] = [];
    for (const { name, path } of files) {
      const target = join(LOCKED, `${name}.locked`);
      try {
        await lockFile(path, target, receiver);
        written.push(target);
      } catch (error) {
        await Promise.all([...written, `${target}.part`].map((file) => rm(file, { force: true })));
        throw error;
      }
    }
    return { files: done.files, written: async () => void (await Promise.all(files.map(({ path }) => rm(path)))) };
  },
  told: { downloads: "The files the browser has saved this round: name, size, whether finished.", report: ", which the bridge then locks and takes out of reach" },
};

const RULES = rules();
const bridge = roundBridge({
  name: "life-archive-round-bridge",
  folder: STATE,
  rules: RULES,
  downloads,
  tab: () => Tab.attach(BROWSER, DOWNLOADS),
  logins: handedLogins(HANDED, process.env.SITE_BRIDGE_KEY ?? "/vault/bridge.key", "round"),
  say,
});

const body = (request: IncomingMessage) =>
  new Promise<string>((done, fail) => {
    let said = "";
    request.on("data", (chunk) => {
      said += chunk;
      if (said.length > 1_000_000) request.destroy();
    });
    request.on("end", () => done(said));
    request.on("error", fail);
  });

createServer(async (request, response) => {
  if (request.method === "GET" && request.url === "/health") {
    response.writeHead(200).end("ok");
    return;
  }
  if (request.method !== "POST" || request.url !== "/mcp") {
    response.writeHead(404).end();
    return;
  }
  if (!bearsToken(request)) {
    response.writeHead(401).end();
    return;
  }
  let message: unknown;
  try {
    message = JSON.parse(await body(request));
  } catch {
    response.writeHead(400).end();
    return;
  }
  const result = await bridge.answer(message);
  if (result === null) {
    response.writeHead(202).end();
    return;
  }
  response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(result));
}).listen(PORT, "0.0.0.0", () => say(`the round's bridge: listening on ${PORT}, pages ${Object.keys(RULES.pages).join(", ")}`));

// The hand-over: the gate (signed-in-gate.sh's round start, through handover.ts in this container) gives the round's
// sealed logins here, one JSON line each, {"site": ..., "sealed": "<base64>"}; on the loopback alone.
createServer(async (request, response) => {
  if (request.method !== "POST" || request.url !== "/handover") {
    response.writeHead(404).end();
    return;
  }
  let count = 0;
  for (const line of (await body(request)).split("\n")) {
    if (!line.trim()) continue;
    const { site, sealed } = JSON.parse(line) as { site?: unknown; sealed?: unknown };
    if (typeof site !== "string" || typeof sealed !== "string") continue;
    HANDED.set(site, Buffer.from(sealed, "base64"));
    count++;
  }
  say(`handed ${count} sealed login${count === 1 ? "" : "s"}: ${[...HANDED.keys()].join(", ") || "none"}`);
  response.writeHead(200).end(String(count));
}).listen(HANDOVER_PORT, "127.0.0.1");
