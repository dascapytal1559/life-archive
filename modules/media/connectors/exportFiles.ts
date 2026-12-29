// The files an export holds, whether it was unpacked in its folder (platform-exports/<platform>/<date>/) or left there as
// the zip the platform sent: every file at any depth whose path a reader asks for, as text. A platform's export is only
// read, never changed or copied.

import { readdir, readFile, stat } from "node:fs/promises";
import { join, relative } from "node:path";
import { ZipFile } from "life-archive/sdk/connector.ts";

/**
 * The text of each file under `source` (a folder, a zip, or a folder holding zips) whose path `wanted` keeps, by that
 * path in lower case with / between its parts: from the folder, then from inside the zip that holds it.
 */
export async function exportTexts(source: string, wanted: (path: string) => boolean): Promise<Array<{ path: string; text: string }>> {
  const found: Array<{ path: string; text: string }> = [];
  const fromZip = async (file: string) => {
    const zip = await ZipFile.open(file);
    try {
      for (const entry of zip.entries) {
        const path = entry.name.toLowerCase();
        if (!path.endsWith("/") && wanted(path)) found.push({ path, text: (await zip.read(entry)).toString("utf8") });
      }
    } finally {
      await zip.close();
    }
  };
  const walk = async (file: string): Promise<void> => {
    if ((await stat(file)).isFile()) {
      const path = relative(source, file).split("\\").join("/").toLowerCase() || file.toLowerCase().split("/").pop()!;
      if (file.toLowerCase().endsWith(".zip")) await fromZip(file);
      else if (wanted(path)) found.push({ path, text: await readFile(file, "utf8") });
      return;
    }
    for (const name of (await readdir(file)).sort()) if (!name.startsWith(".")) await walk(join(file, name));
  };
  await walk(source);
  return found;
}

/** The last part of a path. */
export const nameOf = (path: string): string => path.split("/").pop() ?? path;

/** Whether a path is in a folder an export keeps what was deleted in (Letterboxd's deleted/ and orphaned/). */
export const inDeleted = (path: string): boolean => /(^|\/)(deleted|orphaned)\//.test(path);
