// What Eight Sleep's connector answers for a range of days (codex.ts's two reads), as the nights they are
// (../../events.ts's sleep_night): each session of get_sleep_sessions read as the export's sessions are
// (../eight-sleep-export/night.ts), so a night's times and stages mean the same whichever way it came.
//
// Checked against the export on four nights it held too: the time asleep and the times asleep, awake and up are the
// same to the second, as are the snoring and the day's breathing rate. The connector's session may begin after the
// export's, so it can put him in bed later. The day's heart rate and HRV are one number each, figures of another making
// than those worked out from the export's readings (the heart rate a beat or two over the night's lowest, the HRV a few
// ms under its RMSSD), so each is kept as a vital of its own (nightlyHeartRate, nightlyHrv) that nothing averages with the
// export's. The export gives no score for nights the connector scores, so the score is not kept.
//
// A session Eight Sleep has not closed (`incomplete`) holds its stages so far, the last ending as he left the bed, and is
// taken once he has (upFrom): Eight Sleep waits hours for him to come back before it closes one. While he is in it, first
// or again, it is left for a later read, as is one being worked out (`processing`); the night a read took before he went
// back stands until then. One this cannot read is counted and left, never guessed at.

import { isNap } from "../../wire.ts";
import type { NightVitals, SleepNightEvent } from "../../events.ts";
import { readNight, type EightSleepSession } from "../eight-sleep-export/night.ts";

/** What of a session is read here. */
interface Session {
  id?: unknown;
  /** The day he woke, by the tracker's own clock. */
  date?: unknown;
  startAt?: unknown;
  /** How far the tracker's readings go: past the last stage, he was out of bed. */
  endAt?: unknown;
  incomplete?: unknown;
  processing?: unknown;
  stages?: Array<{ stage?: string; durationSeconds?: number }>;
  /** Spans of snoring and of none, end to end from the session's start. */
  snoring?: { episodes?: Array<{ intensity?: string; durationSeconds?: number }> } | null;
}

interface Day {
  mainSessionId?: unknown;
  biometrics?: { [K in "heartRate" | "hrv" | "respiratoryRate"]?: { current?: unknown } | null } | null;
}

/** Out of bed this long at the end of an open session, he is up from it: a shorter time is a trip out of bed in the night. */
export const UP_MS = 10 * 60_000;
/** With no reading of an open session for this long, he is up from it: the tracker reads while he is in bed. */
export const QUIET_MS = 30 * 60_000;

/** The session Eight Sleep has open. */
export interface OpenSession {
  /** When the first session of its day began, ms: he may have gone back to bed in a new one. */
  since: number;
  /** When he got up from it, ms, or null while he is in bed. */
  upAt: number | null;
}

/** The nights of a read, and what of it was left. */
export interface ReadSessions {
  nights: SleepNightEvent[];
  /** Sessions that could not be read. */
  unread: number;
  /** Sessions he is in bed in, or not worked out yet. */
  pending: number;
  /** The latest session not closed, whether or not he is up from it. */
  open: OpenSession | null;
  /** The days he woke on whose sleep is in whole: over three hours of it, and nothing of the day still pending. */
  daysIn: Set<string>;
}

/** When he got up from the open session `session`, read as `night`; null while he is in bed. */
function upFrom(session: Session, night: SleepNightEvent, now: number): number | null {
  if (session.processing || night.upAt === undefined) return null;
  const readTo = Math.max(typeof session.endAt === "string" ? Date.parse(session.endAt) || 0 : 0, night.endAt);
  return readTo - night.upAt >= UP_MS || now - readTo >= QUIET_MS ? night.upAt : null;
}

function nightOf(session: Session): SleepNightEvent {
  const at = typeof session.startAt === "string" ? Date.parse(session.startAt) : NaN;
  if (typeof session.id !== "string" || session.id === "" || Number.isNaN(at)) throw new Error("a session has no key or no start");
  let t = at;
  const snoring = (session.snoring?.episodes ?? []).map(({ intensity, durationSeconds = NaN }) => {
    const start = new Date(t).toISOString();
    t += durationSeconds * 1000;
    return { start, end: new Date(t).toISOString(), intensity };
  });
  const read: EightSleepSession = { ts: Math.round(at / 1000), stages: session.stages?.map(({ stage, durationSeconds }) => ({ stage, duration: durationSeconds })), snoring };
  const { file: _, ...night } = readNight(read, "/").night;
  return { ...night, id: session.id };
}

/** The day's figures for its main session, each to one decimal and left out when the tracker has none. */
function vitalsOf({ biometrics }: Day): Pick<NightVitals, "breathingRate" | "nightlyHeartRate" | "nightlyHrv"> {
  const figure = (name: keyof NonNullable<Day["biometrics"]>) => {
    const value = biometrics?.[name]?.current;
    return typeof value === "number" && value > 0 ? Math.round(value * 10) / 10 : undefined;
  };
  const found = { breathingRate: figure("respiratoryRate"), nightlyHeartRate: figure("heartRate"), nightlyHrv: figure("hrv") };
  return Object.fromEntries(Object.entries(found).filter(([, value]) => value !== undefined));
}

/** The sessions and days the connector answered at `now`, as nights. */
export function readSessions(sessions: readonly unknown[], days: readonly unknown[], now: number): ReadSessions {
  const vitals = new Map((days as Day[]).map((day) => [day.mainSessionId, vitalsOf(day)]));
  const read: ReadSessions = { nights: [], unread: 0, pending: 0, open: null, daysIn: new Set() };
  const asleep = new Map<unknown, number>();
  const pendingDays = new Set<unknown>();
  const began = new Map<unknown, number>();
  const start = ({ startAt }: Session) => Date.parse(String(startAt)) || 0;
  for (const session of (sessions as Session[]).toSorted((a, b) => start(a) - start(b))) {
    try {
      const night = nightOf(session);
      if (!began.has(session.date)) began.set(session.date, night.at);
      if (session.incomplete || session.processing) {
        const upAt = upFrom(session, night, now);
        read.open = { since: began.get(session.date)!, upAt };
        if (upAt === null) {
          read.pending++;
          pendingDays.add(session.date);
          continue;
        }
      }
      Object.assign(night.vitals, vitals.get(night.id));
      const { light, deep, rem } = night.seconds;
      asleep.set(session.date, (asleep.get(session.date) ?? 0) + light + deep + rem);
      // The tracker began a session he never lay down in: no night, and an export brings it if he wants it whole.
      if (night.bedAt !== undefined) read.nights.push(night);
    } catch {
      if (!session.incomplete && !session.processing) read.unread++;
      else {
        read.pending++;
        pendingDays.add(session.date);
      }
    }
  }
  for (const [day, seconds] of asleep) if (typeof day === "string" && !isNap(seconds) && !pendingDays.has(day)) read.daysIn.add(day);
  return read;
}
