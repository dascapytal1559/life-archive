// The day reconcile's part of the static demo's build (docs/demo.md; sdk/server.ts's DemoRecorder): everything the
// Events page's Reconcile and an event's drawer can ask of it over the made-up testing data, asked beforehand, as every
// question of it is known once the days are: the days it ran, each day, and the sources of each event a day lists (its
// drawer). Over a testing folder the server runs the made-up day as it starts (module.ts, ../fixtures/madeUpDay.ts), so
// this waits for that run to be kept before it asks. It refuses a folder that is not a testing one (no marker), so no
// build, whatever it is handed, keeps a day of his. A photo's small picture is the photos module's to keep (its own
// demoRecord.ts keeps every one of the made-up library's).

import type { DemoRecorder } from "life-archive/sdk/server.ts";
import { isMadeUp } from "../fixtures/madeUpDay.ts";
import { dayPath, daysPath, entryPath, type ReconcileDay, type ReconcileDays } from "../wire.ts";

/** How long the made-up day's run, begun as the server starts, may take to be kept (it waits for the photos module's painted library first). */
const RUN_WAIT_MS = 90_000;
const POLL_MS = 250;

export async function recordReconcile(recorder: DemoRecorder): Promise<void> {
  if (!(await isMadeUp(recorder.folder))) throw new Error("the reconcile's demo is of the made-up day alone, and the folder it was built over is no testing folder (no marker): nothing of it is kept");
  const until = Date.now() + RUN_WAIT_MS;
  let list = await recorder.json<ReconcileDays>(daysPath());
  while (list.days.length === 0) {
    if (Date.now() > until) throw new Error(`the reconcile's made-up day was not run within ${RUN_WAIT_MS / 1000} s of the server starting, so the demo would show no day`);
    await new Promise((wait) => setTimeout(wait, POLL_MS));
    list = await recorder.json<ReconcileDays>(daysPath());
  }
  await Promise.all(
    list.days.map(async ({ day }) => {
      const shown = await recorder.json<ReconcileDay>(dayPath(day));
      await Promise.all(shown.events.map((event) => recorder.json(entryPath(event.entry))));
    }),
  );
}
