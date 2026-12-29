// What an inspiration's place on the map is made of: its words, in parts, each weighted. Each part is embedded on its
// own and the item's vector is their weighted sum (cluster.ts's blend), so his caption counts for most however long the
// post's own words run:
//
//   caption      his own words for it                                0.45
//   description  the AI's: what it shows, its mood, colour, feel,    0.25
//                and its sound as a fetch heard and named it
//   post         its title and its own words (a post's text)         0.20
//   tags         his tags, then the AI's                             0.10
//
// A part with nothing in it is left out and the rest share its weight. The basis is a hash of the model and every part
// as embedded: when it is not what an item's vector was made from, the vector is made again.

import { createHash } from "node:crypto";

/** Each part's weight. */
export const PART_WEIGHTS = { caption: 0.45, description: 0.25, post: 0.2, tags: 0.1 } as const;
export type PartKind = keyof typeof PART_WEIGHTS;

/** The longest part embedded, in characters: a post's text beyond it adds little and slows the model. */
const MAX_PART = 1500;

/** The words of one item, as the map reads them (his items from the store, the made-up ones from their fixture). */
export interface ItemWords {
  caption: string;
  title: string | null;
  postText: string | null;
  description: string | null;
  tags: readonly string[];
  aiTags: readonly string[];
  /** Its sound as an agent's fetch found it: its name (the page's, or the track its words name) and what it is like, heard on this Mac. */
  sound?: { readonly name: string | null; readonly heard: string | null } | null;
}

/** An item's sound as the map reads it, a sentence of its description: "Its sound, Slow Clouds: a solo music box, slow and calm." */
export function soundWords(sound: ItemWords["sound"]): string {
  const name = sound?.name && !namesNothing(sound.name) ? sound.name.trim() : null;
  const heard = sound?.heard?.trim() || null;
  if (!heard && !name) return "";
  const named = name ? `Its sound, ${name}` : "Its sound";
  return heard ? `${named}: ${heard}` : `${named}.`;
}

/** "Original audio", as Instagram names a sound that is not a song (with its poster before it, or not), says nothing of it. */
const namesNothing = (name: string): boolean => /^(.*·\s*)?original (audio|sound)$/i.test(name.trim());

/** A fetched item's sound name: the page's own, unless it names nothing and a track was read off the video or its words. */
export function soundName(page: string | null, track: string | null): string | null {
  return (page && !namesNothing(page) ? page : (track ?? page)) ?? null;
}

export interface ItemPart {
  kind: PartKind;
  text: string;
  weight: number;
}

const clip = (text: string): string => (text.length > MAX_PART ? `${text.slice(0, MAX_PART - 1).trimEnd()}…` : text);

/** An import's stand-in title says nothing of the post ("Instagram save <its code>"), so it is left out. */
export const PLACEHOLDER_TITLE = /^(instagram|tiktok|x|youtube|facebook) (save|post|reel|video|tweet)\b/i;

/**
 * A bulk import's stand-in for a post's words ("Instagram reel saved by …; bulk import, title, author and caption not
 * yet filled"): the same line on hundreds of items, which would pull them all together, so it counts as none.
 */
export const PLACEHOLDER_TEXT = /\bbulk import\b.*\bnot yet filled\b/i;

/** A post's own words, or null for none or an import's stand-in. */
export const postWords = (text: string | null): string | null => (text?.trim() && !PLACEHOLDER_TEXT.test(text) ? text : null);

/** The parts of `words` worth embedding, their weights summing to 1. */
export function itemParts(words: ItemWords): ItemPart[] {
  const title = words.title && !PLACEHOLDER_TITLE.test(words.title.trim()) ? words.title.trim() : "";
  const post = [title, words.postText?.trim() ?? ""].filter(Boolean);
  const tags = [...new Set([...words.tags, ...words.aiTags])].map((tag) => tag.replace(/-/g, " "));
  const parts: Array<{ kind: PartKind; text: string }> = [
    { kind: "caption", text: words.caption.trim() },
    { kind: "description", text: [words.description?.trim() ?? "", soundWords(words.sound)].filter(Boolean).join("\n\n") },
    { kind: "post", text: post.join(". ") },
    { kind: "tags", text: tags.length > 0 ? `About: ${tags.join(", ")}` : "" },
  ];
  const kept = parts.filter((part) => part.text !== "");
  const total = kept.reduce((sum, part) => sum + PART_WEIGHTS[part.kind], 0);
  return kept.map((part) => ({ kind: part.kind, text: clip(part.text), weight: PART_WEIGHTS[part.kind] / total }));
}

/** The hash of what a vector of `parts` by `model` is made from. */
export function basisOf(model: string, parts: readonly ItemPart[]): string {
  return createHash("sha256").update(JSON.stringify([model, parts.map((part) => [part.kind, part.weight, part.text])])).digest("hex").slice(0, 32);
}

/** A short name for an item on the map: its title, else the first words of his caption, its post's or its description's. */
export function itemName(words: ItemWords, fallback: string): string {
  const title = words.title && !PLACEHOLDER_TITLE.test(words.title.trim()) ? words.title.trim() : "";
  const first = [title, words.caption, words.postText ?? "", words.description ?? ""].map((text) => text.trim().split("\n")[0]!.trim()).find(Boolean);
  if (!first) return fallback;
  return first.length > 60 ? `${first.slice(0, 59).trimEnd()}…` : first;
}
