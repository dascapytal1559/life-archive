// The eight-sleep-export connector: his nights from Eight Sleep's data export, filed as every platform's export is
// (platform-exports/eight-sleep/<export date>/, the zip Eight Sleep sent or unpacked; docs/data.md's "Platform
// exports"), and only read. Its sleep_nights.ndjson, inside the zip or beside it, is read a line at a time, each session
// a night (night.ts); the export's other files (the account, the bed's settings, Eight Sleep's own written insights,
// and its billing, marketing and support records) are not read. A line this cannot read is never guessed at: it is
// counted (tally eight-sleep-sessions-not-read) and left. So are the nights whose score is the export's 0 for none
// (eight-sleep-nights-without-score) and those carrying a field the reader does not keep
// (eight-sleep-nights-with-fields-not-kept). Each night is keyed on its start, so an export imported again changes
// nothing and a later one, beside it in a folder of its own date, adds the nights that are new and changes those whose
// figures changed; an earlier one leaves alone a night a later one holds (server/nights.ts).
//
// A session Eight Sleep was still recording when it built the export (he was still in bed) is cut off at the build:
// its waking, getting up and end all at the minutes before it. Such a night is held back, never kept cut off: written
// as held (events.ts's sleep_night_held, counted by the import), so the next export, built once the night is over,
// brings it whole, and an import that kept it cut off before has it taken out (server/nights.ts). The export says when
// it was built only in its zip: the time its sleep_nights.ndjson was written, which Eight Sleep's zip keeps as UTC (an
// export's devices.json says when the bed's program it was in began, and in both exports seen that was before the zip's
// time only read as UTC). A session is still being recorded when its recording runs to within STILL_RECORDING of that
// time: the 4-5 December 2026 night ran to five minutes before its export was built. An unpacked export has lost that
// time (an unzipping tool sets its own), as has a zip whose time is zeroed, so nothing of it is held back and it is
// counted (eight-sleep-exports-without-build-time); keep the zip as it came. A session that runs past the build by more than a
// clock's slip says the zip's time is no build time (a zip written again), and is counted
// (eight-sleep-nights-after-export-built); then none of that file's nights is held, as that time says nothing of when
// any was cut off, so the whole file is read once to check before it is read again to write its nights.

import { readdir, stat } from "node:fs/promises";
import { createReadStream } from "node:fs";
import { join } from "node:path";
import { jsonLines, whole, ZipFile, type Connector, type Emit, type ZipEntry } from "life-archive/sdk/connector.ts";
import type { Readable } from "node:stream";
import { SLEEP_NIGHT_HELD, type SleepEvent } from "../../events.ts";
import { manifest } from "./manifest.ts";
import { readNight, type EightSleepSession } from "./night.ts";

/** The file of an export that holds the nights. */
export const NIGHTS_FILE = "sleep_nights.ndjson";

export const UNREAD_TALLY = "eight-sleep-sessions-not-read";
export const NO_SCORE_TALLY = "eight-sleep-nights-without-score";
export const NOT_KEPT_TALLY = "eight-sleep-nights-with-fields-not-kept";
export const NO_BUILD_TIME_TALLY = "eight-sleep-exports-without-build-time";
export const AFTER_BUILT_TALLY = "eight-sleep-nights-after-export-built";

/** How near the export's build a session's recording may run and the session be one still being recorded. */
export const STILL_RECORDING = 60 * 60_000;
/** How far past the export's build a session may run before the zip's time is taken for no build time: its two-second stamp and a clock's slip. */
const CLOCK_SLIP = 10 * 60_000;

/** When the export whose nights file the zip entry `entry` is was built: the entry's time, which Eight Sleep writes as UTC; null for no time (a zeroed one). */
export const builtAtOf = (entry: ZipEntry): number | null => {
  const at = Date.parse(`${entry.modified}Z`);
  return Number.isNaN(at) ? null : at;
};

const named = (path: string) => (path.split("/").pop() ?? path).toLowerCase() === NIGHTS_FILE;

/** A sleep_nights.ndjson found: the file it is or is in, when its export was built (null when unpacked), and how to read it. */
interface NightsFile {
  file: string;
  builtAt: number | null;
  open: () => Promise<{ lines: Readable; close: () => Promise<void> }>;
}

/** Every sleep_nights.ndjson under `source` (a folder, a zip, or a folder holding zips). */
async function nightFiles(source: string): Promise<NightsFile[]> {
  if ((await stat(source)).isFile()) {
    if (source.toLowerCase().endsWith(".zip")) {
      const zip = await ZipFile.open(source);
      const entries = zip.entries.filter((entry) => named(entry.name));
      await zip.close();
      return entries.map((entry) => ({
        file: source,
        builtAt: builtAtOf(entry),
        open: async () => {
          const opened = await ZipFile.open(source);
          return { lines: await opened.stream(entry), close: () => opened.close() };
        },
      }));
    }
    return named(source) ? [{ file: source, builtAt: null, open: async () => ({ lines: createReadStream(source), close: async () => {} }) }] : [];
  }
  const found: NightsFile[] = [];
  for (const name of (await readdir(source)).sort()) if (!name.startsWith(".")) found.push(...(await nightFiles(join(source, name))));
  return found;
}

/** What reading the export counted. */
interface Counted {
  unread: number;
  noScore: number;
  notKept: number;
  noBuildTime: number;
  afterBuilt: number;
}

/** Each session of the file `lines` read as a night, null for a line that reads as none. */
async function* sessions(lines: Readable, file: string): AsyncGenerator<ReturnType<typeof readNight> | null> {
  for await (const line of jsonLines(lines)) {
    if (line.trim() === "") continue;
    try {
      yield readNight(JSON.parse(line) as EightSleepSession, file);
    } catch {
      yield null;
    }
  }
}

/** How many of the file `found`'s nights run past its build by more than a clock's slip. */
async function nightsAfterBuilt(found: NightsFile, builtAt: number): Promise<number> {
  const { lines, close } = await found.open();
  try {
    let after = 0;
    for await (const read of sessions(lines, found.file)) if (read !== null && read.night.endAt > builtAt + CLOCK_SLIP) after++;
    return after;
  } finally {
    await close();
  }
}

/**
 * Reads one file's nights, emitting each (a session still being recorded at its build as held), into `counted`. The
 * file is read twice, so that no more than one night is held at a time: once to check every night against the build,
 * as one night past it says the zip's time is no build time and then none of the file's nights is held, and once to emit.
 */
async function readNights(found: NightsFile, emit: Emit<SleepEvent>, counted: Counted): Promise<void> {
  const { file, builtAt } = found;
  const after = builtAt === null ? 0 : await nightsAfterBuilt(found, builtAt);
  counted.afterBuilt += after;
  const holdFrom = builtAt === null || after > 0 ? null : builtAt - STILL_RECORDING;
  const { lines, close } = await found.open();
  try {
    for await (const read of sessions(lines, file)) {
      if (read === null) {
        counted.unread++;
        continue;
      }
      const { night } = read;
      if (holdFrom !== null && night.endAt >= holdFrom) {
        await emit({ kind: SLEEP_NIGHT_HELD, id: night.id, at: night.at, endAt: night.endAt, builtAt: builtAt!, file });
        continue;
      }
      if (read.noScore) counted.noScore++;
      if (read.ignored.length > 0) counted.notKept++;
      await emit(night);
    }
  } finally {
    await close();
  }
}

const TALLIES: ReadonlyArray<[keyof Counted, string]> = [
  ["unread", UNREAD_TALLY],
  ["noScore", NO_SCORE_TALLY],
  ["notKept", NOT_KEPT_TALLY],
  ["noBuildTime", NO_BUILD_TIME_TALLY],
  ["afterBuilt", AFTER_BUILT_TALLY],
];

export const eightSleepExport: Connector<SleepEvent> = {
  manifest,
  history: ({ sources, emit }) =>
    whole(async () => {
      const counted: Counted = { unread: 0, noScore: 0, notKept: 0, noBuildTime: 0, afterBuilt: 0 };
      let files = 0;
      for (const source of sources) {
        for (const found of await nightFiles(source)) {
          files++;
          if (found.builtAt === null) counted.noBuildTime++;
          await readNights(found, emit, counted);
        }
      }
      if (files === 0) throw new Error(`no ${NIGHTS_FILE} in the export: is it Eight Sleep's data export (eight_sleep_data.zip, or its files unpacked)?`);
      for (const [key, name] of TALLIES) if (counted[key] > 0) await emit({ kind: "tally", name, count: counted[key] });
    }),
};
