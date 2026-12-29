// @vitest-environment jsdom
// The seam's pick list: what it is called, how it opens and moves by keyboard, what each pick reports, the "any"
// option, its search, its notes, and that a closed list holds no options and a long one only a window of them.

import "./testing/setup.ts";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { useState } from "react";
import { expect, test, vi } from "vitest";
import { PickList, WINDOWED, type PickOption } from "./pick.tsx";
import { pickList } from "./testing/pick.ts";

const APPS: PickOption[] = [
  { value: "signal", label: "Signal", detail: "12" },
  { value: "sms", label: "SMS", detail: "3" },
  { value: "whatsapp", label: "WhatsApp", detail: "40" },
];

const PEOPLE: PickOption[] = [
  { value: "1", label: "Ada Sample", detail: "37" },
  { value: "2", label: "Bruno Placeholder", detail: "5" },
  { value: "3", label: "Cléo Example", detail: "2" },
];

interface Setup {
  multiple?: boolean;
  options?: PickOption[] | null;
  chosen?: string[];
  search?: string;
  again?: "clears" | "keeps";
}

/** A pick list as a page holds one: the choice is the page's, kept from what onChoose reports. */
function setup({ multiple = true, options = APPS, chosen: first = [], search, again }: Setup = {}) {
  const onChoose = vi.fn<(chosen: string[]) => void>();
  function Page({ options }: { options: PickOption[] | null }) {
    const [chosen, setChosen] = useState(first);
    const any = multiple ? "All" : "Anyone";
    const summary = chosen.length === 0 ? any : chosen.length === 1 ? (options?.find((o) => o.value === chosen[0])?.label ?? chosen[0]) : `${chosen.length} chosen`;
    return (
      <PickList
        label={multiple ? "App" : "Person"}
        summary={summary}
        options={options}
        any={any}
        multiple={multiple}
        again={again}
        chosen={chosen}
        onChoose={(next) => {
          onChoose(next);
          setChosen(next);
        }}
        search={search}
        none="None by that name"
      />
    );
  }
  const view = render(<Page options={options} />);
  return { user: userEvent.setup(), onChoose, rerender: (options: PickOption[] | null) => view.rerender(<Page options={options} />), container: view.container };
}

/**
 * Waits two frames after a list closes, before a key opens it again: pressed at once, on a loaded machine, the list
 * now and then opened and closed again, the focus back on its button (UI SDK in jsdom, a few runs in thirty).
 */
const left = () => act(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));

const button = () => screen.getByRole("combobox", { name: /^(App|Person)$/ });
const list = () => screen.queryByRole("listbox");
const options = () => document.querySelectorAll('[data-part="pick-option"]');
const focused = () => document.activeElement;
const names = () => [...options()].map((option) => option.querySelector('[data-part="pick-name"]')?.textContent);

test("the button says what is picked and what is chosen; the list is named by what is picked", async () => {
  const { user } = setup();
  expect(button()).toHaveProperty("textContent", "App All");
  expect(pickList("App", "All")).toBe(button());
  await user.click(button());
  expect(screen.getByRole("listbox", { name: "App" })).toBe(list());
  expect(names()).toEqual(["All", "Signal", "SMS", "WhatsApp"]);
  expect([...options()].map((option) => option.querySelector('[data-part="pick-detail"]')?.textContent ?? null)).toEqual([null, "12", "3", "40"]);
  // The parts, by their names, for the skin.
  expect(button().getAttribute("data-part")).toBe("pick-trigger");
  // What it says is one box of text (VoiceOver read a button whose words were in several of its flex items a letter past
  // its end); the caret is drawn, so no "▾" is in what it says.
  expect([...button().children].map((part) => part.getAttribute("data-part"))).toEqual(["pick-face", "pick-caret"]);
  expect([...button().children[0].children].map((part) => part.getAttribute("data-part"))).toEqual(["pick-label", "pick-summary"]);
  expect(button().children[1].tagName.toLowerCase()).toBe("svg");
  expect(button().getAttribute("aria-label")).toBe("App");
  expect(list()!.getAttribute("data-part")).toBe("pick-options");
  expect(list()!.closest('[data-part="pick-list"]')?.hasAttribute("popover")).toBe(true);
  expect(options()[1].querySelector('[data-part="pick-check"]')).not.toBeNull();
  expect(options()[0].hasAttribute("data-any")).toBe(true);
});

test.each(["{Enter}", " ", "{ArrowDown}"])("%s on the button opens the list with the focus in it", async (key) => {
  const { user } = setup();
  await user.tab();
  expect(focused()).toBe(button());
  await user.keyboard(key);
  expect(list()).not.toBeNull();
  expect(list()!.contains(focused())).toBe(true);
  expect(button().getAttribute("aria-expanded")).toBe("true");
  expect(button().hasAttribute("data-open")).toBe(true);
});

test("a click opens the list, and a click on the button again closes it", async () => {
  const { user } = setup();
  await user.click(button());
  expect(list()).not.toBeNull();
  await user.click(button());
  expect(list()).toBeNull();
});

test("the arrows, Home, End and typing move through the list", async () => {
  const { user } = setup();
  await user.tab();
  await user.keyboard("{Enter}");
  expect(focused()?.textContent).toBe("All");
  await user.keyboard("{ArrowDown}");
  expect(focused()?.textContent).toBe("Signal12");
  expect(focused()?.hasAttribute("data-highlighted")).toBe(true);
  await user.keyboard("{End}");
  expect(focused()?.textContent).toBe("WhatsApp40");
  await user.keyboard("{ArrowUp}");
  expect(focused()?.textContent).toBe("SMS3");
  await user.keyboard("{Home}");
  expect(focused()?.textContent).toBe("All");
  await user.keyboard("w");
  expect(focused()?.textContent).toBe("WhatsApp40");
});

test("several at once: Space and Enter tick a value, the list stays open, and each pick reports all that is chosen", async () => {
  const { user, onChoose } = setup();
  await user.tab();
  await user.keyboard("{Enter}{ArrowDown} ");
  expect(onChoose).toHaveBeenLastCalledWith(["signal"]);
  expect(list()).not.toBeNull();
  await user.keyboard("{ArrowDown}{Enter}");
  expect(onChoose).toHaveBeenLastCalledWith(["signal", "sms"]);
  expect(list()).not.toBeNull();
  const ticked = [...options()].filter((option) => option.querySelector('[data-part="pick-check"][data-selected]')).map((option) => option.textContent);
  expect(ticked).toEqual(["Signal12", "SMS3"]);
  expect(options()[0].hasAttribute("data-selected")).toBe(false);
  expect(button()).toHaveProperty("textContent", "App 2 chosen");
  // Ticking one off reports the rest.
  await user.keyboard("{ArrowUp} ");
  expect(onChoose).toHaveBeenLastCalledWith(["sms"]);
  expect(onChoose).toHaveBeenCalledTimes(3);
});

test("several at once: picking the any option clears the choice and closes the list, the focus back on its button", async () => {
  const { user, onChoose } = setup({ chosen: ["sms", "whatsapp"] });
  await user.click(button());
  await user.click(options()[0]);
  expect(onChoose).toHaveBeenCalledExactlyOnceWith([]);
  expect(list()).toBeNull();
  expect(options()).toHaveLength(0);
  await left();
  await user.keyboard("{Enter}{Home} ");
  expect(list()).toBeNull();
  expect(focused()).toBe(button());
  // Nothing was chosen, so there was nothing to clear.
  expect(onChoose).toHaveBeenCalledTimes(1);
});

test("the any option is chosen while nothing else is", async () => {
  const { user } = setup();
  await user.click(button());
  expect([...options()].map((option) => option.hasAttribute("data-selected"))).toEqual([true, false, false, false]);
});

test("one only: a pick closes the list, with the focus back on its button, and reports that one", async () => {
  const { user, onChoose } = setup({ multiple: false, options: PEOPLE });
  await user.tab();
  await user.keyboard("{ArrowDown}{ArrowDown}{ArrowDown}{Enter}");
  expect(onChoose).toHaveBeenCalledExactlyOnceWith(["2"]);
  expect(list()).toBeNull();
  expect(focused()).toBe(button());
  expect(pickList("Person", "Bruno Placeholder")).toBe(button());
  await left();
  await user.keyboard(" {End} ");
  expect(onChoose).toHaveBeenLastCalledWith(["3"]);
  expect(list()).toBeNull();
});

test("one only: picking the any option clears the choice", async () => {
  const { user, onChoose } = setup({ multiple: false, options: PEOPLE, chosen: ["2"] });
  await user.tab();
  await user.keyboard("{Enter}");
  // It opens on what is chosen.
  expect(focused()?.textContent).toBe("Bruno Placeholder5");
  await user.keyboard("{Home}{Enter}");
  expect(onChoose).toHaveBeenCalledExactlyOnceWith([]);
  expect(list()).toBeNull();
  expect(pickList("Person", "Anyone")).toBe(button());
});

test("one only: the one chosen, picked again, clears the choice; picking the any option with nothing chosen reports nothing", async () => {
  const { user, onChoose } = setup({ multiple: false, options: PEOPLE, chosen: ["2"] });
  await user.click(button());
  await user.click(screen.getByRole("option", { name: /Bruno Placeholder/ }));
  expect(onChoose).toHaveBeenCalledExactlyOnceWith([]);
  expect(list()).toBeNull();
  expect(pickList("Person", "Anyone")).toBe(button());
  await left();
  await user.keyboard("{Enter}{Enter}");
  expect(onChoose).toHaveBeenCalledOnce();
  expect(list()).toBeNull();
});

test("one only, a setting's: the one chosen, picked again by a press or by Enter, keeps the choice", async () => {
  const { user, onChoose } = setup({ multiple: false, options: PEOPLE, chosen: ["2"], again: "keeps" });
  await user.click(button());
  await user.click(screen.getByRole("option", { name: /Bruno Placeholder/ }));
  expect(list()).toBeNull();
  await left();
  await user.keyboard("{Enter}");
  expect(list()).not.toBeNull();
  await user.keyboard("{Enter}");
  expect(list()).toBeNull();
  expect(onChoose).not.toHaveBeenCalled();
  expect(pickList("Person", "Bruno Placeholder")).toBe(button());
});

test("one only: Alt+ArrowUp closes the list keeping the choice, with nothing highlighted or the one chosen", async () => {
  const { user, onChoose } = setup({ multiple: false, options: PEOPLE, chosen: ["2"], search: "Find a person" });
  await user.click(button());
  // Opened by a press, the search takes the focus a moment later: typing before then types nowhere.
  await waitFor(() => expect(focused()).toBe(screen.getByRole("combobox", { name: "Find a person" })));
  await user.keyboard("zzz");
  expect(options()).toHaveLength(0);
  await user.keyboard("{Alt>}{ArrowUp}{/Alt}");
  expect(list()).toBeNull();
  expect(onChoose).not.toHaveBeenCalled();
  expect(pickList("Person", "Bruno Placeholder")).toBe(button());
  await left();
  await user.keyboard("{Enter}");
  expect(list()).not.toBeNull();
  await user.keyboard("{Alt>}{ArrowUp}{/Alt}");
  expect(list()).toBeNull();
  expect(onChoose).not.toHaveBeenCalled();
  expect(pickList("Person", "Bruno Placeholder")).toBe(button());
});

test("typing on the closed button picks nothing", async () => {
  const { user, onChoose } = setup({ multiple: false, options: PEOPLE });
  await user.tab();
  await user.keyboard("b");
  expect(onChoose).not.toHaveBeenCalled();
  expect(list()).toBeNull();
});

test("Escape closes the list without picking, the focus back on its button", async () => {
  const { user, onChoose } = setup();
  await user.tab();
  await user.keyboard("{Enter}{ArrowDown}{Escape}");
  expect(list()).toBeNull();
  expect(focused()).toBe(button());
  expect(onChoose).not.toHaveBeenCalled();
});

test("data-on marks the button while something is chosen", async () => {
  const { user } = setup();
  expect(button().hasAttribute("data-on")).toBe(false);
  await user.click(button());
  await user.click(options()[1]);
  expect(button().hasAttribute("data-on")).toBe(true);
  await user.click(options()[1]);
  expect(button().hasAttribute("data-on")).toBe(false);
});

test("while the options are read the list says Loading…, and None when there are none", async () => {
  const { user, rerender } = setup({ options: null });
  await user.click(button());
  expect(names()).toEqual(["All"]);
  expect(within(screen.getByRole("listbox").parentElement!).getByText("Loading…")).toBeTruthy();
  rerender([]);
  expect(screen.queryByText("Loading…")).toBeNull();
  expect(screen.getByText("None")).toBeTruthy();
  rerender(APPS);
  expect(names()).toEqual(["All", "Signal", "SMS", "WhatsApp"]);
  expect(screen.queryByText("None")).toBeNull();
});

test("the search narrows the options, ignoring case and accents, says the none words when nothing matches, and Enter takes the highlighted match", async () => {
  const { user, onChoose } = setup({ multiple: false, options: PEOPLE, search: "Find a person" });
  await user.tab();
  await user.keyboard("{Enter}");
  const field = screen.getByRole("combobox", { name: "Find a person" });
  expect(focused()).toBe(field);
  expect(field).toHaveProperty("placeholder", "Find a person");
  await user.keyboard("cleo");
  expect(names()).toEqual(["Cléo Example"]);
  await user.keyboard("{Backspace}{Backspace}{Backspace}{Backspace}O");
  // The any option is not a match: Enter takes a person.
  expect(names()).toEqual(["Bruno Placeholder", "Cléo Example"]);
  expect(document.querySelector("[data-highlighted]")?.textContent).toBe("Bruno Placeholder5");
  await user.keyboard("{ArrowDown}");
  expect(document.querySelector("[data-highlighted]")?.textContent).toBe("Cléo Example2");
  expect(focused()).toBe(field);
  await user.keyboard("{Backspace}zz");
  expect(names()).toEqual([]);
  expect(screen.getByText("None by that name")).toBeTruthy();
  await user.keyboard("{Backspace}{Backspace}ada{Enter}");
  expect(onChoose).toHaveBeenCalledExactlyOnceWith(["1"]);
  expect(list()).toBeNull();
  expect(focused()).toBe(button());
  // Closed, the search is emptied: open again, every option is there.
  await left();
  await user.keyboard("{Enter}");
  expect(screen.getByRole("combobox", { name: "Find a person" })).toHaveProperty("value", "");
  expect(names()).toEqual(["Anyone", "Ada Sample", "Bruno Placeholder", "Cléo Example"]);
});

test("a closed list holds no options, though its button has had the focus and it has been open", async () => {
  const { user } = setup();
  await user.tab();
  expect(options()).toHaveLength(0);
  await user.keyboard("{Enter}");
  expect(options()).toHaveLength(4);
  await user.keyboard("{Escape}");
  expect(options()).toHaveLength(0);
  expect(document.querySelectorAll('[role="option"]')).toHaveLength(0);
});

const MANY = Array.from({ length: 5000 }, (_, i): PickOption => ({ value: String(i + 1), label: `Ada Sample ${i + 1}`, detail: "1" }));

test(`a list of 5,000 opens with a window of them (past ${WINDOWED}), and End, Home and the arrows reach any of them`, async () => {
  const { user, onChoose } = setup({ multiple: false, options: MANY });
  expect(options()).toHaveLength(0);
  await user.tab();
  await user.keyboard("{Enter}");
  expect(options().length).toBeGreaterThan(5);
  expect(options().length).toBeLessThan(60);
  expect(names()[0]).toBe("Anyone");
  // Every option says where it stands among them all.
  expect(options()[1].getAttribute("aria-posinset")).toBe("2");
  expect(options()[1].getAttribute("aria-setsize")).toBe("5001");
  await user.keyboard("{End}");
  expect(focused()?.textContent).toBe("Ada Sample 50001");
  expect(options().length).toBeLessThan(60);
  await user.keyboard("{ArrowUp}");
  expect(focused()?.textContent).toBe("Ada Sample 49991");
  await user.keyboard("{Home}");
  expect(focused()?.textContent).toBe("Anyone");
  await user.keyboard("{End}{ArrowUp}{Enter}");
  expect(onChoose).toHaveBeenCalledExactlyOnceWith(["4999"]);
  expect(options()).toHaveLength(0);
});

test("a list of 5,000 narrows by its search to a match deep in it", async () => {
  const { user, onChoose } = setup({ multiple: false, options: MANY, search: "Find a person" });
  await user.tab();
  await user.keyboard("{Enter}");
  expect(options().length).toBeLessThan(60);
  await user.keyboard("Sample 4321");
  expect(names()).toEqual(["Ada Sample 4321"]);
  await user.keyboard("{Enter}");
  expect(onChoose).toHaveBeenCalledExactlyOnceWith(["4321"]);
  expect(options()).toHaveLength(0);
});

test("a label hidden: the button shows the summary alone, and the label still names the button and the list", async () => {
  const onChoose = vi.fn<(chosen: string[]) => void>();
  const { container } = render(
    <PickList label="Bars by" hideLabel summary="By week" options={[{ value: "day", label: "By day" }, { value: "week", label: "By week" }]} any="Auto" multiple={false} chosen={["week"]} onChoose={onChoose} />,
  );
  const user = userEvent.setup();
  const trigger = pickList("Bars by", "By week");
  expect(trigger.textContent).toBe("Bars byBy week");
  expect(trigger.querySelector('[data-part="pick-label"]')!.hasAttribute("hidden")).toBe(true);
  expect(trigger.querySelector('[data-part="pick-summary"]')!.textContent).toBe("By week");
  await user.click(trigger);
  expect(screen.getByRole("listbox", { name: "Bars by" })).toBe(list());
  expect(names()).toEqual(["Auto", "By day", "By week"]);
  expect((await axe.run(container, { rules: { "color-contrast": { enabled: false } } })).violations).toEqual([]);
  await user.click(screen.getByRole("option", { name: "Auto" }));
  expect(onChoose).toHaveBeenCalledExactlyOnceWith([]);
});

test("axe finds nothing wrong, closed or open", async () => {
  const { user, container } = setup({ search: "Find an app" });
  const check = async () => (await axe.run(container, { rules: { "color-contrast": { enabled: false } } })).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html).join(" | ")}`);
  expect(await check()).toEqual([]);
  await user.click(button());
  expect(await check()).toEqual([]);
});
