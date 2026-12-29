// @vitest-environment jsdom
// A page's own keys give way to a control's and a layer's (pageKey.ts): beside the seam's controls as a page holds
// them (the calendar's modes a segmented control, its chips a toolbar, a menu open, the day's moments a set of stops),
// a stand-in for a page-wide handler hears only the keys none of them used, and none pressed in a field, a dialog, an
// alert dialog or a native dialog, unless its keys belong to that dialog (a playback's), and then still none in a layer
// over it. Moved here from the calendar's own test (calendarKey.test.tsx), its cases unchanged.

import "./testing/setup.ts";
import "./testing/strict.ts";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, describe, expect, test } from "vitest";
import { Confirm } from "./confirm.tsx";
import { Dialog } from "./dialog.tsx";
import { Menu } from "./menu.tsx";
import { pageKey } from "./pageKey.ts";
import { Segmented } from "./segmented.tsx";
import { Stop, Stops } from "./stops.tsx";
import { Toolbar, ToolbarButton } from "./toolbar.tsx";

/** What the page would act on, a key at a time: its own name for the key, or "-" when the key is not its own. */
const page: string[] = [];
/** The element the page's keys belong to, when they belong to a dialog of its own. */
let within: Element | null = null;
const stand = (event: KeyboardEvent) => page.push(pageKey(event, within) ?? "-");
document.addEventListener("keydown", stand);
afterEach(() => {
  page.splice(0);
  within = null;
});

/** Waits two frames: what a popup schedules as it opens. */
const frames = () => act(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));

function Page() {
  return (
    <>
      <button type="button">Plain</button>
      <Segmented label="Day, week, month or year" chosen="week" onChoose={() => {}} segments={["day", "week", "month"].map((key) => ({ key, label: key }))} />
      <Toolbar label="What is shown">
        <ToolbarButton onPress={() => {}}>Messages</ToolbarButton>
        <ToolbarButton onPress={() => {}}>Calls</ToolbarButton>
      </Toolbar>
      <Menu label="Which calls" button="▾" groups={[{ label: "Calls", chosen: "all", onChoose: () => {}, choices: [{ key: "all", label: "All calls" }, { key: "known", label: "Known calls" }] }]} />
      <Stops as="ol" aria-label="The day's events" current="a">
        {["a", "b", "c"].map((key) => (
          <li key={key}>
            <Stop stop={key}>{`Moment ${key}`}</Stop>
          </li>
        ))}
      </Stops>
      <input aria-label="A field" />
      <nav aria-label="Pages">
        <a href="#week">The week</a>
      </nav>
    </>
  );
}

/** Presses `keys` with the focus on `el`, one at a time (the focus put back before each), and returns what the page heard. */
async function on(el: () => HTMLElement, ...keys: string[]) {
  const user = userEvent.setup();
  page.splice(0);
  for (const key of keys) {
    el().focus();
    await user.keyboard(key);
  }
  return [...page];
}

describe("a page's keys", () => {
  test("are its own on a plain button: the arrows, Escape, Space, its letters in lower case", async () => {
    render(<Page />);
    expect(await on(() => screen.getByRole("button", { name: "Plain" }), "{ArrowLeft}", "{ArrowRight}", "{ArrowUp}", "j", "t", "W", "{Escape}")).toEqual(["ArrowLeft", "ArrowRight", "ArrowUp", "j", "t", "w", "Escape"]);
    expect(await on(() => document.body, " ", "1")).toEqual([" ", "1"]);
  });

  test("never with Command, Control or Alt, never once used, and never in a field or the rail", async () => {
    render(<Page />);
    expect(await on(() => screen.getByRole("button", { name: "Plain" }), "{Control>}t{/Control}", "{Meta>}{ArrowLeft}{/Meta}", "{Alt>}d{/Alt}")).toEqual(["-", "-", "-", "-", "-", "-"]);
    expect(await on(() => screen.getByRole("textbox", { name: "A field" }), "t", "{ArrowLeft}")).toEqual(["-", "-"]);
    expect(await on(() => screen.getByRole("link", { name: "The week" }), "t", "{ArrowLeft}")).toEqual(["-", "-"]);
    const used = new KeyboardEvent("keydown", { key: "t", cancelable: true });
    used.preventDefault();
    expect(pageKey(used)).toBeNull();
  });

  test("give way to the arrows of the modes (a radio group), and keep the letters", async () => {
    render(<Page />);
    const week = () => screen.getByRole("radio", { name: "week" });
    expect(await on(week, "{ArrowRight}", "{ArrowLeft}", "{ArrowUp}", "{ArrowDown}", "d", "y")).toEqual(["-", "-", "-", "-", "d", "y"]);
  });

  test("give way to the toolbar's ←→, and keep ↑↓ (the day's moments step from anywhere)", async () => {
    render(<Page />);
    const calls = () => screen.getByRole("button", { name: "Calls" });
    expect(await on(calls, "{ArrowLeft}", "{ArrowRight}", "{ArrowUp}", "{ArrowDown}", "m")).toEqual(["-", "-", "ArrowUp", "ArrowDown", "m"]);
  });

  test("give way to the moments' ↑↓, keep ←→ (the day before and after) and k and j", async () => {
    render(<Page />);
    const moment = () => screen.getByRole("button", { name: "Moment b" });
    expect(await on(moment, "{ArrowDown}", "{ArrowUp}", "{ArrowLeft}", "{ArrowRight}", "k", "j")).toEqual(["-", "-", "ArrowLeft", "ArrowRight", "k", "j"]);
  });

  test("are none of them in an open menu: not its arrows, nor a letter it found an item by, nor one it did not", async () => {
    render(<Page />);
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Which calls" }));
    await frames();
    const item = () => screen.getByRole("menuitemradio", { name: "All calls" });
    expect(await on(item, "{ArrowDown}", "{ArrowLeft}", "{ArrowRight}", "k", "w", "t")).toEqual(["-", "-", "-", "-", "-", "-"]);
  });
});

/** A page with a dialog of its own (a playback: its keys belong to it), and a confirmation it may open over that. */
function Layers({ asking = false }: { asking?: boolean }) {
  const [open, setOpen] = useState(true);
  return (
    <>
      <button type="button">Behind</button>
      <Dialog open={open} label="Playback of the route" onClose={() => setOpen(false)}>
        <button type="button">Close</button>
        <Segmented label="Speed" chosen="1" onChoose={() => {}} segments={["1", "2", "4"].map((key) => ({ key, label: `${key}×` }))} />
        <span data-testid="player">The player</span>
        <Confirm open={asking} title="Delete Morning run?" text="It cannot be undone." confirm="Delete" onConfirm={() => {}} onClose={() => {}} />
      </Dialog>
    </>
  );
}

describe("a page's keys and the layers over it", () => {
  test("are none of them in a dialog, an alert dialog or a native dialog that is not the page's", async () => {
    render(<Layers />);
    await frames();
    const close = () => screen.getByRole("button", { name: "Close" });
    expect(await on(close, " ", "{ArrowLeft}", "t", "{Escape}")).toEqual(["-", "-", "-", "-"]);
    const native = document.createElement("dialog");
    native.open = true;
    native.innerHTML = '<button type="button">In a native dialog</button>';
    document.body.append(native);
    try {
      const inside = () => native.querySelector("button")!;
      expect(await on(inside, " ", "t")).toEqual(["-", "-"]);
      expect(document.activeElement).toBe(inside());
    } finally {
      native.remove();
    }
  });

  test("are the page's in its own dialog (`within`), but for the keys a control there used", async () => {
    render(<Layers />);
    await frames();
    within = screen.getByTestId("player");
    const close = () => screen.getByRole("button", { name: "Close" });
    // (Escape there is the dialog's own too: it closes it, as a playback's should.)
    expect(await on(close, " ", "{ArrowLeft}", "{ArrowRight}", "p")).toEqual([" ", "ArrowLeft", "ArrowRight", "p"]);
    const speed = () => screen.getByRole("radio", { name: "1×" });
    expect(await on(speed, "{ArrowRight}", "k")).toEqual(["-", "k"]);
  });

  test("are none of them in a layer opened over the page's own dialog (an alert dialog)", async () => {
    render(<Layers asking />);
    await frames();
    within = screen.getByTestId("player");
    const cancel = () => screen.getByRole("button", { name: "Cancel" });
    expect(await on(cancel, "{ArrowLeft}", "t")).toEqual(["-", "-"]);
    expect(document.activeElement).toBe(cancel());
  });

  test("are none of them in a dialog other than the one named (`within` outside it)", async () => {
    render(<Layers />);
    await frames();
    within = screen.getByRole("button", { name: "Behind" });
    expect(await on(() => screen.getByRole("button", { name: "Close" }), " ", "t")).toEqual(["-", "-"]);
  });
});
