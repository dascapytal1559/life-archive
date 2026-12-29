// @vitest-environment jsdom
// The seam's segmented control: its group and segments, their names, tooltips, shortcuts and states; one Tab stop on
// the chosen segment; the arrows moving and choosing at once, both ways and wrapping, each press marked used; Space
// and a press; what it reports (never the one already chosen); the page's own part name; a segment named apart from a
// face with no words; a segment that cannot be chosen now; and axe.

import "./testing/setup.ts";
import "./testing/strict.ts";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { useState } from "react";
import { afterEach, expect, test, vi } from "vitest";
import { Segmented, type Segment } from "./segmented.tsx";

const MODES: Segment[] = [
  { key: "day", label: "Day", title: "The day (D)", shortcut: "D" },
  { key: "week", label: "Week", title: "The week (W)", shortcut: "W" },
  { key: "month", label: <span>Month</span> },
];

/** The keys the document heard, each marked used or free: what a page-wide handler would see. */
const heard: string[] = [];
const hear = (event: KeyboardEvent) => heard.push(`${event.key}:${event.defaultPrevented ? "used" : "free"}`);
document.addEventListener("keydown", hear);
afterEach(() => void heard.splice(0));

/** A segmented control as a page holds one, between two buttons, its choice the page's, kept from what it reports. */
function setup({ first = "week", part, kept = true }: { first?: string; part?: string; kept?: boolean } = {}) {
  const onChoose = vi.fn<(key: string) => void>();
  function Page() {
    const [chosen, setChosen] = useState(first);
    return (
      <>
        <button type="button">Before</button>
        <Segmented label="Day, week or month" segments={MODES} chosen={chosen} part={part} onChoose={(key) => (onChoose(key), kept && setChosen(key))} />
        <button type="button">After</button>
      </>
    );
  }
  const view = render(<Page />);
  return { user: userEvent.setup(), onChoose, container: view.container };
}

const group = () => screen.getByRole("radiogroup", { name: "Day, week or month" });
const segment = (name: string) => screen.getByRole("radio", { name });
const checked = () => screen.getAllByRole("radio").filter((radio) => radio.getAttribute("aria-checked") === "true").map((radio) => radio.textContent);

test("a named radio group of segments, by their parts, the chosen one checked; tooltips and shortcuts", () => {
  setup();
  expect(group().getAttribute("data-part")).toBe("segmented");
  expect(screen.getAllByRole("radio").map((radio) => radio.textContent)).toEqual(["Day", "Week", "Month"]);
  for (const radio of screen.getAllByRole("radio")) {
    expect(radio.tagName).toBe("BUTTON");
    expect(radio.getAttribute("data-part")).toBe("segment");
    expect(radio.parentElement).toBe(group());
  }
  expect(checked()).toEqual(["Week"]);
  expect(segment("Week").hasAttribute("data-checked")).toBe(true);
  expect(segment("Day").hasAttribute("data-checked")).toBe(false);
  expect(segment("Day").hasAttribute("data-unchecked")).toBe(true);
  expect(segment("Day").getAttribute("title")).toBe("The day (D)");
  expect(segment("Day").getAttribute("aria-keyshortcuts")).toBe("D");
  expect(segment("Month").hasAttribute("title")).toBe(false);
  expect(segment("Month").hasAttribute("aria-keyshortcuts")).toBe(false);
  expect(segment("Month").hasAttribute("aria-disabled")).toBe(false);
  // Named by their words, so no name of their own.
  expect(segment("Day").hasAttribute("aria-label")).toBe(false);
});

test("one Tab stop, on the chosen segment", async () => {
  const { user } = setup({ first: "month" });
  await user.tab();
  await user.tab();
  expect(document.activeElement).toBe(segment("Month"));
  await user.tab();
  expect(document.activeElement?.textContent).toBe("After");
  await user.tab({ shift: true });
  expect(document.activeElement).toBe(segment("Month"));
  await user.tab({ shift: true });
  expect(document.activeElement?.textContent).toBe("Before");
});

test("→ and ↓ move on and choose at once, ← and ↑ back, wrapping round; each press is the control's", async () => {
  const { user, onChoose } = setup({ first: "day" });
  segment("Day").focus();
  await user.keyboard("{ArrowRight}");
  expect(document.activeElement).toBe(segment("Week"));
  expect(checked()).toEqual(["Week"]);
  await user.keyboard("{ArrowDown}");
  expect(checked()).toEqual(["Month"]);
  await user.keyboard("{ArrowRight}");
  expect(checked()).toEqual(["Day"]);
  expect(document.activeElement).toBe(segment("Day"));
  await user.keyboard("{ArrowLeft}");
  expect(checked()).toEqual(["Month"]);
  await user.keyboard("{ArrowUp}");
  expect(checked()).toEqual(["Week"]);
  expect(onChoose.mock.calls.map(([key]) => key)).toEqual(["week", "month", "day", "month", "week"]);
  expect(heard).toEqual(["ArrowRight:used", "ArrowDown:used", "ArrowRight:used", "ArrowLeft:used", "ArrowUp:used"]);
});

test("a press chooses; the one already chosen reports nothing", async () => {
  const { user, onChoose } = setup();
  await user.click(segment("Month"));
  expect(onChoose).toHaveBeenLastCalledWith("month");
  expect(checked()).toEqual(["Month"]);
  await user.click(segment("Month"));
  expect(onChoose).toHaveBeenCalledTimes(1);
});

test("Space chooses the segment the focus is on", async () => {
  const { user, onChoose } = setup({ first: "day", kept: false });
  segment("Day").focus();
  // The page kept nothing: the arrow reported Week, and the control still shows the page's Day.
  await user.keyboard("{ArrowRight}");
  expect(onChoose).toHaveBeenLastCalledWith("week");
  expect(checked()).toEqual(["Day"]);
  segment("Month").focus();
  await user.keyboard(" ");
  expect(onChoose).toHaveBeenLastCalledWith("month");
});

test("under a name of the page's, the group carries it and the segments keep theirs", () => {
  setup({ part: "cal-modes" });
  expect(group().getAttribute("data-part")).toBe("cal-modes");
  expect(segment("Day").getAttribute("data-part")).toBe("segment");
});

/** An icon's colours: swatches with no words, each named apart from its face. */
function Swatches({ onChoose }: { onChoose: (key: string) => void }) {
  const [chosen, setChosen] = useState("h0");
  const swatches: Segment[] = [0, 15, 30].map((hue) => ({ key: `h${hue}`, label: <span data-testid="swatch" style={{ background: `hsl(${hue} 60% 50%)` }} />, name: `Colour ${hue}°` }));
  return <Segmented label="Their colour" segments={swatches} chosen={chosen} onChoose={(key) => (onChoose(key), setChosen(key))} />;
}

test("a segment whose face has no words is named apart from it, and chosen by that name; one with words keeps its own", async () => {
  const onChoose = vi.fn<(key: string) => void>();
  const { container } = render(<Swatches onChoose={onChoose} />);
  const user = userEvent.setup();
  expect(screen.getAllByRole("radio").map((radio) => radio.getAttribute("aria-label"))).toEqual(["Colour 0°", "Colour 15°", "Colour 30°"]);
  expect(segment("Colour 15°").querySelector('[data-testid="swatch"]')).not.toBeNull();
  await user.tab();
  expect(document.activeElement).toBe(segment("Colour 0°"));
  await user.keyboard("{ArrowRight}");
  expect(screen.getByRole("radio", { name: "Colour 15°", checked: true })).toBe(document.activeElement);
  expect(onChoose).toHaveBeenLastCalledWith("h15");
  expect((await axe.run(container, { rules: { "color-contrast": { enabled: false } } })).violations.map((v) => v.id)).toEqual([]);
});

/** The playback's kinds of before, the photoreal city failed: a segment that cannot be chosen now. */
function Kinds({ chosen: first = "map", onChoose }: { chosen?: string; onChoose: (key: string) => void }) {
  const [chosen, setChosen] = useState(first);
  return (
    <>
      <button type="button">Before</button>
      <Segmented
        label="Shown over"
        chosen={chosen}
        onChoose={(key) => (onChoose(key), setChosen(key))}
        segments={[
          { key: "map", label: "Map" },
          { key: "city", label: "City", disabled: true, title: "The city failed to load" },
          { key: "plain", label: "Plain" },
        ]}
      />
      <button type="button">After</button>
    </>
  );
}

test("a segment that cannot be chosen now is shown and said so, skipped by the arrows and Tab, and never chosen", async () => {
  const onChoose = vi.fn<(key: string) => void>();
  render(<Kinds onChoose={onChoose} />);
  const user = userEvent.setup();
  expect(segment("City").getAttribute("aria-disabled")).toBe("true");
  expect(segment("City").hasAttribute("data-disabled")).toBe(true);
  expect(segment("City").getAttribute("title")).toBe("The city failed to load");
  expect(segment("Map").hasAttribute("data-disabled")).toBe(false);
  await user.tab();
  await user.tab();
  expect(document.activeElement).toBe(segment("Map"));
  await user.keyboard("{ArrowRight}");
  expect(document.activeElement).toBe(segment("Plain"));
  await user.keyboard("{ArrowLeft}");
  expect(document.activeElement).toBe(segment("Map"));
  await user.click(segment("City"));
  expect(onChoose.mock.calls.map(([key]) => key)).toEqual(["plain", "map"]);
  expect(checked()).toEqual(["Map"]);
  // One stop still: from the chosen segment, Tab leaves the group, past the disabled one.
  segment("Map").focus();
  await user.tab();
  expect(document.activeElement?.textContent).toBe("After");
});

test("axe finds nothing wrong, a segment disabled too", async () => {
  const { container } = render(<Kinds onChoose={() => {}} />);
  const violations = (await axe.run(container, { rules: { "color-contrast": { enabled: false } } })).violations.map((v) => v.id);
  expect(violations).toEqual([]);
});

test("axe finds nothing wrong", async () => {
  const { container } = setup();
  const violations = (await axe.run(container, { rules: { "color-contrast": { enabled: false } } })).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html).join(" | ")}`);
  expect(violations).toEqual([]);
});
