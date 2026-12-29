// bin/ritualctl: one JSON request on stdin, one JSON acknowledgement on stdout.
import { Effect } from "effect";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { runCli, stdinRequest } from "../cli.ts";
import { describe, reject } from "../errors.ts";
import { HELP, USAGE } from "../help.ts";
import { enqueue, init, migrate, migrateCheck, migrateDown, queueStatus, replay, submit } from "../localClient.ts";
import { migrationArgs } from "../migrateCommand.ts";
import { ROOT } from "../root.ts";
import { backfillWorkoutTimes } from "../workoutTimes.ts";
import { repairArgs, repairReceiptTimes } from "../receiptRepair.ts";

const args = process.argv.slice(2);
const only = (flag: string): boolean => args.length === 1 && args[0] === flag;

const program = Effect.gen(function* () {
  if (only("--help")) return HELP;
  if (only("--init")) return yield* init(ROOT);
  // The reviewed migration to version 14, with the owner's definitions of the old habit columns (HANDOFF.md).
  const migration = migrationArgs(args);
  if (migration === "usage") return yield* Effect.fail(reject(USAGE));
  if (migration !== null) return yield* migration.check ? migrateCheck(ROOT, migration.file) : migrate(ROOT, migration.file);
  if (only("--migrate-down")) return yield* migrateDown(ROOT);
  if (only("--replay")) return yield* replay(ROOT);
  if (only("--queue-status")) return yield* queueStatus(ROOT);
  // The once-only backfill of workout times from their words (src/workoutTimes.ts): a dry run, or --apply.
  if (args[0] === "--backfill-workout-times" && (args.length === 1 || (args.length === 2 && args[1] === "--apply")))
    return yield* backfillWorkoutTimes(args.length === 2, ROOT);
  // The repair of the receipt times lost from 18 November 2026 (src/receiptRepair.ts): a dry run, or --apply.
  const repair = repairArgs(args);
  if (repair === "usage") return yield* Effect.fail(reject(USAGE));
  if (repair !== null) return yield* repairReceiptTimes(repair.apply, ROOT, repair.skip, repair.through);
  if (!(args.length === 0 || only("--enqueue") || only("--queue-on-failure"))) return yield* Effect.fail(reject(USAGE));
  const request = yield* stdinRequest;
  return only("--enqueue") ? yield* enqueue(request, ROOT) : yield* submit(request, ROOT, args.length > 0);
}).pipe(Effect.provide(NodeServices.layer));

runCli(program, {
  indent: 2,
  onError: (error) => ({
    ok: false,
    error: describe(error),
    kind: error._tag === "StorageUnavailable" ? "storage_unavailable" : "requires_review",
  }),
});
