// The letterboxd-rss connector: his Letterboxd diary, read back from his public profile's feed, the sanctioned way in
// with no sign-in (Letterboxd's API is by application only). Its settings, data/connectors/letterboxd-rss.json in the
// archive's folder:
//
//   {
//     "enabled": true,              the server reads the feed while it is on (`npm run module -- media letterboxd <username>` sets both)
//     "username": "his-username",   whose profile; the profile must be public
//     "pollEveryHours": 3           how often (3 unless said)
//   }
//
// and one only the tests set, `source`, the feed to read (a made-up one). With no username it waits, saying so; a pass
// writes each diary entry in the feed (../../server/letterboxd.ts's feedEntries) and a checkpoint, and an entry seen
// before changes nothing.

import { Duration, Effect } from "effect";
import { connectorError, whole, type Connector, type Emit } from "life-archive/sdk/connector.ts";
import type { FilmWatchEvent } from "../../events.ts";
import { feedEntries } from "../../server/letterboxd.ts";
import { manifest } from "./manifest.ts";

/** How often the server looks, unless the settings say. */
export const POLL_EVERY_HOURS = (manifest.cadence as { everyMs: number }).everyMs / 3_600_000;

/** How often it looks for a username again while it has none (the settings are read as it starts). */
const WAIT_FOR_USERNAME_MS = 3_600_000;

/** A profile's username, as Letterboxd allows one. */
export const USERNAME = /^[A-Za-z0-9_]{1,40}$/;

const NO_USERNAME = "no Letterboxd username yet: npm run module -- media letterboxd <username> (his profile must be public)";

/** The feed to read for `config`, or null with no username. */
export function feedOf(config: Record<string, unknown>): string | null {
  if (typeof config.source === "string" && config.source !== "") return config.source;
  const username = typeof config.username === "string" ? config.username.trim() : "";
  return USERNAME.test(username) ? `https://letterboxd.com/${username}/rss/` : null;
}

const pollEveryMs = (config: Record<string, unknown>) =>
  Math.round((typeof config.pollEveryHours === "number" && config.pollEveryHours > 0 ? config.pollEveryHours : POLL_EVERY_HOURS) * 3_600_000);

/** The feed's text; throws why it could not be read, never more than the host and status. */
async function readFeed(url: string): Promise<string> {
  let response: Response;
  try {
    response = await fetch(url, { headers: { "user-agent": "life-archive-media/1 (a personal archive's diary read-back)" }, signal: AbortSignal.timeout(30_000) });
  } catch (error) {
    throw new Error(`Letterboxd did not answer: ${(error as Error).message}`);
  }
  if (response.status === 404) throw new Error("Letterboxd has no public profile of that username (is it public, and spelt right?)");
  if (!response.ok) throw new Error(`Letterboxd answered HTTP ${response.status}`);
  return response.text();
}

const write = (emit: Emit<FilmWatchEvent>, events: Parameters<Emit<FilmWatchEvent>>[0][]) =>
  whole(async () => {
    for (const event of events) await emit(event);
  });

export const letterboxdRss: Connector<FilmWatchEvent> = {
  manifest,

  history: ({ config, emit }) =>
    whole(async () => {
      const feed = feedOf(config);
      if (!feed) throw new Error(NO_USERNAME);
      for (const event of feedEntries(await readFeed(feed))) await emit(event);
    }),

  sync: ({ config, emit }) =>
    Effect.gen(function* () {
      const feed = feedOf(config);
      if (!feed) {
        yield* write(emit, [{ kind: "state", state: "logged-out", detail: NO_USERNAME }]);
        while (true) yield* Effect.sleep(Duration.millis(WAIT_FOR_USERNAME_MS));
      }
      const every = pollEveryMs(config);
      while (true) {
        const pass = yield* Effect.result(Effect.tryPromise({ try: () => readFeed(feed), catch: connectorError }));
        if (pass._tag === "Failure") {
          yield* write(emit, [{ kind: "state", state: "error", detail: pass.failure.message }]);
        } else {
          const entries = feedEntries(pass.success);
          // A batch and its checkpoint, whole, so nothing is half applied.
          yield* write(emit, [...entries, { kind: "checkpoint", cursor: { entries: entries.length } }]);
          yield* write(emit, [{ kind: "state", state: "connected", detail: `${entries.length} diary ${entries.length === 1 ? "entry" : "entries"} in the feed` }]);
        }
        yield* Effect.sleep(Duration.millis(every));
      }
    }),
};
