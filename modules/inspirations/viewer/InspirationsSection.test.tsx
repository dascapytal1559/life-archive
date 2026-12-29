// The counts above an Inspirations tab (InspirationsSection.tsx): the console's five blocks, and beside them one line
// of the same counts, which a phone shows in their place (inspirations.css), so the collection starts in its first
// screen; the line says one of a thing as one.

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { InspirationTagsAnswer } from "../wire.ts";
import { countsLine, InspirationsBlocks } from "./InspirationsSection.tsx";

const tag = (name: string): InspirationTagsAnswer["tags"][number] => ({ name }) as InspirationTagsAnswer["tags"][number];
const answer = (over: Partial<InspirationTagsAnswer>): InspirationTagsAnswer => ({ tags: [], aiTags: [], platforms: [], untagged: 0, total: 0, hidden: 0, ...over });

describe("the counts above an Inspirations tab", () => {
  it("say the five counts in one line, the tagged worked out from the untagged", () => {
    const tags = answer({ total: 1060, untagged: 54, hidden: 1, tags: ["a", "b", "c", "d", "e", "f"].map(tag) });
    expect(countsLine(tags)).toBe("1,060 inspirations · 1,006 tagged · 54 untagged · 1 hidden · 6 tags of yours");
  });

  it("say one inspiration and one tag as one", () => {
    expect(countsLine(answer({ total: 1, untagged: 1, tags: [tag("a")] }))).toBe("1 inspiration · 0 tagged · 1 untagged · 0 hidden · 1 tag of yours");
  });

  it("draw the blocks and the line side by side, each in a part of its own for the stylesheet to show one of", () => {
    const html = renderToStaticMarkup(createElement(InspirationsBlocks, { tags: answer({ total: 60, untagged: 54, hidden: 1, tags: [tag("a")] }) }));
    expect(html).toMatch(/<div class="insp__kpis"><div class="kpis" role="list" aria-label="Inspirations">/);
    expect(html).toContain('<p class="insp__counts">60 inspirations · 6 tagged · 54 untagged · 1 hidden · 1 tag of yours</p>');
  });
});
