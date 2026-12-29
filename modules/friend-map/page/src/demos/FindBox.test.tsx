// @vitest-environment jsdom
// The find box on the seam's Finder: its name and look, the list of who it finds (the closest first, each option named
// by its words apart from its face), the arrows and Enter picking with the focus kept in the box and the text kept, a
// press picking, the notes read out (none found, more than shown), Escape closing the list and then clearing the box
// (never the page's key), and axe on it closed and open.

import "life-archive/sdk/testingDom.ts";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { afterEach, expect, onTestFinished, test, vi } from "vitest";
import { pageKey } from "life-archive/sdk/page.ts";
import { FindBox } from "./FindBox.tsx";
import type { DemoPerson } from "./model.ts";

/** Waits two frames: what a popup schedules as it opens and closes. */
const frames = () => act(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));

const heard: string[] = [];
addEventListener("keydown", (event) => heard.push(pageKey(event) ?? "-"));
afterEach(() => void heard.splice(0));

/** A made-up person on the map, `rank` their closeness now (1 the closest, 0 none yet). */
const person = (id: number, name: string, rank: number, total = 10): DemoPerson =>
  ({ id, name, aliases: [], note: "", location: null, total, rank: [rank], identiconSeed: `seed-${id}`, identiconHue: null }) as unknown as DemoPerson;

const FIRSTS = ["Ada", "Bruno", "Cleo", "Dev", "Esme", "Felix", "Gia", "Hugo", "Iris", "Jonah"];
/** Ten Samples, the closest last in the list; and Hal Proxy, with no closeness yet. */
const PEOPLE = [...FIRSTS.map((first, i) => person(i + 1, `${first} Sample`, 10 - i)), person(20, "Hal Proxy", 0)];

function setup(people: readonly DemoPerson[] = PEOPLE) {
  const onPick = vi.fn<(person: DemoPerson) => void>();
  const view = render(<FindBox people={people} at={0} onPick={onPick} />);
  return { user: userEvent.setup(), onPick, container: view.container };
}

const box = () => screen.getByRole("combobox", { name: "Find a person" });
const list = () => screen.queryByRole("listbox", { name: "Find a person" });
const options = () => within(list()!).getAllByRole("option");

test("the box is named and looks as the header's, and lists nothing until something is typed", async () => {
  const { user } = setup();
  expect(box().className).toBe("demos__find");
  expect(box().getAttribute("placeholder")).toBe("Find a person");
  expect(box().getAttribute("data-part")).toBe("find-box-input");
  expect(box().closest(".find-box")).not.toBeNull();
  await user.click(box());
  expect(list()).toBeNull();
});

test("typing lists who it finds, the closest first, each named by its words, the first highlighted", async () => {
  const { user } = setup();
  await user.click(box());
  await user.keyboard("proxy");
  expect(options().map((option) => option.getAttribute("aria-label"))).toEqual(["Hal Proxy, no closeness yet"]);
  await user.clear(box());
  await user.keyboard("sample");
  // Eight listed, the closest (Jonah, #1) first.
  expect(options()).toHaveLength(8);
  expect(options()[0].getAttribute("aria-label")).toBe("Jonah Sample, #1");
  expect(options()[0].hasAttribute("data-highlighted")).toBe(true);
  expect(options()[0].getAttribute("data-part")).toBe("find-box-option");
  expect(within(options()[0]).getByText("#1").className).toBe("find-box__rank");
  expect(list()!.closest('[data-part="find-box-list"]')).not.toBeNull();
});

test("a screen reader says every word each option shows, a note such as no closeness yet included", async () => {
  // axe's label-content-name-mismatch, which only a browser runs: an option's name holds the words its face shows.
  const { user } = setup();
  await user.click(box());
  await user.keyboard("h");
  const words = (text: string) => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  /** The words the face shows, each of its texts apart (its boxes sit side by side, with no space in their text). */
  const shown = (option: HTMLElement) => {
    const texts = document.createTreeWalker(option, NodeFilter.SHOW_TEXT);
    const all: string[] = [];
    while (texts.nextNode()) all.push(...words(texts.currentNode.textContent!));
    return all;
  };
  const hal = options().find((option) => option.textContent!.includes("Hal Proxy"))!;
  expect(shown(hal)).toEqual(["hal", "proxy", "no", "closeness", "yet"]);
  for (const option of options()) expect(words(option.getAttribute("aria-label")!)).toEqual(expect.arrayContaining(shown(option)));
});

test("the arrows move the highlight and Enter picks, the focus and the text staying in the box", async () => {
  const { user, onPick } = setup();
  await user.click(box());
  await user.keyboard("sample");
  await user.keyboard("{ArrowDown}");
  expect(options()[1].hasAttribute("data-highlighted")).toBe(true);
  expect(box().getAttribute("aria-activedescendant")).toBe(options()[1].id);
  await user.keyboard("{ArrowUp}{ArrowUp}");
  // Round from the first to the last.
  expect(options()[7].hasAttribute("data-highlighted")).toBe(true);
  await user.keyboard("{ArrowDown}{ArrowDown}{Enter}");
  expect(onPick).toHaveBeenCalledTimes(1);
  expect(onPick.mock.calls[0][0].name).toBe("Iris Sample");
  await frames();
  expect(list()).toBeNull();
  expect(document.activeElement).toBe(box());
  expect((box() as HTMLInputElement).value).toBe("sample");
});

test("a press on an option picks it", async () => {
  const { user, onPick } = setup();
  await user.click(box());
  await user.keyboard("proxy");
  await user.click(options()[0]);
  expect(onPick.mock.calls[0][0].id).toBe(20);
});

test("what the list says is read out: the match Enter picks, none found, and how many more", async () => {
  // Its timeouts on a clock of its own, which moves only when the test moves it, the text typed in one event each: the
  // finder speaks once the typing has rested (under a second), which the clock is moved on past at once.
  const { user } = setup();
  await user.click(box());
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  onTestFinished(() => void vi.useRealTimers());
  const rested = () => act(() => vi.advanceTimersByTimeAsync(1000));
  const type = (text: string) => fireEvent.change(box(), { target: { value: text } });
  type("sample");
  const said = document.querySelector('[data-part="find-box-said"]')!;
  expect(said.getAttribute("role")).toBe("status");
  expect([...document.querySelectorAll('[data-part="find-box-note"]')].map((note) => note.textContent)).toEqual(["2 more: type more of the name"]);
  expect(said.textContent).toBe("");
  await rested();
  expect(said.textContent).toBe("Jonah Sample, #1 (1 of 8)\n2 more: type more of the name");
  type("zzzz");
  expect(within(list()!).queryAllByRole("option")).toHaveLength(0);
  await rested();
  expect(said.textContent).toBe("Nobody on the map matches");
});

test("Escape closes the list, the text kept; again, it clears the box; neither is the page's", async () => {
  const { user } = setup();
  await user.click(box());
  await user.keyboard("sample");
  await user.keyboard("{Escape}");
  await frames();
  expect(list()).toBeNull();
  expect((box() as HTMLInputElement).value).toBe("sample");
  await user.keyboard("{Escape}");
  expect((box() as HTMLInputElement).value).toBe("");
  expect(document.activeElement).toBe(box());
  expect(heard).toEqual(heard.map(() => "-"));
});

test("axe finds nothing wrong, closed or open", async () => {
  const { user, container } = setup();
  const check = async () => (await axe.run(container, { rules: { "color-contrast": { enabled: false } } })).violations.map((v) => v.id);
  expect(await check()).toEqual([]);
  await user.click(box());
  await user.keyboard("sample");
  expect(await check()).toEqual([]);
});
