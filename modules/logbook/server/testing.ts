// What the logbook's tests share: whether any file of an archive's folder holds some words, read as bytes, every
// database, its WAL and anything else in it, so a test of erasing proves that nothing of an entry is left anywhere the
// archive keeps its files, not only in logbook.sqlite (the record of edits is in core.sqlite).

import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

/** Whether any file under `folder` holds `text` anywhere in its bytes, a page or a WAL frame left behind included. */
export async function folderHolds(folder: string, text: string): Promise<boolean> {
  const entries = await readdir(folder, { recursive: true, withFileTypes: true });
  const files = entries.filter((entry) => entry.isFile()).map((entry) => join(entry.parentPath, entry.name));
  const bytes = await Promise.all(files.map((file) => readFile(file).catch(() => Buffer.alloc(0))));
  return bytes.some((b) => b.includes(text));
}
