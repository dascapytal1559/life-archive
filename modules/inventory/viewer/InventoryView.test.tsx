// @vitest-environment jsdom
// The Inventory page (InventoryView.tsx, Tile.tsx) over a made-up answer: the items under their statuses' headings,
// owned first, each tile named; an item with a picture shows it, from its own address, named by the item for a screen
// reader, loaded lazily, its source on its title; an item with none a tile of the same shape saying so, as one whose
// picture cannot be loaded does; what it says when the items cannot be read or there are none; and axe.

// What jsdom lacks for the seam's controls, and React's StrictMode, as the page is drawn: the SDK's start of a test.
import { installTokens } from "life-archive/sdk/testingDom.ts";
import { join } from "node:path";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import axe from "axe-core";
import { afterAll, afterEach, beforeEach, expect, test, vi } from "vitest";
import { ITEMS_URL, type InventoryItem, type ItemsAnswer } from "../wire.ts";
import { InventoryView } from "./InventoryView.tsx";

afterAll(installTokens([join(import.meta.dirname, "inventory.tokens.css")]));

const picture = (n: number) => ({ url: `/life-archive/api/m/inventory/pictures/${String(n).repeat(64)}.png`, source: `https://example.com/made-up/${n}.png` });
const item = (id: number, fields: Partial<InventoryItem>): InventoryItem => ({ id, what: "thing", brand: null, model: null, domain: "home", status: "owned", owner: null, toldAt: id, setup: null, into: null, via: null, at: null, rank: null, picture: null, ...fields });
const ANSWER: ItemsAnswer = {
  items: [
    item(1, { what: "rice cooker", brand: "Examplecraft", model: "R5 induction", domain: "kitchen", picture: picture(1) }),
    item(4, { what: "hatchback", brand: "Fictimotors", model: "2015 sport", domain: "car" }),
    item(3, { what: "chef's knife", domain: "kitchen", status: "wanted" }),
    item(6, { what: "small hatchback", brand: "Samplemotive", domain: "car", owner: "Mira" }),
    item(5, { what: "road bike", brand: "Velosample", domain: "outdoors", status: "gone", picture: picture(2) }),
  ],
  setups: [],
};

let answer: () => Response;

beforeEach(() => {
  answer = () => new Response(JSON.stringify(ANSWER), { status: 200, headers: { "content-type": "application/json" } });
  vi.stubGlobal("fetch", vi.fn(async (url: string) => (url === ITEMS_URL ? answer() : new Response("{}", { status: 404 }))));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/** The page drawn inside the skin's root, as the console draws it. */
const page = () => render(<div data-skin="console" data-theme="light"><InventoryView /></div>);

test("lists the items under their statuses' headings, each tile named, those with no picture saying so", async () => {
  const { container } = page();
  expect(await screen.findByText("5 things, 2 with a picture.")).toBeTruthy();
  const groups = screen.getAllByRole("region");
  expect(groups.map((group) => group.getAttribute("aria-label"))).toEqual(["Owned", "Wanted", "Once had", "Someone else's"]);
  expect(within(groups[0]!).getAllByRole("listitem").map((tile) => tile.querySelector(".inv-tile__name")!.textContent)).toEqual(["Examplecraft R5 induction", "Fictimotors 2015 sport"]);
  expect(within(groups[1]!).getByText("chef's knife")).toBeTruthy();
  expect(within(groups[2]!).getByText("Velosample road bike")).toBeTruthy();
  expect(within(groups[3]!).getByText("Samplemotive small hatchback")).toBeTruthy();
  expect(within(groups[3]!).getByText("Mira's, car")).toBeTruthy();
  expect(screen.getAllByText("No picture yet")).toHaveLength(3);
  const results = await axe.run(container, { rules: { "color-contrast": { enabled: false } } });
  expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html).join(" | ")}`)).toEqual([]);
});

test("shows a picture from its own address, named by its item, loaded lazily, its source on its title", async () => {
  page();
  const cooker = (await screen.findByRole("img", { name: "Examplecraft R5 induction" })) as HTMLImageElement;
  expect(cooker.getAttribute("src")).toBe(picture(1).url);
  expect(cooker.getAttribute("loading")).toBe("lazy");
  expect(cooker.closest("figure")!.getAttribute("title")).toBe("Picture: https://example.com/made-up/1.png");
  expect(screen.getByRole("img", { name: "Velosample road bike" }).getAttribute("src")).toBe(picture(2).url);
});

test("falls back to the empty tile when a picture cannot be loaded", async () => {
  page();
  const cooker = await screen.findByRole("img", { name: "Examplecraft R5 induction" });
  fireEvent.error(cooker);
  expect(screen.queryByRole("img", { name: "Examplecraft R5 induction" })).toBeNull();
  expect(screen.getByText("The picture could not be shown")).toBeTruthy();
  expect(screen.getByText("Examplecraft R5 induction")).toBeTruthy();
});

test("says when the items cannot be read, and when there are none", async () => {
  answer = () => new Response(JSON.stringify({ error: "the made-up archive is closed" }), { status: 503 });
  page();
  expect(await screen.findByText("The inventory could not be read: the made-up archive is closed")).toBeTruthy();
  cleanup();
  answer = () => new Response(JSON.stringify({ items: [] }), { status: 200 });
  page();
  expect(await screen.findByText(/^Nothing in the inventory yet/)).toBeTruthy();
});
