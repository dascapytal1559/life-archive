// The AI usage page's words and numbers (usageFormat.ts), written as T3 Code's Usage page writes them.

import { describe, expect, it } from "vitest";
import { agoText, chartTitle, dollarsText, limitProviderName, providerName, providerRank, shareText, TOKEN_KINDS, tokensOf, tokensText, untilText } from "./usageFormat.ts";

describe("the AI usage page's figures", () => {
  it("writes tokens with three figures, as T3 does", () => {
    expect([950, 12_340, 335_500_000, 5_920_000_000, 11_549_600_000, 1_000_000, 1_500_000_000].map(tokensText)).toEqual(["950", "12.3K", "336M", "5.92B", "11.5B", "1M", "1.50B"]);
  });

  it("moves up a unit when a count rounds to a thousand of its own, at every boundary", () => {
    expect([999.4, 999.5, 999_499, 999_500, 999_960, 99_960, 999_499_999, 999_500_000, 999_950_000_000, 999_500_000_000_000].map(tokensText)).toEqual([
      "999",
      "1K",
      "999K",
      "1M",
      "1M",
      "100K",
      "999M",
      "1B",
      "1T",
      "1000T",
    ]);
  });

  it("writes dollars whole from $100 up, with cents below, and none as a dash", () => {
    expect([4542.47, 93.21, 0, null].map(dollarsText)).toEqual(["$4,542", "$93.21", "$0.00", "–"]);
    expect([99.994, 99.996, -99.996].map(dollarsText)).toEqual(["$99.99", "$100", "-$100"]);
  });

  it("writes a share with one decimal, never 0% of something or 100% of less than all", () => {
    expect([shareText(1, 3), shareText(1, 200), shareText(0, 5), shareText(3, 0)]).toEqual(["33.3%", "0.5%", "0.0%", "0%"]);
    expect([shareText(1, 10_000), shareText(9_999.9, 10_000), shareText(58, 59, 0)]).toEqual(["<0.1%", ">99.9%", "98%"]);
  });

  it("names the chart by what it counts and its period", () => {
    expect([chartTitle("tokens", 30), chartTitle("cost", 180), chartTitle("tokens", 12)]).toEqual(["Daily processed tokens over 30 days", "Daily cost over 6 months", "Daily processed tokens over 12 days"]);
  });

  it("says how long until a reset and how long since a reading, as T3's limits do", () => {
    const m = 60_000;
    expect([untilText(0), untilText(12 * m), untilText(223 * m), untilText((5 * 24 + 16) * 60 * m + 5 * m)]).toEqual(["now", "12m", "3h 43m", "5d 16h"]);
    expect([agoText(30_000), agoText(2 * m), agoText(16 * 60 * m), agoText(5 * 24 * 60 * m)]).toEqual(["just now", "2m ago", "16h ago", "5d ago"]);
  });

  it("names the providers as T3 does, but Antigravity as Gemini, in T3's order, and lists the kinds of tokens in its order", () => {
    expect(["claude", "grok", "antigravity", "grok-bot", "other-tool"].map(providerName)).toEqual(["Claude Code", "Grok Build", "Gemini", "Grok Bot", "other-tool"]);
    expect(["claudeAgent", "codex", "grok", "antigravity"].map(limitProviderName)).toEqual(["Claude", "Codex", "Grok", "Gemini"]);
    expect(["other-tool", "grok", "claude", "codex"].sort((a, b) => providerRank(a) - providerRank(b))).toEqual(["codex", "claude", "grok", "other-tool"]);
    expect(TOKEN_KINDS.map((k) => k.key)).toEqual(["cacheRead", "cacheWrite", "input", "output"]);
    expect(tokensOf({ input: 1, cacheRead: 2, cacheWrite: 3, output: 4 })).toBe(10);
  });
});
