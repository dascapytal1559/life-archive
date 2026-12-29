// One round on this Mac, from start to end (`npm run module -- friend-map mac-exports round <id>`, started by host.ts's
// startSupervisor, apart from the collector's run): the export browser taken for the round (the SDK's takeExportBrowser:
// its hold, then the browser started behind every window, one a job before left running quit first), the round's
// model run with the bridge's tools and no other (bridge.ts: no shell, no files, no browser of its own), and, once it
// ends, the browser quit and its hold given back. Another job holding the browser (another module's, a few
// minutes, or an agent's session on it, at most AGENT_SESSION_MINUTES) is waited for, up to HOLD_WAIT_SECONDS. The round's record (host.ts's runs/<id>.json) says when it ended and
// how; its log is runs/<id>.log.
//
// The vault's logins the plan's tasks need (Meta's password for an Instagram, Facebook or Messenger task, Messenger's PIN
// for a Messenger one; ../cuaExports/roundRules.ts) are handed over sealed as it starts (the vault's handOver: its
// rule's job and daily limit, the trail told), into the round's folder (bridge.ts's HANDED, its owner's alone) for the bridge, which opens one with this Mac's
// bridge key only as it types it; once the round ends they are removed, and the bridge's fills go into the trail.
//
// The model is Claude Code's, signed in as the owner on this Mac: `claude -p`, the playbook its prompt, its MCP servers
// the bridge's alone (--strict-mcp-config), its built-in tools none (--tools ""), no settings of the owner's but the
// round folder's (which holds none), and no session kept. A plain native helper (docs/effect.md, "Which side of the rule").

import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { appendFile, readFile, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { delimiter, join } from "node:path";
import { Effect } from "effect";
import {
  AGENT_SESSION_MINUTES, atomicWrite, type ExportBrowser, handOverLogin, loginFillAnswer, notifierLayer, recordLoginAnswer, ROUND_FILES, runPromise, spawnScoped, takeExportBrowser,
} from "life-archive/sdk/server.ts";
import type { ExportPlan } from "../cuaExports/plan.ts";
import { ROUND_RULES, roundLogins } from "../cuaExports/roundRules.ts";
import { JOB } from "../siteHostExports/host.ts";
import { HANDED } from "./bridge.ts";
import { readRuns, ROUND_LIMIT_MS, type RunRecord, SCRIPT, writeRun } from "./host.ts";

/**
 * How long a round waits for another job to give the export browser back: past the longest an agent's session holds it
 * (so a round that finds one always runs after it), with five minutes for its browser to quit and the round's to start,
 * and within the margin a round has to begin past its limit (host.ts's ROUND_MARGIN_MS), so the collector never counts
 * a round that is still waiting as dead.
 */
export const HOLD_WAIT_SECONDS = (AGENT_SESSION_MINUTES + 5) * 60;

/**
 * How long Claude Code waits for the bridge to connect. Its own limit is 30 seconds, which a very busy Mac has passed
 * (32.7 seconds, 29 December 2026): the model then runs with no tools, so it makes no export and cannot report its end.
 */
const BRIDGE_CONNECT_MS = 3 * 60_000;

/** The `claude` command: CLAUDE_BIN, else on the PATH, else where its installer puts it (launchd's PATH may lack it). */
export function claudeBin(env = process.env): string {
  if (env.CLAUDE_BIN) return env.CLAUDE_BIN;
  const found = [...(env.PATH ?? "").split(delimiter).filter((dir) => dir.startsWith("/")), join(homedir(), ".local", "bin")]
    .map((dir) => join(dir, "claude"))
    .find((file) => existsSync(file));
  if (!found) throw new Error("there is no `claude` command: install Claude Code, or name it in CLAUDE_BIN");
  return found;
}

/** The model's arguments: the playbook its prompt, the bridge (the round's folder, the archive's folder) its only tools. */
export function claudeArgs({ playbook, model, folder, dataDir, node = process.execPath }: { playbook: string; model: string; folder: string; dataDir: string; node?: string }): string[] {
  const mcp = { mcpServers: { round: { command: node, args: ["--no-warnings", SCRIPT, "bridge", folder, "--data", dataDir] } } };
  return [
    "-p", `${playbook}\n\nDo today's round now, as this playbook says.`,
    "--model", model,
    "--tools", "",
    "--strict-mcp-config", "--mcp-config", JSON.stringify(mcp),
    "--allowedTools", "mcp__round",
    "--permission-mode", "dontAsk",
    "--setting-sources", "project",
    "--no-chrome",
    "--disable-slash-commands",
    "--no-session-persistence",
  ];
}

/** An event the supervisor writes itself, as the bridge's report does (the round's model cannot: the browser was not to be had). */
async function writeEvent(folder: string, event: Record<string, unknown>): Promise<void> {
  let round: unknown;
  try {
    round = (JSON.parse(await readFile(join(folder, "plan.json"), "utf8")) as Partial<ExportPlan>).round;
  } catch {
    round = undefined;
  }
  await appendFile(join(folder, "events.jsonl"), `${JSON.stringify({ id: randomUUID(), at: new Date().toISOString(), ...event, ...(typeof round === "string" ? { round } : {}) })}\n`);
}

/** The vault's notes and alerts, as the round sends them. */
const vaultNotes = notifierLayer(() => {}, "Life archive vault");

/**
 * The logins `tasks` need handed over sealed into the round's folder (HANDED, 0600), each through the vault's handOver;
 * one the vault refuses is left out (the trail and an alert say why), and the bridge then refuses its fill, which the
 * round reports as a stop.
 */
export async function handLogins(dataDir: string, folder: string, id: string, tasks: ExportPlan["tasks"], log: (line: string) => void): Promise<void> {
  const handed: Record<string, string> = {};
  for (const site of roundLogins(ROUND_RULES.logins, tasks)) {
    const sealed = await runPromise(handOverLogin(dataDir, site, JOB, `mac round ${id}`).pipe(
      Effect.catchTag("VaultRefused", (refused) => Effect.sync(() => (log(`no ${site} login for this round: ${refused.message}`), null))),
      Effect.provide(vaultNotes),
    ));
    if (sealed) handed[site] = sealed;
  }
  await writeFile(join(folder, HANDED), `${JSON.stringify(handed)}\n`, { mode: 0o600 });
  if (Object.keys(handed).length > 0) log(`handed the round ${Object.keys(handed).join(", ")}, sealed`);
}

/** A line of the round's fills.jsonl: how a sign-in ended, as the bridge wrote it, and the round it was in when it was left from one before. */
type Fill = Record<string, unknown> & { round?: unknown; at?: unknown };

/** One sign-in's answer into the vault's trail. */
const recordFill = (dataDir: string, fill: Fill, round: string): Promise<void> => {
  const answer = loginFillAnswer(fill, JOB, `mac round ${round}`);
  if (!answer) return Promise.resolve();
  return runPromise(recordLoginAnswer(dataDir, answer, typeof fill.at === "string" ? Date.parse(fill.at) : Date.now()).pipe(Effect.provide(vaultNotes)));
};

/**
 * HANDED removed, whatever comes of the rest, and how the bridge's sign-ins in the round ended (fills.jsonl) recorded
 * in the vault's trail (`record` unless a test's), each leaving the file as it is: one that could not be is kept there,
 * with those after it and the round they were in, for the next round's end.
 */
export async function takeFills(dataDir: string, folder: string, id: string, record: typeof recordFill = recordFill): Promise<void> {
  await rm(join(folder, HANDED), { force: true });
  const file = join(folder, ROUND_FILES.fills);
  const text = existsSync(file) ? await readFile(file, "utf8") : "";
  const fills = text.split("\n").flatMap((line): Fill[] => {
    try {
      const fill = JSON.parse(line) as Fill;
      return loginFillAnswer(fill, JOB, "") ? [{ ...fill, round: typeof fill.round === "string" ? fill.round : id }] : [];
    } catch {
      return [];
    }
  });
  for (let done = 0; done < fills.length; done++) {
    await atomicWrite(file, fills.slice(done).map((fill) => `${JSON.stringify(fill)}\n`).join(""), { mode: 0o600 });
    await record(dataDir, fills[done]!, fills[done]!.round as string);
  }
  await rm(file, { force: true });
}

export interface RoundOptions {
  readonly id: string;
  readonly dataDir: string;
  /** The round's folder (host.ts's roundFolder). */
  readonly folder: string;
  readonly browser: ExportBrowser;
  readonly model: string;
  readonly log: (line: string) => void;
}

/**
 * The round: its record kept as it goes, the browser started, the logins handed over, the model run, then the fills
 * taken into the trail and the browser quit. Each is the round's scope's, so a round stopped part way (its time run
 * out, or a signal: runMain interrupts it) still lets them go, and its record says it ended. When the browser cannot be
 * had because its owner has it open by hand, the round reports that stop for the first task's platform and ends, as its
 * playbook would; any other trouble with it fails the round, another job holding it past the round's wait among them,
 * its record saying so. Its exit code: 0 when it ended well.
 */
export const runRound = (options: RoundOptions) =>
  Effect.gen(function* () {
    const { id, folder, log } = options;
    const before = (yield* Effect.promise(() => readRuns(folder))).find((record) => record.id === id);
    const record: RunRecord = { id, at: before?.at ?? new Date().toISOString(), pid: process.pid };
    yield* Effect.promise(() => writeRun(folder, record));
    const end = (exit: number | null, why?: string) =>
      Effect.promise(async () => {
        await writeRun(folder, { ...record, ended: new Date().toISOString(), exit, ...(why ? { why } : {}) });
        log(`the round ended: ${why ?? (exit === 0 ? "done" : `the model exited ${exit ?? "when stopped"}`)}`);
      });
    const ended = yield* Effect.scoped(roundBody(options)).pipe(
      // The plan or the playbook not there, no `claude`, the vault unreadable: the round's failure, its record saying why.
      Effect.catchDefect((defect) => Effect.succeed<{ exit: number | null; why?: string }>({ exit: null, why: defect instanceof Error ? defect.message : String(defect) })),
      Effect.onInterrupt(() => end(null, "stopped before it ended (a signal, or its time ran out)")),
    );
    yield* end(ended.exit, ended.why);
    return ended.exit === 0 && !ended.why ? 0 : 1;
  });

/** The round's work in its scope: what it held let go in the order taken back (the model, the fills, the browser and its hold). */
const roundBody = (options: RoundOptions) =>
  Effect.gen(function* () {
    const { id, folder, log } = options;
    const browser = yield* takeExportBrowser(options.browser, { job: `friend map's export round ${id}`, waitSeconds: HOLD_WAIT_SECONDS, log }).pipe(Effect.result);
    if (browser._tag === "Failure") {
      const why = browser.failure.message;
      if (browser.failure._tag !== "ExportBrowserUnavailable" || browser.failure.reason !== "by-hand") return { exit: null, why };
      yield* Effect.promise(async () => {
        const plan = JSON.parse(await readFile(join(folder, "plan.json"), "utf8")) as ExportPlan;
        const first = plan.tasks[0];
        if (first) await writeEvent(folder, { kind: "needs-user", platform: first.platform, stop: "browser-open", detail: "the export browser is open by hand" });
        await writeEvent(folder, { kind: "round" });
      });
      return { exit: 0 };
    }
    yield* Effect.addFinalizer(() => Effect.promise(() => takeFills(options.dataDir, folder, id).catch((error) => log(`the round's fills could not go into the vault's trail: ${error instanceof Error ? error.message : String(error)}`))));
    const { plan, playbook } = yield* Effect.promise(async () => ({
      plan: JSON.parse(await readFile(join(folder, "plan.json"), "utf8")) as ExportPlan,
      playbook: await readFile(join(folder, "PLAYBOOK.md"), "utf8"),
    }));
    yield* Effect.promise(() => handLogins(options.dataDir, folder, id, plan.tasks, log));
    let failedToStart: Error | null = null;
    const model = yield* spawnScoped(() => {
      const child = spawn(claudeBin(), claudeArgs({ playbook, model: options.model, folder, dataDir: options.dataDir }), {
        cwd: folder,
        env: { ...process.env, MCP_TIMEOUT: String(BRIDGE_CONNECT_MS) },
        stdio: ["ignore", "inherit", "inherit"],
      });
      child.once("error", (error) => (failedToStart = error));
      return child;
    });
    const exited = yield* model.exited.pipe(Effect.timeoutOrElse({ duration: ROUND_LIMIT_MS, orElse: () => Effect.succeed(null) }));
    if (failedToStart) return { exit: null, why: `the model could not be started: ${(failedToStart as Error).message}` };
    if (exited === null) return { exit: null, why: `the model ran past ${ROUND_LIMIT_MS / 3_600_000} hours and was stopped` };
    return { exit: exited.code };
  });
