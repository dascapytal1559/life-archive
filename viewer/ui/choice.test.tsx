// @vitest-environment jsdom
// The seam's choice: what it is called, that its list opens as it is drawn with the focus in it, how the keys move and
// pick, that picking reports the pick (the one already chosen too) and closing without one cancels, and that a closed
// list holds no options.

import "./testing/setup.ts";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { expect, test, vi } from "vitest";
import { Choice, type ChoiceOption } from "./choice.tsx";

const ANSWERS: ChoiceOption[] = [
  { value: "answered", label: "Answered" },
  { value: "missed", label: "Missed" },
  { value: "unknown", label: "Not known" },
];

function setup(value = "missed", options = ANSWERS) {
  const onChoose = vi.fn<(value: string) => void>();
  const onCancel = vi.fn<() => void>();
  const view = render(
    <div>
      <Choice label="Answered" value={value} options={options} onChoose={onChoose} onCancel={onCancel} />
      <button type="button">Elsewhere</button>
    </div>,
  );
  return { user: userEvent.setup(), onChoose, onCancel, container: view.container };
}

/** Waits for the list to open just after the control is drawn, or two frames after it closes. */
const settle = () => act(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));

const button = () => screen.getByRole("combobox", { name: "Answered" });
const list = () => screen.queryByRole("listbox");
const options = () => [...document.querySelectorAll('[data-part="choice-option"]')].map((option) => option.textContent);
const focused = () => document.activeElement;

test("the list opens as it is drawn, named by what is chosen, the focus on the option chosen now", async () => {
  setup();
  await settle();
  expect(screen.getByRole("listbox", { name: "Answered" })).toBe(list());
  expect(options()).toEqual(["Answered", "Missed", "Not known"]);
  expect(focused()?.textContent).toBe("Missed");
  expect(focused()?.hasAttribute("data-selected")).toBe(true);
  expect(button().getAttribute("aria-expanded")).toBe("true");
  // The parts, by their names, for the skin.
  expect(button().getAttribute("data-part")).toBe("choice-trigger");
  expect(button().querySelector('[data-part="choice-value"]')?.textContent).toBe("Missed");
  expect(button().querySelector('[data-part="choice-caret"]')?.getAttribute("aria-hidden")).toBe("true");
  expect(list()!.closest('[data-part="choice-list"]')?.hasAttribute("popover")).toBe(true);
});

test("the arrows, Home, End and typing move through the list, and Enter picks, the focus back on the button", async () => {
  const { user, onChoose, onCancel } = setup();
  await settle();
  await user.keyboard("{ArrowDown}");
  expect(focused()?.textContent).toBe("Not known");
  await user.keyboard("{Home}");
  expect(focused()?.textContent).toBe("Answered");
  await user.keyboard("{End}");
  expect(focused()?.textContent).toBe("Not known");
  await user.keyboard("{ArrowUp}");
  expect(focused()?.textContent).toBe("Missed");
  await user.keyboard("a");
  expect(focused()?.textContent).toBe("Answered");
  await user.keyboard("{Enter}");
  expect(onChoose).toHaveBeenCalledExactlyOnceWith("answered");
  expect(onCancel).not.toHaveBeenCalled();
  expect(list()).toBeNull();
  expect(focused()).toBe(button());
  expect(button().textContent).toBe("Answered");
});

test("Space picks too", async () => {
  const { user, onChoose } = setup();
  await settle();
  await user.keyboard("{ArrowDown} ");
  expect(onChoose).toHaveBeenCalledExactlyOnceWith("unknown");
});

test("a press on an option picks it", async () => {
  const { user, onChoose, onCancel } = setup();
  await settle();
  await user.click(screen.getByRole("option", { name: "Not known" }));
  expect(onChoose).toHaveBeenCalledExactlyOnceWith("unknown");
  expect(onCancel).not.toHaveBeenCalled();
});

test("picking the one already chosen is a pick of it", async () => {
  const { user, onChoose, onCancel } = setup();
  await settle();
  await user.keyboard("{Enter}");
  expect(onChoose).toHaveBeenCalledExactlyOnceWith("missed");
  expect(onCancel).not.toHaveBeenCalled();
});

test("Escape closes the list without a pick: a cancel, the focus back on the button", async () => {
  const { user, onChoose, onCancel } = setup();
  await settle();
  await user.keyboard("{ArrowDown}{Escape}");
  expect(onCancel).toHaveBeenCalledTimes(1);
  expect(onChoose).not.toHaveBeenCalled();
  expect(list()).toBeNull();
  expect(focused()).toBe(button());
});

test("its list closed after a pick (the save failed, say), Escape on its button cancels, and goes no further", async () => {
  const outer = vi.fn();
  const onChoose = vi.fn<(value: string) => void>();
  const onCancel = vi.fn<() => void>();
  render(
    <div onKeyDown={(event) => outer(event.key)}>
      <Choice label="Answered" value="missed" options={ANSWERS} onChoose={onChoose} onCancel={onCancel} />
    </div>,
  );
  const user = userEvent.setup();
  await settle();
  await user.keyboard("{ArrowDown}{Enter}");
  expect(onChoose).toHaveBeenCalledExactlyOnceWith("unknown");
  expect(list()).toBeNull();
  expect(focused()).toBe(button());
  await settle();
  outer.mockClear();
  await user.keyboard("{Escape}");
  expect(onCancel).toHaveBeenCalledTimes(1);
  expect(outer).not.toHaveBeenCalledWith("Escape");
  expect(list()).toBeNull();
});

test("a press outside, or the focus leaving, cancels", async () => {
  const first = setup();
  await settle();
  await first.user.click(screen.getByRole("button", { name: "Elsewhere" }));
  expect(first.onCancel).toHaveBeenCalledTimes(1);
  expect(first.onChoose).not.toHaveBeenCalled();
});

test("the focus leaving by Tab cancels", async () => {
  const { user, onChoose, onCancel } = setup();
  await settle();
  await user.tab();
  expect(onCancel).toHaveBeenCalledTimes(1);
  expect(onChoose).not.toHaveBeenCalled();
});

test("opened again after a pick, it cancels and picks afresh", async () => {
  const { user, onChoose, onCancel } = setup();
  await settle();
  await user.keyboard("{ArrowDown}{Enter}");
  await settle();
  await user.keyboard("{Enter}");
  expect(list()).not.toBeNull();
  await user.keyboard("{Escape}");
  expect(onCancel).toHaveBeenCalledTimes(1);
  await settle();
  await user.keyboard("{Enter}{Home}{Enter}");
  expect(onChoose.mock.calls).toEqual([["unknown"], ["answered"]]);
});

test("an empty value is one of the options too (the page's Not yet)", async () => {
  const { user, onChoose } = setup("", [{ value: "", label: "Not yet" }, ...ANSWERS]);
  await settle();
  expect(button().textContent).toBe("Not yet");
  expect(focused()?.textContent).toBe("Not yet");
  await user.keyboard("{ArrowDown}{Enter}");
  expect(onChoose).toHaveBeenCalledExactlyOnceWith("answered");
});

test("a closed list holds no options", async () => {
  const { user } = setup();
  await settle();
  expect(options()).toHaveLength(3);
  await user.keyboard("{Escape}");
  await settle();
  expect(document.querySelectorAll('[role="option"]')).toHaveLength(0);
});

test("axe finds nothing wrong, open or closed", async () => {
  const { user, container } = setup();
  const check = async () => (await axe.run(container, { rules: { "color-contrast": { enabled: false } } })).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html).join(" | ")}`);
  await settle();
  expect(await check()).toEqual([]);
  await user.keyboard("{Escape}");
  await settle();
  expect(await check()).toEqual([]);
});
