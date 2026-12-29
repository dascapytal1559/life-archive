// His words as his own text has them: a model's quote of the owner's writing (his journal, say) kept only where it is
// found in that text, word for word, so no word a model wrote is ever kept as his. The day reconcile keeps the
// sentences his journal tells of a meal or a plan by it, and the plans module what his journal says of a plan. Handed
// on to modules by sdk/server.ts (from 5.17.0); it was the photos module's own until then.

/** Text as compared for a quote: curly quotes straight, dashes plain, every run of spaces one space. */
const plain = (text: string): string => text.replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, "-").replace(/\s+/g, " ").trim();

/** The marks a quote leaves sentences out by: "..." and "…". */
const LEFT_OUT = /\s*(?:\.{3,}|…)\s*/;

/** The fewest characters of a quote, whole or a piece of one, that are taken for his words. */
const QUOTE_LEAST = 12;
const PIECE_LEAST = 6;

/** The most of the text a quote of pieces keeps whole, from its first piece to its last, in plain characters. */
export const QUOTE_SPAN_MOST = 2000;

/** The text as compared for a quote (`flat`), with where each of its characters came from, so a match is cut from his own text. */
function flattened(text: string): { flat: string; cut: (from: number, to: number) => string } {
  let flat = "";
  const from: number[] = [];
  let spaced = true;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (/\s/.test(c)) {
      if (!spaced) { flat += " "; from.push(i); spaced = true; }
      continue;
    }
    flat += plain(c);
    from.push(i);
    spaced = false;
  }
  return { flat, cut: (start, end) => text.slice(from[start]!, from[end - 1]! + 1) };
}

/**
 * A model's quote as `text` has it, word for word (spaces, quote marks and dashes aside): the text's own words where
 * the whole quote is found in it; else, for a quote that leaves sentences out ("He had the salmon. ... It was too
 * salty."), each piece found in the text in its order, and the text's own words from the first to the last kept whole,
 * or, when that is more than QUOTE_SPAN_MOST, each piece as the text has it, joined by " … "; else null. A quote, or a
 * piece of one, too short to be taken for his words (a word or two) is null too.
 */
export function quoteIn(text: string, quote: string): string | null {
  const wanted = plain(quote);
  if (wanted.length < QUOTE_LEAST) return null;
  const his = flattened(text);
  const at = his.flat.indexOf(wanted);
  if (at >= 0) return his.cut(at, at + wanted.length);
  const pieces = quote.split(LEFT_OUT).map(plain).filter((piece) => piece !== "");
  if (pieces.length < 2 || pieces.some((piece) => piece.length < PIECE_LEAST)) return null;
  const found: Array<[number, number]> = [];
  for (const piece of pieces) {
    const start = his.flat.indexOf(piece, found.at(-1)?.[1] ?? 0);
    if (start < 0) return null;
    found.push([start, start + piece.length]);
  }
  const [first, last] = [found[0]![0], found.at(-1)![1]];
  return last - first <= QUOTE_SPAN_MOST ? his.cut(first, last) : found.map(([start, end]) => his.cut(start, end)).join(" … ");
}
