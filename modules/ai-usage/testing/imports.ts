// An import of made-up events into a life archive a test opened with the AI usage module loaded (sdk/testing.ts's
// testingLifeArchive), as the core's host runs one of the module's connectors: its events applied by the module's
// `apply` in one transaction on its database, under a source of their platform, the calendar rows it answers pushed
// once committed, then what it does after (the agents' day rows of the days it touched). For a test that writes the
// events itself rather than through a connector's reader; never the real archive.

import { type HandedEvent, transaction } from "life-archive/sdk/server.ts";
import type { TestingLifeArchive } from "life-archive/sdk/testing.ts";
import type { AiUsageEvent } from "../events.ts";
import aiUsage from "../module.ts";

/** One import of `events` from `platform` (claude-code, grok-bot) into `life`'s module, as the host runs it. */
export function imported(life: TestingLifeArchive, events: ReadonlyArray<HandedEvent<AiUsageEvent>>, platform = "claude-code"): void {
  const db = life.module.db!;
  const applied = transaction(db, () => {
    const source = Number(db.prepare("INSERT INTO source (platform, connector, kind, label, started_at, finished_at, status) VALUES (?, ?, 'app-db', 'made-up', 1, 2, 'ok')").run(platform, platform).lastInsertRowid);
    return aiUsage.connectors!.apply(events, db, { id: source, platform, kind: "app-db", seenAt: 2, folder: life.module.context.folder });
  });
  if (applied.rows.length > 0) life.module.context.calendar.push(applied.rows);
  applied.afterCommit?.();
}
