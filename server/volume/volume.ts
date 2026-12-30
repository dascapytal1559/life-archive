// The locked volume the archive's folder may sit on (docs/locked-volume.md): LIFE_ARCHIVE_VOLUME, in .env.local, holds
// the APFS volume's UUID, and LIFE_ARCHIVE_DATA is then a folder under its mount point, /Volumes/<name>. With none named,
// the default, nothing here runs.
//
// "Open" means that very volume, encrypted, mounted there. Its UUID decides, never its name: while it is locked another
// disk of the same name can take the mount point, and a volume with no passphrase, not yet or no longer, would take the
// archive's data unencrypted. Only diskutil knows, and never a file: a file on a volume is copied, or stays as the volume
// is decrypted. Asking takes about a third of a second, so a process keeps a "yes" for its ordinary reads while the same
// disk stays mounted there (isOpen). A volume can be decrypted where it is mounted, which that does not see, so a program
// that waited, for days it may be, has it asked afresh before it goes on (isOpenNow, untilOpen.ts).
//
// This file reads no setting: dataHome.ts hands it the two values, and imports it, so it must not import dataHome.ts.

import { execFileSync } from "node:child_process";
import { existsSync, lstatSync, realpathSync, statSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";

export interface ArchiveVolume {
  /** Its APFS volume UUID, which is also its one passphrase's user: the Disk User's. */
  readonly uuid: string;
  /** Where it is mounted while it is open: /Volumes/<name>. */
  readonly root: string;
}

/** What diskutil says of the volume this moment. `elsewhere`: mounted, but another disk has its mount point; `unmounted`: its key is still held, so nothing has asked for the passphrase. */
export type VolumeState =
  | { readonly is: "open" }
  | { readonly is: "locked" }
  | { readonly is: "unmounted" }
  | { readonly is: "no-passphrase"; readonly mounted: boolean }
  | { readonly is: "elsewhere"; readonly at: string }
  | { readonly is: "missing" };

/** LIFE_ARCHIVE_VOLUME cannot be used as it is written: the message is the one sentence said. */
export class VolumeMisset extends Error {
  constructor(why: string) {
    super(`LIFE_ARCHIVE_VOLUME cannot be used: ${why} (docs/locked-volume.md).`);
    this.name = "VolumeMisset";
  }
}

/** The archive's volume is not open: the message is the one sentence a command, a job or an agent's call says. */
export class ArchiveLocked extends Error {
  constructor(page: string) {
    super(`The archive is locked, so nothing was read or written: unlock it at ${page}.`);
    this.name = "ArchiveLocked";
  }
}

const UUID = /^[0-9A-F]{8}(?:-[0-9A-F]{4}){3}-[0-9A-F]{12}$/i;

/** The folder on the volume that is the archive's working files' alone (volumeFolders), which no archive's folder may be or be in. */
const PRIVATE = ".life-archive";

/** The volume `uuid`, with the archive's folder `folder` on it. */
export function volumeOn(uuid: string, folder: string, platform: NodeJS.Platform = process.platform): ArchiveVolume {
  if (platform !== "darwin") throw new VolumeMisset("it names a macOS volume, and this is not a Mac");
  if (!UUID.test(uuid)) throw new VolumeMisset("it is not a volume's UUID, as diskutil info prints it");
  const root = folder.match(/^\/Volumes\/[^/]+(?=\/)/)?.[0];
  if (!root) throw new VolumeMisset("LIFE_ARCHIVE_DATA must then be a folder on that volume, /Volumes/<its name>/<folder>");
  // No single quoted path in a command holds one: restic's own reading of its password's command (signInsFile.ts) has no way to.
  if (/['"\\\p{Cc}]/u.test(root)) throw new VolumeMisset("the volume's name may hold no quote, apostrophe, backslash or line break, as the command that gives restic its password could not name it: diskutil rename gives it another");
  // Without case, as a Mac's disks compare names.
  if (folder.slice(root.length + 1).split("/")[0]!.toLowerCase() === PRIVATE) throw new VolumeMisset(`${root}/${PRIVATE} is for its working files, so LIFE_ARCHIVE_DATA must be another folder there`);
  return { uuid: uuid.toUpperCase(), root };
}

/** One key's value in the top dict of `diskutil info -plist`: a string, or a boolean's tag. */
function plistKey(xml: string, name: string): string | undefined {
  const found = xml.match(new RegExp(`<key>${name}</key>\\s*(?:<string>([^<]*)</string>|<(true|false)/>)`));
  return (found?.[1] ?? found?.[2])?.replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&amp;", "&");
}

/** What `diskutil info -plist <uuid>` says of `volume`. */
export function stateFrom(xml: string, { uuid, root }: ArchiveVolume): VolumeState {
  if (plistKey(xml, "Error") === "true" || plistKey(xml, "VolumeUUID")?.toUpperCase() !== uuid) return { is: "missing" };
  const at = plistKey(xml, "MountPoint") ?? "";
  if (at !== "" && at !== root) return { is: "elsewhere", at };
  if (plistKey(xml, "Encryption") !== "true") return { is: "no-passphrase", mounted: at !== "" };
  if (at === root) return { is: "open" };
  return { is: plistKey(xml, "Locked") === "true" ? "locked" : "unmounted" };
}

/** diskutil's, by its full path: a job's PATH need not have it. */
export const DISKUTIL = "/usr/sbin/diskutil";

/** The volume's state, asked of diskutil now. */
export function volumeState(volume: ArchiveVolume): VolumeState {
  let answer: string;
  try {
    answer = execFileSync(DISKUTIL, ["info", "-plist", volume.uuid], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  } catch (error) {
    // No such volume is exit 1, said in its plist; anything else has no plist, and reads as missing too.
    answer = String((error as { stdout?: string }).stdout ?? "");
  }
  return stateFrom(answer, volume);
}

/**
 * On the volume from before its first passphrase is set until its first unlock (work.ts). diskutil sets one only on a
 * mounted volume, which is then encrypted and open for the moment before it is locked: until an unlock has proved the
 * passphrase was saved right, nothing may be kept there, so every waiting program reads this mark and waits on.
 */
export const SETTING_UP = ".life-archive-setting-up";

export const settingUp = ({ root }: ArchiveVolume): boolean => existsSync(join(root, SETTING_UP));

/** Whether something is mounted at `root`: its device is not its parent's. */
export function mounted(root: string): boolean {
  const here = statSync(root, { throwIfNoEntry: false });
  return here !== undefined && here.dev !== statSync(dirname(root)).dev;
}

/** What this process has seen open, by its UUID: the mounted folder it was, which no other disk's is. */
const seenOpen = new Map<string, string>();

/** Whether the volume is open (see the top of this file). A "yes" of diskutil's is kept for as long as the same disk stays mounted there; a "no" never is. `state` is a test's stand-in for it. */
export function isOpen(volume: ArchiveVolume, state: (volume: ArchiveVolume) => VolumeState = volumeState): boolean {
  if (!mounted(volume.root)) return false;
  const { dev, ino, birthtimeMs } = statSync(volume.root);
  const here = `${volume.root} ${dev} ${ino} ${birthtimeMs}`;
  if (seenOpen.get(volume.uuid) === here) return true;
  if (state(volume).is !== "open" || settingUp(volume)) return false;
  seenOpen.set(volume.uuid, here);
  return true;
}

/** Whether it is open this moment, asked of diskutil whatever this process has seen: decrypted where it is mounted, a volume is the same folder of the same disk, so isOpen would go on saying yes. */
export function isOpenNow(volume: ArchiveVolume, state?: (volume: ArchiveVolume) => VolumeState): boolean {
  seenOpen.delete(volume.uuid);
  return isOpen(volume, state);
}

/**
 * Refuses the archive's folder `folder` unless it is, every link followed, a folder of its own on the open volume: one
 * that leads off it would be kept unencrypted, and one the working files are in would take the sign-ins into its
 * backups. One not made yet is judged by what is there of its path.
 */
export function refuseOutside({ root }: ArchiveVolume, folder: string): void {
  let there = folder;
  while (!lstatSync(there, { throwIfNoEntry: false })) there = dirname(there);
  const real = realpathSync.native(root);
  let within: string[];
  try {
    if (statSync(there).dev !== statSync(root).dev) throw new Error("another disk's");
    within = relative(real, join(realpathSync.native(there), relative(there, folder))).split(sep);
  } catch {
    // A link to nothing leads who knows where.
    within = [".."];
  }
  if (["", "..", PRIVATE].includes(within[0]!.toLowerCase())) throw new VolumeMisset(`LIFE_ARCHIVE_DATA (${folder}) must lead to a folder of its own on that volume, beside ${PRIVATE}, and it leads elsewhere`);
}

/** Where the archive keeps what is not its data on the volume: in one folder of its own beside the archive's, so nothing else there is taken for its files and no backup of the archive's folder holds them. */
export const volumeFolders = ({ root }: ArchiveVolume) => ({
  own: join(root, PRIVATE),
  temporary: join(root, PRIVATE, "tmp"),
  /** Codex's home for the archive: its sign-in, its settings and its databases, whose log keeps the text of what it was asked. */
  codex: join(root, PRIVATE, "codex"),
  logs: join(root, PRIVATE, "logs"),
  signIns: join(root, PRIVATE, "sign-ins.json"),
});
