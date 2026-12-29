// @vitest-environment jsdom
// The seam's command list: its names, roles, parts and states; the focus in its box as it opens and the first entry
// highlighted; typing narrowing by the page's matching (or the library's), the order kept and the first highlighted
// again; ↓ and ↑ wrapping, Enter and a press picking, Escape and a press on the dimmed page asking to close; what is said
// when nothing matches; the focus kept inside by Tab, and back on what opened it as it closes (taken off the page too);
// ⌘K still reaching the window; and axe, closed and open.

import "./testing/setup.ts";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { useEffect, useState } from "react";
import { expect, test, vi } from "vitest";
import { Button } from "./button.tsx";
import { CommandList, type CommandEntry } from "./command.tsx";

/** Two frames: the dialog takes the focus, and gives it back, once the page has settled. */
const settled = () => act(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));

/** A made-up garden's places: two sharing a label (the keys tell them apart), and keys with spaces in them. */
const ENTRIES: CommandEntry[] = [
  { key: "page/Garden", label: "Garden", detail: "page" },
  { key: "garden/Beds", label: "Beds", detail: "garden" },
  { key: "garden/Paths", label: "Paths", detail: "garden" },
  { key: "garden · tables/Beds", label: "Beds", detail: "garden · tables" },
  { key: "page/Shed", label: "Shed", detail: "page" },
];

/** Every word typed found in the label and detail together (as Jump to's). */
const byWords = (entry: CommandEntry, typed: string) =>
  typed
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((word) => `${entry.label} ${entry.detail}`.toLowerCase().includes(word));

/** Whether an element is inert, by its own or an ancestor's (UI SDK sets the property; jsdom has no such property of its own). */
const inert = (element: Element): boolean => {
  for (let at: Element | null = element; at; at = at.parentElement) if ((at as HTMLElement).inert === true || at.hasAttribute("inert")) return true;
  return false;
};

const dialog = () => screen.queryByRole("dialog");
const box = () => screen.getByRole("combobox");
const focused = () => document.activeElement;
const options = () => screen.queryAllByRole("option").filter((option) => !option.hidden);
const labels = () => options().map((option) => option.querySelector('[data-part="command-label"]')!.textContent);
const highlighted = () => {
  const on = options().filter((option) => option.hasAttribute("data-highlighted"));
  expect(on.length).toBeLessThanOrEqual(1);
  return on[0]?.textContent ?? null;
};
const none = () => document.querySelector('[data-part="command-none"]')!;

/** A page whose "Find" opens the list; ⌘K (Ctrl+K) on the window opens or closes it, as the console's does. */
function setup({ mounted = false, matches = byWords as ((entry: CommandEntry, typed: string) => boolean) | undefined, part }: { mounted?: boolean; matches?: (entry: CommandEntry, typed: string) => boolean; part?: string } = {}) {
  const onPick = vi.fn();
  const onClose = vi.fn();
  const windowKeys: string[] = [];
  function Page() {
    const [open, setOpen] = useState(false);
    useEffect(() => {
      const onKey = (event: KeyboardEvent) => {
        windowKeys.push(event.key);
        if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
          event.preventDefault();
          setOpen((was) => !was);
        }
      };
      addEventListener("keydown", onKey);
      return () => removeEventListener("keydown", onKey);
    }, []);
    const list = (
      <CommandList
        open={open}
        label="Go to"
        placeholder="A place"
        entries={ENTRIES}
        matches={matches}
        none="Nothing called that."
        before={<span data-testid="before">⌕</span>}
        after={<kbd>Esc</kbd>}
        part={part}
        onPick={(key) => (onPick(key), setOpen(false))}
        onClose={() => (onClose(), setOpen(false))}
      />
    );
    return (
      <main>
        <Button onPress={() => setOpen(true)}>
          Find
        </Button>
        <button type="button">Behind</button>
        {/* Drawn only while open (as Jump to is), or kept on the page and closed. */}
        {mounted ? list : open && list}
      </main>
    );
  }
  const view = render(<Page />);
  const user = userEvent.setup();
  const open = async () => {
    await user.click(screen.getByRole("button", { name: "Find" }));
    await settled();
  };
  return { user, onPick, onClose, windowKeys, open, container: view.container };
}

test.each([false, true])("it is a dialog named by its label, its box a combobox controlling the listbox of options, its parts named (kept on the page: %s)", async (mounted) => {
  const { open } = setup({ mounted });
  expect(dialog()).toBeNull();
  await open();
  const panel = screen.getByRole("dialog", { name: "Go to" });
  expect(panel.getAttribute("aria-modal")).toBe("true");
  expect(panel.getAttribute("data-part")).toBe("command");
  expect(panel.hasAttribute("data-dialog")).toBe(true);
  expect(screen.getByRole("combobox", { name: "Go to" })).toBe(box());
  expect(box().getAttribute("placeholder")).toBe("A place");
  expect(box().getAttribute("data-part")).toBe("command-input");
  const list = screen.getByRole("listbox");
  expect(list.getAttribute("data-part")).toBe("command-list");
  expect(box().getAttribute("aria-controls")).toBe(list.id);
  expect(box().getAttribute("aria-expanded")).toBe("true");
  // The field holds the page's icon, the box and its hint, in that order.
  const field = box().closest('[data-part="command-field"]')!;
  expect([...field.children].map((child) => child.getAttribute("data-testid") ?? child.tagName)).toEqual(["before", "INPUT", "KBD"]);
  // Each option is named by its label and detail, its parts named; two of one label are both there.
  expect(options().map((option) => option.getAttribute("data-part"))).toEqual(Array(5).fill("command-item"));
  expect(screen.getAllByRole("option", { name: "Beds garden" })).toHaveLength(1);
  expect(screen.getAllByRole("option", { name: "Beds garden · tables" })).toHaveLength(1);
  expect(options()[0]!.querySelector('[data-part="command-detail"]')!.textContent).toBe("page");
  expect(document.querySelectorAll('[data-part="dialog-scrim"]')).toHaveLength(1);
  // Nothing said while something matches.
  expect(none().hasAttribute("data-empty")).toBe(false);
  expect(none().textContent).toBe("");
});

test("a page may name its panel", async () => {
  const { open } = setup({ part: "jump" });
  await open();
  expect(dialog()!.getAttribute("data-part")).toBe("jump");
});

test("as it opens, the focus is in the box and the first entry is highlighted, the selected option the box points at", async () => {
  const { open } = setup();
  await open();
  expect(focused()).toBe(box());
  expect(highlighted()).toBe("Garden page");
  const first = options()[0]!;
  expect(first.getAttribute("aria-selected")).toBe("true");
  // Its id holds no space (a key with spaces in it is escaped), so the box's pointer finds it.
  expect(options().every((option) => !/\s/.test(option.id))).toBe(true);
  expect(document.getElementById(box().getAttribute("aria-activedescendant")!)).toBe(first);
});

test("typing narrows the list by the page's matching, keeps its order, and highlights the first shown again", async () => {
  const { user, open } = setup();
  await open();
  await user.keyboard("{ArrowDown}{ArrowDown}");
  expect(highlighted()).toBe("Paths garden");
  await user.keyboard("beds");
  expect(labels()).toEqual(["Beds", "Beds"]);
  expect(highlighted()).toBe("Beds garden");
  // Every word, anywhere in the label and detail together.
  await user.keyboard(" tab");
  expect(labels()).toEqual(["Beds"]);
  expect(highlighted()).toBe("Beds garden · tables");
  await user.clear(box());
  expect(labels()).toEqual(["Garden", "Beds", "Paths", "Beds", "Shed"]);
  expect(highlighted()).toBe("Garden page");
  // Words in any order: the page's rule, not the library's.
  await user.keyboard("garden paths");
  expect(labels()).toEqual(["Paths"]);
});

test("without the page's matching, the library's own narrows the list by label and detail", async () => {
  const { user, open } = setup({ matches: undefined });
  await open();
  await user.keyboard("shed");
  expect(labels()).toEqual(["Shed"]);
  await user.clear(box());
  await user.keyboard("tables");
  expect(labels()).toEqual(["Beds"]);
});

test("↓ and ↑ move the highlight and wrap, the focus staying in the box; Enter picks the highlighted entry by its key", async () => {
  const { user, open, onPick } = setup();
  await open();
  await user.keyboard("{ArrowUp}");
  expect(highlighted()).toBe("Shed page");
  await user.keyboard("{ArrowDown}");
  expect(highlighted()).toBe("Garden page");
  await user.keyboard("{ArrowDown}{ArrowDown}{ArrowDown}");
  expect(highlighted()).toBe("Beds garden · tables");
  expect(focused()).toBe(box());
  await user.keyboard("{Enter}");
  expect(onPick).toHaveBeenCalledExactlyOnceWith("garden · tables/Beds");
});

test("the pointer over an entry highlights it, and a press picks it, the focus staying in the box", async () => {
  const { user, open, onPick } = setup();
  await open();
  await user.hover(options()[2]!);
  expect(highlighted()).toBe("Paths garden");
  expect(focused()).toBe(box());
  await user.click(options()[4]!);
  expect(onPick).toHaveBeenCalledExactlyOnceWith("page/Shed");
});

test("nothing matching, it says so, and Enter picks nothing", async () => {
  const { user, open, onPick } = setup();
  await open();
  await user.keyboard("compost");
  expect(options()).toEqual([]);
  expect(none().hasAttribute("data-empty")).toBe(true);
  expect(none().textContent).toBe("Nothing called that.");
  expect(none().getAttribute("role")).toBe("status");
  await user.keyboard("{Enter}");
  expect(onPick).not.toHaveBeenCalled();
  expect(dialog()).not.toBeNull();
});

test.each([
  [false, ""],
  [true, ""],
  [false, "bed"],
  [true, "bed"],
])("Escape asks to close at once and once, and the focus goes back to what opened it (kept on the page: %s; typed: %j)", async (mounted, typed) => {
  const { user, open, onClose } = setup({ mounted });
  await open();
  if (typed) await user.keyboard(typed);
  await user.keyboard("{Escape}");
  expect(onClose).toHaveBeenCalledOnce();
  expect(dialog()).toBeNull();
  await settled();
  expect(focused()).toBe(screen.getByRole("button", { name: "Find" }));
  // Opened again, it starts afresh.
  await open();
  expect(box()).toHaveProperty("value", "");
  expect(options()).toHaveLength(5);
});

test("a press on the dimmed page asks it to close, the focus back on what opened it", async () => {
  const { user, open, onClose } = setup();
  await open();
  await user.click(document.querySelector('[data-part="dialog-scrim"]')!);
  expect(onClose).toHaveBeenCalledOnce();
  expect(dialog()).toBeNull();
  await settled();
  expect(focused()).toBe(screen.getByRole("button", { name: "Find" }));
});

test("Tab and Shift+Tab keep the focus in the box, and the page behind is out of reach", async () => {
  const { user, open } = setup();
  await open();
  await user.tab();
  expect(focused()).toBe(box());
  await user.tab({ shift: true });
  expect(focused()).toBe(box());
  expect(inert(screen.getByRole("button", { name: "Behind", hidden: true }))).toBe(true);
  expect(inert(dialog()!)).toBe(false);
});

test("⌘K in the box reaches the window: the page takes the list off the page, and the focus goes back to what opened it", async () => {
  const { user, open, windowKeys, onClose } = setup();
  await open();
  await user.keyboard("{Meta>}k{/Meta}");
  expect(windowKeys).toContain("k");
  expect(dialog()).toBeNull();
  expect(onClose).not.toHaveBeenCalled();
  await settled();
  expect(focused()).toBe(screen.getByRole("button", { name: "Find" }));
});

test("axe finds nothing wrong, closed, open, and with nothing matching", async () => {
  const { user, open, container } = setup();
  const check = async () => (await axe.run(container, { rules: { "color-contrast": { enabled: false } } })).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html).join(" | ")}`);
  expect(await check()).toEqual([]);
  await open();
  expect(await check()).toEqual([]);
  await user.keyboard("compost");
  expect(await check()).toEqual([]);
});
