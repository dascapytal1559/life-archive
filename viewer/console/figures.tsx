// How the console writes a value (docs/skins.md's "Numbers and words"): its digits in the number face, and every word
// of it, a unit among them, in the text face. So "7 h 53 min", "2:42 am", "just now" and "A man born 1 Nov 1994" are
// each written rightly by one rule that needs no one to say which of them is a number: the number face is for digits,
// where it keeps a column of figures in line, and never for words, which it spaces a word apart. The blocks write
// their values through this (blocks.tsx), and a page writes its own the same way.

import { Fragment, type ReactNode } from "react";

/** One part of a value: a figure's digits, or the words between two. */
export interface FigurePart {
  text: string;
  digits: boolean;
}

/** A figure's digits with the marks that stand between two of them, and a per cent sign after them: "12:28", "1,234.5", "2026-11-16", "3/5", "91%". */
const RUN = /\d(?:[\d.,:/–-]*\d)?%?/g;

/**
 * `text` in its parts, in order: each run of digits (with the marks between two digits of one figure, so "12:28" and
 * "2026-11-16" are one run each, a per cent sign with its figure, and a full stop after a figure no part of it), and
 * the words between the runs. Joined again, the parts are `text`.
 */
export function figureParts(text: string): FigurePart[] {
  const parts: FigurePart[] = [];
  let at = 0;
  for (const match of text.matchAll(RUN)) {
    if (match.index > at) parts.push({ text: text.slice(at, match.index), digits: false });
    parts.push({ text: match[0], digits: true });
    at = match.index + match[0].length;
  }
  if (at < text.length) parts.push({ text: text.slice(at), digits: false });
  return parts;
}

/**
 * A value as the console writes one: text's (or a number's) digits in the number face (`c-num`), the rest left to the
 * text face of whatever holds it. Anything else (an element of the page's own, nothing at all) is written as it is, so
 * a block can pass whatever it was given through this.
 *
 * `display` is for a figure at display size (a KPI's, a card's leading figures): each unit is small and quiet beside
 * its digits ("7" "h" "53" "min", "2:42" "am", "5.40" "km"), and a value with no digit in it is words, written whole
 * at the figure's size ("never").
 *
 * The text stays as it was given, its spaces where they were, so a screen reader and a copy read "7 h 53 min".
 */
export function Figures({ children, display = false }: { children: ReactNode; display?: boolean }) {
  if (typeof children !== "string" && typeof children !== "number") return children;
  const parts = figureParts(String(children));
  if (display && !parts.some((part) => part.digits)) return String(children);
  return parts.map((part, i) =>
    part.digits ? (
      <span key={i} className="c-num">
        {part.text}
      </span>
    ) : display && part.text.trim() !== "" ? (
      <small key={i} className="c-unit">
        {part.text}
      </small>
    ) : (
      <Fragment key={i}>{part.text}</Fragment>
    ),
  );
}
