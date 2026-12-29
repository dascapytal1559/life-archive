// The encrypted iPhone backup's password, kept in the login Keychain for the imports that read the backup
// (backupPassword.ts):
//
//   npm run module -- friend-map iphone-backup-password <word>, where <word> is:
//
//   save                        asks for the password, typed twice with nothing shown, and keeps it in the Keychain.
//                               When the backup Finder took last is encrypted, it first checks that the password
//                               opens it, and keeps nothing when it does not; one not yet finished cannot check it,
//                               and the password is kept unchecked.
//   check [<backup folder>]     says whether the backup (Finder's last, by default) is encrypted, whether the saved
//                               password (or, with none saved, the one typed) opens it, and whether it holds the
//                               phone's call history
//   forget                      removes it from the Keychain
//
// The password is never a file, printed, logged, an argument or an environment variable; what is said of it is whether
// it opens the backup. Off macOS there is no Keychain: each import that opens an encrypted backup asks for it instead.

import "life-archive/sdk/command.ts";
import { homedir } from "node:os";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { Effect } from "effect";
import { archiveFolder } from "life-archive/sdk/connector.ts";
import type { SecretStore } from "life-archive/sdk/server.ts";
import { WrongBackupPassword } from "./backupCrypto.ts";
import { backupPassword, hiddenLine, PASSWORD_NAME, passwordStore } from "./backupPassword.ts";
import { CALL_HISTORY_DOMAIN, CALL_HISTORY_PATH } from "./call-history/extract.ts";
import { BackupUnfinished, finderBackup, withBackup } from "./iphoneBackup.ts";

/** What a check of a backup found: never the password, only whether it opens the backup. */
export type BackupCheck =
  | { kind: "unencrypted" }
  | { kind: "opens"; callHistory: boolean }
  | { kind: "wrong" }
  | { kind: "unfinished" };

/** Opens the backup at `location`, in the archive in `dataDir`, with `password` (asked only if it is encrypted): what it found. */
export async function checkBackup(location: string, dataDir: string, password: () => Promise<string>): Promise<BackupCheck> {
  try {
    return await withBackup(location, dataDir, { password }, async (backup) =>
      backup.encrypted ? { kind: "opens", callHistory: backup.file(CALL_HISTORY_DOMAIN, CALL_HISTORY_PATH) !== null } : { kind: "unencrypted" },
    );
  } catch (error) {
    if (error instanceof WrongBackupPassword) return { kind: "wrong" };
    if (error instanceof BackupUnfinished) return { kind: "unfinished" };
    throw error;
  }
}

export function checkLines(location: string, check: BackupCheck): string[] {
  if (check.kind === "unencrypted") return [`${location} is not encrypted: it holds no call history, and needs no password.`];
  if (check.kind === "wrong") return [`${location} is encrypted, and the password does not open it.`];
  if (check.kind === "unfinished") return [`${location} is a backup that has not finished: let it finish, or take it again, then check again.`];
  return [
    `${location} is encrypted, and the password opens it.`,
    check.callHistory ? "It holds the phone's call history (npm run module -- friend-map extract-calls takes it out)." : "It lists no call history.",
  ];
}

/** The backup a password is checked against: its folder and the archive's it is opened in, or why there is none to check it against. */
export type CheckedAgainst = { location: string; dataDir: string } | { none: string };

/**
 * Keeps `password` in `store`, once it opens the backup `against` when that is encrypted (a backup that is not, one
 * not yet finished, or none at all, cannot check it yet): what was done, as lines to say.
 */
export async function savePassword(password: string, store: SecretStore, against: CheckedAgainst): Promise<string[]> {
  if (password === "") throw new Error("the password is empty: nothing saved");
  const check = "location" in against ? await checkBackup(against.location, against.dataDir, async () => password) : null;
  if (check?.kind === "wrong") throw new Error(`the password does not open ${"location" in against ? against.location : ""}, the backup Finder took last: nothing saved`);
  await Effect.runPromise(store.set(PASSWORD_NAME, password));
  const checked =
    "none" in against ? `it could not be checked against a backup (${against.none}): run check once there is an encrypted one`
    : check!.kind === "unencrypted" ? `${against.location} is not encrypted yet, so it could not be checked: run check after the first encrypted backup`
    : check!.kind === "unfinished" ? `${against.location} has not finished, so it could not be checked: let it finish, or take it again, then run check`
    : `it opens ${against.location}`;
  return [`The iPhone backup's password is saved in the Keychain; ${checked}.`];
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { positionals } = parseArgs({ allowPositionals: true });
  const usage = "Usage: npm run module -- friend-map iphone-backup-password save | check [<iPhone backup folder>] | forget";
  try {
    const [word, ...rest] = positionals;
    if (word === "save" && rest.length === 0) {
      const store = passwordStore();
      if (store === null) throw new Error("this is not a Mac, so there is no Keychain to save it in: each import that opens an encrypted backup asks for it instead");
      const typed = (prompt: string) => hiddenLine(prompt) ?? Promise.reject(new Error("type the password in a terminal: nothing saved"));
      const password = await typed("The iPhone backup's password (nothing is shown as you type): ");
      if ((await typed("Again: ")) !== password) throw new Error("the two did not match: nothing saved");
      const against = await finderBackup(homedir()).then((location): CheckedAgainst => ({ location, dataDir: archiveFolder() }), (error: Error): CheckedAgainst => ({ none: error.message }));
      for (const line of await savePassword(password, store, against)) console.log(line);
    } else if (word === "check" && rest.length <= 1) {
      const location = rest[0] ?? (await finderBackup(homedir()));
      for (const line of checkLines(location, await checkBackup(location, archiveFolder(), backupPassword()))) console.log(line);
    } else if (word === "forget" && rest.length === 0) {
      const store = passwordStore();
      if (store === null) console.log("This is not a Mac: no password is kept here to forget.");
      else {
        await Effect.runPromise(store.remove(PASSWORD_NAME));
        console.log("The iPhone backup's password is no longer in the Keychain.");
      }
    } else throw new Error(usage);
  } catch (error) {
    console.error((error as Error).message);
    process.exitCode = 1;
  }
}
