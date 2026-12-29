// @vitest-environment jsdom
// The person panel's Location (PersonFields.tsx's PlaceEditor) on the seam's SuggestField, with a made-up person over a
// stub of the page's archive: its name; what is typed offering the locations that hold it, the most people first;
// Enter saving and keeping the focus, leaving the box saving, the two together saving once; a refused save putting the
// box back to what the archive holds (two refused too) but never over what was typed since, the same Enter
// then sending it again; Escape putting it back and not reaching the person panel; the same
// place in other case saving nothing; × clearing it with the focus handed to the box; and axe with the list open.
// Under StrictMode, as the page draws it.

import "life-archive/sdk/testingDom.ts";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { useEffect, useState } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { pageKey } from "life-archive/sdk/page.ts";
import type { LocationInfo, PersonSummary } from "./archive.ts";
import { type ArchiveApi, provideArchive } from "./archiveApi.ts";
import { PlaceEditor, placesFor } from "./PersonFields.tsx";

const ADA = { id: 1, name: "Ada Sample", aliases: [], tags: [], location: null } as unknown as PersonSummary;

const PLACES: LocationInfo[] = [
  { name: "Brisbane", count: 12 },
  { name: "Sydney", count: 9 },
  { name: "Bristol", count: 2 },
  { name: "Lisbon", count: 1 },
];

/** Location between two buttons, over a stub archive that answers a save at once, the person drawn again with it (no remount). */
function setup(first: PersonSummary = ADA, { held = false } = {}) {
  let redraw: (next: PersonSummary) => void = () => {};
  let release: () => void = () => {};
  const setLocation = vi.fn(async (id: number, location: string | null) => {
    if (held) await new Promise<void>((resolve) => (release = resolve));
    const next = { ...first, id, location };
    redraw(next);
    return { person: next, changeset: null };
  });
  provideArchive({ setLocation } as unknown as ArchiveApi);
  function Page() {
    const [shown, setShown] = useState(first);
    useEffect(() => {
      redraw = setShown;
    }, []);
    return (
      <div className="side-panel">
        <button type="button">Before</button>
        <PlaceEditor person={shown} values={PLACES} />
        <button type="button">After</button>
      </div>
    );
  }
  render(<Page />);
  return { user: userEvent.setup(), setLocation, release: () => act(async () => release()) };
}

const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 40)));
const box = () => screen.getByRole("combobox", { name: "Location" }) as HTMLInputElement;
const options = () => screen.queryAllByRole("option").map((option) => option.textContent);

let escapes: string[] = [];
const listen = (event: KeyboardEvent) => {
  if (pageKey(event) === "Escape") escapes.push(event.key);
};
beforeEach(() => {
  escapes = [];
  window.addEventListener("keydown", listen);
});
afterEach(() => window.removeEventListener("keydown", listen));

test("offers the locations holding what is typed, the most people first, never the one typed out", () => {
  expect(placesFor(PLACES, "bris")).toEqual(["Brisbane", "Bristol"]);
  expect(placesFor(PLACES, "")).toEqual(["Brisbane", "Sydney", "Bristol", "Lisbon"]);
  expect(placesFor(PLACES, "sydney")).toEqual([]);
  expect(placesFor(undefined, "b")).toEqual([]);
});

test("the box is named Location, and lists its offers as it is typed in", async () => {
  const { user } = setup();
  await user.click(box());
  await user.keyboard("bris");
  expect(options()).toEqual(["Brisbane", "Bristol"]);
  const results = await axe.run(document.body, { rules: { "color-contrast": { enabled: false }, region: { enabled: false } } });
  expect(results.violations.map((v) => v.id)).toEqual([]);
});

test("Enter saves what is typed and keeps the focus; leaving the box before the archive answers saves nothing more", async () => {
  const { user, setLocation, release } = setup(ADA, { held: true });
  await user.click(box());
  await user.keyboard("Hobart{Enter}");
  expect(setLocation).toHaveBeenCalledExactlyOnceWith(1, "Hobart");
  await settle();
  expect(document.activeElement).toBe(box());
  await user.tab();
  expect(setLocation).toHaveBeenCalledOnce();
  await release();
  expect(box().value).toBe("Hobart");
});

test("a save the archive refuses puts the box back to what it holds, and the same location can be sent again", async () => {
  const { user, setLocation } = setup({ ...ADA, location: "Sydney" });
  const answer = setLocation.getMockImplementation()!;
  setLocation.mockImplementationOnce(async () => {
    throw new Error("the archive is restarting");
  });
  const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    await user.click(box());
    await user.clear(box());
    await user.keyboard("Hobart{Enter}");
    await settle();
  } finally {
    quiet.mockRestore();
  }
  expect(box().value).toBe("Sydney");
  setLocation.mockImplementation(answer);
  await user.clear(box());
  await user.keyboard("Hobart{Enter}");
  expect(setLocation.mock.calls).toEqual([[1, "Hobart"], [1, "Hobart"]]);
  await settle();
  expect(box().value).toBe("Hobart");
});

/** Makes every save wait until the test refuses it, in the order the test chooses. */
function refusedByHand(setLocation: ReturnType<typeof setup>["setLocation"]) {
  const refusals: Array<() => void> = [];
  setLocation.mockImplementation(() => new Promise((_, reject) => refusals.push(() => reject(new Error("the archive is restarting")))));
  return (n: number) => act(async () => refusals[n]!());
}

test("two saves refused, the first answered first: the box goes back to what the archive holds, and the same location can be sent again", async () => {
  const { user, setLocation } = setup({ ...ADA, location: "Sydney" });
  const refuse = refusedByHand(setLocation);
  const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    await user.click(box());
    await user.clear(box());
    await user.keyboard("Hobart{Enter}");
    await user.click(screen.getByRole("button", { name: "Clear location" }));
    expect(setLocation.mock.calls).toEqual([[1, "Hobart"], [1, null]]);
    await refuse(0);
    await refuse(1);
    await settle();
  } finally {
    quiet.mockRestore();
  }
  expect(box().value).toBe("Sydney");
  await user.click(box());
  await user.clear(box());
  await user.keyboard("Hobart{Enter}");
  expect(setLocation.mock.calls).toEqual([[1, "Hobart"], [1, null], [1, "Hobart"]]);
});

test("a refused save leaves alone what has been typed since it was sent", async () => {
  const { user, setLocation } = setup({ ...ADA, location: "Sydney" });
  const refuse = refusedByHand(setLocation);
  const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    await user.click(box());
    await user.clear(box());
    await user.keyboard("Hobart{Enter} Town");
    await refuse(0);
    await settle();
  } finally {
    quiet.mockRestore();
  }
  expect(box().value).toBe("Hobart Town");
});

test("a location filled in by the arrows and Enter is saved by the next Enter", async () => {
  const { user, setLocation } = setup();
  await user.click(box());
  await user.keyboard("bris{ArrowDown}{ArrowDown}{Enter}");
  expect(box().value).toBe("Bristol");
  expect(setLocation).not.toHaveBeenCalled();
  await user.keyboard("{Enter}");
  expect(setLocation).toHaveBeenCalledExactlyOnceWith(1, "Bristol");
});

test("leaving the box saves what is typed", async () => {
  const { user, setLocation } = setup();
  await user.click(box());
  await user.keyboard("Hobart");
  await user.tab();
  expect(setLocation).toHaveBeenCalledExactlyOnceWith(1, "Hobart");
});

test("Escape puts it back, and the person panel does not hear it", async () => {
  const { user, setLocation } = setup({ ...ADA, location: "Sydney" });
  await user.click(box());
  await user.clear(box());
  await user.keyboard("Perth{Escape}");
  expect(box().value).toBe("Sydney");
  expect(escapes).toEqual([]);
  await user.tab();
  expect(setLocation).not.toHaveBeenCalled();
});

test("the same place in other case saves nothing", async () => {
  const { user, setLocation } = setup({ ...ADA, location: "Sydney" });
  await user.click(box());
  await user.clear(box());
  await user.keyboard("sydney{Enter}");
  expect(setLocation).not.toHaveBeenCalled();
});

test("× clears it, and the focus goes to the box it cleared", async () => {
  const { user, setLocation } = setup({ ...ADA, location: "Sydney" });
  await user.click(screen.getByRole("button", { name: "Clear location" }));
  expect(setLocation).toHaveBeenCalledExactlyOnceWith(1, null);
  await settle();
  expect(screen.queryByRole("button", { name: "Clear location" })).toBeNull();
  expect(box().value).toBe("");
  expect(document.activeElement).toBe(box());
  // Leaving it empty saves nothing more.
  await user.tab();
  expect(setLocation).toHaveBeenCalledOnce();
});
