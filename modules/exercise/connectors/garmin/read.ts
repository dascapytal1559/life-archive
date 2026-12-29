// The garmin connector: the captain's activities from Garmin Connect, through the Personal API with his own key
// (api.ts, secrets.ts), for the module's index (server/workoutIndex.ts).
//
// A pass searches his activities (all of them the first time; then from a week before the newest kept, so one synced
// late is still found) and keeps a copy of each it has not kept yet, written once and never changed, in the folder of
// the day it started (its local day, as Garmin gives it):
//   platform-exports/garmin/<YYYY-MM-DD>/<activity id>.json   the activity as Garmin's search gave it (its summary)
//   platform-exports/garmin/<YYYY-MM-DD>/<activity id>.fit    its original FIT file, out of the zip Garmin sends it in,
//                                                             byte for byte (tried again each pass until Garmin has one)
// A FIT file is kept only when it reads whole (its checksums right), so a download cut short is never kept. The copies
// are content: the route says where he went, the samples his heart rate. The index gets one `workout` event of each
// copy (activity.ts's workoutEvent), keyed on Garmin's activity id, holding only what the copy holds and where, never a
// heart rate or a coordinate. A copy this connector cannot read is never guessed at: it is counted
// (tally garmin-copies-not-read) and left.
//
// Live, in the server (under the live connectors' lock): a pass when it starts and every hour (its settings'
// pollEveryHours), each ending in a checkpoint (the cursor: each copy's id and its files' bytes) with only the events
// that changed; a pass that found nothing new is a checkpoint alone. With no key in the Keychain it says "not connected
// yet" (logged-out) and looks each minute; Garmin refusing the key (401: expired or deleted) is "reconnect needed", and
// it asks Garmin nothing more until the Keychain holds another key. `npm run archive -- import garmin` is the same pass
// by hand, writing every copy's event again (nothing changes for one already there).
//
// A workout the captain deleted (the Fitness page's Delete) is never kept again: neither by its id nor, when another
// source's copy was deleted, as the same activity by its summary's times (tally workouts-deleted).

import { mkdir, readdir, readFile, stat } from "node:fs/promises";
import { dirname, join } from "node:path";
import { Clock, Duration, Effect } from "effect";
import { connectorError, whole, type Connector, type ConnectorError, type Emit } from "life-archive/sdk/connector.ts";
import { dayKey, timeOfDay, writeOnce } from "life-archive/sdk/server.ts";
import type { WorkoutEvent } from "../../events.ts";
import { DELETED_TALLY, deletedIn, isDeleted, type DeletedWorkout } from "../../server/deletedWorkouts.ts";
import { readActivity, workoutEvent, type GarminSummary } from "./activity.ts";
import { fitOfOriginal, PAGE, PERSONAL_API, personalApi, type GarminError, type PersonalApi } from "./api.ts";
import { manifest } from "./manifest.ts";
import { keychainSecrets, type GarminSecrets } from "./secrets.ts";
import { pollEveryMs } from "./settings.ts";

/** Where the copies are, in the media folder (the archive's platform-exports/). */
export const COPIES = "garmin";

/** How often, while the Keychain holds no key Garmin takes, it looks for a new one. */
export const KEY_LOOK_EVERY_MS = 60_000;
/** How long after a pass that failed (Garmin unreachable, its rate limit) it tries again, at most. */
export const RETRY_EVERY_MS = 15 * 60_000;
/** How far before the newest kept activity a pass searches again, for one synced to Garmin late. */
export const OVERLAP_DAYS = 7;
/** The most pages one pass reads (100 activities each), so a search that never ends cannot keep a pass going. */
const MAX_PAGES = 200;

export const TALLIES = {
  /** An activity Garmin has no FIT file for (yet, or ever: one entered by hand). */
  noFit: "garmin-fit-missing",
  /** A FIT file Garmin sent that does not read whole: not kept, tried again next pass. */
  badFit: "garmin-fit-not-read",
  /** An original holding more than one FIT file: the largest kept. */
  extraFits: "garmin-fits-left-in-zip",
  /** An activity the search gave with no day it started on: not kept. */
  undated: "garmin-activities-undated",
  /** A copy that is not an activity this connector can read. */
  unread: "garmin-copies-not-read",
  /** An activity the captain deleted, neither fetched nor kept. */
  deleted: DELETED_TALLY,
} as const;

/** What the last batch wrote: each copy's id, as `<summary bytes> <FIT bytes, 0 without>`. */
export interface Cursor {
  copies: Record<string, string>;
}

/** The garmin connector's origin in the index: its platform's. */
const ORIGIN = manifest.platform;

/** What a pass fetched: how many new copies and FIT files, and the tallies. */
interface Fetched {
  copied: number;
  fits: number;
  tallies: Partial<Record<keyof typeof TALLIES, number>>;
}

/** No key yet, or one Garmin refused: why, for the connector's state. */
class NotConnected extends Error {}

/** The day folder an activity's copy goes in: its local start day, else its UTC one; null when it has neither. */
export function dayOf(summary: GarminSummary): string | null {
  const day = (summary.startTimeLocal ?? summary.startTimeGMT ?? "").slice(0, 10);
  return /^\d{4}-\d\d-\d\d$/.test(day) ? day : null;
}

/** Every copy kept under `root` (platform-exports/garmin/), by its activity id: its day's folder. */
async function keptCopies(root: string): Promise<Map<string, string>> {
  const kept = new Map<string, string>();
  for (const day of (await readdir(root).catch(() => [] as string[])).filter((d) => /^\d{4}-\d\d-\d\d$/.test(d)).sort()) {
    for (const name of await readdir(join(root, day)).catch(() => [] as string[])) {
      if (/^\d+\.json$/.test(name)) kept.set(name.slice(0, -".json".length), join(root, day));
    }
  }
  return kept;
}

const exists = (file: string) => stat(file).then(() => true, () => false);

/**
 * Keeps a copy of each activity Garmin's search finds that the archive has no copy of yet (and each FIT file it lacks),
 * but none of a workout the captain deleted (`deleted`, the tombstones).
 */
export const fetchNew = (api: PersonalApi, root: string, deleted: readonly DeletedWorkout[] = []): Effect.Effect<Fetched, GarminError | ConnectorError> =>
  Effect.gen(function* () {
    const fetched: Fetched = { copied: 0, fits: 0, tallies: {} };
    const count = (tally: keyof typeof TALLIES) => void (fetched.tallies[tally] = (fetched.tallies[tally] ?? 0) + 1);
    const kept = yield* whole(() => keptCopies(root));
    // The media folder's hidden .incoming (root is its garmin/), which nothing walks or backs up.
    const incoming = join(dirname(root), ".incoming");
    const newest = [...kept.values()].map((dir) => dir.slice(-10)).sort().at(-1);
    const startDate = newest ? dayKey(Date.parse(`${newest}T12:00:00Z`) - OVERLAP_DAYS * 86_400_000) : undefined;
    for (let page = 0; page < MAX_PAGES; page++) {
      const found = yield* api.search({ start: page * PAGE, startDate });
      for (const summary of found) {
        const id = String(summary.activityId);
        if (deleted.some((gone) => gone.origin === ORIGIN && gone.id === id)) {
          count("deleted");
          continue;
        }
        const day = kept.has(id) ? kept.get(id)!.slice(-10) : dayOf(summary);
        if (!day) {
          count("undated");
          continue;
        }
        const dir = join(root, day);
        const json = join(dir, `${id}.json`);
        const fit = join(dir, `${id}.fit`);
        if (!kept.has(id) && deletedActivity(summary, deleted)) {
          count("deleted");
          continue;
        }
        if (!(yield* whole(() => exists(fit)))) {
          const original = yield* api.original(summary.activityId);
          const held = original === null ? null : yield* whole(() => fitOfOriginal(original, incoming));
          if (held === null) count("noFit");
          else if (!readsWhole(held.fit)) count("badFit");
          else {
            if (held.entries > 1) count("extraFits");
            yield* whole(() => mkdir(dir, { recursive: true }));
            if (yield* whole(() => writeOnce(fit, held.fit))) fetched.fits++;
          }
        }
        if (!kept.has(id)) {
          yield* whole(() => mkdir(dir, { recursive: true }));
          if (yield* whole(() => writeOnce(json, Buffer.from(JSON.stringify(summary))))) fetched.copied++;
          kept.set(id, dir);
        }
      }
      if (found.length < PAGE) break;
    }
    return fetched;
  });

/** Whether a FIT file reads whole, as an activity. */
function readsWhole(fit: Buffer): boolean {
  try {
    readActivity(fit);
    return true;
  } catch {
    return false;
  }
}

/** Whether a summary is the same activity as a deleted workout's; false when it cannot be read as one. */
function deletedActivity(summary: GarminSummary, deleted: readonly DeletedWorkout[]): boolean {
  if (deleted.length === 0) return false;
  try {
    const event = workoutEvent(summary, null, { file: "/", bytes: 0 });
    return isDeleted(deleted, { origin: ORIGIN, id: event.id, family: event.family, at: event.at, endAt: event.endAt });
  } catch {
    return false;
  }
}

/** A copy's stamp in the cursor: its summary's bytes and its FIT file's (0 without). */
const stampOf = (jsonBytes: number, fitBytes: number) => `${jsonBytes} ${fitBytes}`;

/**
 * Every copy under `root` as its event, oldest first (none of a deleted workout), how many could not be read, and every
 * copy's stamp; with `cursor`, only the copies whose stamp differs from it are read into events (the rest are as they were).
 */
export const copiedEvents = (
  root: string,
  deleted: readonly DeletedWorkout[] = [],
  cursor: Cursor | null = null,
): Effect.Effect<{ events: WorkoutEvent[]; unread: number; stamps: Record<string, string> }, ConnectorError> =>
  whole(async () => {
    const events: WorkoutEvent[] = [];
    const stamps: Record<string, string> = {};
    let unread = 0;
    for (const [id, dir] of await keptCopies(root)) {
      const file = join(dir, `${id}.json`);
      const fit = join(dir, `${id}.fit`);
      try {
        const bytes = await readFile(file);
        const fitBytes = await readFile(fit).catch(() => null);
        const stamp = stampOf(bytes.length, fitBytes?.length ?? 0);
        stamps[id] = stamp;
        if (cursor?.copies[id] === stamp) continue;
        const summary = JSON.parse(bytes.toString("utf8")) as GarminSummary;
        if (String(summary.activityId) !== id) throw new Error("not the activity its name says");
        const event = workoutEvent(summary, fitBytes ? readActivity(fitBytes) : null, { file, ...(fitBytes ? { fit } : {}), bytes: bytes.length });
        if (!isDeleted(deleted, { origin: ORIGIN, id: event.id, family: event.family, at: event.at, endAt: event.endAt })) events.push(event);
      } catch {
        delete stamps[id];
        unread++;
      }
    }
    return { events: events.sort((a, b) => a.at - b.at || a.id.localeCompare(b.id)), unread, stamps };
  });

/** The tallies of a pass, as events. */
const tallyEvents = (fetched: Fetched, unread: number) =>
  [...Object.entries(fetched.tallies), ["unread", unread] as const]
    .filter(([, n]) => (n as number) > 0)
    .map(([key, n]) => ({ kind: "tally" as const, name: TALLIES[key as keyof typeof TALLIES], count: n as number }));

/** The key, or NotConnected; a key the Keychain cannot give is the connector's error. */
const keyOf = (secrets: GarminSecrets): Effect.Effect<string, ConnectorError | NotConnected> =>
  secrets.key.pipe(
    Effect.mapError((error) => connectorError(new Error(error.message))),
    Effect.flatMap((key) => (key ? Effect.succeed(key) : Effect.fail(new NotConnected("not connected yet: run npm run module -- exercise garmin setup")))),
  );

const RECONNECT = "reconnect needed: Garmin refused the Personal API key (401), which may have expired; make another and run npm run module -- exercise garmin setup";

/** The garmin connector, its key from `secretsOf` (the Keychain, unless a test names another). */
export function garminConnector(secretsOf: (config: Record<string, unknown>) => GarminSecrets = (config) => keychainSecrets(config.keychain as string | undefined)): Connector<WorkoutEvent> {
  return {
    manifest,

    history: ({ sources, config, mediaDir, emit }) =>
      Effect.gen(function* () {
        const root = join(mediaDir, COPIES);
        const key = yield* keyOf(secretsOf(config)).pipe(Effect.mapError((error) => connectorError(error)));
        const deleted = deletedIn(config);
        const fetched = yield* fetchNew(personalApi(sources[0] ?? PERSONAL_API, key), root, deleted).pipe(
          Effect.mapError((error) => (error._tag === "GarminKeyRefused" ? connectorError(new Error(RECONNECT)) : connectorError(error))),
        );
        const { events, unread } = yield* copiedEvents(root, deleted);
        yield* write(emit, [...events, ...tallyEvents(fetched, unread)]);
      }),

    sync: ({ sources, config, mediaDir, emit, cursor }) =>
      Effect.gen(function* () {
        const root = join(mediaDir, COPIES);
        const secrets = secretsOf(config);
        const every = pollEveryMs(config);
        const deleted = deletedIn(config);
        let last = (cursor as Cursor | null) ?? null;
        /** The key Garmin last refused, asked with nothing more until the Keychain holds another. */
        let refused: string | null = null;
        /** The API for the key in hand, kept so its access token lasts the day it is good for. */
        const using: { key: string | null; api: PersonalApi | null } = { key: null, api: null };
        let said: string | null = null;
        const say = (state: "connected" | "logged-out" | "error", detail: string) =>
          `${state}: ${detail}` === said
            ? Effect.void
            : whole(() => emit({ kind: "state", state, detail })).pipe(Effect.andThen(Effect.sync(() => void (said = `${state}: ${detail}`))));
        while (true) {
          const key = yield* Effect.result(keyOf(secrets));
          let wait = every;
          if (key._tag === "Failure") {
            const error = key.failure;
            yield* error instanceof NotConnected ? say("logged-out", error.message) : say("error", error.message);
            wait = KEY_LOOK_EVERY_MS;
          } else if (key.success === refused) {
            wait = KEY_LOOK_EVERY_MS;
          } else {
            refused = null;
            if (using.key !== key.success || !using.api) Object.assign(using, { key: key.success, api: personalApi(sources[0] ?? PERSONAL_API, key.success) });
            const api = using.api!;
            const pass = yield* Effect.result(
              Effect.gen(function* () {
                const fetched = yield* fetchNew(api, root, deleted);
                const copied = yield* copiedEvents(root, deleted, last);
                return { fetched, ...copied };
              }),
            );
            if (pass._tag === "Failure") {
              const error = pass.failure;
              if (error._tag === "GarminKeyRefused") {
                refused = key.success;
                yield* say("logged-out", RECONNECT);
                wait = KEY_LOOK_EVERY_MS;
              } else {
                yield* say("error", error.message);
                wait = Math.min(every, RETRY_EVERY_MS);
              }
            } else {
              const { fetched, events, unread, stamps } = pass.success;
              const next: Cursor = { copies: stamps };
              // A batch and its checkpoint, whole, so the cursor never runs ahead of what was applied.
              yield* write(emit, [...events, ...tallyEvents(fetched, unread), { kind: "checkpoint", cursor: next }]);
              last = next;
              const now = yield* Clock.currentTimeMillis;
              const kept = Object.keys(stamps).length;
              yield* say("connected", `last fetch ${dayKey(now)} ${timeOfDay(now)}, ${kept} ${kept === 1 ? "activity" : "activities"} kept`);
            }
          }
          yield* Effect.sleep(Duration.millis(wait));
        }
      }),
  };
}

const write = (emit: Emit<WorkoutEvent>, events: Parameters<Emit<WorkoutEvent>>[0][]) =>
  whole(async () => {
    for (const event of events) await emit(event);
  });

export const garmin = garminConnector();
