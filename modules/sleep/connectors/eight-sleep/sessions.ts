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
// A session still being recorded or worked out (`incomplete`, `processing`) is left for a later read, and one this
// cannot read is counted and left, never guessed at.

import { isNap } from "../../wire.ts";
import type { NightVitals, SleepNightEvent } from "../../events.ts";
import { readNight, type EightSleepSession } from "../eight-sleep-export/night.ts";

/** What of a session is read here. */
interface Session {
  id?: unknown;
  /** The day he woke, by the tracker's own clock. */
  date?: unknown;
  startAt?: unknown;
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

/** The nights of a read, and what of it was left. */
export interface ReadSessions {
  nights: SleepNightEvent[];
  /** Sessions that could not be read. */
  unread: number;
  /** Sessions not over, or not worked out, yet. */
  pending: number;
  /** The days he woke on whose sleep is in whole: over three hours of it, and nothing of the day still pending. */
  daysIn: Set<string>;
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

/** The sessions and days the connector answered, as nights. */
export function readSessions(sessions: readonly unknown[], days: readonly unknown[]): ReadSessions {
  const vitals = new Map((days as Day[]).map((day) => [day.mainSessionId, vitalsOf(day)]));
  const read: ReadSessions = { nights: [], unread: 0, pending: 0, daysIn: new Set() };
  const asleep = new Map<unknown, number>();
  const pendingDays = new Set<unknown>();
  for (const session of sessions as Session[]) {
    if (session.incomplete || session.processing) {
      read.pending++;
      pendingDays.add(session.date);
      continue;
    }
    try {
      const night = nightOf(session);
      Object.assign(night.vitals, vitals.get(night.id));
      const { light, deep, rem } = night.seconds;
      asleep.set(session.date, (asleep.get(session.date) ?? 0) + light + deep + rem);
      // The tracker began a session he never lay down in: no night, and an export brings it if he wants it whole.
      if (night.bedAt !== undefined) read.nights.push(night);
    } catch {
      read.unread++;
    }
  }
  for (const [day, seconds] of asleep) if (typeof day === "string" && !isNap(seconds) && !pendingDays.has(day)) read.daysIn.add(day);
  return read;
}
