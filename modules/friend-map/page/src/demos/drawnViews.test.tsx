// @vitest-environment jsdom
// The drawn views that take their colours from the skin through <DrawnProvider> and nothing else (drawnColours.ts):
// the river, Reciprocity and the Compass, drawn in jsdom on an empty made-up sky, paint with the skin's colours, the
// colours they painted with before (the ground's fade, the scale bar, the friend groups' swatches, you and them).

import { installSkin, OnSkin } from "../../../testing/drawn.tsx";
import { render } from "@testing-library/react";
import { afterAll, beforeAll, expect, test } from "vitest";
import { DEFAULT_SETTINGS } from "../settings.ts";
import { Compass } from "./Compass.tsx";
import type { DemoModel } from "./model.ts";
import { Reciprocity } from "./Reciprocity.tsx";
import { River } from "./River.tsx";

const MODEL = { now: Date.now(), months: ["2026-01", "2026-02"], people: [], groups: [], links: [], settings: DEFAULT_SETTINGS, archivedCount: 0, hideEntries: [], hiddenCount: 0 } as unknown as DemoModel;
const PROPS = { model: MODEL, width: 800, height: 600, inset: 60, hover: () => {}, open: () => {} };

let remove: () => void = () => {};
beforeAll(() => {
  remove = installSkin();
});
afterAll(() => remove());

/** The `stop-color`s of the gradient with id `id`. */
const stops = (root: Element, id: string) => [...root.querySelectorAll(`#${id} stop`)].map((stop) => stop.getAttribute("stop-color"));

test("the river fades from the ground and keys its channels in the friend groups' colours and the lone ones' grey", () => {
  const { container } = render(
    <OnSkin>
      <River {...PROPS} />
    </OnSkin>,
  );
  expect(stops(container, "river-fade")).toEqual(["#070b16", "#070b16"]);
  const swatches = [...container.querySelectorAll<HTMLElement>(".demo-swatch")].map((swatch) => swatch.style.background);
  expect(swatches).toEqual(["rgb(246, 193, 119)", "rgb(156, 207, 216)", "rgb(196, 167, 231)", "rgb(138, 147, 166)"]);
});

test("Reciprocity draws you, them and the quiet between in their colours", () => {
  const { container } = render(
    <OnSkin>
      <Reciprocity {...PROPS} />
    </OnSkin>,
  );
  expect(stops(container, "recip-beam")).toEqual(["#f4b860", "#8d97ad", "#6fd0c6"]);
  expect(stops(container, "recip-glow-me")).toEqual(["#f4b860", "#f4b860"]);
  expect(stops(container, "recip-glow-them")).toEqual(["#6fd0c6", "#6fd0c6"]);
});

test("the compass's needle points in the sun's colour", () => {
  const { container } = render(
    <OnSkin>
      <Compass camera={{ bearing: 0, tilt: 0.5 }} home onReset={() => {}} homeTitle="North up" backTo="north up" />
    </OnSkin>,
  );
  expect(container.querySelector("path")?.getAttribute("fill")).toBe("#f4b860");
});
