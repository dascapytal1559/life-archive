// @vitest-environment jsdom
// The person panel's icon picker (IconPicker.tsx) on the seam's Popover, with made-up people over a stub of the page's
// archive: its button and panel's names; opened, the focus on the colour chosen (or New picture when the draft's colour
// is none of the row's); the colours one Tab stop, the arrows choosing; ×, Escape and Save closing it with the focus
// back on the identicon, Save saving the draft once; Escape the picker's alone, never the person panel's; a press
// elsewhere closing it; and axe open and closed. Under StrictMode, as the page draws it.

import "life-archive/sdk/testingDom.ts";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { useEffect, useState } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { pageKey } from "life-archive/sdk/page.ts";
import type { PersonSummary } from "./archive.ts";
import { type ArchiveApi, provideArchive } from "./archiveApi.ts";
import { IconPicker } from "./IconPicker.tsx";

const ADA = {
  id: 1,
  name: "Ada Sample",
  aliases: [],
  tags: [],
  identiconSeed: "ada",
  identiconHue: 45,
  accounts: [],
} as unknown as PersonSummary;

/** The picker between two buttons, over a stub archive that answers a save at once (or when let go), the person drawn again with it. */
function setup(first: PersonSummary = ADA, { held = false } = {}) {
  let redraw: (next: PersonSummary) => void = () => {};
  let release: () => void = () => {};
  const setIdenticon = vi.fn(async (id: number, seed: string, hue: number | null) => {
    if (held) await new Promise<void>((resolve) => (release = resolve));
    const next = { ...first, id, identiconSeed: seed, identiconHue: hue };
    redraw(next);
    return { person: next, changeset: null };
  });
  provideArchive({ setIdenticon } as unknown as ArchiveApi);
  function Page() {
    const [shown, setShown] = useState(first);
    useEffect(() => {
      redraw = setShown;
    }, []);
    return (
      <div className="side-panel">
        <button type="button">Before</button>
        <IconPicker person={shown} />
        <button type="button">After</button>
      </div>
    );
  }
  render(<Page />);
  return { user: userEvent.setup(), setIdenticon, release: () => act(async () => release()) };
}

/** Two frames and a timer: what the library schedules after a change. */
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 40)));
const opener = () => screen.getByRole("button", { name: "Change their icon" });
const panel = () => screen.queryByRole("dialog", { name: "Their icon" });
const swatch = (hue: number) => screen.getByRole("radio", { name: `Colour ${hue}°` });
const checked = () => screen.getAllByRole("radio").filter((radio) => radio.getAttribute("aria-checked") === "true").map((radio) => radio.getAttribute("aria-label"));

/** The Escapes a page-wide listener on `window` (the person panel's) hears. */
let escapes: string[] = [];
const listen = (event: KeyboardEvent) => {
  if (pageKey(event) === "Escape") escapes.push(event.key);
};
beforeEach(() => {
  escapes = [];
  window.addEventListener("keydown", listen);
});
afterEach(() => window.removeEventListener("keydown", listen));

async function noViolations() {
  const results = await axe.run(document.body, { rules: { "color-contrast": { enabled: false }, region: { enabled: false } } });
  expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(", ")}`)).toEqual([]);
}

/** Into the picker's button by the keyboard, and opened by Enter. */
async function openByKeys(user: ReturnType<typeof userEvent.setup>) {
  await user.tab();
  await user.tab();
  expect(document.activeElement).toBe(opener());
  await user.keyboard("{Enter}");
  await settle();
}

test("the identicon is a button opening a panel named Their icon; closed, nothing of it is drawn", async () => {
  setup();
  expect(opener().getAttribute("aria-haspopup")).toBe("dialog");
  expect(opener().getAttribute("aria-expanded")).toBe("false");
  expect(panel()).toBeNull();
  await noViolations();
});

test("opened, the focus is on the colour chosen, and the colours are one Tab stop", async () => {
  const { user } = setup();
  await openByKeys(user);
  expect(panel()).toBeTruthy();
  expect(opener().getAttribute("aria-expanded")).toBe("true");
  expect(document.activeElement).toBe(swatch(45));
  expect(checked()).toEqual(["Colour 45°"]);
  await noViolations();
  // Tab goes on past the eleven others, to the hue.
  await user.tab();
  expect(document.activeElement).toBe(screen.getByRole("slider", { name: "Hue" }));
  await user.tab({ shift: true });
  expect(document.activeElement).toBe(swatch(45));
});

test("with a colour none of the row's, the focus goes to New picture", async () => {
  const { user } = setup({ ...ADA, identiconHue: null });
  await openByKeys(user);
  expect(checked()).toEqual([]);
  expect(document.activeElement).toBe(screen.getByRole("button", { name: /New picture/ }));
});

test("the arrows move along the colours and choose; Save saves that colour once, and the focus is back on the identicon", async () => {
  const { user, setIdenticon } = setup();
  await openByKeys(user);
  const save = screen.getByRole("button", { name: "Save" }) as HTMLButtonElement;
  expect(save.disabled).toBe(true);
  await user.keyboard("{ArrowRight}");
  expect(document.activeElement).toBe(swatch(75));
  expect(checked()).toEqual(["Colour 75°"]);
  expect(save.disabled).toBe(false);
  await user.click(save);
  await settle();
  expect(setIdenticon).toHaveBeenCalledExactlyOnceWith(1, "ada", 75);
  expect(panel()).toBeNull();
  expect(document.activeElement).toBe(opener());
});

test("Save is busy while it saves, not disabled, so the focus stays on it; a second press saves nothing more", async () => {
  const { user, setIdenticon, release } = setup(ADA, { held: true });
  await openByKeys(user);
  await user.keyboard("{ArrowLeft}");
  const save = screen.getByRole("button", { name: "Save" });
  save.focus();
  await user.keyboard("{Enter}");
  expect(save.textContent).toBe("Saving…");
  expect(save.getAttribute("aria-disabled")).toBe("true");
  expect(document.activeElement).toBe(save);
  await user.keyboard("{Enter}");
  await release();
  await settle();
  expect(setIdenticon).toHaveBeenCalledTimes(1);
  expect(document.activeElement).toBe(opener());
});

test("× closes it without saving, the focus back on the identicon", async () => {
  const { user, setIdenticon } = setup();
  await openByKeys(user);
  await user.keyboard("{ArrowRight}");
  await user.click(screen.getByRole("button", { name: "Close without saving" }));
  await settle();
  expect(panel()).toBeNull();
  expect(setIdenticon).not.toHaveBeenCalled();
  expect(document.activeElement).toBe(opener());
});

test("Escape closes the picker alone: the focus back on the identicon, and the person panel hears nothing", async () => {
  const { user } = setup();
  await openByKeys(user);
  await user.keyboard("{Escape}");
  await settle();
  expect(panel()).toBeNull();
  expect(document.activeElement).toBe(opener());
  expect(escapes).toEqual([]);
  await noViolations();
});

test("the draft starts again as they are each time it opens", async () => {
  const { user } = setup();
  await openByKeys(user);
  await user.keyboard("{ArrowRight}{Escape}");
  await settle();
  await user.keyboard("{Enter}");
  await settle();
  expect(checked()).toEqual(["Colour 45°"]);
});

test("New picture keeps the colour and makes something to save", async () => {
  const { user, setIdenticon } = setup();
  await user.click(opener());
  await settle();
  await user.click(screen.getByRole("button", { name: /New picture/ }));
  await user.click(screen.getByRole("button", { name: "Save" }));
  await settle();
  expect(setIdenticon).toHaveBeenCalledOnce();
  const [, seed, hue] = setIdenticon.mock.calls[0];
  expect(seed).not.toBe("ada");
  expect(hue).toBe(45);
});

test("a press elsewhere closes it", async () => {
  const { user } = setup();
  await user.click(opener());
  await settle();
  expect(panel()).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "After" }));
  await settle();
  expect(panel()).toBeNull();
});
