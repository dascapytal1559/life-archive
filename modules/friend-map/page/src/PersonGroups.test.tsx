// @vitest-environment jsdom
// A person's group chats: the break-link button keeping the focus while it saves (aria-disabled, not disabled, a
// second press doing nothing), another row's taking its press meanwhile, its name and state once saved; the row of the
// group chat just left by its way back taking the focus once the list is drawn again (the heading, when that row is not
// listed), and not once the focus has gone elsewhere; and axe. Made-up groups only; the archive is a stub answering what each test gives it.

import "life-archive/sdk/testingDom.ts";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { useState } from "react";
import { expect, test, vi } from "vitest";
import type { PersonGroup } from "./archive.ts";
import { provideArchive, type ArchiveApi } from "./archiveApi.ts";
import { PersonGroups, UNLINK_LABEL, UNLINKED_LABEL } from "./PersonGroups.tsx";

const group = (id: number, title: string): PersonGroup => ({
  id, title, platform: "whatsapp", people: 4, fromThem: 2, fromMe: 1, lastMessageAt: null, namedBy: [], unlinked: false,
});
const GROUPS = ["Book club", "Climbing", "Choir", "Allotment", "Running", "Chess", "Pottery"].map((title, at) => group(at + 1, title));
const WHO = { id: 9, name: "Ada Sample", aliases: [] };

/** An archive answering `answers`, and waiting for ever on anything else. */
function provide(answers: Partial<ArchiveApi>) {
  provideArchive(new Proxy({} as ArchiveApi, { get: (_t, key: string) => answers[key as keyof ArchiveApi] ?? (() => new Promise(() => {})) }));
}

function Groups({ focusGroup = null, startAll = false, groups = GROUPS.slice(0, 3) }: { focusGroup?: number | null; startAll?: boolean; groups?: PersonGroup[] }) {
  const [open, setOpen] = useState(true);
  const [all, setAll] = useState(startAll);
  const [loaded] = useState(() => {
    let give: (groups: PersonGroup[]) => void = () => {};
    const promise = new Promise<PersonGroup[]>((done) => (give = done));
    return { promise, give };
  });
  provide({ groups: () => loaded.promise, setGroupUnlinked: saving.call as ArchiveApi["setGroupUnlinked"] });
  return (
    <>
      <button type="button">Elsewhere</button>
      <button type="button" onClick={() => loaded.give(groups)}>Load</button>
      <PersonGroups person={WHO} open={open} onToggle={setOpen} all={all} onAll={setAll} focusGroup={focusGroup} onOpen={() => {}} />
    </>
  );
}

/** The unlink request, held until the test lets it answer. */
const saving = {
  answer: (_unlinked: boolean) => {},
  call: vi.fn((_person: number, _group: number, _unlinked: boolean) => new Promise<{ unlinked: boolean; changeset: null }>((done) => {
    saving.answer = (now) => done({ unlinked: now, changeset: null });
  })),
};

/** The list's answer arriving. */
const load = async () => {
  await act(async () => screen.getByRole("button", { name: "Load" }).click());
  await screen.findByRole("button", { name: /Book club/ });
};

test("the break-link button keeps the focus while it saves, a second press doing nothing; then says it is unlinked", async () => {
  saving.call.mockClear();
  const user = userEvent.setup();
  render(<Groups />);
  await load();
  const link = screen.getAllByRole("button", { name: UNLINK_LABEL })[0];
  expect(link.getAttribute("aria-pressed")).toBe("false");
  link.focus();
  await user.keyboard("{Enter}");
  expect(link.getAttribute("aria-disabled")).toBe("true");
  expect(link.hasAttribute("disabled")).toBe(false);
  expect(document.activeElement).toBe(link);
  await user.keyboard("{Enter}");
  expect(saving.call).toHaveBeenCalledTimes(1);
  expect(saving.call).toHaveBeenLastCalledWith(WHO.id, 1, true);
  await act(async () => saving.answer(true));
  await waitFor(() => expect(link.hasAttribute("aria-disabled")).toBe(false));
  expect(link.getAttribute("aria-pressed")).toBe("true");
  expect(link.getAttribute("aria-label")).toBe(UNLINKED_LABEL);
  expect(document.activeElement).toBe(link);
});

test("while one group's break-link button saves, another's still takes its press", async () => {
  saving.call.mockClear();
  const user = userEvent.setup();
  render(<Groups />);
  await load();
  const [bookClub, climbing] = screen.getAllByRole("button", { name: UNLINK_LABEL });
  await user.click(bookClub!);
  const first = saving.answer;
  await user.click(climbing!);
  expect(saving.call.mock.calls).toEqual([[WHO.id, 1, true], [WHO.id, 2, true]]);
  expect([bookClub!.getAttribute("aria-disabled"), climbing!.getAttribute("aria-disabled")]).toEqual(["true", "true"]);
  await act(async () => {
    first(true);
    saving.answer(true);
  });
  await waitFor(() => expect([bookClub!.getAttribute("aria-pressed"), climbing!.getAttribute("aria-pressed")]).toEqual(["true", "true"]));
});

test("drawn again after a group chat's way back,that group's row takes the focus once the list has loaded", async () => {
  render(<Groups focusGroup={2} />);
  expect(document.activeElement).toBe(document.body);
  await load();
  await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: /Climbing/ })));
});

test("a row past the first few: listed with Show all kept, it takes the focus; not listed, Group chats' heading does", async () => {
  const first = render(<Groups focusGroup={7} startAll groups={GROUPS} />);
  await load();
  await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: /Pottery/ })));
  first.unmount();
  render(<Groups focusGroup={7} groups={GROUPS} />);
  await load();
  await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: /Group chats/ })));
});

test("the focus moved elsewhere before the list loads stays there", async () => {
  render(<Groups focusGroup={2} />);
  const elsewhere = screen.getByRole("button", { name: "Elsewhere" });
  elsewhere.focus();
  await load();
  await act(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
  expect(document.activeElement).toBe(elsewhere);
});

test("axe finds nothing wrong", async () => {
  const { container } = render(<Groups />);
  await load();
  const violations = (await axe.run(container, { rules: { "color-contrast": { enabled: false } } })).violations.map((v) => v.id);
  expect(violations).toEqual([]);
});
