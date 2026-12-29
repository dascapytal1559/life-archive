// @vitest-environment jsdom
// The seam's chips picker: what it is called, its chips and their ✕, how what is typed asks for options, how the arrows,
// Enter, Escape and Backspace act, the new one it offers, what goes on when the focus leaves, and that a closed list
// holds no options.

import "./testing/setup.ts";
import "./testing/strict.ts";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { useState } from "react";
import { expect, onTestFinished, test, vi } from "vitest";
import { ChipsPicker, type ChipOption } from "./chips.tsx";

const PEOPLE: ChipOption[] = [
  { value: "1", label: "Ada Sample" },
  { value: "2", label: "Bruno Placeholder" },
  { value: "3", label: "Cleo Example" },
  { value: "4", label: "Adele" },
];

interface Setup {
  chosen?: ChipOption[];
  /** Offers what is typed as a new one (a tags picker). */
  create?: boolean;
  /** What is offered while nothing is typed. */
  idle?: ChipOption[];
  focus?: boolean;
  /** What becomes of words typed and not chosen as the focus leaves. */
  leaving?: "add" | "drop";
}

/** A chips picker as a page holds one: the chosen ones its own, the options found from what is typed, leaving out those chosen. */
function setup({ chosen: first = [], create, idle = [], focus = true, leaving }: Setup = {}) {
  const onChange = vi.fn<(chosen: ChipOption[]) => void>();
  const onQuery = vi.fn<(text: string) => void>();
  const onEnter = vi.fn<() => void>();
  const onEscape = vi.fn<() => void>();
  function Page() {
    const [chosen, setChosen] = useState(first);
    const [query, setQuery] = useState("");
    const found = query.trim() === "" ? idle : PEOPLE.filter((person) => person.label.toLowerCase().includes(query.trim().toLowerCase()));
    return (
      <div>
        <ChipsPicker
          label="With"
          placeholder="Add someone"
          chosen={chosen}
          options={found.filter((option) => !chosen.some((one) => one.value === option.value))}
          onQuery={(text) => (onQuery(text), setQuery(text))}
          onChange={(next) => (onChange(next), setChosen(next))}
          create={create ? (text) => `New: “${text}”` : undefined}
          leaving={leaving}
          onEnter={onEnter}
          onEscape={onEscape}
          focus={focus}
          chipPart={create ? undefined : "chip-person"}
        />
        <button type="button">Elsewhere</button>
      </div>
    );
  }
  const view = render(<Page />);
  return { user: userEvent.setup(), onChange, onQuery, onEnter, onEscape, container: view.container };
}

/** Waits two frames, for a list closing to finish before the next key. */
const left = () => act(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));

const box = () => screen.getByRole("combobox", { name: "With: add someone" }) as HTMLInputElement;
const list = () => screen.queryByRole("listbox");
const options = () => [...document.querySelectorAll('[data-part="chips-option"]')].map((option) => option.textContent);
const highlighted = () => document.querySelector('[data-part="chips-option"][data-highlighted]')?.textContent;
const chips = () => [...document.querySelectorAll('[data-part="chips"] > :not([data-part="chips-input"])')].map((chip) => chip.firstChild?.textContent);

test("the box is named by what is picked and its words, takes the focus, and the list by the box", async () => {
  const { user } = setup({ chosen: [PEOPLE[1]] });
  expect(document.activeElement).toBe(box());
  expect(box().placeholder).toBe("Add someone");
  await user.keyboard("ad");
  expect(screen.getByRole("listbox", { name: "With: add someone" })).toBe(list());
  // The parts, by their names, for the skin.
  expect(box().getAttribute("data-part")).toBe("chips-input");
  expect(box().closest('[data-part="chips"]')).not.toBeNull();
  expect(list()!.closest('[data-part="chips-list"]')?.hasAttribute("popover")).toBe(true);
  expect(document.querySelector('[data-part="chip-person"]')?.firstChild?.textContent).toBe("Bruno Placeholder");
  expect(document.querySelector('[data-part="chip-person"] [data-part="chip-off"]')).not.toBeNull();
  expect(screen.getByRole("button", { name: "Take Bruno Placeholder off" })).toBeTruthy();
});

test("it takes the focus only when asked", () => {
  setup({ focus: false });
  expect(document.activeElement).toBe(document.body);
});

test("typing asks for options, opens the list on them, and highlights the best", async () => {
  const { user, onQuery } = setup();
  expect(list()).toBeNull();
  await user.keyboard("ad");
  expect(onQuery.mock.calls.map(([text]) => text)).toEqual(["a", "ad"]);
  expect(options()).toEqual(["Ada Sample", "Adele"]);
  expect(box().getAttribute("aria-expanded")).toBe("true");
  expect(highlighted()).toBe("Ada Sample");
  // Nothing matching: no list at all, not an empty one.
  await user.keyboard("zz");
  expect(list()).toBeNull();
  expect(options()).toEqual([]);
});

test("the arrows, Home and End move the highlight, and Enter puts the highlighted one on, the box emptied", async () => {
  const { user, onChange, onEnter, onQuery } = setup({ chosen: [PEOPLE[2]] });
  await user.keyboard("a");
  expect(options()).toEqual(["Ada Sample", "Bruno Placeholder", "Adele"]);
  await user.keyboard("{ArrowDown}");
  expect(highlighted()).toBe("Bruno Placeholder");
  await user.keyboard("{ArrowDown}");
  expect(highlighted()).toBe("Adele");
  await user.keyboard("{ArrowUp}");
  expect(highlighted()).toBe("Bruno Placeholder");
  await user.keyboard("{Enter}");
  expect(onChange).toHaveBeenCalledExactlyOnceWith([PEOPLE[2], PEOPLE[1]]);
  expect(onEnter).not.toHaveBeenCalled();
  expect(box().value).toBe("");
  expect(onQuery).toHaveBeenLastCalledWith("");
  expect(chips()).toEqual(["Cleo Example", "Bruno Placeholder"]);
});

test("Enter with nothing typed, or nothing to take, is the page's", async () => {
  const { user, onChange, onEnter } = setup();
  await user.keyboard("{Enter}");
  expect(onEnter).toHaveBeenCalledTimes(1);
  await user.keyboard("zz{Enter}");
  expect(onEnter).toHaveBeenCalledTimes(2);
  expect(onChange).not.toHaveBeenCalled();
});

test("Escape closes an open list and goes no further; with the list closed it is the page's, and stops there", async () => {
  const { user, onEscape } = setup();
  const outside = vi.fn();
  document.addEventListener("keydown", outside);
  await user.keyboard("ad");
  expect(list()).not.toBeNull();
  await user.keyboard("{Escape}");
  expect(list()).toBeNull();
  expect(options()).toEqual([]);
  expect(onEscape).not.toHaveBeenCalled();
  expect(document.activeElement).toBe(box());
  await left();
  await user.keyboard("{Escape}");
  expect(onEscape).toHaveBeenCalledTimes(1);
  // The list's Escape went on to the document (the library closes it there); the page's stopped.
  expect(outside.mock.calls.filter(([event]) => (event as KeyboardEvent).key === "Escape")).toHaveLength(1);
  document.removeEventListener("keydown", outside);
});

test("Escape on an open list empties the box too, and ArrowDown opens the list again", async () => {
  const { user, onQuery } = setup({ idle: [PEOPLE[1]] });
  await user.keyboard("ad{Escape}");
  expect(box().value).toBe("");
  expect(onQuery).toHaveBeenLastCalledWith("");
  await left();
  expect(list()).toBeNull();
  await user.keyboard("{ArrowDown}");
  expect(options()).toEqual(["Bruno Placeholder"]);
});

test("a chip's ✕ takes it off, and Backspace in the empty box the last", async () => {
  const { user, onChange } = setup({ chosen: [PEOPLE[0], PEOPLE[1], PEOPLE[2]] });
  await user.click(screen.getByRole("button", { name: "Take Bruno Placeholder off" }));
  expect(onChange).toHaveBeenLastCalledWith([PEOPLE[0], PEOPLE[2]]);
  await user.click(box());
  await user.keyboard("{Backspace}");
  expect(onChange).toHaveBeenLastCalledWith([PEOPLE[0]]);
  expect(chips()).toEqual(["Ada Sample"]);
  // Backspace with words typed edits them.
  await user.keyboard("x{Backspace}");
  expect(onChange).toHaveBeenCalledTimes(2);
});

test("a click on an option puts it on", async () => {
  const { user, onChange } = setup();
  await user.keyboard("cle");
  await user.click(screen.getByRole("option", { name: "Cleo Example" }));
  expect(onChange).toHaveBeenCalledExactlyOnceWith([PEOPLE[2]]);
});

test("with create: what is typed is offered last as a new one, unless it is an option or on already", async () => {
  const { user, onChange } = setup({ create: true, chosen: [{ value: "work", label: "work" }] });
  await user.keyboard("ad");
  expect(options()).toEqual(["Ada Sample", "Adele", "New: “ad”"]);
  expect(document.querySelector("[data-new]")?.textContent).toBe("New: “ad”");
  await user.keyboard("ele");
  // "adele" names an option (case aside): no new one.
  expect(options()).toEqual(["Adele"]);
  await user.clear(box());
  await user.keyboard("work");
  expect(options()).toEqual([]);
  await user.clear(box());
  await user.keyboard("  late   night {End}{ArrowUp}");
  expect(highlighted()).toBe("New: “late night”");
  await user.keyboard("{Enter}");
  expect(onChange).toHaveBeenLastCalledWith([{ value: "work", label: "work" }, { value: "late night", label: "late night" }]);
  expect(chips()).toEqual(["work", "late night"]);
});

test("with create: what is offered while nothing is typed opens with the focus, nothing highlighted, so Enter is the page's", async () => {
  const { user, onEnter, onChange } = setup({ create: true, idle: [PEOPLE[0], PEOPLE[1]], focus: false });
  await user.tab();
  expect(options()).toEqual(["Ada Sample", "Bruno Placeholder"]);
  expect(highlighted()).toBeUndefined();
  await user.keyboard("{Enter}");
  expect(onEnter).toHaveBeenCalledTimes(1);
  await user.keyboard("{ArrowDown}{Enter}");
  expect(onChange).toHaveBeenLastCalledWith([PEOPLE[0]]);
});

test("after a pick, the list stays open on what is offered, and Enter with nothing typed is the page's, not the highlight left over", async () => {
  const { user, onEnter, onChange } = setup({ create: true, idle: [PEOPLE[0], PEOPLE[1]] });
  await user.keyboard("cle{Enter}");
  expect(onChange).toHaveBeenLastCalledWith([PEOPLE[2]]);
  expect(options()).toEqual(["Ada Sample", "Bruno Placeholder"]);
  await user.keyboard("{Enter}");
  expect(onEnter).toHaveBeenCalledTimes(1);
  expect(onChange).toHaveBeenCalledTimes(1);
  // The arrows going to one make it Enter's.
  await user.keyboard("{ArrowDown}{Enter}");
  expect(onChange).toHaveBeenCalledTimes(2);
  expect(onEnter).toHaveBeenCalledTimes(1);
});

test("with create: what is typed goes on when the focus leaves, as the option it names or as a new one", async () => {
  const { user, onChange } = setup({ create: true });
  await user.keyboard("ADELE");
  await user.tab();
  expect(onChange).toHaveBeenLastCalledWith([PEOPLE[3]]);
  await user.click(box());
  await user.keyboard("picnic");
  await user.click(screen.getByRole("button", { name: "Elsewhere" }));
  expect(onChange).toHaveBeenLastCalledWith([PEOPLE[3], { value: "picnic", label: "picnic" }]);
  expect(box().value).toBe("");
  // Leaving with nothing typed changes nothing.
  await user.click(box());
  await user.tab();
  expect(onChange).toHaveBeenCalledTimes(2);
});

test("without create, what is typed is left when the focus leaves", async () => {
  const { user, onChange } = setup();
  await user.keyboard("zz");
  await user.tab();
  expect(onChange).not.toHaveBeenCalled();
});

test("with create and leaving dropped: what is typed goes on by Enter alone, and leaving lets it go, the box emptied", async () => {
  const { user, onChange } = setup({ create: true, leaving: "drop" });
  await user.keyboard("ADELE");
  await user.tab();
  await user.click(box());
  await user.keyboard("picnic");
  await user.click(screen.getByRole("button", { name: "Elsewhere" }));
  expect(onChange).not.toHaveBeenCalled();
  expect(box().value).toBe("");
  expect(chips()).toEqual([]);
  // Enter still puts on what is typed, as the offer it highlights.
  await user.click(box());
  await user.keyboard("picnic{Enter}");
  expect(onChange).toHaveBeenLastCalledWith([{ value: "picnic", label: "picnic" }]);
});

test("each chip carries its value, for a page to style one by what it is", () => {
  setup({ chosen: [PEOPLE[0], PEOPLE[2]] });
  expect([...document.querySelectorAll('[data-part="chip-person"]')].map((chip) => chip.getAttribute("data-value"))).toEqual(["1", "3"]);
});

test("typing that finds nothing, letter by letter, keeps the list shut and tells the library so; it opens once something is found", async () => {
  // Its timeouts on a clock of its own, which still runs on by itself for the typing: the wait below moves it on at once.
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"], shouldAdvanceTime: true });
  onTestFinished(() => void vi.useRealTimers());
  const { user } = setup();
  await user.keyboard("z");
  await user.keyboard("z");
  // The library checks a refused open a moment later: wait past it (a development warning fails the test).
  await act(() => vi.advanceTimersByTimeAsync(1200));
  expect(list()).toBeNull();
  await user.keyboard("{Backspace}{Backspace}a");
  expect(list()).not.toBeNull();
  expect(options()).toHaveLength(4);
});

test("a closed list holds no options, though it has been open", async () => {
  const { user } = setup();
  expect(document.querySelectorAll('[role="option"]')).toHaveLength(0);
  await user.keyboard("a");
  expect(document.querySelectorAll('[role="option"]')).toHaveLength(4);
  await user.keyboard("{Escape}");
  await left();
  expect(document.querySelectorAll('[role="option"]')).toHaveLength(0);
});

test("axe finds nothing wrong, closed or open", async () => {
  const { user, container } = setup({ chosen: [PEOPLE[0]] });
  const check = async () => (await axe.run(container, { rules: { "color-contrast": { enabled: false } } })).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html).join(" | ")}`);
  expect(await check()).toEqual([]);
  await user.keyboard("b");
  expect(list()).not.toBeNull();
  expect(await check()).toEqual([]);
});
