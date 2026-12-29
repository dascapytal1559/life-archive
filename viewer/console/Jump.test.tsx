// @vitest-environment jsdom
// Jump to: the places it lists (jumpEntries), and the palette over them (Jump, on the seam's command list): its
// matching (every word typed, in the label and where it is), Enter going to the highlighted place, two places of one
// label both listed, and Escape asking to close.

import "../ui/testing/setup.ts";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, test, vi } from "vitest";
import { Jump, jumpEntries } from "./Jump.tsx";

describe("the places Jump to lists", () => {
  /** A made-up console: a page of three views, a page of one, and two tables. */
  const PAGES = [
    { label: "Events", path: "/c/events", views: [{ label: "Calendar", path: "/c/events" }, { label: "Tables", path: "/c/events/tables" }, { label: "Sources", path: "/c/events/sources" }] },
    { label: "Garden", path: "/c/garden", views: [{ label: "garden", path: "/c/garden" }] },
  ];
  const TABLES = [{ label: "Beds", path: "/c/events/tables?table=beds" }, { label: "Visits", path: "/c/events/tables?table=visits" }];

  it("lists each page, each view of a page that has several, and each table, said to be where tables are", () => {
    expect(jumpEntries(PAGES, TABLES, "Events · Tables")).toEqual([
      { label: "Events", detail: "Aspect", path: "/c/events" },
      { label: "Calendar", detail: "Events", path: "/c/events" },
      { label: "Tables", detail: "Events", path: "/c/events/tables" },
      { label: "Sources", detail: "Events", path: "/c/events/sources" },
      { label: "Garden", detail: "Aspect", path: "/c/garden" },
      { label: "Beds", detail: "Events · Tables", path: "/c/events/tables?table=beds" },
      { label: "Visits", detail: "Events · Tables", path: "/c/events/tables?table=visits" },
    ]);
  });

  it("lists a page of one view once, as itself: its view has no tab to be known by", () => {
    const garden = jumpEntries(PAGES, [], "Events · Tables").filter((entry) => entry.path === "/c/garden");
    expect(garden).toEqual([{ label: "Garden", detail: "Aspect", path: "/c/garden" }]);
  });

  it("lists the pages alone while the server has given no tables", () => {
    expect(jumpEntries(PAGES, [], "Events · Tables").map((entry) => entry.label)).toEqual(["Events", "Calendar", "Tables", "Sources", "Garden"]);
  });
});

describe("Jump to, open", () => {
  /** A made-up console: a page whose views are Beds and Paths, a page of one, and a table also called Beds. */
  const ENTRIES = jumpEntries(
    [
      { label: "Garden", path: "/c/garden", views: [{ label: "Beds", path: "/c/garden" }, { label: "Paths", path: "/c/garden/paths" }] },
      { label: "Shed", path: "/c/shed", views: [] },
    ],
    [{ label: "Beds", path: "/c/events/tables?table=beds" }],
    "Events · Tables",
  );

  const settled = () => act(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
  const listed = () =>
    screen
      .queryAllByRole("option")
      .filter((option) => !option.hidden)
      .map((option) => [...option.querySelectorAll("[data-part]")].map((part) => part.textContent).join(" / "));

  function setup() {
    const onGo = vi.fn();
    const onClose = vi.fn();
    render(<Jump entries={ENTRIES} onGo={onGo} onClose={onClose} />);
    return { user: userEvent.setup(), onGo, onClose };
  }

  test("it lists every place in order, two of one label both, the box named and holding the focus, the first highlighted", async () => {
    setup();
    await settled();
    expect(screen.getByRole("dialog", { name: "Jump to" }).getAttribute("data-part")).toBe("jump");
    const box = screen.getByRole("combobox", { name: "Jump to" });
    expect(document.activeElement).toBe(box);
    expect(box.getAttribute("placeholder")).toBe("Jump to an aspect, a view or a table");
    expect(listed()).toEqual(["Garden / Aspect", "Beds / Garden", "Paths / Garden", "Shed / Aspect", "Beds / Events · Tables"]);
    expect(screen.getAllByRole("option")[0]!.hasAttribute("data-highlighted")).toBe(true);
  });

  test("every word typed must be found, in the label and where it is together, case ignored; Enter goes to the highlighted place", async () => {
    const { user, onGo } = setup();
    await settled();
    await user.keyboard("beds");
    expect(listed()).toEqual(["Beds / Garden", "Beds / Events · Tables"]);
    await user.keyboard(" TAB");
    expect(listed()).toEqual(["Beds / Events · Tables"]);
    await user.keyboard("{Enter}");
    expect(onGo).toHaveBeenCalledExactlyOnceWith("/c/events/tables?table=beds");
  });

  test("↓ wraps to the first, ↑ to the last, and nothing matching says so", async () => {
    const { user, onGo } = setup();
    await settled();
    await user.keyboard("{ArrowUp}{Enter}");
    expect(onGo).toHaveBeenLastCalledWith("/c/events/tables?table=beds");
    await user.keyboard("{ArrowDown}{Enter}");
    expect(onGo).toHaveBeenLastCalledWith("/c/garden");
    await user.keyboard("compost");
    expect(listed()).toEqual([]);
    expect(screen.getByText("Nothing called that.")).toBeTruthy();
    await user.keyboard("{Enter}");
    expect(onGo).toHaveBeenCalledTimes(2);
  });

  test("two tables of one name are both listed, each going to its own", async () => {
    const onGo = vi.fn();
    render(<Jump entries={jumpEntries([], [{ label: "Beds", path: "/c/events/tables?table=beds" }, { label: "Beds", path: "/c/events/tables?table=garden.beds" }], "Events · Tables")} onGo={onGo} onClose={vi.fn()} />);
    const user = userEvent.setup();
    await settled();
    expect(listed()).toEqual(["Beds / Events · Tables", "Beds / Events · Tables"]);
    await user.keyboard("{Enter}");
    expect(onGo).toHaveBeenLastCalledWith("/c/events/tables?table=beds");
    await user.keyboard("{ArrowDown}{Enter}");
    expect(onGo).toHaveBeenLastCalledWith("/c/events/tables?table=garden.beds");
  });

  test("Escape asks to close, and a press on the dimmed page does", async () => {
    const { user, onClose } = setup();
    await settled();
    await user.keyboard("shed{Escape}");
    expect(onClose).toHaveBeenCalledOnce();
    await user.click(document.querySelector('[data-part="dialog-scrim"]')!);
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});
