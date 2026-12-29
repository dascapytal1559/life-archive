// How the media module asks the web (lookup/films.ts, lookup/books.ts, art.ts): a JSON answer or a file's bytes, through
// one `Web` a test replaces with its own made-up answers. Wikimedia and Google turn away keyless callers who ask too
// often (HTTP 429): a 429 is asked again after its Retry-After (at most 10 seconds), twice, and any other failure is
// thrown with the host and status, so a half-answered lookup never passes as one that found nothing. The requests say
// only that they come from a personal archive, never whose.

/** What a lookup asks the web through. */
export interface Web {
  /** A GET of `url` answered with JSON; throws LookupFailed. */
  json(url: string, headers?: Record<string, string>): Promise<unknown>;
  /** A GET of `url` answered with a file: its bytes and its media type; throws LookupFailed. */
  file(url: string): Promise<{ bytes: Uint8Array; type: string }>;
}

/** Why a source did not answer, in words that name the host and status, never a key. */
export class LookupFailed extends Error {}

const USER_AGENT = "life-archive-media/1 (a personal archive's lookups)";

/** The most a picture may weigh, in bytes: a poster or a cover is far less. */
export const MOST_PICTURE_BYTES = 8_000_000;

const TRIES = 3;

/** `url` with `params` as its query. */
export function withQuery(url: string, params: Record<string, string | number | undefined>): string {
  const query = new URLSearchParams(Object.entries(params).flatMap(([k, v]) => (v === undefined ? [] : [[k, String(v)]])));
  return `${url}?${query}`;
}

/** The host a URL names, for an error that never repeats its query (a key may be in it). */
const hostOf = (url: string) => {
  try {
    return new URL(url).host;
  } catch {
    return "the source";
  }
};

async function asked(url: string, headers: Record<string, string>): Promise<Response> {
  for (let attempt = 1; ; attempt++) {
    let response: Response;
    try {
      response = await fetch(url, { headers: { "user-agent": USER_AGENT, ...headers }, signal: AbortSignal.timeout(30_000) });
    } catch (error) {
      throw new LookupFailed(`${hostOf(url)} did not answer: ${(error as Error).message}`);
    }
    if (response.status === 429 && attempt < TRIES) {
      const wait = Math.min(Number(response.headers.get("retry-after")) || 5, 10);
      await response.body?.cancel();
      await new Promise((resolve) => setTimeout(resolve, wait * 1000));
      continue;
    }
    if (!response.ok) {
      await response.body?.cancel();
      throw new LookupFailed(`${hostOf(url)} answered HTTP ${response.status}${response.status === 429 ? " (asked too often: try again in a few minutes)" : ""}`);
    }
    return response;
  }
}

/** The web as it is. */
export const theWeb: Web = {
  json: async (url, headers = {}) => {
    const response = await asked(url, { accept: "application/json", ...headers });
    try {
      return (await response.json()) as unknown;
    } catch {
      throw new LookupFailed(`${hostOf(url)} answered something other than JSON`);
    }
  },
  file: async (url) => {
    const response = await asked(url, {});
    const type = (response.headers.get("content-type") ?? "").split(";")[0]!.trim();
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.length > MOST_PICTURE_BYTES) throw new LookupFailed(`${hostOf(url)} answered a file of ${bytes.length} bytes, more than a picture should be`);
    return { bytes, type };
  },
};

/** No web at all: for what only reads the catalogue (an import's apply, the calendar's rows), which never looks anything up. */
export const noWeb: Web = {
  json: () => Promise.reject(new LookupFailed("nothing is looked up here")),
  file: () => Promise.reject(new LookupFailed("nothing is looked up here")),
};

/** An object's field `key` as an object, or {}: the sources' answers are read loosely, field by field. */
export const objectOf = (value: unknown, key?: string): Record<string, unknown> => {
  const inner = key === undefined ? value : typeof value === "object" && value !== null ? (value as Record<string, unknown>)[key] : undefined;
  return typeof inner === "object" && inner !== null && !Array.isArray(inner) ? (inner as Record<string, unknown>) : {};
};

/** A field as an array, or []. */
export const listOf = (value: unknown, key: string): unknown[] => {
  const inner = objectOf(value)[key];
  return Array.isArray(inner) ? inner : [];
};

/** A field as a non-empty string, or null. */
export const textOf = (value: unknown, key: string): string | null => {
  const inner = objectOf(value)[key];
  return typeof inner === "string" && inner.trim() !== "" ? inner.trim() : typeof inner === "number" ? String(inner) : null;
};

/** A field as a finite number, or null. */
export const numberOf = (value: unknown, key: string): number | null => {
  const inner = objectOf(value)[key];
  const n = typeof inner === "string" ? Number(inner) : inner;
  return typeof n === "number" && Number.isFinite(n) ? n : null;
};
