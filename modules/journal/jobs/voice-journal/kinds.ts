// `npm run module -- journal kinds`: what kind each recording Voice Memos holds would be taken for (kind.ts), read-only, so
// the score can be checked against what the recordings were before it is trusted, and a wrong call seen before a pass
// makes it. For each recording Voice Memos lists and has not deleted (or each named), it runs the speaker check (the
// diarizer, on a 16 kHz copy in a temporary folder) and prints one JSON line: its file, start, length and title (Voice
// Memos' label), the kind, the score and each signal's evidence. Nothing is written anywhere and no word of a recording
// is read: the diarizer gives speaker numbers and times.

import { Effect } from "effect";
import { isoAt, VoiceTools } from "life-archive/sdk/server.ts";
import { type KindCall, type KindSettings, recordingKind, speakerCheck } from "./kind.ts";
import { listRecordings, readMemoIndex, startFromName } from "./recordings.ts";

export interface KindLine {
  file: string;
  started: string;
  seconds: number;
  title: string | null;
  /** The speaker check's own numbers, null when the diarizer gave none. */
  speakers: { count: number; otherSeconds: number; talkSeconds: number } | null;
  kind: KindCall["kind"];
  score: KindCall["score"];
  decided_by: KindCall["decidedBy"];
  signals: KindCall["signals"];
}

export const recordingKinds = Effect.fn("recordingKinds")(function* (options: {
  recordings: string;
  kinds: KindSettings;
  /** Only these file names; every recording listed and not deleted, else. */
  names?: readonly string[];
  /** Only recordings begun at or after this time. */
  since?: number;
  /** File names on the ignore list (ignore.ts): never listed, even when named. */
  ignored?: ReadonlySet<string>;
  print: (line: KindLine) => void;
}) {
  const tools = yield* VoiceTools;
  const recordings = yield* listRecordings(options.recordings, options.ignored);
  const index = yield* readMemoIndex(options.recordings);
  const wanted = options.names && options.names.length > 0 ? new Set(options.names) : null;
  for (const recording of recordings) {
    if (wanted && !wanted.has(recording.name)) continue;
    const facts = index?.get(recording.name);
    if (!wanted && (facts === undefined ? index !== null : facts.deleted)) continue;
    const startedAt = facts?.startedAt || startFromName(recording.name, recording.birthtimeMs) || recording.birthtimeMs;
    if (options.since !== undefined && startedAt < options.since) continue;
    const seconds = facts && facts.seconds > 0 ? facts.seconds : ((yield* tools.probeSeconds(recording.path)) ?? 0);
    const speakers = yield* tools.diarize(recording.path);
    const call = recordingKind({ title: facts?.title ?? null, startedAt, seconds, speakers }, options.kinds);
    const check = "none" in speakers ? null : speakerCheck(speakers);
    options.print({
      file: recording.name,
      started: isoAt(startedAt),
      seconds: Math.round(seconds),
      title: facts?.title ?? null,
      speakers: check && { count: check.speakers, otherSeconds: Math.round(check.otherSeconds), talkSeconds: Math.round(check.talkSeconds) },
      kind: call.kind,
      score: call.score,
      decided_by: call.decidedBy,
      signals: call.signals,
    });
  }
});
