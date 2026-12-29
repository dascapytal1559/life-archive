// The AI usage page's breakdowns and chart maths (usageBreakdowns.ts) as T3 Code's: its scale's steps, its stacking
// order, its bars' widths and dates, and which card mirrors the chart and how.

import { describe, expect, it } from "vitest";
import type { UsageAnswer } from "../wire.ts";
import { axisLabelIndices, barBands, barWidth, breakdowns, buildBars, chartScale, chartSeries, columnsOf, memberColour, stackOrder, workColour, type ChartSeries } from "./usageBreakdowns.ts";

const series = (keys: string, below = ""): ChartSeries[] => keys.split("").map((key) => ({ key, label: key, colour: key, below: below.includes(key) }));

describe("the chart's maths, T3's", () => {
  it("scales in four steps of 1, 2 or 5 times a power of ten, two each side of a mirrored chart's line", () => {
    const cols = (...totals: number[]) => totals.map((t) => ({ values: [t], total: t }));
    expect(chartScale(cols(3_900_000_000), series("a"), 1)).toEqual({ max: 4_000_000_000, ticks: [0, 1e9, 2e9, 3e9, 4e9], mirrored: false });
    expect(chartScale(cols(0.5), series("a"), 0.01).ticks).toEqual([0, 0.2, 0.4, 0.6]);
    expect(chartScale(cols(0.03), series("a"), 0.01).ticks).toEqual([0, 0.01, 0.02, 0.03]);
    expect(chartScale(cols(0), series("a"), 1)).toEqual({ max: 0, ticks: [0], mirrored: false });
    const mirrored = chartScale([{ values: [70, 30], total: 100 }], series("ab", "b"), 1);
    expect(mirrored).toEqual({ max: 100, ticks: [0, 50, 100], mirrored: true });
  });

  it("stacks the largest part over the range on top, one order for every bar", () => {
    const columns = columnsOf(["d1", "d2"], series("abc"), (day, key) => ({ a: 1, b: 5, c: 3 })[key]! * (day === "d1" ? 1 : 2));
    expect(stackOrder(columns, 3)).toEqual([1, 2, 0]);
    const [bar] = buildBars(["d1"], [columns[0]!], series("abc"), 9);
    expect(bar!.background).toBe("linear-gradient(to top, a 0.000% 11.111%, c 11.111% 44.444%, b 44.444% 100.000%)");
  });

  it("mirrors: the upper parts rise from the line and the lower hang from it, each side's largest outermost, and the line marked", () => {
    const columns = [{ values: [6, 2, 4], total: 12 }];
    const [bar] = buildBars(["d1"], columns, series("abc", "c"), 8);
    // 8 above the line and 4 below: the line two thirds down the bar.
    expect(bar!.centre).toBeCloseTo((8 / 12) * 100);
    expect(bar!.background.startsWith("linear-gradient(to bottom, a ")).toBe(true);
    expect(bar!.background.indexOf(" b ")).toBeLessThan(bar!.background.indexOf(" c "));
  });

  it("leaves a fifth of each day between bars, none past 64 of 960, and dates at most five days counted back from the last", () => {
    expect(barWidth(30)).toBeCloseTo(80);
    expect(barWidth(7)).toBeCloseTo((64 / (960 / 7)) * 100);
    expect(barWidth(365)).toBe(100);
    expect(axisLabelIndices(30)).toEqual([5, 13, 21, 29]);
    expect(axisLabelIndices(7)).toEqual([0, 2, 4, 6]);
    expect(axisLabelIndices(0)).toEqual([]);
  });
});

describe("T3's cards over the archive's answer", () => {
  const day = (devices: UsageAnswer["days"][number]["devices"], processes: UsageAnswer["days"][number]["processes"], work: UsageAnswer["days"][number]["work"] = {}, members: UsageAnswer["days"][number]["members"] = {}): UsageAnswer["days"][number] => ({
    day: "2026-11-07",
    providers: [{ provider: "claude", source: "t3", tokens: { input: 1, cacheRead: 6, cacheWrite: 2, output: 1 }, costUsd: 1 }],
    apps: {},
    devices,
    processes,
    computers: {},
    work,
    members,
  });
  const answer = (d: UsageAnswer["days"][number], workGroups: UsageAnswer["workGroups"] = []): UsageAnswer => ({
    from: d.day,
    to: d.day,
    days: [d],
    providers: [{ provider: "claude", tokens: d.providers[0]!.tokens, costUsd: 1, sessions: 1, t3Days: 1, archiveDays: 0 }],
    limits: [],
    workGroups,
    annotations: [],
    spread: null,
    computers: [],
    estimated: null,
    t3: { importedAt: null, records: 1, firstDay: d.day, lastDay: d.day },
    infinitaryFiledAt: null,
  });
  const mirroredBy = (kind: string, a: UsageAnswer, opened: string[] = []) => {
    const model = breakdowns(a, "tokens").find((m) => m.kind === kind)!;
    return chartSeries(model, new Set(opened)).map((s) => `${s.key}${s.below ? "↓" : ""}`);
  };

  it("are provider, app, kind of work, device, process and direction on Tokens, direction left out on Cost", () => {
    const a = answer(day({}, {}));
    expect(breakdowns(a, "tokens").map((m) => m.title)).toEqual(["Tokens by provider", "Tokens by app", "Tokens by kind of work", "Tokens by device", "Tokens by process", "Tokens by direction"]);
    expect(breakdowns(a, "cost").map((m) => m.title)).toEqual(["Cost by provider", "Cost by app", "Cost by kind of work", "Cost by device", "Cost by process"]);
    expect(breakdowns(a, "tokens").map((m) => m.name)).toEqual(["Provider", "App", "Kind of work", "Device", "Process", "Direction"]);
  });

  // The owner's answers of 29 December 2026: "Add a Ran on card", and Gemini's price marked as an estimate.
  it("add the computers the calls ran on once one is named, and say on cost alone how much is estimated", () => {
    const d = { ...day({}, {}), computers: { "iMac": { tokens: 7, costUsd: 0.2 }, "Mac mini": { tokens: 3, costUsd: 0.8 }, "": { tokens: 1, costUsd: 0 } } };
    const a = { ...answer(d), computers: ["iMac", "Mac mini", ""], estimated: { tokens: 2, costUsd: 12.5 } };
    const box = (metric: "tokens" | "cost", kind: string) => breakdowns(a, metric).find((m) => m.kind === kind)!;
    expect(box("tokens", "computer").title).toBe("Tokens by the computer it ran on");
    expect(box("tokens", "computer").groups.map((g) => [g.label, g.colour])).toEqual([
      ["iMac", "var(--au-machine-2)"],
      ["Mac mini", "var(--au-machine-1)"],
      ["Not recorded", "var(--au-work-other)"],
    ]);
    expect(box("cost", "computer").groups.map((g) => g.label)).toEqual(["Mac mini", "iMac", "Not recorded"]);
    expect(box("cost", "provider").note).toBe("Includes $12.50 for Gemini in Infinitary, estimated at T3 Code's list price");
    expect(box("tokens", "provider").note).toBeUndefined();
  });

  it("list the kinds of work largest first, Other among them, each in its own colour or the palette's for its place", () => {
    const groups = [{ name: "Tooling", colour: null, members: [] }, { name: "Upkeep", colour: "#1b4ed8", members: [] }, { name: "Writing", colour: null, members: [] }];
    const a = answer(day({}, {}, { Writing: { tokens: 2, costUsd: 0.5 }, "": { tokens: 5, costUsd: 0.1 }, Tooling: { tokens: 3, costUsd: 0.4 } }), groups);
    const work = (metric: "tokens" | "cost") => breakdowns(a, metric).find((m) => m.kind === "work")!;
    expect(work("tokens").groups.map((g) => [g.label, g.colour])).toEqual([
      ["Other", "var(--au-work-other)"],
      ["Tooling", "var(--au-work-1)"],
      ["Writing", "var(--au-work-3)"],
    ]);
    expect(work("cost").groups.map((g) => g.label)).toEqual(["Writing", "Tooling", "Other"]);
    expect(work("tokens").valueAt("2026-11-07", "Tooling")).toBe(3);
    expect(workColour(1, "#1b4ed8")).toBe("oklch(from #1b4ed8 min(0.9, calc(l + var(--au-lift))) c h)");
    expect(workColour(7, null)).toBe("var(--au-work-2)");
    expect(mirroredBy("work", a)).toEqual(["", "Tooling", "Writing"]);
    expect(mirroredBy("work", answer(day({}, {}, { Tooling: { tokens: 3, costUsd: 0 }, "": { tokens: 1, costUsd: 0 } }), groups))).toEqual(["Tooling", "↓"]);
  });

  it("open a kind of work into the members it shows, in its shades by size, the hidden ones a grey part of its bar alone", () => {
    const groups: UsageAnswer["workGroups"] = [
      {
        name: "Tooling",
        colour: null,
        members: [
          { key: "project-lantern", name: "Lantern", colour: null, hidden: false },
          { key: "project-harbor", name: "Harbor", colour: "#2f9e8f", hidden: false },
          { key: "project-beacon", name: "Beacon", colour: null, hidden: false },
          { key: "folder:~/work/scripts", name: "scripts", colour: null, hidden: true },
        ],
      },
      { name: "Upkeep", colour: "#1b4ed8", members: [{ key: "project-dock", name: "Dock", colour: null, hidden: false }] },
      { name: "Writing", colour: null, members: [{ key: "project-essays", name: "Essays", colour: null, hidden: true }] },
    ];
    const a = answer(
      day({}, {}, { Tooling: { tokens: 10, costUsd: 1 }, Upkeep: { tokens: 4, costUsd: 0.4 }, Writing: { tokens: 2, costUsd: 0.2 } }, {
        Tooling: { "project-lantern": { tokens: 2, costUsd: 0.2 }, "project-harbor": { tokens: 3, costUsd: 0.3 }, "project-beacon": { tokens: 4, costUsd: 0.4 }, "folder:~/work/scripts": { tokens: 1, costUsd: 0.1 } },
        Upkeep: { "project-dock": { tokens: 4, costUsd: 0.4 } },
        Writing: { "project-essays": { tokens: 2, costUsd: 0.2 } },
      }),
      groups,
    );
    const work = breakdowns(a, "tokens").find((m) => m.kind === "work")!;
    const tooling = work.groups.find((g) => g.key === "Tooling")!;
    expect(tooling.children.map((c) => [c.label, c.tokens, c.colour])).toEqual([
      ["Beacon", 4, "var(--au-work-1-m1)"],
      ["Harbor", 3, "oklch(from #2f9e8f min(0.9, calc(l + var(--au-lift))) c h)"],
      ["Lantern", 2, "var(--au-work-1-m3)"],
    ]);
    expect(tooling.remainder).toEqual({ tokens: 1, costUsd: 0.1 });
    expect(work.valueAt("2026-11-07", tooling.children[0]!.key)).toBe(4);
    // Every member hidden: it opens into nothing and stays one row.
    expect(work.groups.find((g) => g.key === "Writing")!.children).toEqual([]);
    // A group's own colour gives its members T3's shades of it.
    expect(work.groups.find((g) => g.key === "Upkeep")!.children[0]!.colour).toBe(
      "oklch(from #1b4ed8 min(0.9, calc(clamp(0.2, calc(l - 0.08), 0.9) + var(--au-lift))) calc(c * 1.15) calc(h - 13))",
    );
    expect(memberColour(0, null, 4, null)).toBe("var(--au-work-1-m2)");
    // Opened, the bar is the shown members, then the hidden ones in Other's grey, adding up to the group; the chart, the shown alone.
    const bar = barBands(work, new Set(["Tooling"]));
    expect(bar.map((b) => [b.label, b.tokens])).toEqual([["Beacon", 4], ["Harbor", 3], ["Lantern", 2], ["Hidden members", 1], ["Upkeep", 4], ["Writing", 2]]);
    expect(bar[3]!.colour).toBe("var(--au-work-other)");
    expect(chartSeries(work, new Set(["Tooling"])).map((s) => s.label)).toEqual(["Beacon", "Harbor", "Lantern", "Upkeep", "Writing"]);
  });

  it("mirror as T3's do: the smaller device under the line, the processes under Direct, what comes out under what goes in", () => {
    const a = answer(day({ computerDirect: { tokens: 7, costUsd: 0.7 }, phoneOrchestrated: { tokens: 3, costUsd: 0.3 } }, { other: { tokens: 8, costUsd: 0.8 }, journal: { tokens: 2, costUsd: 0.2 } }));
    expect(mirroredBy("device", a)).toEqual(["computer", "phone↓"]);
    expect(mirroredBy("device", a, ["phone"])).toEqual(["computer", "phoneOrchestrated↓"]);
    expect(mirroredBy("process", a)).toEqual(["other", "journal↓"]);
    expect(mirroredBy("type", a)).toEqual(["in", "output↓"]);
    expect(mirroredBy("type", a, ["in"])).toEqual(["cacheRead", "cacheWrite", "input", "output↓"]);
    const one = answer(day({ computerDirect: { tokens: 10, costUsd: 1 } }, { other: { tokens: 10, costUsd: 1 } }));
    expect(mirroredBy("device", one)).toEqual(["computer"]);
    expect(mirroredBy("process", one)).toEqual(["other"]);
  });
});
