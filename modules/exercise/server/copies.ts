// A workout's copy read from the archive's folder by its source's format (content: its route and heart rate): Polar's
// AccessLink exercise and its account export's session from their JSON, Garmin's activity from its FIT file. The one
// place that knows which file of a copy holds what (an AccessLink exercise's samples in its JSON, when its timer ran
// in Polar's FIT of it, when kept: track.ts), for the Fitness page (activities.ts's copyReader), the playback
// (playback.ts) and the comparison of an activity's copies (compare.ts).

import { readFile } from "node:fs/promises";
import { readActivity, timerRunning } from "../connectors/garmin/activity.ts";
import { readFit } from "../connectors/garmin/fit.ts";
import { heartRateOf as exerciseHeartRate, startInstant, type HeartRate, type PolarExercise } from "../connectors/polar/exercise.ts";
import { heartRateOf as sessionHeartRate, type PolarSession } from "../connectors/polar-export/session.ts";
import { garminTrack, trackOf, type Track } from "./track.ts";
import { fileAt } from "./workoutIndex.ts";
import { isMissingFile } from "life-archive/sdk/server.ts";

/** The sources whose copies can be read. */
export const READABLE_ORIGINS = ["polar", "garmin"] as const;

/** A copy to read: its source and id, its file and its source's own recording (relative to the archive's folder, or absolute). */
export interface CopyFiles {
  origin: string;
  nativeId: string;
  file: string;
  rawFile: string | null;
}

/** A copy as read: its track, sample by sample, and the heart rate its source summed up (Polar's own), when it did. */
export interface ReadCopy {
  track: Track;
  /** Polar's summary of the heart rate (its average, maximum and zones); null for a source that gives none beside its samples (Garmin's FIT). */
  summary: HeartRate | null;
}

/** Whether a copy of this source can be read. */
export const readable = (origin: string): boolean => (READABLE_ORIGINS as readonly string[]).includes(origin);

/** Polar's FIT of an AccessLink exercise at `file`, which says when its timer ran; null when it is not there. */
async function fitAt(file: string): Promise<Buffer | null> {
  try {
    return await readFile(file);
  } catch (error) {
    if (isMissingFile(error)) return null;
    throw error;
  }
}

/** A copy read from the archive's folder `dataDir`; throws when it cannot be (a source not readable, a file gone or not its format). */
export async function readCopy(dataDir: string, copy: CopyFiles): Promise<ReadCopy> {
  if (copy.origin === "garmin") {
    if (!copy.rawFile) throw new Error("a Garmin copy with no FIT file holds no track");
    return { track: garminTrack(readActivity(await readFile(fileAt(copy.rawFile, dataDir)))), summary: null };
  }
  if (copy.origin !== "polar") throw new Error(`a copy from ${copy.origin} cannot be read`);
  const json = JSON.parse(await readFile(fileAt(copy.file, dataDir), "utf8")) as unknown;
  const exported = copy.nativeId.startsWith("export/");
  const fit = !exported && copy.rawFile ? await fitAt(fileAt(copy.rawFile, dataDir)) : null;
  const running = fit ? timerRunning(readFit(fit), startInstant(json as PolarExercise)) : undefined;
  return {
    track: { ...trackOf(json, copy.nativeId, running), ...(exported || running ? {} : { pausesUnknown: true as const }) },
    summary: exported ? sessionHeartRate(json as PolarSession, copy.nativeId) : exerciseHeartRate(json as PolarExercise),
  };
}
