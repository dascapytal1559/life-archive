// An export job's outages: a run that fails is tried again 15 minutes later by launchd, and while the runs keep failing
// the captain hears once, when the first fails, and once more when one works again, never each 15 minutes between.
// The failure that holds now (what it said, since when, how many runs) is kept in the job's state (round.ts's
// CollectorState), so `status` shows it and the next run knows an outage goes on.

import { Effect } from "effect";
import { dayKey, timeOfDay } from "life-archive/sdk/server.ts";
import { runNotes } from "./notes.ts";
import { NOTE_HEAD } from "./plan.ts";
import { readState, updateState } from "./round.ts";

/** Why a run failed (a read of the round folder, an import's command, a setup not run). */
export interface Failure {
  message: string;
}

/** An outage that holds: the latest failure, the first's time and how many runs have failed. */
export interface Outage extends Failure {
  /** When its first run failed, and its latest, as ISO instants. */
  since: string;
  last: string;
  /** The runs that failed in it. */
  count: number;
}

export interface OutageOptions {
  dataDir: string;
  now: number;
  /** Say what it would do, and keep and send nothing. */
  dryRun?: boolean;
  log?: (line: string) => void;
  /** A notification on this Mac's screen (sdk's notify), beside the note. */
  desktop: (title: string, text: string) => void;
  /** The job: its state file, what the notes call it ("this Mac's exports"), its status command and its notes' id. */
  job: { readonly stateFile: string; readonly name: string; readonly status: string; readonly id: string };
}

export type OutageChange = "fine" | "began" | "goes on" | "recovered";

/**
 * Keeps how the run went (`failure`, or null when it worked) in the state, and tells the captain when an outage
 * begins and when it ends: a note (Infinitary's inbox, where the installation names its command) and a notification on this Mac. A note
 * not taken is kept and sent again (notes.ts), so it says when the runs stopped: it may come long after.
 */
export const recordOutcome = Effect.fn("recordOutcome")(function* (failure: Failure | null, options: OutageOptions) {
  const log = options.log ?? (() => {});
  const job = options.job;
  const notes = yield* runNotes({ dataDir: options.dataDir, stateFile: job.stateFile, now: options.now, log });
  const state = yield* Effect.promise(() => readState(options.dataDir, job.stateFile));
  const was = state.outage;
  const at = new Date(options.now).toISOString();
  const tell = (id: string, text: string, title: string, desktopText: string) =>
    Effect.gen(function* () {
      if (options.dryRun) return log(`would tell the captain: ${text}`);
      yield* notes.note(id, text);
      options.desktop(title, desktopText);
    });

  let change: OutageChange;
  if (failure && !was) {
    change = "began";
    state.outage = { ...failure, since: at, last: at, count: 1 };
    yield* tell(
      `${job.id}-outage-${idTime(at)}`,
      `${NOTE_HEAD} ${job.name} stopped working at ${when(at)}: a run failed. ${sentence(failure.message)} ` +
        `The job tries again every 15 minutes and says once more when it works again; \`${job.status}\` shows where it stands.`,
      `The life archive's exports (${job.name}) are down`,
      failure.message,
    );
  } else if (failure && was) {
    change = "goes on";
    state.outage = { ...failure, since: was.since, last: at, count: was.count + 1 };
    log(`still down since ${when(was.since)} (${state.outage.count} failed runs); told once, at its start`);
  } else if (was) {
    change = "recovered";
    delete state.outage;
    const down = `${duration(options.now - Date.parse(was.since))}, since ${when(was.since)}, ${was.count} failed run${was.count === 1 ? "" : "s"}`;
    yield* tell(
      `${job.id}-outage-${idTime(was.since)}-over`,
      `${NOTE_HEAD} ${job.name} work again, after ${down}; the last failure: ${sentence(was.message)}`,
      `The life archive's exports (${job.name}) work again`,
      `After ${down}.`,
    );
  } else return "fine" satisfies OutageChange;
  // On the state as it is now: telling may have kept a note in it.
  if (!options.dryRun) yield* Effect.promise(() => updateState(options.dataDir, (newest) => {
    if (state.outage) newest.outage = state.outage;
    else delete newest.outage;
  }, job.stateFile));
  return change;
});

/** A message ended with one full stop. */
const sentence = (message: string) => `${message.replace(/[.\s]+$/, "")}.`;

/** An instant in a note's id: its digits, to the second. */
const idTime = (iso: string) => iso.replace(/\D/g, "").slice(0, 14);

const when = (iso: string) => `${dayKey(Date.parse(iso))} ${timeOfDay(Date.parse(iso))}`;

/** How long, roughly: minutes under two hours, hours under two days, else days. */
export function duration(ms: number): string {
  const minutes = Math.max(1, Math.round(ms / 60_000));
  if (minutes < 120) return `${minutes} minute${minutes === 1 ? "" : "s"}`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${hours} hours`;
  return `${Math.round(hours / 24)} days`;
}
