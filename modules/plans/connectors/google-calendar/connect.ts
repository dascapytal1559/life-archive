// `npm run module -- plans connect`: signs the archive in to one Google account's calendars, to read them and add
// events to them. Only its owner can: Google's own page opens in his browser, where he picks the account and allows it;
// the archive never sees a password.
//
//   1. The OAuth client of his own Google Cloud project (type Desktop app, with the Calendar API switched on), from the
//      JSON file Google gave him (--client), or the one the last sign-in used, which the archive keeps (signIns.ts).
//   2. Google's consent page, asking for reading calendars and for adding events (api.ts's SCOPES), which sends the
//      browser back to a port of this computer (127.0.0.1, any free one) that listens only while the sign-in waits (10
//      minutes at most) and takes the one answer whose `state` is the one sent.
//   3. The code exchanged at once, with the PKCE verifier only this sign-in knows. What Google granted must hold reading
//      calendars, and nothing beyond the two asked for; one that leaves events out (its box unticked) is kept,
//      read-only, and said so.
//   4. The account's own calendar asked its id, which is the account's address and must be the one named, and the
//      sign-in kept where signIns.ts says. Nothing secret is printed or logged, or written anywhere else. Nothing is
//      read yet.

import { createHash, randomBytes } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { Data, Deferred, Duration, Effect } from "effect";
import { EVENTS, GoogleCalendarApi, READ_ONLY, SCOPES, scopesOf, TOKEN_URL, type CalendarOptions } from "./api.ts";
import { accountAddress, type OAuthClient, type SignIns } from "./signIns.ts";
import { ARCHIVE_TITLE, signInsPlace } from "life-archive/sdk/server.ts";

export const AUTHORIZE_URL = "https://accounts.google.com/o/oauth2/v2/auth";
/** How long the sign-in waits for the browser to come back. */
const WAIT_MS = 10 * 60_000;

/** Why the account was not signed in to, in words for its owner; never a secret. */
export class ConnectFailed extends Data.TaggedError("ConnectFailed")<{ readonly message: string }> {}

export interface ConnectOptions extends CalendarOptions {
  signIns: SignIns;
  /** The account to sign in to; whichever he picks, when not said. */
  address: string | null;
  /** The client to use from now on; the one kept otherwise. */
  client: OAuthClient | null;
  open: (url: string) => Effect.Effect<void>;
  log: (line: string) => void;
  authorizeUrl?: string;
  waitMs?: number;
}

/** The client in the JSON file Google gives for a Desktop app; throws when it is another kind of file. */
export function clientOf(json: string): OAuthClient {
  // A file that is no JSON is said below, without quoting it.
  const parsed = ((): { installed?: { client_id?: unknown; client_secret?: unknown }; web?: unknown } | null => {
    try {
      return JSON.parse(json);
    } catch {
      return null;
    }
  })();
  if (parsed?.web) throw new Error("that OAuth client is a Web application: make one of type Desktop app");
  const id = parsed?.installed?.client_id;
  const secret = parsed?.installed?.client_secret;
  if (typeof id !== "string" || typeof secret !== "string" || !id || !secret) throw new Error("that file is not the JSON Google gives for an OAuth client of type Desktop app");
  return { id, secret };
}

type Answer = { code: string } | { error: string };

/** Signs in to an account's calendars (see the top of this file): its address, and whether events may be added to them. */
export const connect = (options: ConnectOptions): Effect.Effect<{ address: string; events: boolean }, ConnectFailed> =>
  Effect.gen(function* () {
    const { signIns, log } = options;
    const failed = (message: string) => new ConnectFailed({ message });
    const said = <A>(effect: Effect.Effect<A, { message: string }>) => effect.pipe(Effect.mapError((error) => failed(error.message)));
    const wanted = options.address === null ? null : accountAddress(options.address);
    if (options.address !== null && wanted === null) return yield* failed("that is not an email address this archive can keep");
    const client = options.client ?? (yield* said(signIns.client));
    if (!client) return yield* failed("no OAuth client yet: give the JSON file Google made for it, with --client <file>");

    const state = randomBytes(16).toString("hex");
    const verifier = randomBytes(48).toString("base64url");
    const answer = yield* Deferred.make<Answer>();
    const redirect = yield* listen(state, answer);
    const authorize = new URL(options.authorizeUrl ?? AUTHORIZE_URL);
    authorize.search = new URLSearchParams({
      response_type: "code", client_id: client.id, redirect_uri: redirect, scope: SCOPES.join(" "), state, access_type: "offline", prompt: "consent",
      code_challenge: createHash("sha256").update(verifier).digest("base64url"), code_challenge_method: "S256",
      ...(wanted ? { login_hint: wanted } : {}),
    }).toString();
    log(`Opening Google in your browser: ${wanted ? `pick ${wanted}` : "pick the account"} and allow seeing its calendars and changing their events. If it does not open, go to:\n  ${authorize.toString()}`);
    yield* options.open(authorize.toString());
    const waitMs = options.waitMs ?? WAIT_MS;
    const came = yield* Deferred.await(answer).pipe(
      Effect.timeoutOrElse({ duration: Duration.millis(waitMs), orElse: () => Effect.fail(failed(`Google did not send the browser back within ${Math.round(waitMs / 60_000)} minutes`)) }),
    );
    if ("error" in came) return yield* failed(`Google did not grant it (${came.error})`);

    const tokenUrl = options.tokenUrl ?? TOKEN_URL;
    const granted = yield* exchange(tokenUrl, { client_id: client.id, client_secret: client.secret, code: came.code, code_verifier: verifier, grant_type: "authorization_code", redirect_uri: redirect });
    const scopes = scopesOf(granted.scope);
    if (!scopes.includes(READ_ONLY)) return yield* failed("Google did not grant seeing your calendars, so nothing was kept: sign in again, and tick the box that allows seeing your calendars");
    if (scopes.some((scope) => !(SCOPES as readonly string[]).includes(scope))) return yield* failed("Google granted more than seeing your calendars and changing their events, so nothing was kept: sign in again");
    const events = scopes.includes(EVENTS);
    const signedIn = { client, refreshToken: granted.refreshToken };
    const primary = yield* new GoogleCalendarApi(signedIn, { ...options, tokenUrl }).primary.pipe(Effect.mapError((error) => failed(`${error.message}; is the Google Calendar API switched on in the project?`)));
    const address = accountAddress(primary.id);
    if (address === null) return yield* failed("Google's address for that account is not one this archive can keep");
    if (wanted !== null && address !== wanted) return yield* failed(`that was ${address}, not ${wanted}: nothing was kept`);
    yield* said(signIns.setClient(client));
    yield* said(signIns.setAccount(address, signedIn));
    log(events
      ? `Signed in to ${address}'s calendars, to read them and add events to them (inviting no one): kept in ${signInsPlace()}. Nothing is read yet.`
      : `Signed in to ${address}'s calendars, read-only (the box for changing events was left unticked, so no event can be added; connect again to allow it): kept in ${signInsPlace()}. Nothing is read yet.`);
    return { address, events };
  }).pipe(Effect.scoped);

/** Listens for the browser's way back, on this computer alone, until the scope closes: the address to send it to. */
const listen = (state: string, answer: Deferred.Deferred<Answer>) =>
  Effect.acquireRelease(
    Effect.callback<Server, ConnectFailed>((resume) => {
      const server = createServer((req, res) => {
        const url = new URL(req.url ?? "/", "http://127.0.0.1");
        if (req.method !== "GET" || url.pathname !== "/") return void res.writeHead(404).end();
        // Only the answer to this sign-in: another state is some other page's request.
        if (url.searchParams.get("state") !== state) return void res.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" }).end("This is not the answer to the sign-in waiting here.");
        const code = url.searchParams.get("code");
        const error = url.searchParams.get("error");
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }).end(`<!doctype html><meta charset="utf-8"><title>${ARCHIVE_TITLE}</title><p>${code ? "Google sent the sign-in to the life archive. You can close this tab; the terminal says whether it was kept." : "Google did not grant it. You can close this tab."}</p>`);
        Deferred.doneUnsafe(answer, Effect.succeed(code ? { code } : { error: error && /^[a-z_]{1,60}$/.test(error) ? error : "no code" }));
      });
      server.once("error", (error: NodeJS.ErrnoException) => resume(Effect.fail(new ConnectFailed({ message: `the sign-in could not listen on this computer (${error.code ?? "unknown"})` }))));
      server.listen(0, "127.0.0.1", () => resume(Effect.succeed(server)));
    }),
    (server) => Effect.callback<void>((resume) => void server.close(() => resume(Effect.void)).closeAllConnections()),
  ).pipe(Effect.map((server) => `http://127.0.0.1:${(server.address() as AddressInfo).port}`));

/** Exchanges the code for the refresh token, and what Google says it granted. */
const exchange = (tokenUrl: string, body: Record<string, string>): Effect.Effect<{ refreshToken: string; scope: string }, ConnectFailed> =>
  Effect.gen(function* () {
    const failed = (message: string) => new ConnectFailed({ message });
    const res = yield* Effect.tryPromise({
      try: (signal) => fetch(tokenUrl, { method: "POST", body: new URLSearchParams(body), redirect: "error", signal: AbortSignal.any([signal, AbortSignal.timeout(60_000)]) }),
      catch: () => failed("could not reach Google for the sign-in"),
    });
    if (!res.ok) return yield* failed(`Google refused the sign-in (${res.status}): is the OAuth client the one in the JSON file, of type Desktop app?`);
    const answer = yield* Effect.tryPromise({ try: () => res.json() as Promise<{ refresh_token?: unknown; scope?: unknown }>, catch: () => failed("Google's answer to the sign-in could not be read") });
    if (typeof answer.refresh_token !== "string") return yield* failed("Google gave no refresh token");
    return { refreshToken: answer.refresh_token, scope: typeof answer.scope === "string" ? answer.scope : "" };
  });
