// Where an export a round waits for may be saved on this Mac (docs/data.md's "Exports on this Mac"): the export
// browser's own downloads (the SDK's exportBrowser), where it saves every export it downloads, and the owner's own downloads folder,
// for Discord's data package alone, whose emailed link the owner opens in whichever browser he likes when the collector
// could not fetch it (emailedPackage.ts). Nothing of his own downloads is ever listed but a Discord package's name, and a
// package.zip of anything else is none (isDiscordPackage).
//
// Plain and synchronous but for the listing (docs/effect.md's "Which side of the rule").

import { closeSync, existsSync, fstatSync, openSync, readFileSync, readSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { EXPORT_PLATFORMS, type PlatformId } from "../cuaExports/plan.ts";

/** A name an export's download of `platforms` may have, as Chrome saves it ("messages (1).zip") or as renamed ("messages-1.zip"). */
export const isExportName = (name: string, platforms: readonly PlatformId[] = EXPORT_PLATFORMS.map((p) => p.id)): boolean =>
  EXPORT_PLATFORMS.some((p) => platforms.includes(p.id) && (p.files.test(name) || p.files.test(name.replace(/ \((\d+)\)(\.[a-z]+)$/, "-$1$2"))));

/** How much of a zip's end is looked at for its list of files, which is there. */
const LIST_BYTES = 16 * 1024 * 1024;

/** Whether the zip at `path` is Discord's data package: its list of files holds Messages/index.json, as each does. */
export function isDiscordPackage(path: string): boolean {
  let fd: number;
  try {
    fd = openSync(path, "r");
  } catch {
    return false;
  }
  try {
    const { size } = fstatSync(fd);
    const tail = Buffer.alloc(Math.min(size, LIST_BYTES));
    readSync(fd, tail, 0, tail.length, size - tail.length);
    return tail.includes("Messages/index.json") || tail.includes("messages/index.json");
  } finally {
    closeSync(fd);
  }
}

/** A folder downloads are looked for in, and which names of it a round may see. */
export interface DownloadPlace {
  readonly folder: string;
  readonly takes: (name: string) => boolean;
}

/** The owner's own downloads folder: his everyday Chrome's chosen one (its Default profile's preferences, read only), else ~/Downloads. */
export function ownDownloads(home = homedir(), os = process.platform): string {
  const chrome = os === "darwin" ? join(home, "Library", "Application Support", "Google", "Chrome") : join(home, ".config", "google-chrome");
  try {
    const chosen = (JSON.parse(readFileSync(join(chrome, "Default", "Preferences"), "utf8")) as { download?: { default_directory?: unknown } }).download?.default_directory;
    if (typeof chosen === "string" && chosen.startsWith("/")) return chosen;
  } catch {
    // no preferences to read: Chrome's own default
  }
  return join(home, "Downloads");
}

/** Where a round's downloads are looked for: the export browser's (every export's name), then the owner's own (Discord's package alone). */
export const downloadPlaces = (exportDownloads: string, own = ownDownloads()): DownloadPlace[] => [
  { folder: exportDownloads, takes: (name) => isExportName(name) },
  { folder: own, takes: (name) => isExportName(name, ["discord"]) && isDiscordPackage(join(own, name)) },
];

/** The path of a download by its bare name, in the first place that takes and holds it; null when none does. */
export function findDownload(places: readonly DownloadPlace[], name: string): string | null {
  if (!name || name.includes("/") || name.startsWith(".")) return null;
  for (const place of places) {
    if (place.takes(name) && existsSync(join(place.folder, name))) return join(place.folder, name);
  }
  return null;
}
