// The items' pictures as files: each the image as it came (a maker's product photo, a photo from his email), kept in
// pictures/ of the module's folder in the archive's folder, named by its SHA-256 and its type's extension (wire.ts's
// PICTURE_FILE), so the same picture given to two items is kept once and a file's name says exactly which bytes it
// holds. Its bytes are never changed, so its colours are as its maker or its photographer made them.
//
// What goes in is checked by its own first bytes, never by what a server or a mail says it is: a JPEG, PNG, WebP, GIF or
// AVIF, which every browser draws. Anything else is refused, an SVG among them (it can carry a script) and a HEIC (no
// browser but Safari draws one).
//
// A picture from a web address is downloaded once, by the archive, and kept: the page never asks the maker's site.

import { createHash } from "node:crypto";
import { mkdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { Effect } from "effect";
import { isMissingFile, moduleFolder, writeOnce } from "life-archive/sdk/server.ts";
import { PICTURE_FILE, type PictureType } from "../wire.ts";
import { INVENTORY, InventoryRefused } from "./store.ts";

/** The most bytes one picture may hold: a product photo, or a phone's, is far smaller. */
export const PICTURE_MOST_BYTES = 40 * 1024 * 1024;

/** How long a picture's download may take, from asking to its last byte. */
export const DOWNLOAD_WITHIN_MS = 60_000;

/** Each type kept, and its file's extension. */
const EXTENSIONS: Readonly<Record<PictureType, string>> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif", "image/avif": "avif" };

/** The pictures' folder in the archive's folder `folder`. */
export const picturesFolder = (folder: string): string => join(moduleFolder(folder, INVENTORY), "pictures");

const ascii = (bytes: Uint8Array, from: number, to: number): string => String.fromCharCode(...bytes.subarray(from, to));

/** What `bytes` are, by their own first bytes: one of the types kept, or why they are none. */
export function pictureTypeOf(bytes: Uint8Array): { type: PictureType } | { problem: string } {
  if (bytes.byteLength < 12) return { problem: "it is too short to be a picture" };
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return { type: "image/jpeg" };
  if ([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((byte, i) => bytes[i] === byte)) return { type: "image/png" };
  if (ascii(bytes, 0, 6) === "GIF87a" || ascii(bytes, 0, 6) === "GIF89a") return { type: "image/gif" };
  if (ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 12) === "WEBP") return { type: "image/webp" };
  if (ascii(bytes, 4, 8) === "ftyp") {
    const brand = ascii(bytes, 8, 12);
    if (brand === "avif" || brand === "avis") return { type: "image/avif" };
    if (["heic", "heix", "hevc", "heim", "heis", "mif1", "msf1"].includes(brand)) return { problem: "it is a HEIC picture, which no browser but Safari draws: give a JPEG of it" };
  }
  const start = new TextDecoder().decode(bytes.subarray(0, 256)).trimStart().toLowerCase();
  if (start.startsWith("<svg") || (start.startsWith("<?xml") && start.includes("<svg"))) return { problem: "it is an SVG, which can carry a script: give a JPEG, PNG or WebP of it" };
  if (start.startsWith("<")) return { problem: "it is a web page, not a picture (give the image's own address, not its page's)" };
  return { problem: "it is no picture a browser draws (a JPEG, PNG, WebP, GIF or AVIF)" };
}

/** A picture as kept: its file's name, its type and its size. */
export interface KeptPicture {
  file: string;
  type: PictureType;
  bytes: number;
}

/**
 * Keeps the picture `bytes` in the pictures' folder of the archive's folder `folder`, under its SHA-256, unless that
 * file is there already. Throws InventoryRefused for bytes that are no picture kept, or too many; `what` names them.
 */
export async function keepPicture(folder: string, bytes: Uint8Array, what: string): Promise<KeptPicture> {
  if (bytes.byteLength > PICTURE_MOST_BYTES) throw new InventoryRefused(`${what} is ${bytes.byteLength} bytes, more than a picture may be (${PICTURE_MOST_BYTES})`);
  const sniffed = pictureTypeOf(bytes);
  if ("problem" in sniffed) throw new InventoryRefused(`${what} cannot be a picture: ${sniffed.problem}`);
  const file = `${createHash("sha256").update(bytes).digest("hex")}.${EXTENSIONS[sniffed.type]}`;
  await mkdir(picturesFolder(folder), { recursive: true });
  await writeOnce(join(picturesFolder(folder), file), bytes);
  return { file, type: sniffed.type, bytes: bytes.byteLength };
}

/** The type a picture's file name says, by its extension. */
export const typeOfFile = (file: string): PictureType => (Object.entries(EXTENSIONS).find(([, extension]) => file.endsWith(`.${extension}`))?.[0] ?? "image/jpeg") as PictureType;

/** The path of the picture file `name` in the archive's folder `folder`, or null for a name that is no picture file's. */
export const pictureFileAt = (folder: string, name: string): string | null => (PICTURE_FILE.test(name) ? join(picturesFolder(folder), name) : null);

/** Removes the picture file `file` from the archive's folder `folder`; one already gone is no matter. */
export async function removePictureFile(folder: string, file: string): Promise<void> {
  const path = pictureFileAt(folder, file);
  if (path === null) return;
  await rm(path).catch((error: unknown) => {
    if (!isMissingFile(error)) throw error;
  });
}

/** A web address a picture may be downloaded from: http or https, whole. Throws InventoryRefused for any other. */
export function pictureAddress(text: string): URL {
  let url: URL;
  try {
    url = new URL(text.trim());
  } catch {
    throw new InventoryRefused(`${JSON.stringify(text)} is not a web address`);
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") throw new InventoryRefused(`${JSON.stringify(text)} is not a web address (http or https)`);
  if (url.username !== "" || url.password !== "") throw new InventoryRefused("a picture's address carries no sign-in");
  return url;
}

/**
 * Downloads the picture at `url`, following redirects, within DOWNLOAD_WITHIN_MS and at most PICTURE_MOST_BYTES. Fails
 * with InventoryRefused, saying why, when it cannot be had: the site's answer, a time out, too many bytes.
 */
export const downloadPicture = (url: URL): Effect.Effect<Uint8Array, InventoryRefused> =>
  Effect.tryPromise({
    try: async (signal) => {
      const answer = await fetch(url, {
        signal,
        redirect: "follow",
        headers: { accept: "image/avif,image/webp,image/png,image/jpeg,image/*;q=0.8", "user-agent": "Mozilla/5.0 (compatible; life-archive inventory)" },
      });
      if (!answer.ok) throw new InventoryRefused(`${url.host} answered ${answer.status}${answer.statusText === "" ? "" : ` ${answer.statusText}`}`);
      const said = Number(answer.headers.get("content-length"));
      if (Number.isFinite(said) && said > PICTURE_MOST_BYTES) throw new InventoryRefused(`it is ${said} bytes, more than a picture may be (${PICTURE_MOST_BYTES})`);
      if (answer.body === null) return new Uint8Array();
      const chunks: Uint8Array[] = [];
      let length = 0;
      for await (const chunk of answer.body) {
        length += chunk.byteLength;
        if (length > PICTURE_MOST_BYTES) throw new InventoryRefused(`it is more than a picture may be (${PICTURE_MOST_BYTES} bytes)`);
        chunks.push(chunk);
      }
      return Buffer.concat(chunks);
    },
    catch: (error) => (error instanceof InventoryRefused ? error : new InventoryRefused(`${url.host} could not be reached: ${(error as Error).cause instanceof Error ? ((error as Error).cause as Error).message : (error as Error).message}`)),
  }).pipe(
    Effect.timeoutOrElse({ duration: DOWNLOAD_WITHIN_MS, orElse: () => Effect.fail(new InventoryRefused(`${url.host} did not answer within ${DOWNLOAD_WITHIN_MS / 1000} seconds`)) }),
    Effect.mapError((error) => new InventoryRefused(`the picture at ${url.href} could not be downloaded: ${error.message}`)),
  );
