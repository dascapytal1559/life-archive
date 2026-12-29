// The day reconcile's routes (wire.ts's RECONCILE_API), for the archive's own pages alone (fromOwnPage): the days it
// ran and the days with a conflict still open, and whether the nightly job is on, what it did on a day (each event it
// filed or joined with its sources, and the conflicts that wait for his answer), the sources of one event (its drawer),
// and his answers (a photo taken out of an event; a conflict settled, settle.ts). The events and their sources are open
// facts of his days; a photo is named by its id in Photos, its small picture fetched at the photos module's own address,
// which keeps each look in the trail.
//
// And from this Mac alone, never a page (fromThisMac), the module's commands (cli.ts): a run over a day now, once his
// photos are loaded (at most PHOTOS_WAIT_MS, as a nightly run waits; POST run, answering its counts), or what it would do with nothing done (POST run with dryRun, dryRun.ts, answering its plan), or
// a run of its plans alone (POST run with plans, run.ts's runPlansDay);
// the photos gone from his library taken out of their events now (POST gone); the nightly job switched (POST nightly).

import type { IncomingMessage } from "node:http";
import { Effect, Option } from "effect";
import {
  AiService, ForbiddenError, fromOwnPage, type Ai, InvalidInputError, isDay, NotFoundError, readJson, sendJson, UnavailableError, type ModuleLive, type Route,
} from "life-archive/sdk/server.ts";
import type { EntryKey } from "life-archive/sdk/wire.ts";
import { ExerciseSessions, PhotoPictures } from "../services.ts";
import { RECONCILE_API, type Confidence, type ConflictAnswer, type DayListed, type EntrySources, type EventShown, type GoneAnswer, type NightlyAnswer, type ReconcileDay, type ReconcileDays, type SourceShown } from "../wire.ts";
import { confidenceOf } from "./conflicts.ts";
import { settleMade } from "./gone.ts";
import { LOGBOOK } from "./held.ts";
import type { ReconcileHere } from "./here.ts";
import { photosLoaded, RunUnderWay, waitForPhotos } from "./schedule.ts";
import { ANSWERS, NotSettled, settle } from "./settle.ts";
import { rowEventKind } from "./rows.ts";
import { conflictShown, eventNow, runShown } from "./shown.ts";
import { sourceOfHeld, type HeldSource, type PlacedItem } from "./heldStore.ts";
import { keyText, sameEntry, type SourceRow } from "./store.ts";
import { dayWindow } from "./words.ts";

/** How many of the latest days run the page lists, beside every day with a conflict still open. */
const LATEST_DAYS = 30;

type RouteErrors = NotFoundError | InvalidInputError | ForbiddenError | UnavailableError;

const LOOPBACK = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);

/**
 * Refuses a request that is not a program of this Mac's talking to the server directly: one from another machine, one
 * passed on by a proxy (the tailnet's), or one a browser's page sent. (The photos module's rule, kept here too: a
 * module imports no other's files.)
 */
export const fromThisMac = (req: IncomingMessage): Effect.Effect<void, ForbiddenError> =>
  Effect.suspend(() => {
    const direct = LOOPBACK.has(req.socket.remoteAddress ?? "") && req.headers["x-forwarded-for"] === undefined && req.headers["tailscale-user-login"] === undefined;
    const page = req.headers.origin !== undefined || req.headers["sec-fetch-site"] !== undefined;
    return direct && !page ? Effect.void : Effect.fail(new ForbiddenError("the reconcile's commands are taken only from this Mac's own command line"));
  });

/** Every key the event at `entry` is known by: a workout's copies (the exercise module's), else that key alone. */
export const keysOf = (entry: EntryKey): Effect.Effect<readonly EntryKey[]> =>
  Effect.gen(function* () {
    const sessions = yield* Effect.serviceOption(ExerciseSessions);
    const copies = Option.isSome(sessions) ? yield* sessions.value.copiesOf(entry) : [];
    return copies.length > 0 ? copies : [entry];
  });

/** Where his pages fetch the small picture of each photo taken from `from` to `to`, by id. */
export const thumbsBetween = (from: number, to: number): Effect.Effect<ReadonlyMap<string, string>> =>
  Effect.gen(function* () {
    const photos = yield* Effect.serviceOption(PhotoPictures);
    if (Option.isNone(photos)) return new Map();
    return new Map(((yield* photos.value.between(from, to)) ?? []).map((photo) => [photo.id, photo.thumb]));
  });

/** A source as his page shows it. */
export function sourceShown(row: SourceRow | HeldSource, thumbs: ReadonlyMap<string, string>): SourceShown {
  const photo = row.source === "photo" ? { id: row.ref, taken: row.taken ?? 0, thumb: thumbs.get(row.ref) ?? null } : null;
  return { id: row.id, source: row.source, role: row.role, how: row.how, photo, words: row.words };
}

/** The reconcile's routes over the reconcile of the archive's folder (`here`, given the archive's AI). */
export function reconcileRoute(here: (ai: Ai) => ReconcileHere, calendar: ModuleLive["calendar"]): Route<RouteErrors, AiService> {
  const label = (entry: EntryKey) => eventNow(calendar, entry).label;

  /**
   * The items of his holding list a page shows as their events' sources: none of a logbook entry with no calendar row,
   * whose words are kept off every page (a medical report's, or an erased one's no run has put right yet).
   */
  const heldShown = (items: readonly PlacedItem[]): HeldSource[] =>
    items.filter(({ placed: { entry } }) => entry.module !== LOGBOOK || eventNow(calendar, entry).there).map(sourceOfHeld);

  /** What the reconcile did on `day`, as his page shows it. */
  const dayShown = (own: ReconcileHere, day: string): Effect.Effect<ReconcileDay> =>
    Effect.gen(function* () {
      const { from, to } = dayWindow(day);
      const thumbs = yield* thumbsBetween(from, to);
      const run = own.store.runOf(day);
      const open = own.store.conflictsOn(day).filter((one) => one.answer === null);
      const events = new Map<string, EventShown>();
      for (const row of own.store.sourcesOn(day)) {
        const id = keyText(row.entry);
        if (!events.has(id)) events.set(id, { entry: row.entry, kind: row.kind, ...eventNow(calendar, row.entry), confidence: null, sources: [] });
        events.get(id)!.sources.push(sourceShown(row, thumbs));
      }
      // What he told of them, from his holding list: its words are its events' sources.
      for (const row of heldShown(own.store.held.placed(day))) {
        const id = keyText(row.entry);
        if (!events.has(id)) events.set(id, { entry: row.entry, kind: rowEventKind(calendar.rowsAt([{ ...row.entry }])[0]), ...eventNow(calendar, row.entry), confidence: null, sources: [] });
        events.get(id)!.sources.push(sourceShown(row, thumbs));
      }
      for (const event of events.values()) event.confidence = confidenceFor(event, open.some((one) => sameEntry(one.event, event.entry)));
      const listed = [...events.values()].sort((a, b) => (a.at ?? Number.MAX_SAFE_INTEGER) - (b.at ?? Number.MAX_SAFE_INTEGER));
      return {
        day, run: run ? runShown(run) : null, events: listed,
        conflicts: open.map((one) => ({ id: one.id, ...conflictShown(one, label, (photo) => thumbs.get(photo) ?? null, "you") })),
      };
    });

  return (req, res) =>
    Effect.gen(function* () {
      const own = here(yield* AiService);
      const url = new URL(req.url ?? "/", "http://localhost");
      const steps = url.pathname.slice(RECONCILE_API.length).split("/").slice(1);
      const [first = "", second = "", third = ""] = steps;

      // ---- The commands, on this Mac ----------------------------------------------------------------------------------
      if ((first === "run" || first === "gone" || first === "nightly") && steps.length === 1) {
        if (req.method !== "POST") return sendJson(res, 405, { error: `${first} is asked with a POST, from this Mac` });
        yield* fromThisMac(req);
        const body = (yield* readJson(req)) as { day?: unknown; force?: unknown; dryRun?: unknown; plans?: unknown; on?: unknown };
        if (first === "gone") {
          const answer: GoneAnswer = yield* own.gone(body.force === true);
          return sendJson(res, 200, answer);
        }
        if (first === "nightly") {
          if (typeof body.on !== "boolean") return yield* new InvalidInputError("say on: true or false");
          own.store.setNightly(body.on);
          const answer: NightlyAnswer = { nightly: own.store.nightly() };
          return sendJson(res, 200, answer);
        }
        const { day } = body;
        if (typeof day !== "string" || !isDay(day)) return yield* new InvalidInputError("give the day to run over, YYYY-MM-DD");
        if (body.dryRun === true) return sendJson(res, 200, yield* own.dryRun(day));
        if (body.plans === true) return sendJson(res, 200, yield* own.plansOver(day));
        return sendJson(res, 200, runShown(yield* own.over(day, yield* waitForPhotos(photosLoaded))));
      }

      // ---- The page ---------------------------------------------------------------------------------------------------
      yield* fromOwnPage(req);
      if (req.method === "GET" && first === "days" && steps.length === 1) {
        // The latest days run, and every day with a conflict still open: one a day's plans alone found has no run, and an
        // older run's may be past the latest.
        const open = own.store.openConflictDays();
        const days = [...new Set([...own.store.runs(LATEST_DAYS).map((run) => run.day), ...open.keys()])].sort().reverse();
        const listed = days.map((day): DayListed => {
          const run = own.store.runOf(day);
          return { day, run: run ? runShown(run) : null, open: open.get(day) ?? 0 };
        });
        const answer: ReconcileDays = { nightly: own.store.nightly(), days: listed };
        return sendJson(res, 200, answer);
      }
      if (req.method === "GET" && first === "day" && steps.length === 1) {
        const day = url.searchParams.get("day") ?? "";
        if (!isDay(day)) return yield* new InvalidInputError("give the day, YYYY-MM-DD");
        return sendJson(res, 200, yield* dayShown(own, day));
      }
      if (req.method === "GET" && first === "entry" && steps.length === 1) {
        const entry = { module: url.searchParams.get("module") ?? "", origin: url.searchParams.get("origin") ?? "", nativeId: url.searchParams.get("native_id") ?? "" };
        if (!entry.module || !entry.origin || !entry.nativeId) return yield* new InvalidInputError("give the event's module, origin and native_id");
        const keys = yield* keysOf(entry);
        const rows = [...own.store.sourcesOf(keys), ...keys.flatMap((key) => heldShown(own.store.held.placedOf(key)))];
        const taken = rows.flatMap((row) => (row.source === "photo" && row.taken !== null ? [row.taken] : []));
        const thumbs = taken.length === 0 ? new Map<string, string>() : yield* thumbsBetween(Math.min(...taken), Math.max(...taken) + 1);
        const answer: EntrySources = { sources: rows.map((row) => sourceShown(row, thumbs)) };
        return sendJson(res, 200, answer);
      }

      // His answer: a photo taken out of its event at once, and kept out of every event of its kind (a run under way does
      // not put it back: the store refuses a photo kept out); a meal of photos alone left with none goes with it (gone.ts's
      // settleMade), behind a run under way, which may be attaching photos to it; when a run is still under way after
      // the wait, it goes at the next look instead.
      if (req.method === "POST" && first === "sources" && third === "remove" && steps.length === 3 && /^\d+$/.test(second)) {
        const removed = own.store.removeLink(Number(second), Date.now());
        if (!removed) return yield* new NotFoundError(`no photo ${second} is attached to an event`);
        yield* own.runs.soon(settleMade(own.store)).pipe(Effect.catch((_: RunUnderWay) => Effect.void));
        return sendJson(res, 200, yield* dayShown(own, removed.day));
      }
      // His answer to a conflict (settle.ts), behind a run under way, which may be asking the same of the day.
      if (req.method === "POST" && first === "conflicts" && third === "settle" && steps.length === 3 && /^\d+$/.test(second)) {
        const { answer, words } = (yield* readJson(req)) as { answer?: unknown; words?: unknown };
        const conflict = own.store.conflictAt(Number(second));
        if (!conflict) return yield* new NotFoundError(`no conflict ${second}`);
        if (!ANSWERS[conflict.kind].includes(answer as ConflictAnswer)) return yield* new InvalidInputError(`a ${conflict.kind}'s conflict is answered ${ANSWERS[conflict.kind].map((one) => `"${one}"`).join(" or ")}`);
        yield* own.runs
          .soon(settle(own.store, conflict.id, answer as ConflictAnswer, typeof words === "string" && words.trim() !== "" ? words.trim() : null, (entry) => calendar.rowsAt([{ ...entry }]).length > 0))
          .pipe(Effect.catch((error: NotSettled | RunUnderWay) => Effect.fail(error instanceof RunUnderWay ? new UnavailableError(error.message) : new InvalidInputError(error.message))));
        return sendJson(res, 200, yield* dayShown(own, conflict.day));
      }
      return yield* new NotFoundError(`no route ${req.method} ${url.pathname}`);
    });
}

/** How sure the reconcile is of an event, by its sources: a meal by how its photos joined it, a plan by his word or the data's. */
export function confidenceFor(event: Pick<EventShown, "kind" | "sources">, conflicted: boolean): Confidence | null {
  if (conflicted) return "conflict";
  if (event.kind === "meal") {
    const hows = event.sources.filter((one) => one.role === "attached").map((one) => one.how);
    return hows.length === 0 ? null : confidenceOf(hows as Parameters<typeof confidenceOf>[0], false);
  }
  if (event.kind === "plan") {
    if (event.sources.some((one) => one.how === "said")) return "words";
    if (event.sources.some((one) => one.how === "inferred")) return "inferred";
  }
  return null;
}
