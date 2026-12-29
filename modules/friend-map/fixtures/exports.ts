// Puts a fixture export where the captain puts a real one: its zips in an
// export folder (data/platform-exports/<platform>/<export date>/ in a data
// folder, or any folder for a connector read on its own), unpacked there,
// since a connector reads an export's media as files where they lie, and the
// import copies each into the media warehouse.

import { copyFile, mkdir } from "node:fs/promises";
import { basename, join } from "node:path";
import { writeZip } from "life-archive/sdk/server.ts";
import { unpackExport } from "../server/platformExports.ts";
import { exportFiles } from "./messenger.ts";

/** Copies the zips into `folder`, unpacks them there, and returns the folder. */
export async function unpackedExport(zips: string | string[], folder: string): Promise<string> {
  await mkdir(folder, { recursive: true });
  for (const zip of [zips].flat()) await copyFile(zip, join(folder, basename(zip)));
  await unpackExport(folder);
  return folder;
}

/** An export's folder in a data folder: data/platform-exports/<platform>/<date>/. */
export function exportFolder(dataDir: string, platform: string, date: string): string {
  return join(dataDir, "platform-exports", platform, date);
}

/**
 * The sample Messenger export as the platform sends it, one zip, `messages.zip`, written into `folder` from its
 * definition (messenger.ts); its path. No copy of it is kept in the repository: a zip there is a file nothing can read
 * for what it holds.
 */
export async function messengerSampleZip(folder: string): Promise<string> {
  await mkdir(folder, { recursive: true });
  const zip = join(folder, "messages.zip");
  await writeZip(zip, exportFiles());
  return zip;
}

/** The sample Messenger export, unpacked as the captain keeps an export: in data/platform-exports/messenger/2026-09-27/. */
export async function sampleMessengerExport(dataDir: string): Promise<string> {
  const folder = exportFolder(dataDir, "messenger", "2026-09-27");
  await messengerSampleZip(folder);
  await unpackExport(folder);
  return folder;
}
