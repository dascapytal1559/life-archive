// @vitest-environment jsdom
// The seam's dialog: its name and parts, the focus on its first control as it opens, kept inside (Tab wraps), and back
// on what opened it as it closes (taken off the page too), Escape and its ✕ asking to close and a press behind not
// (unless a page asks for that: closeOnOutsidePress), the page behind inert while it is open, and a dialog opened from a
// sheet closing before the sheet does.

import "./testing/setup.ts";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { useState } from "react";
import { expect, test, vi } from "vitest";
import { Button } from "./button.tsx";
import { Dialog } from "./dialog.tsx";
import { Sheet } from "./sheet.tsx";

/** Two frames: the dialog takes the focus, and gives it back, once the page has settled. */
const settled = () => act(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));

/** Whether an element is inert, by its own or an ancestor's (UI SDK sets the property; jsdom has no such property of its own). */
const inert = (element: Element): boolean => {
  for (let at: Element | null = element; at; at = at.parentElement) if ((at as HTMLElement).inert === true || at.hasAttribute("inert")) return true;
  return false;
};

const dialog = () => screen.queryByRole("dialog");
const focused = () => document.activeElement;
const button = (name: string) => screen.getByRole("button", { name });

/** A page whose "Show the chat" opens a dialog of a chat, drawn as the conversation draws one: its header with its ✕, and its body. */
function setup({ mounted = false, part, outside }: { mounted?: boolean; part?: string; outside?: boolean } = {}) {
  const onClose = vi.fn();
  function Page() {
    const [open, setOpen] = useState(false);
    const close = () => (onClose(), setOpen(false));
    const panel = (
      <Dialog open={open} label="Ada Sample" part={part} closeOnOutsidePress={outside} onClose={close}>
        <header>
          <h2>Ada Sample</h2>
          <button type="button" aria-label="Back to the row" onClick={close}>
            ✕
          </button>
        </header>
        <button type="button">Earlier messages</button>
        <button type="button">Later messages</button>
      </Dialog>
    );
    return (
      <main>
        <Button onPress={() => setOpen(true)}>
          Show the chat
        </Button>
        <button type="button">Behind</button>
        {/* Drawn only while open, or kept on the page and closed. */}
        {mounted ? panel : open && panel}
      </main>
    );
  }
  const view = render(<Page />);
  return { user: userEvent.setup(), onClose, container: view.container };
}

test.each([false, true])("it is named by its label, modal, its parts named for the skin (kept on the page: %s)", async (mounted) => {
  const { user } = setup({ mounted });
  expect(dialog()).toBeNull();
  await user.click(button("Show the chat"));
  expect(screen.getByRole("dialog", { name: "Ada Sample" })).toBe(dialog());
  expect(dialog()!.getAttribute("aria-modal")).toBe("true");
  expect(dialog()!.getAttribute("data-part")).toBe("dialog");
  expect(dialog()!.hasAttribute("data-dialog")).toBe(true);
  expect(document.querySelectorAll('[data-part="dialog-scrim"]')).toHaveLength(1);
});

test("a page may name its panel", async () => {
  const { user } = setup({ part: "conversation" });
  await user.click(button("Show the chat"));
  expect(dialog()!.getAttribute("data-part")).toBe("conversation");
  expect(dialog()!.hasAttribute("data-dialog")).toBe(true);
});

test.each([false, true])("the focus goes to its first control as it opens, Tab and Shift+Tab wrap inside it, and it goes back to what opened it (kept on the page: %s)", async (mounted) => {
  const { user, onClose } = setup({ mounted });
  await user.tab();
  await user.keyboard("{Enter}");
  await settled();
  expect(focused()).toBe(button("Back to the row"));
  await user.tab();
  await user.tab();
  expect(focused()).toBe(button("Later messages"));
  await user.tab();
  expect(focused()).toBe(button("Back to the row"));
  await user.tab({ shift: true });
  expect(focused()).toBe(button("Later messages"));
  await user.keyboard("{Escape}");
  expect(onClose).toHaveBeenCalledOnce();
  expect(dialog()).toBeNull();
  await settled();
  expect(focused()).toBe(button("Show the chat"));
});

test.each([false, true])("its ✕ asks it to close, the focus back on what opened it (kept on the page: %s)", async (mounted) => {
  const { user, onClose } = setup({ mounted });
  await user.click(button("Show the chat"));
  await settled();
  await user.keyboard("{Enter}");
  expect(onClose).toHaveBeenCalledOnce();
  expect(dialog()).toBeNull();
  await settled();
  expect(focused()).toBe(button("Show the chat"));
});

test("the page behind is inert while it is open, and usable again once it closes; a press behind does not close it", async () => {
  const { user, onClose } = setup();
  await user.click(button("Show the chat"));
  await settled();
  expect(inert(screen.getByRole("button", { name: "Behind", hidden: true }))).toBe(true);
  expect(inert(dialog()!)).toBe(false);
  await user.click(document.querySelector('[data-part="dialog-scrim"]')!);
  expect(onClose).not.toHaveBeenCalled();
  expect(dialog()).not.toBeNull();
  await user.keyboard("{Escape}");
  await settled();
  expect(inert(button("Behind"))).toBe(false);
});

test.each([false, true])("asked to, a press on the dimmed page asks it to close, the focus back on what opened it (kept on the page: %s)", async (mounted) => {
  const { user, onClose } = setup({ mounted, outside: true });
  await user.click(button("Show the chat"));
  await settled();
  // A press inside it is not one outside.
  await user.click(button("Earlier messages"));
  expect(onClose).not.toHaveBeenCalled();
  await user.click(document.querySelector('[data-part="dialog-scrim"]')!);
  expect(onClose).toHaveBeenCalledOnce();
  expect(dialog()).toBeNull();
  await settled();
  expect(focused()).toBe(button("Show the chat"));
});

test("opened from inside a sheet, Escape closes the dialog alone, the focus back in the sheet; the next closes the sheet", async () => {
  const closed: string[] = [];
  function Page() {
    const [open, setOpen] = useState(true);
    const [reading, setReading] = useState(false);
    return (
      <main>
        <button type="button">First row</button>
        {open && (
          <Sheet open title="Message" side="right" onClose={() => (closed.push("sheet"), setOpen(false))}>
            <Button onPress={() => setReading(true)}>
              Show the chat
            </Button>
            {reading && (
              <Dialog open label="Ada Sample" onClose={() => (closed.push("dialog"), setReading(false))}>
                <button type="button" aria-label="Back to the row" onClick={() => setReading(false)}>
                  ✕
                </button>
              </Dialog>
            )}
          </Sheet>
        )}
      </main>
    );
  }
  render(<Page />);
  const user = userEvent.setup();
  await settled();
  await user.click(button("Show the chat"));
  await settled();
  expect(focused()).toBe(button("Back to the row"));
  // The sheet waits under it, as the page does.
  expect(inert(screen.getByRole("button", { name: "Show the chat", hidden: true }))).toBe(true);
  await user.keyboard("{Escape}");
  expect(closed).toEqual(["dialog"]);
  expect(screen.getByRole("dialog", { name: "Message" })).toBeTruthy();
  await settled();
  expect(focused()).toBe(button("Show the chat"));
  await user.keyboard("{Escape}");
  expect(closed).toEqual(["dialog", "sheet"]);
  expect(dialog()).toBeNull();
});

test("axe finds nothing wrong, closed or open", async () => {
  const { user, container } = setup();
  const check = async () => (await axe.run(container, { rules: { "color-contrast": { enabled: false } } })).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html).join(" | ")}`);
  expect(await check()).toEqual([]);
  await user.click(button("Show the chat"));
  expect(await check()).toEqual([]);
});
