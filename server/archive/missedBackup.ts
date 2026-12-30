// Whether the nightly NAS backup's time passed with no run of it, for an archive that was locked then
// (volume/when-open.ts): launchd drops a time that passes while the Mac is off, and the archive opens some time after
// it is on again.

import type { NasStatus } from "./nasBackup.ts";

/** When the backup runs each day, by this machine's clock, as launchd reckons it. */
export const BACKUP_TIME = { hour: 6, minute: 0 } as const;

/** Whether the backup's last time before `now` has had no run since, made or failed. An archive never backed up has missed none. */
export function backupMissed(status: Pick<NasStatus, "lastSuccessAt" | "lastFailureAt"> | null, now: Date): boolean {
  const last = Math.max(...[status?.lastSuccessAt, status?.lastFailureAt].map((at) => (at === undefined ? -Infinity : Date.parse(at))));
  if (last === -Infinity) return false;
  const due = new Date(now);
  due.setHours(BACKUP_TIME.hour, BACKUP_TIME.minute, 0, 0);
  if (due > now) due.setDate(due.getDate() - 1);
  return last < due.getTime();
}
