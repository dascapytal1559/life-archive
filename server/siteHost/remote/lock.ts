// A file locked to a key only the archive's machine holds (docs/site-host.md's "The exports"): the signed-in set's
// exports bridge locks each export the round downloads the moment it is reported finished, and deletes the readable
// copy, so nobody on the site host can read it afterwards, root included; the archive's machine brings the locked file
// home and opens it. Node's own crypto alone, on both sides:
//
//   a fresh AES-256-GCM key for each file, wrapped with the machine's RSA public key (OAEP, SHA-256), then the file
//   streamed through it. On disk: MAGIC, the wrapped key's length (2 bytes) and the wrapped key, the 12-byte IV, the
//   ciphertext, and GCM's 16-byte tag at the end.
//
// Opening reads the tag first, so the plaintext written is checked as a whole before it is kept: a file that is not
// whole, or not locked to this key, is refused and its partial plaintext deleted.
//
// The same construction, on bytes in memory (sealBytes, openBytes), seals the vault's logins to the bridge's key
// (seal.ts), with a name bound in as GCM's additional data, so a sealed thing given under another name does not open.
// Plain TypeScript run by Node's own type stripping, with no package (session.ts says why).

import { constants, createCipheriv, createDecipheriv, createHash, createPrivateKey, createPublicKey, generateKeyPairSync, privateDecrypt, publicEncrypt, randomBytes } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { open, rename, rm, stat } from "node:fs/promises";
import { pipeline } from "node:stream/promises";

const MAGIC = Buffer.from("LALOCK1\n");
const IV_BYTES = 12;
const TAG_BYTES = 16;

/** A new RSA-4096 key pair: its private key (PKCS#8 PEM) to keep where it is made, its public key (SPKI PEM) to give out. */
export function newLockKeys(): { privateKey: string; publicKey: string } {
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 4096 });
  return { privateKey: privateKey.export({ type: "pkcs8", format: "pem" }) as string, publicKey: publicKey.export({ type: "spki", format: "pem" }) as string };
}

/** A public key's fingerprint, as a person compares it: SHA-256 of its SPKI bytes, its first 16 bytes in pairs. */
export function fingerprint(publicKey: string): string {
  const der = createPublicKey(publicKey).export({ type: "spki", format: "der" });
  return (createHash("sha256").update(der).digest("hex").slice(0, 32).match(/.{4}/g) ?? []).join(":");
}

/** A fresh AES-256 key and IV, and the header that carries the key wrapped to `publicKey`: `magic`, its length, it, the IV. */
function wrapFor(publicKey: string, magic: Buffer): { key: Buffer; iv: Buffer; head: Buffer } {
  const key = randomBytes(32);
  const iv = randomBytes(IV_BYTES);
  const wrapped = publicEncrypt({ key: createPublicKey(publicKey), padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: "sha256" }, key);
  const length = Buffer.alloc(2);
  length.writeUInt16BE(wrapped.length);
  return { key, iv, head: Buffer.concat([magic, length, wrapped, iv]) };
}

/** The AES key a header wraps, opened with `privateKey`; refused (LockRefused, saying `what`) when it is not wrapped to it. */
function unwrapWith(privateKey: string, wrapped: Buffer, what: string): Buffer {
  try {
    return privateDecrypt({ key: createPrivateKey(privateKey), padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: "sha256" }, wrapped);
  } catch {
    throw new LockRefused(`${what} is not locked to this key`);
  }
}

/** `plain` sealed to `publicKey` in memory, under `magic`, with `bound` (a name) bound in: opened only by openBytes with the same. */
export function sealBytes(plain: Buffer, publicKey: string, magic: Buffer, bound: string): Buffer {
  const { key, iv, head } = wrapFor(publicKey, magic);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(bound, "utf8"));
  const body = Buffer.concat([cipher.update(plain), cipher.final()]);
  return Buffer.concat([head, body, cipher.getAuthTag()]);
}

/** What sealBytes sealed, opened with `privateKey`; refused (LockRefused) when it is not `magic`'s, not to this key, changed, or bound to another name. */
export function openBytes(sealed: Buffer, privateKey: string, magic: Buffer, bound: string, what = "it"): Buffer {
  if (sealed.length < magic.length + 2 || !sealed.subarray(0, magic.length).equals(magic)) throw new LockRefused(`${what} is not sealed`);
  const wrappedLength = sealed.readUInt16BE(magic.length);
  const start = magic.length + 2 + wrappedLength + IV_BYTES;
  if (sealed.length < start + TAG_BYTES) throw new LockRefused(`${what} is cut short`);
  const key = unwrapWith(privateKey, sealed.subarray(magic.length + 2, magic.length + 2 + wrappedLength), what);
  const decipher = createDecipheriv("aes-256-gcm", key, sealed.subarray(start - IV_BYTES, start));
  decipher.setAAD(Buffer.from(bound, "utf8"));
  decipher.setAuthTag(sealed.subarray(sealed.length - TAG_BYTES));
  try {
    return Buffer.concat([decipher.update(sealed.subarray(start, sealed.length - TAG_BYTES)), decipher.final()]);
  } catch {
    throw new LockRefused(`${what} did not open: it was changed, or it is sealed for another name`);
  }
}

/** `plain` locked to `publicKey` (PEM) as `locked`; written to `<locked>.part` and moved into place once whole. */
export async function lockFile(plain: string, locked: string, publicKey: string): Promise<void> {
  const { key, iv, head } = wrapFor(publicKey, MAGIC);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const part = `${locked}.part`;
  // Its group may read it (the host's login, which hands it to the archive's machine): it is locked.
  const out = createWriteStream(part, { mode: 0o640 });
  out.write(head);
  await pipeline(createReadStream(plain), cipher, out, { end: false });
  await new Promise<void>((done, fail) => out.end(cipher.getAuthTag(), (error?: Error | null) => (error ? fail(error) : done())));
  await rename(part, locked);
}

/** Why `locked` cannot be opened; thrown, the partial plaintext deleted. */
export class LockRefused extends Error {}

/** `locked` opened with `privateKey` (PEM) into `plain`, checked whole before it is kept. */
export async function unlockFile(locked: string, plain: string, privateKey: string): Promise<void> {
  const size = (await stat(locked)).size;
  const handle = await open(locked);
  let header: { wrapped: Buffer; iv: Buffer; start: number; tag: Buffer };
  try {
    const head = Buffer.alloc(MAGIC.length + 2);
    await handle.read(head, 0, head.length, 0);
    if (!head.subarray(0, MAGIC.length).equals(MAGIC)) throw new LockRefused(`${locked} is not a locked file`);
    const wrappedLength = head.readUInt16BE(MAGIC.length);
    const start = MAGIC.length + 2 + wrappedLength + IV_BYTES;
    if (size < start + TAG_BYTES) throw new LockRefused(`${locked} is cut short`);
    const wrapped = Buffer.alloc(wrappedLength);
    await handle.read(wrapped, 0, wrappedLength, MAGIC.length + 2);
    const iv = Buffer.alloc(IV_BYTES);
    await handle.read(iv, 0, IV_BYTES, MAGIC.length + 2 + wrappedLength);
    const tag = Buffer.alloc(TAG_BYTES);
    await handle.read(tag, 0, TAG_BYTES, size - TAG_BYTES);
    header = { wrapped, iv, start, tag };
  } finally {
    await handle.close();
  }
  const key = unwrapWith(privateKey, header.wrapped, locked);
  const decipher = createDecipheriv("aes-256-gcm", key, header.iv);
  decipher.setAuthTag(header.tag);
  const part = `${plain}.part`;
  try {
    await pipeline(createReadStream(locked, { start: header.start, end: size - TAG_BYTES - 1 }), decipher, createWriteStream(part, { mode: 0o600 }));
  } catch {
    await rm(part, { force: true });
    throw new LockRefused(`${locked} did not open whole: it was changed, or cut short`);
  }
  await rename(part, plain);
}
