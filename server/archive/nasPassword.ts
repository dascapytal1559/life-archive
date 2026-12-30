// The NAS repository's password (nasBackup.ts): a generic password in the login Keychain, or with the archive on a
// locked volume an entry of its sign-ins file there. restic reads it with a command (RESTIC_PASSWORD_COMMAND), so it is
// never an argument or in the log.

import { randomBytes } from "node:crypto";
import { Effect } from "effect";
import { run, RunFailed } from "../childProcess.ts";
import { onVolume } from "../dataHome.ts";
import { secretTexts, type SecretStoreError, type SecretTexts } from "../keychain.ts";
import { printCommand } from "../volume/signInsFile.ts";

/** The password's Keychain service and account, which name it in the sign-ins file too. */
export const KEYCHAIN_SERVICE = "life-archive-backup";
export const KEYCHAIN_ACCOUNT = "life-archive";

/** Where the repository's password is kept, and the command restic reads it with. */
export interface PasswordStore {
  /** RESTIC_PASSWORD_COMMAND: prints the password. */
  readonly command: string;
  has(): Effect.Effect<boolean, RunFailed>;
  store(password: string): Effect.Effect<void, RunFailed>;
}

/** What newPassword makes. */
const refuseUnsafe = (password: string) => (/^[\w-]+$/.test(password) ? Effect.void : Effect.fail(new RunFailed({ message: "the password must be letters, digits, _ and -" })));

const asRunFailed = ({ message }: SecretStoreError) => new RunFailed({ message });

const onMac = <A>(asked: Effect.Effect<A, RunFailed>): Effect.Effect<A, RunFailed> =>
  process.platform === "darwin" ? asked : Effect.fail(new RunFailed({ message: "the NAS repository's password is kept in the macOS Keychain, and this is not a Mac" }));

/** The password as a generic password in a keychain: the login keychain, or a keychain file (for the tests). */
export class KeychainPasswordStore implements PasswordStore {
  readonly command: string;
  private readonly keychain: string[];
  private readonly kept: SecretTexts;
  constructor(keychainFile?: string) {
    this.kept = secretTexts(KEYCHAIN_SERVICE, { file: keychainFile });
    this.keychain = keychainFile ? [keychainFile] : [];
    this.command = ["/usr/bin/security", "find-generic-password", "-s", KEYCHAIN_SERVICE, "-a", KEYCHAIN_ACCOUNT, "-w", ...this.keychain].join(" ");
  }

  has(): Effect.Effect<boolean, RunFailed> {
    // Without -w it prints the item's attributes, never the password; 44 is security's "not found".
    return onMac(
      run("/usr/bin/security", ["find-generic-password", "-s", KEYCHAIN_SERVICE, "-a", KEYCHAIN_ACCOUNT, ...this.keychain]).pipe(
        Effect.as(true),
        Effect.catchIf((error) => error.code === 44, () => Effect.succeed(false)),
      ),
    );
  }

  store(password: string): Effect.Effect<void, RunFailed> {
    return refuseUnsafe(password).pipe(Effect.andThen(onMac(this.kept.write(KEYCHAIN_ACCOUNT, password).pipe(Effect.mapError(asRunFailed)))));
  }
}

/** The password in the sign-ins file `file`, the archive's own on its volume. */
export class SignInsPasswordStore implements PasswordStore {
  readonly command: string;
  private readonly kept = secretTexts(KEYCHAIN_SERVICE);
  constructor(file: string) {
    this.command = printCommand(file, KEYCHAIN_SERVICE, KEYCHAIN_ACCOUNT);
  }

  has(): Effect.Effect<boolean, RunFailed> {
    return this.kept.read(KEYCHAIN_ACCOUNT).pipe(Effect.map((password) => password !== null), Effect.mapError(asRunFailed));
  }

  store(password: string): Effect.Effect<void, RunFailed> {
    return refuseUnsafe(password).pipe(Effect.andThen(this.kept.write(KEYCHAIN_ACCOUNT, password).pipe(Effect.mapError(asRunFailed))));
  }
}

/** This archive's: the sign-ins file's on a locked volume, else the login Keychain's. */
export const passwordStore = (): PasswordStore => {
  const folders = onVolume();
  return folders ? new SignInsPasswordStore(folders.signIns) : new KeychainPasswordStore();
};

/** A new password: 32 random bytes, as 43 letters, digits, _ and -. */
export function newPassword(): string {
  return randomBytes(32).toString("base64url");
}
