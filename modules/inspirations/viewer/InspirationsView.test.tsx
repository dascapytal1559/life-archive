// @vitest-environment jsdom
// The Inspirations page's lists (InspirationsView.tsx), with the module's routes mocked, under StrictMode: the item's
// panel and Escape (it closes the panel when the focus is in it, and when it is on the list beside it); the cards as one
// Tab stop, the arrows by where they lie, Enter opening an item and the focus back on its card as it closes, each card
// named by its item's name, its link out the pointer's; Which tags as a radio group and the tags as one toolbar of
// toggles; the pager's ends keeping the focus; the "only" chip and the notice handing the focus on; the counts above
// every tab but the Map; and axe.

import "../testing/viewerDom.ts";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { detail, summary, tagsAnswer } from "../testing/viewerItems.ts";
import { descriptionOf, focused, noViolations, settle } from "../testing/viewerDom.ts";
import { fetchItem, fetchItems, fetchTags, saveHidden, undoChange } from "./api.ts";
import { InspirationsView } from "./InspirationsView.tsx";
import { INSPIRATIONS_TABS, type InspirationsTab } from "./tabs.ts";

vi.mock("./api.ts", () => ({
  fetchItems: vi.fn(),
  fetchItem: vi.fn(),
  fetchTags: vi.fn(),
  fileUrl: (id: number) => `/files/${id}`,
  saveHidden: vi.fn(),
  undoChange: vi.fn(),
}));

// The map's drawing is not what is tested here.
vi.mock("./InspirationsMap.tsx", () => ({ InspirationsMap: () => <p>the map</p> }));

const tabOf = (key: InspirationsTab["key"]) => INSPIRATIONS_TABS.find((tab) => tab.key === key)!;
const RECENT = tabOf("recent");
const PATH = "/console/inspirations/recent";

const ITEMS = [summary(1, "a kite at dusk", { link: "https://example.com/kite", author: "@kites.made.up" }), summary(2, "a tea set"), summary(3, "a paper lantern"), summary(4, "a quiet harbour")];

beforeEach(() => {
  history.replaceState(null, "", PATH);
  vi.mocked(fetchTags).mockResolvedValue({ ...tagsAnswer(["kites", "tea"], ["dusk"]), untagged: 2 });
  vi.mocked(fetchItems).mockResolvedValue({ items: ITEMS.slice(0, 2), total: 2 });
  vi.mocked(fetchItem).mockImplementation(async (id) => detail(ITEMS.find((item) => item.id === id)!));
});
afterEach(() => (vi.clearAllMocks(), vi.restoreAllMocks()));

function page(tab: InspirationsTab = RECENT, path = PATH) {
  render(<InspirationsView tab={tab} tabPath={() => path} above={() => null} home={() => null} />);
  return userEvent.setup();
}
const panel = () => screen.queryByRole("dialog", { name: "Inspiration" });
const card = (title: string) => screen.findByRole("button", { name: new RegExp(title) });
const query = (name: string) => new URLSearchParams(location.search).get(name);

test("the counts stand above every tab but the Map, whose room is the map's", async () => {
  const counts = () => <p>the counts</p>;
  const { unmount } = render(<InspirationsView tab={RECENT} tabPath={() => PATH} above={counts} home={() => null} />);
  expect(await screen.findByText("the counts")).toBeTruthy();
  unmount();
  render(<InspirationsView tab={tabOf("map")} tabPath={() => "/console/inspirations/map"} above={counts} home={() => null} />);
  expect(await screen.findByText("the map")).toBeTruthy();
  // Its tags read, as the first tab's were by the time its counts stood.
  await settle();
  expect(screen.queryByText("the counts")).toBeNull();
});

test("Escape closes the panel with the focus on the list beside it, another item clicked to see it", async () => {
  const user = page();
  await user.click(await card("a kite at dusk"));
  await waitFor(() => expect(panel()).not.toBeNull());
  await user.click(await card("a tea set"));
  await waitFor(() => expect(new URLSearchParams(location.search).get("item")).toBe("2"));
  expect(panel()!.contains(document.activeElement)).toBe(false);
  await user.keyboard("{Escape}");
  await waitFor(() => expect(panel()).toBeNull());
  expect(new URLSearchParams(location.search).get("item")).toBeNull();
});

test("the cards: one Tab stop, each named by its item's name and described by the rest; the link out the pointer's alone", async () => {
  const user = page();
  const kite = await card("a kite at dusk");
  const tea = await card("a tea set");
  expect(kite).toHaveProperty("tabIndex", 0);
  expect(tea).toHaveProperty("tabIndex", -1);
  expect(screen.getByRole("list", { name: "Items" })).toBeTruthy();
  // The name is the item's name alone; what it is, its tags and the AI's are its description.
  expect(screen.getByRole("button", { name: "a kite at dusk" })).toBe(kite);
  expect(descriptionOf(kite)).toBe("Web page · @kites.made.up · 1 Oct 2026 AInone");
  expect(descriptionOf(tea)).toBe("Web page · 1 Oct 2026 AInone");
  // The link out: still a link, but no Tab stop (the panel holds the same link).
  const link = screen.getByRole("link", { name: /example\.com/ });
  expect(link.tabIndex).toBe(-1);
  // Tab: the Hidden switch, then the cards' one stop, then nothing more of the list.
  act(() => screen.getByRole("checkbox", { name: "Hidden instead" }).focus());
  await user.tab();
  expect(document.activeElement).toBe(kite);
  await user.tab();
  expect(document.activeElement).toBe(document.body);
  await noViolations();
});

test("a card's button shows its item's name and nothing more, so its name holds every word it shows; the rest beside it describes it", async () => {
  vi.mocked(fetchItems).mockResolvedValue({ items: [summary(1, "a kite at dusk", { platform: "instagram", form: "post", caption: "for the windy days", tags: ["kites"] })], total: 1 });
  page();
  const kite = await card("a kite at dusk");
  expect(kite.textContent).toBe("a kite at dusk");
  expect(kite.hasAttribute("aria-label") || kite.hasAttribute("aria-labelledby")).toBe(false);
  expect(descriptionOf(kite)).toBe("Instagram post · 1 Oct 2026 for the windy days kites AInone");
  // No picture: what the item is, in the picture's place, for the eye alone (the source line says it).
  const stand = kite.closest(".insp__card")!.querySelector(".insp__picture--none")!;
  expect([stand.textContent, stand.getAttribute("aria-hidden"), kite.contains(stand)]).toEqual(["Instagram post", "true", false]);
  // axe's label-in-name rule (experimental, so off unless asked for), over the whole card: what the button shows is in its name.
  const result = await axe.run(kite.closest(".insp__card")!, { runOnly: ["label-content-name-mismatch"] });
  expect(result.violations).toEqual([]);
});

test("the cards: the arrows by where they lie, Home and End; Enter opens the item, its panel's ✕ gives the focus back to its card", async () => {
  vi.mocked(fetchItems).mockResolvedValue({ items: ITEMS, total: 4 });
  // Two across: kite and tea above, lantern and harbour below.
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    const at = ITEMS.findIndex((item) => this.querySelector(":scope > .insp__name")?.textContent === item.title);
    const left = at < 0 ? 900 : (at % 2) * 300;
    const top = at < 0 ? 900 : Math.floor(at / 2) * 300;
    return { left, top, right: left + 280, bottom: top + 280, width: 280, height: 280, x: left, y: top, toJSON() {} } as DOMRect;
  });
  const user = page();
  const kite = await card("a kite at dusk");
  act(() => kite.focus());
  await user.keyboard("{ArrowRight}");
  expect(focused()).toMatch(/^a tea set/);
  await user.keyboard("{ArrowDown}");
  expect(focused()).toMatch(/^a quiet harbour/);
  await user.keyboard("{ArrowLeft}");
  expect(focused()).toMatch(/^a paper lantern/);
  await user.keyboard("{Home}");
  expect(document.activeElement).toBe(kite);
  await user.keyboard("{End}");
  expect(focused()).toMatch(/^a quiet harbour/);
  await user.keyboard("{Enter}");
  await waitFor(() => expect(panel()).not.toBeNull());
  expect(query("item")).toBe("4");
  // While it is open, its card is the list's stop.
  expect((await card("a quiet harbour")).tabIndex).toBe(0);
  await user.click(within(panel()!).getByRole("button", { name: "Close" }));
  await waitFor(() => expect(panel()).toBeNull());
  await settle();
  expect(focused()).toMatch(/^a quiet harbour/);
  // Escape from inside the panel gives it back too.
  await user.keyboard("{Enter}");
  await waitFor(() => expect(panel()).not.toBeNull());
  await settle();
  expect(panel()!.contains(document.activeElement)).toBe(true);
  await user.keyboard("{Escape}");
  await waitFor(() => expect(panel()).toBeNull());
  await settle();
  expect(focused()).toMatch(/^a quiet harbour/);
});

test("By tag: Which tags is a radio group of two, the arrows choosing; the tags one toolbar of toggles, his solid and the AI's dashed", async () => {
  const path = "/console/inspirations/by-tag";
  history.replaceState(null, "", path);
  const user = page(tabOf("by-tag"), path);
  const kinds = await screen.findByRole("radiogroup", { name: "Which tags" });
  const mine = within(kinds).getByRole("radio", { name: "My tags" });
  expect(mine.getAttribute("aria-checked")).toBe("true");
  const tags = screen.getByRole("toolbar", { name: "My tags" });
  const kites = within(tags).getByRole("button", { name: "kites 1" });
  const tea = within(tags).getByRole("button", { name: "tea 2" });
  expect(kites.className).toBe("insp__tag");
  expect([kites.getAttribute("aria-pressed"), kites.tabIndex, tea.tabIndex]).toEqual(["false", 0, -1]);
  // The toolbar: one stop, the arrows along it; a press toggles a tag into the address, and out again.
  await user.click(kites);
  expect(query("tags")).toBe("kites");
  await waitFor(() => expect(kites.getAttribute("aria-pressed")).toBe("true"));
  await user.keyboard("{ArrowRight}");
  expect(document.activeElement).toBe(tea);
  await user.keyboard(" ");
  expect(query("tags")).toBe("kites,tea");
  await user.keyboard("{Enter}");
  expect(query("tags")).toBe("kites");
  await noViolations();
  // The kinds: one stop, on the one chosen; an arrow chooses the other, and the tags start again.
  act(() => mine.focus());
  await user.keyboard("{ArrowRight}");
  await waitFor(() => expect(query("kind")).toBe("ai"));
  expect(query("tags")).toBeNull();
  const ai = within(kinds).getByRole("radio", { name: "AI tags" });
  expect(document.activeElement).toBe(ai);
  expect([ai.getAttribute("aria-checked"), ai.tabIndex, mine.tabIndex]).toEqual(["true", 0, -1]);
  const dusk = within(await screen.findByRole("toolbar", { name: "AI tags" })).getByRole("button", { name: "dusk 2" });
  expect(dusk.className).toBe("insp__tag insp__tag--ai");
  await noViolations();
});

test("the pager: Newer on the first page and Older on the last cannot act, and keep the focus", async () => {
  vi.mocked(fetchItems).mockResolvedValue({ items: ITEMS, total: 100 });
  const user = page();
  const nav = await screen.findByRole("navigation", { name: "Pages" });
  const newer = within(nav).getByRole("button", { name: "‹ Newer" });
  const older = within(nav).getByRole("button", { name: "Older ›" });
  expect([newer.getAttribute("aria-disabled"), newer.hasAttribute("disabled"), older.getAttribute("aria-disabled")]).toEqual(["true", false, null]);
  await user.click(newer);
  expect(query("page")).toBeNull();
  await user.click(older);
  expect(query("page")).toBe("2");
  await user.click(older);
  expect(query("page")).toBe("3");
  await settle();
  expect(older.getAttribute("aria-disabled")).toBe("true");
  expect(document.activeElement).toBe(older);
  await user.click(older);
  expect(query("page")).toBe("3");
  expect(document.activeElement).toBe(older);
  expect(within(nav).getByRole("button", { name: "Page 3" }).getAttribute("aria-current")).toBe("page");
  await noViolations();
});

test("the pager pressed from the keys keeps the focused button in sight; a pointer's press takes the page to its top", async () => {
  // Each answer a new list, as each fetch's is.
  vi.mocked(fetchItems).mockImplementation(async () => ({ items: [...ITEMS], total: 100 }));
  const scrolled = vi.spyOn(Element.prototype, "scrollIntoView");
  const user = page();
  const nav = await screen.findByRole("navigation", { name: "Pages" });
  const older = within(nav).getByRole("button", { name: "Older ›" });
  act(() => older.focus());
  await user.keyboard("{Enter}");
  expect(query("page")).toBe("2");
  await settle();
  expect(scrolled.mock.contexts).toEqual([older]);
  expect(scrolled).toHaveBeenLastCalledWith({ block: "nearest" });
  scrolled.mockClear();
  await user.click(within(nav).getByRole("button", { name: "‹ Newer" }));
  expect(query("page")).toBeNull();
  await settle();
  expect(scrolled.mock.contexts).toEqual([document.querySelector(".insp")]);
  expect(scrolled).toHaveBeenLastCalledWith({ block: "start" });
});

test("the platform's chip says what a press does, and hands the focus to the switch beside it as it goes", async () => {
  history.replaceState(null, "", `${PATH}?platform=web`);
  const user = page();
  const chip = await screen.findByRole("button", { name: "Web only: every platform's again" });
  expect(chip.getAttribute("aria-pressed")).toBeNull();
  await user.click(chip);
  expect(query("platform")).toBeNull();
  await settle();
  expect(screen.queryByRole("button", { name: /only:/ })).toBeNull();
  expect(focused()).toBe("Hidden instead");
});

test("the notice: its words alone are a live region; Undo hands the focus to its ✕, and its ✕ back to where the edit came from", async () => {
  vi.mocked(saveHidden).mockImplementation(async (id, hidden) => ({ item: detail(ITEMS.find((item) => item.id === id)!, { hidden }), changeset: 7 }));
  vi.mocked(undoChange).mockResolvedValue({} as never);
  const user = page();
  await user.click(await card("a tea set"));
  await waitFor(() => expect(panel()).not.toBeNull());
  const hide = await within(panel()!).findByRole("button", { name: "Hide" });
  await user.click(hide);
  const status = await screen.findByRole("status");
  expect(status.textContent).toBe("Hidden.");
  expect(within(status).queryByRole("button")).toBeNull();
  expect(document.activeElement).toBe(hide);
  await user.click(screen.getByRole("button", { name: "Undo" }));
  await waitFor(() => expect(status.textContent).toBe("Undone (#7)."));
  expect(undoChange).toHaveBeenCalledWith(7);
  await settle();
  expect(focused()).toBe("Dismiss");
  await user.click(screen.getByRole("button", { name: "Dismiss" }));
  await settle();
  expect(screen.queryByRole("status")).toBeNull();
  expect(document.activeElement).toBe(hide);
  await noViolations();
});

/** The server as the list sees it: the items `hidden` names leave Recent; a hide's changeset undone brings it back. */
function hidingServer(items = ITEMS) {
  const hidden = new Set<number>();
  vi.mocked(fetchItems).mockImplementation(async () => {
    const shown = items.filter((item) => !hidden.has(item.id));
    return { items: shown, total: shown.length };
  });
  vi.mocked(saveHidden).mockImplementation(async (id, hide) => {
    if (hide) hidden.add(id);
    else hidden.delete(id);
    return { item: detail(items.find((item) => item.id === id)!, { hidden: hide }), changeset: 7 };
  });
  vi.mocked(undoChange).mockImplementation(async () => (hidden.clear(), {}) as never);
}

test("an item hidden from its panel: closing it gives the focus to the card that took its place in the list", async () => {
  hidingServer();
  const user = page();
  await user.click(await card("a tea set"));
  await waitFor(() => expect(panel()).not.toBeNull());
  await user.click(await within(panel()!).findByRole("button", { name: "Hide" }));
  await waitFor(() => expect(screen.queryByRole("button", { name: /^a tea set/ })).toBeNull());
  await user.click(within(panel()!).getByRole("button", { name: "Close" }));
  await waitFor(() => expect(panel()).toBeNull());
  await settle();
  expect(focused()).toMatch(/^a paper lantern/);
  // The last card hidden: the one before it.
  await user.click(await card("a quiet harbour"));
  await waitFor(() => expect(panel()).not.toBeNull());
  await user.click(await within(panel()!).findByRole("button", { name: "Hide" }));
  await waitFor(() => expect(screen.queryByRole("button", { name: /^a quiet harbour/ })).toBeNull());
  await user.keyboard("{Escape}");
  await waitFor(() => expect(panel()).toBeNull());
  await settle();
  expect(focused()).toMatch(/^a paper lantern/);
});

test("an item hidden, its hiding undone and the notice dismissed: closing the panel gives the focus to its card, drawn anew", async () => {
  hidingServer();
  const user = page();
  await user.click(await card("a tea set"));
  await waitFor(() => expect(panel()).not.toBeNull());
  await user.click(await within(panel()!).findByRole("button", { name: "Hide" }));
  await waitFor(() => expect(screen.queryByRole("button", { name: /^a tea set/ })).toBeNull());
  await user.click(screen.getByRole("button", { name: "Undo" }));
  await card("a tea set");
  await user.click(screen.getByRole("button", { name: "Dismiss" }));
  await settle();
  await user.click(within(panel()!).getByRole("button", { name: "Close" }));
  await waitFor(() => expect(panel()).toBeNull());
  await settle();
  expect(focused()).toMatch(/^a tea set/);
});

test("the list's only item hidden: closing the panel gives the focus to the switch above the empty list", async () => {
  hidingServer(ITEMS.slice(0, 1));
  const user = page();
  await user.click(await card("a kite at dusk"));
  await waitFor(() => expect(panel()).not.toBeNull());
  await user.click(await within(panel()!).findByRole("button", { name: "Hide" }));
  await screen.findByText("Nothing here yet.");
  await user.click(within(panel()!).getByRole("button", { name: "Close" }));
  await waitFor(() => expect(panel()).toBeNull());
  await settle();
  expect(focused()).toBe("Hidden instead");
});
