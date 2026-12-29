// A preview's requests asked from the visits' host (host.ts: this Mac or the site host; siteGet.ts): the SiteGet both kinds of preview are given, Instagram's (visits/instagram.ts) and every other link's
// (visits/previews.ts). One preview's try is one session with the host (the intake fetch's kind: the same host, reached
// the same way), and each of its requests is one curl there:
//
//   - logged out and signed in to nothing: curl sends no cookie and keeps none, and reads no browser profile; it asks
//     with the headers its caller gives it, and follows no redirect (its caller checks each)
//   - its answer kept in a folder of the try's own on the host (~/inspirations/previews/<id>), brought to a temporary
//     folder of this Mac, and both folders removed as the try ends, however it ends
//   - only the protocols its caller allows, at most 16 MB, at most the site's time it is given; the caller cuts or
//     refuses past what it asked for; a link's [ ] { } are its own characters, never curl's patterns
//
// Not the host's browser, as the intake fetch uses (fetch.ts): it gives a page's outline, never its source, and a
// preview is read from the page's own source (its meta tags, an oEmbed's JSON, Instagram's embed JSON, a picture's
// bytes). When the host cannot be reached before the site is asked (no site host, no folder made, a command
// it does not answer) the request is Unreachable: the preview waits for it (worker.ts), never asked another way. Once
// a curl of the try's has asked the site (it answered, or ran past its time on the host), the host lost after (a file
// it does not bring out, a command it does not answer, its time run out) is Lost, a failed fetch. A body is brought out
// of the host only for a 2xx answer: any other is read from curl's status alone. A request the network drops (curl
// could not resolve the site's name or connect to it, or the connection was cut: CURL_DROPPED) is asked again twice, a
// moment apart, before it fails; never one the site answered, refused or let run past its time.

import { randomUUID } from "node:crypto";
import { mkdtemp, open, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect, type Scope } from "effect";
import { Failed, Lost, type SiteAnswer, type SiteGet, Unreachable } from "../siteGet.ts";
import type { Reach, VisitHost } from "./host.ts";
import { sh, type VisitFailed } from "./host.ts";

/**
 * curl's exit codes for a request the network dropped, which a moment later may not happen: the name not resolved (6),
 * no connection (7), the TLS handshake cut (35), an empty reply (52), a send or a receive cut (55, 56).
 */
export const CURL_DROPPED: ReadonlySet<number> = new Set([6, 7, 35, 52, 55, 56]);

/** How many times a request is made at most while the network drops it, and the first wait between, tripled each time. */
export const CURL_TRIES = 3;
const CURL_RETRY_MS = 300;

/** What curl takes of one answer at most, whatever was asked for (its caller cuts or refuses past that itself). */
const CURL_MAX_BYTES = 16 * 1024 * 1024;
/** The host's time for one try of a request, and again for its answer brought out. */
const HOST_MS = 60_000;

/** Where a try keeps its answers on the host: a folder of its own, under the home's inspirations/previews. */
const PREVIEWS = "inspirations/previews";

/** What a try's curl may do: plain http too (else only https), and how long the site is given for one answer. */
export interface SiteRules {
  readonly httpToo: boolean;
  readonly seconds: number;
  /** The site as a failure names it ("could not reach Instagram from this Mac"); the link's host unless said. */
  readonly name?: string;
}

/**
 * The shell command that asks for `link` in the host's folder `dir` (absolute), as request `n`: its body to `<n>.body`,
 * and printed, "answered <status> <redirect>", "type <content type>", "curl <exit code>" and curl's own error, if any.
 */
export function curlCommand(dir: string, n: number, link: string, headers: Readonly<Record<string, string>>, rules: SiteRules): string {
  const asked = Object.entries(headers).map(([name, value]) => `-H ${sh(`${name}: ${value}`)}`).join(" ");
  const proto = rules.httpToo ? "=http,https" : "=https";
  return `cd ${sh(dir)} && { curl -sS -g --compressed --proto ${proto} --max-time ${rules.seconds} --max-filesize ${CURL_MAX_BYTES} ${asked} -o ${n}.body -w 'answered %{http_code} %{redirect_url}\\ntype %{content_type}\\n' ${sh(link)} 2>${n}.err; echo "curl $?"; head -c 300 ${n}.err; }`;
}

/** What curlCommand printed: curl's exit code, the status, redirect and type it answered, and its error. */
export function curlSaid(said: string): { exit: number; status: number; location: string | null; contentType: string | null; error: string } | null {
  const exit = /^curl (\d+)$/m.exec(said);
  if (!exit) return null;
  const answered = /^answered (\d{3}) ?(\S*)$/m.exec(said);
  const type = /^type (.*)$/m.exec(said)?.[1]?.trim();
  const error = said.slice(exit.index + exit[0].length).trim();
  return { exit: Number(exit[1]), status: answered ? Number(answered[1]) : 0, location: answered?.[2] || null, contentType: type || null, error };
}

/** The first `max` bytes of the file `path` on this Mac. */
const readAtMost = (path: string, max: number) =>
  Effect.tryPromise({
    try: async () => {
      const file = await open(path);
      try {
        const buffer = Buffer.alloc(max);
        const { bytesRead } = await file.read(buffer, 0, max, 0);
        return new Uint8Array(buffer.subarray(0, bytesRead));
      } finally {
        await file.close();
      }
    },
    catch: (error) => new Failed({ message: `its answer could not be read on this Mac: ${(error as Error).message}` }),
  });

/** A link's host, for a failure; the link itself, cut, when it has none. */
function hostOf(link: string): string {
  try {
    return new URL(link).hostname;
  } catch {
    return link.slice(0, 100);
  }
}

/**
 * Sites asked from `host`: each GET curl in its folder `dir`, its answer brought into `folder` on this Mac. The host
 * failing is Unreachable until one of its curls has run and said so, Lost from then on (see the top).
 */
export function hostGet(host: VisitHost, dir: string, folder: string, rules: SiteRules): SiteGet {
  let n = 0;
  let asked = false;
  const hostFailed = (message: string) => (asked ? new Lost({ message }) : new Unreachable({ message }));
  return (link, headers, max) =>
    Effect.gen(function* () {
      if (!(link.startsWith("https://") || (rules.httpToo && link.startsWith("http://")))) {
        return yield* new Failed({ message: `${link.slice(0, 100)} is not ${rules.httpToo ? "an http or https" : "an https"} link` });
      }
      const request = ++n;
      const curl = Effect.gen(function* () {
        const said = curlSaid(
          yield* host.run(curlCommand(dir, request, link, headers, rules), rules.seconds + 15, "curl").pipe(
            Effect.mapError((error) => {
              if (error.timedOut) asked = true;
              return hostFailed(error.message);
            }),
          ),
        );
        if (!said) return yield* hostFailed(`${host.name}'s curl said nothing the archive reads`);
        asked = true;
        return said;
      }).pipe(Effect.timeoutOrElse({ duration: HOST_MS, orElse: () => Effect.fail(hostFailed(`${host.name} did not answer within ${HOST_MS / 1000} s`)) }));
      let said = yield* curl;
      for (let tries = 1; tries < CURL_TRIES && CURL_DROPPED.has(said.exit); tries++) {
        yield* Effect.sleep(CURL_RETRY_MS * 3 ** (tries - 1));
        said = yield* curl;
      }
      if (said.exit !== 0) {
        const tried = CURL_DROPPED.has(said.exit) ? ` (tried ${CURL_TRIES} times)` : "";
        return yield* new Failed({ message: `could not reach ${rules.name ?? hostOf(link)} from ${host.name}${tried}: ${said.error || `curl's exit code ${said.exit}`}` });
      }
      const answered = { status: said.status, location: said.location, contentType: said.contentType };
      if (said.status < 200 || said.status > 299) return { ...answered, body: new Uint8Array() } satisfies SiteAnswer;
      const file = yield* host.bringOut(`${dir}/${request}.body`, folder, HOST_MS).pipe(Effect.mapError((error) => hostFailed(error.message)));
      const body = yield* readAtMost(file, max + 1);
      return { ...answered, body } satisfies SiteAnswer;
    });
}

/**
 * A try's SiteGet, for as long as the scope lasts: its host reached, its folders on the host and on this Mac made, and
 * removed as the scope closes. Unreachable when the host cannot be reached to make them.
 */
export const hostSiteGet = (reach: Reach, rules: SiteRules): Effect.Effect<SiteGet, Unreachable, Scope.Scope> =>
  Effect.gen(function* () {
    const host = yield* reach();
    const dir = yield* host.run(`d="$HOME/${PREVIEWS}/${randomUUID()}" && mkdir -p "$d" && cd "$d" && pwd`, 30, "mkdir");
    if (!dir.startsWith("/") || !dir.includes(`/${PREVIEWS}/`)) return yield* new Unreachable({ message: `${host.name} gave no folder for its answers (${dir.slice(0, 100)})` });
    yield* Effect.addFinalizer(() => host.run(`rm -rf ${sh(dir)}`, 30).pipe(Effect.ignore));
    const folder = yield* Effect.acquireRelease(
      Effect.promise(() => mkdtemp(join(tmpdir(), "life-archive-preview-"))),
      (made) => Effect.promise(() => rm(made, { recursive: true, force: true })),
    );
    return hostGet(host, dir, folder, rules);
  }).pipe(Effect.mapError((error) => (error._tag === "Unreachable" ? error : new Unreachable({ message: error.message }))));
