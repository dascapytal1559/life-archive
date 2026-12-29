// @vitest-environment jsdom
// What the map views' page has beside the views (page.tsx), under StrictMode, with real key presses: the side panel's
// Escape, the page's only when no field, list or layer over the page took it, closing what floats over the page first;
// the panel opening without moving the focus, and its own ✕ and Escape handing the focus back to what opened it (or to
// the page's main region once that is gone), a close from elsewhere leaving the focus where it is; "h" for No name, the
// page's key alone; the refused-change notice's Dismiss and the change chips' Undo and × never dropping the focus, a chip
// that goes by itself with the focus handing it on and one that goes without it taking nothing; and axe on the chips and
// the notice. No archive: the chips' undo is a stub, and the chips name tags, not people.

import "life-archive/sdk/testingDom.ts";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { useState } from "react";
import { afterEach, beforeAll, expect, test, vi } from "vitest";
import { type ArchiveApi, provideArchive } from "../archiveApi.ts";
import { CHIP_MS, changeChip, UNDONE_MS } from "../changeChip.ts";
import { nameStyleStore } from "../names.ts";
import { ChangeChip, ErrorNotice, useHideNamesKey, useSidePanel } from "./page.tsx";

/** Two frames: the page settled. */
const settled = () => act(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
const button = (name: string) => screen.getByRole("button", { name });
const focused = () => document.activeElement;
const panel = () => screen.queryByRole("complementary", { name: "Ada" });

/**
 * A page with the side panel: buttons that open it (one goes as it opens it), a field, something floating over the page
 * (as Methodology does) and a layer over it, and the panel itself with its ✕, a button that opens someone else in it,
 * one that closes it from inside, and a field.
 */
function Page({ docked = false }: { docked?: boolean }) {
  const [over, setOver] = useState(false);
  const [once, setOnce] = useState(true);
  const side = useSidePanel(docked, { open: over, close: () => setOver(false) });
  return (
    <>
      <main tabIndex={-1} aria-label="Map">
        <button type="button" onClick={() => side.setPanel({ person: 1 })}>Open</button>
        {once && (
          <button type="button" onClick={() => { setOnce(false); side.setPanel({ person: 1 }); }}>Open once</button>
        )}
        <input aria-label="Find" />
        <button type="button" onClick={() => setOver(true)}>Methodology</button>
        {over && <p>How it works</p>}
        <div popover="manual" role="dialog" aria-label="Layer" ref={(element) => element?.showPopover?.()}>
          <button type="button">In the layer</button>
        </div>
        <button type="button" onClick={() => side.setPanel(null)}>Empty map</button>
      </main>
      {side.panel && (
        <aside className="side-panel" aria-label="Ada">
          <span>Person {side.panel.person}</span>
          <button type="button" onClick={side.close}>Close</button>
          <button type="button" onClick={() => side.setPanel({ person: 2 })}>Someone else</button>
          <button type="button" onClick={() => side.setPanel(null)}>Archive</button>
          <input aria-label="Note" />
        </aside>
      )}
    </>
  );
}

const openPage = async () => {
  render(<Page />);
  const user = userEvent.setup();
  button("Open").focus();
  await user.keyboard("{Enter}");
  return user;
};

test("opening the panel never moves the focus, and it is a region named for its person to Tab into", async () => {
  const user = await openPage();
  expect(panel()).not.toBeNull();
  expect(focused()).toBe(button("Open"));
  screen.getByRole("textbox", { name: "Find" }).focus();
  button("Someone else").focus();
  await user.keyboard("{Enter}");
  expect(screen.getByText("Person 2")).toBeTruthy();
  expect(focused()).toBe(button("Someone else"));
});

test("its own ✕ hands the focus back to what opened it, however the person moved about the panel since", async () => {
  const user = await openPage();
  button("Someone else").focus();
  await user.keyboard("{Enter}");
  button("Close").focus();
  await user.keyboard("{Enter}");
  expect(panel()).toBeNull();
  expect(focused()).toBe(button("Open"));
});

test("Escape in the panel closes it and hands the focus back; on nothing, it hands it back too", async () => {
  const user = await openPage();
  button("Someone else").focus();
  await user.keyboard("{Escape}");
  expect(panel()).toBeNull();
  expect(focused()).toBe(button("Open"));
  await user.keyboard("{Enter}");
  act(() => (document.activeElement as HTMLElement).blur());
  expect(focused()).toBe(document.body);
  await user.keyboard("{Escape}");
  expect(panel()).toBeNull();
  await settled();
  expect(focused()).toBe(button("Open"));
});

test("once what opened it is gone, the focus goes back to the page's main region", async () => {
  render(<Page />);
  const user = userEvent.setup();
  button("Open once").focus();
  await user.keyboard("{Enter}");
  expect(screen.queryByRole("button", { name: "Open once" })).toBeNull();
  button("Close").focus();
  await user.keyboard("{Enter}");
  expect(panel()).toBeNull();
  expect(focused()).toBe(screen.getByRole("main", { name: "Map" }));
});

test("Escape with the focus outside the panel closes it and leaves the focus where it is", async () => {
  const user = await openPage();
  await user.tab();
  await user.tab();
  expect(focused()).toBe(screen.getByRole("textbox", { name: "Find" }));
  button("Empty map").focus();
  await user.keyboard("{Escape}");
  expect(panel()).toBeNull();
  await settled();
  expect(focused()).toBe(button("Empty map"));
});

test("a field's Escape and a layer's are theirs: the panel stays open", async () => {
  const user = await openPage();
  screen.getByRole("textbox", { name: "Note" }).focus();
  await user.keyboard("{Escape}");
  screen.getByRole("textbox", { name: "Find" }).focus();
  await user.keyboard("{Escape}");
  button("In the layer").focus();
  await user.keyboard("{Escape}");
  expect(panel()).not.toBeNull();
});

test("Escape closes what floats over the page first, then the panel", async () => {
  const user = await openPage();
  button("Methodology").focus();
  await user.keyboard("{Enter}");
  expect(screen.getByText("How it works")).toBeTruthy();
  await user.keyboard("{Escape}");
  expect(screen.queryByText("How it works")).toBeNull();
  expect(panel()).not.toBeNull();
  await user.keyboard("{Escape}");
  expect(panel()).toBeNull();
});

test("closed from elsewhere, the focus stays where it is; closed from inside by another button, it goes back", async () => {
  const user = await openPage();
  button("Empty map").focus();
  await user.keyboard("{Enter}");
  expect(panel()).toBeNull();
  await settled();
  expect(focused()).toBe(button("Empty map"));
  button("Open").focus();
  await user.keyboard("{Enter}");
  button("Archive").focus();
  await user.keyboard("{Enter}");
  expect(panel()).toBeNull();
  expect(focused()).toBe(button("Open"));
});

test("a docked panel stays drawn as it slides away, and the focus is back on what opened it at once", async () => {
  function Docked() {
    const side = useSidePanel(true);
    return (
      <>
        <button type="button" onClick={() => side.setPanel({ person: 1 })}>Open</button>
        {side.shown && (
          <aside className="side-panel" aria-label="Ada">
            <button type="button" onClick={side.close}>Close</button>
          </aside>
        )}
        <button type="button" onClick={side.closed}>Slid away</button>
      </>
    );
  }
  render(<Docked />);
  const user = userEvent.setup();
  button("Open").focus();
  await user.keyboard("{Enter}");
  button("Close").focus();
  await user.keyboard("{Enter}");
  expect(panel()).not.toBeNull();
  expect(focused()).toBe(button("Open"));
  button("Slid away").click();
  await settled();
  expect(panel()).toBeNull();
});

function Hide() {
  useHideNamesKey(true);
  return (
    <>
      <button type="button">On the map</button>
      <input aria-label="Find" />
      <div role="listbox" aria-label="Names" tabIndex={0} />
    </>
  );
}

test("h is No name's only when it is the page's: not in a field or a list, not held, not repeated", async () => {
  const toggle = vi.spyOn(nameStyleStore, "toggleHidden").mockImplementation(() => {});
  render(<Hide />);
  const user = userEvent.setup();
  button("On the map").focus();
  await user.keyboard("h");
  expect(toggle).toHaveBeenCalledTimes(1);
  await user.keyboard("{Control>}h{/Control}{Alt>}h{/Alt}{Meta>}h{/Meta}");
  await user.keyboard("{h>3/}");
  expect(toggle).toHaveBeenCalledTimes(2);
  screen.getByRole("textbox", { name: "Find" }).focus();
  await user.keyboard("h");
  screen.getByRole("listbox", { name: "Names" }).focus();
  await user.keyboard("h");
  expect(toggle).toHaveBeenCalledTimes(2);
  toggle.mockRestore();
});

const rules = { rules: { "color-contrast": { enabled: false } } };
const violations = async (container: Element) =>
  (await axe.run(container, rules)).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html).join(" ")}`);

test("the refused-change notice's Dismiss hands the focus back to where it came from, else to the main region", async () => {
  const view = render(
    <main tabIndex={-1} aria-label="Map">
      <button type="button">Before</button>
      <ErrorNotice />
    </main>,
  );
  const user = userEvent.setup();
  const refuse = () => act(() => void document.dispatchEvent(new CustomEvent("friend-map:error", { detail: "A name cannot be empty" })));
  refuse();
  expect(screen.getByRole("alert").textContent).toContain("A name cannot be empty");
  expect(await violations(view.container)).toEqual([]);
  button("Before").focus();
  await user.tab();
  expect(focused()).toBe(button("Dismiss"));
  await user.keyboard("{Enter}");
  expect(screen.queryByRole("alert")).toBeNull();
  await settled();
  expect(focused()).toBe(button("Before"));
  refuse();
  button("Dismiss").focus();
  // Where it came from can no longer take the focus.
  (button("Before") as HTMLButtonElement).disabled = true;
  await user.keyboard("{Enter}");
  await settled();
  expect(focused()).toBe(screen.getByRole("main", { name: "Map" }));
});

const undone = vi.fn(async () => ({}));
beforeAll(() => provideArchive({ undoChange: undone } as unknown as ArchiveApi));
afterEach(() => act(() => changeChip.dismiss()));

/** Chips for tags made (no people named), oldest first: changesets 1, 2, 3. */
const chipsFor = (...tags: string[]) => act(() => tags.forEach((tag, i) => changeChip.show({ kind: "tags", created: [tag], deleted: [], emptied: false }, i + 1)));
const chipOf = (tag: string) => screen.getByText(tag).closest<HTMLElement>(".change-chip")!;
const within = (tag: string, name: string) => chipOf(tag).querySelector<HTMLElement>(name === "Undo" ? ".change-chip__undo" : ".change-chip__dismiss")!;

function Chips() {
  return (
    <main tabIndex={-1} aria-label="Map">
      <button type="button">Before</button>
      <ChangeChip />
    </main>
  );
}

test("the chips say what changed for a screen reader, each with Undo and a named ×, and axe finds nothing wrong", async () => {
  const view = render(<Chips />);
  chipsFor("walks", "swims");
  expect(screen.getAllByRole("status").map((chip) => chip.textContent)).toEqual(["Created tag walksUndo×", "Created tag swimsUndo×"]);
  expect(screen.getAllByRole("button", { name: "Dismiss" })).toHaveLength(2);
  expect(await violations(view.container)).toEqual([]);
});

test("Undo gives way to its chip's ×, which keeps the focus once the undo is done", async () => {
  render(<Chips />);
  chipsFor("walks", "swims");
  const user = userEvent.setup();
  within("walks", "Undo").focus();
  await user.keyboard("{Enter}");
  await settled();
  expect(undone).toHaveBeenCalledWith(1);
  expect(chipOf("walks").querySelector(".change-chip__undo")).toBeNull();
  expect(focused()).toBe(within("walks", "Dismiss"));
});

test("a chip holds its time while the keyboard's focus is in it, on through Undo to the note of how it went", async () => {
  render(<Chips />);
  chipsFor("walks");
  // The undo takes a while, as over the network: the focus is on the chip's × before the note comes.
  let answer = () => {};
  undone.mockImplementationOnce(() => new Promise((done) => (answer = () => done({}))));
  const user = userEvent.setup();
  const dismiss = within("walks", "Dismiss");
  within("walks", "Undo").focus();
  await user.keyboard("{Enter}");
  await settled();
  expect([screen.getByRole("status").textContent, focused()]).toEqual(["Undoing…×", dismiss]);
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
  try {
    await act(async () => answer());
    expect(screen.getByRole("status").textContent).toBe("Undid creating tag walks×");
    act(() => vi.advanceTimersByTime(CHIP_MS + UNDONE_MS));
    expect([screen.queryByRole("status"), focused()]).toEqual([expect.anything(), dismiss]);
    // Once the focus leaves it, its time runs again.
    act(() => button("Before").focus());
    act(() => vi.advanceTimersByTime(UNDONE_MS));
    expect(screen.queryByRole("status")).toBeNull();
  } finally {
    vi.useRealTimers();
  }
});

test("× hands the focus to the chip that takes its place, then the one above, then back to where it came from", async () => {
  render(<Chips />);
  chipsFor("walks", "swims", "rides");
  const user = userEvent.setup();
  button("Before").focus();
  within("swims", "Dismiss").focus();
  await user.keyboard("{Enter}");
  await settled();
  expect(focused()).toBe(within("rides", "Dismiss"));
  await user.keyboard("{Enter}");
  await settled();
  expect(focused()).toBe(within("walks", "Dismiss"));
  await user.keyboard("{Enter}");
  await settled();
  expect(screen.queryByRole("status")).toBeNull();
  expect(focused()).toBe(button("Before"));
});

test("a pointer's × that focused nothing (as in Safari) still hands the focus on", async () => {
  render(<Chips />);
  chipsFor("walks", "swims");
  act(() => within("walks", "Dismiss").click());
  await settled();
  expect(focused()).toBe(within("swims", "Dismiss"));
});

test("a chip that goes by itself with the focus hands it on, to the same button; one that goes without it takes none", async () => {
  render(<Chips />);
  chipsFor("walks", "swims", "rides");
  within("rides", "Undo").focus();
  act(() => changeChip.dismiss(3));
  expect(focused()).toBe(within("swims", "Undo"));
  act(() => (document.activeElement as HTMLElement).blur());
  act(() => changeChip.dismiss(2));
  await settled();
  expect(focused()).toBe(document.body);
});
