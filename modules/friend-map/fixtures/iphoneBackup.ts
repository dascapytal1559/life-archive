// A made-up iPhone backup, as Finder and idevicebackup2 lay one out (connectors/iphoneBackup.ts): Manifest.db listing
// each file under the SHA-1 of "<domain>-<relativePath>", each file at <first two hex digits>/<fileID>, Status.plist
// saying when it was taken and whether it finished, and Manifest.plist whether it is encrypted. It holds the made-up
// WeChat files (wechat.ts), one file it lists but does not hold, and another app's file, for extract-wechat's tests
// and the top-up's over the cable.
//
// With a password it is an encrypted backup, made as iOS makes one (connectors/backupCrypto.ts reads it): a keybag
// whose class keys are wrapped with a key the password gives (with a handful of rounds where a phone uses millions),
// Manifest.db encrypted whole with a key of its own, and each file encrypted with its own key, wrapped by its class's,
// in its record. Only an encrypted one holds the phone's call history (call-history.ts's), as only a real one does.

import { createCipheriv, createHash, pbkdf2Sync, randomBytes } from "node:crypto";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { PlistUid, type PlistValue } from "../connectors/binaryPlist.ts";
import { CALL_HISTORY_DOMAIN, CALL_HISTORY_PATH } from "../connectors/call-history/extract.ts";
import { WECHAT_DOMAIN } from "../connectors/wechat-ios/extract.ts";
import { writeBinaryPlist } from "./binaryPlist.ts";
import { writeCallHistoryFixture } from "./call-history.ts";
import { WC_ACCOUNT, WC_PEOPLE, writeWeChatFixture } from "./wechat.ts";

/** A file of WeChat's domain as the backup lists it. */
export const wechatFile = (relativePath: string) => backupFile(WECHAT_DOMAIN, relativePath);

/** A file of any domain as the backup lists it. */
export const backupFile = (domain: string, relativePath: string) => ({ fileID: createHash("sha1").update(`${domain}-${relativePath}`).digest("hex"), relativePath });

const md5 = (text: string) => createHash("md5").update(text).digest("hex");

/** A Status.plist, binary as a backup writes it, its date in whole seconds as a backup's is. */
export function statusPlist(takenAt: string, state = "finished"): Buffer {
  return writeBinaryPlist({ Date: new Date(Math.floor(Date.parse(takenAt) / 1000) * 1000), SnapshotState: state });
}

/** A file the backup lists: its bytes, or null for one it lists but does not hold; a folder has `folder`. */
interface Entry {
  domain: string;
  relativePath: string;
  data: Buffer | null;
  folder?: boolean;
}

export interface BackupFixtureOptions {
  /** Makes it an encrypted backup with this password. */
  password?: string;
  /** Its protection class for each file (iOS's: 3 for most); one of the made-up keybag's 1 to 4. */
  protectionClass?: number;
}

/**
 * Writes the made-up WeChat files into `app`, and a backup holding them into `folder`, taken at `takenAt` (an ISO
 * instant) and finished; with a password, an encrypted one, which holds the made-up call history too. Returns `folder`.
 */
export async function writeIphoneBackupFixture(folder: string, app: string, takenAt: string, options: BackupFixtureOptions = {}): Promise<string> {
  await writeWeChatFixture(app);
  const entries: Entry[] = [];
  for (const entry of await readdir(app, { withFileTypes: true, recursive: true })) {
    const relativePath = relative(app, join(entry.parentPath, entry.name));
    entries.push({ domain: WECHAT_DOMAIN, relativePath, data: entry.isFile() ? await readFile(join(app, relativePath)) : null, folder: !entry.isFile() });
  }
  // Listed but not held, and another app's file.
  entries.push({ domain: WECHAT_DOMAIN, relativePath: `Documents/${WC_ACCOUNT}/Audio/${md5(WC_PEOPLE.ada.id)}/99.aud`, data: null });
  entries.push({ domain: "AppDomain-com.example.other", relativePath: "Documents/notes.sqlite", data: Buffer.from("not a database") });
  if (options.password !== undefined) {
    const calls = await mkdtemp(join(tmpdir(), "friend-map-backup-calls-"));
    try {
      entries.push({ domain: CALL_HISTORY_DOMAIN, relativePath: CALL_HISTORY_PATH, data: await readFile(await writeCallHistoryFixture(calls, { copy: "later" })) });
    } finally {
      await rm(calls, { recursive: true, force: true });
    }
  }
  await writeBackup(folder, entries, takenAt, options);
  return folder;
}

/** Writes a backup of `entries` into `folder`. */
export async function writeBackup(folder: string, entries: Entry[], takenAt: string, options: BackupFixtureOptions = {}): Promise<void> {
  await mkdir(folder, { recursive: true });
  const keys = options.password === undefined ? null : makeKeys(options.password);
  const plainManifest = join(folder, keys ? "Manifest.db.plain" : "Manifest.db");
  await rm(plainManifest, { force: true });
  const manifest = new DatabaseSync(plainManifest);
  manifest.exec("CREATE TABLE Files (fileID TEXT PRIMARY KEY, domain TEXT, relativePath TEXT, flags INTEGER, file BLOB)");
  const add = manifest.prepare("INSERT INTO Files (fileID, domain, relativePath, flags, file) VALUES (?, ?, ?, ?, ?)");
  const clas = options.protectionClass ?? 3;
  for (const entry of entries) {
    const { fileID } = backupFile(entry.domain, entry.relativePath);
    if (entry.folder) {
      add.run(fileID, entry.domain, entry.relativePath, 2, null);
      continue;
    }
    const size = entry.data?.length ?? 0;
    let stored = entry.data;
    let record: Buffer | null = null;
    if (keys) {
      const fileKey = randomBytes(32);
      record = fileRecord(entry.relativePath, size, clas, size === 0 ? null : storedKey(clas, wrap(keys.classKeys.get(clas)!, fileKey)));
      if (stored && size > 0) stored = encrypt(fileKey, stored);
    }
    add.run(fileID, entry.domain, entry.relativePath, 1, record);
    if (stored === null) continue;
    await mkdir(join(folder, fileID.slice(0, 2)), { recursive: true });
    await writeFile(join(folder, fileID.slice(0, 2), fileID), stored);
  }
  manifest.close();
  if (keys) {
    // A database is whole pages: encrypted as it is, with no padding.
    await writeFile(join(folder, "Manifest.db"), encrypt(keys.manifestKey, await readFile(plainManifest), false));
    await rm(plainManifest);
  }
  const manifestPlist: { [key: string]: PlistValue } = {
    IsEncrypted: keys !== null,
    Date: new Date(takenAt),
    Version: "10.0",
    WasPasscodeSet: true,
    BackupKeyBag: keys?.keybag ?? keybagBlob(makeKeysFor("unencrypted").blocks),
  };
  if (keys) manifestPlist.ManifestKey = keys.manifestKeyStored;
  await writeFile(join(folder, "Manifest.plist"), writeBinaryPlist(manifestPlist));
  await writeFile(join(folder, "Status.plist"), statusPlist(takenAt));
}

/** AES key wrap (RFC 3394), as the backup wraps every key. */
const wrap = (kek: Buffer, key: Buffer) => {
  const cipher = createCipheriv("id-aes256-wrap", kek, Buffer.from("a6a6a6a6a6a6a6a6", "hex"));
  return Buffer.concat([cipher.update(key), cipher.final()]);
};

/** A key as the backup stores one: its class (four bytes, little-endian), then the key wrapped. */
const storedKey = (clas: number, wrapped: Buffer) => {
  const head = Buffer.alloc(4);
  head.writeUInt32LE(clas);
  return Buffer.concat([head, wrapped]);
};

/** AES-256-CBC with a zero IV, padded (PKCS#7) to a whole block unless told not to. */
const encrypt = (key: Buffer, data: Buffer, pad = true) => {
  const cipher = createCipheriv("aes-256-cbc", key, Buffer.alloc(16)).setAutoPadding(pad);
  return Buffer.concat([cipher.update(data), cipher.final()]);
};

/** A file's record, as Manifest.db's file column keeps it: an NSKeyedArchiver archive of an MBFile. */
function fileRecord(relativePath: string, size: number, clas: number, key: Buffer | null): Buffer {
  const file: { [key: string]: PlistValue } = {
    $class: new PlistUid(key ? 4 : 3), RelativePath: new PlistUid(2), Size: size, ProtectionClass: clas, Flags: 0, Mode: 33188,
  };
  const objects: PlistValue[] = ["$null", file, relativePath];
  if (key) {
    file.EncryptionKey = new PlistUid(3);
    objects.push({ "NS.data": key, $class: new PlistUid(5) });
  }
  objects.push({ $classname: "MBFile", $classes: ["MBFile", "NSObject"] });
  if (key) objects.push({ $classname: "NSMutableData", $classes: ["NSMutableData", "NSData", "NSObject"] });
  return writeBinaryPlist({ $version: 100000, $archiver: "NSKeyedArchiver", $top: { root: new PlistUid(1) }, $objects: objects });
}

interface Keys {
  classKeys: Map<number, Buffer>;
  keybag: Buffer;
  manifestKey: Buffer;
  manifestKeyStored: Buffer;
}

/** A keybag's blocks for a password: four class keys wrapped with it, and one only the device opens (left alone). */
function makeKeysFor(password: string) {
  const salt = randomBytes(20);
  const dpsl = randomBytes(20);
  const [iter, dpic] = [5, 7];
  const passcodeKey = pbkdf2Sync(pbkdf2Sync(Buffer.from(password, "utf8"), dpsl, dpic, 32, "sha256"), salt, iter, 32, "sha1");
  const int = (value: number) => {
    const out = Buffer.alloc(4);
    out.writeUInt32BE(value);
    return out;
  };
  const classKeys = new Map([1, 2, 3, 4].map((clas) => [clas, randomBytes(32)] as const));
  const blocks: Array<[string, Buffer]> = [
    ["VERS", int(4)], ["TYPE", int(1)], ["UUID", randomBytes(16)], ["HMCK", randomBytes(40)], ["WRAP", int(0)],
    ["SALT", salt], ["ITER", int(iter)], ["DPWT", int(1)], ["DPIC", int(dpic)], ["DPSL", dpsl],
  ];
  for (const [clas, key] of classKeys) {
    blocks.push(["UUID", randomBytes(16)], ["CLAS", int(clas)], ["WRAP", int(2)], ["KTYP", int(0)], ["WPKY", wrap(passcodeKey, key)]);
  }
  // A class only the device's own key wraps (WRAP 1): never opened from a backup.
  blocks.push(["UUID", randomBytes(16)], ["CLAS", int(5)], ["WRAP", int(1)], ["KTYP", int(0)], ["WPKY", randomBytes(40)]);
  return { classKeys, blocks };
}

const keybagBlob = (blocks: Array<[string, Buffer]>) =>
  Buffer.concat(blocks.flatMap(([tag, value]) => {
    const head = Buffer.alloc(8);
    head.write(tag, 0, "latin1");
    head.writeUInt32BE(value.length, 4);
    return [head, value];
  }));

function makeKeys(password: string): Keys {
  const { classKeys, blocks } = makeKeysFor(password);
  const manifestKey = randomBytes(32);
  return { classKeys, keybag: keybagBlob(blocks), manifestKey, manifestKeyStored: storedKey(4, wrap(classKeys.get(4)!, manifestKey)) };
}
