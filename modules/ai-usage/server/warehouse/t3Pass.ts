// One night's filing of T3 Code's usage, limits, kinds of work and chart annotations (t3Usage.ts, t3Limits.ts, t3Work.ts,
// t3Annotations.ts) on the module's database, opened for
// the pass and closed after it: run by the nightly job (npm run nas-backup, after the LLM warehouse's pass and before
// the snapshot, so the snapshot holds them) and by hand (`npm run module -- ai-usage t3`). Each part goes on when another fails:
// a T3 that is not running cannot export its records, but its limits log, its settings and its annotations are files and are
// still read.

import { Effect } from "effect";
import { getMeta, setMeta, type Db } from "life-archive/sdk/server.ts";
import { openForDryRun, openForPass, WORK_FILED_KEY } from "../db.ts";
import { fileLimits, limitsFolder, type FiledLimits } from "./t3Limits.ts";
import { importUsage, NO_T3, t3Command, T3UsageError, windowText, type FiledUsage, type T3Command } from "./t3Usage.ts";
import { fileWorkSettings, readWork, workPlacing, type T3WorkSettings } from "./t3Work.ts";
import { annotationsFile, fileAnnotations } from "./t3Annotations.ts";
import type { UsageAnnotation } from "../../wire.ts";

export interface T3PassResult {
  /** The usage filed, or why not. */
  usage: (FiledUsage & { problems: Record<string, number> }) | { error: string };
  /** The limits filed, or why not. */
  limits: FiledLimits | { error: string };
  /** T3's kinds of work as its settings name them, kept, or why not. */
  work: T3WorkSettings | { error: string };
  /** T3's chart annotations, kept, or why not. */
  annotations: UsageAnnotation[] | { error: string };
}

export interface T3PassOptions {
  dataDir: string;
  /** A trial's own database of the module's, instead of the archive's (`npm run module -- ai-usage --core <file>`). */
  coreFile?: string;
  /** T3's command line; the settings' when left out (none when they name none). */
  command?: T3Command | null;
  /** Take the usage again from this day, not tonight's window. */
  since?: string;
  dryRun?: boolean;
}

const n = (value: number) => value.toLocaleString("en");
const daysText = (days: readonly string[]) => `${n(days.length)} ${days.length === 1 ? "day" : "days"}`;
const problemsText = (problems: Record<string, number>) => {
  const all = Object.entries(problems);
  return all.length === 0 ? "" : `; left out ${all.map(([why, c]) => `${n(c)} (${why})`).join(", ")}`;
};

/** What a pass did, a line a half, counts only, each saying whether its half failed. */
export function t3PassLines({ usage, limits, work, annotations }: T3PassResult, dryRun = false): Array<{ text: string; failed: boolean }> {
  const would = (done: string, plan: string) => (dryRun ? plan : done);
  const usageText =
    "error" in usage
      ? `T3 usage: ${usage.error}`
      : `T3 usage, ${windowText(usage.window)}: ${would("filed", "would file")} ${n(usage.added)} records (${n(usage.final)} final), in place of ${n(usage.replaced)} of them filed before${usage.kept.length ? `, ${would("kept", "would keep")} records T3 no longer has on ${daysText(usage.kept)}` : ""}${usage.closed.length ? `, ${would("closed", "would close")} ${daysText(usage.closed)} T3 has closed` : ""}${usage.outside ? `, ${n(usage.outside)} outside the window left out` : ""}${problemsText(usage.problems)}`;
  const limitsText =
    "error" in limits
      ? `T3 limits: ${limits.error}`
      : `T3 limits: ${n(limits.readings)} readings in ${n(limits.files)} ${limits.files === 1 ? "file" : "files"}, ${would("added", "would add")} ${n(limits.added)} windows, ${n(limits.kept)} already kept${problemsText(limits.problems)}`;
  const shared = "error" in work ? 0 : work.groups.filter((g) => g.shared).length;
  const workText =
    "error" in work
      ? `T3 kinds of work: ${work.error}`
      : `T3 kinds of work: ${would("kept", "would keep")} ${n(work.groups.length)} ${work.groups.length === 1 ? "group" : "groups"}${shared ? ` (${n(shared)} shared)` : ""}, Other ${work.shareOther ? "shared" : "not shared"}`;
  return [
    // An archive with no T3 to ask has nothing to file, which is no failure.
    { text: usageText, failed: "error" in usage && usage.error !== NO_T3 },
    { text: limitsText, failed: "error" in limits && limits.error !== NO_T3 },
    { text: workText, failed: "error" in work && work.error !== NO_T3 },
    {
      text: "error" in annotations ? `T3 chart annotations: ${annotations.error}` : `T3 chart annotations: ${would("kept", "would keep")} ${n(annotations.length)}`,
      failed: "error" in annotations && annotations.error !== NO_T3,
    },
  ];
}

/** The first day anything is filed from, when what decides T3's kinds of work has changed since usage was filed whole under it; else undefined. */
function refileFrom(db: Db, placing: string): string | undefined {
  if (getMeta(db, WORK_FILED_KEY) === placing) return undefined;
  return (db.prepare("SELECT min(day) AS day FROM llm_t3_usage").get() as { day: string | null }).day ?? undefined;
}

/** The usage, the limits, the kinds of work and the chart annotations filed, on the module's database (see the top). */
export const t3Pass = ({ dataDir, coreFile, command = t3Command(), since, dryRun = false }: T3PassOptions): Effect.Effect<T3PassResult, T3UsageError> =>
  Effect.acquireUseRelease(
    Effect.try({
      // A dry run writes nothing, its schema included (../db.ts's openForDryRun), so it says what
      // the first night would file.
      try: () => (dryRun ? openForDryRun(dataDir, coreFile) : openForPass(dataDir, coreFile).db),
      catch: (error) => new T3UsageError({ message: (error as Error).message }),
    }),
    (db) =>
      Effect.gen(function* () {
        if (!command) return { usage: { error: NO_T3 }, limits: { error: NO_T3 }, work: { error: NO_T3 }, annotations: { error: NO_T3 } };
        // T3's kinds of work are read before the usage: a change of them takes every filed day again, so calls filed
        // under the old ones move. A call T3 no longer exports keeps the one it was filed under.
        const read = yield* Effect.try({ try: () => readWork(command.home), catch: (error) => error as Error }).pipe(
          Effect.catch((error) => Effect.succeed({ error: error.message })),
        );
        const placing = "error" in read ? null : workPlacing(read);
        const refile = placing === null || since !== undefined ? undefined : refileFrom(db, placing);
        const usage = yield* importUsage(db, command, { since: since ?? refile, dryRun }).pipe(Effect.catch((error) => Effect.succeed({ error: error.message })));
        const limits = yield* Effect.try({ try: () => fileLimits(db, limitsFolder(command.home), { dryRun }), catch: (error) => error as Error }).pipe(
          Effect.catch((error) => Effect.succeed({ error: error.message })),
        );
        const work = yield* Effect.try({
          try: () => {
            if ("error" in read) return read;
            if (!dryRun) {
              fileWorkSettings(db, read);
              // Only a filing that took every day again, or none that was owed, stands for these settings.
              if (!("error" in usage) && (since === undefined || refileFrom(db, placing!) === undefined || since <= refileFrom(db, placing!)!)) setMeta(db, WORK_FILED_KEY, placing!);
            }
            return read;
          },
          catch: (error) => error as Error,
        }).pipe(Effect.catch((error) => Effect.succeed({ error: error.message })));
        const annotations = yield* Effect.try({ try: () => fileAnnotations(db, annotationsFile(command.home), { dryRun }), catch: (error) => error as Error }).pipe(
          Effect.catch((error) => Effect.succeed({ error: error.message })),
        );
        return { usage, limits, work, annotations };
      }),
    (db) => Effect.sync(() => db.close()),
  );
