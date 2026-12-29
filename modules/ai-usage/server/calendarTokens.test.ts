// The tokens the Events calendar shows for each calendar day (calendarTokens.ts), from the captain's ask "2.54B tokens, 194
// prompts" with the total the AI usage page counts (usage.ts): over any range the two agree on every token, and differ
// only in where a call falls, on its midnight day there and on its 06:00-to-06:00 calendar day here.

import { describe, expect, it } from "vitest";
import { calendarDayOf, dayKey, setMeta } from "life-archive/sdk/server.ts";
import { writeCrowdT3Usage } from "../fixtures/crowdT3Usage.ts";
import { writeCrowdWarehouse } from "../fixtures/crowdWarehouse.ts";
import { INFINITARY_FILED_KEY, openAiUsage } from "./db.ts";
import { calendarTokens } from "./calendarTokens.ts";
import { usageAnswer } from "./usage.ts";

const END = Date.parse("2026-11-17T09:00:00Z");
const at = (text: string) => Date.parse(`${text}+11:00`);

describe("the calendar's tokens", () => {
  it("add up to the AI usage page's total over a range, T3's, Infinitary's and the warehouse's own, each call once", () => {
    const core = openAiUsage(":memory:");
    writeCrowdWarehouse(core, END);
    writeCrowdT3Usage(core, END);
    // A ledger call T3 has no record of (counted) and one it has (T3's own, not counted again).
    setMeta(core, INFINITARY_FILED_KEY, JSON.stringify({ data: "/made-up/infinitary", filedAt: END }));
    const ledger = core.prepare("INSERT INTO llm_infinitary_usage (at, id, day, task, provider, model, input, cache_read, cache_write, output, cost_usd, folder, repo, t3) VALUES (?, ?, ?, 'firstmate', 'anthropic-claude', 'claude-opus-5-5', ?, ?, 0, ?, NULL, NULL, NULL, ?)");
    ledger.run(END - 3_600_000, 1, dayKey(END - 3_600_000), 10, 900_000, 700, 0);
    ledger.run(END - 7_200_000, 2, dayKey(END - 7_200_000), 10, 900_000, 700, 1);
    const page = usageAnswer(core, { days: 60, today: dayKey(END), now: END });
    const pageTotal = page.days.flatMap((d) => d.providers).reduce((sum, p) => sum + p.tokens.input + p.tokens.cacheRead + p.tokens.cacheWrite + p.tokens.output, 0);
    const calendar = [...calendarTokens(core).values()].reduce((sum, n) => sum + n, 0);
    expect(pageTotal).toBeGreaterThan(100_000_000);
    expect(calendar).toBe(pageTotal);
  });

  it("put each call on the calendar's day, the 6 AM day, and ask only for the days wanted", () => {
    const core = openAiUsage(":memory:");
    const t3 = core.prepare("INSERT INTO llm_t3_usage (at, day, provider, model, session, input, cache_read, cache_write, output, cost_usd, origin, final, imported_at) VALUES (?, ?, 'claude', 'claude-opus-5-5', 'made-up-session', ?, ?, ?, ?, NULL, NULL, 1, 0)");
    const call = (when: string, input: number, cacheRead: number, cacheWrite: number, output: number) => t3.run(at(when), dayKey(at(when)), input, cacheRead, cacheWrite, output);
    call("2026-12-15T05:59:00", 1, 1_000_000, 0, 500);
    call("2026-12-15T06:01:00", 2, 3_000_000, 100, 700);
    call("2026-12-15T23:30:00", 4, 0, 0, 0);
    expect(calendarDayOf(at("2026-12-15T05:59:00"))).toBe("2026-12-14");
    expect(Object.fromEntries(calendarTokens(core))).toEqual({ "2026-12-14": 1_000_501, "2026-12-15": 3_000_806 });
    expect(Object.fromEntries(calendarTokens(core, ["2026-12-15"]))).toEqual({ "2026-12-15": 3_000_806 });
    expect(calendarTokens(core, [])).toEqual(new Map());
  });
});
