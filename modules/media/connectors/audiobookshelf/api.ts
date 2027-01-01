// Audiobookshelf's API, as the audiobookshelf connector asks it (read.ts): only reads, with the archive's own API key
// (made in Audiobookshelf's Settings > API Keys, for the owner's user), sent as a Bearer token and never in an address,
// a log or an error. What it asks, under the server's address with its path:
//
//   GET /api/me                              the key's user: its name, and its progress in each book (finished, and when)
//   GET /api/me/listening-sessions           every listen of that user's, a page at a time, the latest played first: the
//                                            book, when it began, and how long was listened
//   GET /api/libraries                       the server's libraries
//   GET /api/libraries/:id/items?minified=1  a library's books: title, authors, ASIN and length

/** One listen, as the API gives it (the fields read here). */
export interface ListeningSession {
  id: string;
  libraryItemId: string | null;
  /** book, or podcast. */
  mediaType: string;
  displayTitle: string | null;
  displayAuthor: string | null;
  /** How long was listened, seconds. */
  timeListening: number;
  /** When it began, ms. */
  startedAt: number;
}

/** The user's progress in one book, as the API gives it (the fields read here). */
export interface MediaProgress {
  libraryItemId: string | null;
  mediaItemType: string;
  isFinished: boolean;
  /** When it was finished, ms. */
  finishedAt: number | null;
}

/** The key's user, as the API gives it (the fields read here). */
export interface Me {
  username: string;
  mediaProgress: MediaProgress[];
}

/** A book of a library, as the API gives it (the fields read here). */
export interface LibraryItem {
  id: string;
  media: { duration?: number | null; numAudioFiles?: number; metadata: { title: string | null; authorName?: string | null; asin?: string | null } };
}

/** Audiobookshelf refused the key: one revoked, expired or mistyped. */
export class AudiobookshelfRefused extends Error {}

/** What to do about a key it refused, `how` being how it said so. */
export const refusedWords = (how: string): string =>
  `Audiobookshelf refused the archive's API key (${how}): make another in its Settings > API Keys and put it in .env.local as AUDIOBOOKSHELF_API_KEY`;

/** How many listens a page asks for. */
const PAGE = 500;

/** How long one request may take. */
const TIMEOUT_MS = 30_000;

/** The Audiobookshelf at `server` (its address with its path), asked with `key`. */
export function audiobookshelfApi(server: string, key: string) {
  async function get<T>(path: string, query: Record<string, string> = {}): Promise<T> {
    const url = `${server}/api${path}${Object.keys(query).length > 0 ? `?${new URLSearchParams(query)}` : ""}`;
    let response: Response;
    try {
      response = await fetch(url, { headers: { authorization: `Bearer ${key}`, accept: "application/json" }, signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch (error) {
      throw new Error(`Audiobookshelf did not answer: ${(error as Error).message}`);
    }
    if (response.status === 401 || response.status === 403) throw new AudiobookshelfRefused(refusedWords(String(response.status)));
    if (!response.ok) throw new Error(`Audiobookshelf answered HTTP ${response.status} for ${path}`);
    return (await response.json()) as T;
  }

  return {
    me: () => get<Me>("/me"),

    /** Every listen, each once (a page can shift by one while a listen is under way). */
    async sessions(): Promise<ListeningSession[]> {
      const seen = new Map<string, ListeningSession>();
      for (let page = 0; ; page++) {
        const answer = await get<{ sessions: ListeningSession[]; numPages: number }>("/me/listening-sessions", { itemsPerPage: String(PAGE), page: String(page) });
        for (const session of answer.sessions) if (!seen.has(session.id)) seen.set(session.id, session);
        if (answer.sessions.length === 0 || page + 1 >= answer.numPages) break;
      }
      return [...seen.values()];
    },

    /** Every audiobook of its book libraries (an item with no audio, an ebook, left out). */
    async audiobooks(): Promise<LibraryItem[]> {
      const { libraries } = await get<{ libraries: Array<{ id: string; mediaType: string }> }>("/libraries");
      const found: LibraryItem[] = [];
      for (const library of libraries) {
        if (library.mediaType !== "book") continue;
        found.push(...(await get<{ results: LibraryItem[] }>(`/libraries/${encodeURIComponent(library.id)}/items`, { minified: "1", limit: "0" })).results);
      }
      return found.filter((item) => item.media.numAudioFiles !== 0);
    },
  };
}

export type AudiobookshelfApi = ReturnType<typeof audiobookshelfApi>;
