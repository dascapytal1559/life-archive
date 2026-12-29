// Reading the Mac's Photos library, and only reading: what its own database says of each item (the facts: when,
// where, what kind, which app saved it, its original file's name and size). Nothing here opens a picture, and nothing writes into the library.
//
// The database is read from a copy, never where it lives: Photos writes it all the time, and reading it in place could
// change its side files. The archive's server may not read the library itself, so the module's Mac app, which holds
// macOS's permission to read Photos, makes the copy for each load (an instant clone, on the Mac's own disk) in a folder
// of the server's that only its owner can open; the server reads the facts from it and removes it at once
// (loader.ts).
//
// The database's layout is Apple's own and private, so it may change with macOS: readAssets says plainly which column
// it could not find, rather than reading something else.

import { existsSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { PhotoKind } from "../wire.ts";

/** One item as the library's database describes it. */
export interface LibraryAsset {
  /** Its id in the library, which also names its files there and, with "/L0/001" after it, itself to PhotoKit. */
  readonly uuid: string;
  /** When it was taken, ms since 1970. */
  readonly taken: number;
  /** Its own clock, minutes east of UTC, when the library kept one. */
  readonly zone: number | null;
  readonly lat: number | null;
  readonly lon: number | null;
  readonly kind: PhotoKind;
  readonly width: number;
  readonly height: number;
  readonly favourite: boolean;
  /** Hidden by him in Photos. */
  readonly hidden: boolean;
  /** What Photos took for a screenshot. */
  readonly screenshot: boolean;
  /** The bundle id of the app that saved it into the library, when the library kept one. */
  readonly savedBy: string | null;
  /** Shared with him in Messages and shown in his library by Photos ("Shared with You"). */
  readonly sharedWithYou: boolean;
  /** The camera's make and model in one, when it has them. */
  readonly camera: string | null;
  /** The library's own words for where it was taken (its moment's title). */
  readonly place: string | null;
  /** When it was last edited in Photos (Apple's seconds), or null when never: a photo edited since a load is read again. */
  readonly edited: number | null;
  /** Its original file's name as it came into the library ("IMG_0412.HEIC"), when the library kept one. */
  readonly fileName: string | null;
  /** Its original file's size in bytes, when the library kept one. */
  readonly fileBytes: number | null;
}

/** The library's database could not be read as this reader knows it. */
export class LibraryUnreadable extends Error {}

/** The name the Mac app gives the copy of the library's database in the folder it is handed, beside its two side files ("-wal", "-shm"). */
export const DATABASE_COPY = "Photos.sqlite";

/** Apple's dates count seconds from the start of 2001. */
const APPLE_EPOCH_MS = Date.UTC(2001, 0, 1);

/** The columns read, by table: one missing means a layout this reader does not know. */
const NEEDS: Record<string, readonly string[]> = {
  ZASSET: ["Z_PK", "ZUUID", "ZDATECREATED", "ZKIND", "ZKINDSUBTYPE", "ZWIDTH", "ZHEIGHT", "ZFAVORITE", "ZHIDDEN", "ZISDETECTEDSCREENSHOT", "ZTRASHEDSTATE", "ZVISIBILITYSTATE", "ZLATITUDE", "ZLONGITUDE", "ZSAVEDASSETTYPE", "ZMOMENT", "ZADJUSTMENTTIMESTAMP"],
  ZADDITIONALASSETATTRIBUTES: ["ZASSET", "ZIMPORTEDBYBUNDLEIDENTIFIER", "ZTIMEZONEOFFSET", "ZORIGINALFILENAME", "ZORIGINALFILESIZE"],
  ZEXTENDEDATTRIBUTES: ["ZASSET", "ZCAMERAMAKE", "ZCAMERAMODEL"],
  ZMOMENT: ["Z_PK", "ZTITLE"],
};

/** Photos' own number for an item it shows in the library because Messages shared it. */
const SHARED_WITH_YOU = 12;

/**
 * The facts of every item the library shows, from the copy of its database the Mac app put in `folder`.
 * LibraryUnreadable when there is none, or it is not laid out as this reader knows.
 */
export function readFacts(folder: string): LibraryAsset[] {
  const copy = join(folder, DATABASE_COPY);
  if (!existsSync(copy)) throw new LibraryUnreadable("Life Archive Photos said it had copied the library's database, and there is no copy");
  let db: DatabaseSync;
  try {
    db = new DatabaseSync(copy, { readOnly: true });
  } catch (error) {
    throw new LibraryUnreadable(`the copy of the Photos library's database could not be opened: ${(error as Error).message}`);
  }
  try {
    return readAssets(db);
  } catch (error) {
    throw error instanceof LibraryUnreadable ? error : new LibraryUnreadable(`the copy of the Photos library's database could not be read: ${(error as Error).message}`);
  } finally {
    db.close();
  }
}

/** Every item the library shows (not in its bin, not a hidden part of another item), oldest first, from its database `db`. */
export function readAssets(db: DatabaseSync): LibraryAsset[] {
  for (const [table, columns] of Object.entries(NEEDS)) {
    const have = new Set((db.prepare(`SELECT name FROM pragma_table_info(?)`).all(table) as Array<{ name: string }>).map((row) => row.name));
    const missing = columns.filter((column) => !have.has(column));
    if (missing.length > 0) throw new LibraryUnreadable(`this Photos library's database is laid out in a way this reader does not know: ${table} has no ${missing.join(", ")}`);
  }
  const rows = db.prepare(`
    SELECT z.ZUUID AS uuid, z.ZDATECREATED AS created, z.ZKIND AS kind, z.ZKINDSUBTYPE AS subtype, z.ZWIDTH AS width, z.ZHEIGHT AS height,
           z.ZFAVORITE AS favourite, z.ZHIDDEN AS hidden, z.ZISDETECTEDSCREENSHOT AS screenshot, z.ZLATITUDE AS lat, z.ZLONGITUDE AS lon,
           z.ZSAVEDASSETTYPE AS saved, a.ZIMPORTEDBYBUNDLEIDENTIFIER AS savedBy, a.ZTIMEZONEOFFSET AS zone,
           a.ZORIGINALFILENAME AS fileName, a.ZORIGINALFILESIZE AS fileBytes,
           e.ZCAMERAMAKE AS make, e.ZCAMERAMODEL AS model, m.ZTITLE AS place, z.ZADJUSTMENTTIMESTAMP AS edited
    FROM ZASSET z
    LEFT JOIN ZADDITIONALASSETATTRIBUTES a ON a.ZASSET = z.Z_PK
    LEFT JOIN ZEXTENDEDATTRIBUTES e ON e.ZASSET = z.Z_PK
    LEFT JOIN ZMOMENT m ON m.Z_PK = z.ZMOMENT
    WHERE z.ZTRASHEDSTATE = 0 AND z.ZVISIBILITYSTATE = 0 AND z.ZUUID IS NOT NULL AND z.ZDATECREATED IS NOT NULL
    ORDER BY z.ZDATECREATED, z.ZUUID
  `).all() as Array<Record<string, string | number | null>>;
  return rows.map((row) => {
    const lat = Number(row.lat), lon = Number(row.lon);
    // The library writes -180 for "no location"; anything off the globe, or exactly nowhere, is none too.
    const placed = row.lat !== null && row.lon !== null && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 && !(lat === 0 && lon === 0);
    const camera = [row.make, row.model].filter((part) => typeof part === "string" && part.trim() !== "").join(" ").trim();
    return {
      uuid: String(row.uuid),
      taken: Math.round(APPLE_EPOCH_MS + Number(row.created) * 1000),
      zone: row.zone === null ? null : Math.round(Number(row.zone) / 60),
      lat: placed ? lat : null,
      lon: placed ? lon : null,
      kind: Number(row.kind) === 1 ? "video" : Number(row.subtype) === 2 ? "live" : "photo",
      width: Number(row.width) || 0,
      height: Number(row.height) || 0,
      favourite: Number(row.favourite) === 1,
      hidden: Number(row.hidden) === 1,
      screenshot: Number(row.screenshot) === 1,
      savedBy: typeof row.savedBy === "string" && row.savedBy !== "" ? row.savedBy : null,
      sharedWithYou: Number(row.saved) === SHARED_WITH_YOU,
      camera: camera === "" ? null : camera.replace(/^Apple (?=iPhone|iPad)/, ""),
      place: typeof row.place === "string" && row.place.trim() !== "" ? row.place.trim() : null,
      edited: row.edited === null ? null : Number(row.edited),
      fileName: typeof row.fileName === "string" && row.fileName.trim() !== "" ? row.fileName.trim() : null,
      fileBytes: row.fileBytes !== null && Number(row.fileBytes) > 0 ? Number(row.fileBytes) : null,
    } satisfies LibraryAsset;
  });
}

/** The item `uuid` as PhotoKit names it. */
export const photoKitId = (uuid: string): string => `${uuid}/L0/001`;

/** Whether the app asks PhotoKit for the item `uuid` (helper/main.swift's isPhotoId): 36 characters, upper-case hex digits and dashes. */
export const isPhotoKitUuid = (uuid: string): boolean => /^[0-9A-F-]{36}$/.test(uuid);
