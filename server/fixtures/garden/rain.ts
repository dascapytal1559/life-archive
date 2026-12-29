// The made-up module's connector (module.ts's `connectors`), as a module's is written: the made-up garden's rain gauge,
// a file of readings the gauge keeps, a line each: when (an instant with its offset), how many millimetres, and at which
// bed ("2026-11-11T07:00+11:00 2.5 mm herb bed"). Each reading is an event of the garden's own kind, `rain-reading`,
// which it writes through `emit` as it writes the envelope's: the garden declares it with its check (readings.ts), and
// its apply keeps it. A line that is no reading is counted, never read for anything else. A history import copies the
// file into the folder the host gives the connector for its copies (its `keepsCopies`: the garden's folder for them,
// modules/garden/copies/<platform>/, unless the module says another) and writes its readings; its sync writes, as one
// batch, the readings of its source past those it wrote before (its cursor: how many lines it has read), says it is
// connected and waits until the host stops it: the live connector a core test runs with the server. Nobody's: the
// readings are made up.

import { copyFile, mkdir, readFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { Effect } from "effect";
import type { Connector, ConnectorManifest, Emit } from "../../../sdk/connector.ts";

/** Its id, which its settings file (data/connectors/garden-rain.json) is named by. */
export const RAIN = "garden-rain";

/** The garden's own kind of event: a reading of the gauge. */
export const RAIN_READING = "rain-reading";

/** What it counts of the lines it cannot read as a reading. */
export const RAIN_UNREAD = "rain lines not read";

/** A reading of the gauge, as the connector writes it: when, how many millimetres of rain, and at which bed. */
export interface RainReading {
  readonly kind: typeof RAIN_READING;
  /** When, in milliseconds since the epoch. */
  readonly at: number;
  readonly mm: number;
  readonly bed: string;
}

export const RAIN_MANIFEST: ConnectorManifest = {
  id: RAIN,
  label: "The made-up garden's rain gauge",
  // No platform's or tool's: the made-up garden's own word for where its readings come from (its id, written here so
  // the connector's process loads none of the module).
  platform: "garden",
  cadence: { as: "files-change" },
  sourceKind: "app-db",
  capabilities: { history: true, sync: true, send: false },
  needs: [],
  keepsCopies: true,
  description: "The made-up garden's rain gauge: its file of readings, copied into the garden's folder, each reading kept by the garden",
};

// A gauge that has gone wrong writes a reading below nought, which the garden's check refuses (readings.ts).
const LINE = /^(\S+)\s+(-?\d+(?:\.\d+)?)\s*mm\s+(\S.*)$/;

/** A line of the gauge's file as a reading, or null for one that is none. */
export function readingOf(line: string): RainReading | null {
  const match = LINE.exec(line.trim());
  const at = match ? Date.parse(match[1]!) : NaN;
  return match && Number.isSafeInteger(at) ? { kind: RAIN_READING, at, mm: Number(match[2]), bed: match[3]!.trim() } : null;
}

/** The lines of `source`, but blank ones. */
const linesOf = async (source: string): Promise<string[]> => (await readFile(source, "utf8")).split("\n").filter((line) => line.trim() !== "");

/** Writes each reading of `lines` (the host checks each by the garden's own check, readings.ts), and how many lines were none, if any. */
async function emitReadings(lines: readonly string[], emit: Emit<RainReading>): Promise<void> {
  let unread = 0;
  for (const line of lines) {
    const reading = readingOf(line);
    if (reading) await emit(reading);
    else unread++;
  }
  if (unread > 0) await emit({ kind: "tally", name: RAIN_UNREAD, count: unread });
}

/** How many lines of its source a sync has written, the cursor it ends each batch with. */
const linesRead = (cursor: unknown): number => (typeof cursor === "object" && cursor !== null && Number.isSafeInteger((cursor as { lines?: unknown }).lines) ? (cursor as { lines: number }).lines : 0);

export const rain: Connector<RainReading> = {
  manifest: RAIN_MANIFEST,
  history: async ({ sources, copiesDir, emit }) => {
    if (!copiesDir) throw new Error("no folder for the garden's copies given (--copies)");
    await mkdir(copiesDir, { recursive: true });
    for (const source of sources) {
      await copyFile(source, join(copiesDir, basename(source)));
      await emitReadings(await linesOf(source), emit);
    }
  },
  sync: ({ sources, cursor, emit }) =>
    Effect.promise(async () => {
      const lines = sources[0] ? await linesOf(sources[0]) : [];
      const from = Math.min(linesRead(cursor), lines.length);
      await emitReadings(lines.slice(from), emit);
      await emit({ kind: "checkpoint", cursor: { lines: lines.length } });
      await emit({ kind: "state", state: "connected" });
    }).pipe(Effect.andThen(Effect.never)),
};
