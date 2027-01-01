// What a stored transcript (transcripts.ts) gives back: its bytes, and a session's lines.

import { readFileSync } from "node:fs";
import { zstdDecompressSync } from "node:zlib";

/** The bytes a stored file gives back: each zstd frame in it decompressed in turn (node:zlib reads only a file's first). */
export function storedBytes(file: string): Buffer {
  const data = readFileSync(file);
  const parts: Buffer[] = [];
  for (let at = 0; at < data.length; ) {
    const end = frameEnd(data, at);
    if (data.readUInt32LE(at) === ZSTD_MAGIC) parts.push(zstdDecompressSync(data.subarray(at, end)));
    at = end;
  }
  return Buffer.concat(parts);
}

/** The lines of the session a stored file keeps: its bytes, read out of zstd once more for a rollout Codex had rewritten as .jsonl.zst before it was taken. */
export function storedSession(file: string): Buffer {
  const bytes = storedBytes(file);
  return /\.zst(?:\.changed-\d+)?\.zst$/.test(file) ? zstdDecompressSync(bytes) : bytes;
}

const ZSTD_MAGIC = 0xfd2fb528;

/** Where the zstd frame at `at` ends (RFC 8878: its header, its blocks, its checksum); a skippable frame by its length. */
function frameEnd(data: Buffer, at: number): number {
  const magic = data.readUInt32LE(at);
  if (magic >>> 4 === 0x184d2a5) return at + 8 + data.readUInt32LE(at + 4);
  if (magic !== ZSTD_MAGIC) throw new Error(`no zstd frame at byte ${at}`);
  const descriptor = data[at + 4];
  const single = (descriptor >> 5) & 1;
  let p = at + 5 + (single ? 0 : 1) + [0, 1, 2, 4][descriptor & 3] + [single, 2, 4, 8][descriptor >> 6];
  for (let last = 0; !last; ) {
    const header = data.readUIntLE(p, 3);
    last = header & 1;
    p += 3 + (((header >> 1) & 3) === 1 ? 1 : header >>> 3);
  }
  if (p > data.length) throw new Error(`the zstd frame at byte ${at} is cut short`);
  return p + ((descriptor >> 2) & 1 ? 4 : 0);
}
