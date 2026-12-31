// The vault, this machine's half (docs/site-host.md's "The vault"): the site host's logins, one sealed file a site
// (remote/seal.ts), which this machine keeps and cannot open; only the site host's bridges hold the key that does
// (vault/bridge.key, made there by the deploy and never leaving it). In the archive's folder:
//
//   site-host/logins/<site>.sealed   a site's login, sealed to the bridge's key with where it may be typed; its owner's
//                                    alone (0600)
//   site-host/bridge.pub             the bridge key's public half as first seen, so a key that changed is said aloud;
//                                    local-bridge.pub, this machine's own bridge key's (below)
//   site-host/logins.log             the trail: one line an event, each carrying the hash of the line before
//   site-host/logins.lock            held while one writer reads the trail's last line and appends to it, so two
//                                    writers (the 15-minute job's hand-over and a session's, say) never chain to the
//                                    same line, and two hand-overs are counted against the daily limit one at a time
//
// A login is saved, replaced and removed by its owner alone, in his own terminal (cli.ts's save-login). It is handed
// over sealed, with nobody asked, to a job its rule (the settings' siteHost.logins) names, up to the rule's daily limit:
// standing approval, revoked by taking the job from the rule, or the login away. Every hand-over, every answer of the
// bridge and every refusal goes in the trail, never the secret, its length or the username; a refusal (a job the site
// is not for, the limit reached) and a sign-in that stopped after its login was handed over are also sent as an alert,
// through the notifier. The bridge's answer says how the sign-in ended (remote/signIn.ts): accepted, the page took the
// password or PIN; or stopped, with why, what was typed before it stopped, and what the page showed.
//
// A login whose rule names the "local" bridge is sealed instead to this machine's own bridge key (localBridgeKey), which
// a bridge running here opens it with (friend map's export rounds on this Mac). That key is kept outside the archive's
// folder, so no backup of the archive holds it beside the sealed logins, and only its owner's account can read it; but
// on one machine the site host's promise (neither machine alone can open a login) does not hold: any program running as
// the owner could read the key and open the logins.

import { createHash, randomUUID } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { appendFile, mkdir, readFile, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { Data, Effect, Schedule } from "effect";
import { dayKey } from "../../src/time.ts";
import { isAlive } from "../alive.ts";
import { onVolume, refuseLocked } from "../dataHome.ts";
import { atomicWrite } from "../files.ts";
import { Notifier } from "../notifier/notifier.ts";
import { settings } from "../settings.ts";
import { fingerprint, newLockKeys } from "./remote/lock.ts";
import { type LoginContent, sealLogin, SITE_NAME } from "./remote/seal.ts";
import type { Typed } from "./remote/signIn.ts";

export const VAULT_FOLDER = "site-host";
const LOGINS = join(VAULT_FOLDER, "logins");
const TRAIL = join(VAULT_FOLDER, "logins.log");
const PINNED_KEY = { "site-host": join(VAULT_FOLDER, "bridge.pub"), local: join(VAULT_FOLDER, "local-bridge.pub") } as const;

/** Which bridge types a login, so whose key it is sealed to: the site host's, or this machine's own (a login rule's `bridge`). */
export type Bridge = keyof typeof PINNED_KEY;

/**
 * Where this machine's own bridge key is kept: outside the archive's folder (never in its backups), in a folder of the
 * owner's alone. On a locked volume it belongs with the working files. Otherwise LIFE_ARCHIVE_BRIDGE_KEY can name another file.
 */
export function localBridgeKeyFile(env = process.env, home = homedir(), os = process.platform): string {
  const folders = onVolume({ env });
  if (folders) {
    refuseLocked({ env });
    for (const name of ["bridge.key", "bridge.pub"]) {
      const file = lstatSync(join(folders.own, name), { throwIfNoEntry: false });
      if (file && (!file.isFile() || file.uid !== process.getuid!() || (name === "bridge.key" && (file.mode & 0o077) !== 0))) {
        throw new VaultRefused({ message: "the local bridge key pair must belong to this account alone and the private key must be private" });
      }
    }
    return join(folders.own, "bridge.key");
  }
  if (env.LIFE_ARCHIVE_BRIDGE_KEY) return env.LIFE_ARCHIVE_BRIDGE_KEY;
  return os === "darwin" ? join(home, "Library", "Application Support", "LifeArchive", "vault", "bridge.key") : join(home, ".local", "share", "life-archive", "vault", "bridge.key");
}

/**
 * This machine's own bridge key: made once (its private half 0600 in a 0700 folder, its public half beside it as
 * bridge.pub) and never made again while it is there, so the logins sealed to it keep opening. Its public half.
 */
export function localBridgeKey(file = localBridgeKeyFile()): { publicKey: string; made: boolean } {
  const pub = join(dirname(file), "bridge.pub");
  if (existsSync(file) && existsSync(pub)) return { publicKey: readFileSync(pub, "utf8"), made: false };
  if (existsSync(file)) throw new VaultRefused({ message: `${file} is there without its public half (${pub}): put it back, or remove both and save every local login again` });
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  const keys = newLockKeys();
  writeFileSync(file, keys.privateKey, { mode: 0o600, flag: "wx" });
  writeFileSync(pub, keys.publicKey, { mode: 0o644 });
  return { publicKey: keys.publicKey, made: true };
}
const LOCK = join(VAULT_FOLDER, "logins.lock");
/** How often a writer looks again at a held lock, and how long it waits before giving up: each holds it for a read and an append. */
const LOCK_EVERY_MS = 10;
const LOCK_WAIT_MS = 10_000;
/** The hash a trail's first line follows. */
const GENESIS = "0".repeat(64);

/** A login's rule, from the settings. */
export type LoginRule = ReturnType<typeof settings>["siteHost"]["logins"][string];

/** Why the vault would not do it, said as it is. */
export class VaultRefused extends Data.TaggedError("VaultRefused")<{ readonly message: string }> {}

export const sealedFile = (dataDir: string, site: string) => join(dataDir, LOGINS, `${site}.sealed`);

/** A site's rule; refused when the settings name none. */
export function ruleOf(site: string, rules: Record<string, LoginRule> = settings().siteHost.logins): LoginRule {
  if (!SITE_NAME.test(site)) throw new VaultRefused({ message: `${JSON.stringify(site.slice(0, 50))} is no site's name` });
  const rule = rules[site];
  if (!rule) throw new VaultRefused({ message: `the settings name no login ${site} (siteHost.logins)` });
  return rule;
}

/** An event the trail is told: never a secret, its length or a username. */
export interface TrailEvent {
  /**
   * saved, replaced, removed: the owner's own. handed: a sealed login given to a job. accepted: the bridge typed it and
   * the page took it. stopped: a sign-in that did not get that far, or was asked for more. refused: the vault would not
   * hand it over, or the bridge could not be asked.
   */
  readonly event: "saved" | "replaced" | "removed" | "handed" | "accepted" | "stopped" | "refused";
  readonly site: string;
  readonly job?: string;
  /** Through what: a session, a round (its id), a first sign-in. */
  readonly via?: string;
  /** The page the bridge read itself, where the login was last typed (or the tab was, when nothing was): origin and path. */
  readonly page?: string | null;
  /** Where the tab was at the end, when that is another page. */
  readonly after?: string;
  readonly why?: string;
  /** What the bridge typed, in order: names, never values. Empty when it typed nothing. */
  readonly typed?: readonly Typed[];
  /** What the page showed at a stop: its sign-in boxes by kind, label and state, and its alert's words. */
  readonly shows?: string;
}

/**
 * A line as the trail holds it. The trail is a chain, never rewritten, so the lines written before the sign-in loop
 * (December 2026) are read as they are: there the bridge's answer was "filled" (it typed the login; whether the page
 * took it was not known), with `boxRemained` when its box was still there after and was cleared.
 */
export interface TrailLine extends Omit<TrailEvent, "event"> {
  readonly event: TrailEvent["event"] | "filled";
  readonly boxRemained?: boolean;
  readonly at: string;
  /** The SHA-256 of the line before, as written. */
  readonly prev: string;
}

const hash = (text: string) => createHash("sha256").update(text).digest("hex");

/** The trail's lines, and the first line whose hash chain is broken (an edit), or null when it holds. */
export async function readTrail(dataDir: string): Promise<{ lines: TrailLine[]; broken: number | null }> {
  const file = join(dataDir, TRAIL);
  if (!existsSync(file)) return { lines: [], broken: null };
  const raw = (await readFile(file, "utf8")).split("\n").filter(Boolean);
  let prev = GENESIS;
  let broken: number | null = null;
  const lines = raw.map((text, i) => {
    const line = JSON.parse(text) as TrailLine;
    if (broken === null && line.prev !== prev) broken = i + 1;
    prev = hash(text);
    return line;
  });
  return { lines, broken };
}

/**
 * Takes the vault's lock `file` for `token`, giving null; or gives the process holding it (0 when it cannot be told).
 * A lock whose process is gone is taken over, and so is one naming no process that is older than a writer waits (its
 * writer died between making it and writing in it).
 */
function takeLock(file: string, token: string): number | null {
  for (;;) {
    try {
      writeFileSync(file, token, { flag: "wx", mode: 0o600 });
      return null;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    }
    let text: string;
    let age: number;
    try {
      text = readFileSync(file, "utf8");
      age = Date.now() - statSync(file).mtimeMs;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") continue; // Let go between the two: try again.
      throw error;
    }
    const holder = Number(text.split(" ")[0]);
    const named = Number.isInteger(holder) && holder > 0;
    if (named ? isAlive(holder) : age < LOCK_WAIT_MS) return named ? holder : 0;
    // Taken away only while it still says what was read, so a writer that took it over a moment ago keeps it.
    try {
      if (readFileSync(file, "utf8") === text) rmSync(file, { force: true });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
  }
}

/**
 * The vault's lock (site-host/logins.lock), held for the scope, across processes and between fibers of one: a writer
 * that finds it held looks again every LOCK_EVERY_MS. Holding it LOCK_WAIT_MS is no writer's (each holds it for a read
 * and an append), so a writer that waits that long dies saying who holds it, as a trail it cannot write would.
 */
const holdVault = (dataDir: string) => {
  const file = join(dataDir, LOCK);
  const token = `${process.pid} ${randomUUID()}`;
  const take = Effect.gen(function* () {
    yield* Effect.promise(() => mkdir(dirname(file), { recursive: true }));
    const holder = yield* Effect.sync(() => takeLock(file, token)).pipe(
      Effect.repeat({ schedule: Schedule.spaced(LOCK_EVERY_MS).pipe(Schedule.while(({ elapsed }) => elapsed < LOCK_WAIT_MS)), until: (holder) => holder === null }),
    );
    if (holder !== null) return yield* Effect.die(new Error(`${file} has been held for ${LOCK_WAIT_MS / 1000} s (process ${holder || "unknown"}); if that is no vault writer, remove it`));
  });
  // Let go only while it is still this writer's.
  const letGo = Effect.sync(() => {
    try {
      if (readFileSync(file, "utf8") === token) rmSync(file, { force: true });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
  });
  return Effect.acquireRelease(take, () => letGo);
};

/** `work` done holding the vault's lock. */
const locked = <A, E, R>(dataDir: string, work: Effect.Effect<A, E, R>) => Effect.scoped(Effect.andThen(holdVault(dataDir), work));

/** `event` appended to the trail, chained to the line before; only under the vault's lock. */
async function appendTrail(dataDir: string, event: TrailEvent, now: number): Promise<void> {
  const file = join(dataDir, TRAIL);
  await mkdir(dirname(file), { recursive: true });
  const raw = existsSync(file) ? (await readFile(file, "utf8")).split("\n").filter(Boolean) : [];
  const prev = raw.length === 0 ? GENESIS : hash(raw.at(-1)!);
  await appendFile(file, `${JSON.stringify({ at: new Date(now).toISOString(), ...event, prev })}\n`, { mode: 0o600 });
}

/** `event` appended to the trail, chained to the line before, holding the vault's lock. */
export const writeTrail = (dataDir: string, event: TrailEvent, now = Date.now()) => locked(dataDir, Effect.promise(() => appendTrail(dataDir, event, now)));

/** An event the trail keeps that an alert also says. */
const alert = (event: TrailEvent, text: string) =>
  Effect.gen(function* () {
    const notifier = yield* Notifier;
    yield* notifier.note(`site-host-vault-${event.site}-${event.event}-${Date.now()}`, `[life-archive site host vault, automated] ${text}`).pipe(Effect.ignore);
  });

/**
 * The bridge's public key, pinned on first use: the key now, and whether it is the one first seen. A key that changed
 * (the site host rebuilt, or another machine answering) is never sealed to without its owner saying so.
 */
export async function pinnedKey(dataDir: string, now: string, bridge: Bridge = "site-host"): Promise<{ fingerprint: string; first: boolean; changedFrom: string | null }> {
  const file = join(dataDir, PINNED_KEY[bridge]);
  const print = fingerprint(now);
  if (!existsSync(file)) return { fingerprint: print, first: true, changedFrom: null };
  const was = fingerprint(await readFile(file, "utf8"));
  return { fingerprint: print, first: false, changedFrom: was === print ? null : was };
}

/** The bridge's public key kept as the pinned one. */
export async function pinKey(dataDir: string, publicKey: string, bridge: Bridge = "site-host"): Promise<void> {
  await mkdir(join(dataDir, VAULT_FOLDER), { recursive: true });
  await writeFile(join(dataDir, PINNED_KEY[bridge]), publicKey, { mode: 0o644 });
}

/** A site's login sealed to `bridgePublicKey` with where its rule says it may be typed, kept, and the trail told. */
export const saveLogin = (dataDir: string, site: string, secret: { username: string | null; secret: string }, bridgePublicKey: string, now = Date.now(), rules = settings().siteHost.logins) =>
  locked(dataDir, Effect.promise(async () => {
    const rule = ruleOf(site, rules);
    const content: LoginContent = { kind: rule.kind, origins: rule.origins, pages: rule.pages, ...(rule.dialog ? { dialog: rule.dialog } : {}), username: secret.username, secret: secret.secret };
    const sealed = sealLogin(site, content, bridgePublicKey);
    const file = sealedFile(dataDir, site);
    const replaced = existsSync(file);
    await mkdir(dirname(file), { recursive: true, mode: 0o700 });
    await writeFile(`${file}.new`, sealed, { mode: 0o600 });
    await rename(`${file}.new`, file);
    await appendTrail(dataDir, { event: replaced ? "replaced" : "saved", site }, now);
  }));

/** A copied archive can have the source pin and seals. Refuse any other pin or a single changed login before replacing
 * any of them. The original vault stays intact, and the copied trail continues rather than starting over. */
export const acceptLocalLogins = (dataDir: string, source: string, logins: Array<{ site: string; sealed: Buffer; previous: string }>) =>
  locked(dataDir, Effect.promise(async () => {
    const { publicKey } = localBridgeKey();
    const pinned = await pinnedKey(dataDir, publicKey, "local");
    if (pinned.changedFrom && pinned.changedFrom !== source) throw new Error("unexpected destination pin");
    const replacing = new Set<string>();
    for (const { site, previous } of logins) {
      const file = sealedFile(dataDir, site);
      if (!existsSync(file)) continue;
      if (createHash("sha256").update(await readFile(file)).digest("hex") !== previous) throw new Error("destination login differs");
      replacing.add(site);
    }
    await mkdir(join(dataDir, LOGINS), { recursive: true, mode: 0o700 });
    for (const { site, sealed } of logins) {
      await atomicWrite(sealedFile(dataDir, site), sealed, { mode: 0o600 });
      await appendTrail(dataDir, { event: replacing.has(site) ? "replaced" : "saved", site, via: "reseal" }, Date.now());
    }
    if (pinned.first || pinned.changedFrom) await atomicWrite(join(dataDir, PINNED_KEY.local), publicKey, { mode: 0o644 });
  }));

/** A site's login taken away, and the trail told; false when there was none. */
export const removeLogin = (dataDir: string, site: string, now = Date.now()) =>
  locked(dataDir, Effect.promise(async () => {
    const file = sealedFile(dataDir, site);
    if (!existsSync(file)) return false;
    await rm(file);
    await appendTrail(dataDir, { event: "removed", site }, now);
    return true;
  }));

/** The archive's day an instant falls on, as the trail's hand-overs are counted against the daily limit. */
const dayOf = (iso: string) => dayKey(Date.parse(iso));

/**
 * A site's sealed login handed to `job` (through `via`): on standing approval, when the site's rule names the job and
 * today's hand-overs are fewer than its daily limit; else refused, the trail told and an alert sent. `sign-in` is the
 * owner's own command, which every login is open to. The count and the hand-over are one step under the vault's lock,
 * so two at once cannot both pass the limit; the alert is sent once it is let go.
 */
export const handOver = (dataDir: string, site: string, job: string, via: string, now = Date.now(), rules = settings().siteHost.logins) =>
  Effect.gen(function* () {
    const decided = yield* locked(dataDir, Effect.promise(async (): Promise<{ sealed: string } | { refused: string }> => {
      const refuse = async (why: string) => {
        await appendTrail(dataDir, { event: "refused", site, job, via, why }, now);
        return { refused: why };
      };
      let rule: LoginRule;
      try {
        rule = ruleOf(site, rules);
      } catch (error) {
        if (error instanceof VaultRefused) return refuse(error.message);
        throw error;
      }
      if (job !== "sign-in" && !rule.jobs.includes(job)) return refuse(`its rule does not name the job ${job}`);
      const file = sealedFile(dataDir, site);
      if (!existsSync(file)) return refuse("no login is saved for it (save-login)");
      const today = dayOf(new Date(now).toISOString());
      const { lines } = await readTrail(dataDir);
      const handed = lines.filter((line) => line.event === "handed" && line.site === site && dayOf(line.at) === today).length;
      if (handed >= rule.dailyLimit) return refuse(`it was handed over ${handed} times today, its daily limit`);
      const sealed = await readFile(file);
      await appendTrail(dataDir, { event: "handed", site, job, via }, now);
      return { sealed: sealed.toString("base64") };
    }));
    if ("sealed" in decided) return decided.sealed;
    const why = decided.refused;
    yield* alert({ event: "refused", site, job, via, why }, `a login was not handed over: ${site} to ${job} (${via}): ${why}`);
    return yield* new VaultRefused({ message: `${site}'s login was not handed to ${job}: ${why}` });
  });

/** How a sign-in ended, for the trail: the bridge's answer (remote/signIn.ts's SignInAnswer), or a refusal before the bridge typed anything. */
export interface LoginAnswer {
  readonly site: string;
  readonly job?: string;
  readonly via?: string;
  readonly page?: string | null;
  readonly after?: string;
  readonly outcome: "accepted" | "stopped" | "refused";
  readonly why?: string;
  readonly typed?: readonly Typed[];
  readonly shows?: string;
}

const TYPED: ReadonlySet<string> = new Set<Typed>(["username", "password", "pin"]);

/** The words of what was typed: "username, then password", or "nothing". */
export const typedWords = (typed: readonly Typed[] | undefined): string => (typed && typed.length > 0 ? typed.map((one) => (one === "pin" ? "PIN" : one)).join(", then ") : "nothing");

/**
 * A line of a round's fills.jsonl (remote/bridgeCore.ts writes one for each sign-in) as the trail's answer, for `job`
 * through `via`; null when the line is not one.
 */
export function fillAnswer(line: unknown, job: string, via: string): LoginAnswer | null {
  if (typeof line !== "object" || line === null) return null;
  const fill = line as Record<string, unknown>;
  if (typeof fill.site !== "string" || (fill.outcome !== "accepted" && fill.outcome !== "stopped" && fill.outcome !== "refused")) return null;
  return {
    site: fill.site,
    job,
    via,
    page: typeof fill.page === "string" ? fill.page : null,
    outcome: fill.outcome,
    ...(typeof fill.after === "string" ? { after: fill.after } : {}),
    ...(typeof fill.why === "string" ? { why: fill.why } : {}),
    ...(Array.isArray(fill.typed) ? { typed: fill.typed.filter((one): one is Typed => TYPED.has(one)) } : {}),
    ...(typeof fill.shows === "string" ? { shows: fill.shows } : {}),
  };
}

/**
 * The bridge's answer to a sign-in, in the trail. A refusal, and a stop, are also sent as an alert: the login was
 * handed over and the sign-in did not end with the page taking it. With `alerted` false (a look that found the page
 * asking for nothing a login answers, so none was handed over; a stop its owner is asked to finish another way), the
 * trail keeps it and no alert is sent.
 */
export const recordAnswer = (dataDir: string, answer: LoginAnswer, now = Date.now(), alerted = true) =>
  Effect.gen(function* () {
    const event: TrailEvent = {
      event: answer.outcome,
      site: answer.site,
      ...(answer.job ? { job: answer.job } : {}),
      ...(answer.via ? { via: answer.via } : {}),
      page: answer.page ?? null,
      ...(answer.after ? { after: answer.after } : {}),
      ...(answer.why ? { why: answer.why.slice(0, 300) } : {}),
      ...(answer.outcome === "refused" ? {} : { typed: answer.typed ?? [] }),
      ...(answer.shows ? { shows: answer.shows.slice(0, 600) } : {}),
    };
    yield* writeTrail(dataDir, event, now);
    if (!alerted) return;
    const where = answer.page ? ` on ${answer.page}` : "";
    if (answer.outcome === "refused") yield* alert(event, `the bridge refused to type ${answer.site}'s login${where}: ${answer.why ?? "no reason given"}`);
    else if (answer.outcome === "stopped") yield* alert(event, `${answer.site}'s sign-in stopped${where}, having typed ${typedWords(answer.typed)}: ${answer.why ?? "no reason given"}`);
  });

/** Each login the vault keeps, with its rule: when saved, last used, and its hand-overs in the last 30 days. */
export async function listLogins(dataDir: string, now = Date.now()): Promise<Array<{ site: string; rule: LoginRule | null; saved: string | null; lastUsed: string | null; handed30: number }>> {
  const folder = join(dataDir, LOGINS);
  const names = existsSync(folder) ? (await readdir(folder)).filter((name) => name.endsWith(".sealed")).map((name) => name.slice(0, -".sealed".length)) : [];
  const rules = settings().siteHost.logins;
  const sites = [...new Set([...Object.keys(rules), ...names])].sort();
  const { lines } = await readTrail(dataDir);
  const since = new Date(now - 30 * 86_400_000).toISOString();
  return Promise.all(sites.map(async (site) => {
    const file = sealedFile(dataDir, site);
    const own = lines.filter((line) => line.site === site);
    return {
      site,
      rule: rules[site] ?? null,
      saved: existsSync(file) ? (await stat(file)).mtime.toISOString() : null,
      lastUsed: own.filter((line) => line.event === "filled" || (line.typed?.length ?? 0) > 0).at(-1)?.at ?? null,
      handed30: own.filter((line) => line.event === "handed" && line.at >= since).length,
    };
  }));
}
