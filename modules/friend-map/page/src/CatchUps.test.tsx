// @vitest-environment jsdom
// A person's hangouts and the chat's events (CatchUps.tsx), on made-up people: the focus never left on nothing. Add
// event opens the form, which takes the focus, and its closing (Cancel, Escape, a save) hands it back to Add event; Edit
// opens a row's form in its place and its closing goes back to the row's Edit; a row's Delete hands the focus to the row
// that takes its place, else the one before, else the heading; a hangout's or a logged call's bubble in the chat and
// "+ event" on a day get it back as their form closes; and axe.

import "life-archive/sdk/testingDom.ts";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { useState } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { CatchUp, GroupPerson, LoggedCall, PersonCall, PersonSummary } from "./archive.ts";
import { provideArchive, type ArchiveApi } from "./archiveApi.ts";
import { CatchUpsField, ChatCatchUp, ChatLoggedCall, NewChatEvent } from "./CatchUps.tsx";
import { Call } from "./Timeline.tsx";

const saves = vi.hoisted(() => ({
  saveCatchUp: vi.fn(async () => true),
  saveCall: vi.fn(async () => true),
  convertToCall: vi.fn(async () => true),
  convertToCatchUp: vi.fn(async () => true),
  removeCatchUp: vi.fn<(catchUp: CatchUp) => Promise<boolean>>(async () => true),
  removeCall: vi.fn(async () => true),
}));
vi.mock("./eventSaves.ts", () => saves);

const HANA: GroupPerson = { id: 1, name: "Hana Sample", aliases: [] };
const HUGO = { id: 2, name: "Hugo Example", aliases: [], involvement: 100 };
const hangout = (id: number, day: string, note = ""): CatchUp => ({
  id, day, time: "19:30", trip: null, hours: 2, note, others: 0, people: [{ ...HANA, involvement: 100 }, HUGO],
});
const THREE = [hangout(31, "2026-03-03", "Dinner"), hangout(32, "2026-03-02", "Lunch"), hangout(33, "2026-03-01", "Picnic")];

beforeEach(() => {
  provideArchive({
    people: async () => ({ people: [], me: null, tags: [] }),
    person: async (id: number) => ({ id, name: "Hugo Example", aliases: [], accounts: [] }) as unknown as PersonSummary,
    calls: async () => [],
    loggedCall: async (id: number): Promise<LoggedCall> => ({
      id, at: Date.UTC(2026, 2, 2, 9, 30), durationSeconds: 1500, note: "",
      people: [{ person: HANA, accountId: null, platform: "phone", involvement: 100 }],
    }) as unknown as LoggedCall,
  } as unknown as ArchiveApi);
});
afterEach(() => vi.clearAllMocks());

const focused = () => document.activeElement;

/** The person's hangouts as the panel holds them: the list its own, so a Delete takes a row away. */
function field(first: CatchUp[] = THREE, open = true) {
  function Panel() {
    const [list, setList] = useState(first);
    const [isOpen, setOpen] = useState(open);
    saves.removeCatchUp.mockImplementation(async (gone) => {
      setList((now) => now.filter((c) => c.id !== gone.id));
      return true;
    });
    return <CatchUpsField person={HANA} catchUps={list} open={isOpen} onToggle={setOpen} onOpenPerson={() => {}} />;
  }
  const view = render(<Panel />);
  return { user: userEvent.setup(), view };
}

const kindChosen = () => screen.getByRole("radio", { checked: true });
const rowOf = (note: string) => screen.getAllByRole("listitem").find((li) => within(li).queryByText(note))!;

test("Add event opens the form, which takes the focus; Cancel and Escape hand it back to Add event", async () => {
  const { user } = field();
  const add = screen.getByRole("button", { name: "Add event" });
  add.focus();
  await user.keyboard("{Enter}");
  expect(screen.queryByRole("button", { name: "Add event" })).toBeNull();
  await waitFor(() => expect(focused()).toBe(kindChosen()));
  await user.click(screen.getByRole("button", { name: "Cancel" }));
  await waitFor(() => expect(focused()).toBe(screen.getByRole("button", { name: "Add event" })));
  await user.keyboard("{Enter}");
  await waitFor(() => expect(focused()).toBe(kindChosen()));
  await user.keyboard("{Escape}");
  await waitFor(() => expect(focused()).toBe(screen.getByRole("button", { name: "Add event" })));
});

test("a hangout added: the form goes and the focus goes back to Add event", async () => {
  const { user } = field();
  screen.getByRole("button", { name: "Add event" }).focus();
  await user.keyboard("{Enter}");
  await waitFor(() => expect(focused()).toBe(kindChosen()));
  const add = screen.getByRole("button", { name: "Add hangout" });
  add.focus();
  await user.keyboard("{Enter}");
  expect(saves.saveCatchUp).toHaveBeenCalledTimes(1);
  await waitFor(() => expect(focused()).toBe(screen.getByRole("button", { name: "Add event" })));
});

test("Edit opens the row's form in its place, with the focus; its closing goes back to that row's Edit", async () => {
  const { user } = field();
  const second = rowOf("Lunch");
  within(second).getByRole("button", { name: "Edit" }).focus();
  await user.keyboard("{Enter}");
  expect(screen.getByRole("form", { name: "Change this hangout" })).toBeTruthy();
  await waitFor(() => expect(focused()).toBe(kindChosen()));
  await user.keyboard("{Escape}");
  await waitFor(() => expect(focused()).toBe(within(rowOf("Lunch")).getByRole("button", { name: "Edit" })));
});

test("a row's Delete hands the focus to the row that takes its place, then the one before, then the heading", async () => {
  const { user } = field(THREE.slice(0, 2));
  within(rowOf("Dinner")).getByRole("button", { name: "Delete" }).focus();
  await user.keyboard("{Enter}");
  expect(saves.removeCatchUp).toHaveBeenCalledWith(THREE[0]);
  await waitFor(() => expect(screen.getAllByRole("listitem").length).toBe(1));
  await waitFor(() => expect(focused()).toBe(within(rowOf("Lunch")).getByRole("button", { name: "Edit" })));
  within(rowOf("Lunch")).getByRole("button", { name: "Delete" }).focus();
  await user.keyboard("{Enter}");
  await waitFor(() => expect(screen.queryAllByRole("listitem").length).toBe(0));
  await waitFor(() => expect(focused()).toBe(screen.getByRole("button", { name: /Hangouts · 0/ })));
});

test("the last of three rows deleted hands the focus to the one before", async () => {
  const { user } = field();
  within(rowOf("Picnic")).getByRole("button", { name: "Delete" }).focus();
  await user.keyboard("{Enter}");
  await waitFor(() => expect(screen.getAllByRole("listitem").length).toBe(2));
  await waitFor(() => expect(focused()).toBe(within(rowOf("Lunch")).getByRole("button", { name: "Edit" })));
});

test("a hangout's bubble in the chat opens the form in its place; its closing hands the focus back to the bubble", async () => {
  const user = userEvent.setup();
  render(<ChatCatchUp catchUp={THREE[0]!} personId={HANA.id} />);
  const bubble = screen.getByRole("button", { name: /^Hangout/ });
  bubble.focus();
  await user.keyboard("{Enter}");
  await waitFor(() => expect(focused()).toBe(kindChosen()));
  expect(screen.getByRole("button", { name: "Delete" })).toBeTruthy();
  await user.keyboard("{Escape}");
  await waitFor(() => expect(focused()).toBe(screen.getByRole("button", { name: /^Hangout/ })));
});

test("a logged call's bubble loads the call, opens its form with the focus, and gets the focus back as it closes", async () => {
  const user = userEvent.setup();
  const call = { id: 41, at: Date.UTC(2026, 2, 2, 9, 30), durationSeconds: 1500, platform: "phone", people: 1, others: 0, involvement: 100, note: "" } as unknown as PersonCall;
  render(<ChatLoggedCall call={call} />);
  screen.getByRole("button", { name: /^Call/ }).focus();
  await user.keyboard("{Enter}");
  await screen.findByRole("form", { name: "Change this call" });
  await waitFor(() => expect(focused()).toBe(kindChosen()));
  expect(kindChosen().textContent).toBe("Call");
  await user.click(screen.getByRole("button", { name: "Cancel" }));
  await waitFor(() => expect(focused()).toBe(screen.getByRole("button", { name: /^Call/ })));
});

test("a logged call with no time says none in the chat; one with a time says it", () => {
  const call = { id: 41, at: Date.UTC(2026, 2, 1, 13, 0), durationSeconds: 1500, platform: "phone", people: 1, others: 0, involvement: 100, note: "" } as unknown as PersonCall;
  const { unmount } = render(<ChatLoggedCall call={{ ...call, untimed: true }} />);
  expect(screen.getByRole("button", { name: /^Call/ }).textContent).toMatch(/^Call · 25 min/);
  unmount();
  render(<ChatLoggedCall call={call} />);
  expect(screen.getByRole("button", { name: /^Call/ }).textContent).toMatch(/^Call · \d{1,2}:\d{2}\s?[ap]m · 25 min/);
});

test("a logged call with no time says none in an account's own chat either; one with a time says it", () => {
  const call = { id: 41, at: Date.UTC(2026, 2, 1, 13, 0), durationSeconds: 1500, platform: "phone", people: 1, others: 0, involvement: 100, note: "", direction: "outgoing", answered: true } as unknown as PersonCall;
  const meta = (container: HTMLElement) => container.querySelector(".message__meta")!.textContent;
  const { container, unmount } = render(<Call call={{ ...call, untimed: true }} />);
  expect(meta(container)).toBe("You called");
  unmount();
  const timed = render(<Call call={call} />);
  expect(meta(timed.container)).toMatch(/^\d{1,2}:\d{2}\s?[ap]m · You called$/i);
});

test("+ event on a day opens the form for that day; its closing hands the focus back to + event", async () => {
  const user = userEvent.setup();
  render(<NewChatEvent person={HANA} day="2026-03-02" />);
  screen.getByRole("button", { name: "+ event" }).focus();
  await user.keyboard("{Enter}");
  await waitFor(() => expect(focused()).toBe(kindChosen()));
  expect((screen.getByLabelText("Date") as HTMLInputElement).value).toBe("2026-03-02");
  await user.keyboard("{Escape}");
  await waitFor(() => expect(focused()).toBe(screen.getByRole("button", { name: "+ event" })));
});

test("axe finds nothing wrong: the list, a row's form open, and the chat's bubble", async () => {
  const { user, view } = field();
  const results = async (container: HTMLElement) =>
    (await axe.run(container, { rules: { "color-contrast": { enabled: false } } })).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html).join(" | ")}`);
  expect(await results(view.container)).toEqual([]);
  within(rowOf("Dinner")).getByRole("button", { name: "Edit" }).focus();
  await user.keyboard("{Enter}");
  await waitFor(() => expect(focused()).toBe(kindChosen()));
  expect(await results(view.container)).toEqual([]);
  view.unmount();
  const chat = render(<ChatCatchUp catchUp={THREE[0]!} personId={HANA.id} />);
  expect(await results(chat.container)).toEqual([]);
});
