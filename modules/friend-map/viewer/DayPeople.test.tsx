// @vitest-environment jsdom
// The day's people (DayPeople.tsx), its reads stood in for: each row a disclosure button naming the chat it opens
// while open, the chat under its row, on a phone as on a desk; the hidden switch's name the same whichever it is; axe.
// And as the Messages kind's panel beside the calendar's day (messagesView.tsx's dayPanel), given the day as the
// calendar read it: everyone on its cards and whom he messaged, friend map's hidden left out until shown, its chip on a
// phone's week counting them so, an open chat's "Friend Map" leading where friend map says its people lead, and none
// where nothing says.

import "life-archive/sdk/testingDom.ts";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { useState } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { CalendarEvent, DayPanelAt, PersonLink } from "life-archive/sdk/viewer.ts";
import type { DayRow } from "life-archive/sdk/calendar.ts";
import { fetchDayChat, fetchDayChats } from "./chats.ts";
import { DayPeople } from "./DayPeople.tsx";
import { MESSAGES_VIEW } from "./messagesView.tsx";
import type { OnDay } from "./onTheDay.ts";

vi.mock("./chats.ts", () => ({ fetchChat: vi.fn(), fetchDayChats: vi.fn(), fetchDayChat: vi.fn() }));

const DAY = "2026-03-10";
const NAMES: Record<number, string> = { 1: "Ada Sample", 2: "Bruno Placeholder", 3: "Cleo Example" };
const WHO: OnDay[] = [
  { id: 1, cards: 1, messages: 0 },
  { id: 2, cards: 1, messages: 0 },
  { id: 3, cards: 1, messages: 0 },
];

/** Whether the screen is a phone's, as useNarrow asks it. */
let phone = false;
const media = globalThis.matchMedia;
beforeEach(() => {
  phone = false;
  globalThis.matchMedia = ((query: string) => ({ matches: phone && query.includes("max-width"), media: query, addEventListener() {}, removeEventListener() {} })) as unknown as typeof matchMedia;
  vi.mocked(fetchDayChats).mockResolvedValue({ day: DAY, chats: [], people: {} });
  vi.mocked(fetchDayChat).mockResolvedValue({ messages: [], after: null });
});
afterEach(() => {
  globalThis.matchMedia = media;
  vi.clearAllMocks();
});

function Page({ hidden = new Set<number>() }: { hidden?: ReadonlySet<number> }) {
  const [showHidden, setShowHidden] = useState(false);
  return <DayPeople day={DAY} loading={false} isFuture={false} who={WHO} names={NAMES} hidden={hidden} showHidden={showHidden} onShowHidden={setShowHidden} onFriendMap={() => {}} />;
}

const row = (name: string) => screen.getByRole("button", { name: new RegExp(`^${name}`) });

test("a person's row is a disclosure: whether its chat is open, and while it is, which element holds it", async () => {
  render(<Page />);
  const user = userEvent.setup();
  expect(row("Ada Sample").getAttribute("aria-expanded")).toBe("false");
  expect(row("Ada Sample").hasAttribute("aria-controls")).toBe(false);
  await user.click(row("Ada Sample"));
  expect(row("Ada Sample").getAttribute("aria-expanded")).toBe("true");
  const chat = document.getElementById(row("Ada Sample").getAttribute("aria-controls")!);
  expect(chat?.textContent).toContain("No messages this day.");
  // Another row takes its place.
  await user.click(row("Bruno Placeholder"));
  expect(row("Ada Sample").getAttribute("aria-expanded")).toBe("false");
  expect(row("Ada Sample").hasAttribute("aria-controls")).toBe(false);
  expect(document.getElementById(row("Bruno Placeholder").getAttribute("aria-controls")!)).not.toBeNull();
});

test("on a phone as on a desk the people are a list, a chat opening under its row", async () => {
  phone = true;
  render(<Page />);
  const user = userEvent.setup();
  expect(row("Ada Sample").closest('[data-slot="strip"]')).toBeNull();
  await user.click(row("Cleo Example"));
  const chat = document.getElementById(row("Cleo Example").getAttribute("aria-controls")!);
  expect(row("Cleo Example").parentElement?.contains(chat)).toBe(true);
  // Its row closes it again.
  await user.click(row("Cleo Example"));
  expect(row("Cleo Example").getAttribute("aria-expanded")).toBe("false");
  expect(chat?.isConnected).toBe(false);
});

test("the hidden switch is named the same whichever it is; pressed says the hidden are shown", async () => {
  render(<Page hidden={new Set([3])} />);
  const user = userEvent.setup();
  const toggle = () => screen.getByRole("button", { name: "1 hidden" });
  expect(toggle().getAttribute("aria-pressed")).toBe("false");
  expect(screen.queryByRole("button", { name: /^Cleo Example/ })).toBeNull();
  await user.click(toggle());
  expect(toggle().getAttribute("aria-pressed")).toBe("true");
  // The eye still reads "1 hidden shown".
  expect(toggle().textContent).toBe("1 hidden shown");
  expect(row("Cleo Example")).toBeTruthy();
});

test("axe finds nothing wrong, a chat closed and open", async () => {
  const { container } = render(<Page hidden={new Set([3])} />);
  const user = userEvent.setup();
  const check = async () => (await axe.run(container, { rules: { "color-contrast": { enabled: false } } })).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html).join(" | ")}`);
  await waitFor(() => expect(fetchDayChats).toHaveBeenCalled());
  expect(await check()).toEqual([]);
  await user.click(row("Ada Sample"));
  expect(await check()).toEqual([]);
});

/** A call card naming `ids`, as the calendar hands the panel the day's cards. */
const card = (key: string, ids: number[]): CalendarEvent => ({ key: `calls:${key}`, kind: "calls", at: 0, until: 0, length: 0, allDay: false, title: "", detail: null, people: ids, others: 0, row: { kind: "calls", id: key } });
/** Whom he messaged, as friend map pushes it. */
const messaged = (id: number, messages: number): DayRow => ({ module: "friend-map", kind: "messaged", people: [id], summary: { messages } });

/** The day as the calendar hands it the panel: Bruno on a call, Ada messaged, Cleo hidden. */
const dayAt = (showHidden: boolean, onShowHidden: (show: boolean) => void, link?: PersonLink): DayPanelAt => ({
    day: DAY,
    loading: false,
    isFuture: false,
    cards: [card("1", [2])],
    people: { 2: "Bruno Placeholder" },
    rows: [messaged(1, 12), messaged(3, 2)],
    names: { "friend-map": { 1: "Ada Sample", 3: "Cleo Example" } },
    hidden: { "friend-map": new Set([3]) },
    showHidden,
    onShowHidden,
    personLink: (module) => (module === "friend-map" ? link : undefined),
  });

/** The Messages kind's panel, drawn as the calendar draws it, given the day. */
function Panel({ link }: { link?: PersonLink }) {
  const [showHidden, setShowHidden] = useState(false);
  const at = dayAt(showHidden, setShowHidden, link);
  return <aside aria-label={MESSAGES_VIEW.dayPanel!.label}>{MESSAGES_VIEW.dayPanel!.content(at)}</aside>;
}

test("as the Messages kind's panel, it lists everyone on the day, the most messages first, friend map's hidden left out until shown", async () => {
  render(<Panel />);
  const user = userEvent.setup();
  expect(MESSAGES_VIEW.dayPanel!.label).toBe("Everyone on the day");
  expect(screen.getAllByRole("button", { name: /^(Ada Sample|Bruno Placeholder|Cleo Example)/ }).map((button) => button.getAttribute("title"))).toEqual([
    "Ada Sample · 12 messages",
    "Bruno Placeholder · 1 moment",
  ]);
  await user.click(screen.getByRole("button", { name: "1 hidden" }));
  expect(row("Cleo Example").className).toContain("is-hidden");
});

test("an open person's chat leads to Friend Map where friend map says its people lead, and offers no way where nothing says", async () => {
  const opened: number[] = [];
  const { unmount } = render(<Panel link={{ open: (id) => opened.push(id), title: (name) => `Open ${name} in Friend Map` }} />);
  const user = userEvent.setup();
  await user.click(row("Ada Sample"));
  await user.click(screen.getByRole("button", { name: /^Friend Map/ }));
  expect(opened).toEqual([1]);
  unmount();
  render(<Panel />);
  await user.click(row("Ada Sample"));
  expect(screen.queryByRole("button", { name: /^Friend Map/ })).toBeNull();
});

test("its chip on a phone's week is People, a group's icon, counting everyone the panel lists: friend map's hidden only once shown", () => {
  const chip = MESSAGES_VIEW.dayPanel!.chip!;
  expect(chip.name).toBe("People");
  expect(chip.icon).toBe("group");
  expect(chip.count(dayAt(false, () => undefined))).toBe(2);
  expect(chip.count(dayAt(true, () => undefined))).toBe(3);
});
