// The AI usage module's page half (viewer.tsx), as the core's page reads it: its own page, AI usage, the one its
// manifest names for the menu (the captain, 19 November 2026: "AI usage should be its own module as well. Meaning it
// gets its own page"), holding its one view, Usage, at the page's own address; the place Usage had as a tab of Events',
// moved to where it is now; the AI usage kind on the Events calendar, counting a day as its server half's does, with its
// row over the week; and what draws the LLM table's rows' content, "Show the conversation". Where the core places the
// page and reads the old address, with every module on and with this one alone, is the shipped set's tests'
// (shipped/viewer/console/registry.test.ts and aiUsageAlone.test.ts), and the module switched off loads none of it
// (viewer/modules.ts).

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { DayRow } from "life-archive/sdk/calendar.ts";
import { AGENT_SESSIONS_ICON, AI_USAGE_ICON, LLM_TAGS_ICON, PROMPTS_ICON } from "./icons.ts";
import aiUsage from "./module.ts";
import viewer from "./viewer.tsx";

/** The module's manifest's pages in the menu (its package.json's lifeArchive.pages). */
const pages = (JSON.parse(readFileSync(new URL("package.json", import.meta.url), "utf8")) as { lifeArchive: { pages: { key: string; order?: number }[] } }).lifeArchive.pages;

describe("the AI usage module's page half", () => {
  it("has a page of its own, AI usage, the one its manifest names for the menu, after Rituals", () => {
    expect(viewer.aspects.map((aspect) => [aspect.key, aspect.label, aspect.icon])).toEqual([["ai-usage", "AI usage", AI_USAGE_ICON]]);
    expect(pages).toEqual([{ key: "ai-usage", order: 8 }]);
  });

  it("holds its one view, Usage, under that page alone, at the page's own address", () => {
    expect(viewer.views.map(({ key, label, aspects, section, order, fill }) => ({ key, label, aspects, section, order, fill }))).toEqual([
      { key: "ai-usage-usage", label: "Usage", aspects: ["ai-usage"], section: "usage", order: undefined, fill: undefined },
    ]);
  });

  it("counts a day's AI tokens as its server half does, with its row over the week", () => {
    const day: DayRow[] = [{ module: "ai-usage", kind: "agent_messages", people: [], summary: { tokens: 2_540_000_000, prompts: 194, clicks: 165 } }];
    expect(viewer.calendar).toHaveLength(1);
    expect(aiUsage.calendar).toHaveLength(1);
    const [agents] = viewer.calendar!;
    const [served] = aiUsage.calendar!;
    expect([agents!.total!.of(day), served!.total!.of(day)]).toEqual([2_540_000_000, 2_540_000_000]);
    expect([agents!.say!(day, {}), served!.say!(day, {})]).toEqual(Array(2).fill({ aiUsage: { tokens: 2_540_000_000, prompts: 194, clicks: 165, text: "2.54B tokens" } }));
    expect(agents!.weekRow).toMatchObject({ label: "AI usage", title: "Your AI usage each day: the tokens the AI processed, or the prompts you sent on a day with no tokens counted", height: 30 });
  });

  it("gives each table no kind on the calendar draws an icon of its own in Tables", () => {
    expect(viewer.tableIcons).toEqual({ prompts: PROMPTS_ICON, "agent-sessions": AGENT_SESSIONS_ICON, "llm-tags": LLM_TAGS_ICON });
  });

  it("draws what is behind its LLM table's rows, in the drawer's words of before", () => {
    expect(viewer.content?.map(({ kind, label }) => [kind, label])).toEqual([["llm", "Show the conversation"]]);
  });
});
