// @vitest-environment jsdom
// The Query bar's own controls: Enter in the box keeps the focus there (but on a touch screen, where leaving the box
// puts its keyboard away), go staying a focusable button that says it is busy while the query is written, × handing
// the focus to the box as it leaves (not on a touch screen), and a demo's examples on the seam's Popover
// (opened against the box, an example picked closing it with the focus back on its button, Escape in it never the
// page's), and axe on the bar and its open list.

import "life-archive/sdk/testingDom.ts";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { useReducer } from "react";
import { afterEach, expect, test, vi } from "vitest";
import { pageKey } from "life-archive/sdk/page.ts";
import { QueryBar, type QueryBarHandle } from "./QueryBar.tsx";
import { EVERYONE, initialQueryBar, queryBarReducer, type Filter, type TranscriptExample } from "./queryBar.ts";

/** Waits two frames: what a popup schedules as it opens and closes, and the focus handed on after a press. */
const frames = () => act(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));

const heard: string[] = [];
addEventListener("keydown", (event) => heard.push(pageKey(event) ?? "-"));
afterEach(() => {
  heard.splice(0);
  vi.unstubAllGlobals();
});

/** A touch screen, as the page tells one (pointer: coarse). */
const onTouch = () =>
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: query === "(pointer: coarse)", media: query, addEventListener() {}, removeEventListener() {} }));

const EXAMPLES: TranscriptExample[] = [
  { transcript: "everyone I climb with", query: "climbing" },
  { transcript: "who is in Berlin", query: "location:berlin" },
];

/** The bar over the real reducer, its server stood in for: go starts writing a query (and stays busy), × shows everyone. */
function Bar({ examples, generate, ran }: { examples?: TranscriptExample[]; generate: () => void; ran: (filter: Filter) => void }) {
  const [state, dispatch] = useReducer(queryBarReducer, EVERYONE, initialQueryBar);
  const bar: QueryBarHandle = {
    state,
    dispatch,
    run: (filter, why) => {
      ran(filter);
      dispatch({ type: "ran", filter, count: 3, why });
    },
    generate: () => {
      generate();
      dispatch({ type: "generating" });
    },
    clear: () => dispatch({ type: "ran", filter: EVERYONE, count: 0, why: "clear" }),
    only: null,
    hide: {},
    requery: 0,
  };
  return (
    <div>
      <QueryBar bar={bar} examples={examples} hide={<button type="button">Hide</button>} />
      <button type="button">After</button>
    </div>
  );
}

function setup(examples?: TranscriptExample[]) {
  const generate = vi.fn();
  const ran = vi.fn<(filter: Filter) => void>();
  const view = render(<Bar examples={examples} generate={generate} ran={ran} />);
  return { user: userEvent.setup(), generate, ran, container: view.container };
}

const box = () => screen.getByRole("textbox", { name: "Transcript" });
// Before a handshake the page takes every capability, so a model writes the query.
const go = () => screen.getByRole("button", { name: "Show who this says: a model writes the query and runs it" });
const clear = () => screen.queryByRole("button", { name: "Clear: everyone shows" });
const focused = () => document.activeElement;

test("Enter in the box asks for the query and leaves the focus in the box", async () => {
  const { user, generate } = setup();
  await user.click(box());
  await user.keyboard("climbing{Enter}");
  expect(generate).toHaveBeenCalledTimes(1);
  expect(focused()).toBe(box());
});

test("on a touch screen, Enter leaves the box, which puts its keyboard away", async () => {
  onTouch();
  const { user, generate } = setup();
  await user.click(box());
  await user.keyboard("climbing{Enter}");
  expect(generate).toHaveBeenCalledTimes(1);
  expect(focused()).toBe(document.body);
});

test("go is disabled with nothing typed; pressed, it keeps the focus, saying it is busy, and asks nothing more", async () => {
  const { user, generate } = setup();
  expect((go() as HTMLButtonElement).disabled).toBe(true);
  await user.click(box());
  await user.keyboard("climbing");
  expect((go() as HTMLButtonElement).disabled).toBe(false);
  await user.tab();
  await user.tab();
  expect(focused()).toBe(go());
  await user.keyboard("{Enter}");
  expect(generate).toHaveBeenCalledTimes(1);
  await frames();
  // Busy, it is named for what it is doing.
  const busy = screen.getByRole("button", { name: "Generating…" });
  expect(focused()).toBe(busy);
  expect((busy as HTMLButtonElement).disabled).toBe(false);
  expect(busy.getAttribute("aria-disabled")).toBe("true");
  expect(busy.getAttribute("aria-busy")).toBe("true");
  expect(busy.className).toBe("query-bar__go query-bar__go--busy");
  await user.keyboard("{Enter}");
  expect(generate).toHaveBeenCalledTimes(1);
});

test("× clears the box and, as it leaves, hands the focus to the box", async () => {
  const { user } = setup();
  await user.click(box());
  await user.keyboard("climbing");
  await user.tab();
  expect(focused()).toBe(clear());
  await user.keyboard("{Enter}");
  await frames();
  expect(clear()).toBeNull();
  expect((box() as HTMLTextAreaElement).value).toBe("");
  expect(focused()).toBe(box());
});

test("on a touch screen, × leaves the focus be, so no keyboard comes up", async () => {
  onTouch();
  const { user } = setup();
  await user.click(box());
  await user.keyboard("climbing");
  await user.click(clear()!);
  await frames();
  expect(clear()).toBeNull();
  expect(focused()).not.toBe(box());
});

const examples = () => screen.getByRole("button", { name: /^Examples:/ });
const list = () => screen.queryByRole("dialog", { name: "Example transcripts" });

test("the demo's examples open under the box, right edges lined up, the focus on the first", async () => {
  const { user } = setup(EXAMPLES);
  expect(examples().getAttribute("aria-haspopup")).toBe("dialog");
  expect(examples().className).toBe("query-bar__go");
  await user.click(examples());
  await frames();
  expect(list()!.className).toBe("tag-filter__panel query-bar__examples-panel");
  expect(list()!.getAttribute("data-align")).toBe("end");
  // The list follows the box's buttons, not inside them.
  expect(examples().closest(".query-bar__buttons")!.nextElementSibling).toBe(list());
  expect(focused()).toBe(screen.getByRole("button", { name: /everyone I climb with/ }));
});

test("an example picked runs its query, shows its words and closes the list, the focus back on its button", async () => {
  const { user, ran } = setup(EXAMPLES);
  await user.click(examples());
  await frames();
  await user.tab();
  await user.keyboard("{Enter}");
  expect(ran).toHaveBeenCalledWith({ query: "location:berlin", said: "who is in Berlin", note: "" });
  await frames();
  expect(list()).toBeNull();
  expect(focused()).toBe(examples());
  expect((box() as HTMLTextAreaElement).value).toBe("who is in Berlin");
  // Its × hands the focus back to the list's button as it leaves.
  await user.click(clear()!);
  await frames();
  expect(clear()).toBeNull();
  expect(focused()).toBe(examples());
});

test("Escape closes the examples, the focus back on their button, and is not the page's", async () => {
  const { user } = setup(EXAMPLES);
  await user.click(examples());
  await frames();
  await user.keyboard("{Escape}");
  await frames();
  expect(list()).toBeNull();
  expect(focused()).toBe(examples());
  expect(heard.at(-1)).toBe("-");
});

test("axe finds nothing wrong in the bar, or with its examples open", async () => {
  const { user, container } = setup(EXAMPLES);
  const check = async () => (await axe.run(container, { rules: { "color-contrast": { enabled: false } } })).violations.map((v) => v.id);
  expect(await check()).toEqual([]);
  await user.click(examples());
  await frames();
  expect(await check()).toEqual([]);
});
