// The module's own check of a workout (events.ts), as the core's host runs it on what one of its connectors writes
// (validateEvent, given the module's kinds): made-up workouts that pass, and one wrong in each way the check can refuse
// it, refused in its words. The words reach an import's log; they are those the core's contract said of a workout
// before the kind moved here. Made up: no one's workout.

import { describe, expect, it } from "vitest";
import { validateEvent } from "life-archive/sdk/testing.ts";
import { EXERCISE_KINDS, WORKOUT, type WorkoutEvent } from "./events.ts";
import exercise from "./module.ts";

const RUN: WorkoutEvent = {
  kind: "workout", id: "Ab12Cd", sport: "RUNNING", family: "run", at: Date.parse("2026-10-13T19:50:00Z"), endAt: Date.parse("2026-10-13T20:10:00Z"),
  distanceMeters: 3500, recorder: "Forerunner",
  streams: {
    heartRate: { samples: 1200, everySeconds: 1, sensors: { external: 1100, wrist: 90, unknown: 10 } },
    rr: { samples: 2400, everySeconds: null }, gps: { samples: 1200, everySeconds: 1 }, speed: { samples: 1199, everySeconds: 0.5 },
  },
  file: "/made-up/archive/platform-exports/polar/Ab12Cd.json", rawFile: "/made-up/archive/platform-exports/polar/Ab12Cd.fit", bytes: 1234,
};

/** The fields that may be left out, left out. */
const BARE: WorkoutEvent = { kind: "workout", id: "1", sport: "strength_training", family: "other", at: 0, endAt: 0, streams: {}, file: "/made-up/1.json", bytes: 0 };

/** Workouts the check passes. */
const GOOD: Record<string, Record<string, unknown>> = {
  "a run with every field": { ...RUN },
  "the fields that may be left out, left out": { ...BARE },
  "a distance of none": { ...BARE, distanceMeters: 0 },
  "a distance in part metres": { ...BARE, distanceMeters: 12.5 },
  "a heart rate with no sensors said": { ...BARE, streams: { heartRate: { samples: 3, everySeconds: 1 } } },
  "a heart rate counted by one sensor": { ...BARE, streams: { heartRate: { samples: 3, everySeconds: 1, sensors: { wrist: 3 } } } },
  "every stream": { ...BARE, streams: Object.fromEntries(["heartRate", "rr", "gps", "speed", "distance", "cadence", "altitude", "power", "temperature"].map((s) => [s, { samples: 1, everySeconds: null }])) },
  "a field the check does not read": { ...BARE, extra: 1 },
};

/** The run without one of its fields, as a connector that left it out writes it. */
const without = (key: string): Record<string, unknown> => Object.fromEntries(Object.entries(RUN).filter(([k]) => k !== key));

/** A workout of these streams, for one wrong in its streams. */
const withStreams = (streams: unknown) => ({ ...BARE, streams });

/** Workouts each wrong in one way (and a few in two, refused for the first in the check's order), each with its refusal. */
const BAD: Record<string, readonly [Record<string, unknown>, string]> = {
  "a text": [{ ...RUN, text: "" }, "(workout) must carry no text or raw record, only where the content is"],
  "a raw record": [{ ...RUN, raw: { anything: 1 } }, "(workout) must carry no text or raw record, only where the content is"],
  "no id": [without("id"), "(workout) id must be a non-empty string"],
  "an empty id": [{ ...RUN, id: "" }, "(workout) id must be a non-empty string"],
  "an id of a number": [{ ...RUN, id: 7 }, "(workout) id must be a non-empty string"],
  "no sport": [without("sport"), "(workout) sport must be a non-empty string"],
  "an empty sport": [{ ...RUN, sport: "" }, "(workout) sport must be a non-empty string"],
  "no family": [without("family"), "(workout) family must be one of run, walk, ride, swim, other"],
  "a family not known": [{ ...RUN, family: "hike" }, "(workout) family must be one of run, walk, ride, swim, other"],
  "no start": [without("at"), "(workout) at must be milliseconds since the epoch"],
  "a start in part milliseconds": [{ ...RUN, at: 1.5 }, "(workout) at must be milliseconds since the epoch"],
  "a start of words": [{ ...RUN, at: "2026-10-13" }, "(workout) at must be milliseconds since the epoch"],
  "no end": [without("endAt"), "(workout) endAt must be milliseconds since the epoch"],
  "an end past the safe integers": [{ ...RUN, endAt: Number.MAX_SAFE_INTEGER + 2 }, "(workout) endAt must be milliseconds since the epoch"],
  "an end before its start": [{ ...RUN, endAt: RUN.at - 1 }, "(workout) at must not be after endAt"],
  "a distance below none": [{ ...RUN, distanceMeters: -1 }, "(workout) distanceMeters must be a number of metres"],
  "a distance of no number": [{ ...RUN, distanceMeters: Number.NaN }, "(workout) distanceMeters must be a number of metres"],
  "a distance without end": [{ ...RUN, distanceMeters: Number.POSITIVE_INFINITY }, "(workout) distanceMeters must be a number of metres"],
  "a distance in words": [{ ...RUN, distanceMeters: "3.5 km" }, "(workout) distanceMeters must be a number of metres"],
  "an empty recorder": [{ ...RUN, recorder: "" }, "(workout) recorder must be a non-empty string"],
  "a recorder of a number": [{ ...RUN, recorder: 965 }, "(workout) recorder must be a non-empty string"],
  "no streams": [without("streams"), "(workout) streams must be an object"],
  "streams of null": [withStreams(null), "(workout) streams must be an object"],
  "streams of a list": [withStreams([]), "(workout) streams must be an object"],
  "a stream not known": [withStreams({ pace: { samples: 1, everySeconds: 1 } }), "(workout) streams has an unknown stream"],
  "a stream of no object": [withStreams({ gps: 3 }), "(workout) streams.gps.samples must be a whole number"],
  "a stream of a list": [withStreams({ gps: [3] }), "(workout) streams.gps.samples must be a whole number"],
  "a stream with no samples": [withStreams({ gps: { everySeconds: 1 } }), "(workout) streams.gps.samples must be a whole number"],
  "a stream of samples below none": [withStreams({ gps: { samples: -1, everySeconds: 1 } }), "(workout) streams.gps.samples must be a whole number"],
  "a stream of part samples": [withStreams({ gps: { samples: 1.5, everySeconds: 1 } }), "(workout) streams.gps.samples must be a whole number"],
  "a stream with no rate": [withStreams({ gps: { samples: 1 } }), "(workout) streams.gps.everySeconds must be seconds or null"],
  "a stream of a rate of none": [withStreams({ gps: { samples: 1, everySeconds: 0 } }), "(workout) streams.gps.everySeconds must be seconds or null"],
  "a stream of a rate below none": [withStreams({ gps: { samples: 1, everySeconds: -1 } }), "(workout) streams.gps.everySeconds must be seconds or null"],
  "a stream of a rate in words": [withStreams({ gps: { samples: 1, everySeconds: "1" } }), "(workout) streams.gps.everySeconds must be seconds or null"],
  "sensors on a stream not the heart rate's": [withStreams({ gps: { samples: 1, everySeconds: 1, sensors: { external: 1 } } }), "(workout) streams.gps holds only samples and everySeconds"],
  "sensors of no object": [withStreams({ heartRate: { samples: 1, everySeconds: 1, sensors: 1 } }), "(workout) streams.heartRate.sensors counts samples by external, wrist, unknown"],
  "sensors of a list": [withStreams({ heartRate: { samples: 1, everySeconds: 1, sensors: [1] } }), "(workout) streams.heartRate.sensors counts samples by external, wrist, unknown"],
  "sensors of null": [withStreams({ heartRate: { samples: 1, everySeconds: 1, sensors: null } }), "(workout) streams.heartRate.sensors counts samples by external, wrist, unknown"],
  "a sensor not known": [withStreams({ heartRate: { samples: 1, everySeconds: 1, sensors: { strap: 1 } } }), "(workout) streams.heartRate.sensors counts samples by external, wrist, unknown"],
  "a sensor's count below none": [withStreams({ heartRate: { samples: 1, everySeconds: 1, sensors: { wrist: -1 } } }), "(workout) streams.heartRate.sensors counts samples by external, wrist, unknown"],
  "a sensor's count in part": [withStreams({ heartRate: { samples: 1, everySeconds: 1, sensors: { wrist: 0.5 } } }), "(workout) streams.heartRate.sensors counts samples by external, wrist, unknown"],
  "a stream with values": [withStreams({ heartRate: { samples: 3, everySeconds: 1, values: [140] } }), "(workout) streams.heartRate holds only samples and everySeconds"],
  "a good stream, then a bad one": [withStreams({ heartRate: { samples: 3, everySeconds: 1 }, gps: { samples: -1, everySeconds: 1 } }), "(workout) streams.gps.samples must be a whole number"],
  "no file": [without("file"), "(workout) file must be an absolute path"],
  "a file not absolute": [{ ...RUN, file: "made-up/Ab12Cd.json" }, "(workout) file must be an absolute path"],
  "a file of a number": [{ ...RUN, file: 1 }, "(workout) file must be an absolute path"],
  "a raw file not absolute": [{ ...RUN, rawFile: "Ab12Cd.fit" }, "(workout) rawFile must be an absolute path"],
  "no bytes": [without("bytes"), "(workout) bytes must be a whole number"],
  "bytes below none": [{ ...RUN, bytes: -1 }, "(workout) bytes must be a whole number"],
  "part bytes": [{ ...RUN, bytes: 1.5 }, "(workout) bytes must be a whole number"],
  "a text and no id": [{ ...without("id"), text: "" }, "(workout) must carry no text or raw record, only where the content is"],
  "no id and no sport": [{ ...without("id"), sport: undefined }, "(workout) id must be a non-empty string"],
  "an end before its start and no file": [{ ...without("file"), endAt: RUN.at - 1 }, "(workout) at must not be after endAt"],
};

describe("the module's own check of a workout", () => {
  it("is the one the module declares for its connectors, its only kind", () => {
    expect(Object.keys(EXERCISE_KINDS)).toEqual([WORKOUT]);
    expect(exercise.connectors?.kinds).toBe(EXERCISE_KINDS);
  });

  it.each(Object.entries(GOOD))("passes %s", (_, event) => {
    expect(validateEvent(event, EXERCISE_KINDS)).toEqual({ event });
  });

  it.each(Object.entries(BAD))("refuses %s, in its words", (_, [event, words]) => {
    expect(validateEvent(event, EXERCISE_KINDS)).toEqual({ error: words });
  });
});
