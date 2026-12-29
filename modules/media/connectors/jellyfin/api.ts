// Jellyfin's API, as the jellyfin connector asks it (read.ts): only reads, with the archive's own API key (made in
// Jellyfin's Dashboard > API Keys), sent in the Authorization header Jellyfin documents and never in an address, a log
// or an error. What it asks:
//
//   GET /Users                                  the server's users, to find his by name
//   GET /System/ActivityLog/Entries             the activity log, newest first, a page at a time: each play's start
//                                               (VideoPlayback) and stop (VideoPlaybackStopped), with the user, the
//                                               item and when
//   GET /Items?ids=...&Fields=ProviderIds       the items those plays name: a film's title, year, length and TMDB id
//   GET /Items?IncludeItemTypes=Movie&Recursive=true&Fields=ProviderIds
//                                               every film in its library, for a play whose item id Jellyfin gave
//                                               anew since (a rescan does), found again by its title (read.ts)
//   GET /Items?userId=...&IncludeItemTypes=Movie&Recursive=true&Filters=IsPlayed&Fields=ProviderIds
//                                               the films his user has watched to the end, with when Jellyfin last
//                                               saw each played (UserData.LastPlayedDate): the stop a client closed
//                                               without reporting (viewings.ts)

/** One entry of Jellyfin's activity log, as its API gives it (the fields read here). */
export interface ActivityEntry {
  Id: number;
  /** What it says happened, in the server's own words: "<user> is playing <item> on <device>". */
  Name: string;
  /** VideoPlayback (a play began), VideoPlaybackStopped (it stopped), SessionStarted and the rest. */
  Type: string;
  UserId: string;
  ItemId?: string | null;
  /** When, an ISO instant (2026-11-27T13:26:43.7091122Z). */
  Date: string;
}

/** An item of Jellyfin's library, as its API gives it (the fields read here). */
export interface JellyfinItem {
  Id: string;
  Name: string;
  /** Movie, Episode, BoxSet and the rest. */
  Type: string;
  ProductionYear?: number;
  /** Its length, in ticks of 100 ns. */
  RunTimeTicks?: number;
  ProviderIds?: Record<string, string>;
  /** A user's own data on it, when asked for a user: whether watched to the end, and when last played. */
  UserData?: { Played?: boolean; LastPlayedDate?: string | null };
}

/** Jellyfin refused the key (401 or 403): a key revoked, or mistyped. */
export class JellyfinRefused extends Error {}

/** How many entries of the activity log a page asks for. */
const PAGE = 1000;

/** How many items one request names, so the address stays short. */
const IDS_PER_REQUEST = 50;

/** How long one request may take. */
const TIMEOUT_MS = 30_000;

/** An id as Jellyfin writes it in one place or another (with dashes or not, upper or lower case), the same way. */
export const sameId = (id: string): string => id.replaceAll("-", "").toLowerCase();

/** The Jellyfin at `server`, asked with `key`. */
export function jellyfinApi(server: string, key: string) {
  const base = server.replace(/\/+$/, "");
  const authorization = `MediaBrowser Client="life-archive", Device="life-archive", DeviceId="life-archive-media", Version="1", Token="${key}"`;

  async function get<T>(path: string, query: Record<string, string> = {}): Promise<T> {
    const url = `${base}${path}${Object.keys(query).length > 0 ? `?${new URLSearchParams(query)}` : ""}`;
    let response: Response;
    try {
      response = await fetch(url, { headers: { authorization, accept: "application/json" }, signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch (error) {
      throw new Error(`Jellyfin did not answer at ${base}: ${(error as Error).message}`);
    }
    if (response.status === 401 || response.status === 403) {
      throw new JellyfinRefused(`Jellyfin refused the archive's API key (${response.status}): make another in its Dashboard > API Keys and put it in .env.local as JELLYFIN_API_KEY`);
    }
    if (!response.ok) throw new Error(`Jellyfin answered HTTP ${response.status} for ${path}`);
    return (await response.json()) as T;
  }

  return {
    users: () => get<Array<{ Id: string; Name: string }>>("/Users"),

    /** The whole activity log, each entry once (a page can shift by one while new entries arrive). */
    async activity(): Promise<ActivityEntry[]> {
      const seen = new Map<number, ActivityEntry>();
      // A page may hold fewer than asked (a server's own cap): the next starts where this one ended.
      for (let start = 0; ; ) {
        const page = await get<{ Items: ActivityEntry[]; TotalRecordCount: number }>("/System/ActivityLog/Entries", { startIndex: String(start), limit: String(PAGE) });
        for (const entry of page.Items) seen.set(entry.Id, entry);
        start += page.Items.length;
        if (page.Items.length === 0 || start >= page.TotalRecordCount) break;
      }
      return [...seen.values()];
    },

    /** The items of `ids` Jellyfin still has. */
    async items(ids: readonly string[]): Promise<JellyfinItem[]> {
      const found: JellyfinItem[] = [];
      for (let i = 0; i < ids.length; i += IDS_PER_REQUEST) {
        const page = await get<{ Items: JellyfinItem[] }>("/Items", { ids: ids.slice(i, i + IDS_PER_REQUEST).join(","), Fields: "ProviderIds" });
        found.push(...page.Items);
      }
      return found;
    },

    /** The films the user `userId` has watched to the end, each with its UserData. */
    async played(userId: string): Promise<JellyfinItem[]> {
      const page = await get<{ Items: JellyfinItem[] }>("/Items", { userId, IncludeItemTypes: "Movie", Recursive: "true", Filters: "IsPlayed", Fields: "ProviderIds" });
      return page.Items.filter((item) => item.Type === "Movie" && item.UserData?.Played === true);
    },

    /** Every film in its library (a box set left out). */
    async films(): Promise<JellyfinItem[]> {
      const page = await get<{ Items: JellyfinItem[] }>("/Items", { IncludeItemTypes: "Movie", Recursive: "true", Fields: "ProviderIds" });
      return page.Items.filter((item) => item.Type === "Movie");
    },
  };
}

export type JellyfinApi = ReturnType<typeof jellyfinApi>;
