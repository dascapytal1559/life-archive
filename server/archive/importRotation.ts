// Which of the older before-import backups the prune may delete (backups.ts): those whose databases the NAS holds, or,
// where the settings name no NAS backup, those older than 48 hours, as the other backups go.
//
// The NAS's nightly backup leaves the backups folder out, so it never holds these files themselves: what it holds is a
// checked copy of each live database as that night had it. A backup is covered when the last night that finished began
// after it was taken and its snapshot holds a copy of every database the backup does, but for those the night leaves
// out as their module says (nasKept.ts's takenDatabases: a word index, a downloaded list, each made again at will): no
// night would ever hold them, so waiting for one would keep the backup for ever. So what goes is the exact moment
// before an import; the nights on either side of it stay on the NAS for KEEP_DAILY days.
//
// The run's own record alone would not do, as it says nothing of what became of the NAS since: the snapshot it made is
// looked for in the repository each time there is something to delete. A record of a failure since, a last night over
// two days old, a NAS that does not answer, a locked repository or a check that takes over CHECK_LIMIT deletes nothing.

import { relative } from "node:path";
import { Duration, Effect } from "effect";
import { runPromise } from "../effectRuntime.ts";
import type { RunFailed } from "../childProcess.ts";
import { BACKUP_MAX_AGE_MS, type ImportBackup, type ImportCheck } from "./backups.ts";
import { CORE_FILE } from "./coreDb.ts";
import { moduleDatabases, modulesKept, takenDatabases } from "./nasKept.ts";
import { NasBackupError, openNasRestic, readNasStatus, REPOSITORY_PATH, type Restic, type Snapshot } from "./nasBackup.ts";

/** How old the last night that finished may be. */
export const NIGHT_MAX_AGE_MS = 48 * 60 * 60 * 1000;
/** restic retries a connection that drops for a quarter of an hour, which would hold up the import that waits on its backup. */
const CHECK_LIMIT = Duration.minutes(2);

/** The check for the archive's folder `dataDir`: on the NAS (`restic`, opened only when it is needed), or by age where there is none (`repository` null). The modules are this checkout's, or those under `modulesRoot`. */
export function importCheck(dataDir: string, { restic = openNasRestic, repository = REPOSITORY_PATH, modulesRoot }: { restic?: Effect.Effect<Restic, Error>; repository?: string | null; modulesRoot?: string } = {}): ImportCheck {
  if (!repository) return async (older, now) => ({ cleared: older.filter((backup) => now - backup.at > BACKUP_MAX_AGE_MS), why: null });
  return (older, now) =>
    runPromise(
      onNas(dataDir, restic, older, now, modulesRoot).pipe(
        Effect.timeoutOrElse({ duration: CHECK_LIMIT, orElse: () => Effect.fail(new NasBackupError({ message: "the NAS took over two minutes to answer" })) }),
        Effect.mapError((error) => new Error(`${said(older.length)} kept, as the NAS backup could not be verified: ${error.message}`)),
      ),
    );
}

const said = (count: number) => (count === 1 ? "1 older before-import backup is" : `${count} older before-import backups are`);

const onNas = Effect.fnUntraced(function* (dataDir: string, open: Effect.Effect<Restic, Error>, older: readonly ImportBackup[], now: number, modulesRoot: string | undefined): Effect.fn.Return<{ cleared: ImportBackup[]; why: string | null }, Error> {
  const status = yield* Effect.tryPromise({ try: () => readNasStatus(dataDir), catch: (error) => error as Error });
  const night = Date.parse(status?.lastSuccessAt ?? "");
  if (Number.isNaN(night)) return yield* new NasBackupError({ message: "its record holds no run that finished" });
  if (status?.lastFailureAt && Date.parse(status.lastFailureAt) > night) return yield* new NasBackupError({ message: `its last run failed, ${status.lastFailureAt}: ${status.lastFailure}` });
  if (now - night > NIGHT_MAX_AGE_MS) return yield* new NasBackupError({ message: `its last run that finished is over two days old (${status!.lastSuccessAt})` });

  const before = older.filter((backup) => backup.at < night);
  const waiting = older.length - before.length;
  const why = waiting > 0 ? [`${said(waiting)} kept until a NAS backup taken after ${waiting === 1 ? "it" : "them"} finishes`] : [];
  if (before.length === 0) return { cleared: [], why: why[0]! };

  const restic = yield* open;
  // A night's snapshot is stamped with its run's start, to the second (nasBackup.ts's resticTime).
  const snapshot = (yield* restic.snapshots()).find((s) => Math.floor(Date.parse(s.time) / 1000) === Math.floor(night / 1000));
  if (!snapshot) return yield* new NasBackupError({ message: `${restic.repository.name} does not hold the snapshot its last run made (${status!.lastSuccessAt})` });
  const { databases, taken } = yield* Effect.tryPromise({
    try: async () => ({ databases: await moduleDatabases(dataDir), taken: await takenDatabases(dataDir, await modulesKept(dataDir, modulesRoot)) }),
    catch: (error) => error as Error,
  });
  const places = new Map([["sqlite", `/${CORE_FILE}`], ...databases.map(({ file, name }): [string, string] => [name, `/${relative(dataDir, file)}`])]);
  const nightly = new Set(taken.map(({ name }) => `/${name}`));
  const leftOut = new Set(databases.map(({ file }) => `/${relative(dataDir, file)}`).filter((path) => !nightly.has(path)));
  // A copy's name after its stamp and label, which hold no dot: "sqlite" for the core's, else its module's file name.
  const placeOf = (name: string) => places.get(name.slice(name.indexOf(".") + 1));
  const held = yield* filesIn(restic, snapshot, [...places.values()]);
  const covered = (name: string) => held.has(placeOf(name) ?? "") || leftOut.has(placeOf(name) ?? "");
  const cleared = before.filter((backup) => backup.names.every(covered));
  const missing = [...new Set(before.flatMap((backup) => backup.names.filter((name) => !covered(name)).map((name) => name.slice(name.indexOf(".") + 1))))];
  if (missing.length > 0) why.push(`${said(before.length - cleared.length)} kept, as snapshot ${snapshot.short_id} on ${restic.repository.name} holds no copy of ${missing.join(", ")}`);
  return { cleared, why: why.length > 0 ? why.join("; ") : null };
});

/** Which of `paths` the snapshot holds as files with something in them. */
const filesIn = (restic: Restic, snapshot: Snapshot, paths: readonly string[]): Effect.Effect<Set<string>, RunFailed> =>
  restic.run(["ls", "--json", snapshot.id, ...paths]).pipe(
    Effect.map((listed) => {
      const nodes = listed.split("\n").filter((line) => line.includes('"struct_type":"node"')).map((line) => JSON.parse(line) as { path: string; type: string; size?: number });
      return new Set(nodes.filter((node) => node.type === "file" && (node.size ?? 0) > 0 && paths.includes(node.path)).map((node) => node.path));
    }),
  );
