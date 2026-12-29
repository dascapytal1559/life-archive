// The journal's service for the other modules (../services.ts's JournalDays): a day's journal read as the Journal page
// reads it (journals.ts, only inside the vault's Journals/), each read that finds one kept in the trail of content reads;
// when a day's journal was written; the facts of the day's sources (no word of them read, so none kept in the trail);
// and the days whose journal is written from now on, from a watch on Journals/ (macOS's
// FSEvents, Linux's inotify, through node's fs.watch), facts of its files alone, and those a re-file moved a source
// into or out of (refile.ts), told in this process.

import { watch } from "node:fs";
import { Effect, Layer, Queue, Stream } from "effect";
import type { ModuleLive } from "life-archive/sdk/server.ts";
import { JournalDays } from "../services.ts";
import { vaultFolder } from "../settings.ts";
import { JournalPathError, openJournals, readDay, sourceFacts, writtenAt } from "./journals.ts";

/** A day's journal file's name: `2026-12-01.md`. */
const DAY_FILE = /^(\d{4}-\d{2}-\d{2})\.md$/;

/** The days whose journal changes, from a watch on Journals/ while the stream runs; none when the vault has no Journals/ as it begins, or once the watch fails. */
const journalChanges = (dataDir: string): Stream.Stream<string> =>
  Stream.callback<string>((queue) =>
    Effect.acquireRelease(
      Effect.promise(async () => {
        const journals = await openJournals(dataDir, vaultFolder()).catch(() => null);
        if (!journals) return null;
        const watcher = watch(journals.root, { persistent: false }, (_event, name) => {
          const day = typeof name === "string" ? DAY_FILE.exec(name)?.[1] : undefined;
          if (day) Queue.offerUnsafe(queue, day);
        });
        // A watch that fails (its folder gone) says nothing more; the next server start watches again.
        watcher.on("error", () => watcher.close());
        return watcher;
      }),
      (watcher) => Effect.sync(() => watcher?.close()),
    ),
  );

/** Who hears of a day the re-file changed (refile.ts), in this process: each running JournalDays changes stream. */
const listeners = new Set<(day: string) => void>();

/** Tells each reader of JournalDays' changes that `day` changed: a re-file moved a source into it or out of it (refile.ts). */
export const tellChanged = (day: string): void => {
  for (const listener of listeners) listener(day);
};

/** The days a re-file changes (tellChanged) while the stream runs. */
const refiledChanges: Stream.Stream<string> = Stream.callback<string>((queue) =>
  Effect.acquireRelease(
    Effect.sync(() => {
      const listener = (day: string) => void Queue.offerUnsafe(queue, day);
      listeners.add(listener);
      return listener;
    }),
    (listener) => Effect.sync(() => listeners.delete(listener)),
  ),
);

/** The service over the vault in the archive's folder `dataDir`, its reads kept in `trail`. */
export const journalDaysLayer = (dataDir: string, trail: ModuleLive["contentLog"]): Layer.Layer<JournalDays> =>
  Layer.succeed(JournalDays, {
    text: (day, reader) =>
      Effect.tryPromise({
        try: async () => {
          const journals = await openJournals(dataDir, vaultFolder());
          if (!journals) return null;
          try {
            const markdown = (await readDay(journals, day)).markdown;
            if (markdown !== null) trail.record({ surface: "job", reader, what: "journal-day", scope: { day } });
            return markdown;
          } catch (error) {
            if (error instanceof JournalPathError && error.missing) return null;
            throw error;
          }
        },
        catch: (error) => (error instanceof Error ? error : new Error(String(error))),
      }),
    writtenAt: (day) =>
      Effect.tryPromise({
        try: async () => {
          const journals = await openJournals(dataDir, vaultFolder());
          return journals ? writtenAt(journals, day) : null;
        },
        catch: (error) => (error instanceof Error ? error : new Error(String(error))),
      }),
    sources: (day) =>
      Effect.tryPromise({
        try: async () => {
          const journals = await openJournals(dataDir, vaultFolder());
          return journals ? sourceFacts(journals, day) : [];
        },
        catch: (error) => (error instanceof Error ? error : new Error(String(error))),
      }),
    changes: Stream.merge(journalChanges(dataDir), refiledChanges),
  });
