// A made-up Embedder for the map's tests (server/embedder.ts's interface): each text's words hashed into 64
// dimensions and scaled to length 1, so texts that share words sit near each other, as a real model's would for these
// tests, instantly and with nothing loaded. It counts what it was asked, and can be made unavailable.

import { Effect } from "effect";
import { UnavailableError } from "life-archive/sdk/server.ts";
import type { EmbedderApi } from "../server/embedder.ts";

const DIMS = 64;

/** A word's place among the dimensions (FNV-1a). */
function slot(word: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < word.length; i++) h = Math.imul(h ^ word.charCodeAt(i), 0x01000193);
  return (h >>> 0) % DIMS;
}

/** `text`'s made-up vector: its words of three letters or more, counted, scaled to length 1. */
export function wordsVector(text: string): Float32Array {
  const v = new Float32Array(DIMS);
  for (const word of text.toLowerCase().match(/\p{L}{3,}/gu) ?? []) v[slot(word)] = v[slot(word)]! + 1;
  const length = Math.hypot(...v) || 1;
  return v.map((x) => x / length);
}

export interface WordsEmbedder extends EmbedderApi {
  /** Every text it was asked to embed, in order. */
  readonly asked: string[];
  /** Why it cannot embed, or null; set by a test. */
  why: string | null;
}

export function wordsEmbedder(model = "made-up words model"): WordsEmbedder {
  const embedder: WordsEmbedder = {
    model,
    asked: [],
    why: null,
    unavailable: () => embedder.why,
    embed: (texts) =>
      embedder.why
        ? Effect.fail(new UnavailableError(embedder.why))
        : Effect.sync(() => {
            embedder.asked.push(...texts);
            return texts.map(wordsVector);
          }),
  };
  return embedder;
}
