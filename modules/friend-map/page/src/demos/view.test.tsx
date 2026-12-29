// @vitest-environment jsdom
// The hover card (HoverCard): for the pointer alone, so hidden from a screen reader (what it says is the person's
// panel's, a press away), and holding nothing to focus; and a map's name to a screen reader (mapName).

import "life-archive/sdk/testingDom.ts";
import { render } from "@testing-library/react";
import { expect, test } from "vitest";
import type { DemoPerson } from "./model.ts";
import { HoverCard, mapName } from "./view.tsx";

test("is hidden from a screen reader and holds nothing to focus", () => {
  const person = { id: 1, name: "Ada Sample", aliases: [], identiconSeed: "ada", identiconHue: 200, tags: ["climbing"] } as unknown as DemoPerson;
  const { container } = render(<HoverCard tip={{ x: 40, y: 40, person, rows: [["Messages", "12"]] }} bounds={{ width: 800, height: 600 }} identicon />);
  const card = container.querySelector(".demo-tip")!;
  expect(card.getAttribute("aria-hidden")).toBe("true");
  expect(card.textContent).toContain("Click to open");
  expect(card.querySelectorAll("a, button, input, select, textarea, [tabindex]")).toHaveLength(0);
});

test("a map's name counts its people in English: one person, else people", () => {
  expect(mapName("Orbits", 1)).toBe("Orbits of 1 person round you");
  expect(mapName("A city", 0)).toBe("A city of 0 people round you");
  expect(mapName("A solar system", 2)).toBe("A solar system of 2 people round you");
});
