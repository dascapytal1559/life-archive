// The posters and covers, each kept in the archive's folder (modules/media/art/, named by the hash of its bytes), so the
// Films and Books tables draw the archive's own copy (http.ts serves it) and no page ever asks another site for one:
// which films he watched stays on this Mac. Fetched once, as a film or book is looked up; a picture the web would not
// give is left out, and the row is drawn without one.

import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { ART_FOLDER, MEDIA } from "./db.ts";
import type { Web } from "./lookup/web.ts";

/** The picture types kept, and the extension each is kept under. */
const KINDS: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif" };

/** A kept picture's name: its hash and extension, nothing else, so a path never leaves the folder. */
export const ART_NAME = /^[0-9a-f]{32}\.(jpg|png|webp|gif)$/;

/** The folder the pictures are kept in, in the archive's folder `folder`. */
export const artFolder = (folder: string): string => join(folder, "modules", MEDIA, ART_FOLDER);

/** The media type a kept picture is served as. */
export const artType = (name: string): string => Object.entries(KINDS).find(([, ext]) => name.endsWith(`.${ext}`))?.[0] ?? "application/octet-stream";

/** Keeps the picture at `url`: its file's name in the art folder, or null when the web gave none (said in `failed`). */
export async function keepArt(web: Web, folder: string, url: string): Promise<{ file: string | null; failed: string | null }> {
  let got: { bytes: Uint8Array; type: string };
  try {
    got = await web.file(url);
  } catch (error) {
    return { file: null, failed: (error as Error).message };
  }
  const ext = KINDS[got.type];
  if (!ext) return { file: null, failed: `the picture came as ${got.type || "no type"}, not an image` };
  const name = `${createHash("sha256").update(got.bytes).digest("hex").slice(0, 32)}.${ext}`;
  const dir = artFolder(folder);
  await mkdir(dir, { recursive: true });
  try {
    await writeFile(join(dir, name), got.bytes, { flag: "wx" });
  } catch (error) {
    // The same picture is kept already (two editions with one cover).
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
  }
  return { file: name, failed: null };
}
