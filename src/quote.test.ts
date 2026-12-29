// The SDK's quote finder (quote.ts): a model's quote of his writing kept only as his text has it.

import { describe, expect, it } from "vitest";
import { QUOTE_SPAN_MOST, quoteIn } from "./quote.ts";

describe("a quote of his words", () => {
  it("keeps the model's quote only as his journal has it, word for word", () => {
    const journal = "Up early.\n\nThen   lunch, a made-up noodle soup — with cabbage.\nA “good” day.";
    expect(quoteIn(journal, "Then lunch, a made-up noodle soup - with cabbage.")).toBe("Then   lunch, a made-up noodle soup — with cabbage.");
    expect(quoteIn(journal, 'A "good" day.')).toBe("A “good” day.");
    expect(quoteIn(journal, "Then lunch, a made-up ramen soup.")).toBeNull();
    expect(quoteIn(journal, "lunch")).toBeNull();
  });

  it("keeps his words when the model's quote leaves sentences out: the journal's own text from its first piece to its last", () => {
    const journal = "Lunch was a made-up noodle soup.\nThen a walk by the river, slow.\nThe soup had  too much white pepper — really.\nBed early.";
    expect(quoteIn(journal, "Lunch was a made-up noodle soup. ... The soup had too much white pepper - really.")).toBe("Lunch was a made-up noodle soup.\nThen a walk by the river, slow.\nThe soup had  too much white pepper — really.");
    expect(quoteIn(journal, "Lunch was a made-up noodle soup…The soup had too much white pepper")).toBe("Lunch was a made-up noodle soup.\nThen a walk by the river, slow.\nThe soup had  too much white pepper");
    // Each piece must be his, in his order, and long enough to be his.
    expect(quoteIn(journal, "The soup had too much white pepper ... Lunch was a made-up noodle soup.")).toBeNull();
    expect(quoteIn(journal, "Lunch was a made-up noodle soup. ... It was a made-up ramen.")).toBeNull();
    expect(quoteIn(journal, "Lunch was a made-up noodle soup. ... Bed")).toBeNull();
    // A quote whose journal says "..." itself is found whole.
    expect(quoteIn("He had the made-up salmon... with peas.", "He had the made-up salmon... with peas.")).toBe("He had the made-up salmon... with peas.");
    // Pieces far apart: each kept as the journal has it, joined by " … ", never the journal between.
    const far = `Lunch was a made-up noodle soup. ${"A walk. ".repeat(QUOTE_SPAN_MOST / 8)}Dinner was made-up fish.`;
    expect(quoteIn(far, "Lunch was a made-up noodle soup. ... Dinner was made-up fish.")).toBe("Lunch was a made-up noodle soup. … Dinner was made-up fish.");
  });
});
