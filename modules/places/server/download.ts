// The download of Overture's open places list for his regions (`npm run module -- places overture`, cli.ts), into the
// copy on his Mac (overture.ts). Overture publishes each release as GeoParquet files in a public bucket on Amazon's S3,
// readable with no account or key; each file is in row groups, and each group says the box its places lie in, so only
// the groups that cross one of his regions are fetched, by byte range, and only the columns kept (hyparquet, which
// reads Parquet in plain JavaScript; Node's own zlib unpacks its Zstandard pages). All of greater Melbourne is about
// 235,000 places, in under a minute. What leaves the Mac is the bucket's requests for those byte ranges:
// which parts of the world's list are wanted, nothing of his.

import { zstdDecompressSync } from "node:zlib";
import { asyncBufferFromUrl, parquetMetadataAsync, parquetReadObjects, type FileMetaData } from "hyparquet";
import type { Box, OvertureRow } from "./overture.ts";

/** Overture's public bucket, and the folder of its places in a release. */
export const OVERTURE_BUCKET = "https://overturemaps-us-west-2.s3.amazonaws.com";
const placesPrefix = (release: string) => `release/${release}/theme=places/type=place/`;

/** The keys the bucket lists under `prefix`, every page of them, and the folders one step under it (`delimiter`). */
async function listed(prefix: string, delimiter: boolean, fetching: typeof fetch): Promise<{ keys: string[]; folders: string[] }> {
  const keys: string[] = [];
  const folders: string[] = [];
  let token: string | null = null;
  do {
    const ask = new URLSearchParams({ "list-type": "2", prefix, ...(delimiter ? { delimiter: "/" } : {}), ...(token ? { "continuation-token": token } : {}) });
    const answer = await fetching(`${OVERTURE_BUCKET}/?${ask.toString()}`);
    if (!answer.ok) throw new Error(`Overture's bucket answered ${answer.status} for ${prefix}`);
    const text = await answer.text();
    keys.push(...[...text.matchAll(/<Key>([^<]+)<\/Key>/g)].map((m) => m[1]!));
    folders.push(...[...text.matchAll(/<Prefix>([^<]+)<\/Prefix>/g)].map((m) => m[1]!).filter((folder) => folder !== prefix));
    token = /<IsTruncated>true<\/IsTruncated>/.test(text) ? (/<NextContinuationToken>([^<]+)<\/NextContinuationToken>/.exec(text)?.[1] ?? null) : null;
  } while (token !== null);
  return { keys, folders };
}

/** Overture's latest release ("2026-11-18.0"): the last of the bucket's release folders, as they sort. */
export async function latestRelease(fetching: typeof fetch = fetch): Promise<string> {
  const { folders } = await listed("release/", true, fetching);
  const releases = folders.map((folder) => folder.slice("release/".length, -1)).filter((release) => /^\d{4}-\d{2}-\d{2}\.\d+$/.test(release)).sort();
  const latest = releases.at(-1);
  if (latest === undefined) throw new Error("Overture's bucket lists no release");
  return latest;
}

const crosses = (a: Box, b: Box): boolean => a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1];

/** A row group's box, from its columns' statistics; null when a file says none (then it is read, to be sure). */
function groupBox(group: FileMetaData["row_groups"][number]): Box | null {
  const stat = (column: string, end: "min_value" | "max_value") => {
    const value = group.columns.find((c) => c.meta_data?.path_in_schema.join(".") === column)?.meta_data?.statistics?.[end];
    return typeof value === "number" ? value : null;
  };
  const box = [stat("bbox.xmin", "min_value"), stat("bbox.ymin", "min_value"), stat("bbox.xmax", "max_value"), stat("bbox.ymax", "max_value")];
  return box.every((n) => n !== null) ? (box as unknown as Box) : null;
}

/** A place of Overture's, as a Parquet row reads. */
interface OvertureRecord {
  id: string;
  names: { primary: string | null } | null;
  basic_category: string | null;
  addresses: Array<{ freeform: string | null; locality: string | null; postcode: string | null }> | null;
  bbox: { xmin: number; ymin: number };
  operating_status: string | null;
}

const COLUMNS = ["id", "names", "basic_category", "addresses", "bbox", "operating_status"];

const compressors = { ZSTD: (input: Uint8Array) => new Uint8Array(zstdDecompressSync(input)) };

/** What the download says as it goes. */
export type Said = (line: string) => void;

/**
 * Overture's places of `release` inside any of `boxes`, a batch for each row group read; `say` is told of each file.
 * At most `parallel` files are read at once.
 */
export async function* overturePlaces(release: string, boxes: readonly Box[], say: Said, { parallel = 4, fetching = fetch }: { parallel?: number; fetching?: typeof fetch } = {}): AsyncGenerator<OvertureRow[]> {
  const { keys } = await listed(placesPrefix(release), false, fetching);
  const files = keys.filter((key) => key.endsWith(".parquet"));
  if (files.length === 0) throw new Error(`Overture's release ${release} lists no places`);
  const inside = (lon: number, lat: number) => boxes.some((box) => lon >= box[0] && lon <= box[2] && lat >= box[1] && lat <= box[3]);
  const readFile = async (key: string): Promise<OvertureRow[]> => {
    const file = await asyncBufferFromUrl({ url: `${OVERTURE_BUCKET}/${key}`, fetch: fetching });
    const metadata = await parquetMetadataAsync(file);
    const rows: OvertureRow[] = [];
    let start = 0;
    for (const group of metadata.row_groups) {
      const end = start + Number(group.num_rows);
      const box = groupBox(group);
      if (box === null || boxes.some((wanted) => crosses(box, wanted))) {
        const records = (await parquetReadObjects({ file, metadata, compressors, columns: COLUMNS, rowStart: start, rowEnd: end })) as unknown as OvertureRecord[];
        for (const record of records) {
          const name = record.names?.primary?.trim();
          if (!name || !inside(record.bbox.xmin, record.bbox.ymin)) continue;
          const address = record.addresses?.[0] ?? null;
          rows.push({
            id: record.id,
            name,
            category: record.basic_category ?? null,
            locality: address?.locality ?? null,
            address: address?.freeform ?? null,
            postcode: address?.postcode ?? null,
            pin: [record.bbox.ymin, record.bbox.xmin],
            closed: record.operating_status === "permanently_closed",
          });
        }
      }
      start = end;
    }
    return rows;
  };
  const pending = [...files];
  let done = 0;
  while (pending.length > 0) {
    const batch = pending.splice(0, parallel);
    for (const rows of await Promise.all(batch.map(readFile))) {
      done++;
      say(`  ${done} of ${files.length} files read: ${rows.length} places in your regions`);
      yield rows;
    }
  }
}
