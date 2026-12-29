// @vitest-environment jsdom
// The Inventory page's Setups tab (SetupsView.tsx, Desk.tsx, SetupList.tsx, arrange.ts) over a made-up answer: each
// setup under its heading, its owned things on the desk (a gone one not, what plugged into it loose); by default no link
// shown anywhere; with its links shown each card telling a screen reader what it plugs into, each cable's words on the
// desk, a press lighting a thing and its cable, and on a phone its row in the list of what plugs into what, the desk
// without names and with no Arrange; Arrange moves the
// focused thing by its keys and a dragged one by the pointer, each kept by a PUT of its places, Undo putting the last
// back and a refusal saying why; what it says with no setup; and axe, read and arranging.

import { installTokens } from "life-archive/sdk/testingDom.ts";
import { join } from "node:path";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import axe from "axe-core";
import { afterAll, afterEach, beforeEach, expect, test, vi } from "vitest";
import { ITEMS_URL, placesUrl, type InventoryItem, type ItemsAnswer, type Place } from "../wire.ts";
import { SetupsView } from "./SetupsView.tsx";

afterAll(installTokens([join(import.meta.dirname, "inventory.tokens.css")]));

const spot = (across: number, back: number, wide: number, tall?: number): Place[] => [{ across, back, wide, ...(tall === undefined ? {} : { tall }) }];
const item = (id: number, fields: Partial<InventoryItem>): InventoryItem => ({ id, what: "thing", brand: null, model: null, domain: "tech", status: "owned", owner: null, toldAt: id, setup: "desk", into: null, via: null, at: null, rank: null, picture: null, ...fields });

/** The made-up desk, a gone hub with a lamp still on it, and a rice cooker in no setup. */
const ITEMS: InventoryItem[] = [
  item(1, { what: "laptop", brand: "Samplebyte", model: "14 M2", at: spot(0.92, 0.5, 0.14, 0.75) }),
  item(2, { what: "docking station", brand: "Fictiport", model: "D9", into: 1, via: "Thunderbolt 4", at: spot(0.64, 0.36, 0.1, 0.5) }),
  item(3, { what: "screen", brand: "Examplevision", model: "32 4K", into: 2, via: "DisplayPort", at: [{ across: 0.5, back: 0.1, wide: 0.38, up: 0.18, tall: 0.5625 }] }),
  item(4, { what: "studio speakers (pair)", brand: "Sampletone", model: "S5", into: 2, via: "3.5 mm audio", at: [...spot(0.19, 0.1, 0.1, 1.333), ...spot(0.8, 0.1, 0.1, 1.333)] }),
  item(5, { what: "mouse", brand: "Samplebyte", model: "glide", into: 1, via: "Bluetooth", at: spot(0.7, 0.82, 0.055, 0.5) }),
  item(6, { what: "microphone", brand: "Examplecraft", model: "M1 (cardioid)", into: 2, via: "USB" }),
  item(7, { what: "hub", brand: "Fictiport", model: "H2", status: "gone", at: spot(0.3, 0.4, 0.08) }),
  item(8, { what: "lamp", brand: "Samplewares", model: "L1", into: 7, via: "USB", at: spot(0.05, 0.2, 0.06) }),
  item(9, { what: "rice cooker", brand: "Examplecraft", model: "R5", domain: "kitchen", setup: null }),
];

/** The desk drawn arranged, as he set it; every other setup is a list. */
const LOOKS: ItemsAnswer["setups"] = [{ setup: "desk", size: 1, view: "arranged", order: 1 }];

let kept: InventoryItem[];
let written: Array<{ id: number; at: Place[] | null }>;
let refuse: string | null;

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

async function route(url: string, init?: RequestInit): Promise<Response> {
  if (url === ITEMS_URL && (init?.method ?? "GET") === "GET") return json({ items: kept, setups: LOOKS } satisfies ItemsAnswer);
  const match = /\/items\/(\d+)\/at$/.exec(url);
  if (match !== null && init?.method === "PUT") {
    const id = Number(match[1]);
    expect(url).toBe(placesUrl(id));
    expect(new Headers(init.headers).get("content-type")).toBe("application/json");
    const { at } = JSON.parse(String(init.body)) as { at: Place[] | null };
    written.push({ id, at });
    if (refuse !== null) return json({ error: refuse }, 400);
    kept = kept.map((one) => (one.id === id ? { ...one, at } : one));
    return json({ items: kept, setups: LOOKS } satisfies ItemsAnswer);
  }
  return json({}, 404);
}

/** Whether the window is a phone's (the console's break, useNarrow's query). */
function onPhone(phone: boolean) {
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: phone && query === "(max-width: 899px)", media: query, addEventListener() {}, removeEventListener() {} }));
}

beforeEach(() => {
  kept = ITEMS;
  written = [];
  refuse = null;
  vi.stubGlobal("fetch", vi.fn(route));
  onPhone(false);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function page(links?: boolean) {
  render(
    <main>
      <SetupsView links={links} />
    </main>,
  );
  await screen.findByRole("heading", { name: "Desk 7" });
}

const desk = () => screen.getByRole("region", { name: "Desk" });
const card = (name: string | RegExp) => within(desk()).getByRole("button", { name });
const cardItem = (name: string | RegExp) => card(name).closest("li")!;

async function noViolations() {
  const result = await axe.run(document.body, { rules: { "color-contrast": { enabled: false } } });
  expect(result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
}

test("with its links shown, draws each owned thing of the setup on its desk, saying what it plugs into, a gone one not, and each cable's words", async () => {
  await page(true);
  expect(screen.getByText("1 setup, 7 things, 1 not placed yet, 1 more in Miscellaneous.")).toBeTruthy();
  expect(card("Fictiport D9, plugs into Samplebyte 14 M2 by Thunderbolt 4")).toBeTruthy();
  expect(card("Samplebyte 14 M2, plugs into nothing; 2 things plug into it").getAttribute("title")).toBe("Samplebyte 14 M2");
  expect(card("Sampletone S5, 1 of 2, plugs into Fictiport D9 by 3.5 mm audio")).toBeTruthy();
  expect(card("Sampletone S5, 2 of 2, plugs into Fictiport D9 by 3.5 mm audio")).toBeTruthy();
  // The name up to its first bracket on the card, the whole on its title.
  expect(card("Examplecraft M1, not placed yet, plugs into Fictiport D9 by USB").getAttribute("title")).toBe("Examplecraft M1 (cardioid)");
  expect(card("Samplewares L1, plugs into nothing on this desk")).toBeTruthy();
  expect(within(desk()).queryByRole("button", { name: /Fictiport H2/ })).toBeNull();
  expect(within(desk()).queryByRole("button", { name: /Examplecraft R5/ })).toBeNull();
  expect([...desk().querySelectorAll(".inv-desk__via")].map((words) => words.textContent).sort()).toEqual(["3.5 mm audio", "Bluetooth", "DisplayPort", "Thunderbolt 4", "USB"]);
  expect(desk().querySelector(".inv-desk__waiting")!.textContent).toBe("Not placed yet");
  expect(desk().querySelector(".inv-desk__list")).toBeNull();
  await noViolations();
});

test("with its links shown, lights a pressed thing and its own cable, and a second press puts it out", async () => {
  await page(true);
  const dock = card(/^Fictiport D9/);
  fireEvent.click(dock);
  expect(dock.getAttribute("aria-pressed")).toBe("true");
  expect(cardItem(/^Fictiport D9/).hasAttribute("data-lit")).toBe(true);
  expect(desk().querySelectorAll(".inv-desk__cable--lit")).toHaveLength(1);
  expect(desk().querySelectorAll(".inv-desk__plugs--lit")).toHaveLength(1);
  fireEvent.click(dock);
  expect(dock.getAttribute("aria-pressed")).toBe("false");
  expect(desk().querySelectorAll(".inv-desk__cable--lit")).toHaveLength(0);
});

test("with its links shown, on a phone draws the desk without names and with no Arrange, the list under it in the order of what plugs into what, a tap lighting its row", async () => {
  onPhone(true);
  await page(true);
  expect(desk().querySelector(".inv-desk__name")).toBeNull();
  expect(desk().querySelector(".inv-desk__via")).toBeNull();
  expect(within(desk()).queryByRole("button", { name: "Arrange" })).toBeNull();
  const rows = [...desk().querySelectorAll(".inv-desk__row")];
  expect(rows.map((row) => [row.querySelector(".inv-desk__row-name")!.textContent, row.querySelector(".inv-desk__row-via")!.textContent])).toEqual([
    ["Samplebyte 14 M2", "2 things plug into it"],
    ["Fictiport D9", "Thunderbolt 4 into Samplebyte 14 M2"],
    ["Examplevision 32 4K", "DisplayPort into Fictiport D9"],
    ["Sampletone S5 ×2", "3.5 mm audio into Fictiport D9"],
    ["Examplecraft M1", "USB into Fictiport D9"],
    ["Samplebyte glide", "Bluetooth into Samplebyte 14 M2"],
    ["Samplewares L1", "Plugs into nothing on this desk"],
  ]);
  fireEvent.click(card(/^Samplebyte glide/));
  expect(rows[5]!.classList.contains("inv-desk__row--lit")).toBe(true);
  expect(rows.filter((row) => row.classList.contains("inv-desk__row--lit"))).toHaveLength(1);
  await noViolations();
});

// The owner asked for what plugs into what to be taken off the desk for now, its links still kept.
test("by default shows no link: no cable, plug or cable's words, no link in what a card says, and the phone's list in the order filed with no link under a name", async () => {
  await page();
  expect(desk().querySelector(".inv-desk__cable, .inv-desk__plugs, .inv-desk__via")).toBeNull();
  expect(card("Fictiport D9")).toBeTruthy();
  expect(card("Sampletone S5, 2 of 2")).toBeTruthy();
  expect(card("Examplecraft M1, not placed yet")).toBeTruthy();
  expect(card("Samplewares L1")).toBeTruthy();
  fireEvent.click(card("Fictiport D9"));
  expect(cardItem("Fictiport D9").hasAttribute("data-lit")).toBe(true);
  await noViolations();
  cleanup();
  onPhone(true);
  await page();
  expect(desk().querySelector(".inv-desk__cable, .inv-desk__plugs, .inv-desk__via, .inv-desk__row-via")).toBeNull();
  expect(card("Samplebyte glide")).toBeTruthy();
  const names = [...desk().querySelectorAll(".inv-desk__row-name")].map((name) => name.textContent);
  expect(names).toEqual(["Samplebyte 14 M2", "Fictiport D9", "Examplevision 32 4K", "Sampletone S5 ×2", "Samplebyte glide", "Examplecraft M1", "Samplewares L1"]);
});

test("arranges the focused thing by its keys, keeps it a moment after the last, and Undo puts it back", async () => {
  await page();
  fireEvent.click(within(desk()).getByRole("button", { name: "Arrange" }));
  expect(within(desk()).getByRole("button", { name: "Undo" }).getAttribute("aria-disabled")).toBe("true");
  const dock = card(/^Fictiport D9/);
  expect(dock.getAttribute("aria-describedby")).toBe(desk().querySelector(".inv-desk__how")!.id);
  expect(dock.hasAttribute("aria-pressed")).toBe(false);
  await noViolations();
  dock.focus();
  fireEvent.keyDown(dock, { key: "ArrowRight" });
  fireEvent.keyDown(dock, { key: "ArrowDown", shiftKey: true });
  fireEvent.keyDown(dock, { key: "+" });
  expect(written).toEqual([]);
  await waitFor(() => expect(written).toHaveLength(1), { timeout: 2000 });
  const [moved] = written[0]!.at!;
  expect(written[0]!.id).toBe(2);
  expect(moved!.across).toBeCloseTo(0.65);
  expect(moved!.back).toBeCloseTo(0.41);
  expect(moved!.wide).toBeCloseTo(0.105);
  expect(moved!.tall).toBe(0.5);
  expect(document.activeElement).toBe(card(/^Fictiport D9/));
  const undo = within(desk()).getByRole("button", { name: "Undo" });
  await waitFor(() => expect(undo.getAttribute("aria-disabled")).toBeNull());
  fireEvent.click(undo);
  await waitFor(() => expect(written).toHaveLength(2));
  expect(written[1]).toEqual({ id: 2, at: spot(0.64, 0.36, 0.1, 0.5) });
  fireEvent.click(within(desk()).getByRole("button", { name: "Done" }));
  expect(within(desk()).getByRole("button", { name: "Arrange" })).toBeTruthy();
  expect(desk().querySelector(".inv-desk__handle")).toBeNull();
});

test("arranges a dragged thing, its old place a ring until let go, kept as he lets go; a thing waiting gets its first place", async () => {
  await page();
  fireEvent.click(within(desk()).getByRole("button", { name: "Arrange" }));
  const mouse = cardItem(/^Samplebyte glide/);
  // jsdom's pointer events are no primary pointer's unless told so; a mouse's always is.
  fireEvent.pointerDown(mouse, { clientX: 100, clientY: 100, button: 0, isPrimary: true });
  fireEvent.pointerMove(mouse, { clientX: 140, clientY: 80 });
  expect(mouse.hasAttribute("data-moving")).toBe(true);
  expect(desk().querySelector(".inv-desk__was")).not.toBeNull();
  fireEvent.pointerUp(mouse);
  await waitFor(() => expect(written).toHaveLength(1));
  const [moved] = written[0]!.at!;
  expect(moved!.across).toBeGreaterThan(0.7);
  expect(moved!.back).toBeLessThan(0.82);
  expect(desk().querySelector(".inv-desk__was")).toBeNull();
  const mic = cardItem(/^Examplecraft M1/);
  expect(mic.querySelector(".inv-desk__handle")).toBeNull();
  fireEvent.pointerDown(mic, { clientX: 300, clientY: 500, button: 0, isPrimary: true });
  fireEvent.pointerMove(mic, { clientX: 300, clientY: 200 });
  fireEvent.pointerUp(mic);
  await waitFor(() => expect(written).toHaveLength(2));
  expect(written[1]!.id).toBe(6);
  expect(written[1]!.at).toHaveLength(1);
  expect(written[1]!.at![0]!.back).toBeLessThanOrEqual(1);
  await waitFor(() => expect(screen.getByText("1 setup, 7 things, 1 more in Miscellaneous.")).toBeTruthy());
});

test("says why a place could not be kept, and draws the thing where the archive has it", async () => {
  await page();
  fireEvent.click(within(desk()).getByRole("button", { name: "Arrange" }));
  refuse = "item 2 is in no setup, so it has no desk to stand on";
  const dock = cardItem(/^Fictiport D9/);
  const before = dock.style.left;
  fireEvent.pointerDown(dock, { clientX: 100, clientY: 100, button: 0, isPrimary: true });
  fireEvent.pointerMove(dock, { clientX: 160, clientY: 100 });
  expect(dock.style.left).not.toBe(before);
  fireEvent.pointerUp(dock);
  expect(await within(desk()).findByText("The place could not be kept: item 2 is in no setup, so it has no desk to stand on")).toBeTruthy();
  await waitFor(() => expect(cardItem(/^Fictiport D9/).style.left).toBe(before));
});

// His ask that setups be the page's main view: in his order, only the desk arranged, every other setup a list of the
// Things tab's tiles, and Miscellaneous holding everything else (24 December 2026); then that a list keeps the
// order he gives its things (his coffee: the NitroPress, the grinder, then the machine) and that the Wish list be its
// own category (24 December 2026); then that the Wish list be at the bottom, apart from the rest (27 December 2026).
test("draws the setups in his order, a list one as tiles in his order saying whose a thing is, then Miscellaneous with what he has in no setup, then the Wish list with all he wants, nothing gone", async () => {
  kept = [
    ...ITEMS,
    item(10, { what: "espresso machine", brand: "Samplebrew", model: "B1", domain: "kitchen", setup: "coffee", rank: 2, at: spot(0.3, 0.5, 0.2) }),
    item(11, { what: "grinder", brand: "Samplebrew", model: "G2", domain: "kitchen", setup: "coffee", rank: 1 }),
    item(12, { what: "hatchback", brand: "Fictimotors", model: "2015 sport", domain: "car", setup: "garage" }),
    item(13, { what: "small hatchback", brand: "Samplemotive", model: "2022 city", domain: "car", owner: "Mira", setup: "garage" }),
    item(14, { what: "3D printer", brand: "Exampleforge", model: "P1", domain: "tech", status: "wanted", setup: null }),
    item(15, { what: "kettle", brand: "Samplewares", model: "K0", domain: "kitchen", status: "gone", setup: null }),
    item(16, { what: "second screen", brand: "Examplevision", model: "27", status: "wanted", setup: "desk" }),
  ];
  vi.stubGlobal("fetch", vi.fn(async () => json({ items: kept, setups: [...LOOKS, { setup: "coffee", size: 0.5, view: "list", order: 2 }] } satisfies ItemsAnswer)));
  await page();
  expect(screen.getAllByRole("heading", { level: 2 }).map((heading) => heading.textContent)).toEqual(["Desk 7", "Coffee 2", "Garage 2", "Miscellaneous 1", "Wish list 2"]);
  const tiles = (setup: string) =>
    [...screen.getByRole("region", { name: setup }).querySelectorAll(".inv-tile")].map((tile) => [tile.querySelector(".inv-tile__name")!.textContent, tile.querySelector(".inv-tile__place")!.textContent]);
  expect(tiles("Coffee")).toEqual([
    ["Samplebrew G2", "kitchen"],
    ["Samplebrew B1", "kitchen"],
  ]);
  expect(screen.getByRole("region", { name: "Coffee" }).querySelector(".inv-desk__scene")).toBeNull();
  expect(tiles("Garage")).toEqual([
    ["Fictimotors 2015 sport", "car"],
    ["Samplemotive 2022 city", "Mira's, car"],
  ]);
  expect(tiles("Wish list")).toEqual([
    ["Exampleforge P1", "tech"],
    ["Examplevision 27", "tech"],
  ]);
  expect(tiles("Miscellaneous")).toEqual([["Examplecraft R5", "kitchen"]]);
  expect(screen.getByText("3 setups, 11 things, 1 not placed yet, 1 more in Miscellaneous, 2 on the Wish list.")).toBeTruthy();
  await noViolations();
});

test("says how to make a setup when there is none, and that the inventory could not be read when it cannot", async () => {
  kept = [ITEMS[8]!];
  render(<SetupsView />);
  expect(await screen.findByText(/No setup yet: tell an agent how your things work together/)).toBeTruthy();
  cleanup();
  vi.stubGlobal("fetch", vi.fn(async () => json({ error: "made-up failure" }, 500)));
  await act(async () => void render(<SetupsView />));
  expect(await screen.findByText("The inventory could not be read: made-up failure")).toBeTruthy();
});
