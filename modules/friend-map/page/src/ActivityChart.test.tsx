// @vitest-environment jsdom
// The activity chart's role (ActivityChart.tsx): a group named for what it shows, one Tab stop, not an image, since it
// takes the focus and its arrows; its keys and its live line kept as they were (focus shows the last month, ← and Home
// move back). Its counts are made up, given in place of the archive's (useArchive's shape).

import "life-archive/sdk/testingDom.ts";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { expect, test, vi } from "vitest";
import type { PersonActivity } from "./archive.ts";
import { ActivityChart } from "./ActivityChart.tsx";

const counts = { directFromMe: 0, directFromMeSelfOnly: 0, groupFromMe: 0, groupFromThem: 0 };
const points = { directThemAssumed: 0, groupThem: 0, groupThemAssumed: 0, groupYou: 0, calls: 0, hangouts: 0, callSeconds: 0, hangoutCount: 0 };
const ACTIVITY: PersonActivity = {
  months: [
    { month: "2026-01", directFromThem: 4, ...counts },
    { month: "2026-03", directFromThem: 2, ...counts },
  ],
  points: [
    { month: "2026-01", directThem: 3, directYou: 1, ...points },
    { month: "2026-03", directThem: 1, directYou: 2, ...points },
  ],
};

vi.mock("./useArchive.ts", () => ({ useArchive: () => ({ data: ACTIVITY }) }));

test("the chart is a group named for what it shows, one Tab stop, its arrows moving the month it says", async () => {
  render(
    <main>
      <button type="button">Before</button>
      <ActivityChart personId={5} groups={false} />
    </main>,
  );
  const user = userEvent.setup();
  const chart = screen.getByRole("group", { name: /^Closeness points a month, / });
  expect(chart.tagName.toLowerCase()).toBe("svg");
  expect(screen.queryByRole("img")).toBeNull();
  await user.tab();
  await user.tab();
  expect(document.activeElement).toBe(chart);
  const live = document.querySelector('[aria-live="polite"]')!;
  const last = live.textContent;
  expect(last).toContain("Mar");
  await user.keyboard("{Home}");
  expect(live.textContent).toContain("Jan");
  expect(live.textContent).not.toBe(last);
  await user.keyboard("{End}");
  expect(live.textContent).toBe(last);
  const result = await axe.run(document.body, { rules: { "color-contrast": { enabled: false } } });
  expect(result.violations.map((v) => v.id)).toEqual([]);
});
