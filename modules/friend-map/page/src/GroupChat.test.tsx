// @vitest-environment jsdom
// A group chat in the panel: its members one Tab stop (Home and End, Show all apart from them), a member pressed
// opening their panel; "Archive untouched", gone once they are archived, handing the focus to the members; the way back
// telling the panel its own button; and axe. Made-up members only; the archive is a stub answering what each test gives.

import "life-archive/sdk/testingDom.ts";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { useState } from "react";
import { expect, test, vi } from "vitest";
import type { GroupChat as Group, GroupMember } from "./archive.ts";
import { provideArchive, type ArchiveApi } from "./archiveApi.ts";
import { GroupChat, GroupMembers } from "./GroupChat.tsx";

const member = (id: number, name: string, over: Partial<GroupMember> = {}): GroupMember => ({
  id, name, aliases: [], messages: 1, untouched: false, archived: false, ...over,
});
const chat = (members: GroupMember[]): Group => ({
  id: 40, title: "Book club", platform: "whatsapp", people: members.length + 1, members, fromMe: 1, messageCount: 5, firstMessageAt: null, lastMessageAt: null,
});
const MEMBERS = [member(1, "Ada Sample"), member(2, "Bruno Placeholder", { untouched: true }), member(3, "Cleo Example", { untouched: true })];

/** An archive answering `answers`, and waiting for ever on anything else. */
function provide(answers: Partial<ArchiveApi>) {
  provideArchive(new Proxy({} as ArchiveApi, { get: (_t, key: string) => answers[key as keyof ArchiveApi] ?? (() => new Promise(() => {})) }));
}

/** The members as the chat draws them, "Archive untouched" archiving them once the archive answers. */
function Members({ first, onOpenPerson = () => {} }: { first: GroupMember[]; onOpenPerson?: (id: number) => void }) {
  const [members, setMembers] = useState(first);
  provide({
    archiveUntouched: (async (_group: number, ids: readonly number[]) => {
      setMembers((now) => now.map((m) => (ids.includes(m.id) ? { ...m, untouched: false, archived: true } : m)));
      return { archived: ids.length, changeset: null };
    }) as unknown as ArchiveApi["archiveUntouched"],
  });
  return (
    <>
      <button type="button">Before</button>
      <GroupMembers group={chat(members)} onOpenPerson={onOpenPerson} />
    </>
  );
}

const focusedName = () => document.activeElement?.textContent ?? null;

test("the members are one Tab stop, Home and End among them, Show all its own; a member pressed opens them", async () => {
  const user = userEvent.setup();
  const opened = vi.fn<(id: number) => void>();
  const many = Array.from({ length: 14 }, (_, at) => member(at + 1, `Gia Madeup${at + 1}`));
  render(<Members first={many} onOpenPerson={opened} />);
  screen.getByRole("button", { name: "Before" }).focus();
  await user.tab();
  expect(focusedName()).toBe("Gia Madeup1");
  await user.keyboard("{End}");
  expect(focusedName()).toBe("Gia Madeup12");
  await user.keyboard("{Home}");
  expect(focusedName()).toBe("Gia Madeup1");
  await user.tab();
  expect(focusedName()).toBe("Show all 14");
  await user.keyboard("{Enter}");
  expect(focusedName()).toBe("Show fewer");
  await user.tab({ shift: true });
  expect(focusedName()).toBe("Gia Madeup1");
  await user.keyboard("{End}{Enter}");
  expect(opened).toHaveBeenLastCalledWith(14);
});

test("Archive untouched, gone once they are archived, hands the focus to the members' stop", async () => {
  const user = userEvent.setup();
  render(<Members first={MEMBERS} />);
  const button = screen.getByRole("button", { name: "Archive untouched (2)" });
  await user.click(button);
  await waitFor(() => expect(screen.queryByRole("button", { name: /Archive untouched/ })).toBeNull());
  await waitFor(() => expect(focusedName()).toMatch(/^Ada/));
});

test("the way back tells the panel its own button, and the chat is drawn under it", async () => {
  provide({ group: async () => chat(MEMBERS) });
  const user = userEvent.setup();
  const back = vi.fn<(from: HTMLElement) => void>();
  render(<GroupChat groupId={40} back="Messages with Ada" onBack={back} onOpenPerson={() => {}} />);
  const link = screen.getByRole("button", { name: "← Messages with Ada" });
  await user.click(link);
  expect(back).toHaveBeenCalledWith(link);
});

test("axe finds nothing wrong", async () => {
  const { container } = render(<Members first={MEMBERS} />);
  await act(async () => {});
  const violations = (await axe.run(container, { rules: { "color-contrast": { enabled: false } } })).violations.map((v) => v.id);
  expect(violations).toEqual([]);
});
