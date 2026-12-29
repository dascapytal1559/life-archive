// The quiet-recorder check as the server runs it (module.ts's `work`): every LOOK_EVERY_MS, what `recorder check` reads
// (recorderCheck.ts) is told by the notifier. Only where INFINITARY_AXI is set: elsewhere a script of the owner's asks
// `recorder check` on its own schedule, and each finding is told to whoever asks first.
//
// A finding is kept as told only once its note is taken, so one the inbox could not take is sent again at the next look;
// so is a check that has failed FAILURES_TOLD times running, at each failure on until a note of it is taken or a check
// works. The server cannot say it is down itself: its keep-alive is what covers that.

import type { DatabaseSync } from "node:sqlite";
import { Clock, dayKey, Effect, envSetting, Notifier } from "life-archive/sdk/server.ts";
import { checkRecorder, told } from "./recorderCheck.ts";
import { findingLine } from "./recorderCommand.ts";

/** How often the recorder is checked. */
export const LOOK_EVERY_MS = 60 * 60_000;
/** A check that fails this many times running is told. */
const FAILURES_TOLD = 3;
const NOTE_HEAD = "[life-archive recorder, automated]";

const look = (db: DatabaseSync, log: (line: string) => void) =>
  Effect.gen(function* () {
    const notifier = yield* Notifier;
    const now = yield* Clock.currentTimeMillis;
    for (const device of yield* Effect.sync(() => checkRecorder(db, now))) {
      for (const finding of device.findings) {
        if (finding.toldAt !== null) continue;
        // One id however often a note is retried that day; a silence after a new contact is a new one.
        const since = finding.rule === "silent" ? `-${device.lastUsedAt}` : "";
        yield* notifier.note(`recorder-${finding.rule}-${device.id}${since}-${dayKey(now)}`, `${NOTE_HEAD} ${findingLine(device, finding)}`).pipe(
          Effect.andThen(Effect.sync(() => told(db, device.id, finding.rule, now))),
          Effect.catch((error) => Effect.sync(() => log(`the recorder's note could not be sent (${error.message}); the next check sends it`))),
        );
      }
    }
  });

/** The check, hourly, until the fiber is interrupted. */
export function recorderWatch(db: DatabaseSync, log: (line: string) => void = (line) => console.log(`[location-history] ${line}`)): Effect.Effect<void, never, Notifier> {
  let failures = 0;
  let failureTold = false;
  // Everything a round does is inside its guards, the setting's read and the failure's note too (the notifier reads the
  // settings as it sends, notifier.ts's notifierLayer): a throw would otherwise end the watch for good, and with it the
  // walks writer it runs beside in the module's work.
  const round = Effect.gen(function* () {
    const command = envSetting("INFINITARY_AXI");
    if (!command || command === "off") return;
    yield* look(db, log);
    failures = 0;
    failureTold = false;
  }).pipe(
    Effect.catchCause((cause) =>
      Effect.gen(function* () {
        log(`the recorder could not be checked: ${String(cause)}`);
        if (++failures < FAILURES_TOLD || failureTold) return;
        const now = yield* Clock.currentTimeMillis;
        yield* (yield* Notifier).note(`recorder-check-failed-${dayKey(now)}`, `${NOTE_HEAD} the recorder could not be checked ${failures} hours running; the server's log says why.`);
        failureTold = true;
      }),
    ),
    Effect.catchCause((cause) => Effect.sync(() => log(`the recorder's note could not be sent (${String(cause)}); the next check sends it`))),
  );
  return Effect.gen(function* () {
    while (true) {
      yield* round;
      yield* Effect.sleep(LOOK_EVERY_MS);
    }
  });
}
