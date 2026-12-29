// A recording longer than Nemotron takes at once, transcribed in pieces (server/voiceTools.ts): where each piece starts,
// and how its words, given their times by Nemotron, are joined into one transcript with the speakers a diarizer found in
// one pass over the whole recording, so a speaker's number holds from start to end. Pure, so tests hold it.
//
// Nemotron 3.5 Transcribe takes at most an hour of audio. The pieces are 610 s, as a module first cut class videos: ten
// minutes kept every word of the 4 November class's memo, and 40-minute pieces lost its end.

/** The longest recording Nemotron takes in one go, in seconds; anything longer is transcribed in pieces. */
export const NEMOTRON_MAX_SECONDS = 3600;
/** Each piece's length: ten minutes and ten seconds. */
export const PIECE_SECONDS = 610;

/** Where each piece starts, in seconds, for a recording `seconds` long. */
export function pieceStarts(seconds: number, piece = PIECE_SECONDS): number[] {
  const starts: number[] = [];
  for (let at = 0; at < seconds; at += piece) starts.push(at);
  return starts.length > 0 ? starts : [0];
}

/** A word Nemotron heard, its times in seconds from the start of the recording. */
export interface Word {
  word: string;
  start: number;
  end: number;
}

/** A stretch the diarizer gave to one speaker, numbered from 1 for the whole recording. */
export interface SpeakerSegment {
  start: number;
  end: number;
  speaker: number;
}

/** The diarizer's stretches over a whole recording, or why there are none (it failed, or heard no one). */
export type Speakers = readonly SpeakerSegment[] | { readonly none: string };

/** One speaker's words in a row, led by when they began; `speaker` null when no diarizer ran. */
export interface Turn {
  start: number;
  speaker: number | null;
  text: string;
}

const isNumber = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);

/**
 * A piece's words from NeMo-Speech's JSON (`transcribe --format json --word-times`), moved by `offset`, the piece's
 * start; its text alone, when the model gave no word times.
 */
export function parsePiece(json: string, offset: number): { text: string; words: Word[] } {
  const said = JSON.parse(json) as { text?: unknown; words?: unknown };
  const words = Array.isArray(said.words)
    ? said.words.flatMap((w: { word?: unknown; start?: unknown; end?: unknown }) =>
      typeof w.word === "string" && w.word.trim() !== "" && isNumber(w.start)
        ? [{ word: w.word.trim(), start: offset + w.start, end: offset + (isNumber(w.end) ? w.end : w.start) }]
        : []
    )
    : [];
  return { text: typeof said.text === "string" ? said.text.trim() : words.map((w) => w.word).join(" "), words };
}

/** The diarizer's stretches from NeMo-Speech's JSON (`diarize --format json`). */
export function parseSegments(json: string): SpeakerSegment[] {
  const said = JSON.parse(json) as { segments?: unknown };
  if (!Array.isArray(said.segments)) throw new Error("the diarizer's output has no segments");
  return said.segments
    .filter((s: { start?: unknown; end?: unknown; speaker?: unknown }) => isNumber(s.start) && isNumber(s.end) && isNumber(s.speaker))
    .map((s: SpeakerSegment) => ({ start: s.start, end: s.end, speaker: s.speaker }))
    .sort((a, b) => a.start - b.start);
}

/** How far a word may sit from the nearest stretch and still be given its speaker (a word in a short gap the diarizer left). */
const NEAR_SECONDS = 1;

/** Who said the word from `start` to `end`: the speaker whose stretch covers most of it, else the nearest within a second, else null. */
export function speakerAt(segments: readonly SpeakerSegment[], start: number, end: number): number | null {
  let best: number | null = null;
  let most = 0;
  let nearest: number | null = null;
  let gap = NEAR_SECONDS;
  for (const s of segments) {
    const overlap = Math.min(end, s.end) - Math.max(start, s.start);
    if (overlap > most) {
      most = overlap;
      best = s.speaker;
    }
    const distance = Math.max(s.start - end, start - s.end, 0);
    if (distance < gap) {
      gap = distance;
      nearest = s.speaker;
    }
  }
  return best ?? nearest;
}

/**
 * The pieces' words as turns: a new turn wherever the speaker changes. Without a diarizer's stretches (null), each
 * piece is one turn led by its start. A piece with no word times is one turn of its text, with no speaker.
 */
export function joinPieces(pieces: ReadonlyArray<{ start: number; text: string; words: Word[] }>, segments: readonly SpeakerSegment[] | null): Turn[] {
  const turns: Turn[] = [];
  let words: string[] = [];
  let open: Turn | null = null;
  const close = () => {
    if (open && words.length > 0) turns.push({ ...open, text: words.join(" ") });
    open = null;
    words = [];
  };
  for (const piece of pieces) {
    if (segments === null || piece.words.length === 0) {
      close();
      const text = piece.words.length > 0 ? piece.words.map((w) => w.word).join(" ") : piece.text;
      if (text !== "") turns.push({ start: piece.start, speaker: null, text });
      continue;
    }
    for (const word of piece.words) {
      const speaker = speakerAt(segments, word.start, word.end);
      if (!open || open.speaker !== speaker) {
        close();
        open = { start: word.start, speaker, text: "" };
      }
      words.push(word.word);
    }
  }
  close();
  return turns;
}

/** "1:02:09": hours always, so a long recording's times line up. */
export function longClock(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds));
  return `${Math.floor(whole / 3600)}:${String(Math.floor((whole % 3600) / 60)).padStart(2, "0")}:${String(whole % 60).padStart(2, "0")}`;
}

/** Each speaker's word count, the most first: "Speaker 1 17289 words, Speaker 2 419 words". Empty when no speaker is named. */
export function speakerWords(turns: readonly Turn[]): string {
  const counts = new Map<number, number>();
  for (const turn of turns) {
    if (turn.speaker === null) continue;
    counts.set(turn.speaker, (counts.get(turn.speaker) ?? 0) + turn.text.split(/\s+/).filter(Boolean).length);
  }
  return [...counts].sort((a, b) => b[1] - a[1] || a[0] - b[0]).map(([speaker, n]) => `Speaker ${speaker} ${n} word${n === 1 ? "" : "s"}`).join(", ");
}

/** The turns as Markdown, a paragraph each: "**[0:00:00] Speaker 1:** words" (no speaker, "**[0:00:00]** words"). */
export function turnsMarkdown(turns: readonly Turn[]): string {
  return turns.map((t) => `**[${longClock(t.start)}]${t.speaker === null ? "**" : ` Speaker ${t.speaker}:**`} ${t.text}`).join("\n\n");
}
