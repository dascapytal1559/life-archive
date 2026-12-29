// @vitest-environment jsdom
// The chat behind a Messages row (Chat.tsx), its read stood in for, as the core's drawer tests held it while the core
// drew it: opened at the row's content id, its first page asked once as it opens, named by its title, its app and
// whether it is a group under it, drawn in the core's frame (its way back to the row); and a message's words, a call
// and its attachments by kind, in its bubbles. What the drawer offers ("Show the chat") is viewer.test.ts's and the
// core's drawer tests'.

import "life-archive/sdk/testingDom.ts";
import { render, screen, within } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import type { TimelineMessage } from "../contract.ts";
import type { ChatPage } from "../wire.ts";
import { Chat } from "./Chat.tsx";
import { fetchChat } from "./chats.ts";

vi.mock("./chats.ts", () => ({ fetchChat: vi.fn(), fetchDayChats: vi.fn(), fetchDayChat: vi.fn() }));
afterEach(() => vi.clearAllMocks());

/** A made-up message of the chat, minute `n` of 7 March 2026. */
const message = (n: number, fromSelf: boolean, extra: Partial<TimelineMessage> = {}): TimelineMessage =>
  ({
    id: 40 + n,
    sentAt: Date.UTC(2026, 2, 7, 9, n),
    fromSelf,
    sender: fromSelf ? null : "Ada Sample",
    type: "text",
    text: `made-up line ${n}`,
    unsent: false,
    callSeconds: null,
    callNote: null,
    attachments: [],
    reactions: [],
    conversation: { id: 3, type: "group", title: "Climbing crew" },
    ...extra,
  }) as unknown as TimelineMessage;

const PAGE: ChatPage = {
  conversation: { id: 3, platform: "signal", app: "Signal", type: "group", title: "Climbing crew" },
  messages: [message(1, false), message(2, true, { type: "call", text: null, callSeconds: 0 }), message(3, false, { text: null, attachments: [{ id: 9, type: "image", like: false, missing: false }] } as never)],
  before: null,
  after: null,
  focus: 41,
};

test("opens at the row's content id, asked once, named by its title, its app and its kind under it", async () => {
  vi.mocked(fetchChat).mockResolvedValue(PAGE);
  render(<Chat id={41} onClose={() => {}} />);
  const chat = await screen.findByRole("dialog", { name: "Climbing crew" });
  expect(chat.textContent).toContain("Signal · group chat");
  expect(fetchChat).toHaveBeenCalledOnce();
  expect(vi.mocked(fetchChat).mock.calls[0]!.slice(0, 2)).toEqual([41, {}]);
  expect(within(chat).getByRole("button", { name: "Back to the row" })).toBeTruthy();
});

test("draws who said what: his own at the right, a call in words, an attachment by its kind, the message it opened at ringed", async () => {
  vi.mocked(fetchChat).mockResolvedValue(PAGE);
  const { container } = render(<Chat id={41} onClose={() => {}} />);
  await screen.findByText("made-up line 1");
  const messages = [...container.ownerDocument.querySelectorAll(".msg")];
  expect(messages.map((m) => m.className)).toEqual(["msg msg--them msg--focus", "msg msg--self", "msg msg--them"]);
  expect(messages[0]!.querySelector(".msg__sender")!.textContent).toBe("Ada Sample");
  expect(messages[1]!.querySelector(".msg__call")!.textContent).toBe("Call, not answered");
  expect(messages[2]!.querySelector(".msg__chip")!.textContent).toBe("image");
});
