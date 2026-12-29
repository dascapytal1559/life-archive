// The AI usage module's nightly work (sdk/server.ts's `nightly`), which `npm run nas-backup` runs before its snapshot,
// so the snapshot holds what it brings in: every LLM transcript taken into the archive's folder (transcripts.ts;
// docs/data.md's "Every LLM transcript"), the words of Infinitary's calls kept (words/calls.ts), then
// the LLM warehouse's index and the word index brought up to date (warehouse/pass.ts), then
// T3 Code's usage records, limits log and kinds of work filed (warehouse/t3Pass.ts) and Infinitary's own ledger
// with its first mate's turns (warehouse/infinitaryUsage.ts), and last the earlier versions of the databases the
// transcripts keep leave this Mac for the NAS, all but each newest and what it is read from, with the files a source lets leave whole once unchanged for a
// month (OpenSuperWhisper's recordings, Infinitary's calls) (transcriptVersions.ts), and every one that has left is
// looked for where its record says it is (awayCheck.ts). A dry run takes the dry runs of the
// transcripts and of the versions that would leave, and nothing else.
// It was the core's own nightly work, in the same shape, until the module was made; it says the same lines.
//
// A transcripts' pass that fails whole is a notification here, the warehouse and T3 still run, and it then fails with
// TranscriptsNotTaken, which the night says once (`ERROR ai-usage's nightly work: the transcripts' pass: …`) and counts
// (exit code 1, the snapshot still made); the warehouse's or T3's failure is an ERROR line and a notification (but
// in a dry run, which runs neither), and the snapshot is still made.
// Each pass opens the module's database itself (db.ts's openForPass), as the server's core opens it.

import { Data, Effect } from "effect";
import { type ModuleContext, type NightlyRun, notify, openNasRestic } from "life-archive/sdk/server.ts";
import { checkAway } from "./awayCheck.ts";
import { bytes, captureTranscripts, TRANSCRIPT_SOURCES, type CaptureStatus, type TranscriptsError, transcriptsFolder } from "./transcripts.ts";
import { leaveVersions } from "./transcriptVersions.ts";
import { warehousePass } from "./warehouse/pass.ts";
import { t3Pass, t3PassLines } from "./warehouse/t3Pass.ts";
import { infinitaryPass, ledgerLine } from "./warehouse/infinitaryUsage.ts";
import { callsLine, callsPass } from "./words/calls.ts";

/** The transcripts' pass failed whole tonight: its message is what the night's ERROR line says (a notification was raised). */
export class TranscriptsNotTaken extends Data.TaggedError("TranscriptsNotTaken")<{ readonly message: string }> {}

/** The transcripts' pass, said in the log; one that could not read some, or failed whole, also notified (but in a dry run). */
export const takeTranscripts = (dataDir: string, { log, dryRun }: NightlyRun): Effect.Effect<CaptureStatus, TranscriptsError> =>
  Effect.gen(function* () {
    log(`${dryRun ? "dry run: transcripts" : "taking the transcripts"} into ${transcriptsFolder(dataDir)}`);
    const status = yield* captureTranscripts({ dataDir, sources: TRANSCRIPT_SOURCES, log, dryRun });
    const problems = status.sources.reduce((sum, s) => sum + s.problems.length, 0);
    const read = status.sources.reduce((sum, s) => sum + s.read, 0);
    log(`transcripts ${dryRun ? "dry run done: nothing read or written" : `taken: read ${bytes(read)}`}${problems ? `; ${problems} could not be read (the PROBLEM lines)` : ""}`);
    if (problems && !dryRun) notify("The life archive could not take some LLM transcripts", `${problems} could not be read: see ~/Library/Logs/LifeArchive/nas-backup.log`);
    return status;
  });

/** A pass before the snapshot that failed: an ERROR line and a notification; the snapshot is still made. */
const passFailed = (log: NightlyRun["log"], what: string, message: string) =>
  Effect.sync(() => {
    log(`ERROR ${what}: ${message}`);
    notify(`The life archive could not file ${what}`, message);
  });

/** The module's nightly work in the archive's folder `folder`, as the top of this file says. */
export const aiUsageNightly = ({ folder: dataDir }: ModuleContext, { log, dryRun }: NightlyRun): Effect.Effect<void, TranscriptsNotTaken> =>
  Effect.gen(function* () {
    // Before the snapshot, so it holds them; a pass that fails whole is notified, said by the night once this work
    // ends (it fails with it, below), and the snapshot still made.
    const failed = yield* takeTranscripts(dataDir, { log, dryRun }).pipe(
      Effect.as(null),
      Effect.catch((error) =>
        Effect.sync(() => {
          if (!dryRun) notify("The life archive could not take the LLM transcripts", error.message);
          return `the transcripts' pass: ${error.message}`;
        }),
      ),
    );
    if (!dryRun) {
      // The words of Infinitary's calls, before the warehouse's pass, whose word index they go into.
      yield* callsPass({ dataDir }).pipe(
        Effect.tap((taken) => Effect.sync(() => log(callsLine(taken)))),
        Effect.catch((error) => passFailed(log, "the words of Infinitary's calls", error.message)),
      );
      // The LLM warehouse's index brought up to date, so the snapshot holds tonight's; one that fails is said and
      // notified, and the snapshot still made.
      yield* warehousePass({ dataDir, log: (line) => log(`LLM warehouse: ${line}`) }).pipe(
        Effect.tap(({ imported, causes, retagged }) => Effect.sync(() => log(`LLM warehouse: read ${imported.read} of ${imported.files} session files, ${imported.indexed} indexed; ${causes.prompts} T3 prompts kept, ${causes.matched} of ${causes.matchable} matched, ${Object.values(causes.causes).reduce((a, b) => a + b, 0)} causes; ${retagged.added} tags added, ${retagged.removed} taken off`))),
        Effect.catch((error) => passFailed(log, "the LLM warehouse", error.message)),
      );
      // T3's own usage records, its limits log, its kinds of work and its chart annotations, after the warehouse and before the snapshot; a part that fails is
      // said and notified, and the snapshot still made.
      yield* t3Pass({ dataDir }).pipe(
        Effect.flatMap((result) =>
          Effect.sync(() => {
            const lines = t3PassLines(result);
            for (const { text, failed } of lines) log(failed ? `ERROR ${text}` : text);
            const failed = lines.filter((l) => l.failed).map((l) => l.text);
            if (failed.length > 0) notify("The life archive could not file T3's usage", failed.join("; "));
          }),
        ),
        Effect.catch((error) => passFailed(log, "T3's usage", error.message)),
      );
      // Infinitary's own ledger, after T3's records, which say which of its calls T3 has too.
      yield* infinitaryPass({ dataDir }).pipe(
        Effect.tap((filed) => Effect.sync(() => log(ledgerLine(filed)))),
        Effect.catch((error) => passFailed(log, "Infinitary's usage", error.message)),
      );
    }
    // Last, so a NAS that does not answer costs nothing but this: the stored versions waiting to leave stay on the Mac
    // and the next night tries again; said and notified, and the snapshot still made.
    yield* leaveVersions({ dataDir, sources: TRANSCRIPT_SOURCES, restic: openNasRestic, log, dryRun }).pipe(
      Effect.tap(({ problems }) => Effect.sync(() => problems.length > 0 && notify("The life archive could not check some stored copies of its transcripts", `${problems.length} could not be checked: see ~/Library/Logs/LifeArchive/nas-backup.log`))),
      Effect.catch((error) => passFailed(log, "the stored transcripts leaving the Mac", error.message)),
    );
    // Then what left, this night or before, looked for where its record says it is: the NAS's is its only copy. A dry
    // run leaves it out, as it opens no repository.
    if (!dryRun) {
      yield* checkAway({ dataDir, restic: openNasRestic, log }).pipe(
        Effect.tap(({ lost }) => Effect.sync(() => lost.length > 0 && notify("Transcripts that left this Mac are missing on the NAS", `${lost.length} could not be found whole there, and the NAS held their only copy: see ~/Library/Logs/LifeArchive/nas-backup.log`))),
        Effect.catch((error) => passFailed(log, "the transcripts that left the Mac, looked for on the NAS", error.message)),
      );
    }
    if (failed !== null) return yield* new TranscriptsNotTaken({ message: failed });
  });
