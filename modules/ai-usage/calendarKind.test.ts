// The AI usage kind's shared half (calendarKind.ts): a day's AI usage said as the tokens the AI processed, or as the
// prompts he sent it on a day with no tokens counted ("6 prompts", the captain's own words for it), never the sessions; a session a card titled by its project, its
// prompts and replies left out; its table asked for its sessions alone, whatever the chips' menus tick.

import { describe, expect, it } from "vitest";
import type { DayRow, Row } from "life-archive/sdk/calendar.ts";
import { AGENTS, agentsText, agentsTitle, agentUsageOf, compactTokens, llmEvents } from "./calendarKind.ts";
import { AI_USAGE_ICON } from "./icons.ts";

/** His AI usage on a day, as the module pushes it. */
const agentRow = (tokens: number, prompts: number, clicks = 0): DayRow => ({ module: "ai-usage", kind: "agent_messages", people: [], summary: { tokens, prompts, clicks } });

/** An LLM row, as the LLM table answers one: its time, kind, project, model and length. */
function llm(id: string, kind: "Session" | "Prompt" | "Reply", when: number, seconds: number | null, project = "garden-planner"): Row {
  return { id, at: when, cells: { when, kind, how: "In a terminal", project, model: "claude-opus-5-5", chars: 1200, length: seconds, session: { filter: "session", value: "4", label: project } } };
}

const MONDAY = Date.parse("2026-10-26T22:00:00+11:00");

describe("the AI usage kind", () => {
  it("says a day's AI usage as its tokens alone, and as its prompts only where no tokens were counted", () => {
    expect(agentsText([agentRow(2_540_000_000, 194, 165)])).toBe("2.54B tokens");
    expect(agentsText([agentRow(634_000_000, 45)])).toBe("634M tokens");
    expect(agentsText([agentRow(1, 1)])).toBe("1 token");
    // A day with no tokens counted (Grok Bot keeps none): the captain asked to "Show their prompts there, such as "6 prompts"".
    expect(agentsText([agentRow(0, 6)])).toBe("6 prompts");
    expect(agentsText([agentRow(0, 1)])).toBe("1 prompt");
    expect(agentsText([agentRow(0, 0, 3)])).toBe("");
    expect(agentsText([])).toBe("");
  });

  it("says a day's AI usage whole in its hover, the card clicks apart from the prompts", () => {
    expect(agentsTitle([agentRow(2_540_000_000, 194, 165)])).toBe(
      "2,540,000,000 tokens (input, cache reads, cache writes and output), 194 prompts you sent, 165 card button clicks (not prompts)",
    );
    expect(agentsTitle([agentRow(0, 1, 1)])).toBe("1 prompt you sent, 1 card button click (not prompts)");
  });

  it("writes tokens in three figures from a thousand on", () => {
    expect(
      [0, 7, 999, 1_000, 9_999, 12_345, 99_960, 999_600, 1_000_000, 76_100_000, 634_000_000, 999_999_999, 2_540_000_000, 15_700_000_000, 3_000_000_000_000].map(compactTokens),
    ).toEqual(["0", "7", "999", "1.00K", "10.0K", "12.3K", "100K", "1.00M", "1.00M", "76.1M", "634M", "1.00B", "2.54B", "15.7B", "3.00T"]);
  });

  it("sums tokens alone for the chip, a month's day and the year, reading the prompts only inside a day's words", () => {
    const rows = [agentRow(2_540_000_000, 194, 165), agentRow(634_000_000, 45)];
    expect(agentUsageOf(rows)).toEqual({ tokens: 3_174_000_000, prompts: 239, clicks: 165 });
    expect(AGENTS.total!.of(rows)).toBe(3_174_000_000);
    expect(AGENTS.total!.of([agentRow(0, 6)])).toBe(0);
    expect(AGENTS.total!.format!(3_174_000_000)).toBe("3.17B");
    expect(AGENTS.total).toMatchObject({ label: "AI tokens", one: "token", many: "tokens" });
    expect(AGENTS.say!([agentRow(2_540_000_000, 194, 165)], {})).toEqual({ aiUsage: { tokens: 2_540_000_000, prompts: 194, clicks: 165, text: "2.54B tokens" } });
  });

  it("makes an agent session a card, titled by its project, and leaves its prompts and replies out", () => {
    const rows = [llm("1", "Session", MONDAY, 7200), llm("2", "Prompt", MONDAY + 60_000, null), llm("3", "Reply", MONDAY + 120_000, null), llm("4", "Session", MONDAY + 36_000_000, null, "")];
    const cards = llmEvents(rows);
    expect(cards.map((card) => [card.key, card.title, card.detail])).toEqual([
      ["llm:1", "garden-planner", "claude-opus-5-5 · In a terminal"],
      ["llm:4", "Agent session", "claude-opus-5-5 · In a terminal"],
    ]);
    expect(cards[0].until - cards[0].at).toBe(7_200_000);
    expect(cards[0].people).toEqual([]);
  });

  it("asks its table for the sessions alone, whatever is ticked, and draws none of them: a summary a day, 4th among the kinds", () => {
    expect(AGENTS.cards!.choices!(new Set(["unknown", "missed"]))).toEqual({ kind: ["llm_session"] });
    expect(AGENTS.cards!.choices!(new Set())).toEqual({ kind: ["llm_session"] });
    expect(AGENTS.cards!.shown).toBe("none");
    expect(AGENTS).toMatchObject({ kind: "llm", label: "AI usage", icon: AI_USAGE_ICON, order: 4, total: { label: "AI tokens" } });
    // Its words at the agents' door: what calendar_day says of a day, a session as the day's rows list it, what it adds.
    expect({ says: AGENTS.says, listedAs: AGENTS.listedAs, adds: AGENTS.adds }).toEqual({
      says: "the owner's AI usage: the tokens the AI processed (input, cache reads, cache writes and output), the prompts he sent it (his messages to agents, never their replies) and the buttons he pressed on Infinitary's cards (not prompts)",
      listedAs: "agent session",
      adds: "conversations with agents",
    });
  });
});
