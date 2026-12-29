// @vitest-environment jsdom
// The seam's popover: what its button and panel are called and say, the parts and classes a page gives them, where it
// opens, how it opens (a click, Enter, Space) and closes (the button again, Escape, a press beside it, the page's own
// close, the focus leaving), where the focus goes in and back, the open state held by the page, the first focus the
// page names, the button inside a heading of the page's, Escape as the topmost layer's alone (a popover in a popover,
// a menu in a popover, a popover in a sheet) and never a page-wide listener's (pageKey), its button as a toolbar's stop,
// and axe on it open and closed.

import "./testing/setup.ts";
import "./testing/strict.ts";
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { useState, type ReactNode } from "react";
import { afterEach, expect, test, vi } from "vitest";
import { Button } from "./button.tsx";
import { Menu } from "./menu.tsx";
import { pageKey } from "./pageKey.ts";
import { openerOf, Popover } from "./popover.tsx";
import { Sheet } from "./sheet.tsx";
import { Toolbar, ToolbarButton } from "./toolbar.tsx";

/** Waits two frames: what a popup schedules as it opens, and what must pass before it opens again after closing. */
const frames = () => act(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));

/** What a page-wide listener would act on, a key at a time: its own name for the key, or "-" when the key is not its own. */
const page: string[] = [];
const stand = (event: KeyboardEvent) => page.push(pageKey(event) ?? "-");
addEventListener("keydown", stand);
afterEach(() => void page.splice(0));

const TAGS = ["work", "school", "family"];

/** Hide as the page has it: an icon button opening a panel of switches and a button that closes it, between two other buttons. */
function setup(props: Partial<Parameters<typeof Popover>[0]> = {}) {
  const onBeside = vi.fn();
  const onOpenChange = vi.fn<(open: boolean) => void>();
  const view = render(
    <div>
      <button type="button">Before</button>
      <Popover label="Hide by tag" buttonLabel="Hide" title="Hide by tag (1 on)" button={<svg width={16} height={16} data-testid="eye" />} onOpenChange={onOpenChange} {...props}>
        {props.children ??
          ((close) => (
            <>
              {TAGS.map((tag) => (
                <label key={tag}>
                  <input type="checkbox" /> {tag}
                </label>
              ))}
              <button type="button" onClick={close}>
                Select all
              </button>
            </>
          ))}
      </Popover>
      <Button onPress={onBeside}>After</Button>
    </div>,
  );
  return { user: userEvent.setup(), onBeside, onOpenChange, container: view.container };
}

const hide = () => screen.getByRole("button", { name: "Hide" });
const panel = () => screen.queryByRole("dialog", { name: "Hide by tag" });
const focused = () => document.activeElement;
const box = (name: string) => screen.getByRole("checkbox", { name });

test("the button is named, with its tooltip, says it opens a dialog and whether it is open, and is drawn by its part", async () => {
  const { user } = setup();
  expect(hide().getAttribute("title")).toBe("Hide by tag (1 on)");
  expect(hide().getAttribute("aria-haspopup")).toBe("dialog");
  expect(hide().getAttribute("aria-expanded")).toBe("false");
  expect(hide().hasAttribute("data-open")).toBe(false);
  expect(hide().getAttribute("data-part")).toBe("popover-button");
  expect(within(hide()).getByTestId("eye")).toBeTruthy();
  expect(panel()).toBeNull();
  await user.click(hide());
  expect(hide().getAttribute("aria-expanded")).toBe("true");
  expect(hide().hasAttribute("data-open")).toBe(true);
  expect(hide().getAttribute("aria-controls")).toBe(panel()!.id);
});

test("a button of words is named by them; the page names the button's part and gives it and the panel its classes", async () => {
  const { user } = setup({ buttonLabel: undefined, button: "Changes", label: "Changes", part: "changes-button", className: "demos__method", panelClassName: "tag-filter__panel changes-panel" });
  const button = screen.getByRole("button", { name: "Changes" });
  expect(button.getAttribute("data-part")).toBe("changes-button");
  expect(button.className).toBe("demos__method");
  await user.click(button);
  const opened = screen.getByRole("dialog", { name: "Changes" });
  expect(opened.className).toBe("tag-filter__panel changes-panel");
  expect(opened.getAttribute("data-part")).toBe("popover");
});

test("the panel is named by its label, not its button, is in the top layer in place, and opens on the side and at the edges asked", async () => {
  const { user, container } = setup({ side: "top", align: "end" });
  container.style.paddingTop = "400px"; // Room above the button, which a real browser needs to open it there.
  await user.click(hide());
  expect(panel()!.getAttribute("data-part")).toBe("popover");
  expect(panel()!.hasAttribute("popover")).toBe(true);
  expect(container.contains(panel())).toBe(true);
  expect(panel()!.getAttribute("data-side")).toBe("top");
  expect(panel()!.getAttribute("data-align")).toBe("end");
});

test("unless said, it opens under its button with their left edges lined up", async () => {
  const { user } = setup();
  await user.click(hide());
  expect(panel()!.getAttribute("data-side")).toBe("bottom");
  expect(panel()!.getAttribute("data-align")).toBe("start");
});

test("a click opens it with the focus on its first control, and a click on the button again closes it", async () => {
  const { user, onOpenChange } = setup();
  await user.click(hide());
  await frames();
  expect(focused()).toBe(box("work"));
  expect(onOpenChange.mock.calls).toEqual([[true]]);
  await user.click(hide());
  expect(panel()).toBeNull();
  expect(onOpenChange.mock.calls).toEqual([[true], [false]]);
});

test.each(["{Enter}", " "])("%s on the button opens it with the focus on its first control, and again on the button closes it", async (key) => {
  const { user } = setup();
  await user.tab();
  await user.tab();
  expect(focused()).toBe(hide());
  await user.keyboard(key);
  await frames();
  expect(panel()).not.toBeNull();
  expect(focused()).toBe(box("work"));
  await user.tab({ shift: true });
  expect(focused()).toBe(hide());
  await user.keyboard(key);
  expect(panel()).toBeNull();
  expect(focused()).toBe(hide());
});

test("Escape closes it, the focus back on its button, and no page-wide listener has the key", async () => {
  const { user } = setup();
  await user.click(hide());
  await frames();
  await user.keyboard("{Escape}");
  expect(panel()).toBeNull();
  expect(focused()).toBe(hide());
  expect(page).toEqual(["-"]);
  // On the closed popover's button, Escape is the page's again.
  await user.keyboard("{Escape}");
  expect(page).toEqual(["-", "Escape"]);
});

test("Escape on its button while it is open closes it, and is the page's no more than one inside it", async () => {
  const { user } = setup();
  await user.click(hide());
  await frames();
  // Shift+Tab from the first control goes back to the button, and the panel stays open.
  await user.tab({ shift: true });
  expect(focused()).toBe(hide());
  expect(panel()).not.toBeNull();
  page.splice(0);
  await user.keyboard("{Escape}");
  expect(panel()).toBeNull();
  expect(focused()).toBe(hide());
  expect(page).toEqual(["-"]);
});

test("keys pressed inside it are not the page's", async () => {
  const { user } = setup({ children: <button type="button">Plain</button> });
  await user.click(hide());
  await frames();
  expect(focused()).toBe(screen.getByRole("button", { name: "Plain" }));
  await user.keyboard("h0+");
  expect(page).toEqual(["-", "-", "-"]);
});

test("a press beside it closes it and still reaches what it pressed", async () => {
  const { user, onBeside } = setup();
  await user.click(hide());
  await frames();
  await user.click(screen.getByRole("button", { name: "After" }));
  expect(panel()).toBeNull();
  expect(onBeside).toHaveBeenCalledTimes(1);
  expect(focused()).toBe(screen.getByRole("button", { name: "After" }));
});

test("a press inside it keeps it open", async () => {
  const { user } = setup();
  await user.click(hide());
  await frames();
  await user.click(box("school"));
  expect(panel()).not.toBeNull();
  expect(box("school")).toHaveProperty("checked", true);
});

test("Tab moves through it, and from its last control goes on to what follows its button, closing it", async () => {
  const { user, onOpenChange } = setup();
  await user.click(hide());
  await frames();
  await user.tab();
  expect(focused()).toBe(box("school"));
  await user.tab();
  await user.tab();
  expect(focused()).toBe(screen.getByRole("button", { name: "Select all" }));
  await user.tab();
  expect(focused()).toBe(screen.getByRole("button", { name: "After" }));
  expect(panel()).toBeNull();
  expect(onOpenChange.mock.calls.at(-1)).toEqual([false]);
});

test("a control inside closes it by the close it is given, the focus back on the button", async () => {
  const { user, onOpenChange } = setup();
  await user.click(hide());
  await frames();
  await user.click(screen.getByRole("button", { name: "Select all" }));
  expect(panel()).toBeNull();
  expect(onOpenChange.mock.calls).toEqual([[true], [false]]);
  await frames();
  expect(focused()).toBe(hide());
});

test("the page may hold whether it is open: it opens and closes as the page says, and asks the page", async () => {
  const asked: boolean[] = [];
  function Page() {
    const [open, setOpen] = useState(false);
    return (
      <>
        <Popover label="Views" button="Orbits" open={open} onOpenChange={(next) => (asked.push(next), setOpen(next))}>
          <a href="#web">Spider web</a>
        </Popover>
        <button type="button" onClick={() => setOpen(false)}>
          Shut from outside
        </button>
        <span>{open ? "open" : "shut"}</span>
      </>
    );
  }
  render(<Page />);
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "Orbits" }));
  await frames();
  expect(asked).toEqual([true]);
  expect(focused()).toBe(screen.getByRole("link", { name: "Spider web" }));
  // The page closes it while the focus is inside: the focus goes back to the button.
  await user.keyboard("{Escape}");
  expect(asked).toEqual([true, false]);
  expect(screen.getByText("shut")).toBeTruthy();
  expect(focused()).toBe(screen.getByRole("button", { name: "Orbits" }));
});

test("a page holding it shut keeps it shut", async () => {
  const asked: boolean[] = [];
  render(
    <Popover label="Views" button="Orbits" open={false} onOpenChange={(next) => asked.push(next)}>
      <a href="#web">Spider web</a>
    </Popover>,
  );
  await userEvent.setup().click(screen.getByRole("button", { name: "Orbits" }));
  expect(asked).toEqual([true]);
  expect(screen.queryByRole("dialog")).toBeNull();
});

test("the first focus goes where the page names, by a selector or a function, and to the first control when that finds nothing", async () => {
  const links = (
    <>
      <a href="#orbits">Orbits</a>
      <a href="#web" aria-current="page">
        Spider web
      </a>
    </>
  );
  const { user } = setup({ firstFocus: '[aria-current="page"]', children: links });
  await user.click(hide());
  await frames();
  expect(focused()).toBe(screen.getByRole("link", { name: "Spider web" }));
  await user.keyboard("{Escape}");
  await frames();
  document.body.replaceChildren();

  const second = setup({ firstFocus: () => document.querySelector<HTMLElement>('a[href="#orbits"]'), children: links });
  await second.user.click(hide());
  await frames();
  expect(focused()).toBe(screen.getByRole("link", { name: "Orbits" }));
  document.body.replaceChildren();

  const third = setup({ firstFocus: "[data-nothing]", children: links });
  await third.user.click(hide());
  await frames();
  expect(focused()).toBe(screen.getByRole("link", { name: "Orbits" }));
});

test("a button set inside a heading of the page's: the heading holds the button alone, the panel after it", async () => {
  const { user } = setup({
    button: "Orbits",
    buttonLabel: undefined,
    label: "Views",
    around: (button: ReactNode) => <h1>{button}</h1>,
    children: <a href="#web">Spider web</a>,
  });
  const heading = screen.getByRole("heading", { level: 1 });
  await user.click(screen.getByRole("button", { name: "Orbits" }));
  await frames();
  const views = screen.getByRole("dialog", { name: "Views" });
  expect(heading.contains(views)).toBe(false);
  expect(heading.nextElementSibling).toBe(views);
  expect(heading.textContent).toBe("Orbits");
  expect(screen.getByRole("heading", { level: 1, name: "Orbits" })).toBe(heading);
});

test("a button that cannot open it now stays a stop, says so, and opens nothing", async () => {
  const { user, onOpenChange } = setup({ disabled: true });
  expect(hide().getAttribute("aria-disabled")).toBe("true");
  await user.tab();
  await user.tab();
  expect(focused()).toBe(hide());
  await user.keyboard("{Enter}");
  await user.click(hide());
  expect(panel()).toBeNull();
  expect(onOpenChange).not.toHaveBeenCalled();
});

test("a popover opened inside another: Escape closes the inner alone, the focus back on its button; a press beside them closes both", async () => {
  const { user } = setup({
    children: (
      <Popover label="Their icon" buttonLabel="Change their icon" button="◉">
        <button type="button">New colour</button>
      </Popover>
    ),
  });
  await user.click(hide());
  await frames();
  const inner = screen.getByRole("button", { name: "Change their icon" });
  expect(focused()).toBe(inner);
  await user.keyboard("{Enter}");
  await frames();
  expect(focused()).toBe(screen.getByRole("button", { name: "New colour" }));
  await user.keyboard("{Escape}");
  expect(screen.queryByRole("dialog", { name: "Their icon" })).toBeNull();
  expect(panel()).not.toBeNull();
  expect(focused()).toBe(inner);
  await user.keyboard("{Escape}");
  expect(panel()).toBeNull();
  expect(focused()).toBe(hide());
  expect(page).toEqual(["-", "-", "-"]);

  await frames();
  await user.click(hide());
  await frames();
  await user.keyboard("{Enter}");
  await frames();
  await user.click(screen.getByRole("button", { name: "After" }));
  expect(screen.queryByRole("dialog")).toBeNull();
});

test("a menu opened inside it: Escape closes the menu alone, then the popover", async () => {
  const onChoose = vi.fn();
  const { user } = setup({
    children: <Menu label="Sort by" button="Sort" groups={[{ label: "Sort", chosen: "name", onChoose, choices: [{ key: "name", label: "Name" }, { key: "count", label: "Count" }] }]} />,
  });
  await user.click(hide());
  await frames();
  const sort = screen.getByRole("button", { name: "Sort by" });
  expect(focused()).toBe(sort);
  await user.keyboard("{Enter}");
  await frames();
  expect(screen.getByRole("menu")).toBeTruthy();
  await user.keyboard("{Escape}");
  expect(screen.queryByRole("menu")).toBeNull();
  expect(panel()).not.toBeNull();
  expect(focused()).toBe(sort);
  await user.keyboard("{Escape}");
  expect(panel()).toBeNull();
  expect(focused()).toBe(hide());
});

test("in a sheet: Escape closes the popover alone, then the sheet", async () => {
  const onClose = vi.fn();
  render(
    <Sheet open title="A person" side="right" onClose={onClose}>
      <Popover label="Their icon" buttonLabel="Change their icon" button="◉">
        <button type="button">New colour</button>
      </Popover>
    </Sheet>,
  );
  const user = userEvent.setup();
  await frames();
  await user.click(screen.getByRole("button", { name: "Change their icon" }));
  await frames();
  expect(focused()).toBe(screen.getByRole("button", { name: "New colour" }));
  await user.keyboard("{Escape}");
  expect(screen.queryByRole("dialog", { name: "Their icon" })).toBeNull();
  expect(onClose).not.toHaveBeenCalled();
  expect(focused()).toBe(screen.getByRole("button", { name: "Change their icon" }));
  await user.keyboard("{Escape}");
  expect(onClose).toHaveBeenCalledTimes(1);
});

test("what stands for a control inside it, once it closes, is its button; a control in no popover stands for itself", async () => {
  const { user } = setup();
  await user.click(hide());
  const inside = screen.getByRole("button", { name: "Select all" });
  expect(openerOf(inside)).toBe(hide());
  expect(openerOf(box("work"))).toBe(hide());
  const before = screen.getByRole("button", { name: "Before" });
  expect(openerOf(before)).toBe(before);
  expect(openerOf(null)).toBeNull();
});

test("axe finds nothing wrong, closed or open", async () => {
  const { user, container } = setup();
  const check = async () => (await axe.run(container, { rules: { "color-contrast": { enabled: false } } })).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html).join(" | ")}`);
  expect(await check()).toEqual([]);
  await user.click(hide());
  await frames();
  expect(await check()).toEqual([]);
});

/** A toolbar of chips with a popover's button among them (the calendar's People), between two other buttons. */
function setupInToolbar() {
  const view = render(
    <div>
      <button type="button">Before</button>
      <Toolbar label="What is shown">
        <ToolbarButton onPress={() => undefined}>Messages</ToolbarButton>
        <Popover label="Everyone on the day" buttonLabel="People" button="People">
          <button type="button">Arlo Dummy</button>
          <button type="button">Bodhi Standin</button>
        </Popover>
        <ToolbarButton onPress={() => undefined}>Calls</ToolbarButton>
      </Toolbar>
      <button type="button">After</button>
    </div>,
  );
  return { user: userEvent.setup(), container: view.container };
}

test("in a toolbar, its button is one of the toolbar's stops: the arrows pass along it, Enter opens it, and the panel's keys stay its own", async () => {
  const { user } = setupInToolbar();
  const people = () => screen.getByRole("button", { name: "People" });
  const name = () => focused()?.getAttribute("aria-label") ?? focused()?.textContent;
  await user.tab();
  await user.tab();
  expect(name()).toBe("Messages");
  await user.keyboard("{ArrowRight}");
  expect(focused()).toBe(people());
  expect(people().getAttribute("data-orientation")).toBe("horizontal");
  await user.keyboard("{ArrowRight}");
  expect(name()).toBe("Calls");
  await user.keyboard("{ArrowLeft}");
  // One Tab stop: the next Tab leaves the toolbar, and Shift+Tab comes back to the button.
  await user.tab();
  expect(name()).toBe("After");
  await user.tab({ shift: true });
  expect(focused()).toBe(people());
  await user.keyboard("{Enter}");
  await frames();
  const arlo = screen.getByRole("button", { name: "Arlo Dummy" });
  expect(focused()).toBe(arlo);
  // An arrow pressed in the panel roves none of the toolbar's stops, and is no page-wide listener's.
  page.splice(0);
  await user.keyboard("{ArrowRight}{ArrowLeft}{End}");
  expect(focused()).toBe(arlo);
  expect(page).toEqual(["-", "-", "-"]);
  await user.keyboard("{Escape}");
  expect(screen.queryByRole("dialog", { name: "Everyone on the day" })).toBeNull();
  expect(focused()).toBe(people());
});

test("axe finds nothing wrong with a popover in a toolbar, closed or open", async () => {
  const { user, container } = setupInToolbar();
  const check = async () => (await axe.run(container, { rules: { "color-contrast": { enabled: false } } })).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html).join(" | ")}`);
  expect(await check()).toEqual([]);
  await user.click(screen.getByRole("button", { name: "People" }));
  await frames();
  expect(await check()).toEqual([]);
});
