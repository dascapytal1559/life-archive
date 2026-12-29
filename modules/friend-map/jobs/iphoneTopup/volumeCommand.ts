// The password of the encrypted volume the iPhone's backups are on, kept in the login Keychain for the top-up, which
// unlocks the volume when macOS left it locked (volume.ts):
//
//   npm run module -- friend-map iphone-backup-volume-password <word>, where <word> is:
//
//   save     takes the password on its standard input (a pipe), or typed twice with nothing shown at a terminal, checks
//            that it unlocks the volume the folder of backups is on (diskutil's -verify, which unlocks nothing), and
//            keeps it in the Keychain; it keeps nothing when the check fails, or when there is no such volume to check
//   forget   removes it from the Keychain
//
// The password is never a file, printed, logged, an argument or an environment variable of this command's. Off macOS
// there is no Keychain and no such volume.

import "life-archive/sdk/command.ts";
import { homedir } from "node:os";
import { resolve } from "node:path";
import { text } from "node:stream/consumers";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { Effect } from "effect";
import type { SecretStore } from "life-archive/sdk/server.ts";
import { hiddenLine } from "../../connectors/backupPassword.ts";
import { finderBackups } from "../../connectors/iphoneBackup.ts";
import { liveVolumes, VOLUME_PASSWORD_NAME, volumeOf, volumePasswordStore, Volumes } from "./volume.ts";

/** Keeps `password` in `store` once it unlocks the volume `backups` is on: what was done, as a line to say. */
export const saveVolumePassword = Effect.fn("saveVolumePassword")(function* (password: string, store: SecretStore, backups: string) {
  if (password === "") return yield* Effect.fail(new Error("the password is empty: nothing saved"));
  const name = yield* Effect.promise(() => volumeOf(backups));
  if (name === null) return yield* Effect.fail(new Error(`${backups} is on no volume of its own (/Volumes/<name>): nothing saved`));
  const volumes = yield* Volumes;
  const state = yield* volumes.state(name);
  if (state === null) return yield* Effect.fail(new Error(`there is no ${name} volume (is its disk connected?): nothing saved`));
  if (!(yield* volumes.opens(state.uuid, password))) return yield* Effect.fail(new Error(`the password does not unlock the ${name} volume: nothing saved`));
  yield* store.set(VOLUME_PASSWORD_NAME, password);
  return `The ${name} volume's password is saved in the Keychain; it unlocks the volume, and the top-up unlocks it with it when it is locked.`;
});

/** The password as given: its standard input, less one line ending, when that is a pipe; else typed twice at the terminal. */
async function given(): Promise<string> {
  if (!process.stdin.isTTY) return (await text(process.stdin)).replace(/\r?\n$/, "");
  const typed = (prompt: string) => hiddenLine(prompt) ?? Promise.reject(new Error("type the password in a terminal: nothing saved"));
  const password = await typed("The iPhone Backup volume's password (nothing is shown as you type): ");
  if ((await typed("Again: ")) !== password) throw new Error("the two did not match: nothing saved");
  return password;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { positionals } = parseArgs({ allowPositionals: true });
  const usage = "Usage: npm run module -- friend-map iphone-backup-volume-password save | forget";
  try {
    const [word, ...rest] = positionals;
    const store = volumePasswordStore();
    if (rest.length > 0 || (word !== "save" && word !== "forget")) throw new Error(usage);
    if (store === null) throw new Error("this is not a Mac: there is no Keychain, and no such volume to unlock");
    if (word === "save") console.log(await Effect.runPromise(saveVolumePassword(await given(), store, finderBackups(homedir())).pipe(Effect.provide(liveVolumes))));
    else {
      await Effect.runPromise(store.remove(VOLUME_PASSWORD_NAME));
      console.log("The iPhone Backup volume's password is no longer in the Keychain.");
    }
  } catch (error) {
    console.error((error as Error).message);
    process.exitCode = 1;
  }
}
