// Whether the phone's recorder has gone quiet (`npm run archive -- recorder check`, recorderCommand.ts), from what the
// archive already holds, by two rules, for each device with a live token (README's "When it goes quiet"):
//
//   late    places that came over LATE_MS after they were taken. The phone queues a place only while it runs, so a late
//           one means its sending failed. (Steps and motion are read back later from iOS's history, and so are never late.)
//   silent  over SILENT_MS without contact, counting only the hours he is up and about: a night at home, or a day in,
//           is long by the clock and is no fault. Contact is any request with the device's token, an empty batch too.
//
// Each is told at most once in TOLD_AGAIN_MS, kept in `recorder_told`, so a script may ask as often as it likes; a new
// silence, after a contact, is told at once. Plain and synchronous; nothing here says a place.

import type { DatabaseSync } from "node:sqlite";
import { addDays, dayKey, wallClock } from "life-archive/sdk/server.ts";

const HOUR_MS = 60 * 60 * 1000;
/** A place that comes longer than this after it was taken is late. */
export const LATE_MS = HOUR_MS;
/** Silent for longer than this, of the hours counted, is too long: two check-ins missed, since the phone sends an empty batch after four hours with nothing to send (docs/recorder-contract.md's "Contact"). */
export const SILENT_MS = 8 * HOUR_MS;
/** What a rule found is told again no sooner than this. */
const TOLD_AGAIN_MS = 24 * HOUR_MS;
/** The hours of the day that count towards a silence, by the archive's clock: from 09:00 to 01:00 the next day. */
export const COUNTED = { from: "09:00", to: "01:00" } as const;

/** How much of [from, to] falls in the hours counted, ms. */
export function countedMs(from: number, to: number): number {
  let ms = 0;
  // The day before `from`'s too, whose counted hours run past midnight.
  for (let day = addDays(dayKey(from), -1); wallClock(day, COUNTED.from) < to; day = addDays(day, 1)) {
    ms += Math.max(0, Math.min(to, wallClock(addDays(day, 1), COUNTED.to)) - Math.max(from, wallClock(day, COUNTED.from)));
  }
  return ms;
}

export type Rule = "late" | "silent";

/** What is wrong with a device's recorder: told now, or already within the day (`toldAt`). */
export type Finding = { toldAt: number | null } & ({ rule: "late"; places: number; longestMs: number } | { rule: "silent"; countedMs: number });

/** A live device as the check finds it at an instant. */
export interface Checked {
  id: number;
  name: string;
  lastUsedAt: number | null;
  findings: Finding[];
}

/** Every live device as the rules find it at `now`; nothing is written (`told` does that). */
export function checkRecorder(db: DatabaseSync, now: number): Checked[] {
  const devices = db.prepare("SELECT id, name, created_at AS createdAt, last_used_at AS lastUsedAt FROM recorder_device WHERE revoked_at IS NULL ORDER BY name").all() as Array<{ id: number; name: string; createdAt: number; lastUsedAt: number | null }>;
  const toldAt = (device: number, rule: Rule) => (db.prepare("SELECT told_at AS at FROM recorder_told WHERE device_id = ? AND rule = ?").get(device, rule) as { at: number } | undefined)?.at ?? null;
  // Taken before the device had its token, a place could not have come sooner than then.
  const late = db.prepare(
    `SELECT count(*) AS places, max(received_at - max(captured_at, ?1)) AS longestMs FROM recorder_event
     WHERE device_id = ?2 AND received_at > ?3 AND received_at <= ?4 AND received_at - max(captured_at, ?1) > ${LATE_MS}`,
  );
  return devices.map(({ id, name, createdAt, lastUsedAt }) => {
    const findings: Finding[] = [];
    const lateTold = toldAt(id, "late");
    const recent = lateTold !== null && now - lateTold < TOLD_AGAIN_MS;
    const { places, longestMs } = late.get(createdAt, id, lateTold ?? now - TOLD_AGAIN_MS, now) as { places: number; longestMs: number | null };
    if (places > 0) findings.push({ rule: "late", places, longestMs: longestMs!, toldAt: recent ? lateTold : null });
    if (lastUsedAt !== null) {
      const silent = countedMs(lastUsedAt, now);
      const silentTold = toldAt(id, "silent");
      if (silent > SILENT_MS) findings.push({ rule: "silent", countedMs: silent, toldAt: silentTold !== null && silentTold > lastUsedAt && now - silentTold < TOLD_AGAIN_MS ? silentTold : null });
    }
    return { id, name, lastUsedAt, findings };
  });
}

/** Keeps that `rule` was told of device `device` at `now`. */
export function told(db: DatabaseSync, device: number, rule: Rule, now: number): void {
  db.prepare("INSERT INTO recorder_told (device_id, rule, told_at) VALUES (?, ?, ?) ON CONFLICT (device_id, rule) DO UPDATE SET told_at = excluded.told_at").run(device, rule, now);
}
