// @vitest-environment jsdom
// The seam's slider: a named range input with its value and unit said and written; the keys stepping it, each step
// reported as it moves and held to its scale; and axe.

import "./testing/setup.ts";
import "./testing/strict.ts";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { useState } from "react";
import { expect, test, vi } from "vitest";
import { Slider } from "./slider.tsx";

function setup({ first = 4 }: { first?: number } = {}) {
  const onChange = vi.fn<(value: number) => void>();
  function Page() {
    const [value, setValue] = useState(first);
    return <Slider label="Event spacing" value={value} min={0} max={16} unit="px" onChange={(next) => (onChange(next), setValue(next))} />;
  }
  const view = render(<Page />);
  return { user: userEvent.setup(), onChange, container: view.container };
}

const input = () => screen.getByRole("slider", { name: "Event spacing" });

test("a named slider over its scale, its value said and written with its unit", () => {
  const { container } = setup();
  expect(input().getAttribute("aria-valuemin") ?? input().getAttribute("min")).toBe("0");
  expect(input().getAttribute("aria-valuemax") ?? input().getAttribute("max")).toBe("16");
  expect(input().getAttribute("aria-valuetext")).toBe("4 px");
  expect(container.querySelector('[data-part="slider-value"]')?.textContent).toBe("4 px");
  expect(container.querySelector('[data-part="slider"]')).not.toBeNull();
});

test("the arrows step it, each step reported as it moves, and it stays on its scale", async () => {
  const { user, onChange, container } = setup({ first: 15 });
  input().focus();
  await user.keyboard("{ArrowRight}");
  await user.keyboard("{ArrowRight}");
  expect(onChange.mock.calls.map(([value]) => value)).toEqual([16]);
  expect(container.querySelector('[data-part="slider-value"]')?.textContent).toBe("16 px");
  await user.keyboard("{Home}");
  expect(onChange).toHaveBeenLastCalledWith(0);
  expect(input().getAttribute("aria-valuetext")).toBe("0 px");
});

test("axe finds nothing wrong", async () => {
  const { container } = setup();
  const result = await axe.run(container);
  expect(result.violations).toEqual([]);
});
