// @vitest-environment jsdom
// Edits: its table pick list (named by the words beside it, as the eye reads them; narrowing and back to every
// table); after an Undo the focus on its edit's link, or its row when it has none, never on nothing; after Show older
// the focus on the first of the older edits; and axe.

import "../ui/testing/setup.ts";
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { useState } from "react";
import { beforeAll, beforeEach, expect, test, vi } from "vitest";
import type { EditRecord } from "../editWire.ts";
import type { KindSpec } from "../wire.ts";
import { EditsTable } from "./EditsTable.tsx";
import { pickList } from "../ui/testing/pick.ts";

/** The record: 150 edits, the newest first; #149 has left its table (no link), #148 is undone already, #143 is of a row erased for good. */
let record: EditRecord[] = [];
/** How long an Undo takes the server, in ms. */
let undoTakes = 0;
const edit = (id: number): EditRecord => ({
  id,
  action: "edit",
  at: Date.UTC(2026, 0, 1) + id * 60_000,
  surface: "page",
  who: null,
  kind: id % 10 === 0 ? "hangouts" : "calls",
  module: "core",
  rowId: id === 149 ? null : `r${id}`,
  field: "topic",
  label: "Topic",
  before: `was ${id}`,
  after: `now ${id}`,
  undoes: null,
  undoneBy: id === 148 ? 200 : null,
  undone: id === 148 ? "by #200" : null,
  final: id === 143 ? "erased for good" : null,
  erased: id === 143,
});
beforeEach(() => {
  undoTakes = 0;
  record = [];
  for (let id = 150; id >= 1; id--) record.push(edit(id));
});

vi.mock("../api.ts", () => ({
  fetchRecord: vi.fn(async (ask: { kind?: string; limit: number; before?: number }) => ({
    edits: record.filter((e) => (ask.kind === undefined || e.kind === ask.kind) && (ask.before === undefined || e.id < ask.before)).slice(0, ask.limit),
  })),
  postUndo: vi.fn(async (id: number) => {
    await new Promise((done) => setTimeout(done, undoTakes));
    record =record.map((e) => (e.id === id ? { ...e, undoneBy: 300, undone: "by #300" } : e));
    return { edit: 300, id: `r${id}`, state: null, gone: false };
  }),
}));

// A desk's screen: each edit that stands has its Undo.
beforeAll(() => {
  globalThis.matchMedia = ((query: string) => ({ matches: true, media: query, addEventListener() {}, removeEventListener() {} })) as unknown as typeof matchMedia;
});

const KINDS = [
  { kind: "calls", label: "Calls", noun: ["call", "calls"], edits: [{ key: "topic", label: "Topic", input: "text" }] },
  { kind: "hangouts", label: "Hangouts", noun: ["hangout", "hangouts"], edits: [{ key: "topic", label: "Topic", input: "text" }] },
  { kind: "people", label: "People", noun: ["person", "people"] },
] as unknown as KindSpec[];

function setup(first: string | null = null) {
  const onOf = vi.fn<(kind: string | null) => void>();
  const onRow = vi.fn();
  function Page() {
    const [of, setOf] = useState(first);
    return <EditsTable kinds={KINDS} of={of} onOf={(kind) => (onOf(kind), setOf(kind))} onRow={onRow} head={(count) => <h2>{count}</h2>} />;
  }
  const view = render(<Page />);
  return { user: userEvent.setup(), onOf, onRow, container: view.container };
}

const loaded = () => act(() => new Promise((done) => setTimeout(done, 30)));
const rowOf = (id: number) => document.querySelector<HTMLElement>(`tr[data-edit="${id}"]`)!;
const picker = () => screen.getByRole("combobox", { name: "Table" });

test("the table pick list is named by the words beside it; it narrows to a table and back to every table", async () => {
  const { user, onOf } = setup();
  await loaded();
  expect(picker()).toBe(pickList("Table", "Every table"));
  expect(picker().querySelector('[data-part="pick-summary"]')!.textContent).toBe("Every table");
  // What the eye reads beside it: not the hidden form field UI SDK keeps beside the trigger.
  expect([...picker().closest(".edits__of")!.children].filter((el) => el.localName !== "textarea").map((el) => el.textContent).join("")).toBe("TableTableEvery table");
  await user.click(picker());
  expect(screen.getByRole("listbox", { name: "Table" })).not.toBeNull();
  // The tables with fields to edit, after every table.
  expect(screen.getAllByRole("option").map((option) => option.textContent)).toEqual(["Every table", "Calls", "Hangouts"]);
  await user.click(screen.getByRole("option", { name: "Hangouts" }));
  expect(onOf).toHaveBeenLastCalledWith("hangouts");
  await loaded();
  expect(pickList("Table", "Hangouts")).toBe(picker());
  await act(() => new Promise((done) => setTimeout(done, 40)));
  await user.click(picker());
  await user.click(screen.getByRole("option", { name: "Every table" }));
  expect(onOf).toHaveBeenLastCalledWith(null);
});

test("Undo done: its button gives way to Undone, and the focus goes to its edit's link", async () => {
  const { user } = setup();
  await loaded();
  const undo = within(rowOf(147)).getByRole("button", { name: "Undo" });
  undo.focus();
  await user.keyboard("{Enter}");
  await loaded();
  expect(within(rowOf(147)).queryByRole("button", { name: "Undo" })).toBeNull();
  expect(within(rowOf(147)).getByText("Undone by #300")).not.toBeNull();
  expect(document.activeElement).toBe(within(rowOf(147)).getByRole("button", { name: "Calls" }));
  expect(screen.getByRole("status").textContent).toBe("✓ Undid #147 as #300: Topic");
});

test("Undo done on an edit with no link: the focus goes to its row", async () => {
  const { user } = setup();
  await loaded();
  await user.click(within(rowOf(149)).getByRole("button", { name: "Undo" }));
  await loaded();
  expect(document.activeElement).toBe(rowOf(149));
});

test("an edit of a row erased for good names its table with no link to open, though the record keeps its row's id", async () => {
  const { onRow } = setup();
  await loaded();
  const erased = within(rowOf(143));
  expect(erased.queryByRole("button", { name: "Calls" })).toBeNull();
  expect(erased.getByText("Calls")).toBeTruthy();
  expect(within(rowOf(142)).getByRole("button", { name: "Calls" })).toBeTruthy();
  expect(onRow).not.toHaveBeenCalled();
});

test("Show older: the focus goes to the first of the older edits, the button gone with nothing older", async () => {
  const { user } = setup();
  await loaded();
  expect(document.querySelectorAll("tbody tr")).toHaveLength(100);
  const older = screen.getByRole("button", { name: "Show older" });
  older.focus();
  await user.keyboard("{Enter}");
  await loaded();
  expect(document.querySelectorAll("tbody tr")).toHaveLength(150);
  expect(screen.queryByRole("button", { name: "Show older" })).toBeNull();
  expect(document.activeElement).toBe(within(rowOf(50)).getByRole("button", { name: "Hangouts" }));
});

test("a focus moved elsewhere while Undo is saved is left there", async () => {
  const { user } = setup();
  await loaded();
  undoTakes = 20;
  await user.click(within(rowOf(146)).getByRole("button", { name: "Undo" }));
  picker().focus();
  await loaded();
  expect(within(rowOf(146)).getByText("Undone by #300")).not.toBeNull();
  expect(document.activeElement).toBe(picker());
});

test("axe finds nothing wrong", async () => {
  const { container } = setup();
  await loaded();
  const results = await axe.run(container, { rules: { "color-contrast": { enabled: false } } });
  expect(results.violations).toEqual([]);
});
