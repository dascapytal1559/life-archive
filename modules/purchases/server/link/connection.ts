// The archive's connection to its owner's Link wallet (docs: the module's README, "The Link connection"): made once by
// Link's device sign-in, which he approves on Link's own pages, and kept in a file of his alone outside the archive's
// folder, so no backup of the archive holds it and no agent is ever handed it.
//
//   connect      Link gives a short phrase and an address; he opens it, signs in to Link and confirms the phrase; the
//                archive asks Link every few seconds until he has (or declined, or the phrase ran out)
//   the grant    only what a purchase needs: his name and saved addresses (userinfo:read) and spend requests
//                (payment_methods.agentic); never his financial data (Link's "financial insights": his balances, his
//                transactions, his other accounts), which a connection is refused and taken back for holding
//   refresh      the access token lasts a while and is renewed with the refresh token, which Link may replace as it
//                does; two processes renewing at once settle on whichever the file holds
//   disconnect   both tokens revoked at Link and the file taken away; he can also cut it off himself in the Link app
//                (Connected Apps, then Disconnect)
//
// Stripe's Link SDK (@stripe/link-sdk) makes the calls once connected but does no sign-in: an application embedding it
// does its own. Link's registered OAuth clients are for businesses whose customers are in the US or Canada, so the
// archive signs in as Stripe's own Link CLI does (packages/cli/src/auth/auth-resource.ts in github.com/stripe/link-cli):
// the device flow, with the CLI's public client id, under a label of its own. Plain async code over `fetch`, lifted at
// its boundary by the module's server.

import { hostname, homedir } from "node:os";
import { mkdir, readFile, rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import { atomicWrite, isMissingFile } from "life-archive/sdk/server.ts";

/** Link's sign-in server. */
export const LINK_LOGIN = "https://login.link.com";
/** The public client Stripe's Link CLI signs in with (a device-flow client: it has no secret). */
const CLIENT_ID = "lwlpk_U7Qy7ThG69STZk";
/** What the archive asks of his wallet: who he is and where he lives (for a checkout), and spend requests. Nothing more. */
export const GRANTED_SCOPES = ["userinfo:read", "payment_methods.agentic"] as const;
/** What the connection is called on Link's approval page and in the Link app's Connected Apps. */
export const CLIENT_NAME = "Life archive";
/** How long before an access token runs out it is renewed. */
const RENEW_BEFORE_MS = 60_000;

/** Why the connection could not be made or used, said as it is. */
export class LinkConnectionError extends Error {
  readonly code: string;
  /** For a connection Link refused his account: each scope's eligibility as Link said it. */
  readonly eligibility: Record<string, { eligible: boolean; ineligibility_reasons?: string[]; description?: string }> | null;
  constructor(code: string, message: string, eligibility: LinkConnectionError["eligibility"] = null) {
    super(message);
    this.name = "LinkConnectionError";
    this.code = code;
    this.eligibility = eligibility;
  }
}

/** The connection as kept: never shown, printed or handed to an agent. */
export interface LinkTokens {
  readonly access_token: string;
  readonly refresh_token: string;
  /** When the access token runs out (ms). */
  readonly expires_at: number;
  /** What Link granted, as it said it. */
  readonly scope: string | null;
  readonly authorization_details: readonly unknown[];
  /** When the connection was made (ms), kept across renewals. */
  readonly connected_at: number;
}

/** A device sign-in Link has begun: what he opens and the phrase he confirms there. */
export interface DeviceSignIn {
  readonly deviceCode: string;
  readonly phrase: string;
  /** Link's page with the phrase already in it. */
  readonly url: string;
  /** When the phrase runs out (ms). */
  readonly expiresAt: number;
  /** How often Link may be asked whether he has approved (ms). */
  readonly everyMs: number;
}

type Fetch = typeof globalThis.fetch;

/**
 * Where the connection is kept: outside the archive's folder (never in its backups), in a folder of the owner's alone,
 * beside this machine's own bridge key. LIFE_ARCHIVE_LINK_CONNECTION names another file (the tests name one of their own).
 */
export function connectionFile(env: NodeJS.ProcessEnv = process.env, home = homedir(), os = process.platform): string {
  if (env.LIFE_ARCHIVE_LINK_CONNECTION) return env.LIFE_ARCHIVE_LINK_CONNECTION;
  return os === "darwin" ? join(home, "Library", "Application Support", "LifeArchive", "link", "connection.json") : join(home, ".local", "share", "life-archive", "link", "connection.json");
}

/** A form posted to Link's sign-in server: its status and its answer, read as JSON when it is. */
async function post(fetch: Fetch, path: string, form: Record<string, string>): Promise<{ status: number; body: Record<string, unknown> }> {
  let answer: Response;
  try {
    answer = await fetch(`${LINK_LOGIN}${path}`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(form).toString() });
  } catch (error) {
    throw new LinkConnectionError("unreachable", `Link's sign-in server could not be reached: ${error instanceof Error ? error.message : String(error)}`);
  }
  const text = await answer.text();
  let body: Record<string, unknown> = {};
  try {
    const parsed: unknown = JSON.parse(text);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) body = parsed as Record<string, unknown>;
  } catch {
    // Not JSON: said by its status alone below.
  }
  return { status: answer.status, body };
}

/** What Link said went wrong, in its own words (never a token: Link's errors carry none). */
function said(body: Record<string, unknown>): string {
  const error = body.error;
  if (typeof body.error_description === "string") return body.error_description;
  if (typeof error === "string") return error;
  if (error && typeof error === "object" && typeof (error as { message?: unknown }).message === "string") return (error as { message: string }).message;
  return "no reason given";
}

/** A device sign-in begun at Link, asking only GRANTED_SCOPES and no financial data, under the archive's own label. */
export async function beginSignIn(fetch: Fetch = globalThis.fetch, now = Date.now(), machine = hostname()): Promise<DeviceSignIn> {
  const { status, body } = await post(fetch, "/device/code", {
    client_id: CLIENT_ID,
    scope: GRANTED_SCOPES.join(" "),
    connection_label: `${CLIENT_NAME} on ${machine}`,
    client_hint: CLIENT_NAME,
  });
  if (status < 200 || status >= 300) throw new LinkConnectionError("refused", `Link would not begin a sign-in (${status}): ${said(body)}`);
  const { device_code, user_code, verification_uri_complete, expires_in, interval } = body;
  if (typeof device_code !== "string" || typeof user_code !== "string" || typeof verification_uri_complete !== "string" || typeof expires_in !== "number") {
    throw new LinkConnectionError("unreadable", "Link's answer to a sign-in was not the shape the device flow gives");
  }
  return { deviceCode: device_code, phrase: user_code, url: verification_uri_complete, expiresAt: now + expires_in * 1000, everyMs: Math.max(1, typeof interval === "number" ? interval : 5) * 1000 };
}

/** The tokens of Link's answer, checked whole: refused when Link granted more than the archive asked (below). */
function tokensOf(body: Record<string, unknown>, now: number, connectedAt: number): LinkTokens {
  const { access_token, refresh_token, expires_in, scope, authorization_details } = body;
  if (typeof access_token !== "string" || typeof refresh_token !== "string" || typeof expires_in !== "number") {
    throw new LinkConnectionError("unreadable", "Link's tokens were not the shape the device flow gives");
  }
  return {
    access_token,
    refresh_token,
    expires_at: now + expires_in * 1000,
    scope: typeof scope === "string" ? scope : null,
    authorization_details: Array.isArray(authorization_details) ? authorization_details : [],
    connected_at: connectedAt,
  };
}

/**
 * Why a grant holds more than the archive asked, or null when it holds no more: a scope beyond GRANTED_SCOPES (Link
 * echoes them with spaces or commas), or any authorization detail (Link's financial data comes as `source` details).
 * The archive never reads his financial data, and a connection that could is not kept.
 */
export function beyondAsked(tokens: Pick<LinkTokens, "scope" | "authorization_details">): string | null {
  const scopes = (tokens.scope ?? "").split(/[\s,]+/).filter(Boolean);
  const extra = scopes.filter((scope) => !(GRANTED_SCOPES as readonly string[]).includes(scope));
  if (extra.length > 0) return `it grants ${extra.join(", ")}, which the archive never asks`;
  if (tokens.authorization_details.length > 0) return "it grants access to his financial data (Link's financial insights), which the archive never asks";
  return null;
}

/**
 * Asks Link once whether he has approved the sign-in: his connection's tokens once he has; "pending" while he has not
 * yet, or "slower" when Link asks to be asked less often (RFC 8628's slow_down). Refused when he declined, the phrase ran out, his account cannot hold an agent wallet (Link's own words for each
 * scope, in `eligibility`), or Link granted more than was asked (the tokens taken back first).
 */
export async function askSignIn(signIn: Pick<DeviceSignIn, "deviceCode">, fetch: Fetch = globalThis.fetch, now = Date.now()): Promise<LinkTokens | "pending" | "slower"> {
  const { status, body } = await post(fetch, "/device/token", { grant_type: "urn:ietf:params:oauth:grant-type:device_code", device_code: signIn.deviceCode, client_id: CLIENT_ID });
  if (status >= 200 && status < 300) {
    const tokens = tokensOf(body, now, now);
    const beyond = beyondAsked(tokens);
    if (beyond) {
      await revoke(tokens, fetch);
      throw new LinkConnectionError("too-much", `the connection was not kept, and was taken back at Link: ${beyond}`);
    }
    return tokens;
  }
  const code = typeof body.error === "string" ? body.error : null;
  if (status === 400 && code === "authorization_pending") return "pending";
  if (status === 400 && code === "slow_down") return "slower";
  if (code === "expired_token") throw new LinkConnectionError("expired", "the phrase ran out before it was approved: begin again");
  if (code === "access_denied") throw new LinkConnectionError("declined", "the connection was declined on Link");
  if (code === "authorization_failed") {
    const eligibility = (body.scope_eligibility && typeof body.scope_eligibility === "object" ? body.scope_eligibility : {}) as NonNullable<LinkConnectionError["eligibility"]>;
    throw new LinkConnectionError("not-eligible", "Link declined the connection: his account is not eligible for what was asked", eligibility);
  }
  throw new LinkConnectionError("refused", `Link refused the sign-in (${status}): ${said(body)}`);
}

/**
 * Waits for his approval of `signIn`, asking Link at the pace it set (five seconds slower each time it says so), until he approves,
 * declines or the phrase runs out; `wait` is the pause between asks (the tests' is instant).
 */
export async function awaitSignIn(signIn: DeviceSignIn, fetch: Fetch = globalThis.fetch, wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms)), clock = () => Date.now()): Promise<LinkTokens> {
  let every = signIn.everyMs;
  for (;;) {
    if (clock() >= signIn.expiresAt) throw new LinkConnectionError("expired", "the phrase ran out before it was approved: begin again");
    await wait(every);
    const answer = await askSignIn(signIn, fetch, clock());
    if (answer === "slower") every += 5000;
    else if (answer !== "pending") return answer;
  }
}

/** The connection as kept, or null when there is none. */
export async function readConnection(file = connectionFile()): Promise<LinkTokens | null> {
  try {
    return JSON.parse(await readFile(file, "utf8")) as LinkTokens;
  } catch (error) {
    if (isMissingFile(error)) return null;
    throw new LinkConnectionError("unreadable", `${file} does not read as the connection: remove it and connect again`);
  }
}

/** The connection kept, whole or not at all, its owner's alone (0600 in a 0700 folder). */
export async function keepConnection(tokens: LinkTokens, file = connectionFile()): Promise<void> {
  await mkdir(dirname(file), { recursive: true, mode: 0o700 });
  await atomicWrite(file, `${JSON.stringify(tokens)}\n`, { mode: 0o600 });
}

/** Both tokens revoked at Link; a token Link no longer knows is gone already, so that is no failure. */
export async function revoke(tokens: Pick<LinkTokens, "access_token" | "refresh_token">, fetch: Fetch = globalThis.fetch): Promise<void> {
  for (const token of [tokens.refresh_token, tokens.access_token]) {
    const { status, body } = await post(fetch, "/device/revoke", { client_id: CLIENT_ID, token });
    if ((status < 200 || status >= 300) && status !== 400) throw new LinkConnectionError("refused", `Link would not revoke the connection (${status}): ${said(body)}`);
  }
}

/** The connection revoked at Link and its file taken away; false when there was none. */
export async function disconnect(file = connectionFile(), fetch: Fetch = globalThis.fetch): Promise<boolean> {
  const tokens = await readConnection(file);
  if (!tokens) return false;
  await revoke(tokens, fetch);
  await rm(file, { force: true });
  return true;
}

/** The connection renewed with its refresh token, kept, and its new tokens. */
async function renew(tokens: LinkTokens, file: string, fetch: Fetch, now: number): Promise<LinkTokens> {
  const { status, body } = await post(fetch, "/device/token", { grant_type: "refresh_token", refresh_token: tokens.refresh_token, client_id: CLIENT_ID });
  if (status < 200 || status >= 300) {
    // Another process may have renewed it a moment ago with the same refresh token, which Link then no longer takes:
    // the file holds what it got.
    const kept = await readConnection(file);
    if (kept && kept.refresh_token !== tokens.refresh_token && kept.expires_at - RENEW_BEFORE_MS > now) return kept;
    throw new LinkConnectionError("expired", `the connection could not be renewed (${status}: ${said(body)}): connect again`);
  }
  const renewed = tokensOf(body, now, tokens.connected_at);
  const beyond = beyondAsked(renewed);
  if (beyond) {
    await revoke(renewed, fetch);
    await rm(file, { force: true });
    throw new LinkConnectionError("too-much", `the connection was taken back at Link and forgotten: ${beyond}`);
  }
  await keepConnection(renewed, file);
  return renewed;
}

/**
 * The access token the Link SDK asks for on each call (its `getAccessToken`): the kept one, renewed first when it runs
 * out within a minute or Link answered 401 (`forceRefresh`). Renewals in one process are one at a time. Refused, saying
 * so, when there is no connection or the one kept holds more than the archive asks.
 */
export function accessTokens(file = connectionFile(), fetch: Fetch = globalThis.fetch, clock = () => Date.now()): (options?: { forceRefresh?: boolean }) => Promise<string> {
  let renewing: Promise<LinkTokens> | null = null;
  return async ({ forceRefresh = false } = {}) => {
    const tokens = await readConnection(file);
    if (!tokens) throw new LinkConnectionError("not-connected", "the archive is not connected to Link: npm run module -- purchases connect");
    const beyond = beyondAsked(tokens);
    if (beyond) throw new LinkConnectionError("too-much", `the kept connection is not used: ${beyond}; disconnect it and connect again`);
    if (!forceRefresh && tokens.expires_at - RENEW_BEFORE_MS > clock()) return tokens.access_token;
    renewing ??= renew(tokens, file, fetch, clock()).finally(() => (renewing = null));
    return (await renewing).access_token;
  };
}
