// @vitest-environment jsdom
// The Sleep page's two tabs (Nights.tsx, Trends.tsx), its route stood in for with ten weeks of made-up nights: Nights
// says the fortnight's averages, draws the newest nights stage by stage (each saying its times) and lists every night,
// with no score column while no night has a score, a night he was typing in marked as such; Trends charts the weeks, a pair of particles a night, and turns to
// months; a failed answer and an empty archive each say so; and axe finds nothing wrong with either tab.

import "life-archive/sdk/testingDom.ts";
import { act, cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { wallClock } from "life-archive/sdk/server.ts";
import { STAGED_NIGHTS, type SleepAnswer, type SleepNight, type SleepStage } from "../wire.ts";
import { NightsView } from "./Nights.tsx";
import { TrendsView } from "./Trends.tsx";

const NIGHTS = 70;
const FIRST = Date.UTC(2026, 8, 21); // Monday 21 September 2026

const dayOf = (i: number) => new Date(FIRST + i * 86_400_000).toISOString().slice(0, 10);

/** Night `i`: to bed at 23:00 (midnight on a Friday or Saturday), half an hour awake, then light, deep and REM, up after 7 h; its stages in order when `staged`. */
function madeUp(i: number, staged: boolean): SleepNight {
  const day = dayOf(i);
  const late = [5, 6].includes(new Date(`${day}T12:00:00Z`).getUTCDay());
  const at = late ? wallClock(dayOf(i + 1), "00:00") : wallClock(day, "23:00");
  const stages: Array<[SleepStage, number]> = [["awake", 1800], ["light", 9000], ["deep", 5400], ["rem", 9000], ["out", 1800]];
  return {
    id: i + 1, day, nap: false, origin: "eight-sleep", at, endAt: at + 27_000_000,
    bedAt: at, asleepAt: at + 1_800_000, wokeAt: at + 25_200_000, upAt: at + 25_200_000,
    sleep: 23_400, light: 9000, deep: 5400, rem: 9000, awake: 1800, out: 1800,
    score: null, heartRate: { average: 58, lowest: 50 + (i % 5), highest: 70 }, hrv: 120, rmssd: 40 + (i % 7), nightlyHeartRate: null, nightlyHrv: null,
    breathingRate: 13.5, roomCelsius: 19.5, bedCelsius: 27, tossTurns: 12, snoring: 300,
    stages: staged ? stages : null,
  };
}

/** The answer with `count` nights, newest first, the newest STAGED_NIGHTS with their stages. */
const answerOf = (count: number): SleepAnswer => ({
  nights: Array.from({ length: count }, (_, k) => madeUp(count - 1 - k, k < STAGED_NIGHTS)),
  activity: [],
});

const ok = (body: unknown) => ({ ok: true, status: 200, statusText: "OK", json: async () => body }) as Response;
let answer: () => Response;

beforeEach(() => {
  answer = () => ok(answerOf(NIGHTS));
  globalThis.fetch = vi.fn(async () => answer()) as typeof fetch;
});
afterEach(cleanup);

const settle = () => act(() => new Promise((done) => setTimeout(done, 0)));

test("Nights: the fortnight's averages, the newest nights stage by stage, and every night, with no score while none has one", async () => {
  render(<NightsView />);
  await settle();
  // The fortnight's average, a figure with its units (digits in the number face, each unit small beside them), reads as it is written.
  const asleep = screen.getByRole("list", { name: "The last 14 nights on average" }).querySelector(".kpi__value")!;
  expect(asleep.textContent).toBe("6 h 30 min");
  expect([...asleep.children].map((part) => `${part.className}:${part.textContent}`)).toEqual(["c-num:6", "c-unit: h ", "c-num:30", "c-unit: min"]);
  const chart = screen.getByRole("list", { name: /newest nights/ });
  const rows = chart.querySelectorAll("li");
  expect(rows).toHaveLength(STAGED_NIGHTS);
  // The newest first, Sunday 29 November 2026; the Saturday before it went to bed at midnight.
  expect(rows[0].getAttribute("aria-label")).toBe("Sun 29 Nov: in bed 11:00 pm, asleep 11:30 pm, woke 6:00 am, up 6:00 am; 6 h 30 min asleep");
  expect(rows[1].getAttribute("aria-label")).toMatch(/^Sat 28 Nov: in bed 12:00 am/);
  expect(rows[0].querySelectorAll(".sleep-nights__stage")).toHaveLength(5);
  expect(screen.getByText("Every night")).toBeDefined();
  expect(screen.queryByText("Score")).toBeNull();
});

// The recommended option A of the call on how the page reads a night: "flag nights his own activity falls inside sleep".
test("Nights: a night he was typing in while the tracker had him asleep is flagged in the table and on its line of the chart, and no other", async () => {
  const usual = answerOf(NIGHTS);
  const [, flagged] = usual.nights;
  const at = (time: string): [number, number] => [wallClock(dayOf(NIGHTS - 1), time), wallClock(dayOf(NIGHTS - 1), time)];
  answer = () =>
    ok({
      ...usual,
      activity: [
        { night: flagged!.id, kind: "message", times: [at("03:05")] },
        { night: flagged!.id, kind: "prompt", times: [at("02:10"), at("02:40")] },
      ],
    } satisfies SleepAnswer);
  render(<NightsView />);
  await settle();
  const words = "1 message and 2 prompts in sleep, 2:10 to 3:05 am";
  const rows = within(screen.getByRole("table")).getAllByRole("row").filter((row) => row.textContent!.includes("in sleep"));
  expect(rows.map((row) => within(row).getAllByRole("cell")[0]!.textContent)).toEqual([`28 Nov 2026 ${words}`]);
  const lines = [...screen.getByRole("list", { name: /newest nights/ }).querySelectorAll("li")].filter((line) => line.querySelector(".sleep-nights__did"));
  expect(lines.map((line) => [line.getAttribute("aria-label")!.split("; ").at(-1), line.querySelectorAll(".sleep-nights__did").length])).toEqual([[words, 3]]);
});

test("Trends: the weeks charted, a pair of particles a night, then the months", async () => {
  render(<TrendsView />);
  await settle();
  expect(screen.getByText("Every week")).toBeDefined();
  expect(document.querySelectorAll(".sleep-times__dot")).toHaveLength(NIGHTS * 2);
  expect(document.querySelectorAll(".sleep-times__mean--bed")).toHaveLength(10);
  await userEvent.click(screen.getByRole("radio", { name: "Months" }));
  expect(screen.getByText("Every month")).toBeDefined();
  expect(document.querySelectorAll(".sleep-times__mean--woke")).toHaveLength(3);
  expect(screen.getAllByText("Nov 2026").length).toBeGreaterThan(0);
});

test("Trends: a period's average lies among its own particles when waking crosses noon", async () => {
  const nights = answerOf(7).nights.map((n) => ({ ...n, wokeAt: wallClock(new Date(Date.parse(n.day) + 86_400_000).toISOString().slice(0, 10), "12:20") }));
  answer = () => ok({ ...answerOf(7), nights });
  render(<TrendsView />);
  await settle();
  const tops = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)].map((one) => one.style.top);
  expect(new Set(tops(".sleep-times__plot .sleep-times__dot--woke"))).toEqual(new Set(tops(".sleep-times__mean--woke")));
});

test("Trends: a stray night is drawn on the chart's edge, marked and saying its time, and the rest keep their scale", async () => {
  const usual = answerOf(NIGHTS);
  render(<TrendsView />);
  await settle();
  const tops = () => [...document.querySelectorAll<HTMLElement>(".sleep-times__dot:not(.sleep-times__dot--stray)")].map((one) => one.style.top);
  const before = tops();
  expect(document.querySelectorAll(".sleep-times__dot--stray")).toHaveLength(0);
  cleanup();
  // The newest night slept on to five the next afternoon.
  const [newest, ...rest] = usual.nights;
  answer = () => ok({ nights: [{ ...newest, wokeAt: wallClock(dayOf(NIGHTS), "17:00") }, ...rest], activity: [] });
  render(<TrendsView />);
  await settle();
  const strays = [...document.querySelectorAll<HTMLElement>(".sleep-times__dot--stray")];
  expect(strays.map((one) => [one.className, one.style.top])).toEqual([["sleep-times__dot sleep-times__dot--woke sleep-times__dot--stray sleep-times__dot--late", "100%"]]);
  expect(strays[0]!.title).toMatch(/woke 5:00 pm, past the chart's last hour$/);
  // Every other particle is where it was: the stray did not stretch the scale.
  expect(tops()).toHaveLength(before.length - 1);
  expect(new Set(tops())).toEqual(new Set(before));
});

test("says why when the nights cannot be had, and what to do when there are none", async () => {
  answer = () => ({ ok: false, status: 500, statusText: "", json: async () => ({ error: "the database is locked" }) }) as Response;
  render(<NightsView />);
  await settle();
  expect(screen.getByText(/The nights are unavailable: the database is locked/)).toBeDefined();
  cleanup();
  answer = () => ok({ nights: [], activity: [] });
  render(<TrendsView />);
  await settle();
  expect(screen.getByText(/No nights yet/)).toBeDefined();
});

test("Trends: with naps alone, says there are no nights yet", async () => {
  answer = () => ok({ nights: answerOf(2).nights.map((n) => ({ ...n, nap: true })), activity: [] });
  render(<TrendsView />);
  await settle();
  expect(screen.getByText(/No nights yet/)).toBeDefined();
  cleanup();
  render(<NightsView />);
  await settle();
  expect(screen.getByText("Every night")).toBeDefined();
});

test("has nothing axe finds wrong with either tab", async () => {
  for (const View of [NightsView, TrendsView]) {
    const { container } = render(<View />);
    await settle();
    const found = await axe.run(container, { rules: { "color-contrast": { enabled: false } } });
    expect(found.violations.map((v) => v.id)).toEqual([]);
    cleanup();
  }
});
