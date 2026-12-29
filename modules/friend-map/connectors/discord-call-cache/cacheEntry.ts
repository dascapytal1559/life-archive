// Chromium Simple Cache v5. Stream 1 is the response body. The final footer locates it
// without decoding the response headers, which can contain authentication data.
import { constants, type FileHandle, open } from "node:fs/promises";
import { brotliDecompressSync, crc32, gunzipSync, zstdDecompressSync } from "node:zlib";

const HEADER_SIZE = 24;
const FOOTER_SIZE = 24;
const MAX_BODY = 8 * 1024 * 1024;
const INITIAL_MAGIC = 0xfcfb6d1ba7725c30n;
const FINAL_MAGIC = 0xf4fa6f45970d41d8n;
const HAS_CRC = 1;
const HAS_KEY_HASH = 2;

const API = /(?:^|[ /])https:\/\/(?:(?:canary|ptb)\.)?discord(?:app)?\.com\/api(?:\/v\d+)?\/(channels\/\d+(?:\/messages(?:\/\d+)?)?|users\/@me\/channels)(?:\?[^\s\0]*)?$/;

async function bytesAt(file: FileHandle, length: number, position: number): Promise<Buffer> {
  const buffer = Buffer.allocUnsafe(length);
  if ((await file.read(buffer, 0, length, position)).bytesRead !== length) throw new Error("incomplete cache entry");
  return buffer;
}

/**
 * The body's JSON, as the cache keeps it: as the server sent it, so encoded as the response said (gzip and zstd known by
 * their first bytes; brotli, which has none, tried when the body is not JSON as it is).
 */
function payloadOf(body: Buffer): unknown {
  const limit = { maxOutputLength: MAX_BODY };
  if (body[0] === 0x1f && body[1] === 0x8b) return JSON.parse(gunzipSync(body, limit).toString("utf8"));
  if (body.length >= 4 && body.readUInt32LE(0) === 0xfd2fb528) return JSON.parse(zstdDecompressSync(body, limit).toString("utf8"));
  try {
    return JSON.parse(body.toString("utf8"));
  } catch {
    return JSON.parse(brotliDecompressSync(body, limit).toString("utf8"));
  }
}

export interface CacheEntry {
  endpoint: string;
  modifiedAt: number;
  payload: unknown;
}

export async function readCacheEntry(path: string): Promise<CacheEntry | null> {
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const info = await file.stat();
    if (!info.isFile() || info.size < HEADER_SIZE + 2 * FOOTER_SIZE || info.size > MAX_BODY) return null;
    const header = await bytesAt(file, HEADER_SIZE, 0);
    if (header.readBigUInt64LE(0) !== INITIAL_MAGIC || header.readUInt32LE(8) !== 5) return null;
    const keyLength = header.readUInt32LE(12);
    if (keyLength > 4096 || HEADER_SIZE + keyLength + 2 * FOOTER_SIZE > info.size) return null;
    const key = await bytesAt(file, keyLength, HEADER_SIZE);
    const endpoint = API.exec(key.toString("ascii"))?.[1];
    if (!endpoint) return null;
    const lastFooter = await bytesAt(file, FOOTER_SIZE, info.size - FOOTER_SIZE);
    if (lastFooter.readBigUInt64LE(0) !== FINAL_MAGIC) throw new Error("cache metadata footer is incomplete");
    const keyHashSize = lastFooter.readUInt32LE(8) & HAS_KEY_HASH ? 32 : 0;
    const bodyEnd = info.size - 2 * FOOTER_SIZE - keyHashSize - lastFooter.readUInt32LE(16);
    const bodyStart = HEADER_SIZE + keyLength;
    if (bodyEnd < bodyStart) throw new Error("cache body is out of bounds");
    const bodyFooter = await bytesAt(file, FOOTER_SIZE, bodyEnd);
    if (bodyFooter.readBigUInt64LE(0) !== FINAL_MAGIC) throw new Error("cache body footer is incomplete");
    const body = await bytesAt(file, bodyEnd - bodyStart, bodyStart);
    if ((bodyFooter.readUInt32LE(8) & HAS_CRC) && bodyFooter.readUInt32LE(12) !== crc32(body)) throw new Error("cache body checksum failed");
    return { endpoint, modifiedAt: info.mtimeMs, payload: payloadOf(body) };
  } finally {
    await file.close();
  }
}
