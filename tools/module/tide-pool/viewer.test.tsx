// @vitest-environment jsdom
// The tide pool's page half (viewer.tsx), read as the console reads it and drawn as a page's test draws one: its tab
// on the Events page, with the testing SDK for a page imported by the SDK's name.

import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import "life-archive/sdk/testingDom.ts";
import viewer, { PoolView } from "./viewer.tsx";
import { TIDE_POOL, TIDE_POOL_NAME } from "./wire.ts";

it("is a tab on the Events page", () => {
  expect(viewer.views.map((view) => [view.key, view.aspects])).toEqual([[TIDE_POOL, ["events"]]]);
});

it("draws its tab", () => {
  render(<PoolView />);
  expect(screen.getByRole("heading", { name: TIDE_POOL_NAME })).toBeTruthy();
});
