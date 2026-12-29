// A restic repository's key made cheap to open, for tests (resticRepository.ts). restic derives the key that opens a
// repository's master key with scrypt, with the settings `restic init` calibrates to the machine: about half a CPU-second
// for every command, and several for the init. Nothing of restic's sets them lower, so this rewrites the one key file of
// a repository a test made: the same master key, sealed again under the same password with scrypt at N=1024, r=8,
// p=1, in restic's own key format (its crypto package): scrypt gives 64 bytes, an AES-256 key for CTR mode and a
// Poly1305-AES key (k, then r); the sealed data is nonce, ciphertext and the tag of the ciphertext. The old seal is
// checked first, so a password that is not the key's, or a format restic changed, fails here and not as a test's
// riddle; the file is named by its SHA-256, as restic names keys. Only for made-up repositories under made-up
// passwords: a key this cheap is one a guess opens.

import { createCipheriv, createHash, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** The user and host the rewritten key names, made up, in place of the machine's own. */
export const TEST_KEY_OWNER = { username: "ada_sample", hostname: "made-up-host" } as const;

/** The settings the rewritten key is derived with: about a hundredth of a CPU-second. */
export const CHEAP_SCRYPT = { N: 1024, r: 8, p: 1 } as const;

const AES_KEY = 32;
const BLOCK = 16;

/** A key file as restic writes it under keys/. */
interface KeyFile {
  readonly created: string;
  readonly username: string;
  readonly hostname: string;
  readonly kdf: string;
  readonly N: number;
  readonly r: number;
  readonly p: number;
  readonly salt: string;
  readonly data: string;
}

/** A little-endian number. */
const little = (bytes: Uint8Array): bigint => {
  let n = 0n;
  for (let i = bytes.length - 1; i >= 0; i--) n = (n << 8n) | BigInt(bytes[i]!);
  return n;
};

/** Poly1305 (RFC 8439) of `message` under the 32-byte one-time `key` (r, then s). */
export function poly1305(message: Uint8Array, key: Uint8Array): Buffer {
  const r = little(key.subarray(0, 16)) & 0x0ffffffc0ffffffc0ffffffc0fffffffn;
  const s = little(key.subarray(16, 32));
  const p = (1n << 130n) - 5n;
  let sum = 0n;
  for (let at = 0; at < message.length; at += 16) {
    const block = message.subarray(at, at + 16);
    sum = ((sum + little(block) + (1n << BigInt(8 * block.length))) * r) % p;
  }
  sum = (sum + s) & ((1n << 128n) - 1n);
  const tag = Buffer.alloc(16);
  for (let i = 0; i < 16; i++) tag[i] = Number((sum >> BigInt(8 * i)) & 0xffn);
  return tag;
}

/** The keys scrypt's 64 bytes are, as restic splits them. */
function keysOf(derived: Buffer): { readonly encrypt: Buffer; readonly k: Buffer; readonly r: Buffer } {
  return { encrypt: derived.subarray(0, AES_KEY), k: derived.subarray(AES_KEY, AES_KEY + 16), r: derived.subarray(AES_KEY + 16, AES_KEY + 32) };
}

/** restic's Poly1305-AES tag of `ciphertext`: its one-time key is r and the nonce under AES-128 with k. */
function tagOf(ciphertext: Buffer, nonce: Buffer, k: Buffer, r: Buffer): Buffer {
  const aes = createCipheriv("aes-128-ecb", k, null).setAutoPadding(false);
  return poly1305(ciphertext, Buffer.concat([r, aes.update(nonce), aes.final()]));
}

const derive = (password: string, { N, r, p }: { N: number; r: number; p: number }, salt: Buffer): Buffer =>
  scryptSync(password, salt, 64, { N, r, p, maxmem: 128 * N * r * p + 128 * N * r + 16 * 1024 * 1024 });

/** Rewrites the one key of the restic repository at `repository` under `password` with CHEAP_SCRYPT's settings. */
export function cheapenKey(repository: string, password: string): void {
  const keys = join(repository, "keys");
  const names = readdirSync(keys);
  if (names.length !== 1) throw new Error(`${repository} holds ${names.length} keys; a repository a test made holds one`);
  const name = names[0]!;
  const old = JSON.parse(readFileSync(join(keys, name), "utf8")) as KeyFile;
  if (old.kdf !== "scrypt") throw new Error(`${name} is derived by ${old.kdf}, not scrypt: restic's key format has changed`);
  const was = keysOf(derive(password, old, Buffer.from(old.salt, "base64")));
  const sealed = Buffer.from(old.data, "base64");
  const nonce = sealed.subarray(0, BLOCK);
  const ciphertext = sealed.subarray(BLOCK, sealed.length - BLOCK);
  if (!timingSafeEqual(tagOf(ciphertext, nonce, was.k, was.r), sealed.subarray(sealed.length - BLOCK))) {
    throw new Error(`${name}'s seal does not match: the password is not its key's, or restic's key format has changed`);
  }
  const opening = createCipheriv("aes-256-ctr", was.encrypt, nonce);
  const master = Buffer.concat([opening.update(ciphertext), opening.final()]);
  const salt = randomBytes(64);
  const now = keysOf(derive(password, CHEAP_SCRYPT, salt));
  const freshNonce = randomBytes(BLOCK);
  const sealing = createCipheriv("aes-256-ctr", now.encrypt, freshNonce);
  const freshText = Buffer.concat([sealing.update(master), sealing.final()]);
  const data = Buffer.concat([freshNonce, freshText, tagOf(freshText, freshNonce, now.k, now.r)]);
  // Made-up names in place of this machine's: the file may be kept anywhere a test's folder is.
  const text = JSON.stringify({ created: old.created, ...TEST_KEY_OWNER, kdf: "scrypt", ...CHEAP_SCRYPT, salt: salt.toString("base64"), data: data.toString("base64") } satisfies KeyFile);
  writeFileSync(join(keys, createHash("sha256").update(text).digest("hex")), text);
  rmSync(join(keys, name));
}
