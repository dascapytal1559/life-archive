// What Infinitary does to a file of a closed task's conversation a day after the close (its source's
// src/core/storage/packedSessions.ts and src/core/tasks/closedConversations.ts), for the tests of what reads them.

import { readFileSync, renameSync, statSync, unlinkSync, utimesSync, writeFileSync } from "node:fs";
import { constants, zstdCompressSync } from "node:zlib";

const PARAMS = {
  [constants.ZSTD_c_compressionLevel]: 9,
  [constants.ZSTD_c_windowLog]: 27,
  [constants.ZSTD_c_enableLongDistanceMatching]: 1,
  [constants.ZSTD_c_checksumFlag]: 1,
};

/** Compresses the conversation file at `path` in place, as the app does; where the compressed one is. */
export function compressConversation(path: string): string {
  const { atime, mtime } = statSync(path);
  const compressed = `${path}.zst`;
  const part = `${compressed}.part`;
  writeFileSync(part, zstdCompressSync(readFileSync(path), { params: PARAMS }));
  // As Dates, so in whole milliseconds: the plain file's own date has more.
  utimesSync(part, atime, mtime);
  renameSync(part, compressed);
  unlinkSync(path);
  return compressed;
}
