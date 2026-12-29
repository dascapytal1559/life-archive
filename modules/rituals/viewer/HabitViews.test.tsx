// @vitest-environment jsdom
// The Daily tab's reads (HabitViews.tsx), on a made-up day of one made-up habit with the module's routes stood in for: a
// tick pressed while a read is still out is followed by another read once that one is in, so the mark shows the tick
// at once, not at the next minute's read. And a habit's name, once it was done at a known time, opening its time of day.

import "life-archive/sdk/testingDom.ts";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";
import { RITUALS_DASHBOARD_API, type RitualsCell, type RitualsDashboard, type RitualsDashboardAnswer, type RitualsDay } from "../wire.ts";
import viewer from "../viewer.tsx";
import { ritualsViews } from "./HabitViews.tsx";

const TODAY = "2026-10-15";
const OPEN: RitualsCell = { status: "unreported", basis: "open_day", text: "·", label: "Open — not reported", numeric: false };
const DONE: RitualsCell = { status: "done", basis: "explicit_report", text: "✓", label: "Done", numeric: false };
const day = (date: string, period: string, yoga: RitualsCell): RitualsDay => ({
  date,
  display_date: date,
  full_date: date,
  period,
  annotation: "",
  checkin_times: [],
  cells: { yoga },
  workouts: { labels: [], count: 0, items: [] },
});
/** The made-up dashboard, Yoga ticked today or not. */
const dashboard = (today: RitualsCell): RitualsDashboard => ({
  habits: [{ id: "yoga", field: "yoga", name: "Yoga", doing: null, measure: "tick", since: "2026-10-01", until: null, due_by: null, journal: false, position: 0 }],
  daily: { generated_at: "2026-10-14T01:00:00Z", updated_display: "now", timezone: "UTC", count: 2, rates: {}, workout_rate: { done: 0, denominator: 0, percentage: null }, rows: [day(TODAY, "open", today), day("2026-10-14", "closed", DONE)] },
  targets: { generated_at: "2026-10-14T01:00:00Z", updated_display: "now", timezone: "UTC", active_date: TODAY, current_week: "2026-10-12", weeks: [] },
  attachments: { active_date: TODAY, items: [] },
  times: [],
});
const before = dashboard(OPEN);
const ticked = dashboard(DONE);

afterEach(() => vi.unstubAllGlobals());

const answered = (body: unknown) => ({ ok: true, json: async () => body }) as Response;
const ok = (dashboard: RitualsDashboard): RitualsDashboardAnswer => ({ state: "ok", dashboard });

test("a tick pressed while a read is out is read again once that read is in", async () => {
  let outstanding: (dashboard: RitualsDashboard) => void = () => {};
  const reads: Array<() => Promise<Response>> = [
    async () => answered(ok(before)),
    () => new Promise((resolve) => (outstanding = (dashboard) => resolve(answered(ok(dashboard))))),
    async () => answered(ok(ticked)),
  ];
  const asked = vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === "POST") return answered({ value: "done" });
    expect(url).toBe(RITUALS_DASHBOARD_API);
    return (reads.shift() ?? (async () => answered(ok(ticked))))();
  });
  vi.stubGlobal("fetch", asked);
  const daily = ritualsViews().find((view) => view.key === "rituals-daily")!;
  render(<>{daily.component({ aspect: viewer.aspects[0]! })}</>);
  const yoga = () => screen.getByRole("button", { name: /^Yoga, today:/ });
  await waitFor(() => expect(yoga().getAttribute("aria-pressed")).toBe("false"));

  // The tab comes back into view: a read goes out, and is still out when the tick is pressed and saved.
  act(() => void document.dispatchEvent(new Event("visibilitychange")));
  await waitFor(() => expect(asked).toHaveBeenCalledTimes(2));
  await act(async () => fireEvent.click(yoga()));
  expect(asked.mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(1);

  // The read that was out answers with the day before the tick; the read owed after it has the tick.
  await act(async () => outstanding(before));
  await waitFor(() => expect(yoga().getAttribute("aria-pressed")).toBe("true"));
});

describe("a habit's time of day", () => {
  /** The made-up dashboard with Yoga ticked today and done yesterday at a time he stated. */
  const timed: RitualsDashboard = { ...ticked, times: [{ date: "2026-10-14", habit: "yoga", done_at: "2026-10-14T21:30:00+11:00", basis: "user_stated" }] };
  const daily = () => ritualsViews().find((view) => view.key === "rituals-daily")!;
  const showing = (dashboard: RitualsDashboard) => {
    vi.stubGlobal("fetch", vi.fn(async () => answered(ok(dashboard))));
    render(<>{daily().component({ aspect: viewer.aspects[0]! })}</>);
  };
  afterEach(() => {
    cleanup();
    history.replaceState(null, "", "/");
  });

  test("a habit never done at a known time keeps its name as words", async () => {
    showing(ticked);
    await screen.findByRole("button", { name: /^Yoga, today:/ });
    expect(screen.queryByRole("button", { name: "Yoga" })).toBeNull();
  });

  test("a habit's name opens its time of day in a sheet, kept in the address, and its ✕ closes it", async () => {
    showing(timed);
    const yoga = await screen.findByRole("button", { name: "Yoga" });
    await act(async () => fireEvent.click(yoga));
    const sheet = await screen.findByRole("dialog", { name: "Yoga" });
    expect(sheet.textContent).toContain("At 21:30");
    // Ticked today too, with no time: two done days, one with a time.
    expect(sheet.textContent).toContain("1 of 2 done days have a time");
    expect(new URLSearchParams(location.search).get("habit")).toBe("yoga");
    expect(sheet.querySelector("circle")?.getAttribute("aria-label")).toMatch(/^Wed,? 14 Oct · 21:30 · as stated$/);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Close" })));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Yoga" })).toBeNull());
    expect(location.search).toBe("");
  });

  test("the address opens it, as a reload or a link would", async () => {
    history.replaceState(null, "", "/?habit=yoga");
    showing(timed);
    expect((await screen.findByRole("dialog", { name: "Yoga" })).textContent).toContain("At 21:30");
  });
});
