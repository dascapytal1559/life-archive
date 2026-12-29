// The iPhone recorder's side of the archive (docs/recorder-contract.md): its devices, each with a token the owner issues
// (`npm run archive -- recorder issue <device>`, recorderCommand.ts) and kept only as the token's SHA-256; and the events
// of a checked batch (recorderBatch.ts) stored in one transaction, each once by its installation and its id. A visit sent
// again by its id fills in what was not known before (its departure, mostly), and a motion activity sent again with more
// raised takes them; an Apple Health workout, kept once by HealthKit's UUID whichever installation sent it, takes what
// it says when sent again, and goes when the phone says Health deleted it, never to be stored again; any other event
// sent again changes nothing. Plain and synchronous over node:sqlite; the route (recorderRoute.ts) lifts it. Nothing
// here says a coordinate or a token, and nothing is logged.

import { createHash, randomBytes } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { InvalidInputError, NotFoundError, transaction } from "life-archive/sdk/server.ts";
import type { MotionActivity } from "../wire.ts";
import { aKind, mainActivity, type ActivityEvent, type PlaceEvent, type RecorderBatch, type RecorderEvent, type Stamp, type WorkoutEvent } from "./recorderBatch.ts";

/** What every token starts with, so one pasted where it should not be is known for what it is. */
export const TOKEN_PREFIX = "la_rec_";

/** A device's name: lower-case letters, digits and hyphens, a letter or digit first, at most 40 ("iphone"). */
export const DEVICE_NAME = /^[a-z0-9][a-z0-9-]{0,39}$/;

/** What the archive answers a batch: the ids it holds now (as sent), and the events it refused, each with why. */
export interface RecorderAnswer {
  stored: string[];
  rejected: Array<{ index: number; id: string | null; reason: string }>;
}

/** What an event and the row that holds it both say of a visit. */
type Visit = Pick<PlaceEvent, "capturedAt" | "lat" | "lng" | "accuracyM" | "arrivedAt" | "departedAt">;

/** A held visit's row, as storeBatch reads it. */
interface HeldVisit {
  capturedAt: number;
  capturedText: string;
  lat: number;
  lng: number;
  accuracyM: number;
  arrivedAt: number | null;
  arrivedText: string | null;
  departedAt: number | null;
  departedText: string | null;
}

const stampOf = (at: number | null, text: string | null): Stamp | null => (at === null || text === null ? null : { at, text });

const visitOf = (row: HeldVisit): Visit => ({
  capturedAt: { at: row.capturedAt, text: row.capturedText }, lat: row.lat, lng: row.lng, accuracyM: row.accuracyM,
  arrivedAt: stampOf(row.arrivedAt, row.arrivedText), departedAt: stampOf(row.departedAt, row.departedText),
});

/**
 * The visit `held` with `event`, sent again by its id, taken into it: the later event's place and accuracy, and each
 * time as the later event knows it, else as the earlier does. The later is the one captured later; of two captured at
 * the same instant, the one that knows the departure. So a visit's arrival and departure events come to the same visit
 * in either order.
 */
function mergedVisit(held: Visit, event: Visit): Visit {
  const ahead = event.capturedAt.at - held.capturedAt.at;
  const [later, earlier] = ahead > 0 || (ahead === 0 && (event.departedAt !== null || held.departedAt === null)) ? [event, held] : [held, event];
  return { ...later, arrivedAt: later.arrivedAt ?? earlier.arrivedAt, departedAt: later.departedAt ?? earlier.departedAt };
}

/** Each kind's table; an id is one event's across them all. */
const TABLES = ["recorder_event", "recorder_activity", "recorder_steps", "recorder_diary", "recorder_workout", "recorder_workout_deleted"] as const;

/** What a workout says, by its row's columns: what is compared when it is sent again. */
const WORKOUT_COLUMNS = ["started_at", "started_text", "ended_at", "ended_text", "activity_type", "source_name", "source_bundle_id", "distance_m", "energy_kcal", "events", "route"] as const;

/** A workout's values for WORKOUT_COLUMNS, in their order. */
const workoutValues = (event: WorkoutEvent): Array<string | number | null> => [
  event.capturedAt.at, event.capturedAt.text, event.endedAt.at, event.endedAt.text, event.activityType, event.sourceName, event.sourceBundleId,
  event.distanceM, event.energyKcal, JSON.stringify(event.events.map(({ type, at }) => ({ type, at: at.at, text: at.text }))), event.route === null ? null : JSON.stringify(event.route),
];

/** Adds rows to `table`, each a value for each column. */
function adder(db: DatabaseSync, table: (typeof TABLES)[number], columns: readonly string[]): (...values: Array<string | number | null>) => void {
  const insert = db.prepare(`INSERT INTO ${table} (${columns.join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`);
  return (...values) => void insert.run(...values);
}

/**
 * Stores `batch`, delivered by device `device` at `now`, in one transaction: each event once by its installation and
 * id, in its kind's table (a workout by its UUID alone). One already held is acknowledged and left as it was, but a visit is merged with the new event
 * (mergedVisit), which is refused on its own when the visit would then end before it began, an activity takes the
 * new event's activities when they name all it has and more (one kept from the contract's version 2 holds only the first raised),
 * and a workout takes what the new event says. A deletion takes its workout away. An id
 * held as another kind is refused. Throws (and stores nothing) when the database does.
 */
export function storeBatch(db: DatabaseSync, device: number, batch: RecorderBatch, now: number): RecorderAnswer {
  const answer: RecorderAnswer = { stored: [], rejected: [] };
  const key = ["installation", "event_id", "device_id", "received_at"];
  const addPlace = adder(db, "recorder_event", [
    ...key, "kind", "captured_at", "captured_text", "lat", "lng", "accuracy_m", "arrived_at", "arrived_text", "departed_at", "departed_text", "updated_at",
    "speed_mps", "speed_accuracy_mps", "course_deg", "course_accuracy_deg", "altitude_m", "altitude_accuracy_m",
  ]);
  const addActivity = adder(db, "recorder_activity", [...key, "captured_at", "captured_text", "activity", "activities", "confidence"]);
  const addSteps = adder(db, "recorder_steps", [...key, "started_at", "started_text", "ended_at", "ended_text", "steps", "distance_m", "pace_s_per_m", "floors_up", "floors_down"]);
  const addDiary = adder(db, "recorder_diary", [...key, "kind", "at", "at_text", "ended_at", "ended_text", "accuracy", "cause", "on_screen", "route", "events", "status", "failure"]);
  const addWorkout = adder(db, "recorder_workout", ["installation", "uuid", "device_id", "received_at", "updated_at", ...WORKOUT_COLUMNS]);
  const addDeletion = adder(db, "recorder_workout_deleted", [...key, "workout", "captured_at", "captured_text"]);
  const deleteWorkout = db.prepare("DELETE FROM recorder_workout WHERE uuid = ?");
  // A workout is held by its UUID alone, whichever installation sent it: a reinstall sends Health's workouts again.
  const kindHeld = db.prepare(
    `SELECT kind FROM recorder_event WHERE installation = ?1 AND event_id = ?2 UNION ALL SELECT 'activity' FROM recorder_activity WHERE installation = ?1 AND event_id = ?2
     UNION ALL SELECT 'steps' FROM recorder_steps WHERE installation = ?1 AND event_id = ?2 UNION ALL SELECT kind FROM recorder_diary WHERE installation = ?1 AND event_id = ?2
     UNION ALL SELECT 'workout' FROM recorder_workout WHERE uuid = ?2 UNION ALL SELECT 'workout-deleted' FROM recorder_workout_deleted WHERE installation = ?1 AND event_id = ?2`,
  );
  const deletedBefore = db.prepare("SELECT 1 FROM recorder_workout_deleted WHERE workout = ? LIMIT 1");
  const heldWorkout = db.prepare(`SELECT ${WORKOUT_COLUMNS.join(", ")} FROM recorder_workout WHERE uuid = ?`);
  const updateWorkout = db.prepare(`UPDATE recorder_workout SET installation = ?, device_id = ?, updated_at = ?, revision = revision + 1, ${WORKOUT_COLUMNS.map((column) => `${column} = ?`).join(", ")} WHERE uuid = ?`);
  const heldVisit = db.prepare(
    `SELECT captured_at AS capturedAt, captured_text AS capturedText, lat, lng, accuracy_m AS accuracyM,
            arrived_at AS arrivedAt, arrived_text AS arrivedText, departed_at AS departedAt, departed_text AS departedText
     FROM recorder_event WHERE installation = ? AND event_id = ?`,
  );
  const updateVisit = db.prepare(
    `UPDATE recorder_event SET captured_at = ?, captured_text = ?, lat = ?, lng = ?, accuracy_m = ?, arrived_at = ?, arrived_text = ?,
       departed_at = ?, departed_text = ?, updated_at = ?
     WHERE installation = ? AND event_id = ?`,
  );
  const visitColumns = (visit: Visit) => [
    visit.capturedAt.at, visit.capturedAt.text, visit.lat, visit.lng, visit.accuracyM,
    visit.arrivedAt?.at ?? null, visit.arrivedAt?.text ?? null, visit.departedAt?.at ?? null, visit.departedAt?.text ?? null, now,
  ];
  const heldActivity = db.prepare("SELECT activity, activities FROM recorder_activity WHERE installation = ? AND event_id = ?");
  const updateActivity = db.prepare("UPDATE recorder_activity SET activity = ?, activities = ? WHERE installation = ? AND event_id = ?");

  const add = (id: string, event: RecorderEvent): void => {
    const row = [batch.installation, id, device, now] as const;
    const { at, text } = event.capturedAt;
    switch (event.kind) {
      case "point":
      case "visit": {
        const s = event.signals;
        return addPlace(...row, event.kind, ...visitColumns(event), s?.speedMps ?? null, s?.speedAccuracyMps ?? null, s?.courseDeg ?? null, s?.courseAccuracyDeg ?? null, s?.altitudeM ?? null, s?.altitudeAccuracyM ?? null);
      }
      case "activity":
        return addActivity(...row, at, text, mainActivity(event.activities), JSON.stringify(event.activities), event.confidence);
      case "steps":
        return addSteps(...row, at, text, event.endedAt.at, event.endedAt.text, event.steps, event.distanceM, event.paceSPerM, event.floorsUp, event.floorsDown);
      case "workout":
        return addWorkout(...row, now, ...workoutValues(event));
      case "workout-deleted":
        addDeletion(...row, event.workout, at, text);
        return void deleteWorkout.run(event.workout);
      default:
        return addDiary(...row, event.kind, at, text, event.endedAt?.at ?? null, event.endedAt?.text ?? null, event.accuracy, event.cause, event.onScreen === null ? null : Number(event.onScreen), event.route, event.events, event.status, event.failure);
    }
  };
  /** Takes what a visit sent again says that is new; why it is refused when it would end before it began. */
  const mergeVisit = (id: string, event: PlaceEvent): string | null => {
    const visit = mergedVisit(visitOf(heldVisit.get(batch.installation, id) as unknown as HeldVisit), event);
    if (visit.arrivedAt && visit.departedAt && visit.departedAt.at < visit.arrivedAt.at) {
      return visit.departedAt === event.departedAt ? "departedAt is before the arrivedAt held" : "arrivedAt is after the departedAt held";
    }
    updateVisit.run(...visitColumns(visit), batch.installation, id);
    return null;
  };
  /** Takes the activities of one sent again that names all those held and more. */
  const mergeActivity = (id: string, event: ActivityEvent): void => {
    const held = heldActivity.get(batch.installation, id) as { activity: MotionActivity; activities: string | null };
    const had = activitiesOf(held);
    if (event.activities.length > had.length && had.every((activity) => event.activities.includes(activity))) {
      updateActivity.run(mainActivity(event.activities), JSON.stringify(event.activities), batch.installation, id);
    }
  };

  /** Takes what a workout sent again says, where it says anything new. */
  const mergeWorkout = (id: string, event: WorkoutEvent): void => {
    const held = heldWorkout.get(id) as Record<(typeof WORKOUT_COLUMNS)[number], string | number | null>;
    const values = workoutValues(event);
    if (WORKOUT_COLUMNS.some((column, i) => held[column] !== values[i])) updateWorkout.run(batch.installation, device, now, ...values, id);
  };

  transaction(db, () => {
    for (const one of batch.events) {
      if (!("event" in one)) {
        answer.rejected.push(one);
        continue;
      }
      const { event, index } = one;
      const id = event.id.toLowerCase();
      const held = (kindHeld.get(batch.installation, id) as { kind: RecorderEvent["kind"] } | undefined)?.kind ?? null;
      let refused: string | null = null;
      if (held === null) {
        // A workout Health deleted is acknowledged and not kept, should a send from before its deletion come late.
        if (event.kind !== "workout" || !deletedBefore.get(id)) add(id, event);
      } else if (held !== event.kind) refused = `id is held as ${aKind(held)}, not ${aKind(event.kind)}`;
      else if (event.kind === "visit") refused = mergeVisit(id, event);
      else if (event.kind === "activity") mergeActivity(id, event);
      else if (event.kind === "workout") mergeWorkout(id, event);
      if (refused === null) answer.stored.push(event.id);
      else answer.rejected.push({ index, id: event.id, reason: `events[${index}].${refused}` });
    }
  });
  return answer;
}

/** Every activity raised in a row of recorder_activity; one kept before the contract's version 3 holds the first raised alone. */
export const activitiesOf = (row: { activity: MotionActivity; activities: string | null }): MotionActivity[] => (row.activities === null ? [row.activity] : (JSON.parse(row.activities) as MotionActivity[]));

/** A new token: the prefix and 32 random bytes. */
const newToken = (): string => `${TOKEN_PREFIX}${randomBytes(32).toString("base64url")}`;

/** What the table keeps of a token: its SHA-256, hex (a token is random enough that nothing slower is needed). */
export const tokenHash = (token: string): string => createHash("sha256").update(token, "utf8").digest("hex");

/** A device as `recorder list` shows it. */
export interface RecorderDevice {
  name: string;
  createdAt: number;
  lastUsedAt: number | null;
  /** The contract's version it last sent; null when it has sent nothing since 13 December 2026. */
  lastVersion: number | null;
  revokedAt: number | null;
  /** The events it delivered first (its motion activity, steps and diary among them), and the installations they came from. */
  events: number;
  installations: number;
}

function checkName(name: string): string {
  if (!DEVICE_NAME.test(name)) throw new InvalidInputError(`a device's name is lower-case letters, digits and hyphens (iphone, iphone-2), not ${JSON.stringify(name)}`);
  return name;
}

/** A token for a new device `name` (none of the live ones has it): the token, to show once. */
export function issueDevice(db: DatabaseSync, name: string, now: number): string {
  checkName(name);
  if (db.prepare("SELECT 1 FROM recorder_device WHERE name = ? AND revoked_at IS NULL").get(name)) {
    throw new InvalidInputError(`${name} has a live token already: \`recorder revoke ${name}\` first, or name the new device otherwise`);
  }
  const token = newToken();
  db.prepare("INSERT INTO recorder_device (name, token_sha256, created_at) VALUES (?, ?, ?)").run(name, tokenHash(token), now);
  return token;
}

/** Revokes device `name`'s token, which stops working at once; the device's row stays, for the events it delivered. */
export function revokeDevice(db: DatabaseSync, name: string, now: number): void {
  checkName(name);
  const done = db.prepare("UPDATE recorder_device SET token_sha256 = NULL, revoked_at = ? WHERE name = ? AND revoked_at IS NULL").run(now, name);
  if (done.changes === 0) throw new NotFoundError(`no live device is called ${name}: \`recorder list\` shows them`);
}

/** Every device, live ones first, each by name and when it was made. */
export function listDevices(db: DatabaseSync): RecorderDevice[] {
  return db
    .prepare(
      `WITH delivered AS (${TABLES.map((table) => `SELECT device_id, installation FROM ${table}`).join(" UNION ALL ")})
       SELECT d.name, d.created_at AS createdAt, d.last_used_at AS lastUsedAt, d.last_version AS lastVersion, d.revoked_at AS revokedAt,
              count(e.installation) AS events, count(DISTINCT e.installation) AS installations
       FROM recorder_device d LEFT JOIN delivered e ON e.device_id = d.id
       GROUP BY d.id ORDER BY d.revoked_at IS NOT NULL, d.name, d.created_at`,
    )
    .all() as unknown as RecorderDevice[];
}

/** The live device a token is for, marked used at `now` by the contract's version `version`; null for a token that is not one, or was revoked. */
export function deviceOfToken(db: DatabaseSync, token: string, version: number, now: number): { id: number; name: string } | null {
  if (!token.startsWith(TOKEN_PREFIX)) return null;
  const device = db.prepare("SELECT id, name FROM recorder_device WHERE token_sha256 = ? AND revoked_at IS NULL").get(tokenHash(token)) as { id: number; name: string } | undefined;
  if (!device) return null;
  db.prepare("UPDATE recorder_device SET last_used_at = max(coalesce(last_used_at, 0), ?), last_version = ? WHERE id = ?").run(now, version, device.id);
  return device;
}
