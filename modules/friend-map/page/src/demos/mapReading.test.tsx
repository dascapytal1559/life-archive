// @vitest-environment jsdom
// What a screen reader finds in the maps drawn in SVG (Orbits, Circles, the Spider web: Orbits.tsx): one picture named
// for what it shows, every word drawn on it (the names, the rings' labels) hidden, as Orbits 3D's and the City's canvas
// are. VoiceOver read the page aloud as it opened, the map's names one after another, before the header's controls.
// Drawn in jsdom on a made-up sky of no one: the rings' labels are drawn all the same.

import { installSkin, OnSkin } from "../../../testing/drawn.tsx";
import { render, screen } from "@testing-library/react";
import { afterAll, beforeAll, expect, test } from "vitest";
import { provideApp, type AppApi } from "../appApi.ts";
import { DEFAULT_SETTINGS } from "../settings.ts";
import type { DemoModel } from "./model.ts";
import { CirclesView, OrbitsView, WebView } from "./Orbits.tsx";

const MODEL = { now: Date.now(), months: ["2026-01", "2026-02"], people: [], groups: [], links: [], settings: DEFAULT_SETTINGS, archivedCount: 0, hideEntries: [], hiddenCount: 0 } as unknown as DemoModel;
const PROPS = { model: MODEL, width: 800, height: 600, inset: 60, hover: () => {}, open: () => {} };

// Orbits asks for your photo, to draw in place of the sun: there is none.
provideApp({ mePhoto: async () => null } as unknown as AppApi);

let remove: () => void = () => {};
beforeAll(() => {
  remove = installSkin();
});
afterAll(() => remove());

/** Whether `element` is out of a screen reader's reach: inside something aria-hidden, or inside a picture (role img). */
const unread = (element: Element) => element.closest('[aria-hidden="true"], [role="img"]') !== null;

test.each([
  [OrbitsView, "Orbits of 0 people round you"],
  [CirclesView, "Friend circles of 0 people round you"],
  [WebView, "A spider's web of 0 people round you"],
])("%#: the map is one picture, named for what it shows, its words hidden", (View, name) => {
  const { container, unmount } = render(
    <OnSkin>
      <View {...PROPS} />
    </OnSkin>,
  );
  expect(screen.getByRole("img", { name }).tagName.toLowerCase()).toBe("svg");
  const words = [...container.querySelectorAll("text")];
  expect(words.length).toBeGreaterThan(0);
  expect(words.filter((text) => !unread(text)).map((text) => text.textContent)).toEqual([]);
  unmount();
});
