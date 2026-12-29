// The AI usage module's made-up data for `npm run testing-data` (sdk/server.ts's `fixtures`), written into its database
// as the core wrote it into its own before the module: T3 Code's made-up usage records and limit readings, for the
// AI usage page, always (crowdT3Usage.ts), and Infinitary's made-up ledger (crowdInfinitaryUsage.ts); and with --crowd, the crowd's made-up conversations with an LLM and a
// household assistant's (assistant.ts), written as session files in the archive's copies and into the event index as
// the host writes an import's (crowdEvents.ts, through the module's own `apply`), then the LLM warehouse's made-up
// sessions of every other tool, tagged (crowdWarehouse.ts), then the word index of what was said (server/words/).
// Every word is made up.

import { transaction, type ModuleStore } from "life-archive/sdk/server.ts";
import { applyAgents } from "../server/write.ts";
import { withWords } from "../server/words/db.ts";
import { syncWords } from "../server/words/sync.ts";
import { assistantLlm } from "./assistant.ts";
import { crowdLlm } from "./crowdEvents.ts";
import { writeCrowdInfinitaryUsage } from "./crowdInfinitaryUsage.ts";
import { writeCrowdT3Usage } from "./crowdT3Usage.ts";
import { writeCrowdWarehouse } from "./crowdWarehouse.ts";

/** What it writes, for the command's summary. */
export const MADE_UP = "T3's made-up usage and limits and Infinitary's made-up ledger, and with --crowd made-up LLM sessions (a household assistant's among them), the LLM warehouse's made-up sessions and tags, and the word index of what was said";

/** Writes the made-up data into the testing folder `dataDir` and the module's database (see the top). */
export async function writeMadeUpAgents(dataDir: string, { db }: ModuleStore, { crowd }: { readonly crowd?: "crowd" | "long" } = {}): Promise<void> {
  if (crowd === "crowd") {
    const events = [...await crowdLlm(dataDir), ...(await assistantLlm(dataDir)).filter((event) => event.kind !== "device")];
    transaction(db, () => {
      const source = Number(db
        .prepare("INSERT INTO source (platform, connector, kind, label, started_at, finished_at, status) VALUES ('claude-code', 'crowd', 'export', 'crowd', ?, ?, 'ok')")
        .run(Date.now(), Date.now()).lastInsertRowid);
      // Its calendar rows are the testing data's rebuild's, after every module has written its own.
      applyAgents(events, db, { id: source, platform: "claude-code", kind: "export", seenAt: Date.now(), folder: dataDir });
    });
    // And the LLM warehouse's: every other tool's made-up sessions, tagged (the crowd's above among them).
    writeCrowdWarehouse(db);
    // And the word index of what was said in them all (the warehouse's have no files, so no words).
    withWords(dataDir, (words) => syncWords(db, words, dataDir, { kept: () => new Map() }));
  }
  writeCrowdT3Usage(db);
  writeCrowdInfinitaryUsage(db);
}
