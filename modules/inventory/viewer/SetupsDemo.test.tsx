// @vitest-environment jsdom
// The Setups tab in the static demo (sdk/viewer.ts's IN_DEMO), which refuses every write: the desk is drawn as on his
// own archive, a press still lights a thing, and Arrange is never offered.

import { installTokens } from "life-archive/sdk/testingDom.ts";
import { join } from "node:path";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterAll, afterEach, beforeEach, expect, test, vi } from "vitest";
import { ITEMS_URL, type InventoryItem, type ItemsAnswer } from "../wire.ts";
import { SetupsView } from "./SetupsView.tsx";

// The SDK as it is, but in the demo (its module typed loosely, so it names no export of the SDK beyond what the page uses).
vi.mock("life-archive/sdk/viewer.ts", async (original) => ({ ...(await original<Record<string, unknown>>()), IN_DEMO: true }));

afterAll(installTokens([join(import.meta.dirname, "inventory.tokens.css")]));

const item = (id: number, fields: Partial<InventoryItem>): InventoryItem => ({ id, what: "thing", brand: null, model: null, domain: "tech", status: "owned", owner: null, toldAt: id, setup: "desk", into: null, via: null, at: null, rank: null, picture: null, ...fields });
const ITEMS: InventoryItem[] = [
  item(1, { what: "laptop", brand: "Samplebyte", model: "14 M2", at: [{ across: 0.9, back: 0.5, wide: 0.14 }] }),
  item(2, { what: "docking station", brand: "Fictiport", model: "D9", into: 1, via: "USB", at: [{ across: 0.6, back: 0.4, wide: 0.1 }] }),
];

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn(async (url: string) => new Response(JSON.stringify(url === ITEMS_URL ? ({ items: ITEMS, setups: [{ setup: "desk", size: 1, view: "arranged", order: 1 }] } satisfies ItemsAnswer) : {}), { status: url === ITEMS_URL ? 200 : 404 })));
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {} }));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

test("draws the desk and lights a pressed thing, but offers no Arrange", async () => {
  render(<SetupsView />);
  const desk = await screen.findByRole("region", { name: "Desk" });
  const dock = within(desk).getByRole("button", { name: /^Fictiport D9/ });
  fireEvent.click(dock);
  expect(dock.getAttribute("aria-pressed")).toBe("true");
  expect(within(desk).queryByRole("button", { name: "Arrange" })).toBeNull();
});
