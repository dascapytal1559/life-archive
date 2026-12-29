// Where the Inspirations page's component tests start (each a `.test.tsx` naming `// @vitest-environment jsdom`,
// importing this first): the SDK's start of a component test (sdk/testingDom.ts: what jsdom lacks, StrictMode, each
// test's page cleared after it), and the waits and checks the tests share.

import "life-archive/sdk/testingDom.ts";
import { act } from "@testing-library/react";
import axe from "axe-core";
import { expect } from "vitest";

/** Waits for what the page and the library schedule after a change (answers, a microtask, timers, two frames). */
export const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 40)));

/** The text of the elements an attribute names by id (aria-labelledby, aria-describedby), joined by spaces. */
const textOf = (element: Element, attribute: string): string | null => {
  const ids = element.getAttribute(attribute);
  if (ids === null) return null;
  return ids
    .split(/\s+/)
    .map((id) => document.getElementById(id)?.textContent?.trim() ?? "")
    .join(" ");
};

/** An element's name as a test reads it: its aria-label, what it is labelled by, its label's text, else its own text. */
export const nameOf = (element: Element): string =>
  element.getAttribute("aria-label") ?? textOf(element, "aria-labelledby") ?? (element as HTMLInputElement).labels?.[0]?.textContent?.trim() ?? element.textContent?.trim() ?? "";

/** What describes an element (aria-describedby's elements' text). */
export const descriptionOf = (element: Element): string => textOf(element, "aria-describedby") ?? "";

/** The element with the focus, by its name (nameOf); null when the focus is on nothing. */
export const focused = (): string | null => {
  const active = document.activeElement;
  if (!active || active === document.body) return null;
  return nameOf(active);
};

/** Every element Tab stops on inside `root`, in order. */
export const tabStops = (root: ParentNode = document.body): HTMLElement[] =>
  [...root.querySelectorAll<HTMLElement>('button, a[href], input, textarea, select, iframe, [tabindex]')].filter((el) => el.tabIndex >= 0 && !(el as HTMLButtonElement).disabled);

/**
 * No axe violations on the page as it is now (jsdom cannot judge colour contrast; a component drawn alone is in none of
 * the console's landmarks, which its page is).
 */
export async function noViolations(root: Element = document.body): Promise<void> {
  const result = await axe.run(root, { rules: { "color-contrast": { enabled: false }, region: { enabled: false } } });
  expect(result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
}
