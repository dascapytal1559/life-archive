// Takes files out of an iPhone backup, at their own paths, by their domain and a pattern of their path: what the
// runbook's imports from a backup that has no command of its own take (whatsapp-db's databases and media, the iPhone's
// address book or Messages; docs/import-runbook.md, "Taking files out of a backup"). It reads an encrypted backup as
// it reads an unencrypted one (../iphoneBackup.ts), with the password from the Keychain, else typed at the terminal:
//
//   npm run module -- friend-map take-from-backup <domain> <path pattern> <into folder> [--backup <folder, or host:folder>]
//
// The pattern is SQL's LIKE over the file's path in its domain (% for any run of characters, _ for any one), as
// `ChatStorage.sqlite%` or `Message/Media/%`. With no --backup it reads the backup Finder took last. A file already in
// the folder is written over (the newer backup's is the one wanted). It prints counts only, never a file's name.

import "life-archive/sdk/command.ts";
import { stat } from "node:fs/promises";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { archiveFolder } from "life-archive/sdk/connector.ts";
import { backupPassword } from "./backupPassword.ts";
import { finderBackup, type OpenOptions, withBackup } from "./iphoneBackup.ts";

export interface Taken {
  files: number;
  bytes: number;
  /** Files the backup lists but does not hold. */
  missing: number;
}

/**
 * Copies the files of `domain` whose path is LIKE `pattern` from the backup at `location` into `into`, at their own
 * paths, the backup opened in the archive in `dataDir` (iphoneBackup.ts's withBackup).
 */
export async function takeFromBackup(location: string, domain: string, pattern: string, into: string, dataDir: string, options: OpenOptions = {}): Promise<Taken> {
  return withBackup(location, dataDir, options, async (backup) => {
    const files = backup.filesLike(domain, pattern);
    const missing = new Set(await backup.copyOut(files, into, (file) => file.relativePath));
    let bytes = 0;
    for (const file of files) if (!missing.has(file)) bytes += (await stat(join(into, file.relativePath))).size;
    return { files: files.length - missing.size, bytes, missing: missing.size };
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { backup: { type: "string" } },
  });
  try {
    if (positionals.length !== 3) {
      throw new Error("Usage: npm run module -- friend-map take-from-backup <domain> <path pattern> <into folder> [--backup <iPhone backup folder, or host:folder>]");
    }
    const [domain, pattern, into] = positionals as [string, string, string];
    const location = values.backup ?? (await finderBackup(homedir()));
    if (!values.backup) console.log(`The backup Finder took last: ${location}`);
    const taken = await takeFromBackup(location, domain, pattern, resolve(into), archiveFolder(), { password: backupPassword() });
    console.log(`Took ${taken.files} file${taken.files === 1 ? "" : "s"} (${(taken.bytes / 1024 / 1024).toFixed(1)} MB) into ${resolve(into)}`);
    if (taken.missing > 0) console.log(`  missing: ${taken.missing} files the backup lists but does not hold`);
  } catch (error) {
    console.error((error as Error).message);
    process.exitCode = 1;
  }
}
