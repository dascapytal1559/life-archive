// A place's name as it is matched: the same name however it is written ("Lantern Noodle Bar", "lantern-noodle-bar",
// "LANTERN NOODLE BAR!") is the same plain text, so his words find a place by its name and nothing looser. Accents,
// case, punctuation, an "&" for "and", apostrophes and a leading "The" make no difference; every other word does.

import { saidPlace } from "../wire.ts";

/** `words` as a name is matched: lower case, accents off, "&" as "and", apostrophes dropped, every other mark a space, one space between words, a leading "the" off. */
export function plain(words: string): string {
  return words
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/['’‘`]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .replace(/^the /, "");
}

/**
 * His words for a place, taken apart (wire.ts's saidPlace): the name and what follows it, read as where it is
 * ("Lantern Noodle Bar, Sample Street" is the name "Lantern Noodle Bar" on "Sample Street"), plain.
 */
export function wordsOf(words: string): { name: string; near: string[] } {
  const { name, area } = saidPlace(words);
  return { name: plain(name), near: (area ?? "").split(",").map(plain).filter((part) => part !== "") };
}

/** Whether every word of `near` is a word of `text` (plain): "sample st" is in "shop 1 5 17 sample st". */
export function holds(text: string | null, near: string): boolean {
  if (text === null) return false;
  const have = ` ${plain(text)} `;
  return near.split(" ").every((word) => have.includes(` ${word} `));
}
