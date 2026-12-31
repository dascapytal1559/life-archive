// What the transcripts' passes recorded in a test's archive, and records changed as a killed pass or a wrong one leaves them.

import { DatabaseSync } from "node:sqlite";
import { type AwayVersion, openForWriting, type SourceRecords, transcriptIndexFile, withTranscriptIndex } from "../server/transcriptIndex.ts";

const NONE: SourceRecords = { index: { root: "", files: {} }, away: {} };

/** All that is recorded of a source; nothing for one never taken. */
export const recordsOf = (dataDir: string, source: string): SourceRecords =>
  withTranscriptIndex(dataDir, (index) => (index.sources().some(({ name }) => name === source) ? index.records(source) : NONE));

/** Records a version of a source's file as having left. */
export async function recordLeft(dataDir: string, source: string, path: string, version: number, left: AwayVersion): Promise<void> {
  const index = await openForWriting(dataDir);
  try {
    index.saveLeft(source, [{ path, version, left }]);
  } finally {
    index.close();
  }
}

/** Takes a file's entry out, as when a pass is killed after the file was stored and before it was recorded. */
export function forgetFile(dataDir: string, path: string): void {
  const db = new DatabaseSync(transcriptIndexFile(dataDir));
  try {
    db.prepare("DELETE FROM file WHERE path = ?").run(path);
  } finally {
    db.close();
  }
}
