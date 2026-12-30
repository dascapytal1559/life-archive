// The password of the iPhone's encrypted backup, which the importers that read the backup (extract-wechat,
// extract-calls, take-from-backup, the top-up) are handed only when the backup is encrypted: from the login Keychain,
// or the sign-ins file of an archive on a locked volume, through the core's door (sdk/server.ts's keychainStore; a module
// never calls `security` itself), else typed at a prompt in the terminal with nothing shown (off macOS, where there is no
// Keychain, the prompt is the only way). It is never in a file of its own, an argument, an environment variable, a log
// line or printed (AGENTS.md). A run with no terminal and no saved password (the top-up's, off macOS) cannot read an
// encrypted backup, and says so.
//
// `npm run module -- friend-map iphone-backup-password save` keeps it there (backupPasswordCommand.ts).

import { Effect } from "effect";
import { keychainStore, type SecretStore } from "life-archive/sdk/server.ts";

/** The Keychain service the password is kept under, by the name PASSWORD_NAME. */
export const PASSWORD_SERVICE = "life-archive.iphone-backup";
export const PASSWORD_NAME = "password";
export const SAVE_COMMAND = "npm run module -- friend-map iphone-backup-password save";

/** No password is saved, none could be asked for, and the backup is encrypted. */
export class NoSavedBackupPassword extends Error {
  constructor(keychain: boolean) {
    super(
      keychain
        ? `the iPhone's backup is encrypted, and no password for it is saved: save it with ${SAVE_COMMAND}, or run this in a terminal to type it`
        : "the iPhone's backup is encrypted, and off macOS its password is only ever typed: run this in a terminal to type it (a run with no terminal, such as the top-up's, needs a Mac for now)",
    );
  }
}

/** The Keychain's store of it (a test hands its own); null off macOS, which has none. */
export const passwordStore = (): SecretStore | null => (process.platform === "darwin" ? keychainStore(PASSWORD_SERVICE) : null);

/** Reads one line typed in the terminal with nothing shown; null when there is no terminal to type it in. */
export function hiddenLine(prompt: string): Promise<string> | null {
  const input = process.stdin;
  if (!input.isTTY) return null;
  process.stdout.write(prompt);
  input.setRawMode(true);
  input.resume();
  input.setEncoding("utf8");
  return new Promise<string>((done, fail) => {
    let typed = "";
    const onData = (chunk: string) => {
      for (const char of chunk) {
        if (char === "\r" || char === "\n") {
          input.off("data", onData);
          return done(typed);
        }
        if (char === "\u0003") {
          input.off("data", onData);
          return fail(new Error("stopped"));
        }
        typed = char === "\u007f" || char === "\b" ? typed.slice(0, -1) : typed + char;
      }
    };
    input.on("data", onData);
  }).finally(() => {
    input.setRawMode(false);
    input.pause();
    process.stdout.write("\n");
  });
}

/**
 * Where the password comes from, asked for only when a backup is encrypted: the store's (the Keychain's, on macOS),
 * else `ask`'s (typed at the terminal), else none, which fails saying how to give it.
 */
export function backupPassword({ store = passwordStore, ask = () => hiddenLine("The iPhone backup's password (nothing is shown as you type): ") }: { store?: () => SecretStore | null; ask?: () => Promise<string> | null } = {}): () => Promise<string> {
  return async () => {
    const keychain = store();
    const saved = keychain === null ? null : await Effect.runPromise(keychain.get<string>(PASSWORD_NAME));
    if (typeof saved === "string" && saved !== "") return saved;
    const typed = await ask();
    if (typed === null) throw new NoSavedBackupPassword(keychain !== null);
    if (typed === "") throw new Error("no password was typed");
    return typed;
  };
}
