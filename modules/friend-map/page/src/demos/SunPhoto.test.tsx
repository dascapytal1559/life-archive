// @vitest-environment jsdom
// The sun's photo buttons (SunControls): their names, "×" removing the photo and handing the focus to "+", both kept
// as stops while the server works (aria-disabled, a press doing nothing) so the focus is never dropped, a failure said
// and the focus kept, none of it in the read-only demo, and axe. The server is a stub (provideApp).

import "life-archive/sdk/testingDom.ts";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { useState } from "react";
import { afterEach, expect, test, vi } from "vitest";
import { provideApp, type AppApi } from "../appApi.ts";
import { ReadOnly } from "../readOnly.ts";
import { SunControls } from "./SunPhoto.tsx";

/** A promise the test settles. */
function later<T>() {
  let settle!: (value: T) => void;
  let fail!: (error: unknown) => void;
  const promise = new Promise<T>((resolve, reject) => ((settle = resolve), (fail = reject)));
  return { promise, settle, fail };
}

let removal = later<null>();
const removeMePhoto = vi.fn(() => removal.promise);
provideApp({ mePhoto: async () => null, setMePhoto: async () => "/me.jpg", removeMePhoto } as unknown as AppApi);

afterEach(() => {
  removal = later<null>();
  removeMePhoto.mockClear();
});

function setup({ photo: first = "/me.jpg" as string | null, readOnly = false } = {}) {
  function Page() {
    const [photo, setPhoto] = useState(first);
    return (
      <ReadOnly value={readOnly}>
        <button type="button">Before</button>
        <SunControls x={0} y={0} inner={40} photo={photo} shown={false} onPhoto={setPhoto} />
        <button type="button">After</button>
      </ReadOnly>
    );
  }
  const view = render(<Page />);
  return { user: userEvent.setup(), container: view.container };
}

const focused = () => document.activeElement?.getAttribute("aria-label") ?? document.activeElement?.textContent;
const frames = () => act(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));

test("with a photo: change it, then remove it, each named and a Tab stop", async () => {
  const { user } = setup();
  await user.tab();
  await user.tab();
  expect(focused()).toBe("Change your photo");
  await user.tab();
  expect(focused()).toBe("Remove your photo");
  await user.tab();
  expect(focused()).toBe("After");
});

test("with none: only add one", () => {
  setup({ photo: null });
  expect(screen.getByRole("button", { name: "Add a photo of you" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Remove your photo" })).toBeNull();
});

test("× keeps the focus while the server works, both buttons disabled yet stops, and hands it to + once the photo is gone", async () => {
  const { user } = setup();
  const remove = screen.getByRole("button", { name: "Remove your photo" });
  remove.focus();
  await user.keyboard("{Enter}");
  expect(removeMePhoto).toHaveBeenCalledTimes(1);
  expect(remove.getAttribute("aria-disabled")).toBe("true");
  expect(screen.getByRole("button", { name: "Change your photo" }).getAttribute("aria-disabled")).toBe("true");
  expect(document.activeElement).toBe(remove);
  // Pressed again while it works: nothing more is asked.
  await user.keyboard("{Enter}");
  await user.click(remove);
  expect(removeMePhoto).toHaveBeenCalledTimes(1);
  await act(async () => removal.settle(null));
  await frames();
  expect(screen.queryByRole("button", { name: "Remove your photo" })).toBeNull();
  expect(focused()).toBe("Add a photo of you");
  expect(screen.getByRole("button", { name: "Add a photo of you" }).hasAttribute("aria-disabled")).toBe(false);
});

test("a removal that fails says so, and the focus stays on ×", async () => {
  const { user } = setup();
  const remove = screen.getByRole("button", { name: "Remove your photo" });
  remove.focus();
  await user.keyboard("{Enter}");
  await act(async () => removal.fail({ reason: "The server is away" }));
  await frames();
  expect(screen.getByRole("alert").textContent).toBe("The server is away");
  expect(document.activeElement).toBe(remove);
  expect(remove.hasAttribute("aria-disabled")).toBe(false);
});

test("+ asks for a file", async () => {
  const { user } = setup({ photo: null });
  const click = vi.spyOn(HTMLInputElement.prototype, "click").mockImplementation(() => {});
  await user.click(screen.getByRole("button", { name: "Add a photo of you" }));
  expect(click).toHaveBeenCalledTimes(1);
  click.mockRestore();
});

test("+ while the server works asks for no file, and keeps the focus", async () => {
  const { user } = setup();
  await user.click(screen.getByRole("button", { name: "Remove your photo" }));
  const change = screen.getByRole("button", { name: "Change your photo" });
  const click = vi.spyOn(HTMLInputElement.prototype, "click").mockImplementation(() => {});
  change.focus();
  await user.keyboard("{Enter}");
  await user.click(change);
  expect(click).not.toHaveBeenCalled();
  click.mockRestore();
  expect(document.activeElement).toBe(change);
  expect(change.textContent).toBe("…");
});

test("the read-only demo offers neither", () => {
  setup({ readOnly: true });
  expect(screen.queryByRole("button", { name: /photo/ })).toBeNull();
});

test("axe finds nothing wrong, at rest and while it works", async () => {
  const { user, container } = setup();
  const rules = { rules: { "color-contrast": { enabled: false } } };
  expect((await axe.run(container, rules)).violations.map((v) => v.id)).toEqual([]);
  await user.click(screen.getByRole("button", { name: "Remove your photo" }));
  expect((await axe.run(container, rules)).violations.map((v) => v.id)).toEqual([]);
});
