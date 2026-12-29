// @vitest-environment jsdom
// The dots' and the run's notes (DotRows.tsx, RunRows.tsx, pointing.tsx): a dot pointed at or tapped shows its words
// above it, a note hidden from a screen reader (which reads the same words as the dot's label) and never announced; a
// row's count is a Tip, its meaning shown on a hover, the focus or a tap and said as its description; and axe.

// What jsdom lacks for the seam's controls, React's StrictMode as the page draws it, and each test's page cleared after
// it: the SDK's start of a test.
import "life-archive/sdk/testingDom.ts";
import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { expect, test } from "vitest";
import type { Dot, DotRow, Slot } from "./dots.ts";
import { DotRows } from "./DotRows.tsx";
import { RunRows } from "./RunRows.tsx";

const slot = (key: string, label: string, current = false): Slot => ({ key, label, tick: null, current });
const WEEKS = [slot("2026-10-26", "Oct 26 – Nov 1"), slot("2026-11-02", "Nov 2 – Nov 8", true)];
const DAYS = [slot("2026-11-02", "Mon 2 Nov"), slot("2026-11-03", "Tue 3 Nov")];
const TODAY = slot("2026-11-04", "Wed 4 Nov", true);

const row = (dots: Array<[string, Dot]>, done: number, counted: number): DotRow => ({
  key: "made-up-laps",
  name: "Laps of the pool",
  note: null,
  since: "2026-10-01",
  dots: new Map(dots),
  notAsked: new Set(),
  done,
  counted,
});

async function noViolations(): Promise<void> {
  const results = await axe.run(document.body, { rules: { "color-contrast": { enabled: false } } });
  expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
}

test("a weekly dot pointed at shows its words above it, hidden from a screen reader, never a live region", async () => {
  render(
    <main>
      <DotRows label="Weekly targets" slots={WEEKS} rows={[row([["2026-10-26", { mark: "done", words: "Met" }]], 1, 1)]} />
    </main>,
  );
  const dot = screen.getByRole("img", { name: "Oct 26 – Nov 1: Met" });
  fireEvent.pointerOver(dot);
  const note = document.querySelector(".dots__tip")!;
  expect(note.textContent).toBe("Oct 26 – Nov 1: Met");
  expect(note.getAttribute("aria-hidden")).toBe("true");
  expect(note.getAttribute("role")).toBeNull();
  expect(screen.queryByRole("status")).toBeNull();
  expect(dot.classList).toContain("dot--pointed");
  // A tap on a phone shows it too.
  fireEvent.pointerLeave(dot.closest(".dots__scroll")!, { pointerType: "mouse" });
  expect(document.querySelector(".dots__tip")).toBeNull();
  fireEvent.click(dot);
  expect(document.querySelector(".dots__tip")?.textContent).toBe("Oct 26 – Nov 1: Met");
  await noViolations();
});

test("a weekly row's count says what it counts, on the focus, as its description", async () => {
  const user = userEvent.setup();
  render(
    <main>
      <DotRows label="Weekly targets" slots={WEEKS} rows={[row([["2026-10-26", { mark: "done", words: "Met" }]], 1, 1)]} />
    </main>,
  );
  const count = screen.getByRole("button", { name: "1/1" });
  expect(count.classList).toContain("dots__count");
  await user.tab();
  expect(document.activeElement).toBe(count);
  const note = await screen.findByRole("tooltip");
  expect(note.textContent).toBe("1 of 1 counted week met");
  expect(count.getAttribute("aria-describedby")).toBe(note.id);
  await user.keyboard("{Escape}");
  await act(() => new Promise((done) => setTimeout(done, 50)));
  expect(screen.queryByRole("tooltip")).toBeNull();
  await noViolations();
});

test("the run's today mark pointed at shows its words, hidden; its count says since when and today left out, on a tap", async () => {
  const user = userEvent.setup();
  render(
    <main>
      <RunRows
        label="Daily rituals"
        today={TODAY}
        history={DAYS}
        rows={[row([["2026-11-04", { mark: "open", words: "Still going" }], ["2026-11-02", { mark: "done", words: "Done" }]], 1, 1)]}
      />
    </main>,
  );
  const today = screen.getByRole("img", { name: "Wed 4 Nov: Still going" });
  fireEvent.pointerOver(today);
  const tip = document.querySelector(".dots__tip")!;
  expect(tip.textContent).toBe("Wed 4 Nov: Still going");
  expect(tip.getAttribute("aria-hidden")).toBe("true");
  const count = screen.getByRole("button", { name: /^\d+\/\d+$/ });
  expect(count.classList).toContain("run__count");
  await user.click(count);
  expect((await screen.findByRole("tooltip")).textContent).toBe("1 of 2 counted days done since Mon 2 Nov, not counting today until its day closes at 06:00");
  await noViolations();
});
