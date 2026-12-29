// @vitest-environment jsdom
// The seam's menu: what its button and menu are called and say, how it opens and where the focus lands, its keys,
// what a choice reports (and that it closes the menu, the focus back), the ways out (Escape alone, Tab, a press
// beside it), two groups, and axe on it open and closed. Then a group of tick items (each ticked apart, the menu
// staying open), and the menu's button as one of a toolbar's stops.

import { SIMULATED_PAGE } from "./testing/setup.ts";
import "./testing/strict.ts";
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { useRef, useState } from "react";
import { afterEach, expect, test, vi } from "vitest";
import { Menu, type MenuChoice, type MenuGroup, type MenuTicks } from "./menu.tsx";
import { Toolbar, ToolbarButton } from "./toolbar.tsx";

const LOOKS: MenuChoice[] = [
  { key: "auto", label: "Automatic", icon: <svg width={16} height={16} data-testid="icon-auto" /> },
  { key: "light", label: "Light", icon: <svg width={16} height={16} /> },
  { key: "dark", label: "Dark", icon: <svg width={16} height={16} /> },
];
const SIZES: MenuChoice[] = [
  { key: "small", label: "Small" },
  { key: "large", label: "Large" },
];

interface Setup {
  first?: string;
  sizes?: boolean;
  part?: string;
  check?: boolean;
}

/** A menu as a page holds one, between two other buttons: each group's choice is the page's, kept from what it reports. */
function setup({ first = "light", sizes = false, part, check = true }: Setup = {}) {
  const onLook = vi.fn<(key: string) => void>();
  const onSize = vi.fn<(key: string) => void>();
  const onBeside = vi.fn();
  function Page() {
    const [look, setLook] = useState(first);
    const [size, setSize] = useState("large");
    const groups: MenuGroup[] = [{ label: "Look", chosen: look, choices: LOOKS, onChoose: (key) => (onLook(key), setLook(key)) }];
    if (sizes) groups.push({ label: "Size", chosen: size, choices: SIZES, onChoose: (key) => (onSize(key), setSize(key)) });
    return (
      <div>
        <button type="button">Before</button>
        <Menu label="Settings" button={<svg width={16} height={16} data-testid="cog" />} part={part} side="top" align="end" groups={groups} check={check ? <svg width={16} height={16} data-testid="check" /> : undefined} />
        <button type="button" onClick={onBeside}>
          After
        </button>
      </div>
    );
  }
  const view = render(<Page />);
  return { user: userEvent.setup(), onLook, onSize, onBeside, container: view.container };
}

/** Waits two frames: after a menu closes, before it opens again (reopened at once, it can close again). */
const frames = () => act(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));

const gear = () => screen.getByRole("button", { name: "Settings" });
const menu = () => screen.queryByRole("menu");
const items = () => screen.getAllByRole("menuitemradio");
const focused = () => document.activeElement;
const item = (name: string) => screen.getByRole("menuitemradio", { name });

/** The keys a listener on the window heard (what holds the menu: the phone's list of pages). */
const heard: string[] = [];
const hear = (event: KeyboardEvent) => heard.push(event.key);
addEventListener("keydown", hear);
afterEach(() => void heard.splice(0));

test("the button is named, with its tooltip, says it opens a menu and whether it is open, and is drawn by its part", async () => {
  const { user } = setup();
  expect(gear().getAttribute("title")).toBe("Settings");
  expect(gear().getAttribute("aria-haspopup")).toBe("menu");
  expect(gear().getAttribute("aria-expanded")).toBe("false");
  expect(gear().hasAttribute("data-open")).toBe(false);
  expect(gear().getAttribute("data-part")).toBe("menu-button");
  expect(within(gear()).getByTestId("cog")).toBeTruthy();
  expect(menu()).toBeNull();
  await user.click(gear());
  expect(gear().getAttribute("aria-expanded")).toBe("true");
  expect(gear().hasAttribute("data-open")).toBe(true);
  expect(gear().getAttribute("aria-controls")).toBe(menu()!.id);
});

test("a page names the button's part", () => {
  setup({ part: "settings-button" });
  expect(gear().getAttribute("data-part")).toBe("settings-button");
});

test("the menu is named by its button, opens on the side asked, and holds the group, named by its heading, of radio items", async () => {
  const { user, container } = setup();
  container.style.paddingTop = "400px"; // Room above the button, which a real browser needs to open it there.
  await user.click(gear());
  expect(screen.getByRole("menu", { name: "Settings" })).toBe(menu());
  expect(menu()!.getAttribute("data-part")).toBe("menu");
  expect(menu()!.hasAttribute("popover")).toBe(true);
  expect(menu()!.getAttribute("data-side")).toBe("top");
  expect(menu()!.getAttribute("data-align")).toBe("end");
  const group = screen.getByRole("group", { name: "Look" });
  expect(within(group).getByText("Look").getAttribute("data-part")).toBe("menu-head");
  expect(items().map((one) => one.textContent)).toEqual(["Automatic", "Light", "Dark"]);
  expect(items().map((one) => one.getAttribute("data-part"))).toEqual(["menu-item", "menu-item", "menu-item"]);
  expect(items().map((one) => one.getAttribute("aria-checked"))).toEqual(["false", "true", "false"]);
  // The parts of an item: its icon, its label, and the check at the chosen one's end alone.
  expect([...item("Light").children].map((part) => part.getAttribute("data-part"))).toEqual(["menu-icon", "menu-label", "menu-check"]);
  expect([...item("Dark").children].map((part) => part.getAttribute("data-part"))).toEqual(["menu-icon", "menu-label"]);
  expect(within(item("Light")).getByTestId("check")).toBeTruthy();
  expect(within(item("Automatic")).getByTestId("icon-auto")).toBeTruthy();
});

test("without a check or icons, an item is its label alone", async () => {
  const { user } = setup({ sizes: true, check: false });
  await user.click(gear());
  expect([...screen.getByRole("menuitemradio", { name: "Large" }).children].map((part) => part.getAttribute("data-part"))).toEqual(["menu-label"]);
});

test("a click opens it with the focus on the chosen item, and a click on the button again closes it", async () => {
  const { user } = setup();
  await user.click(gear());
  await frames();
  expect(focused()).toBe(item("Light"));
  expect(item("Light").hasAttribute("data-highlighted")).toBe(true);
  await user.click(gear());
  expect(menu()).toBeNull();
});

test.each(["{Enter}", " ", "{ArrowDown}", "{ArrowUp}"])("%s on the button opens it with the focus on the chosen item", async (key) => {
  // The chosen item is in the middle: neither the first (where Enter, Space and ↓ would land) nor the last (↑).
  const { user } = setup({ first: "light" });
  await user.tab();
  await user.tab();
  expect(focused()).toBe(gear());
  await user.keyboard(key);
  expect(menu()).not.toBeNull();
  expect(focused()).toBe(item("Light"));
});

test("the arrows move and wrap, Home and End go to the ends, and typing finds an item", async () => {
  const { user } = setup();
  await user.click(gear());
  await frames();
  await user.keyboard("{ArrowDown}");
  expect(focused()).toBe(item("Dark"));
  expect(item("Dark").hasAttribute("data-highlighted")).toBe(true);
  expect(item("Light").hasAttribute("data-highlighted")).toBe(false);
  await user.keyboard("{ArrowDown}");
  expect(focused()).toBe(item("Automatic"));
  await user.keyboard("{ArrowUp}");
  expect(focused()).toBe(item("Dark"));
  await user.keyboard("{Home}");
  expect(focused()).toBe(item("Automatic"));
  await user.keyboard("{End}");
  expect(focused()).toBe(item("Dark"));
  await user.keyboard("l");
  expect(focused()).toBe(item("Light"));
  // Moving chooses nothing.
  expect(menu()).not.toBeNull();
});

test.each([
  ["Enter", "{End}{Enter}"],
  ["Space", "{End} "],
])("%s chooses: the choice is reported, applies at once, and the menu closes with the focus back on the button", async (_, keys) => {
  const { user, onLook } = setup();
  await user.tab();
  await user.tab();
  await user.keyboard("{Enter}");
  await user.keyboard(keys);
  expect(onLook).toHaveBeenCalledExactlyOnceWith("dark");
  expect(menu()).toBeNull();
  expect(focused()).toBe(gear());
  // Opened again, the new choice is checked and has the focus.
  await frames();
  await user.keyboard("{Enter}");
  expect(items().map((one) => one.getAttribute("aria-checked"))).toEqual(["false", "false", "true"]);
  expect(focused()).toBe(item("Dark"));
});

test("a click on an item chooses it and closes the menu, the focus back on the button", async () => {
  const { user, onLook } = setup();
  await user.click(gear());
  await user.click(item("Automatic"));
  expect(onLook).toHaveBeenCalledExactlyOnceWith("auto");
  expect(menu()).toBeNull();
  expect(focused()).toBe(gear());
});

test("Escape closes the menu alone, choosing nothing, the focus back on the button: what holds it does not hear the key", async () => {
  const { user, onLook } = setup();
  await user.tab();
  await user.tab();
  heard.splice(0);
  await user.keyboard("{Enter}{ArrowDown}{Escape}");
  expect(menu()).toBeNull();
  expect(focused()).toBe(gear());
  expect(onLook).not.toHaveBeenCalled();
  expect(heard).not.toContain("Escape");
  // On the closed button, Escape is the page's again.
  await user.keyboard("{Escape}");
  expect(heard).toContain("Escape");
});

test("Tab closes the menu, choosing nothing, the focus on to what follows the button (the WAI-ARIA menu pattern)", async () => {
  const { user, onLook } = setup();
  await user.click(gear());
  await frames();
  await user.tab();
  expect(menu()).toBeNull();
  expect(focused()).toBe(screen.getByRole("button", { name: "After" }));
  expect(onLook).not.toHaveBeenCalled();
});

test("a press beside the menu closes it, choosing nothing, and reaches what it pressed", async () => {
  const { user, onLook, onBeside } = setup();
  await user.click(gear());
  await user.click(screen.getByRole("button", { name: "After" }));
  expect(menu()).toBeNull();
  expect(onBeside).toHaveBeenCalledOnce();
  expect(onLook).not.toHaveBeenCalled();
});

test("two groups: each its own set of radio items, named by its heading; a choice in one reports to that one", async () => {
  const { user, onLook, onSize } = setup({ sizes: true });
  await user.click(gear());
  await frames();
  const look = screen.getByRole("group", { name: "Look" });
  const size = screen.getByRole("group", { name: "Size" });
  expect(within(look).getAllByRole("menuitemradio").map((one) => one.textContent)).toEqual(["Automatic", "Light", "Dark"]);
  expect(within(size).getAllByRole("menuitemradio").map((one) => one.textContent)).toEqual(["Small", "Large"]);
  // Each group has its own chosen item; the focus goes to the first group's.
  expect(items().filter((one) => one.getAttribute("aria-checked") === "true").map((one) => one.textContent)).toEqual(["Light", "Large"]);
  expect(focused()).toBe(item("Light"));
  // The arrows run through both groups.
  await user.keyboard("{ArrowDown}{ArrowDown}");
  expect(focused()).toBe(screen.getByRole("menuitemradio", { name: "Small" }));
  await user.keyboard("{Enter}");
  expect(onSize).toHaveBeenCalledExactlyOnceWith("small");
  expect(onLook).not.toHaveBeenCalled();
  await frames();
  await user.keyboard("{Enter}");
  expect(items().filter((one) => one.getAttribute("aria-checked") === "true").map((one) => one.textContent)).toEqual(["Light", "Small"]);
});

test("axe finds nothing wrong, closed or open", async () => {
  const { user, container } = setup({ sizes: true });
  const check = async () => (await axe.run(container, { rules: { "color-contrast": { enabled: false } } })).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html).join(" | ")}`);
  expect(await check()).toEqual([]);
  await user.click(gear());
  await frames();
  expect(await check()).toEqual([]);
});

const CALLS: MenuChoice[] = [
  { key: "unknown", label: "Unknown calls" },
  { key: "missed", label: "Missed calls" },
];

/** A menu of tick items (no heading, or one), in a toolbar or not, the ticks the page's, kept from what it reports. */
function setupTicks({ heading, inToolbar = false, first = [] as string[] }: { heading?: string; inToolbar?: boolean; first?: string[] } = {}) {
  const onTick = vi.fn<(key: string, ticked: boolean) => void>();
  const onPress = vi.fn<(name: string) => void>();
  function Page() {
    const [ticked, setTicked] = useState(first);
    const groups: MenuTicks[] = [
      { label: heading, ticks: CALLS, ticked, onTick: (key, on) => (onTick(key, on), setTicked((was) => (on ? [...was, key] : was.filter((k) => k !== key)))) },
    ];
    const menu = <Menu label="Which calls" part="caret" button="▾" groups={groups} check={<svg width={16} height={16} data-testid="tick" />} />;
    return (
      <div>
        <button type="button">Before</button>
        {inToolbar ? (
          <Toolbar label="What is shown">
            <ToolbarButton onPress={() => onPress("Messages")}>Messages</ToolbarButton>
            <span>
              <ToolbarButton onPress={() => onPress("Calls")}>Calls</ToolbarButton>
              {menu}
            </span>
            <ToolbarButton onPress={() => onPress("Hangouts")}>Hangouts</ToolbarButton>
          </Toolbar>
        ) : (
          menu
        )}
        <button type="button">After</button>
      </div>
    );
  }
  const view = render(<Page />);
  return { user: userEvent.setup(), onTick, onPress, container: view.container };
}

const caret = () => screen.getByRole("button", { name: "Which calls" });
const tick = (name: string) => screen.getByRole("menuitemcheckbox", { name });
const ticks = () => screen.getAllByRole("menuitemcheckbox");

test("tick items: named, each with its box before its words, the box holding the check while ticked alone; their words are not made bold", async () => {
  const { user } = setupTicks({ first: ["missed"] });
  await user.click(caret());
  await frames();
  expect(screen.getByRole("menu", { name: "Which calls" })).toBe(menu());
  expect(ticks().map((one) => one.textContent)).toEqual(["Unknown calls", "Missed calls"]);
  expect(ticks().map((one) => one.getAttribute("aria-checked"))).toEqual(["false", "true"]);
  expect(ticks().map((one) => one.getAttribute("data-part"))).toEqual(["menu-item", "menu-item"]);
  expect([...tick("Unknown calls").children].map((part) => part.getAttribute("data-part"))).toEqual(["menu-tick", "menu-label"]);
  const box = (name: string) => tick(name).querySelector('[data-part="menu-tick"]')!;
  expect(box("Missed calls").hasAttribute("data-checked")).toBe(true);
  expect(box("Unknown calls").hasAttribute("data-unchecked")).toBe(true);
  expect(within(box("Missed calls") as HTMLElement).getByTestId("tick")).toBeTruthy();
  expect(within(box("Unknown calls") as HTMLElement).queryByTestId("tick")).toBeNull();
  // No heading, no group: the items stand alone in the menu.
  expect(screen.queryByRole("group")).toBeNull();
  expect(screen.queryByText("Calls shown")).toBeNull();
});

test("a heading makes the ticks a group named by it", async () => {
  const { user } = setupTicks({ heading: "Calls shown" });
  await user.click(caret());
  const group = screen.getByRole("group", { name: "Calls shown" });
  expect(within(group).getAllByRole("menuitemcheckbox")).toHaveLength(2);
  expect(within(group).getByText("Calls shown").getAttribute("data-part")).toBe("menu-head");
});

test("opened by a press, the focus is on the first tick item (none is chosen as a radio is)", async () => {
  const { user } = setupTicks({ first: ["missed"] });
  await user.click(caret());
  await frames();
  expect(focused()).toBe(tick("Unknown calls"));
});

test.each(["{Enter}", " ", "{ArrowDown}"])("%s on the button opens it with the focus on the first item", async (key) => {
  const { user } = setupTicks();
  await user.tab();
  await user.tab();
  expect(focused()).toBe(caret());
  await user.keyboard(key);
  expect(focused()).toBe(tick("Unknown calls"));
});

test("Space, Enter or a press ticks and unticks an item, reported each time, and the menu stays open with the focus on it", async () => {
  const { user, onTick } = setupTicks();
  await user.click(caret());
  await frames();
  await user.keyboard(" ");
  expect(tick("Unknown calls").getAttribute("aria-checked")).toBe("true");
  expect(menu()).not.toBeNull();
  expect(focused()).toBe(tick("Unknown calls"));
  await user.keyboard("{ArrowDown}{Enter}");
  expect(tick("Missed calls").getAttribute("aria-checked")).toBe("true");
  expect(focused()).toBe(tick("Missed calls"));
  expect(within(tick("Unknown calls")).getByTestId("tick")).toBeTruthy();
  await user.click(tick("Unknown calls"));
  expect(tick("Unknown calls").getAttribute("aria-checked")).toBe("false");
  expect(within(tick("Unknown calls")).queryByTestId("tick")).toBeNull();
  expect(menu()).not.toBeNull();
  expect(onTick.mock.calls).toEqual([
    ["unknown", true],
    ["missed", true],
    ["unknown", false],
  ]);
});

test("Escape closes the tick menu alone, the focus back on its button; what holds it does not hear the key", async () => {
  const { user, onTick } = setupTicks();
  await user.tab();
  await user.tab();
  heard.splice(0);
  await user.keyboard("{Enter} {Escape}");
  expect(menu()).toBeNull();
  expect(focused()).toBe(caret());
  expect(heard).not.toContain("Escape");
  expect(onTick).toHaveBeenCalledOnce();
});

test("in a toolbar, the button is one of its stops: the arrows pass along it, Home and End go to the toolbar's ends, ↓ opens the menu", async () => {
  const { user } = setupTicks({ inToolbar: true });
  const name = () => focused()?.getAttribute("aria-label") ?? focused()?.textContent;
  await user.tab();
  await user.tab();
  expect(name()).toBe("Messages");
  // One Tab stop: the next Tab leaves the toolbar.
  await user.tab();
  expect(name()).toBe("After");
  await user.tab({ shift: true });
  await user.keyboard("{ArrowRight}");
  expect(name()).toBe("Calls");
  await user.keyboard("{ArrowRight}");
  expect(focused()).toBe(caret());
  expect(caret().getAttribute("data-part")).toBe("caret");
  expect(caret().getAttribute("data-orientation")).toBe("horizontal");
  await user.keyboard("{ArrowRight}");
  expect(name()).toBe("Hangouts");
  await user.keyboard("{ArrowLeft}{Home}");
  expect(name()).toBe("Messages");
  await user.keyboard("{End}{ArrowLeft}{End}");
  expect(name()).toBe("Hangouts");
  await user.keyboard("{ArrowLeft}{Home}");
  expect(name()).toBe("Messages");
  expect(menu()).toBeNull();
  await user.keyboard("{End}{ArrowLeft}{ArrowDown}");
  expect(menu()).not.toBeNull();
  expect(focused()).toBe(tick("Unknown calls"));
  // Escape: the menu closes, the focus back on its button, which is still the toolbar's stop.
  await user.keyboard("{Escape}");
  expect(focused()).toBe(caret());
  await user.tab();
  await user.tab({ shift: true });
  expect(focused()).toBe(caret());
});

test("axe finds nothing wrong with a tick menu in a toolbar, closed or open", async () => {
  const { user, container } = setupTicks({ inToolbar: true, first: ["unknown"] });
  const check = async () => (await axe.run(container, { rules: { "color-contrast": { enabled: false } } })).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html).join(" | ")}`);
  expect(await check()).toEqual([]);
  await user.click(caret());
  await frames();
  expect(await check()).toEqual([]);
});

test("it opens against its button 6 px off, or against an element of the page's at the gap and shift the page gives", async () => {
  /** A box as the browser would lay it out (jsdom lays out nothing). */
  const box = (el: HTMLElement, x: number, y: number, width: number, height: number) =>
    (el.getBoundingClientRect = () => ({ x, y, left: x, top: y, width, height, right: x + width, bottom: y + height, toJSON() {} }) as DOMRect);
  function Split({ anchored }: { anchored: boolean }) {
    const pill = useRef<HTMLSpanElement>(null);
    return (
      <span ref={pill} data-testid="pill">
        <button type="button">Calls</button>
        <Menu label="Which calls" button="▾" anchor={anchored ? pill : undefined} gap={anchored ? 3 : undefined} shift={anchored ? 1 : undefined} groups={[{ ticks: [{ key: "missed", label: "Missed calls" }], ticked: [], onTick: () => {} }]} />
      </span>
    );
  }
  // A page with room (jsdom's measures nothing), so the menu stands under its box.
  vi.spyOn(document.documentElement, "clientWidth", "get").mockReturnValue(1280);
  vi.spyOn(document.documentElement, "clientHeight", "get").mockReturnValue(900);
  const user = userEvent.setup();
  const placed: string[] = [];
  for (const anchored of [false, true]) {
    const view = render(<Split anchored={anchored} />);
    box(screen.getByTestId("pill"), 100, 50, 200, 30);
    box(screen.getByRole("button", { name: "Which calls" }), 270, 52, 30, 26);
    await user.click(screen.getByRole("button", { name: "Which calls" }));
    await frames();
    const style = menu()!.style;
    placed.push(`${style.left} ${style.top} ${style.getPropertyValue("--anchor-width")}`);
    view.unmount();
  }
  // Its button's left, 6 px under it (52 + 26 + 6); the page's box's left shifted 1 px in, 3 px under it (50 + 30 + 3).
  expect(placed).toEqual(["270px 84px 30px", "101px 83px 200px"]);
});

// The demo's Modules menu, whose first item, All modules, was past the top of a 1280 by 800 window (28 December 2026).
test.skipIf(SIMULATED_PAGE)("a menu longer than the window keeps inside it, and scrolls to its first item and its last", async () => {
  const names = Array.from({ length: 60 }, (_, at) => `Bed ${at + 1}`);
  render(<Menu label="Garden" button="Garden" side="top" align="end" groups={[{ label: "Beds", chosen: "", choices: names.map((name) => ({ key: name, label: name })), onChoose: () => {} }]} />);
  await userEvent.setup().click(screen.getByRole("button", { name: "Garden" }));
  await frames();
  const box = menu()!.getBoundingClientRect();
  expect(box.top).toBeGreaterThanOrEqual(0);
  expect(box.bottom).toBeLessThanOrEqual(innerHeight);
  for (const name of [names[0]!, names.at(-1)!]) {
    item(name).scrollIntoView({ block: "nearest" });
    const at = item(name).getBoundingClientRect();
    expect(at.top).toBeGreaterThanOrEqual(box.top);
    expect(at.bottom).toBeLessThanOrEqual(box.bottom);
  }
});
