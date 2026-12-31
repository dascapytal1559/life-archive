// One whole pass of the LLM warehouse on an archive (docs/events.md's "The LLM warehouse"): the import (warehouse.ts) over
// every tool's sessions on this Mac and those kept from other computers, then which prompt caused which work (causes.ts: T3's records, read-only, and the
// orchestrator's), then every rule over the whole history (tags.ts), then the word index brought up to date with every
// session (../words/sync.ts: words.sqlite beside the database), on the module's database in the archive's folder
// (../db.ts's openForPass; or a trial's own: `coreFile`, which holds none of the connectors' sessions, so the trial
// reads them too). Run by
// `npm run module -- ai-usage import` and by the nightly job (npm run nas-backup, after it takes the transcripts and before its
// snapshot, so the snapshot holds the night's index). A session it must read whose copy has left for the NAS is brought
// back through `nas` and removed again (../awayFiles.ts); a normal night has none.

import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { Effect } from "effect";
import { pathSetting } from "life-archive/sdk/server.ts";
import { claudeRoots, configuredReading, projectsOf } from "../../connectors/llm-sessions/read.ts";
import type { FromNas } from "../awayFiles.ts";
import { openForPass, passLock } from "../db.ts";
import { type CauseResult, importCauses } from "./causes.ts";
import { readContext } from "./context.ts";
import { classifierOf } from "./markers.ts";
import { configuredProvenance } from "./provenance.ts";
import { everySource } from "./sources.ts";
import { checkedRecords } from "./savedRecords.ts";
import { retag, type RetagResult } from "./tags.ts";
import { type ImportResult, importWarehouse, WarehouseError } from "./warehouse.ts";
import { openWords, WORDS_DB } from "../words/db.ts";
import { syncAllWords, type WordsCounts } from "../words/sync.ts";

/** The llm-sessions connector's settings, as it keeps them in the archive's folder (none when it keeps none). */
function connectorConfig(dataDir: string): Record<string, unknown> {
  const file = join(dataDir, "connectors", "llm-sessions.json");
  try {
    const saved = existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as { config?: Record<string, unknown>; projects?: unknown }) : {};
    return saved.config ?? (saved.projects ? { projects: saved.projects } : {});
  } catch {
    return {};
  }
}

/** The projects the llm-sessions connector reads: its own settings', else the archive's (none when neither names any). */
export function connectorProjects(dataDir: string): string[] {
  try {
    return projectsOf(connectorConfig(dataDir));
  } catch {
    return [];
  }
}

export interface PassOptions {
  dataDir: string;
  /** A trial's own database of the module's, instead of the archive's (`npm run module -- ai-usage --core <file>`). */
  coreFile?: string;
  again?: boolean;
  /** How the session files on the NAS alone are brought back to be read. */
  nas: FromNas;
  log?: (line: string) => void;
}

/** The import and the retag, on the module's database, opened for the pass and closed after it. */
export const warehousePass = ({ dataDir, coreFile, again = false, nas, log = () => {} }: PassOptions): Effect.Effect<{ imported: ImportResult; causes: CauseResult; retagged: RetagResult & { ms: number }; words: WordsCounts | null }, WarehouseError> =>
  Effect.acquireUseRelease(
    Effect.try({
      try: () => openForPass(dataDir, coreFile),
      catch: (error) => new WarehouseError({ message: (error as Error).message }),
    }),
    ({ db, file }) =>
      Effect.gen(function* () {
        const saved = yield* Effect.try({ try: () => checkedRecords(db, dataDir), catch: (error) => new WarehouseError({ message: (error as Error).message }) });
        const provenance = configuredProvenance({ saved });
        const imported = yield* importWarehouse({
          db, dataDir, sources: everySource(dataDir), again, nas, log, lockDir: passLock(file, "llm-warehouse"),
          connector: {
            roots: claudeRoots(join(homedir(), ".claude", "projects"), connectorConfig(dataDir)).map((home) => home.root),
            projects: coreFile ? [] : connectorProjects(dataDir),
            reading: configuredReading(saved),
          },
          classify: classifierOf(provenance),
        });
        // Which prompt caused which work, after the sessions (it matches T3's prompts to theirs) and before the retag; one
        // that fails (its transaction undone) is said, and the retag still runs.
        const causes = yield* Effect.try({
          try: () => importCauses(db, { t3File: pathSetting("T3_CODE_STATE") ?? null, savedT3: saved.t3, provenance }),
          catch: (error) => error as Error,
        }).pipe(Effect.catch((error) => Effect.succeed<CauseResult>({ prompts: 0, turns: 0, causes: {}, matched: 0, matchable: 0, problems: [`nothing kept: ${error.message}`] })));
        for (const problem of causes.problems) log(`the work's causes: ${problem}`);
        const started = Date.now();
        const context = yield* Effect.try({ try: () => readContext({ saved, provenance }), catch: (error) => new WarehouseError({ message: `nothing was retagged: ${(error as Error).message}` }) });
        if (context.t3.problem) log(`the rules run without T3's live records: ${context.t3.problem}`);
        const retagged = yield* Effect.try({ try: () => retag(db, context), catch: (error) => new WarehouseError({ message: `retagging: ${(error as Error).message}` }) });
        // What was said, after the sessions it is read by; one that fails is said, and the pass is still done.
        const words = yield* Effect.acquireUseRelease(
          Effect.try({ try: () => openWords(join(dirname(file), WORDS_DB)), catch: (error) => error as Error }),
          (index) => syncAllWords(db, index, dataDir, { nas, log: (line) => log(`the word index: ${line}`), classify: classifierOf(provenance) }),
          (index) => Effect.sync(() => index.close()),
        ).pipe(Effect.catch((error) => Effect.sync(() => (log(`the word index could not be brought up to date: ${error.message}`), null))));
        return { imported, causes, retagged: { ...retagged, ms: Date.now() - started }, words };
      }),
    ({ db }) => Effect.sync(() => db.close()),
  );
