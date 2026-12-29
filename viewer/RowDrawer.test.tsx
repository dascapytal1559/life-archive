// @vitest-environment jsdom
// The row drawer's wiring (RowDrawer.tsx), its server answers made up: in the seam's sheet, the focus moving into it
// and back to the row; on a desk each editable value wrapped for editing, with Delete and Undo; on a phone ("phone read
// only") none of them, every value still read; Escape with a field's editor open left to the editor, the next closing
// the drawer; and a conversation over it closing first. The field editor is a stand-in that reports itself open, as
// FieldEditor.tsx's does through editing.ts. And what is behind a row (rowContent.ts): a made-up module's content for a
// made-up table offered in its own words, drawn in the core's frame (contentFrame.tsx), opened and closed, nothing for a
// table with none, and a row whose owner says where its text is read read as text. A real module's drawing (friend
// map's chat, the AI usage module's session) is that module's own test's. And a person's name: where the page says it
// leads (a module's word, as the Calendar asks it), or plain words where nothing says.

import "./ui/testing/setup.ts";
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { fetchEdits, fetchEditState, fetchRow, fetchText, postDelete } from "./api.ts";
import { ContentDialog, useContentPages } from "./contentFrame.tsx";
import type { EditRecord, EditState } from "./editWire.ts";
import type { ModuleViewer } from "./modules.ts";
import { RowDrawer } from "./RowDrawer.tsx";
import type { PersonLink } from "./VirtualTable.tsx";
import type { KindSpec, RowDetail } from "./wire.ts";

vi.mock("./api.ts", async (original) => ({
  ...(await original<typeof import("./api.ts")>()),
  fetchRow: vi.fn(),
  fetchEditState: vi.fn(),
  fetchEdits: vi.fn(),
  fetchText: vi.fn(),
  postDelete: vi.fn(),
  postEdit: vi.fn(),
  postUndo: vi.fn(),
}));

// The modules' page halves loaded, as viewer/modules.ts gives them: none but where a test loads one.
const modules = vi.hoisted(() => ({ loaded: [] as ModuleViewer[] }));
vi.mock("./modules.ts", () => ({ moduleViewers: () => modules.loaded, installedViewers: () => [], loadModuleViewers: async () => modules.loaded }));

// A value's editor: a button showing the value, which opens a text box that reports itself open (editing.ts), closes
// on Escape (putting the value back) and gives the focus back to its value, as FieldEditor.tsx's EditableField does.
vi.mock("./FieldEditor.tsx", async () => {
  const { useEffect, useRef, useState } = await import("react");
  const { useEditorOpen } = await import("./editing.ts");
  function Editor({ label, onDone }: { label: string; onDone: () => void }) {
    useEditorOpen();
    return <input aria-label={`Editing ${label.toLowerCase()}`} autoFocus onKeyDown={(event) => event.key === "Escape" && onDone()} />;
  }
  function EditableField({ field, children }: { field: { key: string; label: string }; children: React.ReactNode }) {
    const [open, setOpen] = useState(false);
    const value = useRef<HTMLButtonElement>(null);
    const was = useRef(false);
    useEffect(() => {
      if (was.current && !open) value.current?.focus();
      was.current = open;
    }, [open]);
    return open ? (
      <Editor label={field.label} onDone={() => setOpen(false)} />
    ) : (
      <button ref={value} type="button" data-editable={field.key} onClick={() => setOpen(true)}>
        {children}
      </button>
    );
  }
  return { EditableField };
});

const HANGOUTS: KindSpec = {
  kind: "hangouts",
  label: "Hangouts",
  noun: ["hangout", "hangouts"],
  columns: [
    { key: "when", label: "When", kind: "text", width: 120 },
    { key: "where", label: "Where", kind: "text", width: 120 },
  ],
  filters: [],
  measures: [],
  sort: "when",
  splits: [],
  edits: [
    { key: "when", label: "When", input: "text" },
    { key: "where", label: "Where", input: "text" },
    { key: "note", label: "Note", input: "note" },
  ],
  own: { add: [], deletes: "hangouts you logged" },
};

const DETAIL: RowDetail = { row: { id: "7", cells: { when: "7 Mar 2026", where: "The park" } }, more: [], people: {}, views: [] };
const STATE: EditState = { fields: { when: { value: "7 Mar 2026" }, where: { value: "The park" }, note: { value: null, has: true } }, people: {}, delete: {} };
const RECORD: EditRecord[] = [
  { id: 12, action: "edit", at: Date.UTC(2026, 2, 7, 9), surface: "page", who: null, kind: "hangouts", module: "", rowId: "7", field: "where", label: "Where", before: "Home", after: "The park", undoes: null, undoneBy: null, undone: null, final: null, erased: false },
];

/** The screen's width, as matchMedia answers a min-width or max-width query. */
function screenOf(width: number) {
  globalThis.matchMedia = ((query: string) => {
    const min = /min-width:\s*(\d+)px/.exec(query);
    const max = /max-width:\s*(\d+)px/.exec(query);
    const matches = (!min || width >= Number(min[1])) && (!max || width <= Number(max[1]));
    return { matches, media: query, addEventListener() {}, removeEventListener() {} };
  }) as unknown as typeof matchMedia;
}

const original = globalThis.matchMedia;
beforeEach(() => {
  vi.mocked(fetchRow).mockResolvedValue(DETAIL);
  vi.mocked(fetchEditState).mockResolvedValue(STATE);
  vi.mocked(fetchEdits).mockResolvedValue({ edits: RECORD });
});
afterEach(() => {
  globalThis.matchMedia = original;
  modules.loaded = [];
  vi.clearAllMocks();
});

/** Two frames: the sheet takes the focus, and gives it back, once the page has settled. */
const settled = () => act(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));

/** A table's row that opens the drawer (drawn only while it is open, as Rows.tsx draws it) on table `spec`. */
function setup(spec: KindSpec = HANGOUTS, person?: PersonLink | null) {
  const onClose = vi.fn();
  function Page() {
    const [open, setOpen] = useState<string | null>(null);
    return (
      <main>
        <button type="button" onClick={() => setOpen("7")}>
          The row
        </button>
        {open !== null && <RowDrawer spec={spec} id={open} onClose={() => (onClose(), setOpen(null))} onNarrow={() => {}} person={person} onView={() => {}} canView={() => false} />}
      </main>
    );
  }
  render(<Page />);
  return { user: userEvent.setup(), onClose };
}

const drawer = () => screen.queryByRole("dialog", { name: "Hangout" });
const focused = () => document.activeElement;
const loaded = () => screen.findByText("The park");

test("Enter on the row opens the drawer with the focus in it, and Escape closes it with the focus back on the row", async () => {
  screenOf(1280);
  const { user, onClose } = setup();
  await user.tab();
  await user.keyboard("{Enter}");
  await loaded();
  await settled();
  expect(drawer()!.contains(focused())).toBe(true);
  expect(drawer()!.getAttribute("data-part")).toBe("drawer");
  expect(drawer()!.getAttribute("data-side")).toBe("right");
  await user.keyboard("{Escape}");
  expect(onClose).toHaveBeenCalledOnce();
  expect(drawer()).toBeNull();
  await settled();
  expect(focused()).toBe(screen.getByRole("button", { name: "The row" }));
});

test("its ✕ closes it", async () => {
  screenOf(1280);
  const { user, onClose } = setup();
  await user.click(screen.getByRole("button", { name: "The row" }));
  await loaded();
  await user.click(within(drawer()!).getByRole("button", { name: "Close" }));
  expect(onClose).toHaveBeenCalledOnce();
});

test("on a desk each editable value is wrapped for editing, the note a field of its own, with Delete and each edit's Undo", async () => {
  screenOf(1280);
  const { user } = setup();
  await user.click(screen.getByRole("button", { name: "The row" }));
  await loaded();
  const sheet = drawer()!;
  expect([...sheet.querySelectorAll("[data-editable]")].map((value) => `${value.getAttribute("data-editable")}: ${value.textContent}`)).toEqual(["when: 7 Mar 2026", "where: The park", "note: Has a note"]);
  expect(within(sheet).getByRole("button", { name: "Delete this hangout" })).toBeTruthy();
  expect(sheet.querySelectorAll(".drawer__record .drawer__undo")).toHaveLength(1);
});

test("on a desk, what Delete did is said with its Undo", async () => {
  screenOf(1280);
  vi.mocked(postDelete).mockResolvedValue({ edit: 13, id: "7", state: null, gone: true });
  const { user } = setup();
  await user.click(screen.getByRole("button", { name: "The row" }));
  await loaded();
  await user.click(screen.getByRole("button", { name: "Delete this hangout" }));
  await user.click(screen.getByRole("button", { name: "Delete" }));
  const said = await screen.findByRole("status");
  expect(said.textContent).toBe("✓ Hangout deletedUndo");
  expect(within(said).getByRole("button", { name: "Undo" })).toBeTruthy();
});

test("on a desk, a table whose delete erases asks so, says it erased, and offers no Undo after; its record says the delete is final", async () => {
  screenOf(1280);
  vi.mocked(postDelete).mockResolvedValue({ edit: 13, id: "7", state: null, gone: true });
  vi.mocked(fetchEdits).mockResolvedValue({ edits: [{ ...RECORD[0]!, id: 11, action: "add", label: "hangout", before: null, after: "The park", final: "erased for good" }, ...RECORD] });
  const { user } = setup({ ...HANGOUTS, own: { ...HANGOUTS.own!, erases: true } });
  await user.click(screen.getByRole("button", { name: "The row" }));
  await loaded();
  const sheet = drawer()!;
  // The record's final edit says so in place of its Undo; the other keeps its Undo.
  expect(sheet.querySelector(".drawer__record")!.textContent).toContain("erased for good");
  expect(sheet.querySelectorAll(".drawer__record .drawer__undo")).toHaveLength(1);
  await user.click(screen.getByRole("button", { name: "Delete this hangout" }));
  expect(sheet.querySelector(".drawer__delete")!.textContent).toContain("Delete this hangout for good? Its words and edits are erased, and nothing brings them back.");
  await user.click(screen.getByRole("button", { name: "Delete" }));
  const said = await screen.findByRole("status");
  expect(said.textContent).toBe("✓ Hangout erased");
  expect(within(said).queryByRole("button", { name: "Undo" })).toBeNull();
});

test.each([390, 700])("on a phone (%i px wide) it only reads: every value as the table draws it, the note too, and no Delete and no Undo", async (width) => {
  screenOf(width);
  const { user } = setup();
  await user.click(screen.getByRole("button", { name: "The row" }));
  await loaded();
  const sheet = drawer()!;
  expect(sheet.getAttribute("data-side")).toBe(width <= 560 ? "bottom" : "right");
  expect(sheet.querySelectorAll("[data-editable]")).toHaveLength(0);
  const fields = [...sheet.querySelectorAll(".drawer__field")].map((field) => `${field.querySelector("dt")!.textContent}: ${field.querySelector("dd")!.textContent}`);
  // A note is said to be there, its words never: on a phone as at a desk.
  expect(fields).toEqual(["When: 7 Mar 2026", "Where: The park", "Note: Has a note"]);
  expect(within(sheet).queryByRole("button", { name: /Delete/ })).toBeNull();
  // The record of edits is read, without its Undo.
  expect(sheet.querySelector(".drawer__record")!.textContent).toContain("#12");
  expect(sheet.querySelectorAll(".drawer__undo")).toHaveLength(0);
  // Its ✕ and nothing else is a button.
  expect(within(sheet).getAllByRole("button").map((button) => button.getAttribute("aria-label") ?? button.textContent)).toEqual(["Close"]);
});

test("Escape with a field's editor open puts the value back and leaves the drawer open; the next closes it", async () => {
  screenOf(1280);
  const { user, onClose } = setup();
  await user.click(screen.getByRole("button", { name: "The row" }));
  await loaded();
  await user.click(screen.getByRole("button", { name: "The park" }));
  expect(focused()).toBe(screen.getByRole("textbox", { name: "Editing where" }));
  await user.keyboard("{Escape}");
  expect(screen.queryByRole("textbox", { name: "Editing where" })).toBeNull();
  expect(onClose).not.toHaveBeenCalled();
  expect(drawer()).not.toBeNull();
  expect(focused()).toBe(screen.getByRole("button", { name: "The park" }));
  await user.keyboard("{Escape}");
  expect(onClose).toHaveBeenCalledOnce();
  expect(drawer()).toBeNull();
});

test("Escape in a conversation opened from it goes back to the row's drawer, the focus on what opened it; the next closes the drawer", async () => {
  screenOf(1280);
  modules.loaded = [{ id: "cellar", viewer: { aspects: [], views: [], content: [{ kind: "tastings", label: "Show the tasting notes", open: ({ onClose }) => <Tasting id={1} onClose={onClose} /> }] } }];
  const TASTINGS: KindSpec = { ...HANGOUTS, kind: "tastings", label: "Tastings", noun: ["tasting", "tastings"], edits: undefined, own: undefined };
  const { user, onClose } = setup(TASTINGS);
  await user.click(screen.getByRole("button", { name: "The row" }));
  await loaded();
  await user.click(screen.getByRole("button", { name: "Show the tasting notes" }));
  const notes = await screen.findByRole("dialog", { name: "Tasting notes" });
  await settled();
  expect(focused()).toBe(within(notes).getByRole("button", { name: "Back to the row" }));
  await user.keyboard("{Escape}");
  expect(screen.queryByRole("dialog", { name: "Tasting notes" })).toBeNull();
  expect(onClose).not.toHaveBeenCalled();
  await settled();
  expect(focused()).toBe(screen.getByRole("button", { name: "Show the tasting notes" }));
  await user.keyboard("{Escape}");
  expect(onClose).toHaveBeenCalledOnce();
});

/** A made-up module's tasting notes behind a row, read once as they open, drawn in the core's frame. */
const reads = vi.fn(async (id: number) => `Tasting note ${id}`);
function Tasting({ id, onClose }: { id: number; onClose: () => void }) {
  const [note, setNote] = useState<string | null>(null);
  const { busy, error } = useContentPages(async () => setNote(await reads(id)));
  return (
    <ContentDialog title="Tasting notes" subtitle="A made-up module" busy={busy} error={error} earlier={null} later={null} firstKey={note === null ? null : id} onClose={onClose}>
      {note && <p data-focus>{note}</p>}
    </ContentDialog>
  );
}

/** A table that edits nothing, of kind `kind`, its rows called `noun`. */
const readOnly = (kind: string, noun: string): KindSpec => ({ ...HANGOUTS, kind, label: kind, noun: [noun, `${noun}s`], edits: undefined, own: undefined });

/** What is offered to be read of the row: the button's words, or none. */
const offered = () => drawer()?.querySelector(".drawer__read-button")?.textContent ?? null;

test("a module's content for a table of its own is offered in its words, drawn in the core's frame, and closed back to the row", async () => {
  screenOf(1280);
  vi.mocked(fetchRow).mockResolvedValue({ ...DETAIL, content: 12 });
  modules.loaded = [{ id: "cellar", viewer: { aspects: [], views: [], content: [{ kind: "tastings", label: "Show the tasting notes", open: ({ id, onClose }) => <Tasting id={id} onClose={onClose} /> }] } }];
  const { user, onClose } = setup(readOnly("tastings", "hangout"));
  await user.click(screen.getByRole("button", { name: "The row" }));
  await loaded();
  expect(offered()).toBe("Show the tasting notes");
  await user.click(screen.getByRole("button", { name: "Show the tasting notes" }));
  const dialog = await screen.findByRole("dialog", { name: "Tasting notes" });
  expect(await within(dialog).findByText("Tasting note 12")).toBeTruthy();
  expect(reads).toHaveBeenCalledOnce();
  await user.click(within(dialog).getByRole("button", { name: "Back to the row" }));
  expect(screen.queryByRole("dialog", { name: "Tasting notes" })).toBeNull();
  expect(drawer()).not.toBeNull();
  expect(onClose).not.toHaveBeenCalled();
  // Opened again, it reads again: one read a press.
  await user.click(screen.getByRole("button", { name: "Show the tasting notes" }));
  expect(await screen.findByText("Tasting note 12")).toBeTruthy();
  expect(reads).toHaveBeenCalledTimes(2);
});

test("a table nobody draws content for offers nothing to read", async () => {
  screenOf(1280);
  modules.loaded = [{ id: "cellar", viewer: { aspects: [], views: [], content: [{ kind: "tastings", label: "Show the tasting notes", open: () => null }] } }];
  const { user } = setup(readOnly("calls", "hangout"));
  await user.click(screen.getByRole("button", { name: "The row" }));
  await loaded();
  expect(offered()).toBeNull();
  expect(drawer()!.querySelector(".drawer__read")).toBeNull();
});

test("a row whose owner says where its text is read is read as text, even on a table whose owner draws content", async () => {
  screenOf(1280);
  vi.mocked(fetchRow).mockResolvedValue({ ...DETAIL, read: { label: "Read the note", url: "/life-archive/api/made-up/7/text" } });
  vi.mocked(fetchText).mockResolvedValue({ title: "A note", subtitle: "7 Mar 2026", text: "Bring the rope." });
  modules.loaded = [{ id: "cellar", viewer: { aspects: [], views: [], content: [{ kind: "tastings", label: "Show the tasting notes", open: ({ id, onClose }) => <Tasting id={id} onClose={onClose} /> }] } }];
  const { user } = setup(readOnly("tastings", "hangout"));
  await user.click(screen.getByRole("button", { name: "The row" }));
  await loaded();
  expect(offered()).toBe("Read the note");
  await user.click(screen.getByRole("button", { name: "Read the note" }));
  const text = await screen.findByRole("dialog", { name: "A note" });
  expect(await within(text).findByText("Bring the rope.")).toBeTruthy();
  expect(vi.mocked(fetchText).mock.calls[0]![0]).toBe("/life-archive/api/made-up/7/text");
  expect(reads).not.toHaveBeenCalled();
});

/** A row naming two people, one of them by an id with no name, and someone unnamed. */
const WITH: KindSpec = { ...HANGOUTS, columns: [...HANGOUTS.columns, { key: "with", label: "With", kind: "people", width: 120 }], edits: undefined, own: undefined };
const NAMING: RowDetail = { ...DETAIL, row: { id: "7", cells: { ...DETAIL.row.cells, with: { ids: [1, 9], others: 1 } } }, people: { 1: "Ada Sample" } };

test("a person's name leads where the page says, in its words; where nothing says, it is plain words", async () => {
  screenOf(1280);
  vi.mocked(fetchRow).mockResolvedValue(NAMING);
  const open = vi.fn();
  const { user } = setup(WITH, { open, title: (name) => `${name}, in a made-up place` });
  await user.click(screen.getByRole("button", { name: "The row" }));
  await loaded();
  const ada = within(drawer()!).getByRole("button", { name: "Ada Sample" });
  expect(ada.getAttribute("title")).toBe("Ada Sample, in a made-up place");
  await user.click(ada);
  expect(open).toHaveBeenCalledWith(1);
});

test("with no word of where its people lead (null), a row's names are plain words, nothing to press", async () => {
  screenOf(1280);
  vi.mocked(fetchRow).mockResolvedValue(NAMING);
  const { user } = setup(WITH, null);
  await user.click(screen.getByRole("button", { name: "The row" }));
  await loaded();
  const field = [...drawer()!.querySelectorAll(".drawer__field")].find((f) => f.querySelector("dt")!.textContent === "With")!;
  expect(field.querySelector("dd")!.textContent).toBe("Ada Sample, Person 9, +1 more");
  expect(within(field as HTMLElement).queryAllByRole("button")).toEqual([]);
});
