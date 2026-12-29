// @vitest-environment jsdom
// The seam's finder: what it is called, that what is typed is the page's and the list is what the page found for it,
// the first highlighted; the arrows, Enter and a press picking one, the focus kept in the box and the text as the page
// has it (kept, or cleared by the page); Escape closing the list, then the page's, going no further; the notes, read out
// and never picked, the list opening for them alone; an empty answer opening nothing; Enter never submitting a form;
// pageKey hearing none of its keys; a closed list holding no options; the page's own part names; and axe.

import "./testing/setup.ts";
import "./testing/strict.ts";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { useState } from "react";
import { expect, onTestFinished, test, vi } from "vitest";
import { Dialog } from "./dialog.tsx";
import { Finder, SAY_AFTER, type FinderOption } from "./find.tsx";
import { pageKey } from "./pageKey.ts";

const PEOPLE = [
  { id: "1", name: "Hana Sample", rank: 3 },
  { id: "2", name: "Hugo Example", rank: 0 },
  { id: "3", name: "Iris Demo", rank: 12 },
  { id: "4", name: "Hal Proxy", rank: 7 },
];

interface Given {
  /** At most this many listed, with a note of how many more. */
  most?: number;
  /** The page empties the box on a pick. */
  clears?: boolean;
  /** The page's own part name. */
  part?: string;
  /** Drawn in a form, whose submit is counted. */
  inForm?: boolean;
  focus?: boolean;
  /** Where the list lines up with the box. */
  align?: "start" | "end";
}

/** A finder as a page holds one: the text its own, the people those whose name holds it, a face each, and notes. */
function setup({ most = 10, clears = false, part, inForm = false, focus = true, align }: Given = {}) {
  const onPick = vi.fn<(value: string) => void>();
  const onQuery = vi.fn<(text: string) => void>();
  const onEscape = vi.fn<() => void>();
  const onSubmit = vi.fn();
  function Page() {
    const [query, setQuery] = useState("");
    const words = query.trim().toLowerCase();
    const found = words === "" ? [] : PEOPLE.filter((person) => person.name.toLowerCase().includes(words));
    const options: FinderOption[] = found.slice(0, most).map((person) => ({
      value: person.id,
      // Every word the face shows, as friend map's find box says them (a name shown and not said fails axe in a browser).
      label: `${person.name}, ${person.rank > 0 ? `#${person.rank}` : "no closeness yet"}`,
      face: (
        <>
          <span data-testid="identicon" />
          {person.name} <span>{person.rank > 0 ? `#${person.rank}` : "no closeness yet"}</span>
        </>
      ),
    }));
    const notes = words === "" ? [] : [...(found.length === 0 ? ["Nobody on the map matches"] : []), ...(found.length > most ? [`${found.length - most} more: type more of the name`] : [])];
    const finder = (
      <Finder
        label="Find a person"
        placeholder="Find a person"
        query={query}
        onQuery={(text) => (onQuery(text), setQuery(text))}
        options={options}
        notes={notes}
        onPick={(value) => (onPick(value), clears && setQuery(""))}
        onEscape={() => (onEscape(), setQuery(""))}
        focus={focus}
        part={part}
        align={align}
        className={part ? "demos__find" : undefined}
      />
    );
    return (
      <div>
        {inForm ? (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              onSubmit();
            }}
          >
            {finder}
            <button type="submit">Save</button>
          </form>
        ) : (
          finder
        )}
        <button type="button">Elsewhere</button>
      </div>
    );
  }
  const view = render(<Page />);
  return { user: userEvent.setup(), onPick, onQuery, onEscape, onSubmit, container: view.container };
}

const left = () => act(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));

const box = () => screen.getByRole("combobox", { name: "Find a person" }) as HTMLInputElement;
const list = () => screen.queryByRole("listbox");
const options = () => screen.queryAllByRole("option").map((option) => option.getAttribute("aria-label") ?? option.textContent);
const highlighted = () => document.querySelector('[data-part="find-option"][data-highlighted]')?.getAttribute("aria-label");
const notes = () => [...document.querySelectorAll('[data-part="find-note"]')].map((note) => note.textContent);
/** The live region that reads the notes out: the finder's own, beside the box, not the one UI SDK adds to the page for its counts. */
const notesStatus = () => document.querySelector<HTMLElement>('[data-part="find-said"]');
/** The test's timeouts on a clock of its own, which still runs on by itself (the typing waits on it): the waits below move
 * it on at once, where a real one took a second. */
function onTestClock() {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"], shouldAdvanceTime: true });
  onTestFinished(() => void vi.useRealTimers());
}
/** The typing rested as long as the finder waits before its live region speaks (SAY_AFTER). */
const rested = () => act(() => vi.advanceTimersByTimeAsync(SAY_AFTER + 50));
const note = (text: string) => [...document.querySelectorAll<HTMLElement>('[data-part="find-note"]')].find((shown) => shown.textContent === text)!;

test("a box named by what is found, with its words when empty, taking the focus; its list named by it, in the top layer", async () => {
  const { user } = setup();
  expect(box().getAttribute("data-part")).toBe("find-input");
  expect(box().placeholder).toBe("Find a person");
  expect(document.activeElement).toBe(box());
  expect(list()).toBeNull();
  await user.keyboard("h");
  expect(screen.getByRole("listbox", { name: "Find a person" })).toBe(list());
  expect(list()!.getAttribute("data-part")).toBe("find-options");
  expect(list()!.closest('[data-part="find-list"]')?.hasAttribute("popover")).toBe(true);
  expect(box().getAttribute("aria-expanded")).toBe("true");
});

test("it takes the focus only when asked", () => {
  setup({ focus: false });
  expect(document.activeElement).toBe(document.body);
});

test("typing is reported, the box shows what the page holds, and the list is what the page found, the first highlighted", async () => {
  const { user, onQuery } = setup();
  await user.keyboard("ha");
  expect(onQuery.mock.calls.map(([text]) => text)).toEqual(["h", "ha"]);
  expect(box().value).toBe("ha");
  expect(options()).toEqual(["Hana Sample, #3", "Hal Proxy, #7"]);
  expect(highlighted()).toBe("Hana Sample, #3");
});

test("each option shows the page's face and is read by its plain label", async () => {
  const { user } = setup();
  await user.keyboard("iris");
  const option = screen.getByRole("option", { name: "Iris Demo, #12" });
  expect(option.getAttribute("data-part")).toBe("find-option");
  expect(option.querySelector('[data-testid="identicon"]')).not.toBeNull();
  expect(option.textContent).toBe("Iris Demo #12");
});

test("the arrows move through the list, wrapping both ways; Enter picks the highlighted one, the list closes, the focus and the text stay", async () => {
  const { user, onPick } = setup();
  await user.keyboard("h");
  expect(options()).toEqual(["Hana Sample, #3", "Hugo Example, no closeness yet", "Hal Proxy, #7"]);
  await user.keyboard("{ArrowDown}");
  expect(highlighted()).toBe("Hugo Example, no closeness yet");
  await user.keyboard("{ArrowDown}{ArrowDown}");
  expect(highlighted()).toBe("Hana Sample, #3");
  await user.keyboard("{ArrowUp}");
  expect(highlighted()).toBe("Hal Proxy, #7");
  await user.keyboard("{Enter}");
  expect(onPick.mock.calls).toEqual([["4"]]);
  expect(list()).toBeNull();
  expect(document.activeElement).toBe(box());
  expect(box().value).toBe("h");
});

test("Enter at once picks the first", async () => {
  const { user, onPick } = setup();
  await user.keyboard("hu{Enter}");
  expect(onPick.mock.calls).toEqual([["2"]]);
});

test("after a pick the arrows open the list again, for another pick", async () => {
  const { user, onPick } = setup();
  await user.keyboard("h{Enter}");
  await left();
  expect(list()).toBeNull();
  await user.keyboard("{ArrowDown}");
  expect(list()).not.toBeNull();
  await user.keyboard("{Enter}");
  expect(onPick).toHaveBeenCalledTimes(2);
});

/** Waits past the library's check of a change it asked for and the page refused (a development warning fails the test). */
const pastTheCheck = () => act(() => vi.advanceTimersByTimeAsync(1200));

test("a pick, by Enter or a press, holds no value and tells the library so, the finder still a search after", async () => {
  onTestClock();
  const { user, onPick } = setup();
  await user.keyboard("hu{Enter}");
  await pastTheCheck();
  await user.keyboard("{ArrowDown}");
  await user.click(screen.getByRole("option", { name: "Hugo Example, no closeness yet" }));
  await pastTheCheck();
  expect(onPick.mock.calls).toEqual([["2"], ["2"]]);
  expect(box().value).toBe("hu");
});

test("typing that finds nothing to show keeps the list shut and tells the library so", async () => {
  onTestClock();
  const { user } = setup();
  // A space alone: the page finds no one and has no note for it, so the list has nothing to show.
  await user.keyboard(" ");
  await pastTheCheck();
  expect(list()).toBeNull();
});

test("a page that clears the box on a pick has it cleared, the focus still in it", async () => {
  const { user, onPick } = setup({ clears: true });
  await user.keyboard("iri{Enter}");
  expect(onPick.mock.calls).toEqual([["3"]]);
  expect(box().value).toBe("");
  expect(document.activeElement).toBe(box());
  expect(list()).toBeNull();
});

test("a press on an option picks it, the focus kept in the box", async () => {
  const { user, onPick } = setup();
  await user.keyboard("h");
  await user.click(screen.getByRole("option", { name: "Hugo Example, no closeness yet" }));
  expect(onPick.mock.calls).toEqual([["2"]]);
  expect(document.activeElement).toBe(box());
  expect(list()).toBeNull();
  expect(box().value).toBe("h");
});

test("Escape with the list open closes it, the text kept; with it closed it is the page's, and goes no further", async () => {
  const { user, onEscape } = setup();
  const outside = vi.fn();
  document.addEventListener("keydown", outside);
  await user.keyboard("h{Escape}");
  expect(list()).toBeNull();
  expect(box().value).toBe("h");
  expect(onEscape).not.toHaveBeenCalled();
  await left();
  await user.keyboard("{Escape}");
  expect(onEscape).toHaveBeenCalledTimes(1);
  expect(box().value).toBe("");
  expect(document.activeElement).toBe(box());
  expect(outside.mock.calls.filter(([event]) => (event as KeyboardEvent).key === "Escape")).toHaveLength(1);
  document.removeEventListener("keydown", outside);
});

test("the option typing highlights, then the notes, are read out as a status; the notes are never picked", async () => {
  onTestClock();
  const { user, onPick } = setup({ most: 2 });
  // The live region is on the page, empty, before any note: one that arrives filled is not read out.
  const status = notesStatus()!;
  expect(status.getAttribute("role")).toBe("status");
  expect(status.getAttribute("aria-live")).toBe("polite");
  expect(status.textContent).toBe("");
  await user.keyboard("h");
  expect(options()).toEqual(["Hana Sample, #3", "Hugo Example, no closeness yet"]);
  expect(notes()).toEqual(["1 more: type more of the name"]);
  expect(notesStatus()).toBe(status);
  // The first option, highlighted as the text changed (what Enter picks): VoiceOver says the arrows' alone. Said once
  // the typing rests: VoiceOver drops what a live region says as a key is typed.
  expect(highlighted()).toBe("Hana Sample, #3");
  expect(status.textContent).toBe("");
  await rested();
  expect(status.textContent).toBe("Hana Sample, #3 (1 of 2)\n1 more: type more of the name");
  expect(status.closest("[popover]")).toBeNull();
  // The arrows pass over the notes: from the last option to the first; what they reach is the screen reader's to say.
  await user.keyboard("{ArrowDown}{ArrowDown}");
  expect(highlighted()).toBe("Hana Sample, #3");
  expect(status.textContent).toBe("Hana Sample, #3 (1 of 2)\n1 more: type more of the name");
  await user.click(note("1 more: type more of the name"));
  expect(onPick).not.toHaveBeenCalled();
});

test("an arrow before the typing rests moves off the first option: it is not said as the highlighted one, the notes are", async () => {
  onTestClock();
  const { user } = setup({ most: 2 });
  const status = notesStatus()!;
  await user.keyboard("h{ArrowDown}");
  expect(highlighted()).toBe("Hugo Example, no closeness yet");
  await rested();
  expect(status.textContent).toBe("1 more: type more of the name");
});

test("nothing found: the list opens for its note alone, and Enter picks nothing", async () => {
  onTestClock();
  const { user, onPick } = setup();
  const status = notesStatus()!;
  expect(status.textContent).toBe("");
  await user.keyboard("zz");
  expect(options()).toEqual([]);
  expect(notes()).toEqual(["Nobody on the map matches"]);
  expect(notesStatus()).toBe(status);
  await rested();
  expect(status.textContent).toBe("Nobody on the map matches");
  await user.keyboard("{Enter}");
  expect(onPick).not.toHaveBeenCalled();
  expect(box().value).toBe("zz");
});

test("an empty answer, no options and no notes, opens nothing", async () => {
  const { user } = setup();
  await user.keyboard("h");
  expect(list()).not.toBeNull();
  await user.clear(box());
  expect(box().value).toBe("");
  expect(list()).toBeNull();
  expect(document.querySelector('[data-part="find-list"]')).toBeNull();
  await user.keyboard("{ArrowDown}");
  expect(list()).toBeNull();
});

test("Enter never submits a form around the box: picking, or with nothing to pick", async () => {
  const { user, onPick, onSubmit } = setup({ inForm: true });
  await user.keyboard("{Enter}");
  await user.keyboard("hu{Enter}");
  expect(onPick.mock.calls).toEqual([["2"]]);
  await user.keyboard("{Enter}");
  // A note alone open, after an option was highlighted: nothing to pick, and still no submit.
  await user.clear(box());
  await user.keyboard("h{ArrowDown}");
  await user.clear(box());
  await user.keyboard("zz");
  expect(notes()).toEqual(["Nobody on the map matches"]);
  await user.keyboard("{Enter}");
  expect(onPick.mock.calls).toEqual([["2"]]);
  expect(onSubmit).not.toHaveBeenCalled();
});

test("a page-wide listener hears none of its keys as the page's", async () => {
  const { user } = setup();
  const heard: (string | null)[] = [];
  const listen = (event: KeyboardEvent) => heard.push(pageKey(event));
  window.addEventListener("keydown", listen);
  await user.keyboard("h{ArrowDown}{Enter}{Escape}{Escape}");
  window.removeEventListener("keydown", listen);
  expect(heard.length).toBeGreaterThan(0);
  expect(heard.every((key) => key === null)).toBe(true);
});

test("the list opens under the box, its left edges lined up unless the page asks for the right ones", async () => {
  const placed = async (align?: "start" | "end") => {
    const { user } = setup({ align });
    await user.keyboard("h");
    const popup = list()!.closest('[data-part="find-list"]')!;
    const at = [popup.getAttribute("data-side"), popup.getAttribute("data-align")];
    cleanup();
    return at;
  };
  expect(await placed()).toEqual(["bottom", "start"]);
  expect(await placed("end")).toEqual(["bottom", "end"]);
});

test("a closed list holds no options", async () => {
  const { user } = setup();
  await user.keyboard("h");
  expect(document.querySelectorAll('[role="option"]')).toHaveLength(3);
  await user.keyboard("{Escape}");
  await left();
  expect(document.querySelectorAll('[role="option"]')).toHaveLength(0);
});

test("the list closes when the focus leaves, and opens again when it comes back with the text still there", async () => {
  const { user } = setup();
  await user.keyboard("h");
  await user.tab();
  expect(list()).toBeNull();
  expect(box().value).toBe("h");
  await left();
  await user.tab({ shift: true });
  expect(document.activeElement).toBe(box());
  expect(list()).not.toBeNull();
});

test("under the page's part name, every part is named by it and none by the seam's", async () => {
  const { user } = setup({ part: "find-box", most: 1 });
  await user.keyboard("h");
  expect(box().getAttribute("data-part")).toBe("find-box-input");
  expect(box().className).toBe("demos__find");
  expect(list()!.getAttribute("data-part")).toBe("find-box-options");
  expect(list()!.closest('[data-part="find-box-list"]')).not.toBeNull();
  expect(screen.getAllByRole("option").map((option) => option.getAttribute("data-part"))).toEqual(["find-box-option"]);
  expect(document.querySelectorAll('[data-part="find-box-notes"]')).toHaveLength(1);
  expect(document.querySelectorAll('[data-part="find-box-note"]')).toHaveLength(1);
  expect(document.querySelector('[data-part="find-box-said"]')?.getAttribute("role")).toBe("status");
  expect(document.querySelectorAll('[data-part^="find-"]:not([data-part^="find-box-"])')).toHaveLength(0);
});

/** A finder inside a layer over the page (the seam's dialog), as one inside a popover is: whose is each Escape. */
function inLayer({ escape }: { escape: boolean }) {
  const onClose = vi.fn<() => void>();
  const onEscape = vi.fn<() => void>();
  function Page() {
    const [query, setQuery] = useState("");
    const found = query === "" ? [] : PEOPLE.filter((person) => person.name.toLowerCase().includes(query)).map((person) => ({ value: person.id, label: person.name }));
    return (
      <Dialog open label="Join into another person" onClose={onClose}>
        <Finder label="Find a person" query={query} onQuery={setQuery} options={found} onPick={() => {}} onEscape={escape ? onEscape : undefined} />
      </Dialog>
    );
  }
  render(<Page />);
  return { user: userEvent.setup(), onClose, onEscape };
}

test("inside a layer, Escape closes the open list alone; then it is the page's, by onEscape, the layer staying", async () => {
  const { user, onClose, onEscape } = inLayer({ escape: true });
  await user.click(box());
  await user.keyboard("h");
  expect(list()).not.toBeNull();
  await user.keyboard("{Escape}");
  expect(list()).toBeNull();
  expect(onClose).not.toHaveBeenCalled();
  await left();
  await user.keyboard("{Escape}");
  expect(onEscape).toHaveBeenCalledTimes(1);
  expect(onClose).not.toHaveBeenCalled();
});

test("inside a layer, a finder that leaves Escape alone gives the layer the Escape once its list is closed", async () => {
  const { user, onClose } = inLayer({ escape: false });
  await user.click(box());
  await user.keyboard("h{Escape}");
  expect(onClose).not.toHaveBeenCalled();
  await left();
  await user.keyboard("{Escape}");
  expect(onClose).toHaveBeenCalledTimes(1);
});

test("axe finds nothing wrong, closed, open, and open with notes alone", async () => {
  const { user, container } = setup({ most: 2 });
  const check = async () => (await axe.run(container, { rules: { "color-contrast": { enabled: false } } })).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html).join(" | ")}`);
  expect(await check()).toEqual([]);
  await user.keyboard("h");
  expect(notes()).toHaveLength(1);
  expect(await check()).toEqual([]);
  await user.clear(box());
  await user.keyboard("zz");
  expect(notes()).toEqual(["Nobody on the map matches"]);
  expect(await check()).toEqual([]);
});
