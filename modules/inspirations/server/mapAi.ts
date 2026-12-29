// What the map asks the archive's AI service (the SDK's AiService: Codex on the owner's ChatGPT plan, where a model is
// named): a description of an item, and names for a set's clusters. Inspirations are metadata, so the model reads them
// freely (docs/features.md's "Inspirations").
//
//   describe   an item's own: what it shows, its mood, colour, motion and feel, from its title, its post's words and
//              its kept picture (shown to the model), never his caption: the description is of the thing, his words
//              are his reaction, and each is embedded on its own (mapText.ts). More words about the thing give the map
//              more to place it by, and a feeling search ("rainy Sunday calm") words to find it by
//   name       every cluster of a set at once, each from its neighbourhood (its members nearest its centre), so the
//              model can tell them apart: a short name and a line or two. Without an AI, a cluster is named by the
//              tags most its own (tagNames)

import { Effect } from "effect";
import { type Ai, UnavailableError } from "life-archive/sdk/server.ts";
import type { DescribeWork } from "./mapStore.ts";
import type { ItemWords } from "./mapText.ts";

const DESCRIPTION = {
  type: "object",
  properties: { description: { type: "string" } },
  required: ["description"],
  additionalProperties: false,
} as const;

export const DESCRIBE_INSTRUCTIONS = `You describe the captain's inspirations: things he keeps (a post, a reel, a video, a page, a photo) for the ideas in them, so they can later be found by a feeling, a weather or a scene as well as by a topic.

Answer with one description of 50 to 90 words, plain and concrete, in this order: what it shows (the subject, the setting, what happens); then its mood and feel; its colours and light; its motion or pace (still, slow, energetic; for a reel or video, how it moves); and the season, weather or time of day it calls up, if any.
- Describe what is there: the picture when one is given, else what its words say. Never invent what cannot be seen or read.
- No hashtags, no platform words ("post", "reel", "Instagram"), no praise ("stunning", "amazing"), and no lists of keywords.
- When almost nothing is known, say the little that is, in one sentence.`;

/** The request the model sees for `work` (its picture, when it has one, is shown with it). */
export function describePrompt(work: DescribeWork): string {
  return [
    `Platform: ${work.platform}; form: ${work.form}`,
    `Title: ${work.title ?? "(not known)"}`,
    `Author: ${work.author ?? "(not known)"}`,
    `Its own words: ${work.postText ?? "(none)"}`,
    work.picture ? "Its picture is attached." : "No picture of it is kept.",
  ].join("\n");
}

/** Whether there is anything to describe `work` from. */
export const describable = (work: DescribeWork): boolean => Boolean(work.picture || work.title || work.postText?.trim());

/** The model's answer to a question, read as JSON of `schema`'s shape by `read`, or why it could not be read. */
const asked = <T>(ai: Ai, question: Parameters<Ai["ask"]>[0], read: (answer: unknown) => T | null): Effect.Effect<T, UnavailableError> =>
  Effect.tryPromise({
    try: () => ai.ask(question),
    catch: (error) => (error instanceof UnavailableError ? error : new UnavailableError((error as Error).message)),
  }).pipe(
    Effect.flatMap((text) => {
      let answer: unknown = null;
      try {
        answer = JSON.parse(text);
      } catch {
        // read below says so
      }
      const value = read(answer);
      return value === null ? Effect.fail(new UnavailableError(`the model's answer could not be read: ${text.slice(0, 200)}`)) : Effect.succeed(value);
    }),
  );

/** The AI's description of `work`, its picture (an absolute path, `picture`) shown with it. */
export const askDescription = (ai: Ai, work: DescribeWork, picture: string | null): Effect.Effect<string, UnavailableError> =>
  asked(ai, { instructions: DESCRIBE_INSTRUCTIONS, prompt: describePrompt(work), schema: DESCRIPTION, ...(picture ? { images: [picture] } : {}) }, (answer) => {
    const text = (answer as { description?: unknown } | null)?.description;
    return typeof text === "string" && text.trim() ? text.trim() : null;
  });

// --- naming clusters

const NAMES = {
  type: "object",
  properties: {
    clusters: {
      type: "array",
      items: {
        type: "object",
        properties: { n: { type: "integer" }, name: { type: "string" }, blurb: { type: "string" } },
        required: ["n", "name", "blurb"],
        additionalProperties: false,
      },
    },
  },
  required: ["clusters"],
  additionalProperties: false,
} as const;

export const NAME_INSTRUCTIONS = `You name the neighbourhoods of the captain's inspirations: things he keeps for the ideas in them, grouped by an embeddings model into clusters of items whose words mean alike. For each cluster you are shown the members nearest its centre: his own words for each (when he wrote any), a description of what it shows and feels like, its own words and its tags.

Answer with every cluster, by its number: a name of two to four words that a person would use for that neighbourhood (a feeling, a scene, a craft or a subject: "slow coastal mornings", "hand-thrown ceramics", "neon night energy"), and a blurb of one or two short sentences saying what holds it together, its mood and what sets it apart from the others.
- Make the names distinct from each other; name what is common to the members, not one of them.
- Lowercase names, no hashtags, no platform words ("instagram", "reels", "posts").`;

export interface Neighbourhood {
  n: number;
  size: number;
  members: ItemWords[];
}

/** The request naming every cluster in `hoods`. */
export function namePrompt(hoods: readonly Neighbourhood[]): string {
  const cut = (text: string | null | undefined, max: number) => {
    const clean = (text ?? "").replace(/\s+/g, " ").trim();
    return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
  };
  return hoods
    .map((hood) => [
      `Cluster ${hood.n} (${hood.size} items); its nearest members:`,
      ...hood.members.map((m) => {
        const bits = [
          m.caption.trim() && `his words: ${cut(m.caption, 200)}`,
          m.description && `shows: ${cut(m.description, 300)}`,
          (m.title || m.postText) && `its words: ${cut([m.title, m.postText].filter(Boolean).join(". "), 160)}`,
          (m.tags.length || m.aiTags.length) && `tags: ${[...new Set([...m.tags, ...m.aiTags])].join(", ")}`,
        ].filter(Boolean);
        return `- ${bits.join(" | ") || "(nothing known)"}`;
      }),
    ].join("\n"))
    .join("\n\n");
}

/** The AI's names for `hoods`, by cluster number; a cluster it left out is named by its tags. */
export const askNames = (ai: Ai, hoods: readonly Neighbourhood[]): Effect.Effect<Map<number, { name: string; blurb: string }>, UnavailableError> =>
  asked(ai, { instructions: NAME_INSTRUCTIONS, prompt: namePrompt(hoods), schema: NAMES }, (answer) => {
    const list = (answer as { clusters?: unknown } | null)?.clusters;
    if (!Array.isArray(list)) return null;
    const named = new Map<number, { name: string; blurb: string }>();
    for (const one of list as Array<{ n?: unknown; name?: unknown; blurb?: unknown }>) {
      if (typeof one.n === "number" && typeof one.name === "string" && one.name.trim()) {
        named.set(one.n, { name: one.name.trim().slice(0, 60), blurb: typeof one.blurb === "string" ? one.blurb.trim().slice(0, 400) : "" });
      }
    }
    return named.size > 0 ? named : null;
  });

/**
 * Names for clusters without an AI: each by the two or three tags most its own (how much more often its members have a
 * tag than every item does, times how many of them have it), its blurb the tags' counts.
 */
export function tagNames(clusters: ReadonlyArray<{ n: number; members: readonly ItemWords[] }>): Map<number, { name: string; blurb: string }> {
  const tagsOf = (m: ItemWords) => new Set([...m.tags, ...m.aiTags]);
  const all = new Map<string, number>();
  let total = 0;
  for (const c of clusters) for (const m of c.members) {
    total++;
    for (const tag of tagsOf(m)) all.set(tag, (all.get(tag) ?? 0) + 1);
  }
  const named = new Map<number, { name: string; blurb: string }>();
  for (const c of clusters) {
    const own = new Map<string, number>();
    for (const m of c.members) for (const tag of tagsOf(m)) own.set(tag, (own.get(tag) ?? 0) + 1);
    const ranked = [...own.entries()]
      .map(([tag, count]) => ({ tag, count, score: count * (count / c.members.length) / ((all.get(tag) ?? 1) / Math.max(1, total)) }))
      .sort((a, b) => b.score - a.score || b.count - a.count || a.tag.localeCompare(b.tag))
      .slice(0, 3);
    named.set(c.n, ranked.length > 0
      ? { name: ranked.map((r) => r.tag.replace(/-/g, " ")).join(" · "), blurb: `Named by their tags: ${ranked.map((r) => `${r.tag} (${r.count} of ${c.members.length})`).join(", ")}.` }
      : { name: `cluster ${c.n + 1}`, blurb: "Its items have no tags to name it by yet." });
  }
  return named;
}
