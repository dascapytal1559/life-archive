// A made-up Photos library for the tests: a folder laid out as a Mac's is, with a database of the few tables and
// columns the reader reads (server/library.ts) and, for the items given one, a small picture as Photos would keep it
// on this Mac, which the stand-in for the Mac app (helper.ts here) hands over as PhotoKit would. The pictures are the
// module's painted stand-ins (fixtures/madeUp.ts); nothing in it is anyone's.

import { mkdir, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import sharp from "sharp";
import { sceneSvg } from "../fixtures/madeUp.ts";

export interface MadeUpAsset {
  uuid: string;
  /** Seconds since the start of 2001, as the library counts. */
  created: number;
  kind?: number;
  subtype?: number;
  screenshot?: boolean;
  hidden?: boolean;
  favourite?: boolean;
  trashed?: boolean;
  /** Not shown in the library for itself (a part of another item). */
  unseen?: boolean;
  lat?: number;
  lon?: number;
  savedType?: number;
  savedBy?: string;
  zoneSeconds?: number;
  make?: string;
  model?: string;
  place?: string;
  /** Whether the library keeps a small picture of it on this Mac (it does unless said). */
  thumbnail?: boolean;
  /** When it was last edited (Apple's seconds), if it was. */
  edited?: number;
  /** Its original file's name ("IMG_0412.HEIC") and size in bytes, as the library keeps them, if it does. */
  fileName?: string;
  fileBytes?: number;
}

/** Where the made-up library keeps the small picture of the item `uuid`, laid out as a Mac's library keeps its own. */
export const thumbnailFile = (library: string, uuid: string): string =>
  join(library, "resources", "derivatives", "masters", uuid.slice(0, 1).toUpperCase(), `${uuid}_4_5005_c.jpeg`);

const SCHEMA = `
  CREATE TABLE ZMOMENT (Z_PK INTEGER PRIMARY KEY, ZTITLE TEXT);
  CREATE TABLE ZASSET (Z_PK INTEGER PRIMARY KEY, ZUUID TEXT, ZDATECREATED REAL, ZKIND INTEGER, ZKINDSUBTYPE INTEGER, ZWIDTH INTEGER, ZHEIGHT INTEGER,
    ZFAVORITE INTEGER, ZHIDDEN INTEGER, ZISDETECTEDSCREENSHOT INTEGER, ZTRASHEDSTATE INTEGER, ZVISIBILITYSTATE INTEGER, ZLATITUDE REAL, ZLONGITUDE REAL,
    ZSAVEDASSETTYPE INTEGER, ZMOMENT INTEGER, ZADJUSTMENTTIMESTAMP REAL);
  CREATE TABLE ZADDITIONALASSETATTRIBUTES (Z_PK INTEGER PRIMARY KEY, ZASSET INTEGER, ZIMPORTEDBYBUNDLEIDENTIFIER TEXT, ZTIMEZONEOFFSET INTEGER,
    ZORIGINALFILENAME TEXT, ZORIGINALFILESIZE INTEGER);
  CREATE TABLE ZEXTENDEDATTRIBUTES (Z_PK INTEGER PRIMARY KEY, ZASSET INTEGER, ZCAMERAMAKE TEXT, ZCAMERAMODEL TEXT);
`;

/** Writes a made-up library at `library` holding `assets`, each with its small picture unless it says it has none (again, over one written before). */
export async function writeMadeUpLibrary(library: string, assets: readonly MadeUpAsset[]): Promise<void> {
  await rm(join(library, "database"), { recursive: true, force: true });
  await mkdir(join(library, "database"), { recursive: true });
  const db = new DatabaseSync(join(library, "database", "Photos.sqlite"));
  db.exec(SCHEMA);
  const moments = new Map<string, number>();
  for (const [i, asset] of assets.entries()) {
    let moment: number | null = null;
    if (asset.place) {
      moment = moments.get(asset.place) ?? null;
      if (moment === null) { moment = moments.size + 1; moments.set(asset.place, moment); db.prepare("INSERT INTO ZMOMENT (Z_PK, ZTITLE) VALUES (?, ?)").run(moment, asset.place); }
    }
    db.prepare("INSERT INTO ZASSET VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)").run(
      i + 1, asset.uuid, asset.created, asset.kind ?? 0, asset.subtype ?? 0, 4032, 3024, asset.favourite ? 1 : 0, asset.hidden ? 1 : 0, asset.screenshot ? 1 : 0,
      asset.trashed ? 1 : 0, asset.unseen ? 2 : 0, asset.lat ?? -180, asset.lon ?? -180, asset.savedType ?? 6, moment, asset.edited ?? null,
    );
    db.prepare("INSERT INTO ZADDITIONALASSETATTRIBUTES (ZASSET, ZIMPORTEDBYBUNDLEIDENTIFIER, ZTIMEZONEOFFSET, ZORIGINALFILENAME, ZORIGINALFILESIZE) VALUES (?, ?, ?, ?, ?)")
      .run(i + 1, asset.savedBy ?? null, asset.zoneSeconds ?? null, asset.fileName ?? null, asset.fileBytes ?? null);
    db.prepare("INSERT INTO ZEXTENDEDATTRIBUTES (ZASSET, ZCAMERAMAKE, ZCAMERAMODEL) VALUES (?, ?, ?)").run(i + 1, asset.make ?? null, asset.model ?? null);
    if (asset.thumbnail !== false) {
      const file = thumbnailFile(library, asset.uuid);
      await mkdir(dirname(file), { recursive: true });
      await writeFile(file, await sharp(Buffer.from(sceneSvg(i, 360, 270))).jpeg({ quality: 80 }).toBuffer());
    }
  }
  db.close();
}

/** Seconds since 2001 for a UTC date, as the library's database counts them. */
export const appleSeconds = (iso: string): number => (Date.parse(iso) - Date.UTC(2001, 0, 1)) / 1000;
