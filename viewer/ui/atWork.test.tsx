// @vitest-environment jsdom
// The seam's waiting: a wait shown only once it outlasts an instant (slow.ts's useSlow: nothing for a quick one, from
// the instant on for a slow one, gone at once as it ends, one wait running into another still one), and a control at
// work on what its press asked for (atWork: a Button, a Segmented's segment, a Menu's button), saying so as an
// attribute its look is drawn by and as aria-busy, still pressable, and saying nothing while it is not.

import "./testing/setup.ts";
import "./testing/strict.ts";
import { act, render, renderHook, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { Button } from "./button.tsx";
import { Menu } from "./menu.tsx";
import { Segmented } from "./segmented.tsx";
import { INSTANT_MS, useSlow } from "./slow.ts";

test("a wait is slow only once it outlasts an instant, and no longer from the moment it ends", () => {
  vi.useFakeTimers();
  try {
    const { result, rerender } = renderHook(({ waiting }) => useSlow(waiting), { initialProps: { waiting: false } });
    expect(result.current).toBe(false);
    rerender({ waiting: true });
    act(() => vi.advanceTimersByTime(INSTANT_MS - 1));
    expect(result.current).toBe(false);
    act(() => vi.advanceTimersByTime(1));
    expect(result.current).toBe(true);
    rerender({ waiting: false });
    expect(result.current).toBe(false);
    // A quick wait (answered within the instant) is never slow, even once the instant has passed.
    rerender({ waiting: true });
    act(() => vi.advanceTimersByTime(INSTANT_MS / 2));
    rerender({ waiting: false });
    act(() => vi.advanceTimersByTime(INSTANT_MS * 3));
    expect(result.current).toBe(false);
    // The instant counts afresh for the next wait.
    rerender({ waiting: true });
    act(() => vi.advanceTimersByTime(INSTANT_MS / 2));
    expect(result.current).toBe(false);
    act(() => vi.advanceTimersByTime(INSTANT_MS / 2));
    expect(result.current).toBe(true);
    // One wait running into another (waiting all along) stays slow.
    rerender({ waiting: true });
    act(() => vi.advanceTimersByTime(INSTANT_MS * 3));
    expect(result.current).toBe(true);
  } finally {
    vi.useRealTimers();
  }
});

test("a button at work says so (data-at-work, aria-busy), keeps its words for its width, and can still be pressed", async () => {
  const onPress = vi.fn();
  const { rerender } = render(
    <Button label="Next week" onPress={onPress}>
      <svg />
    </Button>,
  );
  const button = screen.getByRole("button", { name: "Next week" });
  expect(button.hasAttribute("data-at-work")).toBe(false);
  expect(button.hasAttribute("aria-busy")).toBe(false);
  rerender(
    <Button label="Next week" atWork onPress={onPress}>
      <svg />
    </Button>,
  );
  expect(button.hasAttribute("data-at-work")).toBe(true);
  expect(button.getAttribute("aria-busy")).toBe("true");
  // What it shows is kept (hidden by the look, never taken away), so it holds its width.
  expect(button.querySelector("svg")).not.toBeNull();
  await userEvent.setup().click(button);
  expect(onPress).toHaveBeenCalledTimes(1);
  // A page's own aria-busy is the page's while the button is not at work.
  rerender(
    <Button label="Next week" aria-busy={false} onPress={onPress}>
      <svg />
    </Button>,
  );
  expect(button.hasAttribute("data-at-work")).toBe(false);
  expect(button.getAttribute("aria-busy")).toBe("false");
});

test("a segment at work says so, the others not; it stays chosen and named by its words", () => {
  render(
    <Segmented
      label="Day, week or month"
      segments={[
        { key: "day", label: "Day" },
        { key: "week", label: "Week", atWork: true },
        { key: "month", label: "Month" },
      ]}
      chosen="week"
      onChoose={() => {}}
    />,
  );
  const week = screen.getByRole("radio", { name: "Week" });
  expect(week.hasAttribute("data-at-work")).toBe(true);
  expect(week.getAttribute("aria-busy")).toBe("true");
  expect(week.getAttribute("aria-checked")).toBe("true");
  expect(screen.getAllByRole("radio").filter((radio) => radio.hasAttribute("data-at-work"))).toEqual([week]);
});

test("a menu's button at work says so, and still opens its menu", async () => {
  render(<Menu label="Which calls" button={<svg />} atWork groups={[{ ticks: [{ key: "missed", label: "Missed calls" }], ticked: [], onTick: () => {} }]} />);
  const button = screen.getByRole("button", { name: "Which calls" });
  expect(button.hasAttribute("data-at-work")).toBe(true);
  expect(button.getAttribute("aria-busy")).toBe("true");
  await userEvent.setup().click(button);
  expect(screen.getByRole("menuitemcheckbox", { name: "Missed calls" })).toBeTruthy();
});
