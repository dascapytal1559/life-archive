// @vitest-environment jsdom
// The seam's focus handed on (refocus.ts), under StrictMode: a ✕ that removes its own row hands the focus to the next
// row's, or to Add once none is left; a "next" disabled at the end hands it to "previous", and one not at the end
// keeps it; an answer awaited is waited for; the person moving the focus meanwhile keeps it where they put it; a
// pointer's press that focused nothing still hands it on when its control goes; a row moved with the focus in it (the
// browser takes the focus off what it moves) gives the focus back; a change drawn by another component is caught the
// frame after; and `move` (Show older, Undo: EditsTable's by hand) hands the reading on to a row drawn later.

import "./testing/setup.ts";
import "./testing/strict.ts";
import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useRef, useState } from "react";
import { expect, onTestFinished, test, vi } from "vitest";
import { useRefocus } from "./refocus.ts";

/** Two frames: the page settled. */
const settled = () => act(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));

const button = (name: string) => screen.getByRole("button", { name });
const focused = () => document.activeElement;

/** Tags, each with a ✕ that removes it, and Add after them. */
function Tags({ first = ["walks", "swims", "rides"] }: { first?: string[] }) {
  const [tags, setTags] = useState(first);
  const list = useRef<HTMLUListElement>(null);
  const add = useRef<HTMLButtonElement>(null);
  const refocus = useRefocus();
  return (
    <>
      <ul ref={list}>
        {tags.map((tag, at) => (
          <li key={tag}>
            {tag}
            <button
              type="button"
              aria-label={`Remove ${tag}`}
              onClick={(event) => {
                // The row after, or before when it was the last; Add when none is left. Read once the row is gone.
                refocus.after(() => list.current?.querySelectorAll("button")[Math.min(at, tags.length - 2)] ?? add.current, event.currentTarget);
                setTags(tags.filter((other) => other !== tag));
              }}
            >
              ✕
            </button>
          </li>
        ))}
      </ul>
      <button type="button" ref={add}>
        Add
      </button>
    </>
  );
}

test("a ✕ that removes its own row hands the focus to the next row's, then the one before, then Add", async () => {
  render(<Tags />);
  const user = userEvent.setup();
  button("Remove swims").focus();
  await user.keyboard("{Enter}");
  expect(focused()).toBe(button("Remove rides"));
  await user.keyboard(" ");
  expect(focused()).toBe(button("Remove walks"));
  await user.click(button("Remove walks"));
  await settled();
  expect(focused()).toBe(button("Add"));
});

test("a pointer's press that focused nothing (Safari) still hands the focus on when its control goes", async () => {
  render(<Tags />);
  expect(focused()).toBe(document.body);
  fireEvent.click(button("Remove walks"));
  await settled();
  expect(focused()).toBe(button("Remove swims"));
});

/** Pages of a list, "previous" and "next" disabled at the ends. */
function Pager({ last = 2, onNext }: { last?: number; onNext?: () => void }) {
  const [at, setAt] = useState(0);
  const previous = useRef<HTMLButtonElement>(null);
  const next = useRef<HTMLButtonElement>(null);
  const refocus = useRefocus();
  return (
    <>
      <p>Page {at + 1}</p>
      <button type="button" ref={previous} disabled={at === 0} onClick={(event) => (refocus.after(() => next.current, event.currentTarget), setAt(at - 1))}>
        Previous
      </button>
      <button type="button" ref={next} disabled={at === last} onClick={(event) => (refocus.after(() => previous.current, event.currentTarget), onNext?.(), setAt(at + 1))}>
        Next
      </button>
      <button type="button">Elsewhere</button>
    </>
  );
}

test("a “next” disabled at the end hands the focus to “previous”; not at the end, it keeps it", async () => {
  render(<Pager />);
  const user = userEvent.setup();
  button("Next").focus();
  await user.keyboard("{Enter}");
  await settled();
  expect(focused()).toBe(button("Next"));
  await user.keyboard("{Enter}");
  await settled();
  expect(button("Next").hasAttribute("disabled")).toBe(true);
  expect(focused()).toBe(button("Previous"));
  await user.keyboard("{Enter}{Enter}");
  await settled();
  expect(button("Previous").hasAttribute("disabled")).toBe(true);
  expect(focused()).toBe(button("Next"));
});

test("a pointer's press that focused nothing, on a control that stays usable, moves no focus", async () => {
  render(<Pager />);
  fireEvent.click(button("Next"));
  await settled();
  expect(screen.getByText("Page 2")).toBeTruthy();
  expect(focused()).toBe(document.body);
});

test("the person moving the focus elsewhere keeps it there: what was waited for lets go", async () => {
  let toEnd: (() => void) | null = null;
  function Page() {
    const [, draw] = useState(0);
    toEnd = () => draw((n) => n + 1);
    return <Pager last={1} />;
  }
  render(<Page />);
  const user = userEvent.setup();
  button("Next").focus();
  await user.keyboard("{Enter}");
  // At the end now: Previous has it. Back, and from Next not at the end the hand-on waits; the person goes elsewhere.
  expect(focused()).toBe(button("Previous"));
  await user.keyboard("{Enter}");
  await settled();
  expect(focused()).toBe(button("Next"));
  button("Elsewhere").focus();
  act(() => toEnd!());
  await settled();
  expect(focused()).toBe(button("Elsewhere"));
});

/** An edit with an Undo that, once the server has answered, gives way to a note and a link. */
function Undo({ answer }: { answer: Promise<void> }) {
  const [undone, setUndone] = useState(false);
  const refocus = useRefocus();
  return (
    <>
      {undone ? (
        <p>
          Undone: <a href="#edit-7">#7</a>
        </p>
      ) : (
        <button type="button" onClick={(event) => (refocus.after(() => screen.queryByRole("link", { name: "#7" }), event.currentTarget), answer.then(() => setUndone(true)))}>
          Undo
        </button>
      )}
      <button type="button">Elsewhere</button>
    </>
  );
}

test("an answer awaited is waited for: the Undo replaced by a note, the focus goes to its link", async () => {
  let reply!: () => void;
  const answer = new Promise<void>((done) => (reply = done));
  render(<Undo answer={answer} />);
  const user = userEvent.setup();
  button("Undo").focus();
  await user.keyboard("{Enter}");
  await settled();
  expect(focused()).toBe(button("Undo"));
  await act(async () => reply());
  expect(focused()).toBe(screen.getByRole("link", { name: "#7" }));
});

/** A row whose ✕ is drawn by a component of its own, which removes itself: the hook's component is not drawn again. */
function Own() {
  const refocus = useRefocus();
  const after = useRef<HTMLButtonElement>(null);
  return (
    <>
      <Removable onPress={(from) => refocus.after(() => after.current, from)} />
      <button type="button" ref={after}>
        After
      </button>
    </>
  );
}

function Removable({ onPress }: { onPress: (from: HTMLElement) => void }) {
  const [shown, setShown] = useState(true);
  return shown ? (
    <button type="button" onClick={(event) => (onPress(event.currentTarget), setShown(false))}>
      Dismiss
    </button>
  ) : null;
}

test("a change drawn by another component is caught the frame after", async () => {
  render(<Own />);
  button("Dismiss").focus();
  // Pressed at once (Enter on a button is its click): user-event waits on a timer between its keys, and a frame due
  // meanwhile would already have caught the change before the focus could be seen left on the body.
  fireEvent.click(button("Dismiss"));
  expect(focused()).toBe(document.body);
  await settled();
  expect(focused()).toBe(button("After"));
});

/** Edits a page at a time, with Show older (it stays) and, as EditsTable has, the reading handed on to the first older one. */
function Older({ more }: { more: () => Promise<number[]> }) {
  const [edits, setEdits] = useState([1, 2]);
  const refocus = useRefocus();
  return (
    <>
      <ul>
        {edits.map((edit) => (
          <li key={edit}>
            <a href={`#edit-${edit}`}>{`Edit ${edit}`}</a>
          </li>
        ))}
      </ul>
      <button
        type="button"
        onClick={(event) => {
          const from = event.currentTarget;
          void more().then((older) => {
            refocus.move(() => screen.queryByRole("link", { name: `Edit ${older[0]}` }), from);
            setEdits((was) => [...was, ...older]);
          });
        }}
      >
        Show older
      </button>
      <button type="button">Elsewhere</button>
    </>
  );
}

test("`move` hands the reading on to a row drawn later, though Show older stays; not once the person moved the focus", async () => {
  const user = userEvent.setup();
  let reply!: (edits: number[]) => void;
  render(<Older more={() => new Promise((done) => (reply = done))} />);
  button("Show older").focus();
  await user.keyboard("{Enter}");
  await act(async () => reply([3, 4]));
  expect(focused()).toBe(screen.getByRole("link", { name: "Edit 3" }));
  button("Show older").focus();
  await user.keyboard("{Enter}");
  button("Elsewhere").focus();
  await act(async () => reply([5]));
  await settled();
  expect(screen.getByRole("link", { name: "Edit 5" })).toBeTruthy();
  expect(focused()).toBe(button("Elsewhere"));
});

/** As a browser does and jsdom does not: an element moved on the page loses the focus it holds. Undone by its return. */
function blurOnMove(): () => void {
  const spies = (["insertBefore", "appendChild"] as const).map((method) => {
    const original = Node.prototype[method] as (this: Node, ...args: Node[]) => Node;
    return vi.spyOn(Node.prototype, method).mockImplementation(function (this: Node, ...args: Node[]) {
      const active = document.activeElement;
      if (args[0].isConnected && active instanceof HTMLElement && args[0].contains(active)) active.blur();
      return original.apply(this, args);
    } as never);
  });
  return () => spies.forEach((spy) => spy.mockRestore());
}

/** Rows, each with a ↓ that moves it one down (the last's moves it to the top). */
function Rows() {
  const [rows, setRows] = useState(["walks", "swims", "rides"]);
  const refocus = useRefocus();
  return (
    <ul>
      {rows.map((row, at) => (
        <li key={row}>
          {row}
          <button
            type="button"
            aria-label={`Move ${row} down`}
            onClick={(event) => {
              refocus.after(() => null, event.currentTarget);
              setRows(at === rows.length - 1 ? [row, ...rows.slice(0, -1)] : rows.toSpliced(at, 2, rows[at + 1], row));
            }}
          >
            ↓
          </button>
        </li>
      ))}
    </ul>
  );
}

test("a row moved with the focus on its ↓, the browser taking the focus off it, gives the focus back to the ↓; a press that focused nothing, none", async () => {
  onTestFinished(blurOnMove());
  render(<Rows />);
  const user = userEvent.setup();
  button("Move walks down").focus();
  await user.keyboard("{Enter}");
  expect(screen.getAllByRole("listitem").map((row) => row.textContent)).toEqual(["swims↓", "walks↓", "rides↓"]);
  await settled();
  expect(focused()).toBe(button("Move walks down"));
  await user.keyboard("{Enter}");
  await settled();
  expect(screen.getAllByRole("listitem").map((row) => row.textContent)).toEqual(["swims↓", "rides↓", "walks↓"]);
  expect(focused()).toBe(button("Move walks down"));
  (document.activeElement as HTMLElement).blur();
  fireEvent.click(button("Move walks down"));
  await settled();
  expect(screen.getAllByRole("listitem").map((row) => row.textContent)).toEqual(["walks↓", "swims↓", "rides↓"]);
  expect(focused()).toBe(document.body);
});

test("a press whose change kept the focus on its control leaves the focus where the person then puts it, on nothing too", async () => {
  const { rerender } = render(<Rows />);
  const user = userEvent.setup();
  button("Move walks down").focus();
  await user.keyboard("{Enter}");
  await settled();
  expect(focused()).toBe(button("Move walks down"));
  // The person clicks the page's empty space: the focus on nothing, theirs; a later drawing gives it to nothing.
  await user.click(document.body);
  expect(focused()).toBe(document.body);
  rerender(<Rows />);
  await settled();
  expect(focused()).toBe(document.body);
});

test("an answer awaited lets go once the person leaves the page: the window losing the focus, the wheel, the page hidden", async () => {
  for (const leave of [() => window.dispatchEvent(new FocusEvent("blur")), () => fireEvent.wheel(document.body), () => document.dispatchEvent(new Event("visibilitychange"))]) {
    let reply!: () => void;
    const answer = new Promise<void>((done) => (reply = done));
    const { unmount } = render(<Undo answer={answer} />);
    const user = userEvent.setup();
    button("Undo").focus();
    await user.keyboard("{Enter}");
    await settled();
    act(() => leave());
    await act(async () => reply());
    await settled();
    expect(screen.getByRole("link", { name: "#7" })).toBeTruthy();
    expect(focused()).toBe(document.body);
    unmount();
  }
});

test("while the page's document has not the focus (the person in the frame's parent), nothing is handed on; once it has, it is", async () => {
  let reply!: () => void;
  const answer = new Promise<void>((done) => (reply = done));
  const { rerender } = render(<Undo answer={answer} />);
  const user = userEvent.setup();
  button("Undo").focus();
  await user.keyboard("{Enter}");
  const away = vi.spyOn(document, "hasFocus").mockReturnValue(false);
  await act(async () => reply());
  await settled();
  expect(focused()).not.toBe(screen.getByRole("link", { name: "#7" }));
  away.mockRestore();
  rerender(<Undo answer={answer} />);
  expect(focused()).toBe(screen.getByRole("link", { name: "#7" }));
});

/** A ✕ whose focus goes to a Retry drawn disabled at first, made usable once `ready` is set. */
function Retry({ ready }: { ready: boolean }) {
  const [gone, setGone] = useState(false);
  const retry = useRef<HTMLButtonElement>(null);
  const refocus = useRefocus();
  return (
    <>
      {!gone && (
        <button type="button" onClick={(event) => (refocus.after(() => retry.current, event.currentTarget), setGone(true))}>
          Dismiss
        </button>
      )}
      <button type="button" ref={retry} disabled={!ready}>
        Retry
      </button>
    </>
  );
}

test("a place to go that cannot hold the focus yet (disabled) is waited for, and the focus given never scrolls", async () => {
  const focus = vi.spyOn(HTMLElement.prototype, "focus");
  onTestFinished(() => focus.mockRestore());
  const { rerender } = render(<Retry ready={false} />);
  const user = userEvent.setup();
  button("Dismiss").focus();
  await user.keyboard("{Enter}");
  await settled();
  expect(focused()).toBe(document.body);
  focus.mockClear();
  rerender(<Retry ready />);
  await settled();
  expect(focused()).toBe(button("Retry"));
  expect(focus.mock.calls).toEqual([[{ preventScroll: true }]]);
});
