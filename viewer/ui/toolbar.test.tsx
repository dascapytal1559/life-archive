// @vitest-environment jsdom
// The seam's toolbar: one tab stop, the arrows, Home and End along its stops (a field and a pick list among them), its
// handle, what its button and field report, a button that is a toggle, a page's chip (its class, data-*, style and the
// pointer's coming and going), and one that cannot act now.

import "./testing/setup.ts";
import "./testing/strict.ts";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { useState, type CSSProperties } from "react";
import { expect, test, vi } from "vitest";
import { PickList } from "./pick.tsx";
import { Toolbar, ToolbarButton, ToolbarField, useToolbar, type ToolbarHandle } from "./toolbar.tsx";

function setup() {
  const pressed = vi.fn<(name: string) => void>();
  const typed = vi.fn<(text: string) => void>();
  const entered = vi.fn<() => void>();
  let handle: ToolbarHandle | null = null;
  function Page() {
    const bar = useToolbar();
    handle = bar;
    const [text, setText] = useState("");
    return (
      <>
        <button type="button">Before</button>
        <Toolbar label="Filters" handle={bar}>
          <ToolbarField label="Search people" placeholder="Search people" name="search" value={text} filled={text !== ""} onInput={(next) => (typed(next), setText(next))} onEnter={entered} />
          <ToolbarButton onPress={() => pressed("first")}>First</ToolbarButton>
          <PickList label="App" summary="All" options={[{ value: "sms", label: "SMS" }]} any="All" multiple chosen={[]} onChoose={() => {}} />
          <ToolbarButton label="Clear the time range" onPress={() => pressed("last")}>
            ✕
          </ToolbarButton>
        </Toolbar>
        <button type="button">After</button>
      </>
    );
  }
  const view = render(<Page />);
  return { user: userEvent.setup(), pressed, typed, entered, handle: () => handle!, container: view.container };
}

const focusedName = () => {
  const element = document.activeElement as HTMLElement | null;
  return element?.getAttribute("aria-label") ?? element?.textContent;
};

test("the toolbar is named, and is one tab stop", async () => {
  const { user } = setup();
  expect(screen.getByRole("toolbar", { name: "Filters" }).getAttribute("data-part")).toBe("toolbar");
  await user.tab();
  expect(focusedName()).toBe("Before");
  await user.tab();
  expect(focusedName()).toBe("Search people");
  await user.tab();
  expect(focusedName()).toBe("After");
  await user.tab({ shift: true });
  expect(focusedName()).toBe("Search people");
});

test("the arrows move along its stops, out of a field only from its end, and past a pick list; Home and End go to its ends", async () => {
  const { user } = setup();
  await user.tab();
  await user.tab();
  await user.keyboard("ab{ArrowLeft}");
  // The caret moves inside the field until it is at the end the arrow points to.
  expect(focusedName()).toBe("Search people");
  await user.keyboard("{ArrowRight}");
  expect(focusedName()).toBe("Search people");
  await user.keyboard("{ArrowRight}");
  expect(focusedName()).toBe("First");
  await user.keyboard("{ArrowRight}");
  expect(focusedName()).toBe("App");
  await user.keyboard("{ArrowRight}");
  expect(focusedName()).toBe("Clear the time range");
  await user.keyboard("{ArrowLeft}{ArrowLeft}");
  expect(focusedName()).toBe("First");
  await user.keyboard("{End}");
  expect(focusedName()).toBe("Clear the time range");
  await user.keyboard("{Home}");
  expect(focusedName()).toBe("Search people");
  // In a field, End is the field's: it stays there, and the arrow leaves from the text's end. The caret is put there,
  // since a Mac's End moves none in Safari.
  await user.keyboard("{End}");
  expect(focusedName()).toBe("Search people");
  screen.getByRole<HTMLInputElement>("searchbox").setSelectionRange(2, 2);
  // From a pick list's button too, which would otherwise open its list.
  await user.keyboard("{ArrowRight}{ArrowRight}");
  expect(focusedName()).toBe("App");
  await user.keyboard("{End}");
  expect(focusedName()).toBe("Clear the time range");
  await user.keyboard("{ArrowLeft}{Home}");
  expect(focusedName()).toBe("Search people");
  expect(screen.queryByRole("listbox")).toBeNull();
  // Tab comes back to the stop focused last.
  await user.keyboard("{ArrowRight}{ArrowRight}");
  await user.tab();
  await user.tab({ shift: true });
  expect(focusedName()).toBe("App");
});

test("its handle puts the focus back on it", async () => {
  const { user, handle } = setup();
  await user.tab();
  await user.tab();
  await user.keyboard("{ArrowRight}");
  screen.getByRole("button", { name: "After" }).focus();
  expect(focusedName()).toBe("After");
  handle().focus();
  expect(focusedName()).toBe("First");
});

test("a button reports a press by Enter, Space or a click; a field what is typed, and Enter", async () => {
  const { user, pressed, typed, entered } = setup();
  await user.tab();
  await user.tab();
  const field = screen.getByRole("searchbox", { name: "Search people" });
  expect(field.getAttribute("data-part")).toBe("toolbar-field");
  expect(field).toHaveProperty("name", "search");
  expect(field.hasAttribute("data-filled")).toBe(false);
  await user.keyboard("Ad");
  expect(typed.mock.calls).toEqual([["A"], ["Ad"]]);
  expect(field.hasAttribute("data-filled")).toBe(true);
  await user.keyboard("{Enter}");
  expect(entered).toHaveBeenCalledTimes(1);
  await user.keyboard("{ArrowRight}{Enter} ");
  await user.click(screen.getByRole("button", { name: "Clear the time range" }));
  expect(pressed.mock.calls).toEqual([["first"], ["first"], ["last"]]);
  expect(screen.getByRole("button", { name: "First" }).getAttribute("data-part")).toBe("toolbar-button");
});

test("a part's name replaces the default one", () => {
  render(
    <Toolbar label="Filters" part="filters">
      <ToolbarButton part="filters-clear" onPress={() => {}}>
        Clear all
      </ToolbarButton>
      <ToolbarField part="filters-search" label="Search people" value="" onInput={() => {}} />
    </Toolbar>,
  );
  expect(screen.getByRole("toolbar").getAttribute("data-part")).toBe("filters");
  expect(screen.getByRole("button").getAttribute("data-part")).toBe("filters-clear");
  expect(screen.getByRole("searchbox").getAttribute("data-part")).toBe("filters-search");
});

test("a toggle button: pressed or not, its name the same either way, its tooltip its description; a press reports", async () => {
  const onPress = vi.fn();
  function Chip() {
    const [on, setOn] = useState(true);
    return (
      <Toolbar label="What is shown">
        <ToolbarButton part="chip" label="Messages" pressed={on} title={on ? "Hide messages · 85" : "Show messages"} onPress={() => (onPress(), setOn(!on))}>
          <svg />
          <span>Messages</span> <span>85</span>
        </ToolbarButton>
        <ToolbarButton onPress={() => {}}>Plain</ToolbarButton>
      </Toolbar>
    );
  }
  render(<Chip />);
  const user = userEvent.setup();
  const chip = () => screen.getByRole("button", { name: "Messages" });
  expect(chip().getAttribute("aria-pressed")).toBe("true");
  // A tooltip on a control named otherwise (aria-label) is its description (the accessible name computation's last step).
  expect(chip().getAttribute("title")).toBe("Hide messages · 85");
  // A plain button says nothing of pressing.
  expect(screen.getByRole("button", { name: "Plain" }).hasAttribute("aria-pressed")).toBe(false);
  await user.tab();
  expect(document.activeElement).toBe(chip());
  await user.keyboard(" ");
  expect(chip().getAttribute("aria-pressed")).toBe("false");
  expect(chip().getAttribute("title")).toBe("Show messages");
  await user.keyboard("{Enter}");
  await user.click(chip());
  expect(onPress).toHaveBeenCalledTimes(3);
  expect(chip().getAttribute("aria-pressed")).toBe("false");
  expect(screen.getByRole("button", { name: "Messages", pressed: false })).toBe(chip());
  // Moving along the toolbar presses nothing.
  await user.keyboard("{ArrowRight}{ArrowLeft}");
  expect(onPress).toHaveBeenCalledTimes(3);
});

test("a page's chip: its class, data-* attributes and style on it, the pointer's coming and going heard, a press still a press", async () => {
  const onPress = vi.fn();
  const heard: string[] = [];
  render(
    <Toolbar label="Clusters">
      <ToolbarButton
        part="cluster"
        className="imap__cluster"
        data-preview=""
        data-ai={undefined}
        style={{ "--dot": "var(--c-blue)" } as CSSProperties}
        pressed={false}
        title="Walks by the sea"
        onPress={onPress}
        onPointerEnter={(event) => heard.push(`enter ${event.currentTarget.textContent}`)}
        onPointerLeave={(event) => heard.push(`leave ${event.currentTarget.textContent}`)}
      >
        Sea
      </ToolbarButton>
    </Toolbar>,
  );
  const user = userEvent.setup();
  const chip = screen.getByRole("button", { name: "Sea" });
  expect(chip.className).toBe("imap__cluster");
  expect(chip.getAttribute("data-part")).toBe("cluster");
  expect(chip.getAttribute("data-preview")).toBe("");
  expect(chip.hasAttribute("data-ai")).toBe(false);
  expect(chip.style.getPropertyValue("--dot")).toBe("var(--c-blue)");
  expect(chip.getAttribute("aria-pressed")).toBe("false");
  await user.hover(chip);
  await user.unhover(chip);
  expect(heard).toEqual(["enter Sea", "leave Sea"]);
  await user.click(chip);
  expect(onPress).toHaveBeenCalledTimes(1);
});

test("a button that cannot act now stays a stop, says so, and does nothing on a press, a key or a click", async () => {
  const onPress = vi.fn();
  render(
    <Toolbar label="Pages">
      <ToolbarButton onPress={() => {}}>Previous</ToolbarButton>
      <ToolbarButton disabled onPress={onPress}>
        Next
      </ToolbarButton>
      <ToolbarButton onPress={() => {}}>Last</ToolbarButton>
    </Toolbar>,
  );
  const user = userEvent.setup();
  const next = screen.getByRole("button", { name: "Next" });
  expect(next.getAttribute("aria-disabled")).toBe("true");
  expect(next.hasAttribute("disabled")).toBe(false);
  expect(next.hasAttribute("data-disabled")).toBe(true);
  await user.tab();
  expect(focusedName()).toBe("Previous");
  await user.keyboard("{ArrowRight}");
  expect(document.activeElement).toBe(next);
  await user.keyboard("{Enter} ");
  await user.click(next);
  expect(onPress).not.toHaveBeenCalled();
  await user.keyboard("{ArrowRight}");
  expect(focusedName()).toBe("Last");
  // Today's buttons say nothing of it.
  expect(screen.getByRole("button", { name: "Last" }).hasAttribute("aria-disabled")).toBe(false);
});

test("axe finds nothing wrong", async () => {
  const { container } = setup();
  expect((await axe.run(container, { rules: { "color-contrast": { enabled: false } } })).violations.map((v) => v.id)).toEqual([]);
});
