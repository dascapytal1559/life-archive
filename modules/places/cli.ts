// The places module's command (README.md):
//
//   npm run module -- places overture [<region> ...] [--release <release>]
//                                     downloads Overture's open places list for his regions (settings.json's
//                                     places.regions; those named, else all) into the copy on this Mac, replacing the
//                                     one there; its latest release unless one is named
//   npm run module -- places status   the copy kept (its release, regions, places and when it was downloaded), and how
//                                     many places his book holds and how many entries have one
//
// A module's command: sdk/command.ts first, then the SDK for the rest.

import { DATA_OPTION } from "life-archive/sdk/command.ts";
import { existsSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { parseArgs } from "node:util";
import { archiveFolder, moduleDatabaseFile } from "life-archive/sdk/server.ts";
import { latestRelease, overturePlaces } from "./server/download.ts";
import { OvertureCopy, overtureFile, writeOverture } from "./server/overture.ts";
import { PLACES_DATABASE } from "./server/store.ts";
import { regionsOf } from "./settings.ts";
import { PLACES } from "./wire.ts";

const USAGE = "Usage: npm run module -- places overture [<region> ...] [--release <release>] | status";

const { values, positionals } = parseArgs({ allowPositionals: true, options: { ...DATA_OPTION, release: { type: "string" } } });
const [command, ...named] = positionals;

try {
  const folder = archiveFolder();
  if (command === "overture") await download(folder);
  else if (command === "status") status(folder);
  else {
    console.log(USAGE);
    if (command !== undefined && command !== "help") process.exitCode = 1;
  }
} catch (error) {
  console.error((error as Error).message);
  process.exitCode = 1;
}

async function download(folder: string): Promise<void> {
  const all = regionsOf();
  if (all.length === 0) throw new Error('No region is named: add one to settings.json\'s places.regions, { "<id>": { "name": "…", "bbox": [west, south, east, north] } }');
  const unknown = named.filter((id) => !all.some((region) => region.id === id));
  if (unknown.length > 0) throw new Error(`No region ${unknown.join(", ")} in places.regions (${all.map((region) => region.id).join(", ")})`);
  const regions = named.length === 0 ? all : all.filter((region) => named.includes(region.id));
  const release = values.release ?? (await latestRelease());
  console.log(`Downloading Overture's places, release ${release}, for ${regions.map((region) => region.name).join(", ")}…`);
  const file = overtureFile(folder);
  mkdirSync(dirname(file), { recursive: true });
  const started = Date.now();
  const boxes = regions.map((region) => region.box);
  const count = await writeOverture(file, { release, boxes, at: Date.now() }, overturePlaces(release, boxes, (line) => console.log(line)));
  console.log(`Kept ${count} places in ${file}, in ${Math.round((Date.now() - started) / 1000)} s.`);
}

function status(folder: string): void {
  const copy = new OvertureCopy(overtureFile(folder));
  const about = copy.about();
  copy.close();
  console.log(about === null ? "The open places list: none kept yet (npm run module -- places overture)." : `The open places list: Overture's release ${about.release}, ${about.places} places in ${about.boxes.length} region(s), downloaded ${new Date(about.at).toISOString()}.`);
  const file = moduleDatabaseFile(folder, PLACES, PLACES_DATABASE);
  if (!existsSync(file)) return console.log("His place book: none yet (the module has not run).");
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    const places = (db.prepare("SELECT count(*) AS n FROM place").get() as { n: number }).n;
    const entries = (db.prepare("SELECT count(*) AS n FROM entry_place").get() as { n: number }).n;
    console.log(`His place book: ${places} place(s); ${entries} entr${entries === 1 ? "y has" : "ies have"} a Where.`);
  } finally {
    db.close();
  }
}

