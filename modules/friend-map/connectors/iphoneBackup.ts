// An iPhone backup as Finder or libimobiledevice's idevicebackup2 writes it. Manifest.db lists every file it holds
// (table Files: fileID, domain, relativePath, flags, where flags 1 is a file, and file, its record), and keeps each
// file at <first two hex digits of fileID>/<fileID>, fileID being the SHA-1 of "<domain>-<relativePath>".
// Status.plist says when it was taken, and its SnapshotState whether the backup finished; Manifest.plist whether it
// is encrypted.
//
// An encrypted backup ("Encrypt local backup" in Finder) is read with its password (backupCrypto.ts): Manifest.db is
// decrypted into the work folder, and each file taken out is decrypted where it is put. It holds what an
// unencrypted one leaves out, the phone's call history among it. The password is asked for only when the backup is
// encrypted, used, and never kept, printed or logged.
//
// Finder keeps each device's backup in ~/Library/Application Support/MobileSync/Backup/<device id>/,
// and a later backup brings that one up to date in place (finderBackup finds it).
//
// The backup is a folder on this Mac, or one on another machine reached by ssh
// ("nas:/share/.../<device id>"), such as a NAS, which has no
// SQLite of its own: Manifest.db is copied to the work folder here and read
// there, and the files chosen come over in one tar stream. The backup itself is
// only read, never written to.
//
// The work folder, where what is read of a backup is copied and decrypted, is in the archive's own folder, never the
// system's temporary one (./workFolder.ts): removed once the backup is closed, and one a stopped process left removed
// by the next opening.

import { spawn } from "node:child_process";
import { once } from "node:events";
import { createWriteStream } from "node:fs";
import { copyFile, mkdir, readdir, readFile, rename, rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { finished } from "node:stream/promises";
import { isFile } from "./appDb.ts";
import { decryptFileInPlace, type FileKey, fileKeyOf, parseKeybag, unlockKeybag, unwrapStoredKey } from "./backupCrypto.ts";
import { isBinaryPlist, plistField, readBinaryPlist } from "./binaryPlist.ts";
import { mediaFolder } from "../mediaStore.ts";
import { openWorkFolder } from "life-archive/sdk/server.ts";
import { workFolders } from "./workFolder.ts";

export interface BackupFile {
  fileID: string;
  /** The file's path in its domain, e.g. Documents/<md5>/DB/MM.sqlite. */
  relativePath: string;
  /** In an encrypted backup, the file's own key (null for one kept unencrypted, an empty file); absent in an unencrypted one. */
  key?: FileKey | null;
}

export interface OpenOptions {
  /** The backup's password, asked for only when the backup is encrypted (backupPassword.ts). */
  password?: () => Promise<string>;
}

/** The backup is encrypted, and no password was given to open it. */
export class BackupNeedsPassword extends Error {}

/** The backup has not finished: one under way, or one that stopped (its Status.plist's SnapshotState). */
export class BackupUnfinished extends Error {}

const FLAG_FILE = 1;

export class IphoneBackup {
  /** When the backup was taken (Status.plist's Date), in milliseconds. */
  readonly takenAt: number;
  /** Whether it is encrypted, so holds what an unencrypted backup leaves out (the phone's call history among it). */
  readonly encrypted: boolean;
  /** The folder it was opened in, removed with it: where what is worked out of it is copied. */
  readonly work: string;
  private readonly where: Location;
  private readonly manifest: DatabaseSync;
  /** An encrypted backup's class keys, by protection class; null for an unencrypted one. */
  private readonly classKeys: Map<number, Buffer> | null;

  private constructor(where: Location, work: string, manifest: DatabaseSync, takenAt: number, classKeys: Map<number, Buffer> | null) {
    this.where = where;
    this.work = work;
    this.manifest = manifest;
    this.takenAt = takenAt;
    this.classKeys = classKeys;
    this.encrypted = classKeys !== null;
  }

  /**
   * Opens the backup at `location` (a folder, or host:folder over ssh), copying what it reads into `work`. An encrypted
   * backup is opened with `password` (BackupNeedsPassword without one; WrongBackupPassword when it is not its own).
   */
  static async open(location: string, work: string, options: OpenOptions = {}): Promise<IphoneBackup> {
    const where = parseLocation(location);
    const status = join(work, "Status.plist");
    if (!(await fetch(where, "Status.plist", status))) throw new Error(`${location} has no Status.plist; is it an iPhone backup's folder?`);
    const { takenAt, state } = await readStatus(status);
    if (takenAt === null) throw new Error(`${location}'s Status.plist gives no date it was taken`);
    if (state !== null && state !== "finished") throw new BackupUnfinished(`${location} is a backup that has not finished (${state}): let it finish, or take it again`);
    const plist = join(work, "Manifest.plist");
    if (!(await fetch(where, "Manifest.plist", plist))) throw new Error(`${location} has no Manifest.plist; is it an iPhone backup's folder?`);
    const keys = await manifestKeys(location, await readFile(plist), options);
    const copy = join(work, "Manifest.db");
    if (keys) {
      // Encrypted whole: copied beside, then decrypted into its place.
      const sealed = join(work, "Manifest.db.encrypted");
      if (!(await fetch(where, "Manifest.db", sealed))) throw new Error(`${location} has no Manifest.db; is it an iPhone backup's folder?`);
      // A database is whole pages, never padded.
      await decryptFileInPlace(sealed, keys.classKeys, { stored: keys.manifestKey, size: null }, { unpad: false });
      await rename(sealed, copy);
    } else {
      if (!(await fetch(where, "Manifest.db", copy))) throw new Error(`${location} has no Manifest.db; is it an iPhone backup's folder?`);
      await fetch(where, "Manifest.db-wal", `${copy}-wal`);
    }
    const manifest = new DatabaseSync(copy);
    try {
      const columns = manifest.prepare("PRAGMA table_info(Files)").all().map((row) => String(row.name));
      if (!["fileID", "domain", "relativePath", "flags"].every((column) => columns.includes(column))) {
        throw new Error("it has no Files table with fileID, domain, relativePath and flags");
      }
    } catch (error) {
      manifest.close();
      throw new Error(`${location}'s Manifest.db cannot be read (${(error as Error).message})${keys ? "" : "; if the backup is encrypted, its Manifest.plist does not say so"}`);
    }
    return new IphoneBackup(where, work, manifest, takenAt, keys?.classKeys ?? null);
  }

  /** The files (not folders or links) the backup holds of one app's domain, such as AppDomain-com.tencent.xin. */
  files(domain: string): BackupFile[] {
    return this.manifest
      .prepare(`SELECT fileID, relativePath${this.encrypted ? ", file" : ""} FROM Files WHERE domain = ? AND flags = ? ORDER BY relativePath`)
      .all(domain, FLAG_FILE)
      .map((row) => this.fileOf(row));
  }

  /** The file the backup holds at `relativePath` of `domain`; null when it lists none there. */
  file(domain: string, relativePath: string): BackupFile | null {
    const row = this.manifest
      .prepare(`SELECT fileID, relativePath${this.encrypted ? ", file" : ""} FROM Files WHERE domain = ? AND relativePath = ? AND flags = ?`)
      .get(domain, relativePath, FLAG_FILE);
    return row ? this.fileOf(row) : null;
  }

  /** The files the backup holds of `domain` whose path is LIKE `pattern` (SQL's: % for any run, _ for any one). */
  filesLike(domain: string, pattern: string): BackupFile[] {
    return this.manifest
      .prepare(`SELECT fileID, relativePath${this.encrypted ? ", file" : ""} FROM Files WHERE domain = ? AND relativePath LIKE ? AND flags = ? ORDER BY relativePath`)
      .all(domain, pattern, FLAG_FILE)
      .map((row) => this.fileOf(row));
  }

  private fileOf(row: Record<string, unknown>): BackupFile {
    const file: BackupFile = { fileID: String(row.fileID), relativePath: String(row.relativePath) };
    if (this.encrypted) file.key = row.file instanceof Uint8Array ? fileKeyOf(row.file) : null;
    return file;
  }

  /** Decrypts a file just copied to `to`, when the backup is encrypted and the file has a key. */
  private async opened(file: BackupFile, to: string): Promise<void> {
    if (this.classKeys && file.key) await decryptFileInPlace(to, this.classKeys, file.key);
  }

  /**
   * Copies `files` into the folder `into`, each to the path `pathOf` gives it there.
   * Returns the files the backup lists but does not hold.
   */
  async copyOut(files: BackupFile[], into: string, pathOf: (file: BackupFile) => string): Promise<BackupFile[]> {
    const missing: BackupFile[] = [];
    if (this.where.host === null) {
      for (const file of files) {
        const from = join(this.where.path, stored(file));
        if (!(await isFile(from))) {
          missing.push(file);
          continue;
        }
        const to = join(into, pathOf(file));
        await mkdir(dirname(to), { recursive: true });
        await copyFile(from, to);
        await this.opened(file, to);
      }
      return missing;
    }
    // Over ssh: one tar stream of every file into a folder beside `into`, then each moved to its place.
    const incoming = `${into}.incoming`;
    await rm(incoming, { recursive: true, force: true });
    await mkdir(incoming, { recursive: true });
    try {
      const remote = spawn("ssh", ["-o", "BatchMode=yes", this.where.host, `tar -cf - -C ${quote(this.where.path)} --null -T -`], {
        stdio: ["pipe", "pipe", "pipe"],
      });
      const local = spawn("tar", ["-xf", "-", "-C", incoming], { stdio: ["pipe", "ignore", "pipe"] });
      remote.stdout.pipe(local.stdin);
      remote.stdin.end(files.map((file) => `${stored(file)}\0`).join(""));
      const remoteErrors = collect(remote.stderr);
      const localErrors = collect(local.stderr);
      const [[remoteCode], [localCode]] = await Promise.all([once(remote, "close"), once(local, "close")]);
      for (const file of files) {
        if (!(await isFile(join(incoming, stored(file))))) {
          missing.push(file);
          continue;
        }
        const to = join(into, pathOf(file));
        await mkdir(dirname(to), { recursive: true });
        await rename(join(incoming, stored(file)), to);
        await this.opened(file, to);
      }
      // tar fails when a file it was asked for is not there; anything else is an error of its own.
      if (localCode !== 0) throw new Error(`tar here failed: ${localErrors()}`);
      if (remoteCode !== 0 && missing.length === 0) throw new Error(`ssh ${this.where.host} failed: ${remoteErrors()}`);
      return missing;
    } finally {
      await rm(incoming, { recursive: true, force: true });
    }
  }

  close(): void {
    this.manifest.close();
  }
}

/**
 * Opens the backup at `location` in a work folder of its own in the archive in `dataDir` (./workFolder.ts), hands it
 * to `use`, and closes it and removes the folder after, whatever came of it: one opening (one unlocking of an encrypted
 * backup's keys, a few seconds) for all that is taken out of it.
 */
export async function withBackup<T>(location: string, dataDir: string, options: OpenOptions, use: (backup: IphoneBackup) => Promise<T>): Promise<T> {
  const work = await openWorkFolder(workFolders(mediaFolder(dataDir)), "iphone-backup");
  let backup: IphoneBackup | null = null;
  try {
    backup = await IphoneBackup.open(location, work, options);
    return await use(backup);
  } finally {
    backup?.close();
    await rm(work, { recursive: true, force: true });
  }
}

/**
 * An encrypted backup's keys, from its Manifest.plist: the class keys its password opens, and Manifest.db's own key,
 * still wrapped; null for an unencrypted backup.
 */
async function manifestKeys(location: string, plist: Buffer, options: OpenOptions): Promise<{ classKeys: Map<number, Buffer>; manifestKey: Buffer } | null> {
  if (!isBinaryPlist(plist)) {
    // Finder and idevicebackup2 write it binary; an XML one is read only for whether it is encrypted.
    if (/<key>IsEncrypted<\/key>\s*<true\/>/.test(plist.toString("utf8"))) throw new Error(`${location}'s Manifest.plist is not a binary property list, so its keys cannot be read`);
    return null;
  }
  const manifest = readBinaryPlist(plist);
  if (plistField(manifest, "IsEncrypted") !== true) return null;
  const keybag = plistField(manifest, "BackupKeyBag");
  const manifestKey = plistField(manifest, "ManifestKey");
  if (!Buffer.isBuffer(keybag) || !Buffer.isBuffer(manifestKey)) throw new Error(`${location}'s Manifest.plist says it is encrypted but holds no BackupKeyBag or ManifestKey`);
  if (!options.password) throw new BackupNeedsPassword(`${location} is an encrypted backup, and no password was given to open it`);
  const classKeys = await unlockKeybag(parseKeybag(keybag), await options.password());
  // Unwrapped once here, so a key that does not open fails now rather than at the first file.
  unwrapStoredKey(classKeys, manifestKey);
  return { classKeys, manifestKey };
}

/** Where Finder keeps the backups of a home folder's user. */
export function finderBackups(home: string): string {
  return join(home, "Library", "Application Support", "MobileSync", "Backup");
}

/**
 * The backup Finder took last: of the folders in finderBackups(home) holding a Manifest.db (a device's, or an archived
 * copy of one), the one whose Status.plist is newest.
 */
export async function finderBackup(home: string): Promise<string> {
  const folder = finderBackups(home);
  const names = await readdir(folder).catch((error: NodeJS.ErrnoException) => {
    throw new Error(error.code === "ENOENT"
      ? `there is no ${folder}; when it is a link to another disk, is that disk connected?`
      : `could not read ${folder} (${error.message}); the terminal needs Full Disk Access`);
  });
  let newest: { path: string; takenAt: number } | null = null;
  for (const name of names.filter((name) => !name.startsWith("."))) {
    const path = join(folder, name);
    if (!(await isFile(join(path, "Manifest.db"))) || !(await isFile(join(path, "Status.plist")))) continue;
    const { takenAt } = await readStatus(join(path, "Status.plist"));
    if (takenAt !== null && (!newest || takenAt > newest.takenAt)) newest = { path, takenAt };
  }
  if (!newest) throw new Error(`${folder} holds no backup; take one first (modules/friend-map/docs/import-runbook.md, "Taking the backup")`);
  return newest.path;
}

interface Location {
  /** The machine it is on, reached by ssh, or null for this Mac. */
  host: string | null;
  path: string;
}

/** "host:/path" is a folder on another machine; anything else is a folder here. */
function parseLocation(location: string): Location {
  const remote = location.match(/^([^/:]+):(.+)$/);
  return remote ? { host: remote[1], path: remote[2] } : { host: null, path: location };
}

/** Where the backup keeps a file: <xx>/<fileID>. */
function stored(file: BackupFile): string {
  return `${file.fileID.slice(0, 2)}/${file.fileID}`;
}

/** Copies a file at the top of the backup to `to`; false when the backup has none. */
async function fetch(where: Location, name: string, to: string): Promise<boolean> {
  if (where.host === null) {
    const from = join(where.path, name);
    if (!(await isFile(from))) return false;
    await copyFile(from, to);
    return true;
  }
  const file = quote(`${where.path}/${name}`);
  const ssh = spawn("ssh", ["-o", "BatchMode=yes", where.host, `[ -f ${file} ] || exit 3; cat ${file}`], { stdio: ["ignore", "pipe", "pipe"] });
  const out = createWriteStream(to);
  ssh.stdout.pipe(out);
  const errors = collect(ssh.stderr);
  const [code] = await once(ssh, "close");
  await finished(out);
  if (code === 3) {
    await rm(to, { force: true });
    return false;
  }
  if (code !== 0) throw new Error(`ssh ${where.host} failed: ${errors()}`);
  return true;
}

/** What a backup's Status.plist says of it. */
export interface BackupStatus {
  /** When it was taken (its Date), in milliseconds; null when it gives none. */
  takenAt: number | null;
  /** Its SnapshotState ("finished" once the backup finished, "new" while one is under way or after one that stopped); null when it gives none. */
  state: string | null;
}

/**
 * Reads a backup's Status.plist (a file on this Mac): each value null when it gives none, as when there is no such file.
 * A binary one (as a backup writes it) is read here, on any system; an XML one with macOS's plutil, and off macOS gives
 * nothing.
 */
export async function readStatus(file: string): Promise<BackupStatus> {
  const data = await readFile(file).catch(() => null);
  if (data && isBinaryPlist(data)) {
    const status = readBinaryPlist(data);
    const date = plistField(status, "Date");
    const state = plistField(status, "SnapshotState");
    return { takenAt: date instanceof Date ? date.getTime() : null, state: typeof state === "string" ? state : null };
  }
  // An XML one is read with plutil, which only macOS has: elsewhere it gives nothing.
  if (process.platform !== "darwin") return { takenAt: null, state: null };
  const takenAt = Date.parse(await plistValue(file, "Date").catch(() => ""));
  const state = await plistValue(file, "SnapshotState").catch(() => null);
  return { takenAt: Number.isFinite(takenAt) ? takenAt : null, state };
}

/** One value of a property list, as text, read with macOS's plutil (which reads binary and XML lists alike). */
async function plistValue(file: string, key: string): Promise<string> {
  const plutil = spawn("plutil", ["-extract", key, "raw", "-o", "-", file], { stdio: ["ignore", "pipe", "pipe"] });
  const out = collect(plutil.stdout);
  const errors = collect(plutil.stderr);
  const [code] = await once(plutil, "close");
  if (code !== 0) throw new Error(`plutil could not read ${key} from ${file}: ${errors()}`);
  return out().trim();
}

function collect(stream: NodeJS.ReadableStream): () => string {
  const chunks: Buffer[] = [];
  stream.on("data", (chunk: Buffer) => chunks.push(chunk));
  return () => Buffer.concat(chunks).toString("utf8").trim();
}

/** A word for a POSIX shell, in single quotes. */
function quote(text: string): string {
  return `'${text.replace(/'/g, `'\\''`)}'`;
}
