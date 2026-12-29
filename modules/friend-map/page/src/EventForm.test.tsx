// @vitest-environment jsdom
// Add event's form (EventForm.tsx) and the people on an event (EventPeople.tsx), on made-up people: the form taking the
// focus as it opens; its kinds one Tab stop (the seam's Segmented), the arrows choosing, the form and the focus staying
// as the fields change; Escape cancelling it and going no further, unless something inside used it; hours and the
// unnamed others as the seam's NumberField, Enter in one saving; "No time" handing the focus to the hour; Save and
// Delete keeping the focus while saving; the box to add someone (the seam's Finder), a pick putting them on and
// emptying the box, Enter never submitting; the With line one Tab stop, a × handing the focus on; a call chip's
// choices one Tab stop on the one marked, a choice or Escape closing them and the focus back on the ▾; and axe.

import "life-archive/sdk/testingDom.ts";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { AccountSummary, CatchUp, GroupPerson, PersonSummary } from "./archive.ts";
import { provideArchive, type ArchiveApi } from "./archiveApi.ts";
import { newEvent, type EventStart } from "./eventDrafts.ts";
import { EventForm } from "./EventForm.tsx";

const saves = vi.hoisted(() => ({
  saveCatchUp: vi.fn<(input: unknown, id?: number) => Promise<boolean>>(async () => true),
  saveCall: vi.fn<(input: unknown, id?: number) => Promise<boolean>>(async () => true),
  convertToCall: vi.fn(async () => true),
  convertToCatchUp: vi.fn(async () => true),
  removeCatchUp: vi.fn(async () => true),
  removeCall: vi.fn(async () => true),
}));
vi.mock("./eventSaves.ts", () => saves);

const HANA: GroupPerson = { id: 1, name: "Hana Sample", aliases: [] };
const EVERYONE = [
  { id: 1, name: "Hana Sample", aliases: [], archived: null },
  { id: 2, name: "Hugo Example", aliases: ["Hu"], archived: null },
  { id: 3, name: "Hal Proxy", aliases: [], archived: "2026-01-02" },
  { id: 4, name: "Iris Demo", aliases: [], archived: null },
];
const account = (id: number, platform: string, displayName: string): AccountSummary =>
  ({ id, platform, displayName, handle: null, link: "manual", messageCount: 0, directMessageCount: 0, groupMessageCount: 0, lastMessageAt: null }) as unknown as AccountSummary;
const ACCOUNTS: Record<number, AccountSummary[]> = {
  1: [account(11, "phone", "Hana Sample"), account(12, "whatsapp", "Hana S")],
  2: [account(21, "messenger", "Hugo Example"), account(22, "signal", "Hugo E")],
  4: [],
};

beforeEach(() => {
  provideArchive({
    people: async () => ({ people: EVERYONE, me: null, tags: [] }),
    person: async (id: number) => ({ ...EVERYONE.find((p) => p.id === id), accounts: ACCOUNTS[id] ?? [] }) as unknown as PersonSummary,
    calls: async () => [],
  } as unknown as ArchiveApi);
});
afterEach(() => vi.clearAllMocks());

/**
 * The form drawn between two buttons of the page's, its closing counted, and Escape as a window listener hears it;
 * once it has taken the focus as it opens.
 */
async function setup(start: EventStart = newEvent(HANA), onDelete?: () => Promise<boolean>) {
  const onDone = vi.fn();
  const heard = vi.fn();
  // An Escape that reaches the window at all (`reached`: the person panel's listener of today hears every one), and
  // one that reaches it unused (`heard`: what a listener asking pageKey acts on).
  const reached = vi.fn();
  const listen = (event: KeyboardEvent) => {
    if (event.key !== "Escape") return;
    reached();
    if (!event.defaultPrevented) heard();
  };
  window.addEventListener("keydown", listen);
  const view = render(
    <>
      <button type="button">Before</button>
      <EventForm start={start} onDone={onDone} onDelete={onDelete} />
      <button type="button">After</button>
    </>,
  );
  await waitFor(() => expect(focused()?.getAttribute("data-checked")).toBe(""));
  return { user: userEvent.setup(), onDone, heard, reached, view, stop: () => window.removeEventListener("keydown", listen) };
}

const focused = () => document.activeElement;
const box = () => screen.getByRole("combobox", { name: /Add someone/ });
/** A hangout chip's ×, by its person's name. */
const off = (name: string) => screen.getByRole("button", { name: `Take ${name} off this hangout` });
const aHangout = (people: CatchUp["people"]): EventStart => ({
  kind: "hangout",
  id: 9,
  hangout: { day: "2026-03-02", time: "19:30", trip: null, hours: 2, note: "", people, others: 0 },
});

async function noViolations(container: HTMLElement) {
  const result = await axe.run(container, { rules: { "color-contrast": { enabled: false } } });
  expect(result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html).join(" | ")}`)).toEqual([]);
}

test("takes the focus as it opens, on the kind chosen; the kinds are one named radio group, one Tab stop", async () => {
  const { user } = await setup();
  const kinds = screen.getByRole("radiogroup", { name: "What kind of event" });
  expect(kinds.getAttribute("data-part")).toBe("event-kind");
  expect(within(kinds).getAllByRole("radio").map((r) => r.textContent)).toEqual(["Call", "Hangout"]);
  await waitFor(() => expect(focused()).toBe(within(kinds).getByRole("radio", { name: "Hangout" })));
  await user.tab({ shift: true });
  expect(focused()?.textContent).toBe("Before");
  await user.tab();
  expect(focused()?.textContent).toBe("Hangout");
  await user.tab();
  expect(focused()).toBe(screen.getByRole("checkbox", { name: "Several days" }));
});

test("an arrow chooses the other kind at once: its fields come, the form and the focus stay", async () => {
  const { user } = await setup();
  const form = screen.getByRole("form", { name: "Add event" });
  await waitFor(() => expect(focused()?.textContent).toBe("Hangout"));
  await user.keyboard("{ArrowLeft}");
  expect(screen.getByRole("radio", { name: "Call" }).getAttribute("aria-checked")).toBe("true");
  expect(screen.getByRole("radio", { name: "Call" }).hasAttribute("data-checked")).toBe(true);
  expect(screen.getByRole("textbox", { name: "How long it lasted: minutes, or h:mm" })).toBeTruthy();
  expect(screen.queryByRole("textbox", { name: "Hours" })).toBeNull();
  expect(screen.getByRole("form", { name: "Add event" })).toBe(form);
  expect(focused()).toBe(screen.getByRole("radio", { name: "Call" }));
  expect(screen.getByRole("button", { name: "Add call" })).toBeTruthy();
  await user.keyboard("{ArrowRight}");
  expect(focused()).toBe(screen.getByRole("radio", { name: "Hangout" }));
  expect(screen.getByRole("textbox", { name: "Hours" })).toBeTruthy();
});

test("changing an event, the kinds say the other makes it one, and the button says so", async () => {
  const { user } = await setup(aHangout([{ ...HANA, involvement: 100 }]), async () => true);
  const kinds = screen.getByRole("radiogroup", { name: "What kind of event: the other makes it one" });
  expect(within(kinds).getByRole("radio", { name: "Call" }).getAttribute("title")).toBe("Make it a call");
  expect(screen.getByRole("button", { name: "Delete" })).toBeTruthy();
  await waitFor(() => expect(focused()?.textContent).toBe("Hangout"));
  await user.keyboard("{ArrowLeft}");
  expect(screen.getByRole("button", { name: "Save as call" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Delete" })).toBeNull();
});

test("Escape anywhere in it cancels it, and goes no further", async () => {
  const { user, onDone, heard, reached, stop } = await setup();
  await waitFor(() => expect(focused()?.textContent).toBe("Hangout"));
  await user.keyboard("{Escape}");
  expect(onDone).toHaveBeenCalledTimes(1);
  expect(reached).not.toHaveBeenCalled();
  screen.getByRole("checkbox", { name: "Several days" }).focus();
  await user.keyboard("{Escape}");
  expect(onDone).toHaveBeenCalledTimes(2);
  screen.getByRole("textbox", { name: "Hours" }).focus();
  await user.keyboard("{Escape}");
  expect(onDone).toHaveBeenCalledTimes(3);
  expect(heard).not.toHaveBeenCalled();
  stop();
});

test("hours and the unnamed others are number fields; Enter in one saves the hangout as typed", async () => {
  const { user, onDone } = await setup();
  const hours = screen.getByRole("textbox", { name: "Hours" });
  expect((hours as HTMLInputElement).value).toBe("1");
  const others = screen.getByRole("textbox", { name: "Others there, unnamed" });
  await user.clear(others);
  await user.type(others, "3");
  await user.clear(hours);
  await user.type(hours, "2.5{Enter}");
  expect(saves.saveCatchUp).toHaveBeenCalledTimes(1);
  expect(saves.saveCatchUp.mock.calls[0]![0]).toMatchObject({ hours: 2.5, others: 3, personIds: [1] });
  await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
});

test("hours over the most, or others not whole, cannot be saved", async () => {
  const { user } = await setup();
  const hours = screen.getByRole("textbox", { name: "Hours" });
  await user.clear(hours);
  await user.type(hours, "9999");
  expect((screen.getByRole("button", { name: "Add hangout" }) as HTMLButtonElement).disabled).toBe(true);
  await user.clear(hours);
  await user.type(hours, "2");
  const others = screen.getByRole("textbox", { name: "Others there, unnamed" });
  await user.clear(others);
  await user.type(others, "1.5");
  expect((screen.getByRole("button", { name: "Add hangout" }) as HTMLButtonElement).disabled).toBe(true);
});

test("No time takes the time off and hands the focus to the hour", async () => {
  const { user } = await setup(aHangout([{ ...HANA, involvement: 100 }]));
  const noTime = screen.getByRole("button", { name: "No time" });
  noTime.focus();
  await user.keyboard("{Enter}");
  expect(screen.queryByRole("button", { name: "No time" })).toBeNull();
  await waitFor(() => expect(focused()).toBe(within(screen.getByRole("group", { name: "Time it started (if you like)" })).getByRole("textbox", { name: "Hour" })));
});

test("Save keeps the focus while it saves, said to be unavailable, and pressing it again does nothing", async () => {
  let finish = (_done: boolean) => {};
  saves.saveCatchUp.mockImplementationOnce(() => new Promise<boolean>((resolve) => (finish = resolve)));
  const remove = vi.fn(async () => true);
  const { user, onDone } = await setup(aHangout([{ ...HANA, involvement: 100 }]), remove);
  const save = screen.getByRole("button", { name: "Save" });
  save.focus();
  await user.keyboard("{Enter}");
  expect(save.getAttribute("aria-disabled")).toBe("true");
  expect(screen.getByRole("button", { name: "Delete" }).getAttribute("aria-disabled")).toBe("true");
  // Not disabled outright, which a browser (not jsdom) would drop the focus from.
  expect((save as HTMLButtonElement).disabled).toBe(false);
  expect((screen.getByRole("button", { name: "Delete" }) as HTMLButtonElement).disabled).toBe(false);
  expect(focused()).toBe(save);
  await user.keyboard("{Enter}");
  expect(saves.saveCatchUp).toHaveBeenCalledTimes(1);
  // Delete, meanwhile, does nothing either.
  await user.click(screen.getByRole("button", { name: "Delete" }));
  expect(remove).not.toHaveBeenCalled();
  finish(false);
  await waitFor(() => expect(save.hasAttribute("aria-disabled")).toBe(false));
  expect(save.isConnected).toBe(true);
  expect(onDone).not.toHaveBeenCalled();
});

test("the box to add someone: a pick puts them on and empties the box, the focus kept, the form not submitted", async () => {
  const { user, onDone } = await setup();
  const add = box();
  expect(add.getAttribute("data-part")).toBe("people-add-input");
  await user.click(add);
  await user.type(add, "Hu");
  const list = await screen.findByRole("listbox");
  expect(within(list).getAllByRole("option").map((o) => o.getAttribute("aria-label") ?? o.textContent)).toEqual(["Hugo Example / Hu"]);
  await user.keyboard("{Enter}");
  expect(saves.saveCatchUp).not.toHaveBeenCalled();
  expect(onDone).not.toHaveBeenCalled();
  expect((add as HTMLInputElement).value).toBe("");
  expect(focused()).toBe(add);
  expect(off("Hugo Example")).toBeTruthy();
  // An archived person is offered after the rest, said to be archived.
  await user.type(add, "Ha");
  const archived = await screen.findByRole("option", { name: "Hal Proxy, archived" });
  expect(archived.textContent).toBe("Hal Proxy, archived");
  await user.keyboard("{Enter}");
  await user.keyboard("{Enter}");
  expect(saves.saveCatchUp).not.toHaveBeenCalled();
});

test("Escape with the box's list open closes the list alone; again, it cancels the form", async () => {
  const { user, onDone, heard, stop } = await setup();
  await user.click(box());
  await user.type(box(), "Hu");
  await screen.findByRole("listbox");
  await user.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByRole("listbox")).toBeNull());
  expect(onDone).not.toHaveBeenCalled();
  await user.keyboard("{Escape}");
  expect(onDone).toHaveBeenCalledTimes(1);
  expect(heard).not.toHaveBeenCalled();
  stop();
});

test("the With line is one Tab stop, the arrows along its ×s; a × hands the focus to the chip beside, the last to the box", async () => {
  const { user } = await setup(aHangout([{ ...HANA, involvement: 100 }, { id: 2, name: "Hugo Example", aliases: [], involvement: 100 }, { id: 4, name: "Iris Demo", aliases: [], involvement: 100 }]));
  expect(screen.getByRole("group", { name: "With" })).toBeTruthy();
  screen.getByRole("checkbox", { name: "Several days" }).focus();
  // Past the date and the time box (hour, minutes, am or pm), No time and Hours.
  for (let i = 0; i < 7; i++) await user.tab();
  expect(focused()).toBe(off("Hana Sample"));
  await user.keyboard("{ArrowRight}");
  expect(focused()).toBe(off("Hugo Example"));
  await user.tab();
  expect(focused()).toBe(box());
  await user.tab({ shift: true });
  expect(focused()).toBe(off("Hugo Example"));
  await user.keyboard("{Enter}");
  await waitFor(() => expect(focused()).toBe(off("Iris Demo")));
  await user.keyboard("{Enter}");
  await waitFor(() => expect(focused()).toBe(off("Hana Sample")));
  await user.keyboard("{Enter}");
  await waitFor(() => expect(focused()).toBe(box()));
  expect(screen.queryByRole("button", { name: /off this hangout/ })).toBeNull();
});

/** Opens a new call's form and puts Hugo on it, whose chip then opens on his usual account. */
async function aCallWithHugo() {
  const given = await setup();
  const { user } = given;
  await waitFor(() => expect(focused()?.textContent).toBe("Hangout"));
  await user.keyboard("{ArrowLeft}");
  await user.click(box());
  await user.type(box(), "Hugo");
  await screen.findByRole("option", { name: "Hugo Example / Hu" });
  await user.keyboard("{Enter}");
  await screen.findByRole("button", { name: "What the call was on with Hugo Example: Messenger" });
  return given;
}

test("a call chip's ▾ says what it is on and opens its choices; a person put on opens theirs, on their usual one", async () => {
  await aCallWithHugo();
  const toggle = screen.getByRole("button", { name: "What the call was on with Hugo Example: Messenger" });
  expect(toggle.getAttribute("aria-expanded")).toBe("true");
  const choices = screen.getByRole("group", { name: "Hugo Example on" });
  expect(toggle.getAttribute("aria-controls")).toBe(choices.closest(".call-on")!.id);
  expect(within(choices).getAllByRole("button").map((b) => [b.textContent, b.getAttribute("aria-pressed")])).toEqual([
    ["MessengerHugo Example", "true"],
    ["SignalHugo E", "false"],
  ]);
  expect(focused()).toBe(box());
});

test("the choices are one Tab stop, on the one marked; a choice closes them and the focus goes back to the ▾", async () => {
  const { user, onDone } = await aCallWithHugo();
  await user.tab({ shift: true });
  expect(focused()?.textContent).toBe("MessengerHugo Example");
  expect(focused()?.getAttribute("aria-pressed")).toBe("true");
  await user.keyboard("{ArrowRight}");
  expect(focused()?.textContent).toBe("SignalHugo E");
  // Out to the With line (its one stop, the first chip's ▾: Hana's, whose panel it is) and back: the Tab stop is
  // again on the one marked.
  await user.tab({ shift: true });
  expect(focused()).toBe(screen.getByRole("button", { name: /^What the call was on with Hana Sample/ }));
  await user.tab();
  expect(focused()?.textContent).toBe("MessengerHugo Example");
  await user.keyboard("{ArrowRight}{Enter}");
  expect(screen.queryByRole("group", { name: "Hugo Example on" })).toBeNull();
  await waitFor(() => expect(focused()).toBe(screen.getByRole("button", { name: "What the call was on with Hugo Example: Signal" })));
  expect(onDone).not.toHaveBeenCalled();
});

test("Escape in the choices closes them alone, the focus back on the ▾", async () => {
  const { user, onDone, heard, stop } = await aCallWithHugo();
  await user.tab({ shift: true });
  await user.keyboard("{Escape}");
  expect(screen.queryByRole("group", { name: "Hugo Example on" })).toBeNull();
  await waitFor(() => expect(focused()).toBe(screen.getByRole("button", { name: "What the call was on with Hugo Example: Messenger" })));
  expect(onDone).not.toHaveBeenCalled();
  expect(heard).not.toHaveBeenCalled();
  stop();
});

test("Escape on an open chip's ▾ closes its choices alone; on a closed one, it cancels the form", async () => {
  const { user, onDone, heard, stop } = await aCallWithHugo();
  const toggle = screen.getByRole("button", { name: "What the call was on with Hugo Example: Messenger" });
  toggle.focus();
  await user.keyboard("{Escape}");
  expect(toggle.getAttribute("aria-expanded")).toBe("false");
  expect(screen.queryByRole("group", { name: "Hugo Example on" })).toBeNull();
  expect(onDone).not.toHaveBeenCalled();
  await user.keyboard("{Enter}");
  expect(screen.getByRole("group", { name: "Hugo Example on" })).toBeTruthy();
  expect(focused()).toBe(toggle);
  await user.keyboard("{Enter}{Escape}");
  expect(onDone).toHaveBeenCalledTimes(1);
  expect(heard).not.toHaveBeenCalled();
  stop();
});

test("someone with no account that carries calls is offered the apps", async () => {
  const { user } = await setup();
  await waitFor(() => expect(focused()?.textContent).toBe("Hangout"));
  await user.keyboard("{ArrowLeft}");
  await user.click(box());
  await user.type(box(), "Iris");
  await screen.findByRole("option", { name: "Iris Demo" });
  await user.keyboard("{Enter}");
  const choices = await screen.findByRole("group", { name: "Iris Demo on" });
  await waitFor(() => expect(within(choices).getByRole("button", { pressed: true }).textContent).toBe("Phone"));
  expect(within(choices).getAllByRole("button").length).toBe(10);
});

test("axe finds nothing wrong: a hangout's form, its box's list open, and a call's with a chip's choices open", async () => {
  const { user, view } = await setup();
  await waitFor(() => expect(focused()?.textContent).toBe("Hangout"));
  await noViolations(view.container);
  await user.click(box());
  await user.type(box(), "Hu");
  await screen.findByRole("listbox");
  await noViolations(document.body);
  await user.keyboard("{Escape}");
  view.unmount();
  const call = await aCallWithHugo();
  await noViolations(call.view.container);
});
