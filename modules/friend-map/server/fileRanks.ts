// How current the import that gave an attachment its file is, as a string that sorts (attachment.file_rank): any export
// over a live bridge, and a later export over an earlier one. When two imports give one attachment a file, the archive
// keeps the one from the more current import (write.ts), so it points at the newest export holding the file, whatever
// order the exports were imported in. It is read from the import's own record: where it came from, and when.

import { dayKey, EXPORTS_FOLDER } from "life-archive/sdk/server.ts";

/** An export folder's name: the day it was made, perhaps with a number for a second that day (2026-10-06-2). */
export const DATED_FOLDER = /^\d{4}-\d{2}-\d{2}(-\d+)?$/;

/** This Mac's own rolling copy in a platform's folder (imessage/mac/, calls/mac/, addressbook/mac/), replaced by each import job's run: never an export, and it stays. */
export const ROLLING_FOLDER = "mac";

/** The folder of Messages' rolling copy that holds the attachments staged for its import, cleared once they are in the media warehouse. */
export const STAGED_ATTACHMENTS = "Attachments";

/**
 * The rolling copies of the Mac's import job (jobs/macImports/round.ts), from the archive's folder: written, imported
 * from and cleared only while the job holds the lock beside each, which the nightly backup holds while its exports'
 * snapshot reads them (the module's `backup.staged`), so no file in them goes while restic reads it.
 */
export const MAC_COPIES = ["calls", "imessage", "addressbook"].map((platform) => `${EXPORTS_FOLDER}/${platform}/${ROLLING_FOLDER}`);

/** A live bridge's files rank below every export's. */
export const LIVE_RANK = "1";

/** An export's rank by its folder's name; a folder not named by its day (the Mac's rolling copy) counts as of the day it was read. */
export function rankOfFolder(folder: string, seenAt: number): string {
  return `2${DATED_FOLDER.test(folder) ? folder : dayKey(seenAt)}`;
}

/** The rank of one import: by its kind and its label (its path in the archive's folder, or the name of what it read). */
export function rankOfSource(kind: string, label: string, seenAt: number): string {
  if (kind === "live") return LIVE_RANK;
  const parts = label.replace(/ and \d+ more$/, "").split("/");
  return rankOfFolder((parts[0] === EXPORTS_FOLDER && parts.length >= 3 ? parts[2] : parts.at(-1))!, seenAt);
}
