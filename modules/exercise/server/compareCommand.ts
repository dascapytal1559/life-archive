// `npm run module -- exercise compare [<activity id>] [--json]`: an activity's Garmin and Polar copies side by side
// (compare.ts), at the terminal: the newest activity that has both, unless its id is given (the Fitness page's, in its
// address, or any of its copies' index ids). Reads the module's database on a connection of its own, read-only, and the
// copies' files from the archive's folder (content: his heart rate and routes, for him at his terminal).

import { existsSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { dayKey, timeOfDay } from "life-archive/sdk/server.ts";
import type { Comparison, HeartRateDiff } from "../wire.ts";
import { compareActivity } from "./compare.ts";
import { EXERCISE, EXERCISE_DB } from "./db.ts";
import { WorkoutIndex } from "./workoutIndex.ts";
import { activities, indexCopy } from "./workouts.ts";

export async function compareCommand(dataDir: string, id: string | null, { json }: { json: boolean }): Promise<void> {
  const file = join(dataDir, "modules", EXERCISE, EXERCISE_DB);
  if (!existsSync(file)) throw new Error(`No ${file} yet: the server makes it when it next starts with the module on.`);
  const db = new DatabaseSync(file, { readOnly: true });
  let rows;
  try {
    rows = new WorkoutIndex(db).all();
  } finally {
    db.close();
  }
  const copies = rows.map((row) => indexCopy(row, () => false));
  const byCopy = new Map(copies.map((copy, i) => [copy, rows[i]]));
  const both = activities(copies)
    .map((a) => [a.chosen, ...a.others])
    .filter((group) => group.some((c) => c.origin === "garmin") && group.some((c) => c.origin === "polar"));
  const group = id === null ? both[0] : both.find((g) => g.some((c) => String(c.event) === id));
  if (!group) throw new Error(id === null ? "No activity has both a Garmin and a Polar copy yet." : `Activity ${id} has no Garmin and Polar copies to compare (or is no activity).`);
  const family = group[0].family;
  const answer = await compareActivity(dataDir, group.map((copy) => ({ copy, event: byCopy.get(copy) ?? null })), family);
  if ("none" in answer) throw new Error(answer.none);
  console.log(json ? JSON.stringify(answer.comparison, null, 2) : comparisonText(answer.comparison).join("\n"));
}

const SENSOR_WORDS = { external: "strap paired with the watch", wrist: "the watch's wrist sensor", unknown: "sensor not known" } as const;

/** A difference in words: bias, mean absolute, RMS, within 5 and 10, correlation. */
const diffText = (d: HeartRateDiff) =>
  `bias ${d.mean > 0 ? "+" : ""}${d.mean} bpm, mean absolute ${d.meanAbsolute}, RMS ${d.rootMeanSquare}, within 5 bpm ${d.within5}% / 10 bpm ${d.within10}%, correlation ${d.correlation ?? "n/a"} (${Math.round(d.seconds / 60)} min)`;

const pace = (s: number | null) => (s === null ? "-" : `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`);
const clockOf = (ms: number) => `${dayKey(ms)} ${timeOfDay(ms)}`;

/** The comparison as lines for the terminal. */
export function comparisonText(c: Comparison): string[] {
  const lines: string[] = [];
  const sideLine = (name: string, s: Comparison["garmin"]) =>
    `${name}: ${s.source}${s.recorder ? ` (${s.recorder})` : ""}, from ${clockOf(s.start)}, ${s.distanceM === null ? "no distance" : `${(s.distanceM / 1000).toFixed(2)} km`}, heart rate average ${s.averageHeartRate ?? "-"} max ${s.maxHeartRate ?? "-"}` +
    (s.sensors ? ` (readings: ${Object.entries(s.sensors).map(([k, n]) => `${n} ${SENSOR_WORDS[k as keyof typeof SENSOR_WORDS]}`).join(", ")})` : "");
  lines.push(sideLine("Garmin", c.garmin), sideLine("Polar ", c.polar), `Garmin started ${Math.abs(c.startGapS)} s ${c.startGapS >= 0 ? "after" : "before"} Polar.`, "");
  lines.push("Heart rate, Garmin less Polar, second by second:");
  lines.push(c.heartRate.all ? `  all:   ${diffText(c.heartRate.all)}` : "  no second where both have a reading");
  for (const [sensor, d] of Object.entries(c.heartRate.bySensor)) lines.push(`  ${SENSOR_WORDS[sensor as keyof typeof SENSOR_WORDS]}: ${diffText(d)}`);
  if (c.heartRate.bestShift) lines.push(`  closest with Polar's readings shifted ${c.heartRate.bestShift.seconds} s: mean absolute ${c.heartRate.bestShift.diff.meanAbsolute} bpm`);
  if (c.heartRate.worstMinutes.length > 0) {
    lines.push("  the minutes that differ most (from Garmin's start):");
    for (const m of c.heartRate.worstMinutes) lines.push(`    minute ${m.minute}: Garmin ${m.garmin}, Polar ${m.polar} (mean absolute ${m.meanAbsolute}; ${m.sensor === "mixed" ? "mixed sensors" : SENSOR_WORDS[m.sensor]})`);
  }
  lines.push("", "Pace:");
  lines.push(c.pace.meanAbsoluteSPerKm === null ? "  no stretch where both are moving" : `  second by second while both move: Garmin ${c.pace.meanSPerKm! > 0 ? "slower" : "faster"} by ${Math.abs(c.pace.meanSPerKm!)} s/km on average, mean absolute ${c.pace.meanAbsoluteSPerKm} s/km (${Math.round(c.pace.seconds / 60)} min)`);
  const split = (s: { distanceM: number; seconds: number } | null) => (s === null ? "-" : `${pace(s.seconds)}${s.distanceM < 1000 ? ` for ${s.distanceM} m` : ""}`);
  for (const s of c.pace.splits) lines.push(`  km ${s.km}: Garmin ${split(s.garmin)}, Polar ${split(s.polar)}`);
  lines.push("", c.gps ? `GPS: the two routes put you ${c.gps.medianM} m apart at the same second (median), ${c.gps.p90M} m at the 90th percentile, ${c.gps.maxM} m at most (${Math.round(c.gps.seconds / 60)} min).` : "GPS: no second where both have a position.");
  return lines;
}
