// The google-timeline-export connector: Google Maps' Timeline as the iPhone exports it (parse.ts), filed as every
// platform's export is (platform-exports/google-timeline/<export date>/; docs/data.md's "Platform exports"), and only
// read. Each JSON file is one export: read whole and checked, every file before any event is written, then written as
// its snapshot (its SHA-256 and what it holds) followed by its records. The module's writer keeps each file once by
// that hash and decides which export a day is read from (../../server/apply.ts, ../../server/timeline.ts).

import { createHash } from "node:crypto";
import { readdir, readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { whole, type Connector } from "life-archive/sdk/connector.ts";
import type { LocationEvent } from "../../events.ts";
import { manifest } from "./manifest.ts";
import { readExport, type ReadExport } from "./parse.ts";

/** The export files a source names: itself when it is a file, else each JSON file in its folder (not below), by name. */
export async function exportFiles(source: string): Promise<string[]> {
  if ((await stat(source)).isFile()) return [source];
  const names = (await readdir(source)).filter((name) => !name.startsWith(".") && name.toLowerCase().endsWith(".json")).sort();
  return names.map((name) => join(source, name));
}

/** Every export the sources hold, each read and checked; throws, naming the file by its place among them, on the first it cannot read. */
export async function readExports(sources: readonly string[]): Promise<ReadExport[]> {
  const files = (await Promise.all(sources.map(exportFiles))).flat();
  if (files.length === 0) throw new Error("no JSON file in the export's folder: is it Google Maps' Timeline export from the iPhone?");
  const read: ReadExport[] = [];
  for (const [n, file] of files.entries()) {
    const bytes = await readFile(file);
    try {
      read.push(readExport(bytes.toString("utf8"), createHash("sha256").update(bytes).digest("hex")));
    } catch (error) {
      throw new Error(files.length > 1 ? `export file ${n + 1} of ${files.length}: ${(error as Error).message}` : (error as Error).message);
    }
  }
  return read;
}

export const googleTimelineExport: Connector<LocationEvent> = {
  manifest,
  history: ({ sources, emit }) =>
    whole(async () => {
      for (const { snapshot, records } of await readExports(sources)) {
        await emit(snapshot);
        for (const record of records) await emit(record);
      }
    }),
};
