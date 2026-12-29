// A watcher's changes, gathered as they settle: what a pass over a folder that keeps changing waits for, so it reads a
// burst of writes once, a moment after the last, and never waits for ever while they keep coming. The agents'
// conversations' sync (modules/ai-usage/server/conversations.ts) and the folder history's watchers
// (modules/folder-history/server/folderHistory.ts) take it through the SDK (sdk/server.ts's `settled` and
// `FolderChange`). Written in Effect (docs/effect.md): the changes are a Queue, what settles a Stream, and the waits
// Effect's Clock, so a test moves them with TestClock.

import { Clock, Effect, Option, Queue, Stream } from "effect";

/** Files that changed, by folder: their names, or null for the whole folder. */
export type Changes = Map<string, Set<string> | null>;

/** One change a folder's watcher saw: a file's name, or null when it could not say which. */
export interface Change {
  folder: string;
  name: string | null;
}

/**
 * The changes on `queue`, gathered into one each time they settle: once none has come for `settleMs`, or at most
 * `maxWaitMs` after the first of them.
 */
export const settled = (queue: Queue.Dequeue<Change>, { settleMs, maxWaitMs }: { settleMs: number; maxWaitMs: number }): Stream.Stream<Changes> =>
  Stream.fromEffectRepeat(
    Effect.gen(function* () {
      const changes: Changes = new Map();
      const add = ({ folder, name }: Change) => {
        const names = changes.get(folder);
        if (name === null || names === null) changes.set(folder, null);
        else changes.set(folder, (names ?? new Set()).add(name));
      };
      add(yield* Queue.take(queue));
      const first = yield* Clock.currentTimeMillis;
      for (;;) {
        const now = yield* Clock.currentTimeMillis;
        const next = yield* Queue.take(queue).pipe(Effect.timeoutOption(Math.max(0, Math.min(settleMs, first + maxWaitMs - now))));
        if (Option.isNone(next)) return changes;
        add(next.value);
      }
    }),
  );
