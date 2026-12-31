// A night of `npm run nas-backup` (nas-backup.ts runs it; docs/data.md's "The NAS copy"): the nightly work, then the
// snapshot (nasBackup.ts's runNasBackup).
//
// The nightly work is the modules' alone (sdk/server.ts's `nightly`; the core has none of its own): for the modules
// the settings leave on, as the server loads them (loader.ts's nightlyModules), in the modules' order, each given the
// archive's folder, its database open when it declares one (store.ts's openModuleStores, the databases closed after,
// however the night goes; on a dry run opened as its dry run opens them, writing nothing), and the backup's `log` and
// `dryRun`. A module's nightly work that fails, or throws, is an
// ERROR line, `ERROR <id>'s nightly work: <message>`; so is a module on that is broken (it did not load, or its
// database did not open), which is skipped. Either makes the run exit 1, the snapshot is still made, and the night's
// line says whose failed: "backing up <folder> (<id>'s nightly work failed)", each such module named (as
// "(without tonight's transcripts)" said it while the transcripts' pass was the core's). With no module declaring
// nightly work, nothing of the modules is opened or said.
//
// The snapshot takes what the modules keep as they were loaded before the nightly work (loader.ts's nightlyModules),
// so a merge into the checkout while the night runs changes nothing of it.

import { Cause, Effect } from "effect";
import type { ModuleContext, NightlyRun } from "../../sdk/server.ts";
import type { Modules, NightlyModules } from "../modules/loader.ts";
import { closeModuleStores, openModuleStores } from "../modules/store.ts";
import { runNasBackup, type NasBackupResult, type NasBackupOptions, type Restic } from "./nasBackup.ts";

/** A module's nightly work (`nightly`). */
export type NightlyWork = (context: ModuleContext, run: NightlyRun) => Effect.Effect<void, Error>;

export interface NightOptions extends Omit<NasBackupOptions, "restic" | "log" | "dryRun" | "installed"> {
  /** The backup's log, which stamps each line with its time. */
  log: (line: string) => void;
  dryRun: boolean;
  /** restic on the NAS, reached once the nightly work is done (so a NAS that does not answer still lets it run). */
  restic: Effect.Effect<Restic, Error>;
  /**
   * The modules with nightly work, those broken and every one installed, as nightlyModules loads them; a failure to load
   * them is an ERROR line, and the snapshot is still made, loading them itself.
   */
  modules: Effect.Effect<NightlyModules, Error>;
}

export interface NightResult {
  /** Whether some nightly work failed (or a module was broken): the run exits 1, though the snapshot was made. */
  failed: boolean;
  backup: NasBackupResult;
}

/** The night: the nightly work, then the snapshot, as the top of this file says. */
export const runNight = ({ log, dryRun, restic, modules, ...backup }: NightOptions): Effect.Effect<NightResult, Error> =>
  Effect.gen(function* () {
    const run: NightlyRun = { log, dryRun };
    const loaded = yield* modules.pipe(
      Effect.catch((error) =>
        Effect.sync(() => {
          log(`ERROR the modules' nightly work: ${error.message}`);
          return null;
        }),
      ),
    );
    const night: ModulesNight = loaded ? yield* modulesNightly(backup.dataDir, loaded, run) : { failed: true, without: [] };
    log(`${dryRun ? "dry run" : "backing up"} ${backup.dataDir}${night.without.length > 0 ? ` (${sayAll(night.without.map((id) => `${id}'s`))} nightly work failed)` : ""}`);
    const result = yield* runNasBackup({ ...backup, ...(loaded ? { installed: loaded.installed } : {}), restic: yield* restic, log, dryRun });
    log(dryRun ? "dry run done: nothing backed up or forgotten" : "done");
    return { failed: night.failed, backup: result };
  });

/** How the modules' nightly work went: whether any failed (or a module on was broken), and the modules whose work the snapshot is made without, by id. */
export interface ModulesNight {
  failed: boolean;
  without: string[];
}

/** Names in a sentence: "a", "a and b", "a, b and c". */
function sayAll(names: readonly string[]): string {
  return names.length < 2 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

/**
 * Each module's nightly work in the archive's folder `folder`, as the top of this file says: whether any failed (or a
 * module on was broken), and what the snapshot is made without. It never fails itself: nothing a module does stops
 * the snapshot.
 */
export const modulesNightly = (folder: string, modules: Modules, run: NightlyRun): Effect.Effect<ModulesNight> =>
  Effect.acquireUseRelease(
    Effect.sync(() => openModuleStores(modules, folder, { dryRun: run.dryRun })),
    (stores) =>
      Effect.gen(function* () {
        for (const broken of stores.broken) run.log(`ERROR ${broken.id}'s nightly work: the module is broken, so it did not run: ${broken.problem}`);
        const without = stores.broken.map((broken) => broken.id);
        for (const store of stores.on) {
          const nightly = store.definition.nightly;
          if (!nightly) continue;
          const context = store.db ? { folder, db: store.db } : { folder };
          // A module's code is not the core's: what it throws is said as what it fails with is, never let stop the night;
          // only an interruption (a signal stopping the run) goes on.
          const ok = yield* Effect.suspend(() => nightly(context, run)).pipe(
            Effect.as(true),
            Effect.catchCause((cause) =>
              Cause.hasInterrupts(cause)
                ? Effect.interrupt
                : Effect.sync(() => {
                    run.log(`ERROR ${store.id}'s nightly work: ${messageOf(Cause.squash(cause))}`);
                    return false;
                  }),
            ),
          );
          if (!ok) without.push(store.id);
        }
        return { failed: without.length > 0, without };
      }),
    (stores) => Effect.sync(() => closeModuleStores(stores)),
  );

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
