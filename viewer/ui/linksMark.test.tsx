// @vitest-environment jsdom
// The links' mark (links.tsx's `mark`): one element for the current link, laid over that link's own box, moving only
// when another link becomes the current one. jsdom lays nothing out, so each link is given its box here. And the
// unseen switch an iPhone needs under a tap to give its haptic (the `link-haptic` part).
import "./testing/setup.ts";
import "./testing/strict.ts";
import { fireEvent, render } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { resetFeel, setFeel } from "./feel.ts";
import { Links, type LinkEntry } from "./links.tsx";
import { noMotion } from "./testing/slides.ts";

const BOXES: Record<string, [left: number, width: number]> = { all: [28, 40], physical: [72, 76], records: [152, 70] };
const entries = (current?: string): LinkEntry[] =>
  Object.keys(BOXES).map((key) => ({ key, label: key, href: `/dev/health/${key}`, current: key === current, content: key }));

const tabs = (current?: string, mark = true) => <Links part="tabs" orientation="horizontal" links={entries(current)} onOpen={() => {}} mark={mark} />;

/** Gives every link the box BOXES says, as a browser would have laid it out. */
const offsets = ["offsetLeft", "offsetTop", "offsetWidth", "offsetHeight"] as const;
const own = offsets.map((name) => Object.getOwnPropertyDescriptor(HTMLElement.prototype, name)!);
function layOut() {
  const of = (el: HTMLElement) => BOXES[el.dataset.key ?? ""];
  // The group itself is 300 wide; every box is 36 tall.
  const values = { offsetLeft: (el: HTMLElement) => of(el)?.[0] ?? 0, offsetTop: () => 0, offsetWidth: (el: HTMLElement) => of(el)?.[1] ?? (el.dataset.slot === "links" ? 300 : 0), offsetHeight: () => 36 };
  for (const name of offsets) Object.defineProperty(HTMLElement.prototype, name, { configurable: true, get(this: HTMLElement) { return values[name](this); } });
}
afterEach(() => {
  offsets.forEach((name, i) => Object.defineProperty(HTMLElement.prototype, name, own[i]));
  vi.unstubAllGlobals();
  localStorage.clear();
  resetFeel();
});

const markOf = (container: HTMLElement) => container.querySelector<HTMLElement>('[data-part="link-mark"]');
/** The mark's four edges, each from the group's same edge: left, top, right, bottom. */
const placeOf = (mark: HTMLElement) => ["x", "y", "r", "b"].map((name) => mark.style.getPropertyValue(`--mark-${name}`));

test("there is no mark unless the page asks for one", () => {
  expect(markOf(render(tabs("all", false)).container)).toBeNull();
});

test("the mark is drawing alone: unseen by a screen reader, and not one of the links", () => {
  const { container } = render(tabs("all"));
  const mark = markOf(container)!;
  expect(mark.getAttribute("aria-hidden")).toBe("true");
  expect(mark.getAttribute("data-part")).toBe("link-mark");
  expect(container.querySelectorAll('[data-part="link"]')).toHaveLength(3);
});

test("the mark lies over the current link's own box, put there at once the first time", () => {
  layOut();
  const mark = markOf(render(tabs("physical")).container)!;
  expect(placeOf(mark)).toEqual(["72px", "0px", "152px", "0px"]);
  expect(mark.dataset.moving).toBeUndefined();
});

test("another link made current: the mark moves to it", () => {
  layOut();
  const moving = noMotion();
  const { container, rerender } = render(tabs("all"));
  rerender(tabs("records"));
  const mark = markOf(container)!;
  expect(placeOf(mark)).toEqual(["152px", "0px", "78px", "0px"]);
  // With no motion nothing would ever end: it is there already.
  expect(mark.dataset.moving).toBeUndefined();
  moving();
});

/** Says what the device is: an iPhone (a finger, no vibration), a phone that vibrates, or a desk. */
function device(kind: "iphone" | "vibrates" | "desk") {
  vi.stubGlobal("navigator", kind === "vibrates" ? { vibrate: () => true } : {});
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: kind !== "desk" && query.includes("coarse"), media: query, addEventListener() {}, removeEventListener() {} }));
}

test("an iPhone's haptic: each link carries an unseen switch's label, and a tap on it opens the link and is left to flip the switch", () => {
  device("iphone");
  const opened = vi.fn();
  const links: LinkEntry[] = [...entries("all"), { key: "out:map", label: "Map", href: "https://example.org/map", out: true, content: "Map" }];
  const { container } = render(<Links part="tabs" orientation="horizontal" links={links} onOpen={opened} />);
  const labels = [...container.querySelectorAll<HTMLElement>('[data-part="link-haptic"]')];
  // Not on a link that opens elsewhere: its own press must stay the link's.
  expect(labels.map((label) => label.closest<HTMLElement>('[data-part="link"]')!.dataset.key)).toEqual(["all", "physical", "records"]);
  const label = labels[1];
  expect(label.getAttribute("aria-hidden")).toBe("true");
  const flip = label.querySelector("input")!;
  expect([flip.type, flip.hasAttribute("switch"), flip.tabIndex]).toEqual(["checkbox", true, -1]);
  // The tap: heard by the link, and not prevented (a prevented click would not flip the switch, so no haptic would come).
  expect(fireEvent.click(label)).toBe(true);
  expect(opened).toHaveBeenCalledExactlyOnceWith("physical");
  // The switch's own click, sent on by its label: not a second press.
  fireEvent.click(flip);
  expect(opened).toHaveBeenCalledTimes(1);
});

test("no switch is laid over a link where the device vibrates by itself, where it cannot, or once haptics are off", () => {
  device("vibrates");
  expect(render(tabs("all")).container.querySelector('[data-part="link-haptic"]')).toBeNull();
  device("desk");
  expect(render(tabs("all")).container.querySelector('[data-part="link-haptic"]')).toBeNull();
  device("iphone");
  setFeel({ haptics: false });
  expect(render(tabs("all")).container.querySelector('[data-part="link-haptic"]')).toBeNull();
});

test("no link current: no mark shown", () => {
  layOut();
  const { container, rerender } = render(tabs(undefined));
  expect(markOf(container)!.dataset.none).toBe("");
  rerender(tabs("all"));
  expect(markOf(container)!.dataset.none).toBeUndefined();
});
