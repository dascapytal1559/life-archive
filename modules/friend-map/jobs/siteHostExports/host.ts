// The export rounds on the site host (docs/site-host.md's "Rounds"), as the collector (../cuaExports/round.ts) sees
// them: its RoundHost service, given by the signed-in set's key (the settings' siteHost.signedIn), whose gate lets it
// do exactly what the collector asks of a host and nothing more (signed-in-gate.sh's `round` requests):
//
//   read, write     a file of the round's folder on the host: plan.json, settings.json, events.jsonl, PLAYBOOK.md,
//                   round.json, receiver.pem
//   copyOut         a download the round's bridge locked to this machine's key (the moment the round reported it),
//                   brought here whole and opened with the key's private half, kept in the archive's folder
//   removeDownload  the host's locked copy, once the archive has the export
//   runs, startRound  the rounds the host keeps, and a new one: its bridge and its Codex, with the plan's round id, and
//                   of the vault's logins the round's rules name, those its plan's tasks need (../cuaExports/roundRules.ts), handed over
//                   sealed for the job (JOB) on the gate's input
//
// And the bridge's fills (takeFills): each fill or refusal of a login in a round, read from the round's folder into the
// vault's trail on this machine.
//
// Every request is one ssh to the gate. No export is ever readable on the host after the bridge has locked it, and
// nothing of this machine's is given to the host but the key's public half.

import { spawn } from "node:child_process";
import { createPublicKey } from "node:crypto";
import { createWriteStream, existsSync } from "node:fs";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { pipeline } from "node:stream/promises";
import { type Duration, Effect, Layer } from "effect";
import { handOverLogin, loginFillAnswer, moduleFolder, newLockKeys, notifierLayer, recordLoginAnswer, run, RunFailed, spawnScoped, sshArgs, unlockFile } from "life-archive/sdk/server.ts";
import type { ExportPlan } from "../cuaExports/plan.ts";
import { type AgentRun, RoundHost } from "../cuaExports/round.ts";
import { type RoundLogins, roundLogins } from "../cuaExports/roundRules.ts";

/** The site host's exports' launchd agent, and what the Mac's side keeps of its rounds, in the archive's folder, apart from this Mac's. */
export const SITE_HOST_LABEL = "local.life-archive-site-host-exports";
export const SITE_HOST_STATE = join("platform-exports", ".site-host-exports.json");

/** Where this machine keeps the private half of the key the host locks exports to, in the module's own folder. */
export const keyFile = (dataDir: string): string => join(moduleFolder(dataDir, "friend-map"), "site-host-exports.key");

/**
 * The key pair the exports are locked with: made once, by setup, its private half kept here (0600), its public half for
 * the host. A private half already here is never made again (every export locked to it would be lost): its public half,
 * when missing, is written again from it.
 */
export async function lockKeys(dataDir: string): Promise<{ publicKey: string; made: boolean }> {
  const file = keyFile(dataDir);
  if (existsSync(file)) {
    if (existsSync(`${file}.pub`)) return { publicKey: await readFile(`${file}.pub`, "utf8"), made: false };
    const publicKey = createPublicKey(await readFile(file, "utf8")).export({ type: "spki", format: "pem" }) as string;
    await writeFile(`${file}.pub`, publicKey, { mode: 0o644 });
    return { publicKey, made: false };
  }
  const keys = newLockKeys();
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, keys.privateKey, { mode: 0o600 });
  await writeFile(`${file}.pub`, keys.publicKey, { mode: 0o644 });
  return { publicKey: keys.publicKey, made: true };
}

/** The private half of the export key, as setup made it; a failure when it is not here. */
const unlockKey = (dataDir: string) =>
  Effect.tryPromise({
    try: () => readFile(keyFile(dataDir), "utf8"),
    catch: () => new RunFailed({ message: `this machine's export key is not at ${keyFile(dataDir)}: the exports locked to it cannot be opened (restore it from a backup; setup makes a new one only for exports locked after)` }),
  });

/** The job the vault hands the rounds' logins to: its rules (the settings' siteHost.logins) name it. */
export const JOB = "friend-map-exports";
/** The vault's notes, as the job sends them. */
const vaultNotes = notifierLayer(() => {}, "Life archive vault");

/**
 * How long one request to the gate may take: each answers within a second or two. A request that hangs would hang the
 * run, and launchd starts no other run while one runs, so nobody would be told; stopped at this limit, it fails the run,
 * which the outage alert tells (outage.ts), and the next run tries again.
 */
export const CALL_LIMIT = "3 minutes" as const;

/** How long taking an export from the host may take: a copy over ssh, of a few hundred megabytes so far. */
export const COPY_LIMIT = "1 hour" as const;

/** A request to the gate stopped, and failed, when it has not answered within `limit`. */
const limited = <A>(request: string, limit: `${number} ${Duration.Unit}`) => (asked: Effect.Effect<A, RunFailed>) =>
  asked.pipe(
    Effect.timeoutOrElse({
      duration: limit,
      orElse: () => Effect.fail(new RunFailed({ message: `the site host did not answer ${request.split(" ").slice(0, 2).join(" ")} within ${limit}, so it was stopped: the host may be hung` })),
    }),
  );

/** One request to the gate: what it printed, `input` given on its stdin. */
const gate = (host: string, request: string, input?: string) =>
  Effect.map(run("ssh", [...sshArgs(host), request], input === undefined ? {} : { input }), (done) => done.stdout).pipe(limited(request, CALL_LIMIT));

/** A request whose stdout is a file's bytes, written to `to`. */
const gateToFile = (host: string, request: string, to: string) =>
  Effect.scoped(
    Effect.gen(function* () {
      const { child, exited } = yield* spawnScoped(() => spawn("ssh", [...sshArgs(host), request], { stdio: ["ignore", "pipe", "pipe"] }));
      let stderr = "";
      let failedToStart: Error | null = null;
      child.stderr!.on("data", (chunk) => (stderr = (stderr + chunk).slice(-1000)));
      child.on("error", (error) => (failedToStart ??= error));
      yield* Effect.tryPromise({
        try: () => pipeline(child.stdout!, createWriteStream(to, { mode: 0o600 })),
        catch: (error) => new RunFailed({ message: `what the site host sent could not be written to ${to}: ${(error as Error).message}` }),
      });
      const { code } = yield* exited;
      if (failedToStart) return yield* new RunFailed({ message: (failedToStart as Error).message });
      if (code !== 0) return yield* new RunFailed({ message: `the site host would not send it: ${stderr.trim() || `exit ${code}`}`, code: code ?? undefined });
    }),
  ).pipe(limited(request, COPY_LIMIT));

/** The rounds the gate lists: `la-round-<id> <status> <exit code> <created>` a line. */
export function parseRuns(printed: string): AgentRun[] {
  return printed.split("\n").flatMap((line) => {
    const [id, status, exit] = line.trim().split(/\s+/);
    if (!id?.startsWith("la-round-") || !status) return [];
    return [{ id, alive: status === "running" || status === "created", failed: status === "exited" && exit !== "0" }];
  });
}

/**
 * How the bridge's sign-ins in the rounds ended, from the round's folder (fills.jsonl), into the vault's trail: those whose ids are
 * not in `seen`, which it returns grown.
 */
export const takeFills = (host: string, dataDir: string, seen: readonly string[]) =>
  Effect.gen(function* () {
    const text = yield* gate(host, "round read fills.jsonl");
    const now = new Set(seen);
    for (const line of text.split("\n")) {
      if (!line.trim()) continue;
      let fill: Record<string, unknown>;
      try {
        fill = JSON.parse(line);
      } catch {
        continue;
      }
      const answer = loginFillAnswer(fill, JOB, "round");
      if (typeof fill.id !== "string" || now.has(fill.id) || !answer) continue;
      yield* recordLoginAnswer(dataDir, answer, typeof fill.at === "string" ? Date.parse(fill.at) : Date.now()).pipe(Effect.provide(vaultNotes));
      now.add(fill.id);
    }
    return [...now];
  });

/** The site host's round folder as the collector's RoundHost, through the signed-in key `host`; rounds run Codex with `model`, given those of `logins` their plan needs. */
export const siteHostLayer = (host: string, model: string, dataDir: string, logins: RoundLogins | null = null) =>
  Layer.succeed(RoundHost, {
    folder: "the site host's round folder",
    read: (name) => Effect.map(gate(host, `round read ${name}`), (text) => (text === "" ? null : text)),
    write: (name, text) => Effect.asVoid(gate(host, `round write ${name}`, text)),
    copyOut: (download, to) =>
      Effect.gen(function* () {
        const locked = `${to}.locked`;
        const privateKey = yield* unlockKey(dataDir);
        yield* gateToFile(host, `round fetch ${download}`, locked).pipe(
          Effect.andThen(Effect.tryPromise({ try: () => unlockFile(locked, to, privateKey), catch: (error) => new RunFailed({ message: (error as Error).message }) })),
          Effect.ensuring(Effect.promise(() => rm(locked, { force: true }))),
        );
      }),
    removeDownload: (download) => Effect.asVoid(gate(host, `round remove ${download}`)),
    runs: Effect.map(gate(host, "round runs"), parseRuns),
    startRound: Effect.gen(function* () {
      const plan = JSON.parse((yield* gate(host, "round read plan.json")) || "{}") as Partial<ExportPlan>;
      const { round } = plan;
      if (typeof round !== "string") return yield* new RunFailed({ message: "the plan names no round to start" });
      // Each login the round may type, handed over sealed for the job; one the vault refuses (none saved, today's limit)
      // is in its trail and alerts, and the round goes on without it (a re-entry then is a stop for the captain).
      const handed: string[] = [];
      for (const site of logins ? roundLogins(logins, plan.tasks ?? []) : []) {
        const sealed = yield* Effect.result(handOverLogin(dataDir, site, JOB, round).pipe(Effect.provide(vaultNotes)));
        if (sealed._tag === "Success") handed.push(JSON.stringify({ site, sealed: sealed.success }));
      }
      return (yield* gate(host, `round start ${round} ${model}`, handed.length ? `${handed.join("\n")}\n` : "")).trim();
    }),
  });
