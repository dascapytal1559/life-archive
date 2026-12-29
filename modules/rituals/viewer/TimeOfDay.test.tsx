// @vitest-environment jsdom
// A habit's time of day as drawn (TimeOfDay.tsx), on made-up times: each doing a dot of its own, even two at the same
// minute of one day, with no key React has to warn about; and a due-by of 06:00, the ritual day's close, drawn at the
// plot's right edge, where the day ends, not its left, where it begins; and a doing kept past the next 06:00, on a day
// that morning's sleep closed later, drawn inside the plot rather than left off (the captain, 24 December 2026: "not a
// static 6 a.m. but ... a tentative 6 a.m. until a sleep tells us otherwise").

import "life-archive/sdk/testingDom.ts";
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";
import { TimeOfDay } from "./TimeOfDay.tsx";
import type { HabitTime } from "./timeOfDay.ts";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const at = (date: string, minute: number): HabitTime => ({ date, minute, basis: "user_stated" });

describe("a habit's time of day as drawn", () => {
  test("two doings at the same minute of one day are two dots, and one done day with a time", () => {
    const warned = vi.spyOn(console, "error").mockImplementation(() => {});
    const { container } = render(<TimeOfDay name="Stretch" times={[at("2026-09-01", 600), at("2026-09-01", 600), at("2026-09-02", 630)]} doneDays={["2026-09-01", "2026-09-02"]} dueBy={null} />);
    expect(container.querySelectorAll("circle.tod__dot")).toHaveLength(3);
    expect(container.textContent).toContain("2 of 2 done days have a time");
    expect(warned.mock.calls.filter(([message]) => String(message).includes("same key"))).toEqual([]);
  });

  test("its count of done days with a time is of the days shown, as its median and plot are", () => {
    const day = (n: number) => new Date(Date.UTC(2026, 0, 1 + n)).toISOString().slice(0, 10);
    const done = Array.from({ length: 200 }, (_, n) => day(n));
    const times = done.filter((_, n) => n % 4 !== 0).map((date) => at(date, 600));
    const { container } = render(<TimeOfDay name="Stretch" times={times} doneDays={done} dueBy={null} />);
    expect(container.textContent).toContain("63 of 84 done days have a time");
  });

  test("counts the done days after the last one with a time, and before the first", () => {
    const day = (n: number) => new Date(Date.UTC(2026, 0, 1 + n)).toISOString().slice(0, 10);
    const done = Array.from({ length: 30 }, (_, n) => day(n));
    const times = done.slice(10, 20).map((date) => at(date, 600));
    const { container } = render(<TimeOfDay name="Stretch" times={times} doneDays={done} dueBy={null} />);
    expect(container.textContent).toContain("10 of 30 done days have a time");
  });

  test("a due-by of 06:00 is a line at the day's close, the plot's right edge", () => {
    const { container } = render(<TimeOfDay name="Stretch" times={[at("2026-09-01", 600)]} doneDays={["2026-09-01"]} dueBy="06:00" />);
    const svg = container.querySelector("svg")!;
    const width = Number(svg.getAttribute("viewBox")!.split(" ")[2]);
    expect(Number(container.querySelector("line.tod__due")!.getAttribute("x1"))).toBe(width);
  });

  test("a doing at 07:04 the next morning, on a day its sleep closed at 07:31, is a dot past the 06:00 line, the plot running to 08:00", () => {
    const { container } = render(<TimeOfDay name="Wall sit" times={[at("2026-12-17", 990), at("2026-12-18", 1504)]} doneDays={["2026-12-17", "2026-12-18"]} dueBy="06:00" />);
    const width = Number(container.querySelector("svg")!.getAttribute("viewBox")!.split(" ")[2]);
    const late = [...container.querySelectorAll("circle.tod__dot")].find((dot) => dot.getAttribute("aria-label")!.includes("18 Dec"))!;
    expect(late.getAttribute("aria-label")).toContain("07:04, the next morning");
    const sixAm = Number(container.querySelector("line.tod__due")!.getAttribute("x1"));
    expect(Number(late.getAttribute("cx"))).toBeGreaterThan(sixAm);
    expect(Number(late.getAttribute("cx"))).toBeLessThan(width);
    expect([...container.querySelectorAll("text.c-axis")].at(-1)!.textContent).toBe("08:00");
  });
});
