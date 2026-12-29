// @vitest-environment jsdom
// The seam's touch areas (touch.css): every control of the seam's, each drawn as a page draws it, presses nowhere that
// the sheet gives no area (a slot renamed by an upgrade, or a control added, would leave it with none, and nothing
// would say so); a control that says `touch="rare"` says it on what is pressed, where the sheet reads it, and a tip is
// rare by itself; the seam's own groups whose controls touch along a line are the ones the sheet narrows the area
// for; each file that draws a control holding an area brings the sheet; and the sheet holds for a touch screen alone,
// grows no control and takes both its sizes from the skin (tools/checks/touchLint.ts judges the other sheets; the
// lane's phone pages, docs/browsers.md, measure what a finger meets). The sheets are read as rules, by the page's own
// reader of a stylesheet (its CSSOM).

import { SIMULATED_PAGE } from "./testing/setup.ts";
import "./testing/strict.ts";
import { render } from "@testing-library/react";
import type { ReactNode } from "react";
import { expect, test, vi } from "vitest";
import { Button } from "./button.tsx";
import { ChipsPicker } from "./chips.tsx";
import { Choice } from "./choice.tsx";
import { CommandList } from "./command.tsx";
import { Confirm } from "./confirm.tsx";
import { Dialog } from "./dialog.tsx";
import { Disclosure } from "./disclosure.tsx";
import { Finder } from "./find.tsx";
import { Links } from "./links.tsx";
import { Menu } from "./menu.tsx";
import { NumberField } from "./number.tsx";
import { PickList } from "./pick.tsx";
import { Popover } from "./popover.tsx";
import { ResizeHandle } from "./resize.tsx";
import { Segmented } from "./segmented.tsx";
import { Sheet } from "./sheet.tsx";
import { Slider } from "./slider.tsx";
import { Strip } from "./strip.tsx";
import { SuggestField } from "./suggest.tsx";
import { Tip } from "./tip.tsx";
import { Toolbar, ToolbarButton, ToolbarField } from "./toolbar.tsx";
import { sheetText } from "./testing/sheet.ts";
import { touchOf } from "./touch.ts";

/** How many times the sheet has been brought in since it was last counted: what importing a control's file evaluates. */
const brought = { times: 0 };

/** A sheet of the seam's as the page reads it: its rules, each inside the conditions round it. */
function sheetOf(file: string): CSSRuleList {
  const style = document.createElement("style");
  style.textContent = sheetText(file);
  document.head.append(style);
  const rules = style.sheet!.cssRules;
  style.remove();
  return rules;
}

interface Rule {
  readonly media: readonly string[];
  readonly selector: string;
  readonly sets: readonly string[];
  readonly values: readonly string[];
  readonly important: boolean;
}

/** Each style rule of a sheet, with the media query conditions round it, outermost first. */
function rulesOf(list: CSSRuleList, media: readonly string[] = []): Rule[] {
  return [...list].flatMap((rule): Rule[] => {
    if (rule instanceof CSSMediaRule) return rulesOf(rule.cssRules, [...media, rule.conditionText]);
    if (!(rule instanceof CSSStyleRule)) return [];
    const sets = [...Array(rule.style.length).keys()].map((index) => rule.style.item(index));
    return [{ media, selector: rule.selectorText, sets, values: sets.map((name) => rule.style.getPropertyValue(name)), important: sets.some((name) => rule.style.getPropertyPriority(name) !== "") }];
  });
}

const rules = rulesOf(sheetOf("touch.css"));
const [HOLDERS, RARE, AREAS, SIDE_BY_SIDE, ONE_OVER_THE_OTHER] = rules.map(({ selector }) => selector);
/** What the area's rule adds to the holders: it is their ::before, but the disabled ones'. */
const AREA_OF_EACH = ':where(:not(:disabled, [aria-disabled="true"], [data-disabled]))::before';

const no = () => {};
const sort = [{ label: "Sort", chosen: "a", onChoose: no, choices: [{ key: "a", label: "A" }] }];
const days = [{ key: "day", label: "Day" }, { key: "week", label: "Week" }];
const tabs = [{ key: "a", label: "A", href: "/a", current: true, content: "A" }, { key: "b", label: "B", href: "/b", content: "B" }];
const apps = [{ value: "a", label: "Atlas" }];

/**
 * Every component of the seam's, drawn as a page draws it (open, where it opens), with no button or link of the page's
 * own inside, so that whatever is pressed in it is the seam's.
 */
const GALLERY: Record<string, () => ReactNode> = {
  Button: () => <Button onPress={no}>Undo</Button>,
  ChipsPicker: () => <ChipsPicker label="With" placeholder="Add someone" chosen={[{ value: "a", label: "Atlas" }]} options={[{ value: "b", label: "Birch" }]} onQuery={no} onChange={no} />,
  Choice: () => <Choice label="Answered" value="a" options={[{ value: "a", label: "Yes" }, { value: "b", label: "No" }]} onChoose={no} onCancel={no} />,
  CommandList: () => <CommandList open label="Jump to" entries={[{ key: "a", label: "Atlas" }]} none="None" onPick={no} onClose={no} />,
  Confirm: () => <Confirm open title="Delete the tag?" text="It leaves every item." confirm="Delete" onConfirm={no} onClose={no} />,
  Dialog: () => (
    <Dialog open label="A call" onClose={no}>
      The page's own header and body
    </Dialog>
  ),
  Disclosure: () => <Disclosure label="Detail">The reason</Disclosure>,
  Finder: () => <Finder label="Find" query="at" onQuery={no} options={apps} onPick={no} />,
  Links: () => <Links orientation="horizontal" part="tabs" links={tabs} onOpen={no} />,
  Menu: () => <Menu label="Kinds" button="Kinds" groups={sort} />,
  NumberField: () => <NumberField label="Hours" value={1} step={0.25} onInput={no} />,
  PickList: () => (
    <>
      <PickList label="App" summary="All" options={apps} any="All" multiple chosen={[]} onChoose={no} />
      <Toolbar label="Filters">
        <PickList label="Person" summary="Anyone" options={apps} any="Anyone" multiple={false} chosen={[]} onChoose={no} />
      </Toolbar>
    </>
  ),
  Popover: () => (
    <Popover label="Settings" button="Settings">
      The panel
    </Popover>
  ),
  ResizeHandle: () => <ResizeHandle label="Resize the rail" controls="rail" size={200} bounds={{ min: 120, max: 320 }} reset={200} onResize={no} onCommit={no} />,
  Segmented: () => <Segmented label="Day or week" segments={days} chosen="day" onChoose={no} />,
  Sheet: () => (
    <Sheet open title="Call" side="right" onClose={no}>
      The page's own fields
    </Sheet>
  ),
  Slider: () => <Slider label="Volume" value={1} min={0} max={2} unit="dB" onChange={no} />,
  Strip: () => (
    <Strip>
      <span>A row wider than its room</span>
    </Strip>
  ),
  SuggestField: () => <SuggestField label="Place" value="At" options={["Atlas"]} onInput={no} />,
  Tip: () => <Tip note="Failing since 3 Nov">Failing</Tip>,
  Toolbar: () => (
    <Toolbar label="Tools">
      <Menu label="More" button="More" groups={sort} />
    </Toolbar>
  ),
  ToolbarButton: () => (
    <Toolbar label="Tools">
      <ToolbarButton onPress={no}>Edit</ToolbarButton>
    </Toolbar>
  ),
  ToolbarField: () => (
    <Toolbar label="Tools">
      <ToolbarField label="Search" value="" onInput={no} />
    </Toolbar>
  ),
};

/** The seam's components that draw only what the page gives them, which says its own tier (data-touch), or a mouse's alone. */
const THE_PAGES_OWN = new Set(["GridRows", "GridRow", "Sortable", "SortableItem", "Stops", "Stop", "PointerTip"]);

/** Each of the seam's files (no test), by its name, and what it exports. */
const FILES = import.meta.glob<Record<string, unknown>>(["./*.tsx", "!./*.test.tsx"]);
const fileName = (path: string): string => path.replace(/^\.\//, "");

/** What a finger presses in what was drawn: every button and link a screen reader is told of. */
const pressedIn = (root: HTMLElement): HTMLElement[] =>
  [...root.querySelectorAll<HTMLElement>("button, a[href]")].filter((el) => el.getAttribute("aria-hidden") !== "true" && !el.closest('[aria-hidden="true"]'));

/** Something pressed, by its slot and part, and whether the sheet gives it an area, and the small one. */
interface Seen {
  readonly slot?: string;
  readonly part?: string;
  readonly holds: boolean;
  readonly rare: boolean;
}

/** What a component draws that a finger presses, drawn alone. */
const pressedBy = (name: string): Seen[] => {
  const { unmount } = render(<>{GALLERY[name]!()}</>);
  const pressed = pressedIn(document.body);
  const seen = pressed.map((el) => ({ slot: el.dataset.slot, part: el.dataset.part, holds: el.matches(HOLDERS), rare: el.matches(RARE) }));
  unmount();
  return seen;
};

test("the sheet names what holds an area once for its place and once for its area, the same list", () => {
  expect(rules).toHaveLength(5);
  expect(AREAS).toBe(`${HOLDERS}${AREA_OF_EACH}`);
  expect(HOLDERS.startsWith(":where(") && /\[data-touch="common"\], \[data-touch="rare"\]\s*\)$/.test(HOLDERS)).toBe(true);
});

test("every component of the seam's is drawn here, but those that draw only what the page gives them", async () => {
  const components = new Set<string>();
  for (const load of Object.values(FILES)) {
    for (const [name, value] of Object.entries(await load())) if (typeof value === "function" && /^[A-Z][a-z]/.test(name)) components.add(name);
  }
  expect([...components].filter((name) => !(name in GALLERY) && !THE_PAGES_OWN.has(name)).sort()).toEqual([]);
  expect([...Object.keys(GALLERY), ...THE_PAGES_OWN].filter((name) => !components.has(name))).toEqual([]);
});

test("everything of the seam's that a finger presses is one the sheet gives an area, common unless it says otherwise", () => {
  const all = Object.keys(GALLERY).flatMap((name) => pressedBy(name).map((one) => ({ name, ...one })));
  expect(all.filter(({ holds }) => !holds)).toEqual([]);
  // A tip is rare as it is; nothing else is until it says so.
  expect(all.filter(({ rare }) => rare).map(({ name }) => name)).toEqual(["Tip"]);
  // What is pressed in each, as the library draws it now: what the gallery reaches (a renamed slot fails above).
  expect(new Set(all.map(({ slot }) => slot))).toEqual(
    new Set(["button", "toolbar-button", "menu-trigger", "segmented-control-item", "links-item", "collapsible-trigger", "tooltip-trigger", "popover-trigger", "select-trigger", "combobox-chip-remove", "dialog-close", "alert-dialog-close"]),
  );
});

test('a control that says touch="rare" says it on what is pressed, where the sheet reads it', () => {
  const { container } = render(
    <>
      <Button touch="rare" onPress={no}>
        How it is judged
      </Button>
      <Toolbar label="Tools">
        <ToolbarButton touch="rare" onPress={no}>
          Edit habits
        </ToolbarButton>
        <Menu touch="rare" label="More" button="More" groups={sort} />
        <PickList touch="rare" label="Person" summary="Anyone" options={apps} any="Anyone" multiple={false} chosen={[]} onChoose={no} />
      </Toolbar>
      <Segmented touch="rare" label="Group by" segments={days} chosen="day" onChoose={no} />
      <Disclosure touch="rare" label="Detail">
        The reason
      </Disclosure>
      <Popover touch="rare" label="Settings" button="Settings">
        The panel
      </Popover>
      <PickList touch="rare" label="App" summary="All" options={apps} any="All" multiple chosen={[]} onChoose={no} />
      <Choice touch="rare" label="Answered" value="a" options={[{ value: "a", label: "Yes" }]} onChoose={no} onCancel={no} />
      <ChipsPicker touch="rare" label="With" placeholder="Add someone" chosen={[{ value: "a", label: "Atlas" }]} options={[]} onQuery={no} onChange={no} />
    </>,
  );
  const pressed = pressedIn(container);
  expect(pressed.map((el) => [el.dataset.slot, el.dataset.touch])).toEqual([
    ["button", "rare"],
    ["toolbar-button", "rare"],
    ["menu-trigger", "rare"],
    ["select-trigger", "rare"],
    ["segmented-control-item", "rare"],
    ["segmented-control-item", "rare"],
    ["collapsible-trigger", "rare"],
    ["popover-trigger", "rare"],
    ["select-trigger", "rare"],
    ["select-trigger", "rare"],
    ["combobox-chip-remove", "rare"],
  ]);
  for (const el of pressed) expect(el.matches(RARE), el.dataset.slot).toBe(true);
  // Nothing else is marked: the group round the segments and the fold's whole hold no area of their own.
  expect(container.querySelectorAll("[data-touch]")).toHaveLength(pressed.length);
});

test("common is the default and is not said", () => {
  expect(touchOf(undefined)).toEqual({});
  expect(touchOf("rare")).toEqual({ "data-touch": "rare" });
});

test("what a page marks itself holds an area: common at the common size, rare at the small one", () => {
  const { container } = render(
    <>
      <a href="/day" data-touch="common">
        A day's row
      </a>
      <label data-touch="rare">
        <input type="checkbox" /> Show hidden
      </label>
      <a href="/elsewhere">A link in a sentence</a>
    </>,
  );
  const [row, option, link] = [...container.children] as HTMLElement[];
  expect([row.matches(HOLDERS), row.matches(RARE)]).toEqual([true, false]);
  expect([option.matches(HOLDERS), option.matches(RARE)]).toEqual([true, true]);
  expect(link.matches(HOLDERS)).toBe(false);
});

test("the seam's groups whose controls touch along a line are the ones the area stops at the edge for", () => {
  const { container } = render(
    <>
      <Segmented label="Day or week" segments={days} chosen="day" onChoose={no} />
      <Links orientation="horizontal" part="tabs" links={[{ key: "a", label: "A", href: "/a", content: "A" }]} onOpen={no} />
      <Links part="pages" links={[{ key: "a", label: "A", href: "/a", content: "A" }]} onOpen={no} />
      <Toolbar label="Tools">
        <ToolbarButton onPress={no}>Edit</ToolbarButton>
      </Toolbar>
    </>,
  );
  const group = (part: string) => container.querySelector<HTMLElement>(`[data-part="${part}"]`)!;
  expect(group("segmented").matches(SIDE_BY_SIDE)).toBe(true);
  expect(group("tabs").matches(SIDE_BY_SIDE)).toBe(true);
  expect(group("pages").matches(SIDE_BY_SIDE)).toBe(false);
  expect(group("pages").matches(ONE_OVER_THE_OTHER)).toBe(true);
  expect(group("tabs").matches(ONE_OVER_THE_OTHER)).toBe(false);
  // A toolbar's buttons have room between them, which is the page's: the seam narrows nothing for it.
  expect(group("toolbar").matches(`${SIDE_BY_SIDE}, ${ONE_OVER_THE_OTHER}`)).toBe(false);
});

test("the sheet holds for a touch screen alone, and sizes no control: the area is each holder's ::before", () => {
  expect(rules.every(({ media }) => media.length === 1 && media[0] === "(pointer: coarse)")).toBe(true);
  expect(rules.filter(({ important }) => important)).toEqual([]);
  // Outside the area's own rule, nothing but the holder's `position`, its size's name and the two reaches is set.
  expect(rules.map(({ selector, sets }) => [selector.endsWith("::before") ? "area" : "holder or group", sets])).toEqual([
    ["holder or group", ["position", "--touch-size"]],
    ["holder or group", ["--touch-size"]],
    ["area", ["content", "position", "--_short", "--_block-start", "--_block-end", "--_inline-start", "--_inline-end", "inset-block-start", "inset-block-end", "inset-inline-start", "inset-inline-end"]],
    ["holder or group", ["--touch-inline"]],
    ["holder or group", ["--touch-block"]],
  ]);
});

test("the two sizes are the skin's, and the sheet has no length of its own", () => {
  // Every length in the sheet is a token's or nought: an area is as big as a tier says.
  const values = rules.flatMap(({ values }) => values);
  const lengths = values.flatMap((value) => [...value.matchAll(/(?<![\w.-])-?(\d*\.?\d+)(?:px|rem|em|ch|vw|vh)(?![\w%])/g)].filter(([, number]) => Number(number) !== 0).map(([length]) => length));
  expect(lengths).toEqual([]);
  expect([...new Set(values.flatMap((value) => [...value.matchAll(/var\(\s*(--c-[\w-]+)/g)].map((found) => found[1])))].sort()).toEqual(["--c-touch", "--c-touch-small"]);
  // The console's skin says both: a finger's 44 px, and the small 28.
  const skin = new Map(rulesOf(sheetOf("../skin/console.tokens.css")).flatMap(({ sets, values }) => sets.map((name, index) => [name, values[index]!.trim()] as const)));
  expect([skin.get("--c-touch"), skin.get("--c-touch-small")]).toEqual(["44px", "28px"]);
});

// Imports each file anew with its stylesheet stood in for, which only Node's own loading of modules allows.
test.skipIf(!SIMULATED_PAGE)("each of the seam's files that draws a control holding an area brings the sheet as it is imported", async () => {
  const holding = new Set<string>();
  for (const [path, load] of Object.entries(FILES)) {
    const drawn = Object.keys(await load()).filter((name) => name in GALLERY && pressedBy(name).some(({ holds }) => holds));
    if (drawn.length > 0) holding.add(fileName(path));
  }
  expect(holding.size).toBeGreaterThan(0);
  for (const path of Object.keys(FILES).filter((path) => holding.has(fileName(path)))) {
    vi.resetModules();
    brought.times = 0;
    vi.doMock("./touch.css", () => {
      brought.times++;
      return {};
    });
    await FILES[path]!();
    expect(brought.times, fileName(path)).toBe(1);
  }
});
