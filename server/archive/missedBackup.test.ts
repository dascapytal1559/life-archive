// The owner's ask: when an unlock comes after a missed 6:00 AM backup, that backup runs then. Times are this machine's
// own clock, as launchd's are.

import { expect, it } from "vitest";
import { backupMissed } from "./missedBackup.ts";

const at = (day: number, hour: number, minute = 0): Date => new Date(2026, 11, day, hour, minute);
const made = (when: Date) => ({ lastSuccessAt: when.toISOString() });

it("is missed when 6:00 passed with no run since, today's or the night before's", () => {
  expect(backupMissed(made(at(14, 6, 4)), at(15, 9))).toBe(true);
  // Unlocked before 6:00, after a whole day locked: yesterday's was missed.
  expect(backupMissed(made(at(13, 6, 4)), at(15, 5))).toBe(true);
});

it("is not missed before its time, after a run made late, or after one that failed and said so", () => {
  expect(backupMissed(made(at(14, 6, 4)), at(15, 5, 59))).toBe(false);
  expect(backupMissed(made(at(15, 7, 30)), at(15, 9))).toBe(false);
  expect(backupMissed({ ...made(at(13, 6, 4)), lastFailureAt: at(15, 6, 1).toISOString() }, at(15, 9))).toBe(false);
});

it("is not missed by an archive that has never been backed up", () => {
  expect(backupMissed(null, at(15, 9))).toBe(false);
});
