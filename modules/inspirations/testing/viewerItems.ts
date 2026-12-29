// Made-up inspirations for the page's component tests, in the shapes the module's routes answer (wire.ts): an item in a
// list, an item opened, the tags. Every name and link is invented.

import type { InspirationDetail, InspirationSummary, InspirationTagsAnswer } from "../wire.ts";

/** An item in a list, named `title`, with what `more` sets. */
export const summary = (id: number, title: string, more: Partial<InspirationSummary> = {}): InspirationSummary => ({
  id,
  link: null,
  platform: "web",
  form: "page",
  title,
  author: null,
  description: null,
  caption: "",
  tags: [],
  aiTags: [],
  aiState: "done",
  image: null,
  createdAt: Date.UTC(2026, 9, 1),
  saveCount: 1,
  hidden: false,
  probe: null,
  ...more,
});

/** The same item opened, with what `more` sets. */
export const detail = (item: InspirationSummary, more: Partial<InspirationDetail> = {}): InspirationDetail => ({
  ...item,
  saves: [],
  files: [],
  previewState: "none",
  previewNote: null,
  ai: { state: "done", model: null, at: null, error: null },
  editedAt: null,
  ...more,
});

/** The tags' answer: his vocabulary `mine` (names, each counted once), the AI's `ai`. */
export const tagsAnswer = (mine: string[] = [], ai: string[] = []): InspirationTagsAnswer => ({
  tags: mine.map((name, i) => ({ name, description: "", count: i + 1 })),
  aiTags: ai.map((name) => ({ name, count: 2 })),
  platforms: [],
  untagged: 0,
  total: 2,
  hidden: 0,
});
