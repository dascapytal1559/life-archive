// The jellyfin connector: the films the owner played on his Jellyfin server, each viewing a `film-watch` copy with the
// time it began (viewings.ts), so his films logged by hand or on Letterboxd take Jellyfin's time (the Films table's
// TIME_RANK, ../../server/tabs.ts) and a film he played and never logged is a viewing of its own. Its settings,
// data/connectors/jellyfin.json in the archive's folder (`npm run module -- media jellyfin <server> <user>` sets them):
//
//   {
//     "enabled": true,                       the server reads Jellyfin while it is on
//     "source": "http://<his server>:8096",  his Jellyfin server
//     "user": "<his Jellyfin user>",         whose plays: another user's are counted and left
//     "pollEveryHours": 0.25                 how often (every 15 minutes unless said)
//   }
//
// and its API key, never in the settings: JELLYFIN_API_KEY, in the server's environment or .env.local, made in
// Jellyfin's Dashboard > API Keys. Without it the connector waits, saying so once (logged-out), and looks for it again
// every few minutes, asking Jellyfin nothing; a key Jellyfin refuses is said once, and not offered again until it
// changes.
//
// A pass reads the whole activity log (it is small: about a thousand entries a half year), finds the film each play is
// of, works out the viewings, and writes each viewing's copy. A play's item is found by its id; one Jellyfin gave a new
// id since (a library rescan does) is found among its films by its title as the log's entry names it (" playing
// <title> on "), the longest that fits; one found neither way (an episode, a film since removed) is no film. The films
// his user has watched to the end, with when Jellyfin last saw each played, end a stretch whose stop was never logged;
// each such stop, once settled, is kept in the cursor (viewings.ts), since Jellyfin keeps only the latest play's time.
// Live, a pass when the server starts and every 15 minutes, writing only the copies that changed since the last pass, then a
// checkpoint (its cursor: the copies written and the stops kept), so a pass that found nothing new is a checkpoint alone;
// `npm run archive -- import jellyfin` is the same read by hand, writing every copy again (nothing changes for one already
// there), with its tallies, and `--dry-run` says what it would do. A read by hand is given no cursor, so no kept stop: it
// reads as a rebuilt archive would.

import { Clock, Duration, Effect } from "effect";
import { connectorError, whole, type Connector, type Emit } from "life-archive/sdk/connector.ts";
import { dayKey, envSetting, timeOfDay } from "life-archive/sdk/server.ts";
import type { FilmWatchEvent } from "../../events.ts";
import { jellyfinApi, JellyfinRefused, sameId, type ActivityEntry, type JellyfinApi, type JellyfinItem } from "./api.ts";
import { manifest } from "./manifest.ts";
import { instant, PLAY_STARTED, PLAY_STOPPED, STAND_IN_SETTLED_MS, viewingsOf, type Film, type StandIn } from "./viewings.ts";

/** The environment setting that holds the archive's Jellyfin API key. */
export const KEY_SETTING = "JELLYFIN_API_KEY";

/** How often the server reads Jellyfin, unless the settings say: its manifest's cadence. */
export const POLL_EVERY_HOURS = (manifest.cadence as { everyMs: number }).everyMs / 3_600_000;

/** How often, with no key, or one Jellyfin refused, it looks for another. */
export const KEY_LOOK_EVERY_MS = 10 * 60_000;

export const TALLIES = {
  /** Plays another Jellyfin user began, left out. */
  others: "jellyfin-plays-of-others",
  /** Sittings of a film that never added up to a viewing (a trailer, a film sampled and dropped). */
  tooShort: "jellyfin-sittings-too-short",
  /** Items played that Jellyfin knows neither by their id nor among its films by title: an episode, a film removed since. */
  unknown: "jellyfin-items-not-films",
} as const;

const NO_KEY = `no Jellyfin API key yet: make one in Jellyfin's Dashboard > API Keys and put it in .env.local as ${KEY_SETTING}`;
const NOT_SET_UP = "no Jellyfin server or user yet: npm run module -- media jellyfin <server> <user>";

const text = (value: unknown): string | null => (typeof value === "string" && value.trim() !== "" ? value.trim() : null);

/** How often to read, in ms, from the settings. */
export function pollEveryMs(config: Record<string, unknown>): number {
  const hours = typeof config.pollEveryHours === "number" && config.pollEveryHours > 0 ? config.pollEveryHours : POLL_EVERY_HOURS;
  return Math.round(hours * 3_600_000);
}

/** A Jellyfin item as a film, when it is one. */
function filmOfItem(item: JellyfinItem): Film | null {
  if (item.Type !== "Movie" || !text(item.Name)) return null;
  const tmdb = text(item.ProviderIds?.Tmdb ?? item.ProviderIds?.tmdb);
  return {
    key: tmdb ? `tmdb:${tmdb}` : `jellyfin:${sameId(item.Id)}`,
    title: item.Name.trim(),
    year: typeof item.ProductionYear === "number" && item.ProductionYear > 0 ? item.ProductionYear : null,
    tmdb,
    runtimeMinutes: typeof item.RunTimeTicks === "number" && item.RunTimeTicks > 0 ? Math.round(item.RunTimeTicks / 600_000_000) : null,
  };
}

/**
 * The film each play in `entries` is of (see the top of this file): its item by id, else one of `library`'s films by the
 * title the entry names; and how many items were found neither way.
 */
export function filmsOf(entries: readonly ActivityEntry[], items: readonly JellyfinItem[], library: readonly JellyfinItem[]): { filmOf: (entry: ActivityEntry) => Film | null; unknown: number } {
  const byId = new Map(items.map((item) => [sameId(item.Id), item]));
  const films = library.map(filmOfItem).filter((film): film is Film => film !== null).sort((a, b) => b.title.length - a.title.length);
  const unknown = new Set<string>();
  const cache = new Map<string, Film | null>();
  const filmOf = (entry: ActivityEntry): Film | null => {
    const id = sameId(entry.ItemId ?? "");
    const cacheKey = `${id}\u0000${entry.Name}`;
    if (cache.has(cacheKey)) return cache.get(cacheKey)!;
    const item = byId.get(id);
    const film = item ? filmOfItem(item) : (films.find((f) => entry.Name.includes(` playing ${f.title} on `)) ?? null);
    if (!item && film === null && id !== "") unknown.add(id);
    cache.set(cacheKey, film);
    return film;
  };
  // Every play resolved once, so `unknown` is whole before it is read.
  for (const entry of entries) if (entry.Type === PLAY_STARTED || entry.Type === PLAY_STOPPED) filmOf(entry);
  return { filmOf, unknown: unknown.size };
}

/**
 * One read of his Jellyfin at `now` (ms): his viewings, the tallies, and the stand-in stops to keep for the next read
 * (viewings.ts), given those `kept` by the last (none for a read by hand, which has no cursor).
 */
export async function readViewings(
  api: JellyfinApi,
  user: string,
  kept: readonly StandIn[] = [],
  now = Date.now(),
): Promise<{ events: FilmWatchEvent[]; tallies: Array<{ kind: "tally"; name: string; count: number }>; standIns: StandIn[] }> {
  const users = await api.users();
  const him = users.find((u) => u.Name === user) ?? users.find((u) => u.Name.toLowerCase() === user.toLowerCase());
  if (!him) throw new Error(`Jellyfin has no user named ${JSON.stringify(user)} (npm run module -- media jellyfin <server> <user>)`);
  const entries = await api.activity();
  const mine = entries.filter((entry) => (entry.Type === PLAY_STARTED || entry.Type === PLAY_STOPPED) && sameId(entry.UserId) === sameId(him.Id));
  const ids = [...new Set(mine.map((entry) => entry.ItemId).filter((id): id is string => typeof id === "string" && id !== ""))];
  const items = ids.length === 0 ? [] : await api.items(ids);
  const known = new Set(items.map((item) => sameId(item.Id)));
  // The library is asked only when a play names an item Jellyfin no longer has under that id.
  const library = ids.some((id) => !known.has(sameId(id))) ? await api.films() : [];
  const { filmOf, unknown } = filmsOf(mine, items, library);
  const finished = (await api.played(him.Id)).flatMap((item) => {
    const film = filmOfItem(item);
    return film && item.UserData?.LastPlayedDate ? [{ film, at: instant(item.UserData.LastPlayedDate) }] : [];
  });
  const { events, standIns, othersPlays, tooShort } = viewingsOf(entries, him.Id, filmOf, finished, { kept, settledBefore: now - STAND_IN_SETTLED_MS });
  const tallies = ([[TALLIES.others, othersPlays], [TALLIES.tooShort, tooShort], [TALLIES.unknown, unknown]] as const)
    .filter(([, count]) => count > 0)
    .map(([name, count]) => ({ kind: "tally" as const, name, count }));
  return { events, tallies, standIns };
}

/**
 * What the last batch wrote: each viewing's copy, by its id, as JSON, and the stand-in stops kept (viewings.ts). A
 * cursor from before the stops were kept has none; it is read as holding none.
 */
export interface Cursor {
  viewings: Record<string, string>;
  standIns?: StandIn[];
}

/** The stand-in stops a cursor holds (the cursor is whatever JSON the host stored; one without any, or an entry that is not one, holds none). */
export function standInsOf(cursor: unknown): StandIn[] {
  const held = (cursor as { standIns?: unknown } | null)?.standIns;
  if (!Array.isArray(held)) return [];
  return held.filter((one): one is StandIn => typeof one?.start === "number" && typeof one?.at === "number");
}

/** The copies that changed since `cursor`, and the next cursor, which keeps `standIns`. */
export function changesSince(events: readonly FilmWatchEvent[], cursor: Cursor | null, standIns: readonly StandIn[] = []): { events: FilmWatchEvent[]; cursor: Cursor } {
  const before = cursor?.viewings ?? {};
  const now = Object.fromEntries(events.map((event) => [event.id, JSON.stringify(event)]));
  return { events: events.filter((event) => before[event.id] !== now[event.id]), cursor: { viewings: now, standIns: [...standIns] } };
}

const write = (emit: Emit<FilmWatchEvent>, events: Parameters<Emit<FilmWatchEvent>>[0][]) =>
  whole(async () => {
    for (const event of events) await emit(event);
  });

/** The jellyfin connector, its API key from `keyOf` (the environment or .env.local, unless a test names another). */
export function jellyfinConnector(keyOf: () => string | undefined = () => envSetting(KEY_SETTING)): Connector<FilmWatchEvent> {
  const key = () => text(keyOf());
  return {
    manifest,

    history: ({ sources, config, emit }) =>
      whole(async () => {
        const server = text(sources[0]);
        const user = text(config.user);
        if (!server || !user) throw new Error(NOT_SET_UP);
        const apiKey = key();
        if (!apiKey) throw new Error(NO_KEY);
        const { events, tallies } = await readViewings(jellyfinApi(server, apiKey), user);
        for (const event of [...events, ...tallies]) await emit(event);
      }),

    sync: ({ sources, config, emit, cursor }) =>
      Effect.gen(function* () {
        const server = text(sources[0]);
        const user = text(config.user);
        const every = pollEveryMs(config);
        let last = (cursor as Cursor | null) ?? null;
        /** The key Jellyfin last refused, offered again only once it changes. */
        let refused: string | null = null;
        let said: string | null = null;
        const say = (state: "connected" | "logged-out" | "error", detail: string) =>
          `${state}: ${detail}` === said
            ? Effect.void
            : write(emit, [{ kind: "state", state, detail }]).pipe(Effect.andThen(Effect.sync(() => void (said = `${state}: ${detail}`))));
        if (!server || !user) {
          yield* say("logged-out", NOT_SET_UP);
          while (true) yield* Effect.sleep(Duration.hours(24));
        }
        while (true) {
          const apiKey = key();
          let wait = every;
          if (!apiKey) {
            yield* say("logged-out", NO_KEY);
            wait = KEY_LOOK_EVERY_MS;
          } else if (apiKey === refused) {
            wait = KEY_LOOK_EVERY_MS;
          } else {
            refused = null;
            const at = yield* Clock.currentTimeMillis;
            const pass = yield* Effect.result(Effect.tryPromise({ try: () => readViewings(jellyfinApi(server, apiKey), user, standInsOf(last), at), catch: (error) => error }));
            if (pass._tag === "Failure") {
              const error = pass.failure;
              if (error instanceof JellyfinRefused) {
                refused = apiKey;
                yield* say("logged-out", error.message);
                wait = KEY_LOOK_EVERY_MS;
              } else {
                yield* say("error", connectorError(error).message);
              }
            } else {
              const changes = changesSince(pass.success.events, last, pass.success.standIns);
              // A batch and its checkpoint, whole, so the cursor never runs ahead of what was applied; written every pass,
              // even empty, since the checkpoint is what tells the server the pass was good.
              yield* write(emit, [...changes.events, { kind: "checkpoint", cursor: changes.cursor }]);
              last = changes.cursor;
              const now = yield* Clock.currentTimeMillis;
              const viewings = pass.success.events.length;
              yield* say("connected", `last read ${dayKey(now)} ${timeOfDay(now)}, ${viewings} ${viewings === 1 ? "viewing" : "viewings"} of films`);
            }
          }
          yield* Effect.sleep(Duration.millis(wait));
        }
      }),
  };
}

export const jellyfin = jellyfinConnector();
