// The module's connectors' imports (llm-sessions, grok-bot): their checked events (its own kinds, ../events.ts, and the
// envelope's) applied to its database (db.ts) through the event index's writer (events.ts's EventWriter), inside the
// host's transaction of it (sdk/server.ts's ModuleConnectors' `apply`), answering the calendar rows of what they added
// or changed, which the host pushes once it has committed, and then the agents' day rows of the days they touched, made
// those days' anew (calendar.ts), and the word index brought up to date with the sessions they touched
// (words/sync.ts). The host hands it nothing else: an event of another module's kind that one of its connectors wrote
// is refused by the host, and its import with it, as any malformed event is.

import { type AppliedSource, type CalendarRow, type Db, emptyCounts, type HandedEvent, type ImportCounts } from "life-archive/sdk/server.ts";
import type { AiUsageEvent } from "../events.ts";
import { agentDaysOf, AGENT_MESSAGES, calendarOf, touchedRows } from "./calendar.ts";
import { EventWriter } from "./events.ts";
import { withWords } from "./words/db.ts";
import { syncWords } from "./words/sync.ts";

/** The module's `apply`: one import's (or one live batch's) events written into `db`, its counts, and the calendar's rows of what it touched. */
export function applyAgents(events: Iterable<HandedEvent<AiUsageEvent>>, db: Db, source: AppliedSource): { counts: ImportCounts; rows: readonly CalendarRow[]; afterCommit: () => void } {
  const counts = emptyCounts();
  const writer = new EventWriter(db, source.platform, source.id, counts.events, source.folder);
  for (const event of events) {
    switch (event.kind) {
      case "device": writer.device(event); break;
      case "llm-session": writer.llmSession(event); break;
      case "llm-turn": writer.llmTurn(event); break;
      case "tally": counts.tallies[event.name] = (counts.tallies[event.name] ?? 0) + event.count; break;
    }
  }
  const { rows, days } = touchedRows(db, writer);
  return {
    counts,
    rows,
    // Once committed, and after the host has pushed `rows`: the days' agents' day rows, counted again whole. A push that
    // fails is said and stops nothing, as the host's own are: the days come back with a later import of them, or a rebuild.
    afterCommit: () => {
      if (days.length > 0) {
        try {
          calendarOf(db).replace(agentDaysOf(db, days), { kinds: [AGENT_MESSAGES], days });
        } catch (error) {
          console.error("The calendar could not be pushed after an import:", (error as Error).message);
        }
      }
      // And what was said in the sessions it touched, into the word index (words/sync.ts); one that fails is said, and
      // the warehouse's next pass, or a sync by hand, brings it up to date.
      if (writer.touched.size === 0 || source.rehearsal) return;
      try {
        withWords(source.folder, (words) => syncWords(db, words, source.folder, { events: writer.touched }));
      } catch (error) {
        console.error("The word index could not be brought up to date after an import:", (error as Error).message);
      }
    },
  };
}
