// @vitest-environment jsdom
// The field editors' wiring (FieldEditor.tsx, FieldInputs.tsx, FieldPickers.tsx), with the server mocked: each kind of
// field opens its editor from its pen (Enter, Space, or a press on the value), saves by Enter and by leaving, puts the
// value back by Escape (twice where a list is open, neither Escape reaching the place around it), says it is saving and
// why it was not saved, and gives the focus back to the pen; a locked field says why; the people picker asks for people
// as it is typed in and leaves out those on already; the tags picker offers a new one last.

import "./ui/testing/setup.ts";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { useEffect, type ReactNode } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { fetchEditState, fetchNote, fetchOptions } from "./api.ts";
import { CellEditor } from "./CellEdit.tsx";
import { EditorsContext, useEditors } from "./editing.ts";
import { EditableField } from "./FieldEditor.tsx";
import type { EditField, EditValue, FieldState } from "./editWire.ts";

vi.mock("./api.ts", () => ({ fetchOptions: vi.fn(), fetchNote: vi.fn(), fetchEditState: vi.fn() }));

const PEOPLE = [
  { value: 3, label: "Cleo Example" },
  { value: 4, label: "Dev Testington" },
  { value: 5, label: "Dara Sample" },
];
const TAGS = ["climbing", "dinner", "work"];

beforeEach(() => {
  vi.mocked(fetchOptions).mockImplementation(async (_kind, field, q) => {
    const needle = q.trim().toLowerCase();
    if (field === "with") return { options: PEOPLE.filter((person) => person.label.toLowerCase().includes(needle)) };
    if (field === "location") return { options: ["Hill Park", "Home"].filter((place) => place.toLowerCase().includes(needle)).map((place) => ({ value: place, label: place })) };
    return { options: TAGS.filter((tag) => tag.includes(needle)).map((tag) => ({ value: tag, label: tag })) };
  });
  vi.mocked(fetchNote).mockResolvedValue({ note: "Brought the kite" } as Awaited<ReturnType<typeof fetchNote>>);
});
afterEach(() => vi.clearAllMocks());

const WHERE: EditField = { key: "location", label: "Location", input: "text" };
const PLACE: EditField = { ...WHERE, suggests: true };
const ABOUT: EditField = { key: "about", label: "About", input: "text", long: true };
const LENGTH: EditField = { key: "length", label: "Length", input: "minutes", min: 1, max: 600 };
const HOURS: EditField = { key: "hours", label: "Hours", input: "hours", min: 0.01, max: 24 };
const DISTANCE: EditField = { key: "distance", label: "Distance", input: "number", unit: "km", min: 0, clearable: true };
const ANSWERED: EditField = {
  key: "answered",
  label: "Answered",
  input: "choice",
  choices: [
    { value: "answered", label: "Yes" },
    { value: "missed", label: "No" },
    { value: "unknown", label: "Not known" },
  ],
};
const WITH: EditField = { key: "with", label: "With", input: "people" };
const TAGGED: EditField = { key: "tags", label: "Tags", input: "tags", suggests: true };
const NOTE: EditField = { key: "note", label: "Note", input: "note" };
const WHEN: EditField = { key: "at", label: "When", input: "datetime" };
const ENDED: EditField = { key: "ends", label: "Ended", input: "datetime", clearable: true };

type Saving = "saves" | "waits" | "fails";

/**
 * A field's value as the drawer holds it, inside a place that holds its Escape for an open editor (editing.ts), with
 * what each Escape that reached the document found: "held" (an editor was open) or "closed" (the place would close).
 */
function setup(field: EditField, state: FieldState, { saving = "saves" as Saving, value }: { saving?: Saving; value?: ReactNode } = {}) {
  const heard: string[] = [];
  let settle: { resolve: () => void; reject: (error: Error) => void } | null = null;
  const onSave = vi.fn<(value: EditValue) => Promise<void>>(() =>
    saving === "saves" ? Promise.resolve() : saving === "fails" ? Promise.reject(new Error("the hours are 24 at most")) : new Promise<void>((resolve, reject) => (settle = { resolve, reject })),
  );
  function Place() {
    const editors = useEditors();
    useEffect(() => {
      const listen = (event: KeyboardEvent) => event.key === "Escape" && heard.push(editors.held() ? "held" : "closed");
      document.addEventListener("keydown", listen);
      return () => document.removeEventListener("keydown", listen);
    }, []);
    return (
      <EditorsContext value={editors.report}>
        <div>
          <EditableField kind="hangouts" rowId="7" field={field} state={state} people={{ 3: "Cleo Example" }} onSave={onSave}>
            {value ?? <span>{String(state.value)}</span>}
          </EditableField>
        </div>
        <button type="button">Elsewhere</button>
      </EditorsContext>
    );
  }
  const view = render(<Place />);
  return { user: userEvent.setup(), onSave, heard, container: view.container, settle: () => settle! };
}

/** Waits for what lands a frame or two later (a list opening as it is drawn, one closing). */
const frames = () => act(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));

const pen = (label: string) => screen.getByRole("button", { name: new RegExp(`^Edit ${label}`) });
const focused = () => document.activeElement;
const open = () => document.querySelector(".edit--open");
/** Puts the focus on the pen and presses `key` on it. */
async function openBy(user: ReturnType<typeof userEvent.setup>, label: string, key = "{Enter}") {
  act(() => pen(label).focus());
  await user.keyboard(key);
  await frames();
}

test("the pen is a real button, named as its title says, and the value is no control itself", () => {
  setup(HOURS, { value: 2, original: 1.5 });
  const button = pen("hours");
  expect(button.tagName).toBe("BUTTON");
  expect(button.getAttribute("type")).toBe("button");
  expect(button.getAttribute("aria-label")).toBe("Edit hours (edited: it was 1.5 h)");
  expect(button.title).toBe("Edit hours (edited: it was 1.5 h)");
  expect(button.getAttribute("data-part")).toBe("edit-open");
  expect(button.textContent).toBe("✎");
  const value = button.closest('[data-part="edit"]')!;
  expect(value.hasAttribute("role")).toBe(false);
  expect(value.hasAttribute("tabindex")).toBe(false);
  expect(value.querySelector(".edit__mark")?.getAttribute("data-was")).toBe("Was 1.5 h");
});

test("a value never edited is named for its field alone", () => {
  setup(WHERE, { value: "Home" });
  expect(pen("location").getAttribute("aria-label")).toBe("Edit location");
});

test.each(["{Enter}", " "])("%s on the pen opens the editor, the focus in it", async (key) => {
  const { user } = setup(WHERE, { value: "Home" });
  await openBy(user, "location", key);
  expect(open()).not.toBeNull();
  expect(focused()).toBe(screen.getByRole("textbox", { name: "Location" }));
});

test("a press on the value's text opens it; a press on a person's chip in it does what the chip does, and opens nothing", async () => {
  const narrow = vi.fn();
  const chip = (
    <button type="button" className="chip chip--person" onClick={narrow}>
      Cleo Example
    </button>
  );
  const { user, container } = setup(WITH, { value: [3] }, { value: <span>{chip} and others</span> });
  await user.click(screen.getByRole("button", { name: "Cleo Example" }));
  expect(narrow).toHaveBeenCalledTimes(1);
  expect(open()).toBeNull();
  const violations = async () => (await axe.run(container, { rules: { "color-contrast": { enabled: false } } })).violations.map((v) => v.id);
  expect(await violations()).toEqual([]);
  await user.click(screen.getByText("and others"));
  expect(open()).not.toBeNull();
  expect(narrow).toHaveBeenCalledTimes(1);
  expect(await violations()).toEqual([]);
});

interface Case {
  name: string;
  field: EditField;
  value: EditValue;
  /** The editor's field, by its role and name. */
  find: () => HTMLElement;
  /** Changes what the editor holds. */
  change: (user: ReturnType<typeof userEvent.setup>) => Promise<void>;
  saved: EditValue;
}

const textbox = (name: string) => () => screen.getByRole("textbox", { name });
const combobox = (name: string) => () => screen.getByRole("combobox", { name });
const retype = (find: () => HTMLElement, text: string) => async (user: ReturnType<typeof userEvent.setup>) => {
  await user.clear(find());
  if (text !== "") await user.keyboard(text);
};
/** Puts the caret at the end of a textarea (focused, it stands at the start). */
const toEnd = (area: HTMLTextAreaElement) => act(() => area.setSelectionRange(area.value.length, area.value.length));

const CASES: Case[] = [
  { name: "a text", field: WHERE, value: "Home", find: textbox("Location"), change: retype(textbox("Location"), "Hill Park"), saved: "Hill Park" },
  { name: "a long text", field: ABOUT, value: "Met at the lake", find: textbox("About"), change: retype(textbox("About"), "Met by the lake"), saved: "Met by the lake" },
  { name: "minutes", field: LENGTH, value: 30, find: textbox("Length"), change: retype(textbox("Length"), "45"), saved: 45 },
  { name: "hours, as typed, off the quarters", field: HOURS, value: 2, find: textbox("Hours"), change: retype(textbox("Hours"), "1.3"), saved: 1.3 },
  { name: "a number emptied", field: DISTANCE, value: 5, find: textbox("Distance"), change: retype(textbox("Distance"), ""), saved: null },
  { name: "a text with suggestions", field: PLACE, value: "Home", find: combobox("Location"), change: retype(combobox("Location"), "Beach"), saved: "Beach" },
];

test.each(CASES)("$name: Enter saves what it holds, says Saving…, and gives the focus back to the pen", async ({ field, value, find, change, saved }) => {
  const { user, onSave, settle } = setup(field, { value }, { saving: "waits" });
  await openBy(user, field.label.toLowerCase());
  expect(focused()).toBe(find());
  await change(user);
  await user.keyboard("{Enter}");
  expect(onSave).toHaveBeenCalledExactlyOnceWith(saved);
  expect(screen.getByText("Saving…")).toBeTruthy();
  await act(async () => settle().resolve());
  expect(open()).toBeNull();
  expect(focused()).toBe(pen(field.label.toLowerCase()));
});

test.each(CASES)("$name: leaving it saves, and the focus stays where it went", async ({ field, value, change, saved }) => {
  const { user, onSave } = setup(field, { value });
  await openBy(user, field.label.toLowerCase());
  await change(user);
  await user.click(screen.getByRole("button", { name: "Elsewhere" }));
  expect(onSave).toHaveBeenCalledExactlyOnceWith(saved);
  await waitFor(() => expect(open()).toBeNull());
  expect(focused()).toBe(screen.getByRole("button", { name: "Elsewhere" }));
});

test.each(CASES)("$name: Escape puts it back, goes no further, and gives the focus back to the pen", async ({ field, value, change }) => {
  const { user, onSave, heard } = setup(field, { value });
  await openBy(user, field.label.toLowerCase());
  await change(user);
  await user.keyboard("{Escape}");
  expect(open()).toBeNull();
  expect(onSave).not.toHaveBeenCalled();
  expect(heard).toEqual([]);
  expect(focused()).toBe(pen(field.label.toLowerCase()));
  expect(screen.getByText(String(value))).toBeTruthy();
});

test("a save that fails says why, keeps the editor open, and saves again on Enter", async () => {
  const { user, onSave } = setup(HOURS, { value: 2 }, { saving: "fails" });
  await openBy(user, "hours");
  await user.clear(screen.getByRole("textbox", { name: "Hours" }));
  await user.keyboard("99{Enter}");
  expect(onSave).toHaveBeenCalledExactlyOnceWith(99);
  expect(await screen.findByRole("alert")).toHaveProperty("textContent", "Not saved: the hours are 24 at most");
  expect(screen.queryByText("Saving…")).toBeNull();
  expect(open()).not.toBeNull();
  await user.keyboard("{Enter}");
  expect(onSave).toHaveBeenCalledTimes(2);
});

test("a long text and a note take Shift+Enter as a new line", async () => {
  const { user, onSave } = setup(ABOUT, { value: "Met" });
  await openBy(user, "about");
  await toEnd(screen.getByRole("textbox", { name: "About" }) as HTMLTextAreaElement);
  await user.keyboard("{Shift>}{Enter}{/Shift}by the lake{Enter}");
  expect(onSave).toHaveBeenCalledExactlyOnceWith("Met\nby the lake");
});

test("a note's words are read as its editor opens; Enter saves them, Escape puts them back", async () => {
  const { user, onSave } = setup(NOTE, { value: null, has: true }, { value: <span>unused</span> });
  expect(screen.getByText("Has a note")).toBeTruthy();
  await openBy(user, "note");
  const area = await screen.findByRole("textbox", { name: "Note" });
  expect(fetchNote).toHaveBeenCalledExactlyOnceWith("hangouts", "7", "note");
  expect(area).toHaveProperty("value", "Brought the kite");
  await waitFor(() => expect(focused()).toBe(area));
  await toEnd(area as HTMLTextAreaElement);
  await user.keyboard("{Shift>}{Enter}{/Shift}and the flask{Enter}");
  expect(onSave).toHaveBeenCalledExactlyOnceWith("Brought the kite\nand the flask");
});

test("a date and time that can be emptied: clearing its date and time saves none, a date alone is no whole value", async () => {
  const { user, onSave } = setup(ENDED, { value: "2026-10-04T21:00" });
  await openBy(user, "ended");
  fireEvent.change(screen.getByLabelText("Ended: time"), { target: { value: "" } });
  await user.keyboard("{Enter}");
  expect(onSave).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText("Ended: date"), { target: { value: "" } });
  await user.keyboard("{Enter}");
  expect(onSave).toHaveBeenCalledExactlyOnceWith(null);
});

test("a date and time: Enter saves the whole of it, leaving with no date puts it back, Escape puts it back", async () => {
  const { user, onSave } = setup(WHEN, { value: "2026-10-04T19:30" });
  await openBy(user, "when");
  const day = screen.getByLabelText("When: date") as HTMLInputElement;
  expect(focused()).toBe(day);
  expect(day.value).toBe("2026-10-04");
  expect((screen.getByLabelText("When: time") as HTMLInputElement).value).toBe("19:30");
  fireEvent.change(day, { target: { value: "2026-10-05" } });
  await user.keyboard("{Enter}");
  expect(onSave).toHaveBeenCalledExactlyOnceWith("2026-10-05T19:30");
  await waitFor(() => expect(open()).toBeNull());

  await openBy(user, "when");
  fireEvent.change(screen.getByLabelText("When: date"), { target: { value: "" } });
  await user.keyboard("{Enter}");
  expect(onSave).toHaveBeenCalledTimes(1);
  await user.click(screen.getByRole("button", { name: "Elsewhere" }));
  expect(onSave).toHaveBeenCalledTimes(1);
  expect(open()).toBeNull();

  await openBy(user, "when");
  await user.keyboard("{Escape}");
  expect(open()).toBeNull();
  expect(focused()).toBe(pen("when"));
});

test("a choice: its list opens at once on what is chosen; a pick saves it, and the focus comes back to the pen", async () => {
  const { user, onSave } = setup(ANSWERED, { value: "missed" });
  await openBy(user, "answered");
  expect(screen.getByRole("listbox", { name: "Answered" })).toBeTruthy();
  expect(focused()?.textContent).toBe("No");
  await user.keyboard("{ArrowDown}{Enter}");
  expect(onSave).toHaveBeenCalledExactlyOnceWith("unknown");
  await waitFor(() => expect(open()).toBeNull());
  expect(focused()).toBe(pen("answered"));
});

test("a choice: Escape closes its list and puts the value back in one, and the place holds it", async () => {
  const { user, onSave, heard } = setup(ANSWERED, { value: "missed" });
  await openBy(user, "answered", " ");
  await user.keyboard("{ArrowDown}{Escape}");
  expect(open()).toBeNull();
  expect(onSave).not.toHaveBeenCalled();
  expect(heard).toEqual(["held"]);
  await frames();
  expect(focused()).toBe(pen("answered"));
});

test("a choice not yet made says Not yet, and picking that changes nothing", async () => {
  const { user, onSave } = setup(ANSWERED, { value: null }, { value: <span>—</span> });
  await openBy(user, "answered");
  expect(focused()?.textContent).toBe("Not yet");
  await user.keyboard("{Enter}");
  expect(onSave).not.toHaveBeenCalled();
  await waitFor(() => expect(open()).toBeNull());
});

test("a choice: picking the value it has saves nothing and closes the editor", async () => {
  const { user, onSave } = setup(ANSWERED, { value: "missed" });
  await openBy(user, "answered");
  expect(focused()?.textContent).toBe("No");
  await user.keyboard("{Enter}");
  await waitFor(() => expect(open()).toBeNull());
  expect(onSave).not.toHaveBeenCalled();
});

test("a choice whose value no choice names offers it as it is", async () => {
  const { user } = setup(ANSWERED, { value: "voicemail" });
  await openBy(user, "answered");
  expect([...document.querySelectorAll('[data-part="choice-option"]')].map((option) => option.textContent)).toEqual(["voicemail", "Yes", "No", "Not known"]);
});

const chips = () => [...document.querySelectorAll('[data-part="chips"] > [data-part^="chip"]:not([data-part="chips-input"])')].map((chip) => chip.firstChild?.textContent);
const offered = () => [...document.querySelectorAll('[data-part="chips-option"]')].map((option) => option.textContent);

test("people: typing asks for people by name, leaves out those on, and the arrows and Enter put one on; Enter again saves", async () => {
  const { user, onSave } = setup(WITH, { value: [3] }, { value: <span>Cleo Example</span> });
  await openBy(user, "with");
  const box = screen.getByRole("combobox", { name: "With: add someone" });
  expect(focused()).toBe(box);
  expect(chips()).toEqual(["Cleo Example"]);
  expect(document.querySelector('[data-part="chip-person"]')).not.toBeNull();
  await user.keyboard("d");
  await waitFor(() => expect(offered()).toEqual(["Dev Testington", "Dara Sample"]));
  expect(fetchOptions).toHaveBeenLastCalledWith("hangouts", "with", "d", expect.any(AbortSignal));
  await user.keyboard("e");
  await waitFor(() => expect(offered()).toEqual(["Dev Testington"]));
  await user.clear(box);
  await user.keyboard("a");
  // Cleo Example is on already: left out.
  await waitFor(() => expect(offered()).toEqual(["Dara Sample"]));
  await user.clear(box);
  await user.keyboard("d");
  await waitFor(() => expect(offered()).toEqual(["Dev Testington", "Dara Sample"]));
  await user.keyboard("{ArrowDown}{Enter}");
  expect(chips()).toEqual(["Cleo Example", "Dara Sample"]);
  expect(onSave).not.toHaveBeenCalled();
  await user.keyboard("{Enter}");
  expect(onSave).toHaveBeenCalledExactlyOnceWith([3, 5]);
});

test("people: Escape with the list open closes the list alone; a second puts them back; the place holds both", async () => {
  const { user, onSave, heard } = setup(WITH, { value: [3] }, { value: <span>Cleo Example</span> });
  await openBy(user, "with");
  await user.keyboard("d");
  await waitFor(() => expect(offered()).toHaveLength(2));
  await user.keyboard("{Escape}");
  expect(open()).not.toBeNull();
  expect(screen.queryByRole("listbox")).toBeNull();
  expect(heard).toEqual(["held"]);
  await frames();
  await user.keyboard("{Escape}");
  expect(open()).toBeNull();
  expect(onSave).not.toHaveBeenCalled();
  // The second Escape was the editor's alone: it went no further.
  expect(heard).toEqual(["held"]);
  expect(focused()).toBe(pen("with"));
});

test("people: a chip's ✕ takes them off, and leaving saves", async () => {
  const { user, onSave } = setup(WITH, { value: [3] }, { value: <span>Cleo Example</span> });
  await openBy(user, "with");
  await user.click(screen.getByRole("button", { name: "Take Cleo Example off" }));
  expect(chips()).toEqual([]);
  await user.click(screen.getByRole("button", { name: "Elsewhere" }));
  expect(onSave).toHaveBeenCalledExactlyOnceWith([]);
});

test("tags: the first offered with nothing typed, then the matches and what is typed as a new one, last", async () => {
  const { user, onSave } = setup(TAGGED, { value: ["work"] }, { value: <span>work</span> });
  await openBy(user, "tags");
  const box = screen.getByRole("combobox", { name: "Tags: add one" });
  expect(focused()).toBe(box);
  await waitFor(() => expect(offered()).toEqual(["climbing", "dinner"]));
  await user.keyboard("in");
  await waitFor(() => expect(offered()).toEqual(["climbing", "dinner", "New: “in”"]));
  await user.keyboard("{End}{ArrowUp}{Enter}");
  expect(chips()).toEqual(["work", "in"]);
  await user.keyboard("din{Enter}");
  await waitFor(() => expect(chips()).toEqual(["work", "in", "dinner"]));
  await user.keyboard("{Backspace}");
  expect(chips()).toEqual(["work", "in"]);
  await user.keyboard("{Enter}");
  expect(onSave).toHaveBeenCalledExactlyOnceWith(["work", "in"]);
});

test.each(["a press elsewhere", "Tab"])("tags: what is typed goes on as the focus leaves by %s, and is saved with them", async (way) => {
  const { user, onSave } = setup(TAGGED, { value: ["work"] }, { value: <span>work</span> });
  await openBy(user, "tags");
  await user.keyboard("late night");
  await waitFor(() => expect(offered()).toEqual(["New: “late night”"]));
  if (way === "Tab") await user.tab();
  else await user.click(screen.getByRole("button", { name: "Elsewhere" }));
  expect(onSave).toHaveBeenCalledExactlyOnceWith(["work", "late night"]);
});

test("a text with suggestions: Escape with them open closes them alone; Enter fills in the highlighted one; Enter again saves", async () => {
  const { user, onSave, heard } = setup(PLACE, { value: "" }, { value: <span>—</span> });
  await openBy(user, "location");
  await user.keyboard("h");
  await waitFor(() => expect(screen.getAllByRole("option").map((option) => option.textContent)).toEqual(["Hill Park", "Home"]));
  await user.keyboard("{Escape}");
  expect(open()).not.toBeNull();
  expect(heard).toEqual(["held"]);
  await frames();
  await user.keyboard("o");
  await waitFor(() => expect(screen.getAllByRole("option").map((option) => option.textContent)).toEqual(["Home"]));
  await user.keyboard("{ArrowDown}{Enter}");
  expect(onSave).not.toHaveBeenCalled();
  expect(screen.getByRole("combobox", { name: "Location" })).toHaveProperty("value", "Home");
  await user.keyboard("{Enter}");
  expect(onSave).toHaveBeenCalledExactlyOnceWith("Home");
});

test("a locked field is no control: hovering says why, and a press says it under it", async () => {
  const { user } = setup(WHEN, { value: "2026-10-04T19:30", locked: "an imported call's time is its source's" }, { value: <span>4 Oct 19:30</span> });
  expect(screen.queryByRole("button", { name: /^Edit/ })).toBeNull();
  const locked = document.querySelector(".edit__locked")!;
  expect(locked.getAttribute("title")).toBe("Not editable: an imported call's time is its source's");
  await user.click(screen.getByText("4 Oct 19:30"));
  expect(screen.getAllByText("Not editable: an imported call's time is its source's")).toHaveLength(1);
});

test("a field no table edits is drawn as it is, with no pen", () => {
  render(
    <EditableField kind="hangouts" rowId="7" field={WHERE} state={undefined} people={{}} onSave={vi.fn()}>
      <span>Home</span>
    </EditableField>,
  );
  expect(screen.queryByRole("button")).toBeNull();
  expect(screen.getByText("Home")).toBeTruthy();
});

test("an open editor tells the place it is in, so an Escape that cancels it is held, and once closed the place's own", async () => {
  const { user, heard } = setup(TAGGED, { value: [] }, { value: <span>—</span> });
  await openBy(user, "tags");
  // The list of what is offered opened with the focus: its Escape reaches the place, which holds it.
  await waitFor(() => expect(offered().length).toBeGreaterThan(0));
  await user.keyboard("{Escape}");
  await frames();
  await user.keyboard("{Escape}");
  expect(open()).toBeNull();
  await user.keyboard("{Escape}");
  expect(heard).toEqual(["held", "closed"]);
});

test("a grid cell's editor: Escape on an open list closes the list alone, a second puts the value back; other keys stop at the cell", async () => {
  vi.mocked(fetchEditState).mockResolvedValue({ fields: { with: { value: [3] } }, people: { 3: "Cleo Example" } });
  const onDone = vi.fn();
  const onRow = vi.fn();
  render(
    <div onKeyDown={onRow}>
      <CellEditor kind="hangouts" rowId="7" field={WITH} onSave={vi.fn()} onDone={onDone} />
    </div>,
  );
  const user = userEvent.setup();
  const box = await screen.findByRole("combobox", { name: "With: add someone" });
  await waitFor(() => expect(document.activeElement).toBe(box));
  await user.keyboard("d");
  await waitFor(() => expect(offered()).toHaveLength(2));
  expect(onRow).not.toHaveBeenCalled();
  await user.keyboard("{Escape}");
  expect(screen.queryByRole("listbox")).toBeNull();
  expect(onDone).not.toHaveBeenCalled();
  await frames();
  await user.keyboard("{Escape}");
  expect(onDone).toHaveBeenCalledTimes(1);
  // The list's Escape went on (the library closes it on the document); the editor's own stopped in it.
  expect(onRow.mock.calls.map(([event]) => event.key)).toEqual(["Escape"]);
});

test("a grid cell that cannot be edited says why, and Escape closes it", async () => {
  vi.mocked(fetchEditState).mockResolvedValue({ fields: { with: { value: [3], locked: "it is the call's own" } }, people: {} });
  const onDone = vi.fn();
  render(<CellEditor kind="hangouts" rowId="7" field={WITH} onSave={vi.fn()} onDone={onDone} />);
  expect(await screen.findByRole("alert")).toHaveProperty("textContent", "Not editable: it is the call's own");
  const user = userEvent.setup();
  await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Close" })));
  await user.keyboard("{Escape}");
  expect(onDone).toHaveBeenCalledTimes(1);
});

test("axe finds nothing wrong with a value, nor with each editor open", async () => {
  for (const [field, value] of [
    [WITH, [3]],
    [TAGGED, ["work"]],
    [ANSWERED, "missed"],
    [HOURS, 2],
    [PLACE, "Home"],
  ] as const) {
    const { user, container, onSave } = setup(field, { value: value as EditValue });
    const check = async () => (await axe.run(container, { rules: { "color-contrast": { enabled: false } } })).violations.map((v) => `${field.key} ${v.id}: ${v.nodes.map((n) => n.html).join(" | ")}`);
    expect(await check()).toEqual([]);
    await openBy(user, field.label.toLowerCase());
    expect(open()).not.toBeNull();
    expect(await check()).toEqual([]);
    expect(onSave).not.toHaveBeenCalled();
    cleanup();
  }
});
