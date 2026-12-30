// The encrypted volume the folder of backups lives on (the import runbook's "Keeping the backup on another disk":
// Finder's folder a link to /Volumes/<name>/Backup), which macOS leaves locked after a restart and after its disk is
// plugged in again. The top-up (round.ts), the backup's one owner, finds it by the name in the link, asks diskutil
// whether it is locked, and unlocks it with its password before it starts a backup: from the login Keychain, or the
// sign-ins file of an archive on a locked volume (through the core's door). The password reaches diskutil on its standard
// input alone (`-stdinpassphrase`): never an argument, a file of its own, an environment variable, a log line or printed.
//
// `npm run module -- friend-map iphone-backup-volume-password save` keeps it there (volumeCommand.ts).
// diskutil is macOS's: off macOS there is no such volume to unlock, and none is looked for.

import { lstat, readlink } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { Context, Effect, Layer } from "effect";
import { keychainStore, run, RunFailed, type SecretStore } from "life-archive/sdk/server.ts";

/** The Keychain service the volume's password is kept under, by the name VOLUME_PASSWORD_NAME. */
export const VOLUME_PASSWORD_SERVICE = "life-archive.iphone-backup-volume";
export const VOLUME_PASSWORD_NAME = "password";
export const VOLUME_SAVE_COMMAND = "npm run module -- friend-map iphone-backup-volume-password save";

/** The Keychain's store of it (a test hands its own); null off macOS, which has none. */
export const volumePasswordStore = (): SecretStore | null => (process.platform === "darwin" ? keychainStore(VOLUME_PASSWORD_SERVICE) : null);

/** The saved password; null when none is saved, or off macOS. */
export const savedVolumePassword = (store: () => SecretStore | null = volumePasswordStore) => async (): Promise<string | null> => {
  const keychain = store();
  const saved = keychain === null ? null : await Effect.runPromise(keychain.get<string>(VOLUME_PASSWORD_NAME));
  return typeof saved === "string" && saved !== "" ? saved : null;
};

/** The name of the volume `backups` is on, from the path or the link it is (`/Volumes/<name>/...`); null when it is on none. */
export async function volumeOf(backups: string): Promise<string | null> {
  const info = await lstat(backups).catch(() => null);
  const target = info?.isSymbolicLink() ? resolve(dirname(backups), await readlink(backups)) : resolve(backups);
  return target.match(/^\/Volumes\/([^/]+)(?:\/|$)/)?.[1] ?? null;
}

export interface VolumeState {
  /** Its APFS volume UUID, which unlocks it. */
  uuid: string;
  locked: boolean;
}

export class Volumes extends Context.Service<Volumes, {
  /** The volume named `name` this moment; null when there is none (its disk not connected). */
  readonly state: (name: string) => Effect.Effect<VolumeState | null, RunFailed>;
  /** Unlocks (and mounts) the volume `uuid` with `password`. */
  readonly unlock: (uuid: string, password: string) => Effect.Effect<void, RunFailed>;
  /** Whether `password` unlocks the volume `uuid`, unlocking nothing. */
  readonly opens: (uuid: string, password: string) => Effect.Effect<boolean, RunFailed>;
}>()("friend-map/Volumes") {}

/** One key's value of the top dict of `diskutil info -plist`: a string, or a boolean's tag. */
const key = (xml: string, name: string): string | null => xml.match(new RegExp(`<key>${name}</key>\\s*(?:<string>([^<]*)</string>|<(true|false)/>)`))?.slice(1).find((value) => value !== undefined) ?? null;

/** What `diskutil info -plist <name>` says of a volume: null for none of that name. */
export function volumeStateFrom(xml: string): VolumeState | null {
  if (key(xml, "Error") === "true") return null;
  const uuid = key(xml, "VolumeUUID");
  return uuid ? { uuid, locked: key(xml, "Locked") === "true" } : null;
}

/** A UUID as diskutil writes one: the one thing of ours put on its command line. */
const UUID = /^[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}$/i;
const checked = (uuid: string) => (UUID.test(uuid) ? Effect.succeed(uuid) : Effect.fail(new RunFailed({ message: `${uuid} is not a volume's UUID` })));

/** diskutil's, on this Mac; off macOS there is no volume to unlock. */
export const liveVolumes = Layer.succeed(Volumes, {
  state: (name) =>
    process.platform !== "darwin" ? Effect.succeed(null)
    : run("diskutil", ["info", "-plist", name]).pipe(
        Effect.map(({ stdout }) => volumeStateFrom(stdout)),
        // No volume of that name: diskutil says so in its plist, and exits 1.
        Effect.catchIf((error) => error.code === 1, () => Effect.succeed(null)),
      ),
  unlock: (uuid, password) => Effect.flatMap(checked(uuid), (id) => run("diskutil", ["apfs", "unlockVolume", id, "-stdinpassphrase"], { input: `${password}\n` })).pipe(Effect.asVoid),
  // A volume made with a password has one crypto user, the Disk User, whose UUID is the volume's; -verify needs it named.
  opens: (uuid, password) =>
    Effect.flatMap(checked(uuid), (id) => run("diskutil", ["apfs", "unlockVolume", id, "-user", id, "-stdinpassphrase", "-verify"], { input: `${password}\n` })).pipe(
      Effect.as(true),
      // "Passphrase not valid" goes to its standard output, with exit 1.
      Effect.catchIf((error) => error.code === 1, () => Effect.succeed(false)),
    ),
});
