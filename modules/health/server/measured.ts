// What the owner measured himself and reported (a weight on the bathroom scale, a blood pressure at home), the one
// medical record code writes: modules/health/measured.json in the archive's folder (beside imported.json and
// by-hand.json, store.ts), each measurement by a test of the catalogue (catalogue.ts), in its unit, on a day and at its
// time by start_here's "Times on anything you log" (the time he said, else when he told it, marked as such in
// time_basis, else none), with who logged it and when he told it. An agent logs one at the archive's MCP door (agents.ts's
// health_measurement_add); `npm run module -- health measured` lists them and `measured remove <n>` takes one out, the undo
// (health has no changesets). The page judges each as a result of its test, read beside the labs' (judge.ts), from a
// lab of its own, "Self-measured" (and its time), so two on a day are two results and never one lab's copy of another.
//
// The file is written whole each time, one change at a time in this process (store.ts's writtenFile): the server's
// tools are its one writer, and the command's remove is the owner's by hand.

import { TIME_BASES, type TimeBasis } from "life-archive/sdk/server.ts";
import { printedKey, TESTS, type TestDef } from "./catalogue.ts";
import { isDay, SELF_MEASURED, writtenFile, type Reading } from "./store.ts";

export { SELF_MEASURED };

export const MEASURED_FILE = "measured.json";

export interface Measurement {
  /** Its number, never reused. */
  id: number;
  /** The test (catalogue.ts's key). */
  test: string;
  /** The day it was measured, YYYY-MM-DD, in the archive's time zone. */
  date: string;
  /** When, HH:MM, or null when it has none (his words put it earlier than when he told it). */
  time: string | null;
  /**
   * How its time is known: user_stated, the time he said; message_received, none said, so when he told it (marked as
   * time told); data_recorded, read from his own recorded data (a device's record) when he asked. Null for one with no
   * time, and absent from one logged before health kept it (not known).
   */
  time_basis?: TimeBasis | null;
  /** Where a time read from his recorded data was read (which data, which record): with data_recorded alone. */
  time_source?: string | null;
  value: number;
  /** The test's unit (catalogue.ts), which the value is in. */
  unit: string | null;
  /** Who logged it: the agent's name, or "hand". */
  by: string;
  /** When he told it (his message's arrival, else when it was logged), ISO. */
  at: string;
}

export interface Measured {
  version: 1;
  /** The next measurement's number. */
  next: number;
  measurements: Measurement[];
}

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

/** What is wrong with a measured file, or null. */
export function measuredProblem(file: Measured): string | null {
  if (file.version !== 1) return "version is 1";
  if (!Number.isInteger(file.next) || !Array.isArray(file.measurements)) return "next is a number and measurements a list";
  for (const m of file.measurements) {
    if (!Number.isInteger(m.id) || m.id >= file.next) return `measurement ${JSON.stringify(m.id)}: its id is a number below next`;
    if (!TESTS.some((t) => t.key === m.test)) return `measurement ${m.id}: ${JSON.stringify(m.test)} is no test`;
    if (!isDay(m.date) || (m.time !== null && !TIME.test(m.time)) || typeof m.value !== "number" || !Number.isFinite(m.value)) return `measurement ${m.id}: a date, a time or null, and a number`;
    const basis = m.time_basis ?? null;
    if (basis !== null && (m.time === null || !TIME_BASES.includes(basis)))
      return `measurement ${m.id}: its time_basis is ${TIME_BASES.join(", ")}, and only with a time`;
    const source = m.time_source ?? null;
    if ((basis === "data_recorded") !== (typeof source === "string" && source.trim() !== ""))
      return `measurement ${m.id}: a time read from recorded data (time_basis data_recorded) names where, its time_source, and no other has one`;
  }
  return null;
}

const measuredFile = writtenFile<Measured>(MEASURED_FILE, () => ({ version: 1, next: 1, measurements: [] }), measuredProblem);

/** modules/health/measured.json, or null when there is none; an Error naming what is wrong when it is not as this file says. */
export const readMeasured = measuredFile.read;

/** Changes the file whole with `change`, and answers what it answered. */
const changing = measuredFile.change;

/** Keeps measurements, in one write, each numbered in turn; answers them as kept. */
export const addMeasurements = (dataDir: string, measurements: ReadonlyArray<Omit<Measurement, "id">>): Promise<Measurement[]> =>
  changing(dataDir, (file) =>
    measurements.map((measurement) => {
      const kept = { id: file.next, ...measurement };
      file.next += 1;
      file.measurements.push(kept);
      return kept;
    }),
  );

/** Takes the measurements `ids` out, in one write; answers those there were. */
export const removeMeasurements = (dataDir: string, ids: readonly number[]): Promise<Measurement[]> =>
  changing(dataDir, (file) => {
    const found = file.measurements.filter((m) => ids.includes(m.id));
    file.measurements = file.measurements.filter((m) => !ids.includes(m.id));
    return found;
  });

/** How a measurement's time is known, as its "lab" says it after the time: a time told, or one read from his recorded data with where. */
const basisWords = (m: Measurement): string =>
  m.time_basis === "message_received" ? " (time told)" : m.time_basis === "data_recorded" && m.time_source ? ` (from ${m.time_source})` : "";

/** Each measurement as a result of its test, from the owner's own "lab" (at its time, so two on a day stay two; how a time not stated is known, marked). */
export function measuredReadings(file: Measured | null): Reading[] {
  return (file?.measurements ?? []).map((m) => ({
    test: m.test,
    date: m.date,
    value: m.value,
    qualifier: null,
    text: null,
    unit: m.unit,
    printed: TESTS.find((t) => t.key === m.test)!.name,
    labRange: null,
    // A time he did not state says how it is known (time told, or where it was read), so it is told apart from a stated one.
    lab: m.time === null ? SELF_MEASURED : `${SELF_MEASURED}, ${m.time}${basisWords(m)}`,
    // Ordered by time within a day where results of a day are ordered by their first source (store.ts's sameResultOnce).
    sources: [`${MEASURED_FILE} ${m.time === null ? "" : `${m.time} `}#${m.id}`],
    alsoAs: [],
    note: null,
  }));
}

/**
 * The test a name names, as the owner might say it: its key ("bp-systolic"), its name ("Weight") or, unless `printed`
 * is false, a name a lab prints it under, but for case and spaces; else the tests whose name or key holds it (the
 * candidates), none of which is taken.
 */
export function testNamed(name: string, { printed = true }: { printed?: boolean } = {}): { found: TestDef } | { found: null; candidates: TestDef[] } {
  const wanted = printedKey(name);
  const found = TESTS.find((t) => printedKey(t.key) === wanted || printedKey(t.name) === wanted || (printed && t.printed.some((p) => printedKey(p) === wanted)));
  if (found) return { found };
  return { found: null, candidates: wanted === "" ? [] : TESTS.filter((t) => printedKey(t.name).includes(wanted) || printedKey(t.key).includes(wanted)) };
}
