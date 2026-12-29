// @vitest-environment jsdom
// Another app's call record in the chat (CallRecord.tsx): its length given in the seam's NumberField, in an inline form
// that Enter saves and Escape (in the field or on its buttons) puts away without the key reaching the page; the focus
// handed back to the line's first button by every way out of the form, and by No answer and Remove taking their own
// button away; a button saving stays a stop. The saves are stand-ins (changeChip.ts), the record the test's own.

import "life-archive/sdk/testingDom.ts";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { useState } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { TimelineMessage } from "./archive.ts";
import type { CallRecordState } from "./callRecords.ts";
import { CallRecord } from "./CallRecord.tsx";
import { saveCallAnswered, saveCallLength } from "./changeChip.ts";

vi.mock("./changeChip.ts", () => ({ saveCallLength: vi.fn(), saveCallAnswered: vi.fn() }));

/** Two frames: the focus is handed on once the page has settled. */
const settled = () => act(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));

/** A call record from Ada Sample in a one-to-one chat, its app saying nothing of how long it was. */
const MESSAGE: TimelineMessage = {
  id: 41,
  platform: "wechat",
  conversation: { id: 7, type: "direct", title: null, marketplace: false },
  sentAt: Date.UTC(2026, 2, 14, 18, 30),
  fromSelf: false,
  sender: "Ada Sample",
  type: "call",
  text: null,
  unsent: false,
  callSeconds: null,
  callLengthGiven: false,
  callNote: "",
  callAnswer: null,
  attachments: [],
  reactions: [],
};

const NO_LENGTH: CallRecordState = { callSeconds: null, callLengthGiven: false, callNote: "", callAnswer: null };

/** What a save resolves to, set by the test, and the record it leaves. */
let setRecord: (record: CallRecordState) => void = () => {};
/** Each save waits for the test to let it finish, so a test can look while it saves. */
let finish: (() => void) | null = null;
const waiting = <T,>(after: CallRecordState, value: T) =>
  new Promise<T>((done) => {
    finish = () => {
      setRecord(after);
      done(value);
    };
  });

function Harness({ start }: { start: CallRecordState }) {
  const [record, set] = useState(start);
  setRecord = set;
  return (
    <main>
      <button type="button">Before</button>
      <div className="message__body">
        <CallRecord message={MESSAGE} record={record} />
      </div>
    </main>
  );
}

/** The page's own keys (as the person panel's Escape hears them), to tell whether a key went past the form. */
const pageKeys: string[] = [];
const hear = (event: KeyboardEvent) => pageKeys.push(event.key);
beforeEach(() => {
  pageKeys.length = 0;
  window.addEventListener("keydown", hear);
  vi.mocked(saveCallLength).mockReset();
  vi.mocked(saveCallAnswered).mockReset();
});
afterEach(() => window.removeEventListener("keydown", hear));

const button = (name: string) => screen.getByRole("button", { name });
const minutes = () => screen.getByRole("textbox", { name: "Minutes" });
const focused = () => document.activeElement;

const noViolations = async () => {
  const result = await axe.run(document.body, { rules: { "color-contrast": { enabled: false } } });
  expect(result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html).join(", ")}`)).toEqual([]);
};

const setup = (start: CallRecordState = NO_LENGTH) => {
  render(<Harness start={start} />);
  return userEvent.setup();
};

test("Add length opens the minutes in place, named, its unit said after it, and the focus in it", async () => {
  const user = setup();
  await noViolations();
  await user.click(button("Add length"));
  await settled();
  expect(focused()).toBe(minutes());
  expect(minutes().getAttribute("aria-describedby")).toBeTruthy();
  expect(document.getElementById(minutes().getAttribute("aria-describedby")!)!.textContent).toBe("min");
  // Save waits for a whole number of minutes.
  expect((button("Save") as HTMLButtonElement).disabled).toBe(true);
  await noViolations();
});

test("Enter saves the minutes as typed, and the focus goes to the line's Edit once the form has gone", async () => {
  vi.mocked(saveCallLength).mockImplementation(() => waiting({ ...NO_LENGTH, callSeconds: 25 * 60, callLengthGiven: true }, { callSeconds: 25 * 60, callLengthGiven: true }));
  const user = setup();
  await user.click(button("Add length"));
  await settled();
  await user.keyboard("25{Enter}");
  expect(saveCallLength).toHaveBeenCalledWith(41, expect.any(String), { callSeconds: null, callLengthGiven: false }, 25);
  // While it saves, its buttons stay stops, aria-disabled; the focus stays in the field.
  expect(button("Cancel").getAttribute("aria-disabled")).toBe("true");
  expect(focused()).toBe(minutes());
  await act(async () => finish!());
  await settled();
  expect(screen.queryByRole("textbox", { name: "Minutes" })).toBeNull();
  expect(focused()).toBe(button("Edit"));
});

test("Save pressed hands the focus to the line as the form goes", async () => {
  vi.mocked(saveCallLength).mockImplementation(() => waiting({ ...NO_LENGTH, callSeconds: 600, callLengthGiven: true }, { callSeconds: 600, callLengthGiven: true }));
  const user = setup();
  await user.click(button("Add length"));
  await user.keyboard("10");
  await user.click(button("Save"));
  await act(async () => finish!());
  await settled();
  expect(focused()).toBe(button("Edit"));
});

test("Escape in the field puts the form away unsaved, the focus back on Add length, and the key goes no further", async () => {
  const user = setup();
  await user.click(button("Add length"));
  await settled();
  await user.keyboard("12{Escape}");
  await settled();
  expect(screen.queryByRole("textbox", { name: "Minutes" })).toBeNull();
  expect(focused()).toBe(button("Add length"));
  expect(saveCallLength).not.toHaveBeenCalled();
  expect(pageKeys).not.toContain("Escape");
});

test("Escape on one of the form's buttons puts it away too, and goes no further", async () => {
  const user = setup();
  await user.click(button("Add length"));
  await settled();
  // Save is disabled while the box is empty, so the next stop is Cancel.
  await user.tab();
  expect(focused()).toBe(button("Cancel"));
  await user.keyboard("{Escape}");
  await settled();
  expect(screen.queryByRole("textbox", { name: "Minutes" })).toBeNull();
  expect(focused()).toBe(button("Add length"));
  expect(pageKeys).not.toContain("Escape");
});

test("Cancel puts the form away, the focus back on the line's first button", async () => {
  const user = setup();
  await user.click(button("Add length"));
  await settled();
  await user.tab();
  expect(focused()).toBe(button("Cancel"));
  await user.keyboard("{Enter}");
  await settled();
  expect(focused()).toBe(button("Add length"));
});

test("Remove takes your length away, the focus going to Add length", async () => {
  const given = { ...NO_LENGTH, callSeconds: 20 * 60, callLengthGiven: true };
  vi.mocked(saveCallLength).mockImplementation(() => waiting(NO_LENGTH, { callSeconds: null, callLengthGiven: false }));
  const user = setup(given);
  await user.click(button("Edit"));
  await settled();
  expect((minutes() as HTMLInputElement).value).toBe("20");
  await user.tab();
  await user.tab();
  expect(focused()).toBe(button("Remove"));
  await user.keyboard("{Enter}");
  expect(saveCallLength).toHaveBeenCalledWith(41, expect.any(String), { callSeconds: 1200, callLengthGiven: true }, null);
  expect(focused()).toBe(button("Remove"));
  await act(async () => finish!());
  await settled();
  expect(focused()).toBe(button("Add length"));
});

test("No answer stays a stop while it saves, then hands the focus to the Remove that takes it away", async () => {
  vi.mocked(saveCallAnswered).mockImplementation(() => waiting({ ...NO_LENGTH, callAnswer: "missed" }, { answer: "missed" } as never));
  const user = setup();
  await user.tab();
  await user.tab();
  await user.tab();
  expect(focused()).toBe(button("No answer"));
  await user.keyboard("{Enter}");
  expect(saveCallAnswered).toHaveBeenCalledWith({ kind: "record", id: 41 }, expect.any(String), "missed", { callSeconds: null, callLengthGiven: false, callAnswer: null });
  expect(button("No answer").getAttribute("aria-disabled")).toBe("true");
  expect(focused()).toBe(button("No answer"));
  // A second press while it saves does nothing.
  await user.keyboard("{Enter}");
  expect(saveCallAnswered).toHaveBeenCalledTimes(1);
  await act(async () => finish!());
  await settled();
  expect(focused()).toBe(button("Remove"));
  expect(focused()!.getAttribute("title")).toBe("Take your No answer away");
  await noViolations();
});

test("Remove of your No answer, where its app gives a length of its own, leaves the line with nothing to change: the focus goes to the line", async () => {
  const missed = { ...NO_LENGTH, callSeconds: 300, callAnswer: "missed" as const };
  vi.mocked(saveCallAnswered).mockImplementation(() => waiting({ ...missed, callAnswer: "answered" }, {} as never));
  const user = setup(missed);
  await user.click(button("Remove"));
  expect(saveCallAnswered).toHaveBeenCalledWith({ kind: "record", id: 41 }, expect.any(String), "answered", expect.anything());
  await act(async () => finish!());
  await settled();
  expect(screen.queryByRole("button", { name: /Remove|Add length|Edit/ })).toBeNull();
  expect(focused()!.tagName).toBe("P");
  expect(focused()!.textContent).toContain("5 min");
});
