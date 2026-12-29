// An encrypted iPhone backup's keys, as iOS writes them (Apple's iOS Security Guide, "Keybags"; the same steps as the
// open-source readers of such backups, iphone_backup_decrypt and mvt, take). Nothing here touches the phone or writes
// anywhere but where it is told; the password is used and never kept, printed or logged.
//
//   Manifest.plist  BackupKeyBag: a keybag, tag-length-value blocks (a four-letter tag, a big-endian length, the value):
//                   at the top its salts and rounds (SALT, ITER, DPSL, DPIC), then one class key per protection class
//                   (UUID starts each; CLAS its class, WRAP how it is wrapped, WPKY the wrapped key).
//                   ManifestKey: Manifest.db's key: its class (four bytes, little-endian), then the key wrapped (40 bytes).
//   Manifest.db     the list of files, encrypted whole with that key (AES-256-CBC, a zero IV).
//   Files.file      each file's record (an NSKeyedArchiver property list): its ProtectionClass, its Size, and its
//                   EncryptionKey (NS.data: four bytes of class, then its own key wrapped by its class's key).
//   <xx>/<fileID>   each file, encrypted with its own key (AES-256-CBC, a zero IV), padded to a whole block.
//
// The password opens the keybag: PBKDF2-HMAC-SHA256 over DPSL and DPIC rounds (ten million on a phone of today), then
// PBKDF2-HMAC-SHA1 over SALT and ITER rounds, gives the key that unwraps (AES key wrap, RFC 3394) each class key
// wrapped with the password (WRAP bit 2). A wrong password fails the unwrap's own check.

import { createDecipheriv, pbkdf2 } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { rename, rm, truncate } from "node:fs/promises";
import { pipeline } from "node:stream/promises";
import { promisify } from "node:util";
import { isDict, type PlistValue, PlistUid, plistField, readBinaryPlist } from "./binaryPlist.ts";

const pbkdf2Async = promisify(pbkdf2);
/** WRAP's bit for a class key wrapped with the backup's password. */
const WRAP_PASSCODE = 2;
const ZERO_IV = Buffer.alloc(16);
const WRAP_IV = Buffer.from("a6a6a6a6a6a6a6a6", "hex");

/** The password does not open the backup's keybag. */
export class WrongBackupPassword extends Error {
  constructor() {
    super("the password does not open the iPhone's backup: type the right one, or, if the wrong one is saved, save the right one (npm run module -- friend-map iphone-backup-password save)");
  }
}

interface ClassKey {
  clas: number;
  wrap: number;
  wpky: Buffer;
}

export interface Keybag {
  salt: Buffer;
  iter: number;
  dpsl: Buffer | null;
  dpic: number | null;
  classKeys: ClassKey[];
}

/** Reads a keybag's blocks. */
export function parseKeybag(blob: Buffer): Keybag {
  const top = new Map<string, Buffer>();
  const classKeys: Array<Partial<Record<"CLAS" | "WRAP" | "WPKY", Buffer>>> = [];
  let current: Partial<Record<"CLAS" | "WRAP" | "WPKY", Buffer>> | null = null;
  let sawUuid = false;
  for (let at = 0; at + 8 <= blob.length;) {
    const tag = blob.subarray(at, at + 4).toString("latin1");
    const length = blob.readUInt32BE(at + 4);
    const value = blob.subarray(at + 8, at + 8 + length);
    if (value.length !== length) throw new Error("the backup's keybag ends in the middle of a block");
    at += 8 + length;
    if (tag === "UUID") {
      // The first UUID is the keybag's own; each after it starts a class key.
      if (sawUuid) classKeys.push((current = {}));
      sawUuid = true;
    } else if (current && (tag === "CLAS" || tag === "WRAP" || tag === "WPKY")) {
      current[tag] = value;
    } else if (!current) {
      top.set(tag, value);
    }
  }
  const salt = top.get("SALT");
  const iter = top.get("ITER");
  if (!salt || !iter) throw new Error("the backup's keybag has no SALT or ITER");
  const dpsl = top.get("DPSL") ?? null;
  const dpic = top.get("DPIC");
  return {
    salt,
    iter: iter.readUInt32BE(0),
    dpsl,
    dpic: dpic ? dpic.readUInt32BE(0) : null,
    classKeys: classKeys
      .filter((key): key is Record<"CLAS" | "WRAP" | "WPKY", Buffer> => Boolean(key.CLAS && key.WRAP && key.WPKY))
      .map((key) => ({ clas: key.CLAS.readUInt32BE(0), wrap: key.WRAP.readUInt32BE(0), wpky: key.WPKY })),
  };
}

/** Unwraps `wrapped` (RFC 3394) with `kek`; null when its check fails (the wrong key). */
export function unwrapKey(kek: Buffer, wrapped: Buffer): Buffer | null {
  try {
    const decipher = createDecipheriv(kek.length === 16 ? "id-aes128-wrap" : "id-aes256-wrap", kek, WRAP_IV);
    return Buffer.concat([decipher.update(wrapped), decipher.final()]);
  } catch {
    return null;
  }
}

/** The class keys the password opens, by protection class; WrongBackupPassword when it opens none. */
export async function unlockKeybag(keybag: Keybag, password: string): Promise<Map<number, Buffer>> {
  let secret = Buffer.from(password, "utf8");
  if (keybag.dpsl && keybag.dpic) secret = await pbkdf2Async(secret, keybag.dpsl, keybag.dpic, 32, "sha256");
  const key = await pbkdf2Async(secret, keybag.salt, keybag.iter, 32, "sha1");
  const opened = new Map<number, Buffer>();
  for (const classKey of keybag.classKeys) {
    if (!(classKey.wrap & WRAP_PASSCODE)) continue;
    const unwrapped = unwrapKey(key, classKey.wpky);
    if (!unwrapped) throw new WrongBackupPassword();
    opened.set(classKey.clas, unwrapped);
  }
  if (opened.size === 0) throw new Error("the backup's keybag holds no key its password opens");
  return opened;
}

/** A key as a backup stores one: its protection class, four bytes little-endian, then the key wrapped by that class's key. */
export function unwrapStoredKey(classKeys: Map<number, Buffer>, stored: Buffer): Buffer {
  if (stored.length !== 44) throw new Error(`a stored key is ${stored.length} bytes, not 44`);
  const clas = stored.readUInt32LE(0);
  const classKey = classKeys.get(clas);
  if (!classKey) throw new Error(`the backup's keybag has no key of class ${clas}`);
  const key = unwrapKey(classKey, stored.subarray(4));
  if (!key) throw new Error(`a key of class ${clas} could not be unwrapped`);
  return key;
}

/** How one file of the backup is encrypted, from its record in Manifest.db. */
export interface FileKey {
  /** Its own key, still wrapped: class (four bytes) and wrapped key. */
  stored: Buffer;
  /** Its size before it was padded, when the record says. */
  size: number | null;
}

/** A file's key from its Files.file record (an NSKeyedArchiver archive); null for a file kept unencrypted (one that is empty). */
export function fileKeyOf(record: Uint8Array | Buffer): FileKey | null {
  const archive = readBinaryPlist(Buffer.from(record));
  const objects = plistField(archive, "$objects");
  const root = plistField(plistField(archive, "$top"), "root");
  if (!Array.isArray(objects) || !(root instanceof PlistUid)) throw new Error("a file's record in Manifest.db is not an archive");
  const file = objects[root.uid];
  const keyRef = plistField(file, "EncryptionKey");
  if (keyRef === undefined) return null;
  const keyObject: PlistValue | undefined = keyRef instanceof PlistUid ? objects[keyRef.uid] : keyRef;
  const stored = isDict(keyObject) ? keyObject["NS.data"] : keyObject;
  if (!Buffer.isBuffer(stored)) throw new Error("a file's record in Manifest.db has an EncryptionKey that is not data");
  const size = plistField(file, "Size");
  return { stored, size: typeof size === "number" ? size : typeof size === "bigint" ? Number(size) : null };
}

/**
 * Decrypts the file at `path` in place with its key: streamed through a file beside it, then cut to the size its
 * record gives (else, with `unpad`, its padding taken off), then put where it was.
 */
export async function decryptFileInPlace(path: string, classKeys: Map<number, Buffer>, fileKey: FileKey, { unpad = true } = {}): Promise<void> {
  const key = unwrapStoredKey(classKeys, fileKey.stored);
  const plain = `${path}.decrypting`;
  try {
    const decipher = createDecipheriv("aes-256-cbc", key, ZERO_IV).setAutoPadding(false);
    let length = 0;
    let last = Buffer.alloc(0);
    decipher.on("data", (chunk: Buffer) => {
      length += chunk.length;
      last = Buffer.concat([last, chunk]).subarray(-16);
    });
    await pipeline(createReadStream(path), decipher, createWriteStream(plain));
    if (fileKey.size !== null && fileKey.size <= length) {
      await truncate(plain, fileKey.size);
    } else if (unpad) {
      const pad = last.at(-1) ?? 0;
      if (pad >= 1 && pad <= 16 && last.length === 16 && last.subarray(16 - pad).every((byte) => byte === pad)) await truncate(plain, length - pad);
    }
    await rename(plain, path);
  } finally {
    await rm(plain, { force: true });
  }
}
