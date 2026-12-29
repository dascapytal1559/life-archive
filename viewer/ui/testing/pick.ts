// A seam pick list (pick.tsx) as a screen reader finds it: by its name, the label alone ("App"), its value what the
// button shows ("All"). For a test to find one and say what it shows in one go.

import { screen } from "@testing-library/react";
import { expect } from "vitest";

/** The pick list named `label`, showing `summary` as chosen when one is given. */
export function pickList(label: string, summary?: string): HTMLElement {
  const button = screen.getByRole("combobox", { name: label });
  if (summary !== undefined) expect(button.querySelector('[data-part="pick-summary"]')?.textContent).toBe(summary);
  return button;
}
