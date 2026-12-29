// A made-up Jellyfin for the jellyfin connector's tests (../connectors/jellyfin.test.ts), never a real one: its users,
// its activity log (newest first, a page at a time, as Jellyfin gives it) and its items, on 127.0.0.1, answering only
// a request that carries its key in the Authorization header, and recording what it was asked.
//
//   play / stop      an activity log entry of a play beginning or stopping, at a local time (wallClock)
//   signIn           an entry that is no play
//   madeUpFilm       a film of its library
//   fakeJellyfin     the server

import { once } from "node:events";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { wallClock } from "life-archive/sdk/server.ts";
import type { ActivityEntry, JellyfinItem } from "../connectors/jellyfin/api.ts";
import { PLAY_STARTED, PLAY_STOPPED } from "../connectors/jellyfin/viewings.ts";

/** The made-up users: the owner's, and another's whose plays are left out. */
export const OWNER = { Id: "0a1b2c3d4e5f60718293a4b5c6d7e8f9", Name: "Riley" };
export const OTHER = { Id: "f9e8d7c6b5a40392817f6e5d4c3b2a10", Name: "Quinn" };

/** A film of the library: its id, title, year, length in minutes and TMDB id. */
export function madeUpFilm(id: string, title: string, year: number, minutes: number, tmdb?: string): JellyfinItem {
  return { Id: id, Name: title, Type: "Movie", ProductionYear: year, RunTimeTicks: minutes * 600_000_000, ProviderIds: tmdb ? { Tmdb: tmdb } : {} };
}

/** An episode, which is no film. */
export function madeUpEpisode(id: string, title: string): JellyfinItem {
  return { Id: id, Name: title, Type: "Episode", RunTimeTicks: 30 * 600_000_000 };
}

let nextId = 1;

/** The entry of a play of `item` beginning (or, with `stopped`, stopping) at `day` `time` local, by `user`. */
function entry(item: JellyfinItem, day: string, time: string, stopped: boolean, user = OWNER, name = item.Name): ActivityEntry {
  const date = new Date(wallClock(day, time)).toISOString().replace(/\.(\d{3})Z$/, ".$14567Z");
  return {
    Id: nextId++,
    Name: stopped ? `${user.Name} has finished playing ${name} on Living room TV` : `${user.Name} is playing ${name} on Living room TV`,
    Type: stopped ? PLAY_STOPPED : PLAY_STARTED,
    UserId: user.Id,
    ItemId: item.Id.replaceAll("-", "").toLowerCase(),
    Date: date,
  };
}

export const play = (item: JellyfinItem, day: string, time: string, user = OWNER, name?: string) => entry(item, day, time, false, user, name);
export const stop = (item: JellyfinItem, day: string, time: string, user = OWNER, name?: string) => entry(item, day, time, true, user, name);

/** Something else the activity log holds, which is no play. */
export function signIn(day: string, time: string): ActivityEntry {
  return { Id: nextId++, Name: `${OWNER.Name} has connected`, Type: "SessionStarted", UserId: OWNER.Id, Date: new Date(wallClock(day, time)).toISOString() };
}

interface Asked {
  path: string;
  authorized: boolean;
}

/**
 * A made-up Jellyfin with `key`, its `users`, activity log `entries` (oldest first, as made; it answers newest first),
 * the `items` it still has (by id) and its library's films (every Movie of `items`), a page of the log at most `page`.
 */
export async function fakeJellyfin(options: {
  key: string;
  entries: ActivityEntry[];
  items: JellyfinItem[];
  users?: Array<{ Id: string; Name: string }>;
  page?: number;
  /** The films the owner watched to the end, each with when it was last played (an ISO instant). */
  played?: Array<{ item: JellyfinItem; lastPlayed: string }>;
}): Promise<{
  url: string;
  asked: Asked[];
  state: { key: string; entries: ActivityEntry[] };
  close: () => Promise<void>;
}> {
  const asked: Asked[] = [];
  const state = { key: options.key, entries: options.entries };
  const users = options.users ?? [OWNER, OTHER];
  const server: Server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    const authorized = req.headers.authorization === `MediaBrowser Client="life-archive", Device="life-archive", DeviceId="life-archive-media", Version="1", Token="${state.key}"`;
    asked.push({ path: `${url.pathname}${url.search}`, authorized });
    const answer = (status: number, body: unknown) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(body));
    };
    if (!authorized) return answer(401, {});
    const query = url.searchParams;
    if (url.pathname === "/Users") return answer(200, users);
    if (url.pathname === "/System/ActivityLog/Entries") {
      const newestFirst = [...state.entries].reverse();
      const start = Number(query.get("startIndex") ?? 0);
      const limit = Math.min(Number(query.get("limit") ?? 100), options.page ?? Infinity);
      return answer(200, { Items: newestFirst.slice(start, start + limit), TotalRecordCount: newestFirst.length, StartIndex: start });
    }
    if (url.pathname === "/Items" && query.has("ids")) {
      const ids = new Set(query.get("ids")!.split(",").map((id) => id.replaceAll("-", "").toLowerCase()));
      return answer(200, { Items: options.items.filter((item) => ids.has(item.Id.replaceAll("-", "").toLowerCase())), TotalRecordCount: 0 });
    }
    if (url.pathname === "/Items" && query.get("Filters") === "IsPlayed") {
      if (query.get("userId") !== OWNER.Id) return answer(200, { Items: [], TotalRecordCount: 0 });
      return answer(200, { Items: (options.played ?? []).map(({ item, lastPlayed }) => ({ ...item, UserData: { Played: true, LastPlayedDate: lastPlayed } })), TotalRecordCount: 0 });
    }
    if (url.pathname === "/Items" && query.get("IncludeItemTypes") === "Movie") {
      // As Jellyfin does, box sets come along.
      return answer(200, { Items: [...options.items.filter((item) => item.Type === "Movie"), { Id: "b0c5e7000000000000000000000000aa", Name: "A made-up collection", Type: "BoxSet" }], TotalRecordCount: 0 });
    }
    return answer(404, {});
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    asked,
    state,
    close: () => new Promise((resolve) => server.close(() => resolve())),
  };
}
