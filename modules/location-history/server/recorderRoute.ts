// The iPhone recorder's door (docs/recorder-contract.md): POST .../recorder/v4/events, and .../v3/events for a build that
// sends no workouts, taking the contract's batches of the version the address names alone (recorderBatch.ts), behind the archive's own boundary (the Host guard every request passes, reached from the phone only through Tailscale Serve on the
// tailnet, and fromOwnPage, which refuses another site's page), and its own lock: an `Authorization: Bearer <token>`
// naming a live device (recorder.ts). The token is checked before the body is read; a body over RECORDER_MAX_BYTES,
// or one carrying over RECORDER_MAX_EVENTS events, is 413, so the phone sends a smaller batch; an envelope that is not
// the contract's is 400; a batch read is stored in one transaction and answered with the ids held and the events
// refused. A batch that stored or deleted a workout then offers the workouts to the exercise module (healthWorkouts.ts),
// after the answer's transaction, so a failure there leaves the batch stored and the next look tries again. No coordinate
// or token is ever logged or said in an answer.

import type { DatabaseSync } from "node:sqlite";
import type { IncomingMessage, ServerResponse } from "node:http";
import { Clock, Effect, ForbiddenError, fromOwnPage, InvalidInputError, NotFoundError, readBody, sendJson } from "life-archive/sdk/server.ts";
import { RECORDER_EVENTS_API, RECORDER_VERSIONS, recorderEventsApi } from "../wire.ts";
import { offerWorkouts } from "./healthWorkouts.ts";
import { deviceOfToken, storeBatch } from "./recorder.ts";
import { readBatch, RECORDER_MAX_BYTES, RECORDER_MAX_EVENTS } from "./recorderBatch.ts";

const BEARER = /^Bearer ([A-Za-z0-9_-]{1,200})$/;

/** A refusal the phone acts on by its status alone: 401 asks for a new token, 413 for a smaller batch. */
function refuse(res: ServerResponse, status: 401 | 405 | 413, error: string): void {
  if (status === 401) res.setHeader("www-authenticate", 'Bearer realm="life-archive recorder"');
  if (status === 405) res.setHeader("allow", "POST");
  sendJson(res, status, { error });
}

/** Answers one request to `path` under the recorder's address, over the module's database. */
export const recorderEvents = (db: DatabaseSync, path: string, req: IncomingMessage, res: ServerResponse): Effect.Effect<void, ForbiddenError | InvalidInputError | NotFoundError> =>
  Effect.gen(function* () {
    // A version the archive does not take: 404, by whatever method, which the contract says keeps the phone's queue (a 405 would read as a fault in the app).
    const version = RECORDER_VERSIONS.find((one) => path === recorderEventsApi(one));
    if (version === undefined) return yield* new NotFoundError(`the recorder contract's address is ${RECORDER_EVENTS_API}`);
    if (req.method !== "POST") return refuse(res, 405, "the recorder's events are only sent, by POST");
    yield* fromOwnPage(req);
    const now = yield* Clock.currentTimeMillis;
    const token = BEARER.exec(req.headers.authorization ?? "")?.[1];
    const device = token === undefined ? null : deviceOfToken(db, token, version, now);
    if (!device) return refuse(res, 401, "send a live device's token: Authorization: Bearer <token> (npm run archive -- recorder issue <device> makes one)");
    const length = Number(req.headers["content-length"]);
    if (Number.isFinite(length) && length > RECORDER_MAX_BYTES) return refuse(res, 413, `a batch's body is at most ${RECORDER_MAX_BYTES} bytes`);
    const body = yield* readBody(req, RECORDER_MAX_BYTES).pipe(Effect.catchTag("InvalidInputError", () => Effect.succeed(null)));
    if (body === null) return refuse(res, 413, `a batch's body is at most ${RECORDER_MAX_BYTES} bytes`);
    const parsed = yield* Effect.try({ try: (): unknown => JSON.parse(body.toString("utf8")), catch: () => new InvalidInputError("a batch is JSON") });
    const events = (parsed as { events?: unknown } | null)?.events;
    if (Array.isArray(events) && events.length > RECORDER_MAX_EVENTS) return refuse(res, 413, `a batch carries at most ${RECORDER_MAX_EVENTS} events`);
    const batch = yield* Effect.try({ try: () => readBatch(parsed, now, version), catch: (error) => (error instanceof InvalidInputError ? error : new InvalidInputError("the batch could not be read")) });
    const answer = storeBatch(db, device.id, batch, now);
    sendJson(res, 200, answer);
    if (batch.events.some((one) => "event" in one && (one.event.kind === "workout" || one.event.kind === "workout-deleted"))) {
      yield* offerWorkouts(db).pipe(Effect.catchCause((cause) => Effect.sync(() => console.log(`[location-history] the Apple Health workouts could not be handed to the exercise module yet: ${String(cause)}`))));
    }
  });
