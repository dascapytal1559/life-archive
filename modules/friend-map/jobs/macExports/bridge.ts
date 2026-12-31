// The Mac's export round's bridge (docs/data.md's "Exports on this Mac"): the only way a round (a model run on this Mac,
// runner.ts) reaches the export browser (the SDK's exportBrowser), the archive's own Chrome. The site host's round bridge's tools
// (server/siteHost/remote/bridgeCore.ts, which says what each lets a round do), served as an MCP server the round's model
// starts over its standard input and output (`npm run module -- friend-map mac-exports bridge <the round's folder>`),
// with no other tool beside it: the model has no shell, no files and no browser of its own. What is this Mac's own:
//
//   its rules          friend map's (../cuaExports/roundRules.ts), the same the site host's round.json holds
//   its downloads      the export browser's, and Discord's package in the owner's own downloads (downloads.ts): names,
//                      sizes, when, whether finished; none of his other downloads is named. A reported one is hashed
//                      where it lies, and taken by the collector from there
//   its logins         handed over sealed as the round starts (runner.ts, HANDED in the round's folder), opened with
//                      this Mac's bridge key at the moment one is typed
//   its stops          what only the owner can give is asked of them on their phone (the SDK's exportBrowserOwnerStop),
//                      the round's tools kept off the page until they have given it
//
// The round's tab is the export browser's (BrowserTab.local), its window behind the owner's, taken at the first
// browser call; the round's supervisor (runner.ts) holds the browser for the round and quits it once the round ends. Each call is written to
// bridge.log in the round's folder, by its name and how it went, never its arguments or what it read.

import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { appendFile, readdir, readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { Exit } from "effect";
import {
  Effect, type ExportBrowser, exportBrowserOwnerStop, exportBrowserStopLook, hashedDownloads, type LoginSource, type RoundBridge, roundBridge, type RoundBridgeOptions, type BrowserTab, type OwnersAsk,
} from "life-archive/sdk/server.ts";
import { EXPORT_PLATFORMS, type ExportPlan, isPageStop, type PAGE_STOPS } from "../cuaExports/plan.ts";
import { roundRules } from "../cuaExports/roundRules.ts";
import { type DownloadPlace, findDownload } from "./downloads.ts";

/** The round's folder's file the bridge reads its handed logins from. */
export const HANDED = "handed.json";

export interface BridgeContext {
  /** The round's folder: plan.json, settings.json, events.jsonl, fills.jsonl. */
  readonly folder: string;
  /** Where downloads are looked for (downloads.ts's downloadPlaces): the export browser's, then the owner's for Discord's package. */
  readonly downloads: readonly DownloadPlace[];
  /** The round's tab in the export browser (BrowserTab.local). */
  readonly tab: () => Promise<BrowserTab>;
  /** When the round began, as milliseconds: a download not finished is listed only when it changed since. */
  readonly since: number;
  /** The logins handed to this round (handedLogins over HANDED). */
  readonly logins: LoginSource;
  /** A stop asked of the owner (askOwner), run for as long as the bridge is. */
  readonly ownerStop?: RoundBridgeOptions["ownerStop"];
  /** Where each call is said: bridge.log. */
  readonly say: (line: string) => void;
}

/** How long a round waits for the captain at a stop: the playbook's. */
const OWNER_WAIT_MS = 45 * 60_000;

type PageStop = (typeof PAGE_STOPS)[number];

/** What each stop the captain finishes on the page asks, when the page itself cannot be read. */
const ASKS: Record<PageStop, OwnersAsk> = { "sign-in": "sign-in", code: "code", approval: "app", "identity-check": "check", other: "other" };

/**
 * The stop `stop` of `platform`'s, on `tab` of `browser`, asked of the captain; null when it is not theirs to finish
 * there, or no platform of a round's is called that: the round's own words are never passed on. With no `tab`, nobody is
 * asked: which site asks, and what, is not known then. One that ends with it not
 * finished, whyever, is an event of the round in `folder` then, which the collector tells of, again until its note is
 * taken (plan.ts's noteFor).
 */
export const askOwner = (browser: ExportBrowser, folder: string, { stop, platform, tab }: { readonly stop: string; readonly platform: string; readonly tab: BrowserTab | null }, say: (line: string) => void) => {
  const known = EXPORT_PLATFORMS.find((one) => one.id === platform);
  if (known === undefined || !isPageStop(stop)) return null;
  const told = ASKS[stop];
  return Effect.gen(function* () {
    if (tab === null) {
      say("the round's tab could not be had, so nobody is asked for anything");
      return { finished: false };
    }
    const look = yield* Effect.promise(() => exportBrowserStopLook(tab, told));
    return yield* exportBrowserOwnerStop({ browser, targetId: tab.targetId, sites: known.sites, where: () => tab.where(), look, until: Date.now() + OWNER_WAIT_MS, say });
  }).pipe(Effect.onExit((exit) => Exit.isSuccess(exit) && exit.value.finished
    ? Effect.void
    : Effect.tryPromise(() => writeEvent(folder, { kind: "needs-user", platform: known.id, stop, asked: true, unfinished: true })).pipe(
      Effect.catch((error) => Effect.sync(() => say(`that the stop ended unfinished could not be written: ${String(error.cause)}`))),
    )));
};

/** An event of the round in `folder` that its model does not report itself, written as the bridge's report writes one. */
export async function writeEvent(folder: string, event: Record<string, unknown>): Promise<void> {
  let round: unknown;
  try {
    round = (JSON.parse(await readFile(join(folder, "plan.json"), "utf8")) as Partial<ExportPlan>).round;
  } catch {
    round = undefined;
  }
  await appendFile(join(folder, "events.jsonl"), `${JSON.stringify({ id: randomUUID(), at: new Date().toISOString(), ...event, ...(typeof round === "string" ? { round } : {}) })}\n`);
}

/**
 * The downloads a round may see: in each place, every one it takes, and the export browser's unfinished ones (Chrome's
 * .crdownload) changed since the round began, named only when an export's name shows through.
 */
export async function exportDownloads(context: Pick<BridgeContext, "downloads" | "since">) {
  const listed = [];
  for (const [n, place] of context.downloads.entries()) {
    if (!existsSync(place.folder)) continue;
    for (const name of await readdir(place.folder)) {
      if (name.startsWith(".")) continue;
      const unfinished = n === 0 && name.endsWith(".crdownload");
      if (!unfinished && !place.takes(name)) continue;
      const info = await stat(join(place.folder, name)).catch(() => null);
      if (!info?.isFile()) continue;
      if (unfinished && info.mtimeMs < context.since) continue;
      const shown = unfinished ? name.slice(0, -".crdownload".length) : name;
      listed.push({ name: unfinished && !place.takes(shown) ? "(an unfinished download)" : name, bytes: info.size, modified: new Date(info.mtimeMs).toISOString(), finished: !unfinished });
    }
  }
  return listed;
}

/** The round's bridge on this Mac: friend map's rules, its downloads where they lie. */
export const macBridge = (context: BridgeContext): RoundBridge =>
  roundBridge({
    name: "life-archive-mac-round",
    folder: context.folder,
    rules: roundRules(),
    downloads: {
      list: () => exportDownloads(context),
      find: (name) => findDownload(context.downloads, name),
      keep: hashedDownloads,
      told: { downloads: "The export browser's downloads that may be an export's (and any still running), and a Discord package in the captain's own downloads: name, size, when, whether finished. His other downloads are never listed.", report: "" },
    },
    tab: context.tab,
    logins: context.logins,
    ...(context.ownerStop ? { ownerStop: context.ownerStop } : {}),
    say: context.say,
    fillsMode: 0o600,
  });

/** Serves `bridge` over `input` and `output` (MCP's stdio: a JSON message a line), until the input ends. */
export async function serveStdio(bridge: RoundBridge, input: NodeJS.ReadableStream, output: NodeJS.WritableStream): Promise<void> {
  for await (const line of createInterface({ input, crlfDelay: Infinity })) {
    if (!line.trim()) continue;
    let message: unknown;
    try {
      message = JSON.parse(line);
    } catch {
      continue;
    }
    const reply = await bridge.answer(message);
    if (reply !== null) output.write(`${JSON.stringify(reply)}\n`);
  }
}
