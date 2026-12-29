// @vitest-environment jsdom
// The seam's sheet: its name, heading and parts, the side it comes from, its ✕ and Escape (held by what is inside, and
// after a popup opened from inside it), the focus moving in as it opens and back as it closes (taken off the page too),
// the page beside it left usable, and that it is on the page only while open.

import "./testing/setup.ts";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { expect, test, vi } from "vitest";
import { Button } from "./button.tsx";
import { Dialog } from "./dialog.tsx";
import { PickList } from "./pick.tsx";
import { Sheet } from "./sheet.tsx";
import { Sortable, SortableItem } from "./sortable.tsx";
import { Stop, Stops } from "./stops.tsx";
import { pickList } from "./testing/pick.ts";

/** Two frames: the sheet takes the focus, and gives it back, once the page has settled. */
const settled = () => act(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));

/** Whether an element is inert, by its own or an ancestor's (UI SDK sets the property; jsdom has no such property of its own). */
const inert =(element: Element): boolean => {
  for (let at: Element | null = element; at; at = at.parentElement) if ((at as HTMLElement).inert === true || at.hasAttribute("inert")) return true;
  return false;
};

const sheet = () => screen.queryByRole("dialog");
const focused = () => document.activeElement;

interface Setup {
  side?: "right" | "bottom";
  holdEscape?: () => boolean;
  closeLabel?: string;
  part?: string;
  /** Open as it is drawn (a drawer drawn only while a row is open), or by the page's own button. */
  openAtFirst?: boolean;
  body?: ReactNode;
}

/** A page with a row that opens a sheet, another row beside it, and the sheet; the open state is the page's, closed by what onClose asks. */
function setup({ side = "right", holdEscape, closeLabel, part, openAtFirst = false, body }: Setup = {}) {
  const onClose = vi.fn();
  let reopen = () => {};
  function Page({ side }: { side: "right" | "bottom" }) {
    const [open, setOpen] = useState(openAtFirst);
    reopen = () => setOpen(true);
    return (
      <main>
        <Button onPress={() => setOpen(true)}>
          First row
        </Button>
        <Button>Second row</Button>
        <Sheet open={open} title="Call" side={side} part={part} closeLabel={closeLabel} holdEscape={holdEscape} onClose={() => (onClose(), setOpen(false))}>
          {body ?? (
            <>
              <Button>When</Button>
              <Button>Who</Button>
            </>
          )}
        </Sheet>
      </main>
    );
  }
  const view = render(<Page side={side} />);
  return { user: userEvent.setup(), onClose, rerender: (next: "right" | "bottom") => view.rerender(<Page side={next} />), container: view.container, reopen: () => act(reopen) };
}

test("it is named by its title, which is its heading, and its parts are named for the skin", async () => {
  const { user } = setup();
  expect(sheet()).toBeNull();
  await user.click(screen.getByRole("button", { name: "First row" }));
  expect(screen.getByRole("dialog", { name: "Call" })).toBe(sheet());
  expect(screen.getByRole("heading", { level: 2, name: "Call" }).getAttribute("data-part")).toBe("sheet-title");
  expect(sheet()!.getAttribute("data-part")).toBe("sheet");
  expect(sheet()!.hasAttribute("data-sheet")).toBe(true);
  expect([...sheet()!.children].map((part) => part.getAttribute("data-part"))).toEqual(["sheet-header", "sheet-body"]);
  expect([...sheet()!.querySelector('[data-part="sheet-header"]')!.children].map((part) => part.getAttribute("data-part"))).toEqual(["sheet-title", "sheet-close"]);
  expect(screen.getByRole("button", { name: "Close" }).getAttribute("data-part")).toBe("sheet-close");
  // Its ✕ is drawn, not written: a part of its own that the button centres, no text, and hidden from a screen reader.
  const close = screen.getByRole("button", { name: "Close" });
  expect(close.textContent).toBe("");
  expect([...close.children].map((part) => [part.tagName.toLowerCase(), part.getAttribute("data-part"), part.getAttribute("aria-hidden")])).toEqual([
    ["svg", "sheet-close-mark", "true"],
  ]);
  expect(sheet()!.querySelector('[data-part="sheet-body"]')!.textContent).toBe("WhenWho");
  // A sheet beside the page, not a modal one.
  expect(sheet()!.hasAttribute("aria-modal")).toBe(false);
});

test("a page may name its panel and its ✕", async () => {
  const { user } = setup({ part: "drawer", closeLabel: "Put it away" });
  await user.click(screen.getByRole("button", { name: "First row" }));
  expect(sheet()!.getAttribute("data-part")).toBe("drawer");
  expect(sheet()!.hasAttribute("data-sheet")).toBe(true);
  expect(screen.getByRole("button", { name: "Put it away" }).getAttribute("data-part")).toBe("sheet-close");
});

test("the side it comes from is an attribute, following the page", async () => {
  const { user, rerender } = setup({ side: "right" });
  await user.click(screen.getByRole("button", { name: "First row" }));
  expect(sheet()!.getAttribute("data-side")).toBe("right");
  rerender("bottom");
  expect(sheet()!.getAttribute("data-side")).toBe("bottom");
});

test("it is on the page while open, and gone once closed", async () => {
  const { user } = setup();
  await user.click(screen.getByRole("button", { name: "First row" }));
  expect(sheet()).not.toBeNull();
  await user.click(screen.getByRole("button", { name: "Close" }));
  expect(sheet()).toBeNull();
  expect(screen.queryByRole("button", { name: "When" })).toBeNull();
});

test("its ✕, pressed or clicked, asks it to close, and the focus goes back to the row that opened it", async () => {
  const { user, onClose, reopen } = setup();
  await user.click(screen.getByRole("button", { name: "First row" }));
  await user.click(screen.getByRole("button", { name: "Close" }));
  expect(onClose).toHaveBeenCalledOnce();
  expect(focused()).toBe(screen.getByRole("button", { name: "First row" }));
  await settled();
  await reopen();
  await settled();
  screen.getByRole("button", { name: "Close" }).focus();
  await user.keyboard("{Enter}");
  expect(onClose).toHaveBeenCalledTimes(2);
  expect(sheet()).toBeNull();
});

test("opened by keyboard, the focus moves to the sheet itself, then Tab to its ✕ and on into it; Escape closes it, the focus back on the row", async () => {
  const { user, onClose } = setup();
  await user.tab();
  expect(focused()).toBe(screen.getByRole("button", { name: "First row" }));
  await user.keyboard("{Enter}");
  await settled();
  expect(focused()).toBe(sheet());
  await user.tab();
  expect(focused()).toBe(screen.getByRole("button", { name: "Close" }));
  await user.tab();
  expect(focused()).toBe(screen.getByRole("button", { name: "When" }));
  await user.keyboard("{Escape}");
  expect(onClose).toHaveBeenCalledOnce();
  expect(sheet()).toBeNull();
  expect(focused()).toBe(screen.getByRole("button", { name: "First row" }));
});

test("drawn open (a drawer drawn only while its row is open), it takes the focus, and taken off the page it gives it back", async () => {
  function Page() {
    const [open, setOpen] = useState(false);
    return (
      <main>
        <Button onPress={() => setOpen(true)}>
          First row
        </Button>
        {open && (
          <Sheet open title="Call" side="right" onClose={() => setOpen(false)}>
            <button type="button">When</button>
          </Sheet>
        )}
      </main>
    );
  }
  render(<Page />);
  const user = userEvent.setup();
  await user.tab();
  await user.keyboard("{Enter}");
  await settled();
  expect(focused()).toBe(sheet());
  await user.keyboard("{Escape}");
  expect(sheet()).toBeNull();
  await settled();
  expect(focused()).toBe(screen.getByRole("button", { name: "First row" }));
  // The ✕, which goes with the sheet, too.
  await user.keyboard("{Enter}");
  await settled();
  await user.click(screen.getByRole("button", { name: "Close" }));
  await settled();
  expect(focused()).toBe(screen.getByRole("button", { name: "First row" }));
});

test("the focus goes back to the last row the focus was on beside it (another row clicked while it was open)", async () => {
  const { user } = setup();
  await user.click(screen.getByRole("button", { name: "First row" }));
  await settled();
  await user.click(screen.getByRole("button", { name: "Second row" }));
  // It stays open, and the focus stays where the click put it.
  expect(sheet()).not.toBeNull();
  expect(focused()).toBe(screen.getByRole("button", { name: "Second row" }));
  await user.click(screen.getByRole("button", { name: "When" }));
  await user.keyboard("{Escape}");
  expect(sheet()).toBeNull();
  expect(focused()).toBe(screen.getByRole("button", { name: "Second row" }));
});

test("a popup's option beside it is no place to come back to: the focus goes back to the popup's button", async () => {
  function Page() {
    const [open, setOpen] = useState(false);
    const [chosen, setChosen] = useState<string[]>([]);
    return (
      <main>
        <Button onPress={() => setOpen(true)}>
          First row
        </Button>
        <PickList label="App" summary="All" options={[{ value: "sms", label: "SMS" }]} any="All" multiple chosen={chosen} onChoose={setChosen} />
        <Sheet open={open} title="Call" side="right" onClose={() => setOpen(false)}>
          <button type="button">When</button>
        </Sheet>
      </main>
    );
  }
  render(<Page />);
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "First row" }));
  await settled();
  act(() => pickList("App", "All").focus());
  await user.keyboard("{Enter}");
  await settled();
  expect(screen.getByRole("listbox").contains(focused())).toBe(true);
  await user.click(screen.getByRole("button", { name: "When" }));
  expect(screen.queryByRole("listbox")).toBeNull();
  await user.keyboard("{Escape}");
  expect(sheet()).toBeNull();
  expect(focused()).toBe(pickList("App", "All"));
});

test("the page beside it stays usable: not inert, and a press on it does not close the sheet", async () => {
  const { user, onClose } = setup();
  await user.click(screen.getByRole("button", { name: "First row" }));
  const beside = screen.getByRole("button", { name: "Second row" });
  expect(inert(beside)).toBe(false);
  expect(beside.closest("[aria-hidden]")).toBeNull();
  await user.click(beside);
  expect(focused()).toBe(beside);
  await user.click(document.body);
  expect(onClose).not.toHaveBeenCalled();
  expect(sheet()).not.toBeNull();
});

test("Escape held by what is inside (an open editor's) leaves it open; the next, not held, closes it", async () => {
  let held = true;
  const holdEscape = vi.fn(() => held);
  const { user, onClose } = setup({ holdEscape });
  await user.click(screen.getByRole("button", { name: "First row" }));
  await user.click(screen.getByRole("button", { name: "When" }));
  await user.keyboard("{Escape}");
  expect(holdEscape).toHaveBeenCalledOnce();
  expect(onClose).not.toHaveBeenCalled();
  expect(sheet()).not.toBeNull();
  expect(focused()).toBe(screen.getByRole("button", { name: "When" }));
  held = false;
  await user.keyboard("{Escape}");
  expect(onClose).toHaveBeenCalledOnce();
  expect(sheet()).toBeNull();
});

test("its ✕ is never held", async () => {
  const holdEscape = vi.fn(() => true);
  const { user, onClose } = setup({ holdEscape });
  await user.click(screen.getByRole("button", { name: "First row" }));
  await user.click(screen.getByRole("button", { name: "Close" }));
  expect(onClose).toHaveBeenCalledOnce();
  expect(holdEscape).not.toHaveBeenCalled();
});

test("a popup opened from inside it closes on its own Escape first; the next closes the sheet", async () => {
  function Picker() {
    const [chosen, setChosen] = useState<string[]>([]);
    return <PickList label="App" summary="All" options={[{ value: "sms", label: "SMS" }]} any="All" multiple chosen={chosen} onChoose={setChosen} />;
  }
  const { user, onClose } = setup({ body: <Picker /> });
  await user.click(screen.getByRole("button", { name: "First row" }));
  await user.click(pickList("App", "All"));
  expect(screen.queryByRole("listbox")).not.toBeNull();
  await settled(); // The list has taken the focus: a real browser gives it a frame later.
  await user.keyboard("{Escape}");
  expect(screen.queryByRole("listbox")).toBeNull();
  expect(onClose).not.toHaveBeenCalled();
  expect(focused()).toBe(pickList("App", "All"));
  await user.keyboard("{Escape}");
  expect(onClose).toHaveBeenCalledOnce();
});

test("what it holds may take the focus as it opens (Add, on its first field), and keeps it", async () => {
  function Form() {
    const first = useRef<HTMLInputElement>(null);
    useEffect(() => first.current?.focus(), []);
    return <input ref={first} aria-label="Who" />;
  }
  const { user } = setup({ body: <Form /> });
  await user.click(screen.getByRole("button", { name: "First row" }));
  await settled();
  expect(focused()).toBe(screen.getByRole("textbox", { name: "Who" }));
});

test("what it holds changing (another row's) leaves the focus where it is", async () => {
  function Page() {
    const [row, setRow] = useState<string | null>(null);
    return (
      <main>
        <Button onPress={() => setRow("Ada Sample")}>
          First row
        </Button>
        <Button onPress={() => setRow("Bruno Placeholder")}>
          Second row
        </Button>
        {row !== null && (
          <Sheet open title="Call" side="right" onClose={() => setRow(null)}>
            <p>{row}</p>
          </Sheet>
        )}
      </main>
    );
  }
  render(<Page />);
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "First row" }));
  await settled();
  expect(focused()).toBe(sheet());
  await user.click(screen.getByRole("button", { name: "Second row" }));
  await settled();
  expect(sheet()!.textContent).toContain("Bruno Placeholder");
  expect(focused()).toBe(screen.getByRole("button", { name: "Second row" }));
});

test("axe finds nothing wrong, closed or open", async () => {
  const { user, container } = setup();
  const check = async () => (await axe.run(container, { rules: { "color-contrast": { enabled: false } } })).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html).join(" | ")}`);
  expect(await check()).toEqual([]);
  await user.click(screen.getByRole("button", { name: "First row" }));
  expect(await check()).toEqual([]);
});

test("when a Stop that opened a sheet is redrawn or removed, Escape returns to the same stop or its nearest neighbour", async () => {
  let setItems!: (next: { list: string[]; generation: number }) => void;
  function Page() {
    const [state, setState] = useState({ list: ["a", "b", "c"], generation: 0 });
    const [open, setOpen] = useState(false);
    setItems = setState;
    return (
      <main>
        <Stops aria-label="Moments">
          {state.list.map((key) => (
            <Stop key={`${state.generation}-${key}`} stop={key} onClick={() => setOpen(true)}>
              Stop {key}
            </Stop>
          ))}
        </Stops>
        {open && (
          <Sheet open title="Moment" side="right" onClose={() => setOpen(false)}>
            <button type="button">When</button>
          </Sheet>
        )}
      </main>
    );
  }
  render(<Page />);
  const user = userEvent.setup();
  const stopB = screen.getByRole("button", { name: "Stop b" });
  stopB.focus();
  await user.keyboard("{Enter}");
  await settled();
  // Redraw all stops (new elements) with "b" moved to index 0.
  act(() => setItems({ list: ["b", "c"], generation: 1 }));
  expect(stopB.isConnected).toBe(false);
  await user.keyboard("{Escape}");
  await settled();
  expect(focused()).toBe(screen.getByRole("button", { name: "Stop b" }));

  // Reopen "b" and remove it while open: lands on its nearest neighbour ("c").
  await user.keyboard("{Enter}");
  await settled();
  act(() => setItems({ list: ["c"], generation: 2 }));
  await user.keyboard("{Escape}");
  await settled();
  expect(focused()).toBe(screen.getByRole("button", { name: "Stop c" }));
});

test("a dialog opened from a redrawn SortableItem or plain button recovers focus inside its container", async () => {
  let redraw!: () => void;
  function Page() {
    const [gen, setGen] = useState(0);
    const [mode, setMode] = useState<"sortable" | "plain" | null>(null);
    redraw = () => setGen((n) => n + 1);
    return (
      <main>
        <Sortable order={["x", "y"]} label="Chips">
          {(order) =>
            order.map((id) => (
              <SortableItem key={`${gen}-${id}`} item={id} onClick={() => setMode("sortable")}>
                Chip {id}
              </SortableItem>
            ))
          }
        </Sortable>
        <section>
          <button key={`plain-${gen}`} type="button" onClick={() => setMode("plain")}>
            Redrawn button
          </button>
        </section>
        {mode !== null && (
          <Dialog open label="Detail" onClose={() => setMode(null)}>
            <button type="button" onClick={() => setMode(null)}>
              Close
            </button>
          </Dialog>
        )}
      </main>
    );
  }
  render(<Page />);
  const user = userEvent.setup();
  const chipY = screen.getByText("Chip y");
  chipY.focus();
  await user.click(chipY);
  await settled();
  act(() => redraw());
  expect(chipY.isConnected).toBe(false);
  await user.keyboard("{Escape}");
  await settled();
  expect(focused()).toBe(screen.getByText("Chip y"));

  // Plain button replaced in place while dialog is open: lands on the new button in its section, never body.
  const plain = screen.getByRole("button", { name: "Redrawn button" });
  plain.focus();
  await user.keyboard("{Enter}");
  await settled();
  act(() => redraw());
  expect(plain.isConnected).toBe(false);
  await user.keyboard("{Escape}");
  await settled();
  expect(focused()).toBe(screen.getByRole("button", { name: "Redrawn button" }));
});
