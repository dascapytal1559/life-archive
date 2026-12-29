// Garmin's Personal API (https://developer.garmin.com/gc-developer-program/personal/), as the captain's own key: only
// the requests the archive makes. The endpoints and their shapes are those of Garmin's own client,
// github.com/garmin/connect-personal-api-python (constants.py, auth.py, client.py):
//
//   POST /personalapitoken-service/personal-api/personal-api-key/token      Authorization: ApiKey <key>
//        -> the access token, a JWT as the body's text; it lasts 24 hours (its `exp`), or until the key expires, and a
//           new one is asked for with the key again (no refresh token)
//   GET  /activitylist-service/activities/search/activities?start=&limit=&startDate=&endDate=   Authorization: Bearer <token>
//        -> a list of activity summaries (activityId, startTimeGMT, duration, activityType.typeKey, ...)
//   GET  /download-service/files/activity/{activityId}                                    Authorization: Bearer <token>
//        -> the activity's original file, a zip holding its FIT file
//
// A 401 on the token is a key Garmin no longer takes (deleted, or expired: a key lasts 30, 90 or 180 days or a year),
// so the connector says "reconnect needed"; a 401 on a data request is a token gone stale, asked for again once.

import { rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { Clock, Data, Effect } from "effect";
import { ZipFile } from "life-archive/sdk/connector.ts";
import { openWorkFolder } from "life-archive/sdk/server.ts";
import type { GarminSummary } from "./activity.ts";
import { isFit } from "./fit.ts";

/** Where the Personal API answers. */
export const PERSONAL_API = "https://personal.connectapi.garmin.com";
export const TOKEN_PATH = "/personalapitoken-service/personal-api/personal-api-key/token";
export const SEARCH_PATH = "/activitylist-service/activities/search/activities";
export const DOWNLOAD_PATH = "/download-service/files/activity/";

/** How long one request may take. */
const REQUEST_TIMEOUT_MS = 60_000;
/** A token this close to its end is asked for again (Garmin's client keeps an hour). */
const TOKEN_MARGIN_MS = 60 * 60_000;
/** A page of the search. */
export const PAGE = 100;

/** Garmin refused the key (401 on the token): the captain makes another and runs the setup again. */
export class GarminKeyRefused extends Data.TaggedError("GarminKeyRefused")<{ readonly message: string }> {}

/** Anything else that went wrong asking Garmin: no answer, a 403, a 429, a 5xx, an answer not as documented. */
export class GarminRequestFailed extends Data.TaggedError("GarminRequestFailed")<{ readonly message: string; readonly status?: number }> {}

export type GarminError = GarminKeyRefused | GarminRequestFailed;

/** An access token and when it ends, ms. */
export interface AccessToken {
  token: string;
  expiresAt: number;
}

/** Garmin's answer to one request, or why there was none; never quotes the key or the token. */
const request = (url: string, init: RequestInit, what: string): Effect.Effect<Response, GarminRequestFailed> =>
  Effect.tryPromise({
    try: (signal) => fetch(url, { ...init, signal: AbortSignal.any([signal, AbortSignal.timeout(REQUEST_TIMEOUT_MS)]) }),
    catch: (error) => new GarminRequestFailed({ message: `could not reach Garmin for ${what}: ${(error as Error).message}` }),
  }).pipe(
    Effect.flatMap((res) => {
      if (res.ok) return Effect.succeed(res);
      const why = res.status === 429 ? "Garmin's rate limit was reached (429)" : res.status === 403 ? "Garmin refused access (403)" : `Garmin answered ${res.status}`;
      return Effect.fail(new GarminRequestFailed({ message: `${why}, for ${what}`, status: res.status }));
    }),
  );

const bodyOf = <A>(res: Response, what: string, read: (res: Response) => Promise<A>): Effect.Effect<A, GarminRequestFailed> =>
  Effect.tryPromise({ try: () => read(res), catch: () => new GarminRequestFailed({ message: `Garmin's answer for ${what} could not be read` }) });

/** When a JWT ends, ms, from its `exp` (its signature not checked: Garmin's to check); null when it has none. */
export function jwtExpiry(token: string): number | null {
  try {
    const payload = JSON.parse(Buffer.from(token.split(".")[1] ?? "", "base64url").toString("utf8")) as { exp?: unknown };
    return typeof payload.exp === "number" && Number.isFinite(payload.exp) ? payload.exp * 1000 : null;
  } catch {
    return null;
  }
}

/** Exchanges the Personal API key for an access token. */
export const exchangeKey = (base: string, key: string): Effect.Effect<AccessToken, GarminError> =>
  request(new URL(TOKEN_PATH, base).toString(), { method: "POST", headers: { Accept: "*/*", Authorization: `ApiKey ${key}` } }, "an access token").pipe(
    Effect.mapError((error): GarminError =>
      error.status === 401 ? new GarminKeyRefused({ message: "Garmin refused the Personal API key (401): it may have expired or been deleted" }) : error,
    ),
    Effect.flatMap((res) => bodyOf(res, "an access token", (r) => r.text())),
    Effect.flatMap((text) => {
      const token = text.trim();
      const expiresAt = jwtExpiry(token);
      return expiresAt === null
        ? Effect.fail(new GarminRequestFailed({ message: "Garmin's token answer is not a token with an expiry" }))
        : Effect.succeed({ token, expiresAt });
    }),
  );

/** One of the search's pages: activities from `start`, at most PAGE, from `startDate` (YYYY-MM-DD) when given. */
export interface SearchPage {
  start: number;
  startDate?: string;
}

/**
 * The Personal API at `base` (PERSONAL_API; a made-up one in the tests) with the key `key`: an access token asked for
 * when there is none or it is near its end, and once more when a data request is refused with it.
 */
export function personalApi(base: string, key: string) {
  let held: AccessToken | null = null;
  const token = (fresh: boolean) =>
    Effect.gen(function* () {
      const now = yield* Clock.currentTimeMillis;
      if (!fresh && held && held.expiresAt - now > TOKEN_MARGIN_MS) return held;
      held = yield* exchangeKey(base, key);
      return held;
    });
  /** A data request with the token, asked again once with a new token when Garmin refuses it (401). */
  const get = (url: string, accept: string, what: string): Effect.Effect<Response, GarminError> => {
    const attempt = (fresh: boolean) =>
      Effect.flatMap(token(fresh), (bearer) => request(url, { headers: { Accept: accept, Authorization: `Bearer ${bearer.token}` } }, what));
    return attempt(false).pipe(Effect.catchIf((error): error is GarminRequestFailed => error._tag === "GarminRequestFailed" && error.status === 401, () => attempt(true)));
  };
  return {
    /** The access token now (asked for when there is none, or it is near its end), for the setup's check. */
    accessToken: token(false),
    /** One page of the activity search, its items checked to be activities. */
    search: ({ start, startDate }: SearchPage) => {
      const url = new URL(SEARCH_PATH, base);
      url.search = new URLSearchParams({ start: String(start), limit: String(PAGE), ...(startDate ? { startDate } : {}) }).toString();
      return get(url.toString(), "application/json", "the activity search").pipe(
        Effect.flatMap((res) => bodyOf(res, "the activity search", async (r) => {
          const text = (await r.text()).trim();
          return text === "" ? [] : (JSON.parse(text) as unknown);
        })),
        Effect.flatMap((list) =>
          Array.isArray(list) && list.every((item) => Number.isSafeInteger(item?.activityId) && item.activityId > 0)
            ? Effect.succeed(list as Array<GarminSummary & Record<string, unknown>>)
            : Effect.fail(new GarminRequestFailed({ message: "Garmin's activity search is not a list of activities" })),
        ),
      );
    },
    /** An activity's original file: the zip's bytes, or null when Garmin has none for it (404). */
    original: (id: number) =>
      get(new URL(`${DOWNLOAD_PATH}${id}`, base).toString(), "application/zip, application/x-zip-compressed, application/octet-stream", "an activity's original file").pipe(
        Effect.flatMap((res) => bodyOf(res, "an activity's original file", async (r) => Buffer.from(await r.arrayBuffer()))),
        Effect.map((bytes) => (bytes.length === 0 ? null : bytes)),
        Effect.catchIf((error): error is GarminRequestFailed => error._tag === "GarminRequestFailed" && error.status === 404, () => Effect.succeed(null)),
      ),
  };
}

export type PersonalApi = ReturnType<typeof personalApi>;

/**
 * The FIT file an original holds: the bytes themselves when Garmin sent a FIT file, else the zip's one .fit entry
 * (the largest, when there are several); null when it holds none. A zip is read from a work folder of its own in
 * `incoming`, in the archive's own folder (never the system's temporary one; the core's openWorkFolder), and gone after.
 */
export async function fitOfOriginal(bytes: Buffer, incoming: string): Promise<{ fit: Buffer; entries: number } | null> {
  if (isFit(bytes)) return { fit: bytes, entries: 1 };
  if (bytes.length < 4 || bytes.readUInt32LE(0) !== 0x04034b50) return null;
  // ZipFile reads a file in place; the original is written to a folder of this process's own, and gone after.
  const dir = await openWorkFolder(incoming, "garmin-original");
  try {
    const path = join(dir, "original.zip");
    await writeFile(path, bytes, { mode: 0o600 });
    const zip = await ZipFile.open(path);
    try {
      const fits = zip.entries.filter((entry) => entry.name.toLowerCase().endsWith(".fit")).sort((a, b) => b.size - a.size);
      if (fits.length === 0) return null;
      const fit = await zip.read(fits[0]);
      return isFit(fit) ? { fit, entries: fits.length } : null;
    } finally {
      await zip.close();
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
