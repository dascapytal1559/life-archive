// A browser kept beside the archive must not become part of a backup of the archive or share a folder with another
// program. In particular, a missing mount point is never a request to make the path to it.

import { lstatSync, mkdirSync, realpathSync } from "node:fs";
import { basename, join, relative, sep } from "node:path";
import { archiveFolder, archiveVolume, ownArchiveSetting } from "../dataHome.ts";
import { type ArchiveVolume, refuseOutside, VolumeMisset } from "../volume/volume.ts";

export const BROWSER_FOLDER = "export-browser";

/** On the encrypted volume, also check the destinations that receive downloads before Chrome starts (emailed exports). */
export function privateStorage(volume: ArchiveVolume, dataDir: string, named: string | undefined): string {
  const folder = named || join(dataDir, BROWSER_FOLDER);
  if (named) {
    const archive = relative(realpathSync.native(volume.root), realpathSync.native(dataDir)).split(sep)[0]!;
    const name = basename(named);
    if (named !== join(volume.root, name) || name.startsWith(".") || name.normalize().toLowerCase() === archive.normalize().toLowerCase()) {
      throw new VolumeMisset("LIFE_ARCHIVE_BROWSER_FOLDER must name a separate folder directly on the volume, outside the archive");
    }
  }
  // Both the phone stop and the holder listen on Unix sockets here. Node silently truncates a long socket path.
  if (Buffer.byteLength(join(folder, "agent.sock")) >= 104) throw new VolumeMisset("choose a shorter LIFE_ARCHIVE_BROWSER_FOLDER for the browser sockets");
  for (const path of [folder, join(folder, "profile"), join(folder, "downloads")]) {
    refuseOutside(volume, path);
    try {
      mkdirSync(path, { mode: 0o700 });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    }
    const there = lstatSync(path);
    if (!there.isDirectory() || there.uid !== process.getuid!() || (there.mode & 0o777) !== 0o700) {
      throw new VolumeMisset(`${path} must be a private folder of this account (0700), not a link`);
    }
  }
  return folder;
}

/** The archive installs the phone route even when the browser cannot run. Only a job prepares the folders. */
export function browserFolder(dataDir: string): string {
  const named = ownArchiveSetting("LIFE_ARCHIVE_VOLUME") && ownArchiveSetting("LIFE_ARCHIVE_BROWSER_FOLDER");
  return named || join(dataDir, BROWSER_FOLDER);
}

/** Before using a profile or collecting downloads, check the mount and the destination again, even after a wait. */
export function prepareStorage(folder: string): void {
  const volume = archiveVolume();
  if (!volume) return;
  const dataDir = archiveFolder();
  const named = ownArchiveSetting("LIFE_ARCHIVE_BROWSER_FOLDER");
  if (folder !== (named || join(dataDir, BROWSER_FOLDER))) throw new VolumeMisset("the export browser's folder has changed");
  privateStorage(volume, dataDir, named);
}
