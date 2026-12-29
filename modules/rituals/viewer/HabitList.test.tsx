// @vitest-environment jsdom
// The habit list's editor (HabitList.tsx), its route stood in for: a due-by time is saved once, on leaving the box or
// Enter, never at each keystroke; a deliberate clear saves no due-by time; a time left half typed saves nothing and
// shows the time kept; and a change rituals made but could not list after it is said, and counted as made.

import "life-archive/sdk/testingDom.ts";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { HabitListAnswer, RitualsHabit } from "../wire.ts";
import { HabitList } from "./HabitList.tsx";

const YOGA: RitualsHabit & { revision: number } = { id: "yoga", field: "yoga", name: "Yoga", doing: null, measure: "tick", since: "2026-10-01", until: null, due_by: "22:00", journal: false, position: 0, revision: 3 };

let posts: unknown[];
let answer: HabitListAnswer;

beforeEach(() => {
  posts = [];
  answer = { state: "ok", habits: [{ ...YOGA, due_by: "23:00", revision: 4 }] };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method === "POST") posts.push(JSON.parse(init.body as string));
      const body: HabitListAnswer = init?.method === "POST" ? answer : { state: "ok", habits: [YOGA] };
      return { ok: true, json: async () => body } as Response;
    }),
  );
});

afterEach(() => vi.unstubAllGlobals());

async function open(onChanged = () => {}) {
  render(<HabitList open habits={[YOGA]} today="2026-10-15" onClose={() => {}} onChanged={onChanged} />);
  const box = (await screen.findByLabelText("Yoga is due by")) as HTMLInputElement;
  await waitFor(() => expect(box.value).toBe("22:00"));
  return box;
}

test("a due-by time typed is saved once, on leaving the box, never at each keystroke", async () => {
  const box = await open();
  fireEvent.change(box, { target: { value: "02:00" } });
  fireEvent.change(box, { target: { value: "23:00" } });
  expect(posts).toEqual([]);
  await act(async () => fireEvent.blur(box));
  expect(posts).toEqual([{ op: "change", id: "yoga", revision: 3, patch: { due_by: "23:00" } }]);
});

test("a due-by time cleared and Enter pressed saves none", async () => {
  const box = await open();
  fireEvent.change(box, { target: { value: "" } });
  await act(async () => fireEvent.keyDown(box, { key: "Enter" }));
  expect(posts).toEqual([{ op: "change", id: "yoga", revision: 3, patch: { due_by: null } }]);
});

test("a time left half typed saves nothing, and the box shows the time kept", async () => {
  const box = await open();
  Object.defineProperty(box, "validity", { value: { badInput: true } });
  fireEvent.change(box, { target: { value: "" } });
  await act(async () => fireEvent.blur(box));
  expect(posts).toEqual([]);
  expect(box.value).toBe("22:00");
});

test("a change rituals made but could not list after it is said, and counted as made", async () => {
  answer = { state: "saved", reason: "Saved, but the list could not be read after it (made-up). Close and reopen the list to see it." };
  const changed = vi.fn();
  const box = await open(changed);
  fireEvent.change(box, { target: { value: "23:00" } });
  await act(async () => fireEvent.blur(box));
  expect(await screen.findByRole("status")).toHaveProperty("textContent", answer.reason);
  expect(changed).toHaveBeenCalledTimes(1);
});
