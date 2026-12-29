// @vitest-environment jsdom
// Changes on the seam's Popover: its button and panel's names and looks, where it opens, the focus in as it opens and
// back as it closes, the Undo question asked in place (a group, not a dialog) and where the focus goes as it is
// answered (Cancel: back to the item's Undo; Undo: the item itself, which stays as the list reloads), a name opening
// that person with the panel left open, an Escape in it never the page's, and axe on it closed, open and asking.

import "life-archive/sdk/testingDom.ts";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { pageKey } from "life-archive/sdk/page.ts";
import type { ChangesetInfo } from "../archive.ts";
import { provideArchive, type ArchiveApi } from "../archiveApi.ts";
import { ChangesPanel } from "./ChangesPanel.tsx";

/** Waits two frames: what a popup schedules as it opens and closes, and the focus handed on after a press. */
const frames = () => act(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));

const heard: string[] = [];
addEventListener("keydown", (event) => heard.push(pageKey(event) ?? "-"));
afterEach(() => void heard.splice(0));

const changeset = (id: number, action: string, people: Array<{ id: number; name: string }>, more: Partial<ChangesetInfo> = {}): ChangesetInfo => ({
  id,
  at: Date.now() - 60_000,
  surface: "app",
  action,
  description: null,
  backup: null,
  undoes: null,
  undoneBy: null,
  people: people.map((person) => ({ ...person, changes: [] })),
  peopleCount: people.length,
  other: [],
  ...more,
});

/** The made-up log: #12 tagged two people, #11 renamed a tag. Undoing #12 marks it undone by #13. */
let log: ChangesetInfo[];
const undoChange = vi.fn(async (id: number) => {
  const undone = changeset(13, `undo #${id}`, [], { undoes: id });
  log = [undone, ...log.map((c) => (c.id === id ? { ...c, undoneBy: 13 } : c))];
  return undone;
});
beforeEach(() => {
  log = [changeset(12, "person tags", [{ id: 1, name: "Hana Sample" }, { id: 2, name: "Hugo Example" }]), changeset(11, "rename tag climbing", [])];
  undoChange.mockClear();
  provideArchive({ changes: async () => log, changeset: async (id: number) => log.find((c) => c.id === id)!, undoChange } as unknown as ArchiveApi);
});

function setup() {
  const onOpen = vi.fn<(person: number) => void>();
  const view = render(
    <div>
      <ChangesPanel onOpen={onOpen} />
      <button type="button">After</button>
    </div>,
  );
  return { user: userEvent.setup(), onOpen, container: view.container };
}

const button = () => screen.getByRole("button", { name: "Changes" });
const panel = () => screen.queryByRole("dialog", { name: "Changes" });
const item = (id: number) => panel()!.querySelector<HTMLElement>(`[data-change="${id}"]`)!;
const focused = () => document.activeElement;

/** Opens the panel and waits for the list. */
async function open(user: ReturnType<typeof userEvent.setup>) {
  await user.click(button());
  await screen.findByText("person tags");
  await frames();
}

test("the button is named by its words, with its tooltip, and opens a panel named Changes, right-aligned under it", async () => {
  const { user } = setup();
  expect(button().getAttribute("title")).toBe("What was changed about people, here or from the CLI, with Undo");
  expect(button().className).toBe("demos__method");
  expect(button().getAttribute("aria-haspopup")).toBe("dialog");
  await open(user);
  expect(button().hasAttribute("data-open")).toBe(true);
  expect(panel()!.className).toBe("tag-filter__panel changes-panel");
  expect(panel()!.getAttribute("data-align")).toBe("end");
  expect(screen.queryByRole("alertdialog")).toBeNull();
});

test("opened, the focus is in the panel; Escape closes it, the focus back on its button, and the page does not hear it", async () => {
  const { user } = setup();
  await user.tab();
  await user.keyboard("{Enter}");
  await screen.findByText("person tags");
  await frames();
  expect(panel()!.contains(focused())).toBe(true);
  await user.keyboard("{Escape}");
  await frames();
  expect(panel()).toBeNull();
  expect(focused()).toBe(button());
  expect(heard.at(-1)).toBe("-");
});

test("Undo asks in place, a group named by its question, with the focus on its Undo; Cancel puts the focus back on the item's Undo", async () => {
  const { user } = setup();
  await open(user);
  await user.click(within(item(12)).getByRole("button", { name: "Undo" }));
  const question = screen.getByRole("group", { name: "Undo #12?" });
  expect(question.textContent).toMatch(/for 2 people/);
  expect(focused()).toBe(within(question).getByRole("button", { name: "Undo" }));
  await user.keyboard("{Tab}{Enter}");
  await frames();
  expect(screen.queryByRole("group", { name: "Undo #12?" })).toBeNull();
  expect(focused()).toBe(within(item(12)).getByRole("button", { name: "Undo" }));
  expect(undoChange).not.toHaveBeenCalled();
  expect(panel()).not.toBeNull();
});

test("the question's Undo undoes it and puts the focus on the item, which keeps it as the list reloads with it undone", async () => {
  const { user } = setup();
  await open(user);
  await user.click(within(item(12)).getByRole("button", { name: "Undo" }));
  await user.keyboard("{Enter}");
  expect(undoChange).toHaveBeenCalledWith(12);
  await frames();
  await waitFor(() => expect(item(12).textContent).toMatch(/undone by #13/));
  await frames();
  expect(focused()).toBe(item(12));
  expect(within(item(12)).queryByRole("button", { name: "Undo" })).toBeNull();
  expect(item(12).tabIndex).toBe(-1);
  expect(panel()).not.toBeNull();
});

test("a name opens that person, the panel left open and the focus on the name", async () => {
  const { user, onOpen } = setup();
  await open(user);
  const name = within(item(12)).getByRole("button", { name: "Hugo Example" });
  await user.click(name);
  expect(onOpen).toHaveBeenCalledWith(2);
  expect(panel()).not.toBeNull();
  expect(focused()).toBe(name);
});

test("axe finds nothing wrong, closed, open and asking", async () => {
  const { user, container } = setup();
  const check = async () => (await axe.run(container, { rules: { "color-contrast": { enabled: false } } })).violations.map((v) => v.id);
  expect(await check()).toEqual([]);
  await open(user);
  expect(await check()).toEqual([]);
  await user.click(within(item(12)).getByRole("button", { name: "Undo" }));
  expect(await check()).toEqual([]);
});
