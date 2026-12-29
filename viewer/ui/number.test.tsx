// @vitest-environment jsdom
// The seam's number field: what it is called and says after it, that what is typed is reported and kept as typed (not
// rounded to a step, not held to the bounds), that the arrow keys step within the bounds, that it takes the focus
// only when asked, that Escape puts the number back for a page that asks (exactly, not rounded) and is left alone
// otherwise, and that Enter submits the form around it. Drawn under StrictMode, as the pages are.

import "./testing/setup.ts";
import "./testing/strict.ts";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { useState } from "react";
import { expect, test, vi } from "vitest";
import { NumberField } from "./number.tsx";

interface Given {
  value?: number | null;
  step?: number;
  min?: number;
  max?: number;
  unit?: string;
  focus?: boolean;
  part?: string;
}

/** An hours field (a quarter's step, from a least of 0.01), unless given otherwise; a key given as undefined is left out. */
function setup(given: Given = {}) {
  const { value, step, min, max, unit, focus, part } = { value: 1, step: 0.25, min: 0.01, max: 24, unit: "h", focus: true, ...given };
  const onInput = vi.fn<(value: number | null) => void>();
  const view = render(
    <div>
      <NumberField label="Hours" value={value} step={step} min={min} max={max} unit={unit} onInput={onInput} focus={focus} part={part} />
      <button type="button">Elsewhere</button>
    </div>,
  );
  return { user: userEvent.setup(), onInput, container: view.container };
}

const field = () => screen.getByRole("textbox", { name: "Hours" }) as HTMLInputElement;

test("it is named by what the number is, says its unit after it, starts with the value and takes the focus", () => {
  setup();
  expect(field().value).toBe("1");
  expect(document.activeElement).toBe(field());
  expect(field().getAttribute("data-part")).toBe("number-input");
  expect(field().closest('[data-part="number"]')).not.toBeNull();
  const unit = document.querySelector('[data-part="number-unit"]')!;
  expect(unit.textContent).toBe("h");
  expect(field().getAttribute("aria-describedby")).toBe(unit.id);
  expect(field().getAttribute("inputmode")).toBe("decimal");
});

test("under the page's part name, every part is named by it and none by the seam's", () => {
  setup({ part: "call-minutes" });
  expect(field().getAttribute("data-part")).toBe("call-minutes-input");
  expect(field().closest('[data-part="call-minutes"]')).not.toBeNull();
  expect(document.querySelector('[data-part="call-minutes-unit"]')?.textContent).toBe("h");
  expect(document.querySelectorAll('[data-part^="number"]')).toHaveLength(0);
});

test("without a unit it says none, and an empty value is an empty field", () => {
  setup({ value: null, unit: undefined, focus: false });
  expect(field().value).toBe("");
  expect(document.querySelector('[data-part="number-unit"]')).toBeNull();
  expect(field().hasAttribute("aria-describedby")).toBe(false);
  expect(document.activeElement).toBe(document.body);
});

test("what is typed is reported as it is typed, and null while the box is empty", async () => {
  const { user, onInput } = setup();
  await user.clear(field());
  expect(onInput).toHaveBeenLastCalledWith(null);
  await user.keyboard("1.3");
  expect(onInput.mock.calls.map(([value]) => value)).toEqual([null, 1, 1.3]);
});

test("Enter, or leaving the field, keeps what is typed as typed: not rounded to a step from the least", async () => {
  const { user, onInput } = setup();
  await user.clear(field());
  await user.keyboard("2{Enter}");
  expect(field().value).toBe("2");
  expect(onInput).toHaveBeenLastCalledWith(2);
  await user.clear(field());
  await user.keyboard("1.333");
  await user.tab();
  expect(field().value).toBe("1.333");
  expect(onInput).toHaveBeenLastCalledWith(1.333);
});

test("a number past the bounds is kept as typed too, for the page to say why it is not taken", async () => {
  const { user, onInput } = setup();
  await user.clear(field());
  await user.keyboard("99{Enter}");
  expect(field().value).toBe("99");
  expect(onInput).toHaveBeenLastCalledWith(99);
});

test("letters cannot be typed", async () => {
  const { user } = setup();
  await user.clear(field());
  await user.keyboard("1x5");
  expect(field().value).toBe("15");
});

test("the arrow keys step on whole steps, within the bounds", async () => {
  const { user, onInput } = setup({ value: 23.5 });
  await user.keyboard("{ArrowUp}");
  expect(field().value).toBe("23.75");
  expect(onInput).toHaveBeenLastCalledWith(23.75);
  await user.keyboard("{ArrowUp}");
  expect(field().value).toBe("24");
  // Past the most, it stays.
  await user.keyboard("{ArrowUp}");
  expect(field().value).toBe("24");
  expect(onInput).toHaveBeenLastCalledWith(24);
  await user.clear(field());
  await user.keyboard("1.3{ArrowUp}");
  expect(field().value).toBe("1.5");
  await user.clear(field());
  await user.keyboard("0.25{ArrowDown}");
  // Down to nought would pass the least (0.01): it stays.
  expect(field().value).toBe("0.25");
  expect(onInput).toHaveBeenLastCalledWith(0.25);
});

test("minutes step by one", async () => {
  const { user, onInput } = setup({ value: 30, step: 1, min: 1, max: 600, unit: "min" });
  await user.keyboard("{ArrowDown}{ArrowDown}");
  expect(field().value).toBe("28");
  expect(onInput).toHaveBeenLastCalledWith(28);
});

/** A minutes field in an inline form, as a call's length is: Save submits it, Escape is the field's to put back. */
function inForm({ value = 30 as number | null, escape = true } = {}) {
  const onInput = vi.fn<(value: number | null) => void>();
  const onEscape = vi.fn<() => void>();
  const onSubmit = vi.fn();
  const outside = vi.fn<(event: KeyboardEvent) => void>();
  document.addEventListener("keydown", outside);
  render(
    <form
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit(onInput.mock.lastCall?.[0]);
      }}
    >
      <NumberField label="Minutes" value={value} step={1} min={1} max={600} unit="min" onInput={onInput} onEscape={escape ? onEscape : undefined} focus />
      <button type="submit">Save</button>
    </form>,
  );
  const escapes = () => outside.mock.calls.filter(([event]) => event.key === "Escape").length;
  return { user: userEvent.setup(), onInput, onEscape, onSubmit, escapes, done: () => document.removeEventListener("keydown", outside) };
}

const minutes = () => screen.getByRole("textbox", { name: "Minutes" }) as HTMLInputElement;

test("Escape puts back the number it started with, tells the page of it, then the page's Escape; the key goes no further", async () => {
  const { user, onInput, onEscape, escapes, done } = inForm();
  await user.clear(minutes());
  await user.keyboard("45{Escape}");
  expect(minutes().value).toBe("30");
  expect(onInput).toHaveBeenLastCalledWith(30);
  expect(onEscape).toHaveBeenCalledTimes(1);
  expect(escapes()).toBe(0);
  expect(document.activeElement).toBe(minutes());
  done();
});

test("Escape puts back an empty field empty, and a number off the steps as it was", async () => {
  const empty = inForm({ value: null });
  await empty.user.keyboard("12{Escape}");
  expect(minutes().value).toBe("");
  expect(empty.onInput).toHaveBeenLastCalledWith(null);
  empty.done();
});

test("Escape puts back hours off the steps from the least as they were: not rounded to a step", async () => {
  const onInput = vi.fn<(value: number | null) => void>();
  render(<NumberField label="Hours" value={1.333} step={0.25} min={0.01} max={24} unit="h" onInput={onInput} onEscape={() => {}} focus />);
  const user = userEvent.setup();
  await user.clear(field());
  await user.keyboard("5{Escape}");
  expect(field().value).toBe("1.333");
  expect(onInput).toHaveBeenLastCalledWith(1.333);
});

test("Escape puts back the number it started with when the page feeds what is typed back into the field's value", async () => {
  const onEscape = vi.fn<() => void>();
  // As a call's length is kept: the page holds the minutes and passes them back as the field's value.
  function Kept() {
    const [minutes, setMinutes] = useState<number | null>(30);
    return <NumberField label="Minutes" value={minutes} step={1} min={1} max={600} unit="min" onInput={setMinutes} onEscape={onEscape} focus />;
  }
  render(<Kept />);
  const user = userEvent.setup();
  await user.clear(minutes());
  await user.keyboard("45{Escape}");
  expect(minutes().value).toBe("30");
  expect(onEscape).toHaveBeenCalledTimes(1);
  // Typed again and put back again: still the number it started with, not the one typed before.
  await user.clear(minutes());
  await user.keyboard("12{Escape}");
  expect(minutes().value).toBe("30");
});

test("without onEscape, Escape is left alone: the typed number stays and the key goes on", async () => {
  const { user, escapes, done } = inForm({ escape: false });
  await user.clear(minutes());
  await user.keyboard("45{Escape}");
  expect(minutes().value).toBe("45");
  expect(escapes()).toBe(1);
  done();
});

test("Enter submits the form around it, with the number as typed", async () => {
  const { user, onSubmit, done } = inForm();
  await user.clear(minutes());
  await user.keyboard("45{Enter}");
  expect(onSubmit).toHaveBeenCalledTimes(1);
  expect(onSubmit).toHaveBeenLastCalledWith(45);
  expect(minutes().value).toBe("45");
  done();
});

test("axe finds nothing wrong", async () => {
  const { container } = setup();
  expect((await axe.run(container, { rules: { "color-contrast": { enabled: false } } })).violations.map((v) => v.id)).toEqual([]);
});
