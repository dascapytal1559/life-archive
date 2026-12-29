// How the transcripts keep a SQLite store night after night without a whole copy of it each time (docs/data.md's "Every
// LLM transcript"): T3 Code's is 9 GB, 1 GB compressed, and few of its two million pages change in a day.
//
// A version of a database is stored in one of two ways, told by its file's name:
//
//   <path>.changed-<n>.zst          the whole database, which `zstd -dc` gives back (<path>.zst for the first version)
//   <path>.changed-<n>.pages.zst    only the pages that differ from the version before
//
// A version of pages is read by laying it, and every one between, over the nearest whole version below it: that whole
// one and those after it are a chain, whose files are useless without the ones before them. The names alone say what
// a chain is, so it reads the same here and in a folder restored from the NAS, with no index.
//
// The decompressed .pages file is, in order:
//   - one line of JSON ending in a newline: {"page":4096,"size":<bytes of the whole database at this version>}
//   - for each page that differs, in rising order: its number from 0 (4 bytes, big-endian), then its 4096 bytes (the
//     last page of a file that is not a multiple of 4096 is padded with zeros)
//   - 0xffffffff (4 bytes), then the SHA-256 of the whole database at this version (32 bytes)
//
// This needs a copy whose pages are where the tool's file has them: SQLite's online backup, never VACUUM INTO, which
// moves them all (of two nights' vacuumed copies of T3's, 99% of the pages differed).

import { createHash, type Hash } from "node:crypto";
import { createReadStream, createWriteStream, existsSync } from "node:fs";
import { type FileHandle, mkdir, open, rename, rm, stat } from "node:fs/promises";
import { dirname } from "node:path";
import { backup, DatabaseSync } from "node:sqlite";
import { pipeline as pipe } from "node:stream";
import { pipeline } from "node:stream/promises";
import { constants, createZstdCompress, createZstdDecompress, type ZstdDecompress } from "node:zlib";

const PAGE = 4096;
const BLOCK = 256 * PAGE;
/** The page number that ends a .pages file: past any a SQLite file can have. */
const END = 0xffffffff;
/**
 * The most differences kept over one whole copy. Reading a version opens its whole chain at once, and one damaged file
 * takes every later version of its chain with it.
 */
export const MAX_DIFFERENCES = 90;
/** Under this many stored bytes a whole copy costs little, and `zstd -dc` alone gives it back. */
const SMALL = 100_000;
/** sqlite3_backup_step's pages a step: the whole file in one, as a write between two steps starts the copy again. */
const ALL_PAGES = 0x7fffffff;

/** Where a version of a file is stored whole: `store` is its path in the source's folder, without .zst. */
export function versionFile(store: string, version: number): string {
  return version === 1 ? `${store}.zst` : `${store}.changed-${version - 1}.zst`;
}

/** Where a version of a database is stored as the pages that differ from the one before it. */
export const pagesFile = (store: string, version: number): string => `${store}.changed-${version - 1}.pages.zst`;

/** The file a version is stored in, whichever way it was; versionFile's when neither is here. */
export function storedFile(store: string, version: number): string {
  const pages = pagesFile(store, version);
  return version > 1 && existsSync(pages) ? pages : versionFile(store, version);
}

/** The files a version is read from: a whole one, and the differences laid over it in order. */
interface Chain {
  wholeVersion: number;
  whole: string;
  differences: string[];
}

export function chainOf(store: string, version: number): Chain {
  const differences: string[] = [];
  let at = version;
  for (; at > 1 && existsSync(pagesFile(store, at)); at--) differences.unshift(pagesFile(store, at));
  return { wholeVersion: at, whole: versionFile(store, at), differences };
}

/** A stored file's bytes, decompressed as they are asked for. */
class Bytes {
  readonly #stream: ZstdDecompress;
  readonly #chunks: AsyncIterator<Buffer>;
  #held: Buffer = Buffer.alloc(0);

  constructor(file: string) {
    this.#stream = createZstdDecompress();
    // An error of either stream reaches whoever reads, through the decompressor this destroys.
    pipe(createReadStream(file), this.#stream, () => {});
    this.#chunks = this.#stream[Symbol.asyncIterator]() as AsyncIterator<Buffer>;
  }

  /** The next `count` bytes; fewer only at the file's end. */
  async take(count: number): Promise<Buffer> {
    const parts: Buffer[] = [];
    for (let need = count; need > 0; ) {
      if (this.#held.length === 0) {
        const next = await this.#chunks.next();
        if (next.done) break;
        this.#held = next.value;
      }
      const part = this.#held.subarray(0, need);
      this.#held = this.#held.subarray(part.length);
      parts.push(part);
      need -= part.length;
    }
    return parts.length === 1 ? parts[0] : Buffer.concat(parts);
  }

  close(): void {
    this.#stream.destroy();
  }
}

/** One .pages file, read in step with the version it is laid over. */
class Differences {
  readonly #bytes: Bytes;
  readonly #file: string;
  size = 0;
  #next = 0;

  private constructor(file: string) {
    this.#file = file;
    this.#bytes = new Bytes(file);
  }

  static async open(file: string): Promise<Differences> {
    const opened = new Differences(file);
    try {
      let line = "";
      for (let byte = await opened.#exactly(1); byte[0] !== 0x0a; byte = await opened.#exactly(1)) line += String.fromCharCode(byte[0]);
      const head = JSON.parse(line) as { page: number; size: number };
      if (head.page !== PAGE) throw new Error(`${file} is in pages of ${head.page} bytes, not ${PAGE}`);
      opened.size = head.size;
      opened.#next = (await opened.#exactly(4)).readUInt32BE(0);
      return opened;
    } catch (error) {
      opened.close();
      throw error;
    }
  }

  async #exactly(count: number): Promise<Buffer> {
    const taken = await this.#bytes.take(count);
    if (taken.length < count) throw new Error(`${this.#file} is cut short`);
    return taken;
  }

  /** Lays the pages that fall in `block`, which starts at byte `at` of the database, over it. */
  async layOver(block: Buffer, at: number): Promise<void> {
    while (this.#next !== END && this.#next * PAGE < at + block.length) {
      const page = await this.#exactly(PAGE);
      page.copy(block, this.#next * PAGE - at);
      this.#next = (await this.#exactly(4)).readUInt32BE(0);
    }
  }

  /** The SHA-256 of the version, once every page has been laid. */
  async sha256(): Promise<string> {
    if (this.#next !== END) throw new Error(`${this.#file} holds pages past its end`);
    return (await this.#exactly(32)).toString("hex");
  }

  close(): void {
    this.#bytes.close();
  }
}

/** A stored version of a database, given back a block at a time. */
class Version {
  readonly #whole: Bytes;
  readonly #differences: Differences[];
  readonly #hash: Hash = createHash("sha256");
  #at = 0;

  private constructor(whole: Bytes, differences: Differences[]) {
    this.#whole = whole;
    this.#differences = differences;
  }

  static async open(chain: Chain): Promise<Version> {
    const version = new Version(new Bytes(chain.whole), []);
    try {
      for (const file of chain.differences) version.#differences.push(await Differences.open(file));
      return version;
    } catch (error) {
      version.close();
      throw error;
    }
  }

  /** The next BLOCK bytes: fewer only at the end, then none. */
  async next(): Promise<Buffer> {
    let block = await this.#whole.take(BLOCK);
    const newest = this.#differences.at(-1);
    if (newest) {
      const length = Math.max(0, Math.min(BLOCK, newest.size - this.#at));
      if (block.length !== length) block = Buffer.concat([block], length);
      for (const one of this.#differences) await one.layOver(block, this.#at);
    }
    this.#at += block.length;
    this.#hash.update(block);
    return block;
  }

  /** Once next() has given none: the SHA-256 of what it gave, which must be what its newest difference says. */
  async sha256(): Promise<string> {
    const given = this.#hash.digest("hex");
    const said = await this.#differences.at(-1)?.sha256();
    if (said !== undefined && said !== given) throw new Error("the stored differences do not give back the bytes they were taken from");
    return given;
  }

  close(): void {
    this.#whole.close();
    for (const one of this.#differences) one.close();
  }
}

/** Reads a stored version of a database whole, each block given to `to`: its size and SHA-256. */
export async function readVersion(store: string, version: number, to: (block: Buffer) => Promise<unknown> | void = () => {}): Promise<{ size: number; sha256: string }> {
  const stored = await Version.open(chainOf(store, version));
  try {
    let size = 0;
    for (let block = await stored.next(); block.length > 0; block = await stored.next()) {
      size += block.length;
      await to(block);
    }
    return { size, sha256: await stored.sha256() };
  } finally {
    stored.close();
  }
}

/** The database a stored file (`<path>[.changed-<n>][.pages].zst`) is a version of, written to `to`, which must not exist. */
export async function restoreVersion(file: string, to: string): Promise<{ size: number; sha256: string }> {
  const named = /^(.+?)(?:\.changed-(\d+)(?:\.pages)?)?\.zst$/.exec(file);
  if (!named) throw new Error(`${file} is not a stored version's name (<path>.zst, <path>.changed-<n>.zst or <path>.changed-<n>.pages.zst)`);
  if (!existsSync(file)) throw new Error(`there is no ${file}`);
  const out = await open(to, "wx");
  try {
    const read = await readVersion(named[1], named[2] === undefined ? 1 : Number(named[2]) + 1, (block) => out.writeFile(block));
    await out.sync();
    await out.close();
    return read;
  } catch (error) {
    await out.close().catch(() => {});
    await rm(to, { force: true });
    throw error;
  }
}

/** A checked copy of the database `file` at `copy`, each page where the tool's own file has it (see the top). */
export async function pageCopy(file: string, copy: string): Promise<void> {
  const source = new DatabaseSync(file, { readOnly: true, timeout: 10_000 });
  try {
    await backup(source, copy, { rate: ALL_PAGES });
  } finally {
    source.close();
  }
  const db = new DatabaseSync(copy, { readOnly: true });
  let said: string;
  try {
    said = (db.prepare("PRAGMA integrity_check").all() as { integrity_check: string }[]).map((row) => row.integrity_check).join("\n");
  } finally {
    db.close();
  }
  if (said !== "ok") throw new Error(`the copy failed its integrity check, so it was not kept:\n${said}`);
}

/** Deletes a copy pageCopy made, and what SQLite leaves beside one of a database in WAL mode once it has been opened. */
export async function dropCopy(copy: string): Promise<void> {
  for (const end of ["", "-wal", "-shm", "-journal"]) await rm(`${copy}${end}`, { force: true });
}

export type Kept =
  /** No page differs: nothing written. */
  | { as: "same" }
  /** The pages that differ are stored as the next version. */
  | { as: "pages"; size: number; sha256: string; stored: number }
  /** Nothing written: the next version is to be a whole copy; `damaged` when that is because the stored one cannot be read back. */
  | { as: "whole"; damaged?: string };

/**
 * Stores the database copy `copy` as the pages that differ from version `version`, whose SHA-256 is `sha256`, unless a
 * whole copy is the better keep: when the last one is SMALL, when the chain's differences would together reach its whole
 * copy's size (as after the tool vacuums its file), when there are MAX_DIFFERENCES of them, or when the stored version no
 * longer gives back what was taken, which this reads it whole to know.
 */
export async function keepPages(copy: string, store: string, version: number, sha256: string): Promise<Kept> {
  const chain = chainOf(store, version);
  if (chain.differences.length >= MAX_DIFFERENCES) return { as: "whole" };
  const wholeBytes = await stat(chain.whole).then((info) => info.size, () => null);
  if (wholeBytes === null) return { as: "whole", damaged: `${chain.whole} is not here` };
  if (wholeBytes < SMALL) return { as: "whole" };
  const target = pagesFile(store, version + 1);
  const partial = `${target}.partial`;
  await mkdir(dirname(target), { recursive: true });
  const handle = await open(copy, "r");
  let before: Version | undefined;
  /** Set only by what reads the stored version, so a full disk or an unreadable copy is never taken for damage. */
  let damaged: string | undefined;
  const reading = <A>(work: Promise<A>): Promise<A> =>
    work.catch((error: Error) => {
      damaged = error.message;
      throw error;
    });
  try {
    const { size } = await handle.stat();
    const stored = (before = await reading(Version.open(chain)));
    const taken = createHash("sha256");
    const compared = { pages: 0, sizeBefore: 0, sha256: "" };
    await pipeline(
      async function* () {
        yield Buffer.from(`${JSON.stringify({ page: PAGE, size })}\n`);
        for (let at = 0, ended = false; !ended || at < size; at += BLOCK) {
          const was: Buffer = ended ? Buffer.alloc(0) : await reading(stored.next());
          ended = was.length < BLOCK;
          compared.sizeBefore += was.length;
          const is = await blockAt(handle, at, size);
          taken.update(is);
          for (let in_ = 0; in_ < is.length; in_ += PAGE) {
            const page = is.subarray(in_, in_ + PAGE);
            if (page.equals(was.subarray(in_, in_ + page.length))) continue;
            compared.pages++;
            const record = Buffer.alloc(4 + PAGE);
            record.writeUInt32BE((at + in_) / PAGE, 0);
            page.copy(record, 4);
            yield record;
          }
        }
        // next() has given a short block or none; a version that ends on a block's edge still owes its none.
        while ((await reading(stored.next())).length > 0);
        const read = await reading(stored.sha256());
        if (read !== sha256) {
          damaged = "it does not give back the bytes its index records";
          throw new Error(damaged);
        }
        const end = Buffer.alloc(4);
        end.writeUInt32BE(END, 0);
        compared.sha256 = taken.digest("hex");
        yield Buffer.concat([end, Buffer.from(compared.sha256, "hex")]);
      },
      createZstdCompress({ params: { [constants.ZSTD_c_compressionLevel]: 9, [constants.ZSTD_c_checksumFlag]: 1 } }),
      createWriteStream(partial, { flush: true }),
    );
    if (compared.pages === 0 && compared.sizeBefore === size) return { as: "same" };
    const bytes = (await stat(partial)).size;
    let together = bytes;
    for (const file of chain.differences) together += (await stat(file)).size;
    if (together >= wholeBytes) return { as: "whole" };
    // What a pass stopped before its index was saved left under this version's other name would hide this one.
    await rm(versionFile(store, version + 1), { force: true });
    await rename(partial, target);
    return { as: "pages", size, sha256: compared.sha256, stored: bytes };
  } catch (error) {
    if (damaged === undefined) throw error;
    return { as: "whole", damaged };
  } finally {
    before?.close();
    await handle.close();
    await rm(partial, { force: true });
  }
}

/** The bytes of an open file's block at `at`, whole unless the file ends in it. */
async function blockAt(handle: FileHandle, at: number, size: number): Promise<Buffer> {
  const block = Buffer.allocUnsafe(Math.max(0, Math.min(BLOCK, size - at)));
  for (let filled = 0; filled < block.length; ) {
    const { bytesRead } = await handle.read(block, filled, block.length - filled, at + filled);
    if (bytesRead === 0) throw new Error("the copy got shorter while it was read");
    filled += bytesRead;
  }
  return block;
}
