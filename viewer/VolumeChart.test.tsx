// @vitest-environment jsdom
// The chart's controls: Count a radio group with one Tab stop whose arrows choose; "Split by" and "Bars by" pick lists
// saying what is chosen as the selects before them did, each pick reported; the readout's bar under the pointer shown
// to the eye alone, while a screen reader hears the total as the filters change it; and axe.

import "./ui/testing/setup.ts";
import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { beforeAll, expect, test, vi } from "vitest";
import { VolumeChart } from "./VolumeChart.tsx";
import type { FilterSpec, Grain, MeasureSpec, VolumeAnswer } from "./wire.ts";
import { pickList } from "./ui/testing/pick.ts";

// The plot is drawn once its box is measured: here, at once, 400 by 140.
beforeAll(() => {
  globalThis.ResizeObserver = class {
    readonly told: ResizeObserverCallback;
    constructor(told: ResizeObserverCallback) {
      this.told = told;
    }
    observe() {
      this.told([{ contentRect: { width: 400, height: 140 } } as ResizeObserverEntry], this as unknown as ResizeObserver);
    }
    unobserve() {}
    disconnect() {}
  };
});

const MEASURES: MeasureSpec[] = [
  { key: "calls", label: "Calls", unit: "count" },
  { key: "minutes", label: "Minutes", unit: "minutes" },
];
const SPLITS = [
  { key: "app", label: "App", kind: "choice" },
  { key: "chat", label: "Chat", kind: "choice" },
] as FilterSpec[];

const answer = (total: number): VolumeAnswer =>
  ({
    grain: "month",
    measure: "calls",
    split: null,
    series: [],
    buckets: [
      { start: Date.UTC(2026, 0, 1), day: "2026-01-01", value: total - 7 },
      { start: Date.UTC(2026, 1, 1), day: "2026-02-01", value: 7 },
    ],
    end: Date.UTC(2026, 2, 1),
    total,
  }) as VolumeAnswer;

function setup({ grain = null, split = null, measure = "calls" }: { grain?: Grain | null; split?: string | null; measure?: string } = {}) {
  const calls = { onMeasure: vi.fn(), onGrain: vi.fn(), onSplit: vi.fn(), onRange: vi.fn() };
  const chart = (volume: VolumeAnswer | null) => (
    <>
      <button type="button">Before</button>
      <VolumeChart volume={volume} measures={MEASURES} measure={measure} grain={grain} noun={["call", "calls"]} splits={SPLITS} split={split} {...calls} />
    </>
  );
  const view = render(chart(answer(120)));
  return { user: userEvent.setup(), ...calls, rerender: (volume: VolumeAnswer | null) => view.rerender(chart(volume)), container: view.container };
}

const said = () => document.querySelector(".chart__said")!;
const readout = () => document.querySelector(".chart__readout")!;
const frames = () => act(() => new Promise((done) => setTimeout(done, 40)));

test("Count: a radio group with one Tab stop, on the measure shown; the arrows choose", async () => {
  const { user, onMeasure } = setup();
  const group = screen.getByRole("radiogroup", { name: "Count" });
  expect(group.getAttribute("data-part")).toBe("segmented");
  expect(screen.getAllByRole("radio").map((radio) => [radio.textContent, radio.getAttribute("aria-checked")])).toEqual([
    ["Calls", "true"],
    ["Minutes", "false"],
  ]);
  await user.tab();
  await user.tab();
  expect(document.activeElement).toBe(screen.getByRole("radio", { name: "Calls" }));
  await user.keyboard("{ArrowRight}");
  expect(onMeasure).toHaveBeenCalledExactlyOnceWith("minutes");
  await user.tab();
  expect(document.activeElement).toBe(pickList("Split by", "Not split"));
});

test("Split by and Bars by say what is chosen as the selects did, and report each pick", async () => {
  const { user, onSplit, onGrain } = setup();
  const split = pickList("Split by", "Not split");
  const bars = pickList("Bars by", "Auto");
  expect(split.querySelector('[data-part="pick-summary"]')!.textContent).toBe("Not split");
  expect(bars.querySelector('[data-part="pick-summary"]')!.textContent).toBe("Auto");
  for (const trigger of [split, bars]) expect(trigger.querySelector('[data-part="pick-label"]')!.hasAttribute("hidden")).toBe(true);
  await user.click(split);
  expect(screen.getByRole("listbox", { name: "Split by" })).not.toBeNull();
  expect(screen.getAllByRole("option").map((option) => option.textContent)).toEqual(["Not split", "Split: App", "Split: Chat"]);
  await user.click(screen.getByRole("option", { name: "Split: Chat" }));
  expect(onSplit).toHaveBeenCalledExactlyOnceWith("chat");
  await frames();
  await user.click(bars);
  expect(screen.getAllByRole("option").map((option) => option.textContent)).toEqual(["Auto", "By day", "By week", "By month", "By year"]);
  await user.click(screen.getByRole("option", { name: "By week" }));
  expect(onGrain).toHaveBeenCalledExactlyOnceWith("week");
});

test("a split and a grain chosen: the buttons say them; Not split and Auto report none", async () => {
  const { user, onSplit, onGrain } = setup({ split: "app", grain: "week" });
  const split = pickList("Split by", "Split: App");
  const bars = pickList("Bars by", "By week");
  expect(split.querySelector('[data-part="pick-summary"]')!.textContent).toBe("Split: App");
  await user.click(split);
  await user.click(screen.getByRole("option", { name: "Not split" }));
  expect(onSplit).toHaveBeenCalledExactlyOnceWith(null);
  await frames();
  await user.click(bars);
  await user.click(screen.getByRole("option", { name: "Auto" }));
  expect(onGrain).toHaveBeenCalledExactlyOnceWith(null);
});

test("the bar under the pointer is the eye's alone; a screen reader hears the total, as it changes", async () => {
  const { rerender } = setup();
  expect(said().getAttribute("aria-live")).toBe("polite");
  expect(said().textContent).toBe("120 calls");
  expect(readout().getAttribute("aria-hidden")).toBe("true");
  expect(readout().hasAttribute("aria-live")).toBe(false);
  expect(readout().textContent).toBe("120 calls by month");
  fireEvent.pointerMove(document.querySelector(".chart__touch")!, { clientX: 10 });
  expect(readout().textContent).toContain("113 calls");
  expect(said().textContent).toBe("120 calls");
  rerender(answer(80));
  expect(said().textContent).toBe("80 calls");
  rerender(null);
  expect(said().textContent).toBe("");
  expect(readout().textContent).toBe("Loading…");
});

test("a range with no rows says so in the many form of the rows' noun, as the table under it does", () => {
  const { rerender } = setup();
  rerender({ ...answer(0), buckets: [], total: 0 } as VolumeAnswer);
  expect(document.querySelector(".chart__empty")!.textContent).toBe("No calls here");
});

test("axe finds nothing wrong, closed or a list open", async () => {
  const { user, container } = setup();
  const check = async () => (await axe.run(container, { rules: { "color-contrast": { enabled: false } } })).violations.map((v) => v.id);
  expect(await check()).toEqual([]);
  await user.click(pickList("Bars by", "Auto"));
  expect(await check()).toEqual([]);
});
