// The files of a closed task's conversations as Infinitary compresses them, a day after the task closes (its source's
// docs/saved-data/compressed-conversations.md): crewmates/<task>/sessions/<name>.jsonl becomes <name>.jsonl.zst beside
// where it was, the same bytes as one standard zstd frame, under the same modification time. The app writes the plain
// file back when the task is looked at, so either form may stand at any time, and nothing it keeps says which.
//
// To the archive both are the one conversation, under its plain name: what takes, lists or reads these files (the
// transcripts' pass, the copy from other computers, the warehouse, the word index, a conversation's page) names one
// with conversationName and finds it with standingFile. Where both forms stand, as after a stop partway, the plain one
// is the conversation.

import { closeSync, createReadStream, createWriteStream, existsSync, openSync, readSync } from "node:fs";
import { rm } from "node:fs/promises";
import { pipeline } from "node:stream/promises";
import { createZstdDecompress } from "node:zlib";

const CONVERSATION = /(?:^|\/)crewmates\/[^/]+\/sessions\/[^/]+\.jsonl$/;
const COMPRESSED = ".zst";
/** What the app writes either form under until it is whole: <name>.jsonl.zst.part, <name>.jsonl.part, <name>.jsonl.<id>.part. */
const PART = /(?:^|\/)crewmates\/[^/]+\/sessions\/[^/]+\.jsonl(?:\.[^/]+)?\.part$/;

/** The name a file of Infinitary's data folder goes by here: a compressed conversation's plain one, null for a half-written one, any other's own. */
export function conversationName(path: string): string | null {
  if (PART.test(path)) return null;
  const plain = path.endsWith(COMPRESSED) ? path.slice(0, -COMPRESSED.length) : path;
  return CONVERSATION.test(plain) ? plain : path;
}

/** Where the file named `path` stands now: there, or, a conversation's, compressed beside it; null for neither. */
export function standingFile(path: string): string | null {
  if (existsSync(path)) return path;
  return CONVERSATION.test(path) && existsSync(path + COMPRESSED) ? path + COMPRESSED : null;
}

/** How much of a compressed file says how long the plain one is. */
export const SIZE_BYTES = 14;

/** How many bytes a zstd frame holds, by its first SIZE_BYTES (RFC 8878's frame header); null when they do not say. */
export function plainSize(start: Buffer): number | null {
  if (start.length < SIZE_BYTES || start.readUInt32LE(0) !== 0xfd2fb528) return null;
  const descriptor = start[4]!;
  const single = (descriptor >> 5) & 1;
  // Written with a dictionary, which the app never does.
  if (descriptor & 3) return null;
  const at = single ? 5 : 6;
  switch (descriptor >> 6) {
    case 0: return single ? start[at]! : null;
    case 1: return start.readUInt16LE(at) + 256;
    case 2: return start.readUInt32LE(at);
    default: return Number(start.readBigUInt64LE(at));
  }
}

/** The size of the plain file a compressed one holds. Throws when it is no such file, or does not say. */
export function plainSizeOf(compressed: string): number {
  const start = Buffer.alloc(SIZE_BYTES);
  const fd = openSync(compressed, "r");
  try {
    const size = plainSize(start.subarray(0, readSync(fd, start, 0, SIZE_BYTES, 0)));
    if (size === null) throw new Error("does not say how long the conversation it holds is");
    return size;
  } finally {
    closeSync(fd);
  }
}

/**
 * Whether two dates of a conversation are one: the app gives a file's date on in whole milliseconds, which the disk may
 * keep as a little under.
 */
export const sameDate = (a: number, b: number): boolean => Math.abs(a - b) < 2;

/** Writes the plain file a compressed one holds to `to`, which is not left half-written. */
export async function decompressTo(compressed: string, to: string): Promise<void> {
  try {
    await pipeline(createReadStream(compressed), createZstdDecompress(), createWriteStream(to));
  } catch (error) {
    await rm(to, { force: true });
    throw error;
  }
}
