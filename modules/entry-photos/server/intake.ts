// A photo as an agent hands it over (entry_photos_attach's `photos`): by its path on the archive's machine (an agent on
// it holding the file the owner sent it, at its full quality), or its bytes inline, base64 (an agent elsewhere). Either
// way the bytes are read whole and kept as they are, never changed or made smaller; what is no picture (by its first
// bytes, never its name), is empty or is too big is refused, naming it, and so is a call whose photos weigh too much
// together, before any file of it is read. A photo may come with his words for it (its caption, kept as he gave them,
// only the whitespace around them taken off) and the name he sent it under, which takes the place of the path's own. A path into a place of the sensitive tier (the archive's own folder, a Photos library, which holds his Hidden album,
// the Mac's messages and the rest: the SDK's agentGivenPath) is refused too, as health's filing refuses it.

import { readFile, stat } from "node:fs/promises";
import { basename } from "node:path";
import { agentGivenPath } from "life-archive/sdk/server.ts";
import { pictureKind, PICTURE_TYPES, takenAt } from "./picture.ts";
import { MOST_CAPTION_CHARACTERS, type Handed } from "./store.ts";

/** The most one photo may weigh: a phone's photo is a few MB, a camera's raw-sized JPEG tens. */
export const MOST_PHOTO_BYTES = 48 * 1024 * 1024;

/** The most photos one call attaches. */
export const MOST_PHOTOS = 20;

/** The most the photos of one call may weigh together, so one call never reads more than this into the server. */
export const MOST_CALL_BYTES = 4 * MOST_PHOTO_BYTES;

/** A photo as an agent gave it: a path, or base64 bytes; with the name he sent it under and his words for it, each optional. */
export interface Given {
  readonly path?: string | undefined;
  readonly data?: string | undefined;
  readonly name?: string | undefined;
  readonly caption?: string | undefined;
}

/** Why a photo handed over cannot be attached, said to the agent as it is. */
export class IntakeRefused extends Error {}

const refuse = (message: string): never => {
  throw new IntakeRefused(message);
};

/** A name as a file's own name: its last step, no control characters, at most 255 characters; null when nothing is left. */
function plainName(name: string): string | null {
  const last = name.split(/[\\/]/).pop() ?? "";
  const clean = last.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 255);
  return clean === "" || clean === "." || clean === ".." ? null : clean;
}

/** Base64 (or a data: address holding it) as bytes; null for anything that is not base64. */
function base64Bytes(data: string): Buffer | null {
  const body = data.trim().replace(/^data:[^;,]*;base64,/i, "").replace(/\s+/g, "");
  if (body === "" || !/^[A-Za-z0-9+/_-]*={0,2}$/.test(body)) return null;
  return Buffer.from(body.replace(/-/g, "+").replace(/_/g, "/"), "base64");
}

/**
 * His words for a photo as they are kept: as given, only the whitespace around them taken off; null for none (nothing
 * given, or only whitespace); a reason when they are longer than a caption holds.
 */
export function captionOf(caption: string | undefined): { caption: string | null } | { refused: string } {
  const words = caption?.trim() ?? "";
  if (words === "") return { caption: null };
  const characters = [...words].length;
  return characters > MOST_CAPTION_CHARACTERS ? { refused: `its caption is ${characters} characters; one holds at most ${MOST_CAPTION_CHARACTERS}` } : { caption: words };
}

const megabytes = (bytes: number): number => Math.ceil(bytes / 1024 / 1024);

/** One photo found, not read yet: a file's real path and size, or the bytes given inline; with its name. */
type Found = { readonly which: string; readonly n: number; readonly name: string | null; readonly caption: string | null } & ({ readonly real: string; readonly size: number } | { readonly bytes: Buffer });

/** Finds what one photo `given` is, the `n`th of the call (for the words), a path into a place of the sensitive tier refused. */
async function findOne(given: Given, n: number, dataDir: string): Promise<Found> {
  const which = `photo ${n}`;
  const path = given.path?.trim();
  if ((path === undefined || path === "") === (given.data === undefined)) refuse(`${which} gives a path or its data (base64), one of the two`);
  const said = captionOf(given.caption);
  if ("refused" in said) return refuse(`${which}: ${said.refused}`);
  const caption = said.caption;
  if (path !== undefined && path !== "") {
    const at = agentGivenPath(path, dataDir);
    if ("refused" in at) return refuse(`${which}: ${at.refused}`);
    const info = await stat(at.real).catch(() => refuse(`${which}: there is no file at ${path}`));
    if (!info.isFile() || info.size === 0) refuse(`${which}: ${path} is no file with anything in it`);
    if (info.size > MOST_PHOTO_BYTES) refuse(`${which}: ${basename(at.real)} is ${megabytes(info.size)} MB; a photo is at most ${megabytes(MOST_PHOTO_BYTES)} MB`);
    return { which, n, name: (given.name === undefined ? null : plainName(given.name)) ?? plainName(basename(at.real)), caption, real: at.real, size: info.size };
  }
  const bytes = base64Bytes(given.data!) ?? refuse(`${which}: its data is not base64`);
  if (bytes.length === 0) refuse(`${which}: its data is empty`);
  if (bytes.length > MOST_PHOTO_BYTES) refuse(`${which} is ${megabytes(bytes.length)} MB; a photo is at most ${megabytes(MOST_PHOTO_BYTES)} MB`);
  return { which, n, name: given.name === undefined ? null : plainName(given.name), caption, bytes };
}

/** Reads the photo `found`, refusing what is no picture. */
async function readOne(found: Found): Promise<Handed> {
  const bytes = "bytes" in found ? found.bytes : await readFile(found.real);
  const kind = pictureKind(bytes) ?? refuse(`${found.which}${found.name ? ` (${found.name})` : ""} is no picture this archive keeps (${PICTURE_TYPES.join(", ")}), by its bytes`);
  return { bytes, name: found.name ?? `photo-${found.n}.${kind.extension}`, caption: found.caption, type: kind.type, extension: kind.extension, takenAt: takenAt(bytes) };
}

/**
 * Reads every photo `given`, in order, refusing the call whole when one cannot be attached (IntakeRefused), so nothing
 * is half done: each is found first, and the call refused when together they weigh more than MOST_CALL_BYTES, before
 * any file is read.
 */
export async function readGiven(given: readonly Given[], dataDir: string): Promise<Handed[]> {
  if (given.length === 0) refuse("photos is empty: give at least one");
  if (given.length > MOST_PHOTOS) refuse(`one call attaches at most ${MOST_PHOTOS} photos; attach the rest with another`);
  const found: Found[] = [];
  for (const [i, one] of given.entries()) found.push(await findOne(one, i + 1, dataDir));
  const total = found.reduce((sum, one) => sum + ("bytes" in one ? one.bytes.length : one.size), 0);
  if (total > MOST_CALL_BYTES) refuse(`these photos weigh ${megabytes(total)} MB together; one call attaches at most ${megabytes(MOST_CALL_BYTES)} MB, so attach the rest with another`);
  const handed: Handed[] = [];
  for (const one of found) handed.push(await readOne(one));
  return handed;
}
