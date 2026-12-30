// The warehouse's bookmarks (llm_file, warehouse.ts) after the archive moved to another computer. A bookmark names its
// file by its whole path, so the same file under another home (or profiles' folder, or Infinitary data folder) would be
// a new one, and its old path a second file of its session that is nowhere, for which the import refuses the session.
// So each bookmark made under a folder that is none of this computer's is carried to the file here in the same place
// below its home (WarehouseSource.place), the tool's or the archive's copy of it. One with no such file here stays as
// it is. Where nothing moved, no bookmark is touched.

import { sep } from "node:path";
import type { Db } from "life-archive/sdk/server.ts";
import { originOf, type SessionFile, type WarehouseSource } from "./sources.ts";

/** Carries the bookmarks made under another home to the same files among `files` (warehouseFiles of `sources`); how many. */
export function carryBookmarks(db: Db, sources: readonly WarehouseSource[], files: readonly SessionFile[]): number {
  const roots = sources.map(({ root }) => root + sep);
  const elsewhere = (db.prepare("SELECT path, origin FROM llm_file").all() as Array<{ path: string; origin: string }>).filter(({ path }) => !roots.some((root) => path.startsWith(root)));
  if (elsewhere.length === 0) return 0;
  const byPlace = new Map(files.flatMap((file) => (file.source.place === undefined ? [] : [[file.source.place ? `${file.source.place}/${file.rel}` : file.rel, file] as const])));
  // An indexed session's row names its file by the old path too, so it is read once more. What was left out, or measured
  // for a connector (whose row names the archive's own copy), names none. The file may have a bookmark already, from a
  // pass that failed on it: the carried one, which says whose file it is, takes its place.
  const carry = db.prepare("UPDATE OR REPLACE llm_file SET path = ?, mtime_ms = CASE outcome WHEN 'indexed' THEN -1 ELSE mtime_ms END WHERE path = ?");
  let carried = 0;
  for (const { path, origin } of elsewhere) {
    const file = sameFile(path, byPlace);
    if (!file || originOf(file.source) !== origin) continue;
    carry.run(file.path, path);
    carried++;
  }
  return carried;
}

/** The file in the same place as `path`, whose home is not known: the longest end of it that is a place here. Codex may have compressed it since (.zst). */
function sameFile(path: string, byPlace: ReadonlyMap<string, SessionFile>): SessionFile | undefined {
  const steps = path.split("/");
  for (let from = 1; from < steps.length; from++) {
    const place = steps.slice(from).join("/");
    const file = byPlace.get(place) ?? byPlace.get(`${place}.zst`);
    if (file) return file;
  }
  return undefined;
}
