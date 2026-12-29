// @vitest-environment jsdom
// The Photos page's controls (PhotosSection.tsx), on the made-up library alone (fixtures/madeUp.ts, through the
// server's own index of it) with the drawn Cloud stood in for, so no picture is loaded, decoded or measured: Arrange by
// (one radio group, one Tab stop, the arrows choosing, its keys said), the page's keys giving way to a control and to a
// layer that is not the page's own, the zoom buttons, a photo's card (a sheet beside the Cloud: named, the focus in as it
// opens and back to the Cloud as it closes, its ✕ and Escape, the page's keys still the page's inside it), the note
// under the pointer (hidden from a screen reader), the Cloud's palette read from the skin's token files and told to it
// again as the look changes, the Cloud as one Tab stop of its own keys (each key, the order they step in, what is said,
// the card and the focus), what it says while no photos are shown (the archive's own load under way, waiting for macOS's
// question, or failed and why), and axe. The page is drawn inside a skin's root, as the console draws it.

// What jsdom lacks for the seam's controls, and React's StrictMode, as the page is drawn: the SDK's start of a test.
import { installTokens, readTokens } from "life-archive/sdk/testingDom.ts";
import { join } from "node:path";
import { act, cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { afterAll, afterEach, beforeEach, expect, test, vi } from "vitest";
import { LOCALE, type Aspect } from "life-archive/sdk/viewer.ts";
import { showMadeUp } from "../fixtures/madeUp.ts";
import { PhotoMemory } from "../server/memory.ts";
import { KINDS, type PhotosIndex } from "../wire.ts";
import { CLOUD_COLOURS, CLOUD_NUMBERS, cloudPalette, type CloudEvents } from "./cloud.ts";
import { stepped, timeOrder, type StepKey } from "./order.ts";
import { LoadState, photosViews, pointText, SAY_AFTER } from "./PhotosSection.tsx";

/** The token files the page imports: the console's, and the Photos page's own. */
const TOKEN_FILES = [join(import.meta.dirname, "photos.tokens.css")];
afterAll(installTokens(TOKEN_FILES));

// The Cloud stood in for (the palette's arithmetic, cloudPalette, is its own): what the page asks of it, and the events
// it was given to tell the page with.
const stand = vi.hoisted(() => {
  const made: Array<{ events: unknown; destroyed: boolean }> = [];
  return { made };
});
vi.mock("./cloud.ts", async (original) => ({
  ...(await original<typeof import("./cloud.ts")>()),
  Cloud: class {
    events: unknown;
    destroyed = false;
    show = vi.fn();
    zoomBy = vi.fn();
    fit = vi.fn();
    mark = vi.fn();
    point = vi.fn();
    setPalette = vi.fn();
    /** The photo drawn nearest the middle: where the keyboard starts. */
    middle = vi.fn(() => 4);
    constructor(_parts: unknown, _data: unknown, events: unknown) {
      this.events = events;
      stand.made.push(this);
    }
    destroy() {
      this.destroyed = true;
    }
  },
}));
type Mock = ReturnType<typeof vi.fn>;
/** The Cloud the page holds now (StrictMode makes one, destroys it and makes another). */
const cloud = () => {
  const now = stand.made.filter((one) => !one.destroyed).at(-1)!;
  return now as typeof now & { events: CloudEvents; show: Mock; zoomBy: Mock; fit: Mock; mark: Mock; point: Mock; setPalette: Mock; middle: Mock };
};

/** Twelve made-up photographs, as the server indexes them, said to have their colours worked out (so all three arrangements show), the sixth said to be in his Hidden album. */
const HIDDEN_SLOT = 5;
function madeUpIndex(): PhotosIndex {
  const memory = new PhotoMemory();
  showMadeUp(memory, 12, false, 1);
  const index = memory.index();
  return { ...index, colour: true, hidden: index.hidden.map((_, slot) => (slot === HIDDEN_SLOT ? 1 : 0)) };
}
const INDEX = madeUpIndex();

beforeEach(() => {
  stand.made.length = 0;
  history.replaceState(null, "", "/life-archive/photos/cloud");
  vi.stubGlobal("fetch", async (url: string) => {
    if (url.endsWith("/index")) return Response.json(INDEX);
    // The colours asked for: bytes of nothing, which the stood-in Cloud never reads.
    if (url.includes("/colours")) return new Response(new Uint8Array(INDEX.taken.length * 3));
    // A photo at full size: bytes that are no picture, made an address that is never loaded.
    if (url.includes("/full/")) return new Response("not a picture");
    return new Response(null, { status: 404 });
  });
  URL.createObjectURL = () => "blob:made-up";
  URL.revokeObjectURL = () => {};
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/** Two frames: the sheet takes the focus, and gives it back, once the page has settled. */
const settled = () => act(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));

/** The page drawn on the made-up library inside a skin's root (the console's, by day), once the Cloud is made. */
async function page() {
  const root = document.body.appendChild(document.createElement("div"));
  root.className = "console";
  root.dataset.skin = "console";
  root.dataset.theme = "light";
  // The view takes the aspect it is drawn under, which the Cloud never reads.
  const Cloud = photosViews()[0]!.component;
  render(<Cloud aspect={{} as Aspect} />, { container: root });
  await screen.findByRole("radiogroup", { name: "Arrange by" });
  await settled();
  return { user: userEvent.setup(), container: root, root };
}

const radio = (name: string) => screen.getByRole("radio", { name });
const canvas = () => document.querySelector("canvas")!;
const card = () => screen.queryByRole("dialog");
const focused = () => document.activeElement;
/** Opens photo `slot`'s card as a tap on the Cloud does: the Cloud takes the press, then tells the page. */
async function tap(user: ReturnType<typeof userEvent.setup>, slot: number) {
  await user.click(canvas());
  act(() => cloud().events.chosen(slot));
  await settled();
}
/** A layer over the page that is not the page's own (Jump to): a popover holding a button, which takes the focus. */
function otherLayer(): { layer: HTMLElement; inside: HTMLButtonElement } {
  const layer = document.body.appendChild(document.createElement("div"));
  layer.setAttribute("popover", "manual");
  const inside = layer.appendChild(Object.assign(document.createElement("button"), { textContent: "Go" }));
  inside.focus();
  return { layer, inside };
}
/** What photo `slot` is, as the card is named. */
const kindOf = (slot: number) => {
  const kind = KINDS[INDEX.kind[slot]!];
  return kind === "video" ? "Video" : kind === "live" ? `Live ${"Photo"}` : "Photo";
};
/** Where photo `slot` was taken, as the library says it, or what the card says without. */
const placeOf = (slot: number) => (INDEX.place[slot]! >= 0 ? INDEX.places[INDEX.place[slot]!]! : "No location");
/** The day photo `slot` was taken, as the page writes it (the made-up library keeps each camera's clock). */
const whenOf = (slot: number) => {
  const zone = INDEX.zone[slot] ?? null, at = new Date(INDEX.taken[slot]! + (zone ?? 0) * 60_000);
  return at.toLocaleDateString(LOCALE, { weekday: "short", day: "numeric", month: "short", year: "numeric", ...(zone !== null ? { timeZone: "UTC" } : {}) });
};

test("Arrange by is one radio group with one Tab stop, on the arrangement the address asks for, each choice's key said", async () => {
  history.replaceState(null, "", "/life-archive/photos/cloud?view=globe");
  const { user } = await page();
  const group = screen.getByRole("radiogroup", { name: "Arrange by" });
  expect(group.getAttribute("data-part")).toBe("photos-seg");
  expect(within(group).getAllByRole("radio").map((one) => one.textContent)).toEqual(["Rings", "Globe", "Colour"]);
  expect(within(group).getAllByRole("radio").map((one) => one.getAttribute("aria-keyshortcuts"))).toEqual(["1", "2", "3"]);
  expect(radio("Globe").getAttribute("aria-checked")).toBe("true");
  expect(radio("Globe").hasAttribute("data-checked")).toBe(true);
  expect(radio("Rings").hasAttribute("data-checked")).toBe(false);
  // The Cloud is the first Tab stop, then the arrangement chosen, then the zoom.
  await user.tab();
  expect(focused()).toBe(canvas());
  await user.tab();
  expect(focused()).toBe(radio("Globe"));
  await user.tab();
  expect(focused()).toBe(screen.getByRole("button", { name: "Closer" }));
});

test("the arrows move along the arrangements and choose as they go, wrapping, the address and the Cloud told", async () => {
  const { user } = await page();
  expect(radio("Rings").getAttribute("aria-checked")).toBe("true");
  await user.tab();
  await user.tab();
  await user.keyboard("{ArrowRight}");
  expect(focused()).toBe(radio("Globe"));
  expect(radio("Globe").getAttribute("aria-checked")).toBe("true");
  expect(cloud().show).toHaveBeenLastCalledWith("globe");
  expect(new URLSearchParams(location.search).get("view")).toBe("globe");
  await user.keyboard("{ArrowLeft}{ArrowLeft}");
  expect(focused()).toBe(radio("Colour"));
  expect(cloud().show).toHaveBeenLastCalledWith("colour");
  expect(canvas().getAttribute("aria-label")).toBe("12 photos by colour");
  // The arrows were the group's: the Cloud's keyboard went to no photo (the Cloud only told it has none, as it lost the focus).
  expect(cloud().point.mock.calls).toEqual([[-1]]);
  // A press chooses too; the digit keys are not the arrows' (an arrow is the group's, not the page's).
  await user.click(radio("Rings"));
  expect(cloud().show).toHaveBeenLastCalledWith("rings");
  expect(cloud().show).toHaveBeenCalledTimes(4);
});

test("the page's keys: 1 to 3 arrange, + and = come closer, − goes further, wherever no control or layer has the key", async () => {
  const { user } = await page();
  await user.keyboard("2");
  expect(radio("Globe").getAttribute("aria-checked")).toBe("true");
  expect(cloud().show).toHaveBeenLastCalledWith("globe");
  await user.keyboard("3");
  expect(cloud().show).toHaveBeenLastCalledWith("colour");
  await user.keyboard("4");
  expect(cloud().show).toHaveBeenCalledTimes(2);
  await user.keyboard("+=-");
  expect(cloud().zoomBy.mock.calls).toEqual([[0.7], [0.7], [1.4]]);
  // Held with Command: the browser's.
  await user.keyboard("{Meta>}1{/Meta}");
  expect(cloud().show).toHaveBeenCalledTimes(2);
  // In a field, and in a layer over the page (Jump to), a key is theirs.
  const field = document.body.appendChild(document.createElement("textarea"));
  field.focus();
  await user.keyboard("1-");
  const { layer } = otherLayer();
  await user.keyboard("1+");
  expect(cloud().show).toHaveBeenCalledTimes(2);
  expect(cloud().zoomBy).toHaveBeenCalledTimes(3);
  field.remove();
  layer.remove();
});

test("the zoom buttons are buttons, each named and with its key said", async () => {
  const { user } = await page();
  const closer = screen.getByRole("button", { name: "Closer" }), further = screen.getByRole("button", { name: "Further" }), all = screen.getByRole("button", { name: "Show it all" });
  expect([closer, further, all].map((one) => one.getAttribute("type"))).toEqual(["button", "button", "button"]);
  expect([closer, further, all].map((one) => one.getAttribute("aria-keyshortcuts"))).toEqual(["+", "-", null]);
  await user.click(closer);
  await user.click(further);
  await user.click(all);
  expect(cloud().zoomBy.mock.calls).toEqual([[0.6], [1.7]]);
  expect(cloud().fit).toHaveBeenCalledTimes(1);
  // Each keeps the focus it was pressed with.
  expect(focused()).toBe(all);
});

test("the Cloud is one Tab stop, something operated rather than a picture, named by what it shows, its keys said", async () => {
  await page();
  const it = screen.getByRole("application", { name: "12 photos as rings, a year each" });
  expect(it).toBe(canvas());
  expect(it.tabIndex).toBe(0);
  expect(it.getAttribute("aria-roledescription")).toBe("photo cloud");
  const keys = document.getElementById(it.getAttribute("aria-describedby")!)!;
  expect(keys.textContent).toBe("← and → step through the photos in time, ↑ and ↓ a year back and on, Home and End go to the first and the last, and Enter or Space opens the photo.");
  // Unseen: for a screen reader alone, as is the line that says the photo reached (empty until a key).
  expect(keys.className).toBe("photos-unseen");
  const said = screen.getByRole("status");
  expect(said.className).toBe("photos-unseen");
  expect(said.textContent).toBe("");
});

test("the Cloud's palette is the skin's tokens where it sits, told to it again as the look changes, with no reload", async () => {
  const { root } = await page();
  const tokens = readTokens(TOKEN_FILES);
  const paletteOf = (look: "light" | "dark") => cloudPalette(tokens.colours(CLOUD_COLOURS, look), tokens.numbers(CLOUD_NUMBERS, look));
  expect(cloud().setPalette).toHaveBeenLastCalledWith(paletteOf("light"));
  const told = cloud().setPalette.mock.calls.length;
  root.dataset.theme = "dark";
  await settled();
  expect(cloud().setPalette).toHaveBeenCalledTimes(told + 1);
  expect(cloud().setPalette).toHaveBeenLastCalledWith(paletteOf("dark"));
  expect(cloud().setPalette.mock.lastCall![0]).toMatchObject({ ground: [0, 0, 0], glow: 1, inkMix: 0 });
  // An attribute that is not the look's or the skin's tells it nothing.
  root.setAttribute("aria-busy", "true");
  await settled();
  expect(cloud().setPalette).toHaveBeenCalledTimes(told + 1);
});

test("a photo's card is a sheet beside the Cloud, named by what the photo is, the focus going into it", async () => {
  const { user } = await page();
  expect(card()).toBeNull();
  await tap(user, 3);
  const sheet = screen.getByRole("dialog", { name: kindOf(3) });
  expect(sheet.getAttribute("data-part")).toBe("photos-card");
  expect(sheet.getAttribute("data-side")).toBe("right");
  expect(sheet.hasAttribute("aria-modal")).toBe(false);
  expect(sheet.contains(focused())).toBe(true);
  expect(within(sheet).getByText(placeOf(3), { exact: false })).toBeTruthy();
  // Every photo of his is sensitive (server/privacy/policy.ts): which agents see one is the policy's to say, no more.
  expect(within(sheet).getByText(/An outside agent sees it only once you approve this very photo/)).toBeTruthy();
  // Another photo tapped: the same card, now its; one of his Hidden album says so.
  await tap(user, HIDDEN_SLOT);
  expect(screen.getByRole("dialog", { name: kindOf(HIDDEN_SLOT) })).toBe(sheet);
  expect(within(sheet).getByText(placeOf(HIDDEN_SLOT), { exact: false })).toBeTruthy();
  expect(within(sheet).getByText(/In your Hidden album/)).toBeTruthy();
});

test("its ✕ closes it, the Cloud told, and the focus goes back to the Cloud where the photo was tapped", async () => {
  const { user } = await page();
  await tap(user, 2);
  await user.click(within(card()!).getByRole("button", { name: "Close" }));
  await settled();
  expect(card()).toBeNull();
  expect(cloud().mark).toHaveBeenLastCalledWith(-1);
  expect(focused()).toBe(canvas());
  // The keyboard is now on the photo tapped: ringed, and the next key steps from it.
  expect(cloud().point).toHaveBeenLastCalledWith(2);
  await user.keyboard("{ArrowRight}");
  expect(cloud().point).toHaveBeenLastCalledWith(ORDER.slots[ORDER.place[2]! + 1]);
});

test("a pointer's press on the Cloud leaves the keyboard's photo unringed: only the keyboard's focus points at it", async () => {
  const { user } = await page();
  await tap(user, 2);
  await user.click(within(card()!).getByRole("button", { name: "Close" }));
  await settled();
  act(() => canvas().blur());
  cloud().point.mockClear();
  // A browser's pointer focus is no :focus-visible one (jsdom's always is).
  const matches = Element.prototype.matches;
  const pressed = vi.spyOn(canvas(), "matches").mockImplementation(function (this: Element, selector: string) {
    return selector === ":focus-visible" ? false : matches.call(this, selector);
  });
  act(() => canvas().focus());
  expect(focused()).toBe(canvas());
  expect(cloud().point).not.toHaveBeenCalledWith(2);
  pressed.mockRestore();
});

test("Escape in the card closes it, the focus back on the Cloud; the page's keys still the page's in it", async () => {
  const { user } = await page();
  await tap(user, 2);
  await user.keyboard("2+");
  expect(cloud().show).toHaveBeenLastCalledWith("globe");
  expect(cloud().zoomBy).toHaveBeenLastCalledWith(0.7);
  expect(card()).not.toBeNull();
  await user.keyboard("{Escape}");
  await settled();
  expect(card()).toBeNull();
  expect(focused()).toBe(canvas());
});

test("Escape on the page closes the card; Escape in a layer over the page is the layer's, and leaves the card", async () => {
  const { user } = await page();
  await tap(user, 1);
  const { layer } = otherLayer();
  await user.keyboard("{Escape}");
  expect(card()).not.toBeNull();
  layer.remove();
  await user.click(canvas());
  await user.keyboard("{Escape}");
  expect(card()).toBeNull();
  expect(cloud().mark).toHaveBeenLastCalledWith(-1);
});

test("the note under the pointer says when and where, hidden from a screen reader, and goes as the pointer leaves or a card opens", async () => {
  const { user } = await page();
  const note = () => document.querySelector(".photos-tip");
  /** The note shown: on the page and not hidden (the library keeps it on the page, hidden, once it has shown). */
  const shown = () => note() !== null && !note()!.hasAttribute("hidden");
  expect(shown()).toBe(false);
  act(() => cloud().events.hovered(4, 40, 30));
  await settled();
  expect(shown()).toBe(true);
  expect(note()!.getAttribute("aria-hidden")).toBe("true");
  expect(note()!.getAttribute("data-part")).toBe("tip");
  expect(note()!.textContent).toContain(placeOf(4));
  act(() => cloud().events.hovered(-1, 0, 0));
  await settled();
  expect(shown()).toBe(false);
  act(() => cloud().events.hovered(4, 40, 30));
  await settled();
  expect(shown()).toBe(true);
  // A card opened (told by the Cloud alone here: a tap's own press also puts a note away) puts it away.
  act(() => cloud().events.chosen(4));
  await settled();
  expect(card()).not.toBeNull();
  expect(shown()).toBe(false);
  await user.keyboard("{Escape}");
});

test("axe finds nothing wrong, with the card closed and open", async () => {
  const { user, container } = await page();
  const run = async () => (await axe.run(container, { rules: { "color-contrast": { enabled: false } } })).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html).join(" | ")}`);
  expect(await run()).toEqual([]);
  await tap(user, 0);
  expect(await run()).toEqual([]);
});

test("the card rises from the Cloud's foot at a phone's width", async () => {
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: query === "(max-width: 899px)", media: query, addEventListener() {}, removeEventListener() {} }));
  const { user } = await page();
  await tap(user, 0);
  expect(card()!.getAttribute("data-side")).toBe("bottom");
});

// ---- The keyboard's way through the photos ----------------------------------------------------------------------------

/** A made-up moment: noon of a day, by UTC. */
const day = (year: number, month: number, date: number) => Date.UTC(year, month - 1, date, 12);

test("the photos' order in time: oldest first, a tie by slot, each slot's place", () => {
  const order = timeOrder([day(2021, 3, 3), day(2020, 3, 1), day(2022, 3, 10), day(2021, 3, 3), day(2023, 1, 1)]);
  expect([...order.slots]).toEqual([1, 0, 3, 2, 4]);
  expect([...order.place]).toEqual([1, 0, 3, 2, 4]);
  expect([...order.times]).toEqual([day(2020, 3, 1), day(2021, 3, 3), day(2021, 3, 3), day(2022, 3, 10), day(2023, 1, 1)]);
});

test("each key's step: ← → the next in time, ↑ ↓ the nearest a year off among those before or after, Home End the ends, an end staying put", () => {
  const taken = [day(2021, 3, 3), day(2020, 3, 1), day(2022, 3, 10), day(2021, 3, 3), day(2023, 1, 1)], zone = taken.map(() => null);
  const order = timeOrder(taken), step = (from: number, key: StepKey) => stepped(order, zone, from, key);
  expect([step(0, "ArrowRight"), step(0, "ArrowLeft"), step(3, "ArrowRight"), step(1, "ArrowLeft"), step(4, "ArrowRight")]).toEqual([3, 1, 2, 1, 4]);
  expect([step(2, "Home"), step(2, "End")]).toEqual([1, 4]);
  // A year before 10 March 2022 is 10 March 2021: of the photos before it, those of 3 March 2021 are nearest, and of
  // those two the one last in time's order (slot 3), the nearer the photo the keyboard left.
  expect(step(2, "ArrowUp")).toBe(3);
  // A year after 3 March 2021 is 3 March 2022: of the photos after it (the other of 3 March 2021 among them), the one of 10 March 2022.
  expect(step(0, "ArrowDown")).toBe(2);
  expect(step(2, "ArrowDown")).toBe(4);
  // No photo before the first, or after the last: the keyboard stays.
  expect([step(1, "ArrowUp"), step(4, "ArrowDown")]).toEqual([1, 4]);
  // ↑ never goes on in time, nor ↓ back, though a photo that way lies nearer the moment a year off: a gap of years
  // before June 2021 (the one before, in 2018), and the next photo a day after it.
  const gap = [day(2018, 1, 1), day(2021, 6, 1), day(2021, 6, 2), day(2024, 1, 1)], gapOrder = timeOrder(gap), gapZone = gap.map(() => null);
  expect(stepped(gapOrder, gapZone, 1, "ArrowUp")).toBe(0);
  expect(stepped(gapOrder, gapZone, 2, "ArrowDown")).toBe(3);
  // A year is the photo's own clock's: taken late on 31 December by UTC, but 1 January where it was (two hours ahead).
  const own = [Date.UTC(2021, 11, 31, 23), Date.UTC(2022, 11, 31, 22), Date.UTC(2022, 11, 31, 23, 30)], ownOrder = timeOrder(own);
  expect(stepped(ownOrder, [120, 120, 120], 0, "ArrowDown")).toBe(2);
});

test("over 6,000 photos the keys step in time, each photo once, from an order worked out once", () => {
  const taken = Array.from({ length: 6000 }, (_, i) => day(2015, 1, 1) + ((i * 7919) % 6000) * 3_600_000), order = timeOrder(taken), zone = taken.map(() => null);
  let at = stepped(order, zone, 0, "Home");
  const seen = [at];
  for (let i = 1; i < 6000; i++) seen.push((at = stepped(order, zone, at, "ArrowRight")));
  expect(new Set(seen).size).toBe(6000);
  expect(seen.every((slot, i) => i === 0 || taken[slot]! > taken[seen[i - 1]!]!)).toBe(true);
  expect(stepped(order, zone, at, "ArrowRight")).toBe(at);
});

const ORDER = timeOrder(INDEX.taken);
/** The photo after (or before) `slot` in time, in the made-up library. */
const after = (slot: number, by = 1) => ORDER.slots[ORDER.place[slot]! + by]!;
const said = () => screen.getByRole("status").textContent;
/** The keys resting long enough for the photo they reached to be said. */
const rest = () => act(() => new Promise<void>((done) => setTimeout(done, SAY_AFTER + 50)));

test("on the Cloud the first key lands on the photo nearest the middle; then ← → step in time, ↑ ↓ a year, Home and End the ends", async () => {
  const { user } = await page();
  await user.tab();
  expect(focused()).toBe(canvas());
  await user.keyboard("{ArrowRight}");
  expect(cloud().point).toHaveBeenLastCalledWith(4);
  await user.keyboard("{ArrowRight}");
  expect(cloud().point).toHaveBeenLastCalledWith(after(4));
  await user.keyboard("{ArrowLeft}{ArrowLeft}");
  expect(cloud().point).toHaveBeenLastCalledWith(after(4, -1));
  await user.keyboard("{Home}");
  expect(cloud().point).toHaveBeenLastCalledWith(ORDER.slots[0]);
  await user.keyboard("{ArrowLeft}");
  expect(cloud().point).toHaveBeenLastCalledWith(ORDER.slots[0]);
  await user.keyboard("{End}");
  const last = ORDER.slots[ORDER.slots.length - 1]!;
  expect(cloud().point).toHaveBeenLastCalledWith(last);
  await user.keyboard("{ArrowUp}");
  expect(cloud().point).toHaveBeenLastCalledWith(stepped(ORDER, INDEX.zone, last, "ArrowUp"));
  await user.keyboard("{ArrowDown}");
  expect(cloud().point).toHaveBeenLastCalledWith(stepped(ORDER, INDEX.zone, stepped(ORDER, INDEX.zone, last, "ArrowUp"), "ArrowDown"));
  // None of them was the page's, and none opened a card.
  expect(cloud().show).not.toHaveBeenCalled();
  expect(cloud().zoomBy).not.toHaveBeenCalled();
  expect(card()).toBeNull();
});

test("Home or End is where the keyboard starts when pressed first; Enter or Space first lands on the middle photo, opening nothing", async () => {
  const { user } = await page();
  await user.tab();
  await user.keyboard("{End}");
  expect(cloud().point).toHaveBeenLastCalledWith(ORDER.slots[ORDER.slots.length - 1]);
  cleanup();
  const again = await page();
  await again.user.tab();
  await again.user.keyboard("{Enter}");
  expect(cloud().point).toHaveBeenLastCalledWith(4);
  expect(card()).toBeNull();
});

test("the photo reached is said once the keys rest (its kind, when, where and place in the count), not while a key is held", async () => {
  const { user } = await page();
  await user.tab();
  const changes: string[] = [];
  new MutationObserver(() => changes.push(said() ?? "")).observe(screen.getByRole("status"), { childList: true, characterData: true, subtree: true });
  // Held: the arrow's key repeating five times over.
  await user.keyboard("{ArrowRight>5/}");
  expect(said()).toBe("");
  await rest();
  const reached = cloud().point.mock.lastCall![0] as number;
  expect(reached).toBe(after(4, 4));
  expect(said()).toBe(pointText(INDEX, ORDER, reached));
  expect(said()).toBe(`${kindOf(reached)}, ${whenOf(reached)}, ${placeOf(reached)}, ${ORDER.place[reached]! + 1} of 12`);
  expect(changes).toHaveLength(1);
});

test("Enter or Space opens the photo's card; in it ← and → step to the next photo's card; it closing gives the focus back to the Cloud, on that photo", async () => {
  const { user } = await page();
  await user.tab();
  await user.keyboard("{ArrowRight}{Enter}");
  await settled();
  const sheet = screen.getByRole("dialog", { name: kindOf(4) });
  expect(cloud().mark).toHaveBeenLastCalledWith(4);
  expect(sheet.contains(focused())).toBe(true);
  // The focus in the card: the arrows step the card along, the Cloud told each photo it shows.
  await user.keyboard("{ArrowRight}");
  expect(cloud().mark).toHaveBeenLastCalledWith(after(4));
  expect(screen.getByRole("dialog", { name: kindOf(after(4)) })).toBe(sheet);
  expect(within(sheet).getByText(placeOf(after(4)), { exact: false })).toBeTruthy();
  await user.keyboard("{ArrowRight}{ArrowLeft}{ArrowLeft}{ArrowLeft}");
  expect(cloud().mark).toHaveBeenLastCalledWith(after(4, -1));
  await rest();
  expect(said()).toBe(pointText(INDEX, ORDER, after(4, -1)));
  await user.keyboard("{Escape}");
  await settled();
  expect(card()).toBeNull();
  expect(focused()).toBe(canvas());
  expect(cloud().point).toHaveBeenLastCalledWith(after(4, -1));
  // Still on that photo: the next key steps from it; Space opens its card.
  await user.keyboard("{ArrowRight}");
  expect(cloud().point).toHaveBeenLastCalledWith(4);
  await user.keyboard(" ");
  await settled();
  expect(screen.getByRole("dialog", { name: kindOf(4) })).toBeTruthy();
});

test("with a card open and the focus on the Cloud, an arrow steps once: the Cloud's key is not also the page's", async () => {
  const { user } = await page();
  await tap(user, 2);
  canvas().focus();
  const marked = cloud().mark.mock.calls.length;
  await user.keyboard("{ArrowRight}");
  expect(cloud().mark.mock.calls.slice(marked)).toEqual([[after(2)]]);
  expect(screen.getByRole("dialog", { name: kindOf(after(2)) })).toBeTruthy();
});

test("on the Cloud the page's keys stay the page's: 1 to 3 arrange, + and − zoom, Escape closes a card", async () => {
  const { user } = await page();
  await user.tab();
  await user.keyboard("2+-");
  expect(cloud().show).toHaveBeenLastCalledWith("globe");
  expect(cloud().zoomBy.mock.calls).toEqual([[0.7], [1.4]]);
  expect(focused()).toBe(canvas());
  await user.keyboard("{ArrowRight}{Enter}");
  await settled();
  canvas().focus();
  await user.keyboard("{Escape}");
  expect(card()).toBeNull();
});

test("the Cloud rings the keyboard's photo only while it has the focus, and the note shows beside it", async () => {
  const { user } = await page();
  await user.tab();
  await user.keyboard("{ArrowRight}");
  await user.tab();
  expect(cloud().point).toHaveBeenLastCalledWith(-1);
  await user.tab({ shift: true });
  expect(focused()).toBe(canvas());
  expect(cloud().point).toHaveBeenLastCalledWith(4);
  const note = () => document.querySelector(".photos-tip");
  act(() => cloud().events.pointed(4, 40, 30));
  await settled();
  expect(note()!.hasAttribute("hidden")).toBe(false);
  expect(note()!.textContent).toContain(placeOf(4));
  act(() => cloud().events.pointed(-1, 0, 0));
  await settled();
  expect(note()!.hasAttribute("hidden")).toBe(true);
});

test("axe finds nothing wrong with the keyboard on a photo, and its card opened by Enter", async () => {
  const { user, container } = await page();
  const run = async () => (await axe.run(container, { rules: { "color-contrast": { enabled: false } } })).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html).join(" | ")}`);
  await user.tab();
  await user.keyboard("{ArrowRight}");
  await rest();
  expect(await run()).toEqual([]);
  await user.keyboard("{Enter}");
  await settled();
  expect(await run()).toEqual([]);
});

/** An index with no photos, and the automatic load as `load` says. */
const emptyIndex = (load: Partial<PhotosIndex["load"]>, loading: PhotosIndex["loading"] = null): PhotosIndex => {
  const memory = new PhotoMemory();
  memory.setStatus(load);
  return { ...memory.index(), loading };
};

test("while no photos are shown, the page says the archive is loading them by itself, how far it is, and asks nothing of anyone", () => {
  const { container } = render(<LoadState index={emptyIndex({ state: "loading" }, { done: 1200, total: 14941 })} error={null} />);
  expect(screen.getByRole("heading", { name: "Loading your photos" })).toBeTruthy();
  expect(container.textContent).toContain(`${(1200).toLocaleString(LOCALE)} of ${(14941).toLocaleString(LOCALE)}`);
  expect(container.textContent).toContain("loading them when first opened after a restart (about a minute) and refreshing every 15 minutes after");
  // No step in a terminal, no button, no approval.
  expect(container.textContent).not.toMatch(/npm run|terminal/);
  expect(container.querySelector("button, pre, input")).toBeNull();
});

test("while macOS asks whether the app may read Photos, the page says what it asks and what to click", () => {
  const { container } = render(<LoadState index={emptyIndex({ state: "asking" })} error={null} />);
  expect(screen.getByRole("heading", { name: "Photos needs your answer on the Mac" })).toBeTruthy();
  expect(container.textContent).toContain("“Life Archive Photos” would like to access your Photos. Click Allow");
});

test("when the load failed, the page says why in the load's own words, and when it tries again", () => {
  const nextAt = new Date(2026, 10, 27, 14, 5).getTime();
  const why = "Photos is refused for Life Archive Photos: in System Settings, open Privacy & Security, then Photos, and allow Life Archive Photos";
  const { container } = render(<LoadState index={emptyIndex({ state: "failed", error: why, nextAt })} error={null} />);
  expect(screen.getByRole("heading", { name: "The photos could not be loaded" })).toBeTruthy();
  expect(container.textContent).toContain(why);
  expect(container.textContent).toContain(`It tries again at ${new Date(nextAt).toLocaleTimeString(LOCALE, { hour: "numeric", minute: "2-digit" })}.`);
});

test("off a Mac, the page says why and promises no next try", () => {
  const { container } = render(<LoadState index={emptyIndex({ state: "failed", error: "Photos is a Mac's library, and this archive's server is not running on a Mac", nextAt: null })} error={null} />);
  expect(container.textContent).toContain("not running on a Mac");
  expect(container.textContent).not.toContain("tries again");
});

test("axe finds nothing wrong with what the page says while no photos are shown", async () => {
  for (const index of [emptyIndex({ state: "loading" }, { done: 3, total: 9 }), emptyIndex({ state: "asking" }), emptyIndex({ state: "failed", error: "the app is not built", nextAt: 1 })]) {
    const { container } = render(<div className="photos photos-empty"><LoadState index={index} error={null} /></div>);
    expect((await axe.run(container, { rules: { "color-contrast": { enabled: false } } })).violations.map((v) => v.id)).toEqual([]);
    cleanup();
  }
});
