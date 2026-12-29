// The vault's key on the site host (docs/site-host.md's "The vault"): made once, here in a container running as the
// bridges' user, by each deploy (deploy.ts) and never made again while it is there, so the logins sealed to it keep
// opening. Its private half, vault/bridge.key, is the bridges' alone and never leaves the host; its public half,
// vault/bridge.pub, is what the archive's machine seals to. Prints the public half's fingerprint, and whether it is new.
// Plain TypeScript run by Node's own type stripping.

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fingerprint, newLockKeys } from "./lock.ts";

const folder = process.argv[2] ?? "/vault";
const key = join(folder, "bridge.key");
const pub = join(folder, "bridge.pub");
let made = false;
if (!existsSync(key)) {
  const keys = newLockKeys();
  writeFileSync(key, keys.privateKey, { mode: 0o600 });
  writeFileSync(pub, keys.publicKey, { mode: 0o644 });
  made = true;
}
console.log(`the vault's key: ${made ? "made" : "kept"}, fingerprint ${fingerprint(readFileSync(pub, "utf8"))}`);
