// A film, found by its title (and the year, when given): through TMDB when the archive may ask it
// (TMDB_READ_ACCESS_TOKEN, preferred, or TMDB_API_KEY, in the server's environment or .env.local), else, or when TMDB
// fails or has no such film, through Wikidata and Wikipedia, which need none. Both give the same shape: its
// title, year, directors, length, poster and ids. Wikidata also maps TMDB's id to IMDb's and Letterboxd's (P4947, P345,
// P6127), so a film found there links straight to its Letterboxd page; TMDB is faster and made for this, and has no
// limit a day's logging would meet, where Wikimedia turns a keyless caller away after a few dozen asks in a few minutes.
//
// The keyless path, as the probe of 13 November 2026 proved it (firstmate's la-media-archive-probe report): one full-text
// search of Wikidata limited to items with a TMDB movie id (`haswbstatement:P4947`, so a film of any kind and nothing
// else), the best of its hits by the year asked and an exact title, its directors' names, and the lead image of its
// English Wikipedia article as its poster.

import { listOf, numberOf, objectOf, textOf, withQuery, type Web } from "./web.ts";

export interface FilmFound {
  title: string;
  year: number | null;
  directors: string[];
  runtimeMinutes: number | null;
  /** Where its poster is on the web; the archive keeps its own copy (art.ts). */
  poster: string | null;
  ids: { tmdb: string | null; imdb: string | null; wikidata: string | null; letterboxd: string | null };
  /** Wikidata's few words for it ("2023 film by ..."), to tell two of one title apart. */
  description: string | null;
  source: "tmdb" | "wikidata";
}

const WIKIDATA = "https://www.wikidata.org/w/api.php";
const WIKIPEDIA = "https://en.wikipedia.org/w/api.php";
const TMDB = "https://api.themoviedb.org/3";

/**
 * How the archive may ask TMDB: its API Read Access Token (TMDB_READ_ACCESS_TOKEN, sent as a Bearer token; preferred)
 * or its v3 API key (TMDB_API_KEY, sent in the query). Neither is ever written into an answer, a log or an error.
 */
export interface TmdbAccess {
  token: string | null;
  key: string | null;
}

/** TMDB's access from the environment (settings: .env.local or the server's environment), or null when neither is set. */
export function tmdbAccess(read: (name: string) => string | undefined): TmdbAccess | null {
  const token = read("TMDB_READ_ACCESS_TOKEN")?.trim() || null;
  const key = read("TMDB_API_KEY")?.trim() || null;
  return token || key ? { token, key } : null;
}

/**
 * A film found by title: through TMDB when the archive may ask it, else, or when TMDB fails or finds none, through
 * Wikidata; null when neither has that title, and TMDB's failure thrown when it failed and Wikidata has none. A film TMDB found is given its Letterboxd slug from Wikidata (the id map),
 * when Wikidata answers; a film is still found when it does not.
 */
export async function findFilm(web: Web, title: string, year: number | null, tmdb: TmdbAccess | null): Promise<FilmFound | null> {
  if (tmdb) {
    let found: FilmFound | null = null;
    let failed: unknown = null;
    try {
      found = await tmdbFilm(web, title, year, tmdb);
    } catch (error) {
      failed = error;
    }
    if (found) return { ...found, ids: { ...found.ids, letterboxd: found.ids.wikidata ? await letterboxdSlug(web, found.ids.wikidata).catch(() => null) : null } };
    const fallback = await wikidataFilm(web, title, year).catch((error: unknown) => {
      throw failed ?? error;
    });
    if (failed && fallback === null) throw failed;
    return fallback;
  }
  return wikidataFilm(web, title, year);
}

/** A Wikidata film's slug on Letterboxd (P6127), or null. */
async function letterboxdSlug(web: Web, wikidata: string): Promise<string | null> {
  const entities = objectOf(await web.json(withQuery(WIKIDATA, { action: "wbgetentities", format: "json", ids: wikidata, props: "claims" })), "entities");
  return plainClaim(entities[wikidata], "P6127");
}

/** A Wikidata entity's English label, or the language-neutral one many shared names moved to. */
const labelOf = (entity: unknown): string | null => textOf(objectOf(objectOf(entity, "labels"), "en"), "value") ?? textOf(objectOf(objectOf(entity, "labels"), "mul"), "value");

/** The value of an entity's first statement of `property` that has one. */
function claim(entity: unknown, property: string): unknown {
  for (const statement of listOf(objectOf(entity, "claims"), property)) {
    const value = objectOf(objectOf(statement, "mainsnak"), "datavalue").value;
    if (value !== undefined && value !== null) return value;
  }
  return null;
}

const yearOf = (entity: unknown): number | null => {
  const time = textOf(claim(entity, "P577"), "time");
  return time ? Number(time.slice(1, 5)) || null : null;
};

const plainClaim = (entity: unknown, property: string): string | null => {
  const value = claim(entity, property);
  return typeof value === "string" && value !== "" ? value : null;
};

async function wikidataFilm(web: Web, title: string, year: number | null): Promise<FilmFound | null> {
  const search = await web.json(withQuery(WIKIDATA, { action: "query", list: "search", format: "json", srlimit: 8, srsearch: `${title} haswbstatement:P4947` }));
  const ids = listOf(objectOf(search, "query"), "search").map((hit) => textOf(hit, "title")).filter((id): id is string => id !== null);
  if (ids.length === 0) return null;
  const entities = objectOf(
    await web.json(withQuery(WIKIDATA, { action: "wbgetentities", format: "json", ids: ids.join("|"), props: "labels|descriptions|claims|sitelinks", languages: "en|mul", sitefilter: "enwiki" })),
    "entities",
  );
  const found = ids.filter((id) => id in entities);
  if (found.length === 0) return null;
  // The year asked first, then an exact title, then Wikidata's own order.
  const rank = (id: string) => {
    const entity = entities[id];
    return [year === null || yearOf(entity) === year ? 0 : 1, (labelOf(entity) ?? "").toLocaleLowerCase() === title.toLocaleLowerCase() ? 0 : 1, ids.indexOf(id)];
  };
  const best = [...found].sort((a, b) => {
    const [x, y] = [rank(a), rank(b)];
    return x[0]! - y[0]! || x[1]! - y[1]! || x[2]! - y[2]!;
  })[0]!;
  const entity = entities[best];
  const directorIds = listOf(objectOf(entity, "claims"), "P57")
    .map((statement) => textOf(objectOf(objectOf(statement, "mainsnak"), "datavalue").value, "id"))
    .filter((id): id is string => id !== null);
  let directors: string[] = [];
  if (directorIds.length > 0) {
    const people = objectOf(await web.json(withQuery(WIKIDATA, { action: "wbgetentities", format: "json", ids: directorIds.join("|"), props: "labels", languages: "en|mul" })), "entities");
    directors = directorIds.map((id) => labelOf(people[id]) ?? id);
  }
  const article = textOf(objectOf(objectOf(entity, "sitelinks"), "enwiki"), "title");
  const runtime = numberOf(claim(entity, "P2047"), "amount");
  return {
    title: labelOf(entity) ?? title,
    year: yearOf(entity),
    directors,
    runtimeMinutes: runtime === null ? null : Math.round(runtime),
    poster: article ? await wikipediaPoster(web, article) : null,
    ids: { tmdb: plainClaim(entity, "P4947"), imdb: plainClaim(entity, "P345"), wikidata: best, letterboxd: plainClaim(entity, "P6127") },
    description: textOf(objectOf(objectOf(entity, "descriptions"), "en"), "value"),
    source: "wikidata",
  };
}

/** The lead image of an English Wikipedia article (a film's poster), at 500 pixels; null when it has none. */
async function wikipediaPoster(web: Web, article: string): Promise<string | null> {
  const pages = objectOf(objectOf(await web.json(withQuery(WIKIPEDIA, { action: "query", format: "json", titles: article, prop: "pageimages", piprop: "thumbnail|name", pithumbsize: 500, pilicense: "any" })), "query"), "pages");
  for (const page of Object.values(pages)) {
    const source = textOf(objectOf(page, "thumbnail"), "source");
    if (source) return source.split("?")[0]!;
  }
  return null;
}

async function tmdbFilm(web: Web, title: string, year: number | null, access: TmdbAccess): Promise<FilmFound | null> {
  // The token as a Bearer header where there is one, else the key in the query.
  const auth: { headers: Record<string, string>; key: string | undefined } = access.token
    ? { headers: { authorization: `Bearer ${access.token}` }, key: undefined }
    : { headers: {}, key: access.key ?? undefined };
  const hits = listOf(await web.json(withQuery(`${TMDB}/search/movie`, { api_key: auth.key, query: title, year: year ?? undefined }), auth.headers), "results");
  const id = numberOf(hits[0], "id");
  if (id === null) return null;
  const movie = await web.json(withQuery(`${TMDB}/movie/${id}`, { api_key: auth.key, append_to_response: "credits,external_ids" }), auth.headers);
  const released = textOf(movie, "release_date");
  const posterPath = textOf(movie, "poster_path");
  return {
    title: textOf(movie, "title") ?? title,
    year: released ? Number(released.slice(0, 4)) || null : null,
    directors: listOf(objectOf(movie, "credits"), "crew").filter((person) => textOf(person, "job") === "Director").map((person) => textOf(person, "name")).filter((name): name is string => name !== null),
    runtimeMinutes: numberOf(movie, "runtime") || null,
    poster: posterPath ? `https://image.tmdb.org/t/p/w500${posterPath}` : null,
    ids: { tmdb: String(id), imdb: textOf(objectOf(movie, "external_ids"), "imdb_id"), wikidata: textOf(objectOf(movie, "external_ids"), "wikidata_id"), letterboxd: null },
    description: null,
    source: "tmdb",
  };
}
