// The audiobookshelf connector: the audiobooks the owner listened to on his Audiobookshelf server, each book a
// `book-read` copy and each listen a `book-sitting` at the time it began (listening.ts), with the books the server holds
// for the Listen links. Its server and his user are the media module's own settings (../../settings.ts:
// `npm run module -- media audiobookshelf <server> <user>` writes them and switches the connector on), its API key
// AUDIOBOOKSHELF_API_KEY, in the server's environment or .env.local, made in Audiobookshelf's Settings > API Keys for
// his user. Without a key the connector waits, saying so once (logged-out), and looks for it again every few minutes,
// asking Audiobookshelf nothing; a key it refuses is said once, and not offered again until it changes.
//
// Live, it listens before it asks: one connection is held to Audiobookshelf's socket (socket.ts), which says as his
// listening changes, and the record is read then (dueAt): at once on the first word of it, at most once a minute while
// more comes, and once more half a minute after the last. It is read at each connect too, for what happened while there
// was no connection, and every hour, for a listen the phone synced late, which Audiobookshelf says nothing of when the
// book has moved on since. A connection that drops is made again, waiting longer each time it fails.
//
// A read is of every listen, each told by its id: a late one sorts by when it was played, so the newest alone would
// miss it. What changed since the last is written, then a checkpoint, its cursor a mark of each copy written.
// `npm run archive -- import audiobookshelf` is the same read by hand, writing every copy again (nothing changes for
// one already there), and `--dry-run` says what it would do.

import { createHash } from "node:crypto";
import { Clock, Duration, Effect, Queue, Semaphore } from "effect";
import { connectorError, whole, type Connector, type Emit } from "life-archive/sdk/connector.ts";
import { dayKey, envSetting, timeOfDay } from "life-archive/sdk/server.ts";
import type { BookReadEvent, BookShelfEvent, BookSittingEvent } from "../../events.ts";
import { mediaSettings, type AudiobookshelfSettings } from "../../settings.ts";
import { audiobookshelfApi, AudiobookshelfRefused, refusedWords } from "./api.ts";
import { listeningOf, shelfOf } from "./listening.ts";
import { manifest } from "./manifest.ts";
import { holdSocket, SILENT_MS, type Said } from "./socket.ts";

/** The environment setting that holds the archive's Audiobookshelf API key. */
export const KEY_SETTING = "AUDIOBOOKSHELF_API_KEY";

/** How often, with no key, or one Audiobookshelf refused, it looks for another. */
export const KEY_LOOK_EVERY_MS = 10 * 60_000;

/** How often the record is read whatever the socket says. */
export const BACKUP_EVERY_MS = 60 * 60_000;

/** The least between two reads while his listening keeps changing. */
export const BUSY_EVERY_MS = 60_000;

/** How long after the last change it is read once more. */
export const SETTLED_MS = 30_000;

/** How long to wait before connecting again: the first time, and at most. */
export const RECONNECT_MS = { first: 2_000, most: 5 * 60_000 };

export const TALLIES = {
  /** Listens of under a minute: the app opened and closed. */
  tooShort: "audiobookshelf-listens-too-short",
  /** Listens of a podcast, or of nothing Audiobookshelf names. */
  podcasts: "audiobookshelf-listens-not-of-books",
} as const;

const NO_KEY = `no Audiobookshelf API key yet: make one in Audiobookshelf's Settings > API Keys and put it in .env.local as ${KEY_SETTING}`;
const NOT_SET_UP = "no Audiobookshelf server or user yet: npm run module -- media audiobookshelf <server> <user>";

/** What the connector writes, beside the envelope's. */
export type AudiobookshelfEvent = BookReadEvent | BookSittingEvent | BookShelfEvent;

const text = (value: unknown): string | null => (typeof value === "string" && value.trim() !== "" ? value.trim() : null);

/** One read of his listening: the server's shelf, his books and his sittings, in the order they are written, and the tallies. */
export async function readListening(where: AudiobookshelfSettings, key: string): Promise<{ events: AudiobookshelfEvent[]; books: number; sittings: number; tallies: Array<{ kind: "tally"; name: string; count: number }> }> {
  const api = audiobookshelfApi(where.server, key);
  const me = await api.me();
  if (me.username.toLowerCase() !== where.user.toLowerCase()) {
    throw new Error(`the API key is another Audiobookshelf user's, not ${JSON.stringify(where.user)}'s: make one for that user, or name the key's (npm run module -- media audiobookshelf <server> <user>)`);
  }
  const [sessions, items] = await Promise.all([api.sessions(), api.audiobooks()]);
  const shelf = shelfOf(items);
  const { books, sittings, tooShort, podcasts } = listeningOf(sessions, me.mediaProgress, shelf.books);
  const tallies = ([[TALLIES.tooShort, tooShort], [TALLIES.podcasts, podcasts]] as const).filter(([, count]) => count > 0).map(([name, count]) => ({ kind: "tally" as const, name, count }));
  return { events: [shelf, ...books, ...sittings], books: books.length, sittings: sittings.length, tallies };
}

/** What the last read wrote: a mark (a hash) of each copy, by its kind and id. */
export type Cursor = Record<string, string>;

const keyOf = (event: AudiobookshelfEvent): string => (event.kind === "book-shelf" ? event.kind : `${event.kind}/${event.id}`);
const markOf = (event: AudiobookshelfEvent): string => createHash("sha256").update(JSON.stringify(event)).digest("base64url").slice(0, 16);

/** The copies that changed since `cursor`, and the next cursor. */
export function changesSince(events: readonly AudiobookshelfEvent[], cursor: Cursor | null): { events: AudiobookshelfEvent[]; cursor: Cursor } {
  const now = Object.fromEntries(events.map((event) => [keyOf(event), markOf(event)]));
  return { events: events.filter((event) => cursor?.[keyOf(event)] !== now[keyOf(event)]), cursor: now };
}

/** When the record was last read, and for which reason: what the next read waits on. */
export interface Reading {
  /** The last read for a change, ms; null for none yet. */
  busyAt: number | null;
  /** The last change not yet followed by its settled read, ms; null for none. */
  changedAt: number | null;
  /** The last read of any kind, ms. */
  readAt: number;
}

/** When the record is next read (see the top of this file). */
export function dueAt({ busyAt, changedAt, readAt }: Reading): number {
  const backup = readAt + BACKUP_EVERY_MS;
  if (changedAt === null) return backup;
  return Math.min(backup, changedAt + SETTLED_MS, busyAt === null ? changedAt : Math.max(changedAt, busyAt + BUSY_EVERY_MS));
}

/** The audiobookshelf connector, its API key, its server and user, and its patience with a silent socket as given (a test's), else the settings'. */
export function audiobookshelfConnector({
  keyOf: given = () => envSetting(KEY_SETTING),
  where = () => mediaSettings().audiobookshelf,
  silentMs = SILENT_MS,
}: { keyOf?: () => string | undefined; where?: () => AudiobookshelfSettings | undefined; silentMs?: number } = {}): Connector<AudiobookshelfEvent> {
  const key = () => text(given());
  return {
    manifest,

    history: ({ emit }) =>
      whole(async () => {
        const server = where();
        if (!server) throw new Error(NOT_SET_UP);
        const apiKey = key();
        if (!apiKey) throw new Error(NO_KEY);
        const { events, tallies } = await readListening(server, apiKey);
        for (const event of [...events, ...tallies]) await emit(event);
      }),

    sync: ({ emit, cursor }) =>
      Effect.gen(function* () {
        // The connection and the reads both write; each says its piece whole.
        const writing = yield* Semaphore.make(1);
        const write = (events: () => Parameters<Emit<AudiobookshelfEvent>>[0][]) =>
          whole(async () => {
            for (const event of events()) await emit(event);
          }).pipe(writing.withPermits(1));
        let said: string | null = null;
        const say = (state: "connecting" | "connected" | "logged-out" | "error", detail: string) =>
          write(() => {
            if (said === `${state}: ${detail}`) return [];
            said = `${state}: ${detail}`;
            return [{ kind: "state", state, detail }];
          });
        const server = where();
        if (!server) {
          yield* say("logged-out", NOT_SET_UP);
          return yield* Effect.never;
        }

        let last = (cursor as Cursor | null) ?? null;
        /** Whether the socket is up; what the last read came to, or why it failed. */
        let connected = false;
        let read = "";
        /** One read: its changes and its checkpoint, whole, so the cursor never runs ahead of what was applied. */
        const pass = (apiKey: string) =>
          Effect.gen(function* () {
            const done = yield* Effect.result(Effect.tryPromise({ try: () => readListening(server, apiKey), catch: (error) => error }));
            if (done._tag === "Failure") return done.failure;
            const changes = changesSince(done.success.events, last);
            yield* write(() => [...changes.events, { kind: "checkpoint", cursor: changes.cursor }]);
            last = changes.cursor;
            const now = yield* Clock.currentTimeMillis;
            const { books, sittings } = done.success;
            read = `last read ${dayKey(now)} ${timeOfDay(now)}, ${books} ${books === 1 ? "book" : "books"} in ${sittings} ${sittings === 1 ? "sitting" : "sittings"}`;
            if (connected) yield* say("connected", read);
            return null;
          });

        /** Reads as they fall due, told of each connect and each change by `heard`, until the key is refused. */
        const reading = (apiKey: string, heard: Queue.Dequeue<Said>) =>
          Effect.gen(function* () {
            const state: Reading = { busyAt: null, changedAt: null, readAt: yield* Clock.currentTimeMillis };
            while (true) {
              const from = yield* Clock.currentTimeMillis;
              const next = yield* Queue.take(heard).pipe(Effect.timeoutOption(Duration.millis(Math.max(0, dueAt(state) - from))));
              const now = yield* Clock.currentTimeMillis;
              const connect = next._tag === "Some" && next.value === "connected";
              if (next._tag === "Some" && next.value === "listened") state.changedAt = now;
              if (!connect && dueAt(state) > now) continue;
              if (state.changedAt !== null) {
                state.busyAt = now;
                if (now >= state.changedAt + SETTLED_MS) state.changedAt = null;
              }
              const failed = yield* pass(apiKey);
              state.readAt = yield* Clock.currentTimeMillis;
              if (failed instanceof AudiobookshelfRefused) return failed.message;
              if (failed !== null) {
                // With no connection, the connection's own trouble is what is said, and the next connect reads again.
                if (!connected) continue;
                yield* say("error", connectorError(failed).message);
                state.busyAt = state.changedAt = state.readAt;
              }
            }
          });

        /** Holds the connection, making it again as it drops, until the key is refused. */
        const connecting = (apiKey: string, heard: Queue.Enqueue<Said>) =>
          Effect.gen(function* () {
            let wait = RECONNECT_MS.first;
            yield* say("connecting", "connecting to Audiobookshelf");
            while (true) {
              const from = yield* Clock.currentTimeMillis;
              const ended = yield* holdSocket(server.server, apiKey, (what) => {
                if (what === "connected") connected = true;
                Queue.offerUnsafe(heard, what);
              }, silentMs);
              const held = connected && (yield* Clock.currentTimeMillis) - from >= BUSY_EVERY_MS;
              connected = false;
              if (ended.refused) return refusedWords(ended.why);
              if (held) wait = RECONNECT_MS.first;
              yield* say("error", `${ended.why}; connecting again`);
              yield* Effect.sleep(Duration.millis(wait));
              wait = Math.min(wait * 2, RECONNECT_MS.most);
            }
          });

        /** The key Audiobookshelf last refused, offered again only once it changes. */
        let refused: string | null = null;
        while (true) {
          const apiKey = key();
          if (!apiKey) yield* say("logged-out", NO_KEY);
          else if (apiKey !== refused) {
            const heard = yield* Queue.unbounded<Said>();
            const why: string = yield* Effect.raceFirst(reading(apiKey, heard), connecting(apiKey, heard));
            refused = apiKey;
            yield* say("logged-out", why);
          }
          yield* Effect.sleep(Duration.millis(KEY_LOOK_EVERY_MS));
        }
      }),
  };
}

export const audiobookshelf = audiobookshelfConnector();
