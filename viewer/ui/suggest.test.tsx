// @vitest-environment jsdom
// The seam's text field with suggestions: what it is called, that any text is taken and reported, that what the page
// offers is listed as it is typed and filled in by the arrows and Enter or a press, which Enter and Escape are the
// page's, that the focus leaving is told, that it follows the page's value, and that a closed list holds no suggestions.

import "./testing/setup.ts";
import "./testing/strict.ts";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { useState } from "react";
import { expect, test, vi } from "vitest";
import { SuggestField } from "./suggest.tsx";

const PLACES = ["Harbour Café", "Hill Park", "Home", "Library"];

/** A field as a page holds one: the text its own, the suggestions those holding what is typed. */
function setup({ value = "", focus = true } = {}) {
  const onInput = vi.fn<(text: string) => void>();
  const onEnter = vi.fn<() => void>();
  const onEscape = vi.fn<() => void>();
  const onLeave = vi.fn<() => void>();
  let setFromPage: (text: string) => void = () => undefined;
  function Page() {
    const [text, setText] = useState(value);
    setFromPage = setText;
    const offered = text.trim() === "" ? [] : PLACES.filter((place) => place.toLowerCase().includes(text.trim().toLowerCase()));
    return (
      <div>
        <SuggestField label="Location" value={text} options={offered} onInput={(next) => (onInput(next), setText(next))} onEnter={onEnter} onEscape={onEscape} onLeave={onLeave} focus={focus} />
        <button type="button">Elsewhere</button>
      </div>
    );
  }
  const view = render(<Page />);
  return { user: userEvent.setup(), onInput, onEnter, onEscape, onLeave, container: view.container, setFromPage: (text: string) => act(() => setFromPage(text)) };
}

const left = () => act(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));

const field = () => screen.getByRole("combobox", { name: "Location" }) as HTMLInputElement;
const list = () => screen.queryByRole("listbox");
const options = () => [...document.querySelectorAll('[data-part="suggest-option"]')].map((option) => option.textContent);
const highlighted = () => document.querySelector('[data-part="suggest-option"][data-highlighted]')?.textContent;

test("it is named by what the text is, holds the value, takes the focus, and its list is named by it", async () => {
  const { user } = setup({ value: "Ho" });
  expect(field().value).toBe("Ho");
  expect(document.activeElement).toBe(field());
  expect(field().getAttribute("data-part")).toBe("suggest-input");
  await user.keyboard("m");
  expect(screen.getByRole("listbox", { name: "Location" })).toBe(list());
  expect(list()!.closest('[data-part="suggest-list"]')?.hasAttribute("popover")).toBe(true);
});

test("it takes the focus only when asked", () => {
  setup({ focus: false });
  expect(document.activeElement).toBe(document.body);
});

test("typing reports the text and lists what is offered for it, nothing highlighted, so any text is taken by Enter", async () => {
  const { user, onInput, onEnter } = setup();
  await user.keyboard("h");
  expect(onInput.mock.calls.map(([text]) => text)).toEqual(["h"]);
  expect(options()).toEqual(["Harbour Café", "Hill Park", "Home"]);
  expect(field().getAttribute("aria-expanded")).toBe("true");
  expect(highlighted()).toBeUndefined();
  await user.keyboard("o{Enter}");
  expect(onEnter).toHaveBeenCalledTimes(1);
  expect(field().value).toBe("ho");
});

test("nothing offered: no list at all", async () => {
  const { user } = setup();
  await user.keyboard("zz");
  expect(list()).toBeNull();
  expect(options()).toEqual([]);
});

test("the arrows move through what is offered, and Enter fills in the highlighted one and closes the list; Enter again is the page's", async () => {
  const { user, onInput, onEnter } = setup();
  await user.keyboard("h{ArrowDown}");
  expect(highlighted()).toBe("Harbour Café");
  await user.keyboard("{ArrowDown}{ArrowDown}");
  expect(highlighted()).toBe("Home");
  await user.keyboard("{ArrowUp}");
  expect(highlighted()).toBe("Hill Park");
  await user.keyboard("{Enter}");
  expect(field().value).toBe("Hill Park");
  expect(onInput).toHaveBeenLastCalledWith("Hill Park");
  expect(onEnter).not.toHaveBeenCalled();
  expect(list()).toBeNull();
  await user.keyboard("{Enter}");
  expect(onEnter).toHaveBeenCalledTimes(1);
});

test("a press on a suggestion fills it in, the focus kept in the field", async () => {
  const { user, onInput } = setup();
  await user.keyboard("lib");
  await user.click(screen.getByRole("option", { name: "Library" }));
  expect(field().value).toBe("Library");
  expect(onInput).toHaveBeenLastCalledWith("Library");
  expect(document.activeElement).toBe(field());
});

test("Escape closes an open list, keeping the text; with the list closed it is the page's, and stops there", async () => {
  const { user, onEscape } = setup();
  const outside = vi.fn();
  document.addEventListener("keydown", outside);
  await user.keyboard("h{Escape}");
  expect(list()).toBeNull();
  expect(field().value).toBe("h");
  expect(onEscape).not.toHaveBeenCalled();
  await left();
  await user.keyboard("{Escape}");
  expect(onEscape).toHaveBeenCalledTimes(1);
  expect(outside.mock.calls.filter(([event]) => (event as KeyboardEvent).key === "Escape")).toHaveLength(1);
  document.removeEventListener("keydown", outside);
});

test("the focus leaving, by Tab or a press elsewhere, is told, once each; a pick, Enter and Escape are not leaving", async () => {
  const { user, onLeave } = setup();
  await user.keyboard("h{ArrowDown}{Enter}");
  await user.keyboard("{Escape}");
  await user.clear(field());
  await user.keyboard("lib");
  await user.click(screen.getByRole("option", { name: "Library" }));
  expect(document.activeElement).toBe(field());
  expect(onLeave).not.toHaveBeenCalled();
  await user.tab();
  expect(document.activeElement?.textContent).toBe("Elsewhere");
  expect(onLeave).toHaveBeenCalledTimes(1);
  await user.click(field());
  await user.click(screen.getByRole("button", { name: "Elsewhere" }));
  expect(onLeave).toHaveBeenCalledTimes(2);
});

test("it follows the page's value when the page changes it", async () => {
  const { setFromPage } = setup({ value: "Home" });
  await setFromPage("");
  expect(field().value).toBe("");
});

test("a closed list holds no suggestions", async () => {
  const { user } = setup();
  await user.keyboard("h");
  expect(document.querySelectorAll('[role="option"]')).toHaveLength(3);
  await user.keyboard("{Escape}");
  await left();
  expect(document.querySelectorAll('[role="option"]')).toHaveLength(0);
});

test("axe finds nothing wrong, closed or open", async () => {
  const { user, container } = setup();
  const check = async () => (await axe.run(container, { rules: { "color-contrast": { enabled: false } } })).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html).join(" | ")}`);
  expect(await check()).toEqual([]);
  await user.keyboard("h");
  expect(list()).not.toBeNull();
  expect(await check()).toEqual([]);
});
