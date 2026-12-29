// The media warehouse: friend map's chat media, one file per distinct content, beside the message database, as the
// database is the warehouse of messages:
//
//   modules/friend-map/media/<first two hex digits>/<sha256>
//
// A file's name is the SHA-256 of its bytes and it has no extension, so a content is exactly one file and anyone can
// check one without the database: hash it and compare with its name. A file is written once, whole (under a temporary
// name in .incoming/, read back through SHA-256, then renamed), and never changed or replaced. What each file is (its
// type, the import that first brought it, where it lay in that export) is the `media` table's, in archive.sqlite.
//
// The bytes are streamed through a hash and never decoded, rendered or inspected. The warehouse is sensitive, as the
// chats are; the only way to a file's bytes is the server's attachment route, which keeps each read in the trail.
//
// This file is shared by the module's server and its connectors' processes (a live bridge stores straight into the
// warehouse: keepDownloaded), so it imports nothing of the server's.

import { createHash, randomBytes } from "node:crypto";
import { constants, createReadStream, statSync } from "node:fs";
import { chmod, copyFile, mkdir, readdir, rename, rm, stat } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { Readable } from "node:stream";
import { keepByHash, type StoredMedia } from "life-archive/sdk/connector.ts";

/** The warehouse's folder, in the module's folder of the archive's folder. */
export const MEDIA_FOLDER = "media";
/** Where a file is written before it takes its name: hidden, so nothing that walks the warehouse sees it. */
export const INCOMING_FOLDER = ".incoming";
/** A file in .incoming this old was left by a process that stopped: no copy takes this long. */
const STALE_INCOMING_MS = 24 * 60 * 60_000;

const SHA256 = /^[0-9a-f]{64}$/;

/** The warehouse of the archive in `dataDir`. */
export const mediaFolder = (dataDir: string): string => join(dataDir, "modules", "friend-map", MEDIA_FOLDER);

/** Where the file of content `sha256` is in the warehouse `folder`: worked out from the hash alone. */
export function mediaFile(folder: string, sha256: string): string {
  if (!SHA256.test(sha256)) throw new Error("a media file is named by a sha256 hex digest");
  return join(folder, sha256.slice(0, 2), sha256);
}

/** The SHA-256 of a file's bytes, streamed. */
export async function sha256OfFile(path: string): Promise<string> {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path, { highWaterMark: 1 << 20 })) hash.update(chunk as Buffer);
  return hash.digest("hex");
}

/** Whether the warehouse holds content `sha256` at `size` bytes, by its file's size alone (a full check hashes it: verifyWarehouse). */
export function holdsSync(folder: string, sha256: string, size: number): boolean {
  return statSync(mediaFile(folder, sha256), { throwIfNoEntry: false })?.size === size;
}

/**
 * Copies the file at `from` into the warehouse as content `sha256`: a reflink where Node can make one (Linux; a full
 * copy on macOS and elsewhere), read back through SHA-256 and compared before it takes its name. Whether it was new: a file already
 * there is left as it is, and one of another size is an error, for the warehouse never replaces a file.
 */
export async function keepFile(folder: string, from: string, { sha256, size }: { sha256: string; size: number }): Promise<boolean> {
  const target = mediaFile(folder, sha256);
  const there = await stat(target).catch(() => null);
  if (there) {
    if (there.size !== size) throw new Error(`the warehouse's file for ${sha256} is ${there.size} bytes, and its content is ${size}: run the warehouse's check`);
    return false;
  }
  const incoming = join(folder, INCOMING_FOLDER);
  await mkdir(incoming, { recursive: true });
  const temporary = join(incoming, randomBytes(8).toString("hex"));
  try {
    await copyFile(from, temporary, constants.COPYFILE_FICLONE);
    const copied = await sha256OfFile(temporary);
    if (copied !== sha256) throw new Error(`the copy of a file for ${sha256} hashed as ${copied}: nothing was put in the warehouse`);
    // Read-only, its owner's alone: a file here is never changed.
    await chmod(temporary, 0o400);
    await mkdir(dirname(target), { recursive: true });
    await rename(temporary, target);
    return true;
  } finally {
    await rm(temporary, { force: true });
  }
}

/**
 * Keeps what a live bridge downloads (a MediaLedger's way of keeping, the bridge's process writing straight into the
 * warehouse): its path from the warehouse is <xx>/<sha256>. Written whole and hashed as it is written.
 */
export async function keepDownloaded(folder: string, _platform: string, bytes: Readable): Promise<StoredMedia> {
  const stored = await keepByHash(folder, bytes, "", join(folder, INCOMING_FOLDER));
  await chmod(join(folder, stored.path), 0o400);
  return stored;
}

/** Every file in the warehouse, by its name: its hash and size. Hidden folders (.incoming, .ledger) are not its files. */
export async function* warehouseFiles(folder: string): AsyncGenerator<{ sha256: string; size: number; path: string }> {
  const prefixes = (await readdir(folder, { withFileTypes: true }).catch(() => [])).filter((e) => e.isDirectory() && /^[0-9a-f]{2}$/.test(e.name)).map((e) => e.name).sort();
  for (const prefix of prefixes) {
    for (const entry of (await readdir(join(folder, prefix), { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
      if (!entry.isFile()) continue;
      const path = join(folder, prefix, entry.name);
      yield { sha256: entry.name, size: (await stat(path)).size, path };
    }
  }
}

/** What a full check of the warehouse found. */
export interface WarehouseCheck {
  /** Files read through SHA-256, and their bytes. */
  files: number;
  bytes: number;
  /** Files whose bytes do not hash to their name, by name. */
  damaged: string[];
  /** Files whose name is not a sha256, or that sit under the wrong two digits. */
  misnamed: string[];
  /** The contents read and found whole. */
  whole: string[];
}

/** Reads every file of the warehouse through SHA-256 and compares it with its name; it never opens one as anything but bytes. */
export async function verifyWarehouse(folder: string, onProgress?: (files: number, bytes: number) => void): Promise<WarehouseCheck> {
  const check: WarehouseCheck = { files: 0, bytes: 0, damaged: [], misnamed: [], whole: [] };
  for await (const file of warehouseFiles(folder)) {
    if (!SHA256.test(file.sha256) || dirname(file.path).split(/[/\\]/).at(-1) !== file.sha256.slice(0, 2)) {
      check.misnamed.push(file.path.slice(folder.length + 1));
      continue;
    }
    if ((await sha256OfFile(file.path)) === file.sha256) check.whole.push(file.sha256);
    else check.damaged.push(file.sha256);
    check.files++;
    check.bytes += file.size;
    if (check.files % 5000 === 0) onProgress?.(check.files, check.bytes);
  }
  return check;
}

/** Removes what a stopped process left in .incoming (a day old or more); a file there is never anything's only copy. */
export async function clearStaleIncoming(folder: string, now = Date.now()): Promise<number> {
  const incoming = join(folder, INCOMING_FOLDER);
  let removed = 0;
  for (const name of await readdir(incoming).catch(() => [] as string[])) {
    const path = join(incoming, name);
    const info = await stat(path).catch(() => null);
    if (!info || now - info.mtimeMs < STALE_INCOMING_MS) continue;
    await rm(path, { recursive: true, force: true });
    removed++;
  }
  return removed;
}
