// The module's work while the server runs (module.ts's `work`, sdk/server.ts): keeps the calendar's rows of the
// conversations with agents, and of his messages with them, in step with the labels, which change outside the server.
// Whether the captain sent a prompt is the LLM warehouse's chosen `who` (warehouse/tags.ts), settled into the index's
// `self` by the night's retag (`npm run nas-backup`, `npm run module -- ai-usage import` or `retag`) and by a tag by
// hand, each in its own process, which keeps the time the labels changed in the module's meta (LABELS_KEY). Every
// LOOK_EVERY_MS, and at once as the server starts, it reads that time; when it is not the one the rows were last pushed
// for (PUSHED_KEY), it pushes the module's rows whole (calendar.replace of everyRow: what a rebuild would make, so the
// calendar check finds no drift) and keeps the time it pushed for. A push that fails is said once and tried again at
// the next look; the labels never changed (a new archive's) push nothing.
//
// Infinitary is not a night's work: every FILE_EVERY_MS, and at once as the server starts, `file` brings in what
// Infinitary's database holds now, read only (its ledger of model calls, warehouse/infinitaryUsage.ts, its first
// mate's turns from the session files that changed, warehouse/firstMateTurns.ts, and what the captain sent it,
// warehouse/humanSent.ts, with T3's), and pushes the agents' day rows of today's calendar day and of the one before it
// again, so a day never waits for the 6 AM pass to be seen. Each of the four is tried on its own, so
// an Infinitary whose database it cannot read still leaves T3's messages filed and today's row pushed. Over a testing
// folder there is no Infinitary to read (module.ts): its made-up data stays made up, as no import writes into one.

import { addDays, calendarDayOf, countsText, Effect, getMeta, setMeta, type ModuleCalendar } from "life-archive/sdk/server.ts";
import type { DatabaseSync } from "node:sqlite";
import { agentDaysOf, AGENT_MESSAGES, everyRow } from "./calendar.ts";
import { infinitaryData } from "./infinitary.ts";
import { fileHumanSent, readHumanSentFiled } from "./warehouse/humanSent.ts";
import { fileFirstMateTurns } from "./warehouse/firstMateTurns.ts";
import { fileInfinitaryUsage, readInfinitaryFiled, SAME_CALL_MS } from "./warehouse/infinitaryUsage.ts";
import { LABELS_KEY } from "./warehouse/tags.ts";

/** How often it looks at the labels' time. */
export const LOOK_EVERY_MS = 60_000;

/** How often it files Infinitary's database (15 minutes: how stale today may be). */
export const FILE_EVERY_MS = 15 * 60_000;

/** The meta key holding the labels' time the calendar's rows were last pushed for. */
export const PUSHED_KEY = "labels_pushed_at";

export interface AgentsContext {
  db: DatabaseSync;
  calendar: ModuleCalendar;
  /** Infinitary's data folder (infinitary.ts's infinitaryData when left out), or null for none to read. */
  data?: string | null;
  now?: () => number;
}

/** The watch over the module's database `db`: `look` once, as the loop does every LOOK_EVERY_MS, and `file` as it does every FILE_EVERY_MS. */
export function agentsSync({ db, calendar, data = infinitaryData(), now = Date.now }: AgentsContext, log: (line: string) => void = (line) => console.log(`[ai-usage] ${line}`)): { look: () => void; file: () => void } {
  let said: string | null = null;
  let saidFile: string | null = null;
  return {
    look: () => {
      try {
        const labels = getMeta(db, LABELS_KEY);
        if (labels === null || labels === getMeta(db, PUSHED_KEY)) return;
        const counts = calendar.replace(everyRow(db));
        setMeta(db, PUSHED_KEY, labels);
        if (counts.added + counts.updated + counts.forgotten > 0) log(`the labels changed, so the calendar's rows of the agents: ${countsText(counts)}`);
        said = null;
      } catch (error) {
        const line = `the calendar's rows of the agents were not pushed after the labels changed: ${(error as Error).message}; trying again in a minute`;
        if (line !== said) log(line);
        said = line;
      }
    },
    file: () => {
      const at = now();
      const today = calendarDayOf(at);
      // The day before too: it is still today's for the hours after the day's end that the 6 AM pass has not run.
      const days = [addDays(today, -1), today];
      // Once a calendar day (after 06:00) a full pass brings in late folder, repository and label edits; every 15-minute
      // pass in between reads only rows since the last pass with SAME_CALL_MS overlap for late T3 matches.
      const usageMeta = data === null ? null : readInfinitaryFiled(db);
      const usageSince = usageMeta !== null && usageMeta.data === data && usageMeta.fullDay === today ? Math.min(usageMeta.filedAt, at) - SAME_CALL_MS : undefined;
      const humanMeta = readHumanSentFiled(db);
      const humanSince = humanMeta !== null && humanMeta.data === data && humanMeta.fullDay === today ? Math.min(humanMeta.filedAt, at) - SAME_CALL_MS : undefined;
      const steps: ReadonlyArray<readonly [string, () => unknown]> = [
        ...(data === null ? [] : [["Infinitary's usage was not filed", () => fileInfinitaryUsage(db, data, { now: at, since: usageSince })] as const]),
        ...(data === null ? [] : [["the first mate's turns were not filed", () => fileFirstMateTurns(db, data)] as const]),
        ["what the captain sent was not filed", () => fileHumanSent(db, data, { now: at, since: humanSince })],
        ["today's row of the agents was not pushed", () => calendar.replace(agentDaysOf(db, days), { kinds: [AGENT_MESSAGES], days })],
      ];
      const failed: string[] = [];
      for (const [what, step] of steps) {
        try {
          step();
        } catch (error) {
          failed.push(`${what}: ${(error as Error).message}`);
        }
      }
      const line = failed.length === 0 ? null : `${failed.join("; ")}; trying again in 15 minutes`;
      if (line !== null && line !== saidFile) log(line);
      saidFile = line;
    },
  };
}

/** The watch as the server runs it: a look and a filing now, then a look every LOOK_EVERY_MS and a filing every FILE_EVERY_MS, until the fiber is interrupted. */
export function agentsWatch(context: AgentsContext, log?: (line: string) => void): Effect.Effect<void> {
  const { look, file } = agentsSync(context, log);
  return Effect.gen(function* () {
    let filed = Number.NEGATIVE_INFINITY;
    while (true) {
      look();
      const at = Date.now();
      if (at - filed >= FILE_EVERY_MS) {
        file();
        filed = at;
      }
      yield* Effect.sleep(LOOK_EVERY_MS);
    }
  });
}
