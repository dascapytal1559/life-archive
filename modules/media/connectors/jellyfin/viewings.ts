// Which of the owner's Jellyfin plays are viewings of a film, worked out from Jellyfin's activity log (api.ts) alone.
// Jellyfin keeps no history of how far a film was played (only its Playback Reporting plugin would, and it is not
// installed), but its activity log keeps, since the server was set up, every play's start and stop: who, which item,
// when. A film is played in bursts: a client starts a play again on every seek, on a change of audio or subtitles, and
// on resuming after a pause, and it reports stops late, or not at all when it is closed. So:
//
//   1. His plays alone (his user's id; another user's are counted and left), oldest first.
//   2. A stretch of a film is a start of it until the next start of anything (another film, an episode, the same film
//      again) or its own stop, whichever comes first: one screen plays one thing at a time. A film Jellyfin marks
//      watched to the end also stopped, at the latest, when Jellyfin last saw it played (`finished`, its user data's
//      LastPlayedDate): the stop a client that was closed never reported, a stand-in stop, which ends a stretch only
//      where no stop of the film's own is logged. A stretch with no end yet
//      (still playing) counts nothing until it ends; one longer than the film twice over and an hour (a client left
//      paused overnight) counts nothing, its end unknown, and reaches no further than its start; any other counts at most
//      the film's length.
//   3. A film's stretches with no more than STRETCH_GAP between them are one sitting.
//   4. A sitting that counts at least 60% of the film (MIN_SHARE; 45 minutes for a film whose length Jellyfin does not
//      know) is a viewing, at its first start. (On the owner's own history, of 28 November 2026, the sittings were
//      either under a fifth of their film or over 70% of it, but one at a half, a start dropped before the film was
//      watched again a week later: 60% leaves it.) Sittings too short alone are added together over a window of
//      SPLIT_WINDOW that slides on, dropping the earliest once a later one begins more than SPLIT_WINDOW after it (a
//      long film watched over two evenings, after a sample the evening before), and are a viewing once they count
//      enough, at the start of the earliest still in the window; what never counts enough is counted and left (a
//      trailer, a film sampled and dropped). A sitting that counts nothing begins no window.
//
// Each viewing is a `film-watch` copy keyed on the activity log's id of its first start, which a later read never
// changes (new entries only come after it). A viewing after another of the same film in his history is a rewatch.
//
// Reading the log again changes nothing, with one thing kept to make it so: a film has one LastPlayedDate, which moves
// on when the film is played again (as that play begins, just before the log has its start, so one later than a stretch
// can be long is no stop of that stretch's and never replaces the one kept), so a stand-in stop is kept once Jellyfin has
// not seen the film played for STAND_IN_SETTLED_MS (a film still playing is not at its stop yet): which stretch it ended
// (the activity log's id of that stretch's first start) and when. The connector holds them in its cursor (read.ts) and
// hands them back to every later read, where they stand in for the stop again, and never for one the log holds. A kept
// stop leaves with its start, should the log ever forget that. What cannot be got back is a stand-in stop that had
// moved on before it was kept (its film played again within STAND_IN_SETTLED_MS of the end, or before the connector
// kept any), and every one of an archive rebuilt with no cursor: a viewing that depended on one is then not read, and a
// later viewing of its film is not marked a rewatch. The copies already in the diary stay, since imports never delete.

import { dayKey, timeOfDay } from "life-archive/sdk/server.ts";
import type { FilmWatchEvent } from "../../events.ts";
import { sameId, type ActivityEntry } from "./api.ts";

/** A film, as a play of it is found (read.ts's filmsOf): its key (TMDB's id, else Jellyfin's), and what a copy says of it. */
export interface Film {
  key: string;
  title: string;
  year: number | null;
  tmdb: string | null;
  runtimeMinutes: number | null;
}

/** The activity log's kinds of entry that are plays. */
export const PLAY_STARTED = "VideoPlayback";
export const PLAY_STOPPED = "VideoPlaybackStopped";

/** At most this long between two stretches of a film, and they are one sitting. */
export const STRETCH_GAP_MS = 90 * 60_000;
/** Sittings too short alone are added together when they begin within this long of each other. */
export const SPLIT_WINDOW_MS = 36 * 3_600_000;
/** A viewing counts at least this share of the film (see the top of this file). */
export const MIN_SHARE = 0.6;
/** A viewing of a film whose length Jellyfin does not know counts at least this long. */
export const MIN_UNKNOWN_LENGTH_MS = 45 * 60_000;
/** A stand-in stop is kept once Jellyfin has not seen its film played for this long: until then the film may still be playing, its stop not yet where it is. */
export const STAND_IN_SETTLED_MS = 15 * 60_000;
/** A stretch longer than this counts nothing: its end is unknown. */
const stretchLimit = (film: Film) => (film.runtimeMinutes === null ? 5 * 3_600_000 : (2 * film.runtimeMinutes + 60) * 60_000);

/** A stand-in stop that was kept: the activity log's id of the first start of the stretch it ended, and when (ms). */
export interface StandIn {
  start: number;
  at: number;
}

/** What the plays came to: the viewings, and what was left. */
export interface Viewings {
  events: FilmWatchEvent[];
  /** The stand-in stops to keep: those kept before whose start the log still holds, and those found settled now. */
  standIns: StandIn[];
  /** How many plays another user began. */
  othersPlays: number;
  /** How many sittings of a film never counted enough to be a viewing. */
  tooShort: number;
}

interface Play {
  id: number;
  at: number;
  started: boolean;
  film: Film | null;
  /** A stop worked out from when Jellyfin last saw the film played, not one the log holds. */
  standIn?: true;
}

interface Stretch {
  start: Play;
  end: number;
  counts: number;
}

/** When an entry was, ms; an instant with no zone is UTC's, as Jellyfin keeps them. */
export const instant = (date: string) => Date.parse(/(Z|[+-]\d\d:\d\d)$/.test(date) ? date : `${date}Z`);

/** A stop no entry of the log is: after every entry of its moment. */
const UNLOGGED = Number.MAX_SAFE_INTEGER;

/**
 * His viewings of films in Jellyfin's activity log `entries`: `userId`, his Jellyfin user's id; `filmOf`, the film a
 * play's entry is of, or null for anything else (an episode, an item Jellyfin no longer knows); `finished`, the films
 * he watched to the end with when Jellyfin last saw each played; `keeping`, the stand-in stops kept by earlier reads
 * (`kept`) and the instant before which a stand-in stop is settled enough to keep (`settledBefore`; by default
 * none is kept and none held).
 */
export function viewingsOf(
  entries: readonly ActivityEntry[],
  userId: string,
  filmOf: (entry: ActivityEntry) => Film | null,
  finished: ReadonlyArray<{ film: Film; at: number }> = [],
  keeping: { kept: readonly StandIn[]; settledBefore: number } = { kept: [], settledBefore: -Infinity },
): Viewings {
  const his = sameId(userId);
  let othersPlays = 0;
  const plays: Play[] = [];
  for (const entry of entries) {
    if (entry.Type !== PLAY_STARTED && entry.Type !== PLAY_STOPPED) continue;
    if (sameId(entry.UserId) !== his) {
      if (entry.Type === PLAY_STARTED) othersPlays++;
      continue;
    }
    const at = instant(entry.Date);
    if (Number.isNaN(at)) continue;
    plays.push({ id: entry.Id, at, started: entry.Type === PLAY_STARTED, film: filmOf(entry) });
  }
  const inLog = new Set(plays.map((play) => play.id));
  for (const { film, at } of finished) if (!Number.isNaN(at)) plays.push({ id: UNLOGGED, at, started: false, film, standIn: true });
  plays.sort((a, b) => a.at - b.at || a.id - b.id);
  // The stand-in stops to keep, by the start of the stretch each ended: those kept before, while the log holds the start.
  const standIns = new Map<number, number>(keeping.kept.filter((kept) => inLog.has(kept.start)).map((kept) => [kept.start, kept.at]));

  // Each film's stretches, in order.
  const stretches = new Map<string, { film: Film; stretches: Stretch[] }>();
  plays.forEach((play, i) => {
    if (!play.started || play.film === null) return;
    const film = play.film;
    // Its end: the film's own stop, else the later of the stand-in stops (Jellyfin's, now, when within the stretch's limit,
    // and the one kept) that come before the next start of anything, else that start.
    let stop: number | undefined;
    let cut: number | undefined;
    let standIn = standIns.get(play.id);
    for (const later of plays.slice(i + 1)) {
      if (later.started) {
        cut = later.at;
        break;
      }
      if (later.film?.key !== film.key) continue;
      if (!later.standIn) {
        stop = later.at;
        break;
      }
      if (later.at - play.at <= stretchLimit(film)) standIn = Math.max(standIn ?? -Infinity, later.at);
    }
    const found = standIn !== undefined && (cut === undefined || standIn <= cut) ? standIn : undefined;
    const end = stop ?? found ?? cut;
    if (end === undefined) return;
    if (stop === undefined && found !== undefined && found <= keeping.settledBefore) standIns.set(play.id, found);
    const length = end - play.at;
    const unknown = length > stretchLimit(film);
    const counts = unknown ? 0 : Math.min(length, (film.runtimeMinutes ?? Infinity) * 60_000);
    const of = stretches.get(film.key) ?? { film, stretches: [] };
    of.stretches.push({ start: play, end: unknown ? play.at : end, counts });
    stretches.set(film.key, of);
  });

  const viewings: Array<{ film: Film; start: Play }> = [];
  let tooShort = 0;
  for (const { film, stretches: list } of stretches.values()) {
    const enough = film.runtimeMinutes === null ? MIN_UNKNOWN_LENGTH_MS : film.runtimeMinutes * 60_000 * MIN_SHARE;
    // Sittings: stretches no more than STRETCH_GAP apart.
    const sittings: Array<{ start: Play; counts: number }> = [];
    let lastEnd = -Infinity;
    for (const stretch of list) {
      const sitting = sittings.at(-1);
      if (sitting && stretch.start.at - lastEnd <= STRETCH_GAP_MS) sitting.counts += stretch.counts;
      else sittings.push({ start: stretch.start, counts: stretch.counts });
      lastEnd = Math.max(lastEnd, stretch.end);
    }
    // Viewings: a sitting that counts enough alone, else short ones added together within SPLIT_WINDOW.
    let pending: Array<{ start: Play; counts: number }> = [];
    for (const sitting of sittings) {
      while (pending.length > 0 && sitting.start.at - pending[0].start.at > SPLIT_WINDOW_MS) {
        pending.shift();
        tooShort++;
      }
      // Else a stretch of unknown end alone would date the viewing a later watch makes.
      if (sitting.counts === 0) {
        tooShort++;
        continue;
      }
      if (sitting.counts >= enough) {
        tooShort += pending.length;
        pending = [];
        viewings.push({ film, start: sitting.start });
        continue;
      }
      pending.push(sitting);
      if (pending.reduce((sum, short) => sum + short.counts, 0) >= enough) {
        viewings.push({ film, start: pending[0].start });
        pending = [];
      }
    }
    tooShort += pending.length;
  }

  viewings.sort((a, b) => a.start.at - b.start.at || a.start.id - b.start.id);
  const seen = new Set<string>();
  const events = viewings.map(({ film, start }): FilmWatchEvent => {
    const rewatch = seen.has(film.key);
    seen.add(film.key);
    return {
      kind: "film-watch",
      id: `jellyfin/${start.id}`,
      title: film.title,
      ...(film.year === null ? {} : { year: film.year }),
      ...(film.tmdb === null ? {} : { tmdb: film.tmdb }),
      day: dayKey(start.at),
      time: timeOfDay(start.at),
      rewatch,
    };
  });
  return { events, standIns: [...standIns].map(([start, at]) => ({ start, at })).sort((a, b) => a.start - b.start), othersPlays, tooShort };
}
