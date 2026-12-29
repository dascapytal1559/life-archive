// @vitest-environment jsdom
// Each view a chunk of code of its own (catalog.ts): a view whose code has not come waits behind the page's Suspense
// and is drawn once it has; a view whose code was fetched ahead (as the page's entry fetches the one it opens on) is
// drawn with the very first render, no placeholder shown at all; its code is fetched once however often it is drawn or
// asked for; one whose code did not come says so with Retry in its place alone, and is fetched again only when asked for
// again (Retry, or the page's entry asking again after the handshake), never by being drawn. And which view the page
// draws at an address, in a demo and outside one.

import "life-archive/sdk/testingDom.ts";
import { act, render, screen } from "@testing-library/react";
import { Suspense, type ComponentType } from "react";
import { expect, test, vi } from "vitest";
import userEvent from "@testing-library/user-event";
import { demoAt, lazyView } from "./catalog.ts";
import { ViewFailed } from "./ViewFailed.tsx";
import type { ViewProps } from "./view.tsx";

const PROPS = { width: 800, height: 600, inset: 60, hover: () => {}, open: () => {} } as unknown as ViewProps;

/** A view's code that arrives when `arrive` is called, and the number of times it was asked for. */
function slowCode() {
  let arrive = () => {};
  const asked = vi.fn(() => new Promise<(props: ViewProps) => string>((resolve) => (arrive = () => resolve(({ width }) => `drawn at ${width}`))));
  return { asked, arrive: () => arrive() };
}

const page = (View: ComponentType<ViewProps>) => (
  <Suspense fallback="waiting">
    <View {...PROPS} />
  </Suspense>
);

test("a view whose code has not come waits behind the page's Suspense, and is drawn once it has", async () => {
  const code = slowCode();
  const { View } = lazyView(code.asked);
  render(page(View));
  expect(screen.getByText("waiting")).toBeTruthy();
  await act(async () => code.arrive());
  expect(await screen.findByText("drawn at 800")).toBeTruthy();
  expect(code.asked).toHaveBeenCalledTimes(1);
});

test("a view whose code was fetched ahead is drawn with the first render, with no placeholder at all", async () => {
  const code = slowCode();
  const { View, load } = lazyView(code.asked);
  const loaded = load();
  code.arrive();
  await loaded;
  render(page(View));
  // Synchronously, at the first render: nothing waited on, nothing for React to hold back.
  expect(screen.getByText("drawn at 800")).toBeTruthy();
  expect(screen.queryByText("waiting")).toBeNull();
  // Fetched once, however often it is asked for or drawn.
  await load();
  render(page(View));
  expect(code.asked).toHaveBeenCalledTimes(1);
});

test("a view whose code did not come says so with Retry, the page around it kept, fetches nothing more by itself, and Retry fetches it again", async () => {
  let fail = true;
  // Failing as a network does, some while after it was asked: long after React has drawn the placeholder.
  const asked = vi.fn(() => new Promise<ComponentType<ViewProps>>((resolve, reject) => setTimeout(() => (fail ? reject(new Error("chunk gone")) : resolve(({ width }) => `drawn at ${width}`)), 50)));
  const { View, load } = lazyView(asked);
  vi.spyOn(console, "error").mockImplementation(() => {});
  render(
    <main>
      <h1>The page</h1>
      <ViewFailed retry={load}>{page(View)}</ViewFailed>
    </main>,
  );
  expect((await screen.findByRole("alert", undefined, { timeout: 2000 })).textContent).toContain("This view did not load.");
  expect(screen.getByRole("heading", { name: "The page" })).toBeTruthy();
  await act(() => new Promise((settled) => setTimeout(settled, 200)));
  expect(asked).toHaveBeenCalledTimes(1);
  fail = false;
  await userEvent.setup().click(screen.getByRole("button", { name: "Retry" }));
  expect(await screen.findByText("drawn at 800", undefined, { timeout: 2000 })).toBeTruthy();
  expect(asked).toHaveBeenCalledTimes(2);
  vi.mocked(console.error).mockRestore();
});

test("a view whose code was asked for ahead and did not come, twice, says so when drawn, fetching nothing more", async () => {
  const asked = vi.fn(() => Promise.reject<ComponentType<ViewProps>>(new Error("chunk gone")));
  const { View, load } = lazyView(asked);
  // The page's entry asks before the handshake, and again after it.
  await expect(load()).rejects.toThrow("chunk gone");
  await expect(load()).rejects.toThrow("chunk gone");
  vi.spyOn(console, "error").mockImplementation(() => {});
  render(<ViewFailed retry={load}>{page(View)}</ViewFailed>);
  expect((await screen.findByRole("alert")).textContent).toContain("This view did not load.");
  await act(() => new Promise((settled) => setTimeout(settled, 50)));
  expect(asked).toHaveBeenCalledTimes(2);
  vi.mocked(console.error).mockRestore();
});

test("a view whose code did not come when first asked for, and came when asked again, is drawn at once", async () => {
  let fail = true;
  const asked = vi.fn(() => (fail ? Promise.reject(new Error("chunk gone")) : Promise.resolve(({ width }: ViewProps) => `drawn at ${width}`)));
  const { View, load } = lazyView(asked);
  await expect(load()).rejects.toThrow("chunk gone");
  fail = false;
  await load();
  render(<ViewFailed retry={load}>{page(View)}</ViewFailed>);
  expect(screen.getByText("drawn at 800")).toBeTruthy();
  expect(asked).toHaveBeenCalledTimes(2);
});

test("the view at an address: the one it names among those the page offers, else the one the page opens on", () => {
  expect(demoAt("/reciprocity", false).slug).toBe("reciprocity");
  expect(demoAt("/orbits-3d", false).slug).toBe("orbits-3d");
  expect(demoAt("/", false).slug).toBe("web");
  expect(demoAt("/no-such-view", false).slug).toBe("web");
  // A demo offers Orbits and the Spider web alone, and opens on the Spider web.
  expect(demoAt("/orbits-3d", true).slug).toBe("orbits-3d");
  expect(demoAt("/reciprocity", true).slug).toBe("web");
  expect(demoAt("/", true).slug).toBe("web");
});
