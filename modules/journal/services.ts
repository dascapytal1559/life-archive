// The service the journal offers the other modules (docs/modules.md, "The seams"), a tag made by its key with the SDK's
// serviceKey, so another module's tag of the same key is the same service:
//
//   JournalDays   a day's journal as he keeps it in his vault (Journals/<day>.md): what the day reconcile has the
//                 archive's AI read for what he says of the day, his meals and his plans among it
//                 (modules/reconcile/). Each read is kept in the trail of content reads by the reader named
//                 (journal-day), as the Journal page's reads are. And when a day's journal was written, and each day
//                 whose journal is written from now on, facts of its files alone: the journal filed is what starts that
//                 day's reconcile (modules/reconcile/server/schedule.ts).
//
// The asker keeps its own copy of the shape (modules/reconcile/services.ts), held to this one by the shipped set's tests
// (shipped/modules/reconcile/services.test.ts).

import type { Stream } from "effect";
import { serviceKey, type Effect } from "life-archive/sdk/server.ts";

/**
 * A source of a day's journal, as its `journal-source-v1` record in raw/<day>/ says it (rituals' journal contract,
 * modules/rituals/HANDOFF.md's "Journal contract"): facts alone, never a word of it. A field the record does not give
 * (an older record, or one that does not parse) is null.
 */
export interface JournalSourceFacts {
  /** Its source_id, else its record's name less `.source.json`. */
  readonly id: string;
  /** Its record's schema ("journal-source-v1"), or null. */
  readonly schema: string | null;
  /** How the words came: "voice-memo", "voice-call", "text", "dictation", "paste", "import"; or null. */
  readonly channel: string | null;
  /** Who saved it, a slug ("apple-voice-memos"), or null. */
  readonly provider: string | null;
  /** When its words began (a recording's start), an instant with its offset as the record gives it, or null. */
  readonly sentAt: string | null;
  /** The ritual day it counts for (YYYY-MM-DD), as the record gives it, or null. */
  readonly logicalRitualDate: string | null;
  /** The earlier source it continues, or null. */
  readonly continuationOf: string | null;
  /** What a recording was taken for (the voice journal's kind.ts): "conversation" or "monologue"; null for none. */
  readonly recordingKind: string | null;
}

/** The journal's days for another module. */
export class JournalDays extends serviceKey<JournalDays, {
  /** The journal of `day` (YYYY-MM-DD) as it is on disk, or null when none is written for it; kept in the trail as `reader`'s. */
  readonly text: (day: string, reader: string) => Effect.Effect<string | null, Error>;
  /** When the journal of `day` was last written (ms), or null when none is; a fact of its file, nothing of it read. */
  readonly writtenAt: (day: string) => Effect.Effect<number | null, Error>;
  /** Each source the raw folder of `day` records, the earliest first (one with no start last); none when it has none. */
  readonly sources: (day: string) => Effect.Effect<readonly JournalSourceFacts[], Error>;
  /**
   * Each day whose journal is written or changed from now on (a voice journal filed, an edit in Obsidian synced in), as
   * a watch on the vault's Journals/ sees it, once or more a write; none while the vault has no Journals/ as it begins.
   * And each day a re-file of a moved close moved a source of into or out of (its raw folder), as it does.
   */
  readonly changes: Stream.Stream<string>;
}>()("life-archive/JournalDays") {}
