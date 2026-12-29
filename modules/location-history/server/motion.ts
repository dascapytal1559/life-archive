// The phone's motion activity (`recorder_activity`: CMMotionActivity's changes, each with when it began and how sure iOS
// was) read as stretches of time, the one place the rules it is read by live: how long a change holds, what it names, and
// which stretches are one. Read so for a trip's mode (recorderTrips.ts), the walks (outings.ts) and the
// intervals agents are answered (motionIntervals.ts).
//
// Holding. The phone says its activity only when it changes, so each change of a device (by its name, so a reinstall is
// the same phone, as its visits are read) holds until the device's next. The last one known holds for no time, since
// what came after it is not known yet; nor does one whose next came over a week later, since iOS keeps its history a
// week and the changes before that were lost (docs/recorder-contract.md). Such a one is `open`.
//
// Naming. An activity said with medium or high confidence is named; `unknown` (iOS raising none of its classes, for
// minutes at a time between short spells of one it does name) and anything said with low confidence name nothing.
//
// Resting. Whatever names no way of moving (`stationary`, and what names nothing) is one, NO_MOVEMENT: while he rests the
// phone flips between stationary and unknown every few seconds and names most of it nothing, so stationary alone would
// cut a stop into pieces and miss most of it. It is never read as standing still, only as no movement named: a ride the
// phone did not name looks the same.
//
// Joining. A break shorter than FLICKER_MS between two stretches of one way of moving, or of no movement, is part of it
// (iOS flickers to another for a few seconds at a time), unless the phone named another way of moving in it for more than
// OTHER_MOVING_MAX_MS.

import type { DatabaseSync } from "node:sqlite";
import { ACTIVITY_MODE, type MotionActivity, type MotionConfidence, type MovingActivity } from "../wire.ts";
import { activitiesOf } from "./recorder.ts";

/** What a stretch is called in which the phone named no way of moving. */
export const NO_MOVEMENT = "no movement named";
/** What he was doing, as a stretch says it: a way of moving, or none named. */
export type Doing = MovingActivity | typeof NO_MOVEMENT;

/** A break in an activity shorter than this is part of it: two minutes. */
export const FLICKER_MS = 2 * 60_000;
/** A break in which the phone named another way of moving for longer than this, all told, ends the activity: a minute. */
export const OTHER_MOVING_MAX_MS = 60_000;

/** How long iOS keeps what the motion coprocessor said: a week. */
const HISTORY_MS = 7 * 24 * 60 * 60_000;

/** A stretch of the phone's motion activity: what it said, how sure, from when to when (ms). */
export interface ActivitySpan {
  activity: MotionActivity;
  confidence: MotionConfidence;
  from: number;
  to: number;
}

/** A change of the phone's motion activity, and how long it held. */
export interface Held extends ActivitySpan {
  /** The change's event id. */
  id: string;
  /** When it began, as the phone wrote it. */
  text: string;
  /** Every activity raised together, `activity` the main one; of a change kept before the contract's version 3, that one alone. */
  activities: MotionActivity[];
  /** Whether what came after it is not known: it ends where it begins. */
  open: boolean;
}

/**
 * Reads what device `device`'s motion activity held over [from, to], by time: each change whole, the one held as the
 * span begins among them, and the last of them up to the device's next change, past the span or not.
 */
export function heldReader(db: DatabaseSync): (device: string, from: number, to: number) => Held[] {
  const sql = (where: string, order: "ASC" | "DESC", limit = "") =>
    db.prepare(
      `SELECT a.event_id AS id, a.captured_at AS at, a.captured_text AS text, a.activity, a.activities, a.confidence FROM recorder_activity a JOIN recorder_device d ON d.id = a.device_id
       WHERE d.name = ? AND ${where} ORDER BY a.captured_at ${order}, a.event_id ${order} ${limit}`,
    );
  const before = sql("a.captured_at <= ?", "DESC", "LIMIT 1");
  const within = sql("a.captured_at > ? AND a.captured_at <= ?", "ASC");
  const after = sql("a.captured_at > ?", "ASC", "LIMIT 1");
  type Row = { id: string; at: number; text: string; activity: MotionActivity; activities: string | null; confidence: MotionConfidence };
  return (device, from, to) => {
    const changes = [...(before.all(device, from) as Row[]), ...(within.all(device, from, to) as Row[])];
    const next = after.get(device, to) as Row | undefined;
    return changes.flatMap(({ id, at, text, activity, activities, confidence }, n) => {
      const until = changes[n + 1]?.at ?? next?.at ?? null;
      if (until === at) return [];
      const open = until === null || until - at > HISTORY_MS;
      return [{ id, text, activity, activities: activitiesOf({ activity, activities }), confidence, from: at, to: open ? at : until, open }];
    });
  };
}

/** The devices that sent what the recorder holds, by name; one registered again under its name is one. */
export const deviceNames = (db: DatabaseSync): string[] => (db.prepare("SELECT DISTINCT name FROM recorder_device ORDER BY name").all() as Array<{ name: string }>).map(({ name }) => name);

/** What `span` names: its activity, or `unknown` when iOS said it with low confidence. */
export const named = (span: ActivitySpan): MotionActivity => (span.confidence === "low" ? "unknown" : span.activity);

/** Whether `activity` moves him: walking, running, cycling or a vehicle. */
const moves = (activity: MotionActivity): activity is MovingActivity => activity in ACTIVITY_MODE;

/** What `span` says he was doing. */
const doingOf = (span: ActivitySpan): Doing => {
  const activity = named(span);
  return moves(activity) ? activity : NO_MOVEMENT;
};

/** The activity that names `doing`: of no movement, `stationary`. */
export const namingOf = (doing: Doing): MotionActivity => (doing === NO_MOVEMENT ? "stationary" : doing);

/** A stretch of doing one thing, from its first change to its last, the breaks joined into it within it. */
export interface Stretch {
  first: Held;
  last: Held;
  /** How long the phone named it, ms (namingOf; of no movement, stationary alone): its breaks left out. */
  said: number;
}

/** Stretches as one, from the first's start to the last's end. */
export const joined = (group: readonly Stretch[]): Stretch => ({ first: group[0].first, last: group.at(-1)!.last, said: group.reduce((sum, one) => sum + one.said, 0) });

/**
 * `stretches` of `doing` (by time, from `helds`) in groups, each next one joining the group before when the break
 * between them is shorter than `shorter` and the phone named another way of moving in it for no more than
 * OTHER_MOVING_MAX_MS, all told.
 */
export function grouped(helds: readonly Held[], doing: Doing, stretches: readonly Stretch[], shorter: number): Stretch[][] {
  const groups: Stretch[][] = [];
  let n = 0;
  for (const stretch of stretches) {
    const before = groups.at(-1)?.at(-1);
    let moving = 0;
    for (; n < helds.length && helds[n].from < stretch.first.from; n++) {
      const other = named(helds[n]);
      if (before && helds[n].from >= before.last.to && other !== doing && moves(other)) moving += helds[n].to - helds[n].from;
    }
    if (before && stretch.first.from - before.last.to < shorter && moving <= OTHER_MOVING_MAX_MS) groups.at(-1)!.push(stretch);
    else groups.push([stretch]);
  }
  return groups;
}

/** The stretches of `doing` in `helds` (by time), its flickers joined. */
export function stretchesOf(helds: readonly Held[], doing: Doing): Stretch[] {
  const said = helds.filter((held) => doingOf(held) === doing).map((held): Stretch => ({ first: held, last: held, said: named(held) === namingOf(doing) ? held.to - held.from : 0 }));
  return grouped(helds, doing, said, FLICKER_MS).map(joined);
}
