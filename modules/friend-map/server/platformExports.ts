// Unpacks an export where it lies (`npm run archive -- exports unpack`): an export is kept as it came, one folder per
// platform and export date (data/platform-exports/<platform>/<export date>/), and its media are read from there as
// files, so a download's zips are unpacked beside themselves. Nothing here deletes anything (prune.ts removes what
// nothing needs, exportsLeave.ts what the NAS holds).

import { createWriteStream } from "node:fs";
import { mkdir, readdir, rename, rm, stat } from "node:fs/promises";
import { dirname, join, relative, resolve, sep } from "node:path";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { crc32 } from "node:zlib";
import { type ZipEntry, ZipFile } from "life-archive/sdk/server.ts";

export interface UnpackCounts {
  zips: number;
  /** Files written. */
  written: number;
  writtenBytes: number;
  /** Files already there with the same size, left as they are (an earlier unpack, or a file repeated in several parts). */
  present: number;
  /** Files already there with a different size, left as they are (the first part's kept). */
  differ: number;
}

/**
 * Unpacks every zip at the top of an export's folder into that folder, where
 * the zips' files then lie as the export has them (a Meta download's parts
 * together make one tree). A zip stored at the top of a zip is more of the
 * export, as Meta's parts carry one, and is unpacked too. Each file is
 * written whole or not at all (through a hidden temporary file), checked
 * against the zip's checksum, and never written over: running it again
 * writes only what is missing. The zips stay.
 */
export async function unpackExport(folder: string, onProgress?: (done: number, total: number, name: string) => void): Promise<UnpackCounts> {
  const root = resolve(folder);
  const counts: UnpackCounts = { zips: 0, written: 0, writtenBytes: 0, present: 0, differ: 0 };
  const zips = (await readdir(root)).filter((name) => name.toLowerCase().endsWith(".zip") && !name.startsWith(".")).sort();
  for (const [i, name] of zips.entries()) {
    onProgress?.(i, zips.length, name);
    const zip = await ZipFile.open(join(root, name));
    try {
      await unpackZip(zip, root, name, counts);
    } finally {
      await zip.close();
    }
  }
  onProgress?.(zips.length, zips.length, "");
  return counts;
}

async function unpackZip(zip: ZipFile, root: string, label: string, counts: UnpackCounts): Promise<void> {
  counts.zips++;
  for (const entry of zip.entries) {
    if (entry.name.endsWith("/")) continue;
    const target = resolve(root, entry.name);
    const inside = relative(root, target);
    if (inside === "" || inside.startsWith("..") || inside.split(sep).includes("..")) {
      throw new Error(`${label} has an entry that would land outside the export's folder; nothing more unpacked`);
    }
    if (!entry.name.includes("/") && entry.name.toLowerCase().endsWith(".zip") && entry.method === 0 && entry.size > 0) {
      const nested = await zip.openNested(entry);
      try {
        await unpackZip(nested, root, `${entry.name} in ${label}`, counts);
      } finally {
        await nested.close();
      }
      continue;
    }
    const there = await stat(target).catch(() => null);
    if (there) {
      if (there.size === entry.size) counts.present++;
      else counts.differ++;
      continue;
    }
    await writeEntry(zip, entry, target, label);
    counts.written++;
    counts.writtenBytes += entry.size;
  }
}

/** Writes one entry to `target` through a temporary file beside it, checked against the zip's CRC-32 and size. */
async function writeEntry(zip: ZipFile, entry: ZipEntry, target: string, label: string): Promise<void> {
  await mkdir(dirname(target), { recursive: true });
  const temporary = join(dirname(target), `.unpacking-${process.pid}-${Math.random().toString(16).slice(2)}`);
  let crc = 0;
  let size = 0;
  const check = new Transform({
    transform(chunk: Buffer, _encoding, done) {
      crc = crc32(chunk, crc);
      size += chunk.length;
      done(null, chunk);
    },
  });
  try {
    await pipeline(await zip.stream(entry), check, createWriteStream(temporary, { flags: "wx" }));
    if (size !== entry.size || crc >>> 0 !== entry.crc32 >>> 0) throw new Error(`${entry.name} in ${label} does not match its checksum; nothing more unpacked`);
    await rename(temporary, target);
  } finally {
    await rm(temporary, { force: true });
  }
}
