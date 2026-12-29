// What the phone's own motion record says over a span of time, as the agents' location_history_range answers it when
// asked (agents.ts): the intervals he was walking, running, cycling or in a vehicle, and those between them in which the
// phone named no movement, so a walk or a stop can be timed where no place was recorded (the captain, through Albert, 13
// December 2026: "When did i start my walk, how long was i stopped at the bar?"). Derived on read by the rules of
// motion.ts, never stored.
//
// The intervals follow one another. Each thing he did is joined over its flickers (motion.ts's one rule); where two joined
// stretches would overlap, the one the phone named longest stands whole (walking for a walk, stationary for a stop; what
// names nothing counts for neither), and what lies before and after it is read the same way. Each says how long the phone
// said each activity in it, and how far the recorder's fixes say he went, so a stop and a ride the phone never named, which
// its motion alone cannot tell apart, may be. A change whose end is not known is `open`, and what follows it, as what
// comes before the phone's first change, is a gap: nothing was recorded, so nothing is said of it, least of all that he
// stood still. A pause of the recorder leaves no mark in what it sends (docs/recorder-contract.md), so it cannot be told
// from the activity before it going on.

import type { DatabaseSync } from "node:sqlite";
import { ACTIVITY_MODE, type MotionActivity, type MotionConfidence, type MovingActivity } from "../wire.ts";
import { fixReader, metersAlong, metersApart, wayOf } from "./fixes.ts";
import { deviceNames, heldReader, named, namingOf, NO_MOVEMENT, stretchesOf, type Doing, type Held, type Stretch } from "./motion.ts";
import { overlaps } from "./recorderDays.ts";

/** An interval of doing one thing, whole. */
export interface MotionInterval {
  activity: Doing;
  /** The id of the change that began it. */
  id: string;
  from: number;
  /** The last instant known of it: where it ends, or, while `open`, its last change, after which nothing is known. */
  to: number;
  open: boolean;
  /** How long the phone said each activity in it, ms, `unknown` what named nothing: the flickers joined into it among them. */
  said: Partial<Record<MotionActivity, number>>;
  /** How long the phone raised several activities together in it, ms, by their names joined ("automotive+stationary": a vehicle standing still). */
  together: Record<string, number>;
  /** The confidence the activity that names it was said with for longest; null when none did (of no movement, when the phone never said stationary). */
  confidence: Exclude<MotionConfidence, "low"> | null;
  /** The activity its last change said, so a gap after it says what came before. */
  last: MotionActivity;
}

/**
 * An interval as answered: with how many fixes of the recorder's it holds, and how far they say he went (fixes.ts), in
 * metres: of a way of moving, its length along them (`meters`, a lower bound); of no movement, whether he ended up
 * somewhere else (`apartMeters`), the straight line between where he was at its start and its end, by the fixes nearest
 * each, in it or within EDGE_FIX_MS of it, null without two. A length along its fixes would add up what each is off by,
 * so an hour on one spot would read as a way gone.
 */
export type MotionIntervalRead = MotionInterval & { points: number } & ({ meters: number } | { apartMeters: number | null });

/** How far outside an interval a fix still says where he was at its edge: a minute, less on foot than a fix's accuracy. */
const EDGE_FIX_MS = 60_000;

/** A stretch the phone recorded nothing of: from its last change known (null before its first) to its next (null with none yet). */
export interface MotionGap {
  activity: "gap";
  from: number | null;
  to: number | null;
  /** What the phone said as the gap began; null with nothing before it. */
  lastSaid: MotionActivity | null;
}

const DOINGS: readonly Doing[] = [...(Object.keys(ACTIVITY_MODE) as MovingActivity[]), NO_MOVEMENT];

/** How far either side of the span a read reaches, to find where the intervals overlapping it begin and end: a day. */
const REACH_MS = 24 * 60 * 60_000;

/** `stretch` of `activity` as an interval, from the changes it holds. */
function intervalOf(activity: Doing, { first, last }: Stretch, within: readonly Held[]): MotionInterval {
  const said: Partial<Record<MotionActivity, number>> = {};
  const together: Record<string, number> = {};
  const sure = { high: 0, medium: 0 };
  let naming = false;
  for (const held of within) {
    const what = named(held);
    said[what] = (said[what] ?? 0) + held.to - held.from;
    if (held.activities.length > 1 && held.confidence !== "low") {
      const names = held.activities.join("+");
      together[names] = (together[names] ?? 0) + held.to - held.from;
    }
    if (what !== namingOf(activity) || held.confidence === "low") continue;
    naming = true;
    // One whose end is not known holds for no time yet, and says how sure it is all the same.
    sure[held.confidence] += Math.max(held.to - held.from, 1);
  }
  return { activity, id: first.id, from: first.from, to: last.to, open: last.open, said, together, confidence: !naming ? null : sure.high >= sure.medium ? "high" : "medium", last: named(last) };
}

/** What `helds` (by time) say, as intervals that follow one another. */
export function intervalsOf(helds: readonly Held[]): MotionInterval[] {
  let longest: { doing: Doing; stretch: Stretch } | null = null;
  for (const doing of DOINGS) for (const stretch of stretchesOf(helds, doing)) if (longest === null || stretch.said > longest.stretch.said) longest = { doing, stretch };
  if (longest === null) return [];
  const [first, last] = [helds.indexOf(longest.stretch.first), helds.indexOf(longest.stretch.last)];
  return [...intervalsOf(helds.slice(0, first)), intervalOf(longest.doing, longest.stretch, helds.slice(first, last + 1)), ...intervalsOf(helds.slice(last + 1))];
}

/** The phone's motion over a span: its intervals and gaps by time, and how the phone wrote the times of its changes. */
export interface Motion {
  intervals: Array<MotionIntervalRead | MotionGap>;
  texts: Map<number, string>;
}

/** What the phone's motion says over [from, to) at `now`: every interval and gap that overlaps it, whole (an interval's edges looked for up to a day either side). */
export function motionOver(db: DatabaseSync, now: number, from: number, to: number): Motion {
  const heldBy = heldReader(db);
  const texts = new Map<number, string>();
  const fixesIn = fixReader(db);
  const said: Array<MotionInterval & { device: string }> = [];
  for (const device of deviceNames(db)) {
    const helds = heldBy(device, from - REACH_MS, to + REACH_MS);
    for (const held of helds) texts.set(held.from, held.text);
    said.push(...intervalsOf(helds).map((interval) => ({ ...interval, device })));
  }
  said.sort((a, b) => a.from - b.from || a.to - b.to || a.id.localeCompare(b.id));
  // The gaps are what no device's interval covers: before the first, after one whose end is not known, after the last.
  const gaps: MotionGap[] = [];
  let reached: (typeof said)[number] | null = null;
  for (const interval of said) {
    if (reached === null || interval.from > reached.to) gaps.push({ activity: "gap", from: reached?.to ?? null, to: interval.from, lastSaid: reached?.last ?? null });
    if (reached === null || interval.to >= reached.to) reached = interval;
  }
  // The last one ends at the next change there is, however far past what was read; with none, nothing has come since.
  const next = db.prepare("SELECT captured_at AS at, captured_text AS text FROM recorder_activity WHERE captured_at > ? ORDER BY captured_at LIMIT 1").get(reached?.to ?? from - REACH_MS) as { at: number; text: string } | undefined;
  if (next) texts.set(next.at, next.text);
  if (reached === null || reached.to < now) gaps.push({ activity: "gap", from: reached?.to ?? null, to: next?.at ?? null, lastSaid: reached?.last ?? null });
  const intervals = [
    ...said
      .filter((interval) => overlaps(interval.from, interval.to, from, to))
      .map(({ device, ...interval }): MotionIntervalRead => {
        const around = fixesIn(device, interval.from - EDGE_FIX_MS, interval.to + EDGE_FIX_MS);
        const fixes = around.filter((fix) => fix.at >= interval.from && fix.at <= interval.to);
        const far = interval.activity === NO_MOVEMENT ? { apartMeters: metersApart(around, interval.from, interval.to) } : { meters: metersAlong(wayOf(fixes)) };
        return { ...interval, ...far, points: fixes.length };
      }),
    ...gaps.filter((gap) => overlaps(gap.from ?? -Infinity, gap.to ?? now, from, to)),
  ].sort((a, b) => (a.from ?? -Infinity) - (b.from ?? -Infinity) || (a.activity === "gap" ? 1 : 0) - (b.activity === "gap" ? 1 : 0));
  return { intervals, texts };
}

/** How many changes of activity the phone sent in [from, to), and the latest it has sent at all. */
export function motionHeld(db: DatabaseSync, from: number, to: number): { changes: number; lastAt: number | null } {
  return db.prepare("SELECT count(*) FILTER (WHERE captured_at >= ? AND captured_at < ?) AS changes, max(captured_at) AS lastAt FROM recorder_activity").get(from, to) as { changes: number; lastAt: number | null };
}
