// @vitest-environment jsdom
// Fitness's feed and an activity's page (ExerciseSection.tsx, DeleteActivity.tsx), the module's routes stood in for
// and its drawings left out: the feed one Tab stop, the arrows along its cards, Enter opening one with the focus on
// the way back; the focus back on the card of the activity left (All activities, the browser's Back), scrolled to it;
// Delete asked through the seam's confirmation (the focus on Cancel, back on Delete when cancelled, on the deleted
// activity's neighbour in the feed once deleted, a failure said and the question kept, a press on the dim doing
// nothing); the focus back on Play back in 3D as the playback closes; By sport's notes and its mark on a load that
// leaves sets out; the page's one grid and what a phone's fold says; a quoted note in a Rituals log, whole; and axe.

// What jsdom lacks for the seam's controls, and React's StrictMode as the page draws it: the SDK's start of a test.
import "life-archive/sdk/testingDom.ts";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { ActivityDetail, ActivitySummary, ExerciseAnswer } from "../wire.ts";
import { exerciseViews, weekInShort } from "./ExerciseSection.tsx";

// The drawings (maps, charts, the scenes) are not what is tested here.
vi.mock("./RouteMap.tsx", () => ({ NO_MAP: "No map", regionName: (region: string) => region, RouteMapLarge: () => null, RouteThumb: () => null }));
vi.mock("./Drawings.tsx", () => ({ HeartRateChart: () => null, SplitsTable: () => null, ZoneBars: () => null, ZoneLine: () => null }));
vi.mock("./Compare.tsx", () => ({ CompareCard: () => null, hasGarminAndPolar: () => false }));
vi.mock("./Zone2.tsx", () => ({ Zone2Panel: () => null }));
vi.mock("./Gym.tsx", () => ({ GymPanel: () => null }));
vi.mock("./playback/Playback.tsx", () => ({
  Playback: ({ onClose }: { onClose: () => void }) => (
    <button type="button" autoFocus onClick={onClose}>
      Close the stand-in playback
    </button>
  ),
}));

const activity = (id: string, title: string, start: string): ActivitySummary => ({
  id,
  start,
  sport: "Running",
  family: "run",
  title,
  distanceM: 5200,
  elapsedS: 1800,
  movingS: 1750,
  heartRate: null,
  heartRateNote: "no heart rate recorded",
  thumb: null,
  zones: [],
  zonesBy: null,
  map: { region: "made-up-sea", maxZoom: 14, south: 0, west: 0 },
  recorder: null,
  source: "Garmin",
  alsoIn: [],
  logged: null,
  zone2: null,
  cannabisAt: null,
});

const ACTIVITIES = [activity("a1", "10 km easy", "2026-11-03T18:00"), activity("a2", "5 km tempo", "2026-11-02T07:00"), activity("a3", "8 km hills", "2026-11-01T12:30")];

const detail = (summary: ActivitySummary): ActivityDetail => ({
  ...summary,
  route: { width: 1000, height: 500, points: [[0, 0], [1000, 500]] },
  heartRateSeries: [],
  minHeartRate: null,
  splits: [],
  link: null,
  cannotDelete: null,
});

const ok = (body: unknown) => ({ ok: true, status: 200, statusText: "OK", json: async () => body }) as Response;

/** How a DELETE is answered: done, or failed with a message. */
let deleteAnswer: () => Response;

beforeEach(() => {
  history.replaceState(null, "", "/console/fitness");
  deleteAnswer = () => ok({ id: "a2", copies: 1, files: 1 });
  globalThis.fetch = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
    const path = String(url);
    if (init?.method === "DELETE") return deleteAnswer();
    const answer: ExerciseAnswer = { today: "2026-11-04", zone2Target: { minutes: 150 }, zones: { starts: null, why: "none set" }, activities: ACTIVITIES };
    const id = /activities\/([^/?]+)$/.exec(path)?.[1];
    return ok(id ? detail(ACTIVITIES.find((a) => a.id === decodeURIComponent(id))!) : answer);
  }) as typeof fetch;
});
afterEach(() => (cleanup(), vi.clearAllMocks()));

/** Two frames: the page settles, and a focus handed on after it. */
const settled = () => act(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));

async function page() {
  const user = userEvent.setup();
  // Activities draws the same under any aspect, and reads none of it.
  const Exercise = exerciseViews()[0]!.component as unknown as () => ReactNode;
  // In the console's landmark, as the console draws a page.
  render(
    <main className="console__scroll">
      <Exercise />
      <button type="button">Elsewhere on the page</button>
    </main>,
  );
  await screen.findByRole("region", { name: "Activities, newest first" });
  return user;
}

const card = (title: string) => screen.getByRole("link", { name: new RegExp(`^${title},`) });
const cards = () => screen.getAllByRole("link").filter((link) => link.classList.contains("ex-card__link"));

async function noViolations(): Promise<void> {
  const results = await axe.run(document.body, { rules: { "color-contrast": { enabled: false } } });
  expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
}

test("the feed is one Tab stop, the first card; ↑↓, Home and End move along the cards", async () => {
  const user = await page();
  expect(cards().map((link) => link.tabIndex)).toEqual([0, -1, -1]);
  card("10 km easy").focus();
  await user.keyboard("{ArrowDown}");
  expect(document.activeElement).toBe(card("5 km tempo"));
  await user.keyboard("{End}");
  expect(document.activeElement).toBe(card("8 km hills"));
  await user.keyboard("{ArrowDown}");
  expect(document.activeElement).toBe(card("8 km hills"));
  await user.keyboard("{Home}");
  expect(document.activeElement).toBe(card("10 km easy"));
  // Tab leaves the feed from any card.
  await user.keyboard("{ArrowDown}");
  await user.tab();
  expect(cards()).not.toContain(document.activeElement);
  await noViolations();
});

test("Enter opens an activity, the focus on All activities; back to the feed, on its card again, scrolled to", async () => {
  const user = await page();
  const scrolled = vi.spyOn(Element.prototype, "scrollIntoView");
  card("10 km easy").focus();
  await user.keyboard("{ArrowDown}{Enter}");
  expect(new URLSearchParams(location.search).get("activity")).toBe("a2");
  const back = await screen.findByRole("link", { name: "All activities" });
  expect(document.activeElement).toBe(back);
  await screen.findByRole("button", { name: "Delete this activity" });
  expect(document.activeElement).toBe(back);
  await noViolations();
  await user.keyboard("{Enter}");
  await screen.findByRole("region", { name: "Activities, newest first" });
  expect(document.activeElement).toBe(card("5 km tempo"));
  expect(cards().map((link) => link.tabIndex)).toEqual([-1, 0, -1]);
  expect(scrolled.mock.contexts.some((element) => (element as Element).contains(card("5 km tempo")))).toBe(true);
  scrolled.mockRestore();
});

test("the browser's Back to the feed puts the focus on the card of the activity left", async () => {
  const user = await page();
  await user.click(card("8 km hills"));
  await screen.findByRole("button", { name: "Delete this activity" });
  act(() => {
    history.replaceState(null, "", "/console/fitness");
    dispatchEvent(new PopStateEvent("popstate"));
  });
  await screen.findByRole("region", { name: "Activities, newest first" });
  expect(document.activeElement).toBe(card("8 km hills"));
  // Back to an activity, and back again with the focus elsewhere: it stays there, Tab still to come to the card left.
  await user.click(card("10 km easy"));
  await screen.findByRole("button", { name: "Delete this activity" });
  const elsewhere = screen.getByRole("button", { name: "Elsewhere on the page" });
  elsewhere.focus();
  act(() => {
    history.replaceState(null, "", "/console/fitness");
    dispatchEvent(new PopStateEvent("popstate"));
  });
  await screen.findByRole("region", { name: "Activities, newest first" });
  await settled();
  expect(document.activeElement).toBe(elsewhere);
  expect(cards().map((link) => link.tabIndex)).toEqual([0, -1, -1]);
  await user.click(card("5 km tempo"));
  await screen.findByRole("button", { name: "Delete this activity" });
  elsewhere.focus();
  act(() => {
    history.replaceState(null, "", "/console/fitness");
    dispatchEvent(new PopStateEvent("popstate"));
  });
  await screen.findByRole("region", { name: "Activities, newest first" });
  expect(document.activeElement).toBe(elsewhere);
  expect(cards().map((link) => link.tabIndex)).toEqual([-1, 0, -1]);
});

test("Delete asks first: the focus on Cancel, back on Delete when cancelled; a press on the dim does nothing", async () => {
  const user = await page();
  await user.click(card("5 km tempo"));
  const remove = await screen.findByRole("button", { name: "Delete this activity" });
  remove.focus();
  await user.keyboard("{Enter}");
  await settled();
  const question = screen.getByRole("alertdialog", { name: "Delete 5 km tempo?" });
  expect(question.getAttribute("aria-describedby")).toBeTruthy();
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "Cancel" }));
  await noViolations();
  fireEvent.pointerDown(document.querySelector("[data-part='dialog-scrim']")!);
  fireEvent.click(document.querySelector("[data-part='dialog-scrim']")!);
  await settled();
  expect(screen.getByRole("alertdialog")).toBe(question);
  await user.keyboard("{Enter}");
  await settled();
  expect(screen.queryByRole("alertdialog")).toBeNull();
  expect(document.activeElement).toBe(remove);
  expect(vi.mocked(fetch).mock.calls.some(([, init]) => init?.method === "DELETE")).toBe(false);
});

test("deleted, the feed comes back with the focus on its neighbour (the one after, else the one before)", async () => {
  const user = await page();
  await user.click(card("5 km tempo"));
  await user.click(await screen.findByRole("button", { name: "Delete this activity" }));
  await settled();
  await user.click(screen.getByRole("button", { name: "Delete for good" }));
  await screen.findByRole("region", { name: "Activities, newest first" });
  await settled();
  expect(screen.getByRole("status").textContent).toContain("Deleted 5 km tempo");
  expect(cards()).toHaveLength(2);
  expect(document.activeElement).toBe(card("8 km hills"));
  // The last in the feed: the one before it.
  deleteAnswer = () => ok({ id: "a3", copies: 1, files: 1 });
  await user.click(card("8 km hills"));
  await user.click(await screen.findByRole("button", { name: "Delete this activity" }));
  await settled();
  await user.click(screen.getByRole("button", { name: "Delete for good" }));
  await screen.findByRole("region", { name: "Activities, newest first" });
  await settled();
  expect(document.activeElement).toBe(card("10 km easy"));
});

test("a delete that fails says why in the question, which stays for another try", async () => {
  deleteAnswer = () => ({ ok: false, status: 500, statusText: "Error", json: async () => ({ error: "the index is locked" }) }) as Response;
  const user = await page();
  await user.click(card("5 km tempo"));
  await user.click(await screen.findByRole("button", { name: "Delete this activity" }));
  await settled();
  await user.click(screen.getByRole("button", { name: "Delete for good" }));
  expect((await screen.findByRole("alert")).textContent).toBe("Not deleted: the index is locked");
  expect(screen.getByRole("alertdialog", { name: "Delete 5 km tempo?" })).toBeTruthy();
  await noViolations();
});

test("the playback closed, the focus is back on Play back in 3D", async () => {
  const user = await page();
  await user.click(card("5 km tempo"));
  await user.click(await screen.findByRole("button", { name: "Play back in 3D" }));
  const close = await screen.findByRole("button", { name: "Close the stand-in playback" });
  expect(new URLSearchParams(location.search).get("play")).toBe("1");
  // A press that leaves the focus on nothing as the playback goes (as the dialog's own going does).
  await user.click(close);
  await settled();
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "Play back in 3D" }));
});

test("By sport: each total a note on its measure, shown on the focus", async () => {
  const user = await page();
  const total = screen.getByRole("button", { name: /^3/ });
  await user.tab();
  expect(document.activeElement).toBe(total);
  expect(await screen.findByRole("tooltip")).toHaveProperty("textContent", "Running: total distance");
  await noViolations();
});

test("By sport: a load that leaves sets out carries a mark, which the card's last line explains; no other row has one", async () => {
  // One set at a weight and one at bodyweight, which has no usable weight.
  const logged = { type: "gym pull", title: "Gym pull", details: "Rows: 40 kg x 10\nPull-ups: bodyweight x 8", startedAt: null, endedAt: null, minutes: null, zone2Share: null, zoneSplit: null };
  ACTIVITIES[1] = { ...ACTIVITIES[1]!, logged };
  try {
    await page();
    const rows = [...document.querySelectorAll(".ex-by-sport")].map((row) => row.textContent);
    expect(rows).toEqual(["2 · 10.40 km", "1 · 400 kg*"]);
    expect(document.querySelector(".ex-by-sport__foot")?.textContent).toBe("* A load without the sets that had no usable weight.");
    await noViolations();
  } finally {
    ACTIVITIES[1] = activity("a2", "5 km tempo", "2026-11-02T07:00");
  }
});

test("By sport says nothing of a mark when no load leaves a set out", async () => {
  await page();
  expect([...document.querySelectorAll(".ex-by-sport")].map((row) => row.textContent)).toEqual(["3 · 15.60 km"]);
  expect(document.querySelector(".ex-by-sport__foot")).toBeNull();
});

test("one grid holds the page: the summaries beside the feed, before it in the markup", async () => {
  await page();
  const layout = document.querySelector(".ex__layout")!;
  // The weekly cards are stood in for by nothing here; the summaries and the feed are the grid's own children.
  expect([...layout.children].map((child) => child.className)).toEqual(["ex__side", "ex__feed"]);
  expect(screen.getByRole("complementary", { name: "Summaries" })).toBe(layout.children[0]);
});

test("a phone's fold over the summaries says the week's gym sessions and distance", () => {
  const week = { from: "2026-11-02", distanceM: 25_000, movingS: 6840, count: 4, zone2Minutes: 38, zone2Sessions: 2, hiitMinutes: 0 };
  const session = (day: string) => ({ day, kind: "push" as const, type: "gym push" });
  expect(weekInShort({ ...week, gym: [session("2026-11-03")] })).toBe("This week: 1 gym session, 25.00 km");
  expect(weekInShort({ ...week, gym: [session("2026-11-03"), session("2026-11-05")] })).toBe("This week: 2 gym sessions, 25.00 km");
  expect(weekInShort({ ...week, gym: [], distanceM: 0 })).toBe("This week: 0 gym sessions, 0.00 km");
});

test("a note quoted over several lines reads as his words, whole: one passage under its label, no set chip", async () => {
  const note = '"When I do flies\nmy right shoulder clicks a little at the top\nNot painful though." (photo IMG_0042.jpg attached)';
  const logged = { type: "gym push", title: "Gym Push", details: `Incline press: 30 kg x 10\nFlies, his note: ${note}\nSession completed`, startedAt: null, endedAt: null, minutes: null, zone2Share: null, zoneSplit: null };
  ACTIVITIES[1] = { ...ACTIVITIES[1]!, logged };
  try {
    const user = await page();
    await user.click(card("5 km tempo"));
    const log = (await screen.findByRole("heading", { name: "Logged in Rituals" })).closest("section")!;
    const lines = [...log.querySelectorAll(".ex-log > li")];
    expect(lines.map((line) => [...line.children].map((part) => `${part.className}: ${part.textContent}`))).toEqual([
      ["ex-log__name: Incline press", "ex-log__set: 30 kg x 10"],
      ["ex-log__name: Flies, his note", `ex-log__text ex-log__text--lines: ${note}`],
      ["ex-log__text: Session completed"],
    ]);
    await noViolations();
  } finally {
    ACTIVITIES[1] = activity("a2", "5 km tempo", "2026-11-02T07:00");
  }
});
