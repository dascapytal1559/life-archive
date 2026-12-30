// The notes of an export job's runs, kept until Infinitary takes them. A note can fail with nothing else wrong: the
// computer is busy and the command gives no answer in its time, or no first mate can be reached for hours. So a note
// never fails the run it is in: one not taken is kept in the job's state (round.ts's CollectorState), and each run
// first sends the kept ones again (sendUnsent), under the same id and in the same words, since a note that was given up
// on may have arrived after all and the inbox keeps one note for an id.

import { Effect } from "effect";
import { Notifier } from "life-archive/sdk/server.ts";
import { readState, updateState } from "./round.ts";

/** A note not taken yet. */
export interface UnsentNote {
  id: string;
  text: string;
  /** When it was first tried, as an ISO instant. */
  since: string;
}

export interface NotesOptions {
  readonly dataDir: string;
  /** The job's state file, where its unsent notes are kept. */
  readonly stateFile: string;
  readonly now: number;
  readonly log?: (line: string) => void;
}

/** The Notifier as an export job's run uses it: a note that is not taken is logged and kept, and never fails. */
export const runNotes = Effect.fn("runNotes")(function* ({ dataDir, stateFile, now, log = () => {} }: NotesOptions) {
  const notifier = yield* Notifier;
  const isKept = (id: string) => Effect.promise(() => readState(dataDir, stateFile)).pipe(Effect.map(({ unsent }) => unsent?.some((one) => one.id === id) ?? false));
  const keep = (id: string, text: string, why: string) =>
    Effect.gen(function* () {
      log(`could not send the note ${id}, kept to send again next run: ${why}`);
      if (yield* isKept(id)) return;
      yield* Effect.promise(() => updateState(dataDir, (newest) => void (newest.unsent = [...(newest.unsent ?? []), { id, text, since: new Date(now).toISOString() }]), stateFile));
    });
  const sent = (id: string) =>
    Effect.gen(function* () {
      if (!(yield* isKept(id))) return;
      yield* Effect.promise(() => updateState(dataDir, (newest) => {
        const left = newest.unsent?.filter((one) => one.id !== id) ?? [];
        if (left.length > 0) newest.unsent = left;
        else delete newest.unsent;
      }, stateFile));
    });
  return {
    note: (id: string, text: string): Effect.Effect<void> =>
      notifier.note(id, text).pipe(Effect.matchEffect({ onFailure: (failed) => keep(id, text, failed.message), onSuccess: () => sent(id) })),
  };
});

/** Sends the notes earlier runs kept, oldest first; one still not taken stays kept, and holds up none after it. */
export const sendUnsent = Effect.fn("sendUnsent")(function* (options: NotesOptions & { readonly dryRun?: boolean }) {
  const { unsent = [] } = yield* Effect.promise(() => readState(options.dataDir, options.stateFile));
  const notes = yield* runNotes(options);
  for (const { id, text } of unsent) {
    if (options.dryRun) options.log?.(`would send the note ${id} again`);
    else yield* notes.note(id, text);
  }
});
