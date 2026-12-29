// @vitest-environment jsdom
// The AI usage page's Usage (UsageView.tsx) against a server stood in for: an answer to a range since left never shows, whichever
// order the answers come back in; and the ask is called off as the view leaves the page. The page is drawn under
// React's StrictMode, as it is in the console (sdk/testingDom.ts), so the first ask is made, called off and made again.

import "life-archive/sdk/testingDom.ts";
import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import type { UsageAnswer } from "../wire.ts";
import { UsageView } from "./UsageView.tsx";

/** An answer for `days` days with `input` tokens of Claude Code's, all on one day. */
function answerFor(days: number, input: number): UsageAnswer {
  const tokens = { input, cacheRead: 0, cacheWrite: 0, output: 0 };
  return {
    from: "2026-11-01",
    to: "2026-11-07",
    days: [{ day: "2026-11-07", providers: [{ provider: "claude", source: "t3", tokens, costUsd: days }], apps: {}, devices: {}, processes: {}, computers: {}, work: {}, members: {} }],
    providers: [{ provider: "claude", tokens, costUsd: days, sessions: days, t3Days: 1, archiveDays: 0 }],
    limits: [],
    workGroups: [],
    annotations: [],
    spread: null,
    computers: [],
    estimated: null,
    t3: { importedAt: null, records: 1, firstDay: "2026-11-07", lastDay: "2026-11-07" },
    infinitaryFiledAt: null,
  };
}

/** The server stood in for: each ask waits until the test answers it, by its range. */
function server() {
  const waiting: { days: number; signal: AbortSignal; answer: () => void }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn((url: string, init: RequestInit) => {
      const days = Number(new URL(url, "http://archive.test").searchParams.get("days"));
      return new Promise<Response>((resolve) => {
        waiting.push({ days, signal: init.signal!, answer: () => resolve(new Response(JSON.stringify(answerFor(days, days * 1000)), { status: 200 })) });
      });
    }),
  );
  return {
    asked: () => waiting.map((ask) => ask.days),
    aborted: () => waiting.filter((ask) => ask.signal.aborted).map((ask) => ask.days),
    /** Answers the latest ask for `days`. */
    answer: (days: number) => act(async () => waiting.findLast((ask) => ask.days === days)!.answer()),
  };
}

afterEach(() => vi.unstubAllGlobals());

/** The sessions figure shown: the range's own (answerFor sets it to the range's days). */
const sessions = () => document.querySelector(".usage__sessions")?.textContent?.replace(/ sessions?$/, "");

test("an answer to a range since left never shows, though it comes back last", async () => {
  const asks = server();
  render(<UsageView />);
  await asks.answer(30);
  expect(sessions()).toBe("30");
  const user = userEvent.setup();
  await user.click(screen.getByRole("radio", { name: "7 days" }));
  await user.click(screen.getByRole("radio", { name: "90 days" }));
  expect(asks.asked()).toEqual([30, 30, 7, 90]);
  expect(asks.aborted()).toEqual([30, 30, 7]);
  await asks.answer(90);
  expect(sessions()).toBe("90");
  await asks.answer(7);
  expect(sessions()).toBe("90");
});

test("the ask is called off as the view leaves the page", () => {
  const asks = server();
  const view = render(<UsageView />);
  expect(asks.aborted()).toEqual([30]);
  view.unmount();
  expect(asks.aborted()).toEqual([30, 30]);
});

test("on a new range the old range's figures go at once, the range still there to choose, until its own answer comes", async () => {
  const asks = server();
  render(<UsageView />);
  await asks.answer(30);
  expect(sessions()).toBe("30");
  await userEvent.setup().click(screen.getByRole("radio", { name: "7 days" }));
  expect(sessions()).toBeUndefined();
  expect(screen.getByText("Loading…")).toBeTruthy();
  expect(screen.getByRole("radio", { name: "7 days" }).getAttribute("aria-checked")).toBe("true");
  await asks.answer(7);
  expect(sessions()).toBe("7");
});

/** The server answering at once with `days`, each its Claude Code cost and no tokens, and with `limits`. */
function answering(days: UsageAnswer["days"], limits: UsageAnswer["limits"] = []) {
  const base = answerFor(30, 0);
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ ...base, days, limits }), { status: 200 })));
}

const costDay = (day: string, costUsd: number): UsageAnswer["days"][number] => ({ day, providers: [{ provider: "claude", source: "t3", tokens: { input: 0, cacheRead: 0, cacheWrite: 0, output: 0 }, costUsd }], apps: {}, devices: {}, processes: {}, computers: {}, work: {}, members: {} });
/** Each bar's height, percent of the plot (a stacked bar stands on its foot). */
const bars = () => [...document.querySelectorAll<HTMLElement>("[data-chart-layer=current] .usage__bar")].map((bar) => 100 - Number.parseFloat(bar.style.top));
const scale = () => [...document.querySelectorAll(".usage__scale span")].map((tick) => tick.textContent);

test("the day bars stand on a scale reaching the day that cost most, under a dollar too: half of $0.50 is half its height", async () => {
  answering([costDay("2026-11-06", 0.25), costDay("2026-11-07", 0.5)]);
  render(<UsageView />);
  await screen.findByText("Daily processed tokens over 30 days");
  await userEvent.setup().click(screen.getByRole("radio", { name: "Cost" }));
  expect(screen.getByText("Daily cost over 30 days")).toBeTruthy();
  expect(scale()).toEqual(["0", "$0.20", "$0.40", "$0.60"]);
  const [half, whole] = bars();
  expect(half! / whole!).toBeCloseTo(0.5);
  // T3's plot keeps 8 of its 260 clear above the scale's top.
  expect(whole).toBeCloseTo((0.5 / 0.6) * (252 / 260) * 100);
});

test("a range with nothing in it draws no bars and a scale of nothing", async () => {
  answering([{ day: "2026-11-06", providers: [], apps: {}, devices: {}, processes: {}, computers: {}, work: {}, members: {} }, { day: "2026-11-07", providers: [], apps: {}, devices: {}, processes: {}, computers: {}, work: {}, members: {} }]);
  render(<UsageView />);
  await screen.findByText("Daily processed tokens over 30 days");
  expect(bars()).toEqual([0, 0]);
  expect(scale()).toEqual(["0"]);
});

type Day = UsageAnswer["days"][number];

/** An answer of one day of Claude Code's, `tokens` of it, split by T3's labels as said (by kind of work, all Other unless said). */
function labelled(tokens: Day["providers"][number]["tokens"], devices: Day["devices"], processes: Day["processes"], work?: { groups: UsageAnswer["workGroups"]; day: Day["work"]; members?: Day["members"] }): UsageAnswer {
  const base = answerFor(30, 0);
  const all = tokens.input + tokens.cacheRead + tokens.cacheWrite + tokens.output;
  return {
    ...base,
    days: [{ day: "2026-11-07", providers: [{ provider: "claude", source: "t3", tokens, costUsd: 1 }], apps: {}, devices, processes, computers: {}, work: work?.day ?? { "": { tokens: all, costUsd: 1 } }, members: work?.members ?? {} }],
    providers: [{ ...base.providers[0]!, tokens }],
    workGroups: work?.groups ?? [],
  };
}

const rowNames = (card: string) => [...screen.getByRole("region", { name: card }).querySelectorAll(".usage__row-name")].map((n) => n.textContent);
const plotSays = () => document.querySelector(".usage__plot")?.getAttribute("aria-label") ?? "";
const mirrored = () => document.querySelector("[data-chart-layer=current] [data-pour-from]") !== null;

test("the cards are T3's in its order, the app card after the provider's, and a folded one opens in the open one's place, the chart following it", async () => {
  const tokens = { input: 1, cacheRead: 6, cacheWrite: 2, output: 1 };
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(labelled(tokens, { phoneOrchestrated: { tokens: 3, costUsd: 0.3 }, computerDirect: { tokens: 7, costUsd: 0.7 } }, { other: { tokens: 10, costUsd: 1 } })), { status: 200 })));
  render(<UsageView />);
  await screen.findByRole("region", { name: "Tokens by provider" });
  expect([...document.querySelectorAll(".usage__folded")].map((b) => b.getAttribute("aria-label"))).toEqual(["Open Tokens by app", "Open Tokens by kind of work", "Open Tokens by device", "Open Tokens by process", "Open Tokens by direction"]);
  // Each bar has its card's name over it, the open card's too.
  expect([...document.querySelectorAll(".usage__slot")].map((slot) => slot.querySelector(".usage__box-name")?.textContent)).toEqual(["Provider", "App", "Kind of work", "Device", "Process", "Direction"]);
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "Open Tokens by device" }));
  expect(screen.queryByRole("region", { name: "Tokens by provider" })).toBeNull();
  expect(rowNames("Tokens by device")).toEqual(["Computer", "Phone"]);
  // Two devices: the larger above the line, the smaller below.
  expect(mirrored()).toBe(true);
  expect(plotSays()).toContain("Computer 7");
  await user.click(screen.getByRole("button", { name: "Open Tokens by process" }));
  expect(rowNames("Tokens by process")).toEqual(["Direct"]);
  expect(mirrored()).toBe(false);
  await user.click(screen.getByRole("radio", { name: "Cost" }));
  expect(screen.queryByRole("button", { name: "Open Cost by direction" })).toBeNull();
});

test("the kind-of-work card lists the captain's kinds of work and Other, the larger of two above the chart's line", async () => {
  const tokens = { input: 1, cacheRead: 6, cacheWrite: 2, output: 1 };
  const work = { groups: [{ name: "Tooling", colour: null, members: [] }, { name: "Upkeep", colour: null, members: [] }], day: { Tooling: { tokens: 7, costUsd: 0.7 }, "": { tokens: 3, costUsd: 0.3 } } };
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(labelled(tokens, {}, {}, work)), { status: 200 })));
  render(<UsageView />);
  await screen.findByRole("region", { name: "Tokens by provider" });
  await userEvent.setup().click(screen.getByRole("button", { name: "Open Tokens by kind of work" }));
  // Upkeep has no usage (a shared group's is spread over the others), so it has no row.
  expect(rowNames("Tokens by kind of work")).toEqual(["Tooling", "Other"]);
  expect(mirrored()).toBe(true);
  expect(plotSays()).toContain("Tooling 7");
});

test("a row with children opens into them, under its tree, and the chart then draws them in its place", async () => {
  const tokens = { input: 1, cacheRead: 6, cacheWrite: 2, output: 1 };
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(labelled(tokens, { phoneOrchestrated: { tokens: 3, costUsd: 0.3 }, phoneDirect: { tokens: 1, costUsd: 0.1 }, computerDirect: { tokens: 6, costUsd: 0.6 } }, {})), { status: 200 })));
  render(<UsageView />);
  await screen.findByRole("region", { name: "Tokens by provider" });
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "Open Tokens by direction" }));
  expect(rowNames("Tokens by direction")).toEqual(["Input", "Output"]);
  const input = screen.getByRole("button", { name: "Input" });
  expect(input.getAttribute("aria-expanded")).toBe("false");
  await user.click(input);
  expect(input.getAttribute("aria-expanded")).toBe("true");
  expect(rowNames("Tokens by direction")).toEqual(["Input", "Cache read", "Cache write", "Uncached", "Output"]);
  expect(document.querySelectorAll("[data-tree=in]")).toHaveLength(3);
  expect(plotSays()).toContain("Cache read 6");
  await user.click(input);
  expect(rowNames("Tokens by direction")).toEqual(["Input", "Output"]);
  // The device card's phone opens into what was sent by an agent and what was typed there, the larger first.
  await user.click(screen.getByRole("button", { name: "Open Tokens by device" }));
  await user.click(screen.getByRole("button", { name: "Phone" }));
  expect(rowNames("Tokens by device")).toEqual(["Computer", "Phone", "Orchestrated", "Direct"]);
});

test("the figure stands alone on Tokens, with no share of cache reads; Cost says it is an estimate", async () => {
  answering([costDay("2026-11-07", 1)]);
  render(<UsageView />);
  await screen.findByText("Daily processed tokens over 30 days");
  expect(document.querySelector(".usage__figure small")).toBeNull();
  expect(document.querySelector(".usage__total")?.textContent).not.toContain("cache reads");
  await userEvent.setup().click(screen.getByRole("radio", { name: "Cost" }));
  expect(document.querySelector(".usage__figure small")?.textContent).toBe("API estimate");
});

test("where the browser animates, a card opening keeps the old bars under the new ones until they have poured in, or stretched into a mirrored chart", async () => {
  const tokens = { input: 1, cacheRead: 6, cacheWrite: 2, output: 1 };
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(labelled(tokens, { computerDirect: { tokens: 10, costUsd: 1 } }, { other: { tokens: 10, costUsd: 1 } })), { status: 200 })));
  vi.stubGlobal("requestAnimationFrame", () => 0);
  const running: Array<() => void> = [];
  /** Every animation begun so far ends. */
  const finish = () => running.splice(0).forEach((end) => end());
  const animate = vi.fn((_frames: Keyframe[] | PropertyIndexedKeyframes | null, _options?: number | KeyframeAnimationOptions) => {
    const finished = new Promise<void>((resolve) => running.push(resolve));
    return { finished, cancel: () => {} } as unknown as Animation;
  });
  const own = Element.prototype.animate;
  Element.prototype.animate = animate;
  const layers = () => [...document.querySelectorAll<HTMLElement>("[data-chart-layer]")].map((layer) => layer.dataset.chartLayer);
  const played = (what: string) => animate.mock.calls.filter(([frames]) => JSON.stringify(frames).includes(what)).length;
  try {
    render(<UsageView />);
    await screen.findByRole("region", { name: "Tokens by provider" });
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Open Tokens by process" }));
    expect(layers()).toEqual(["outgoing", "current"]);
    expect(played("inset(100% 0 0 0)")).toBe(1);
    await act(async () => finish());
    expect(layers()).toEqual(["current"]);
    // Into a mirrored chart the bars stretch rather than pour: none pours (jsdom lays nothing out, so each stretch,
    // from no height to none, is over at once).
    await user.click(screen.getByRole("button", { name: "Open Tokens by direction" }));
    expect(played("inset(100% 0 0 0)")).toBe(1);
    await act(async () => finish());
    expect(layers()).toEqual(["current"]);
  } finally {
    Element.prototype.animate = own;
  }
});

test("the chart says where its figures come from at its title's right, and hangs T3's notes under their days, switched off and on by a switch after its title", async () => {
  const tokens = { input: 1, cacheRead: 6, cacheWrite: 2, output: 1 };
  const answer = { ...labelled(tokens, {}, {}), annotations: [{ date: "2026-11-07", label: "Made-up launch +", logo: "t3" as const }, { date: "2025-01-01", label: "Made-up old note" }] };
  answer.t3.importedAt = Date.parse("2026-11-07T06:02:00Z");
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(answer), { status: 200 })));
  localStorage.clear();
  render(<UsageView />);
  await screen.findByRole("region", { name: "Tokens by provider" });
  expect(document.querySelector(".usage__chart-head .usage__filed")?.textContent).toMatch(/^T3 Code's records, filed 7 Nov/);
  const notes = () => [...document.querySelectorAll(".usage__note")].map((n) => n.textContent);
  // Only the note on a day the chart has.
  expect(notes()).toEqual(["7 Nov: Made-up launch +T3"]);
  const user = userEvent.setup();
  const toggle = screen.getByRole("button", { name: "Chart annotations" });
  expect(toggle.getAttribute("aria-pressed")).toBe("true");
  // Right after the chart's title (the captain, 4 December 2026).
  expect(toggle.previousElementSibling?.textContent).toBe("Daily processed tokens over 30 days");
  await user.click(toggle);
  expect(notes()).toEqual([]);
  expect(localStorage.getItem("life-archive.ai-usage.notes")).toBe("hidden");
  await user.click(toggle);
  expect(notes()).toHaveLength(1);
  expect(localStorage.getItem("life-archive.ai-usage.notes")).toBeNull();
});

test("a pointer resting on the chart shades its day and notes each part and the total; on a share bar's part, its name, figure and share", async () => {
  const tokens = { input: 1, cacheRead: 6, cacheWrite: 2, output: 1 };
  const work = {
    groups: [
      {
        name: "Tooling",
        colour: null,
        members: [
          { key: "project-lantern", name: "Lantern", colour: null, hidden: false },
          { key: "folder:~/work/scripts", name: "scripts", colour: null, hidden: true },
        ],
      },
    ],
    day: { Tooling: { tokens: 8, costUsd: 0.8 }, "": { tokens: 2, costUsd: 0.2 } },
    members: { Tooling: { "project-lantern": { tokens: 6, costUsd: 0.6 }, "folder:~/work/scripts": { tokens: 2, costUsd: 0.2 } } },
  };
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(labelled(tokens, {}, {}, work)), { status: 200 })));
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(() => ({ left: 0, top: 0, right: 300, bottom: 200, width: 300, height: 200, x: 0, y: 0, toJSON() {} }) as DOMRect);
  render(<UsageView />);
  await screen.findByRole("region", { name: "Tokens by provider" });
  const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 40)));
  const note = () => document.querySelector<HTMLElement>('[data-part="tip"][data-open]');
  const lines = () => [...(note()?.querySelectorAll("p") ?? [])].map((p) => p.textContent);
  const plot = document.querySelector<HTMLElement>(".usage__plot")!;
  const band = document.querySelector<HTMLElement>(".usage__hover-day")!;
  expect(band.hidden).toBe(true);
  // The chart's one day is under the pointer anywhere across it.
  fireEvent.pointerMove(plot, { clientX: 299, clientY: 50, pointerType: "mouse" });
  await settle();
  expect(band.hidden).toBe(false);
  expect(note()?.getAttribute("aria-hidden")).toBe("true");
  expect(lines()).toEqual(["7 Nov", "Claude Code10", "Total10"]);
  fireEvent.pointerLeave(plot, { pointerType: "mouse" });
  await settle();
  expect(band.hidden).toBe(true);
  expect(note()).toBeNull();
  // A tap is not a pointer resting.
  fireEvent.pointerMove(plot, { clientX: 10, clientY: 50, pointerType: "touch" });
  await settle();
  expect(note()).toBeNull();
  // A folded card's part: the card's name is over its bar, so the note does not say it again.
  const user = userEvent.setup();
  const folded = screen.getByRole("button", { name: "Open Tokens by kind of work" });
  await user.hover(folded.querySelector<HTMLElement>('[data-segment="Tooling"]')!);
  await settle();
  expect(lines()).toEqual(["Tooling8 · 80.0%"]);
  await user.unhover(folded);
  await user.click(folded);
  await user.click(screen.getByRole("button", { name: "Tooling" }));
  // Opened, Tooling's hidden members are a part of its bar with no row; the note names them.
  expect(rowNames("Tokens by kind of work")).toEqual(["Tooling", "Lantern", "Other"]);
  await user.hover(document.querySelector<HTMLElement>('.usage__box [data-segment="remainder:Tooling"]')!);
  await settle();
  expect(lines()).toEqual(["Hidden members2 · 20.0%"]);
  // The chart's note lists the parts it draws: the shown member in its group's place.
  fireEvent.pointerMove(plot, { clientX: 100, clientY: 50, pointerType: "mouse" });
  await settle();
  expect(lines()).toEqual(["7 Nov", "Lantern6", "Other2", "Total8"]);
});

test("Limits shows each window's share left, the accounts' together, each account numbered as T3 names them", async () => {
  const now = Date.now();
  const week = (used: number) => ({ start: now - 2 * 86_400_000, end: now + 5 * 86_400_000 + 1_800_000, peak: used, points: [[86_400_000, used]] as Array<[number, number]> });
  const account = (instance: string, email: string, used: number) => ({ provider: "claudeAgent", instance, account: email, lastAt: now - 3 * 3_600_000, windows: [{ window: "seven_day", label: "Weekly", weeks: [week(used)] }] });
  answering([costDay("2026-11-07", 1)], [account("claudeAgent", "riley@example.com", 20), account("claudeSecond", "sam@example.com", 60)]);
  render(<UsageView />);
  await screen.findByText("Daily processed tokens over 30 days");
  await userEvent.setup().click(screen.getByRole("radio", { name: "Limits" }));
  const claude = screen.getByRole("region", { name: "Claude" });
  expect(claude.textContent).toContain("Updated 3h ago");
  expect(claude.querySelector(".usage__limit-now b")?.textContent).toBe("60% left");
  expect([...claude.querySelectorAll(".usage__track-name")].map((n) => n.textContent)).toEqual(["Claude180%", "Claude240%"]);
  expect(claude.querySelector(".usage__track-reset")?.textContent).toBe("↻ 5d 0h");
  expect(screen.queryByRole("radio", { name: "30 days" })).toBeNull();
});
