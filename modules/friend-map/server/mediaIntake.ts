// What an import keeps of the files it names (sdk/server.ts's `keepFiles`): before its rows are written, and holding no
// lock on the database, each file read from an export is copied into the media warehouse (../mediaStore.ts), checked
// against the hash its connector read. File first, row second: a crash here leaves files no row names yet, which the
// next import reuses, and never a row naming a file that is not there.

import type { AppliedSource, Db } from "life-archive/sdk/server.ts";
import type { ImportedEvent } from "../events.ts";
import { keepFile, mediaFolder } from "../mediaStore.ts";

/** Copies in the files `events` name that the warehouse lacks; how many were new. */
export async function keepAttachedFiles(events: Iterable<ImportedEvent>, db: Db, source: Pick<AppliedSource, "platform" | "folder">): Promise<number> {
  const folder = mediaFolder(source.folder);
  // A message already known as another connector's record keeps that record's attachments: its file here is not wanted.
  const aliased = db.prepare("SELECT 1 FROM message_alias WHERE platform = ? AND platform_message_id = ?");
  let kept = 0;
  for (const event of events) {
    if (event.kind !== "attachment" || !event.inPlace) continue;
    if (aliased.get(source.platform, event.message)) continue;
    if (await keepFile(folder, event.inPlace.path, event.inPlace)) kept++;
  }
  return kept;
}
