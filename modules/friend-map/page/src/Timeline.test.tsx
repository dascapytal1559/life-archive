// @vitest-environment jsdom
// The chat's own buttons (Timeline.tsx) never drop the focus: "Older messages" and "Load all" stay stops while a page
// loads (aria-disabled, a second press doing nothing), "Load all" hands the focus to its Stop and Stop back to it, and
// a button that leaves with everything loaded hands it to the chat's box, a region of its own named "Messages" and one
// Tab stop. The archive is a stand-in serving made-up messages from Ada Sample a page at a time, each page waiting for
// the test to let it come.

import "life-archive/sdk/testingDom.ts";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { beforeEach, expect, test } from "vitest";
import type { CatchUp, GroupPerson, TimelineMessage, TimelinePage } from "./archive.ts";
import { provideArchive, type ArchiveApi } from "./archiveApi.ts";
import { Timeline } from "./Timeline.tsx";

/** Two frames: the focus is handed on once the page has settled. */
const settled = () => act(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));

const message = (id: number): TimelineMessage => ({
  id,
  platform: "signal",
  conversation: { id: 3, type: "direct", title: null, marketplace: false },
  sentAt: Date.UTC(2026, 0, 1) + id * 60_000,
  fromSelf: id % 2 === 0,
  sender: "Ada Sample",
  type: "text",
  text: `Made-up message ${id}`,
  unsent: false,
  callSeconds: null,
  callLengthGiven: false,
  callNote: "",
  callAnswer: null,
  attachments: [],
  reactions: [],
});

/** The pages asked for, in order, each waiting to be let through with what it holds. */
let asked: Array<{ page: { before?: string; limit: number }; answer: (page: TimelinePage) => void }> = [];
const archive = {
  timeline: (_person: number, page: { before?: string; limit: number }) => new Promise<TimelinePage>((answer) => asked.push({ page, answer })),
} as unknown as ArchiveApi;
provideArchive(archive);

/**
 * Lets the page last asked for come, with these messages, and an older page after it or none. Those asked before it are
 * dropped: StrictMode draws the chat twice, and the first draw's page is abandoned.
 */
const answer = async (ids: number[], nextBefore: string | null, total?: number) => {
  const next = asked.pop()!;
  asked = [];
  await act(async () => next.answer({ messages: ids.map(message), nextBefore, total }));
};

beforeEach(() => {
  asked = [];
});

const button = (name: string) => screen.getByRole("button", { name });
const focused = () => document.activeElement;
const chat = () => screen.getByRole("region", { name: "Messages" });

const noViolations = async () => {
  const result = await axe.run(document.body, { rules: { "color-contrast": { enabled: false } } });
  expect(result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html).join(", ")}`)).toEqual([]);
};

/** A person's chat, its first page (the newest two) come, an older page to follow. */
const setup = async () => {
  render(
    <main>
      <Timeline title="Events" source={{ person: 1, groups: false }} version="1" />
    </main>,
  );
  const user = userEvent.setup();
  await answer([20, 19], "b1");
  return user;
};

test("the chat's box is a region named Messages, a Tab stop of its own", async () => {
  await setup();
  expect(chat().tabIndex).toBe(0);
  expect(chat().className).toBe("timeline__scroller");
  await noViolations();
});

test("Older messages stays a stop while its page loads, and hands the focus to the chat once the oldest is in", async () => {
  const user = await setup();
  button("Older messages").focus();
  await user.keyboard("{Enter}");
  expect(asked.map((a) => a.page.before)).toEqual(["b1"]);
  const loading = button("Loading…");
  expect(loading.getAttribute("aria-disabled")).toBe("true");
  expect(focused()).toBe(loading);
  // A second press while it loads asks for nothing more.
  await user.keyboard("{Enter}");
  expect(asked).toHaveLength(1);
  await noViolations();
  // A page with more behind it: the button is back, the focus still on it.
  await answer([18, 17], "b2");
  expect(focused()).toBe(button("Older messages"));
  await user.keyboard("{Enter}");
  await answer([16], null);
  await settled();
  expect(screen.queryByRole("button", { name: /Older messages|Loading/ })).toBeNull();
  expect(focused()).toBe(chat());
});

test("Load all hands the focus to its Stop, and Stop back to Load all", async () => {
  const user = await setup();
  button("Load all").focus();
  await user.keyboard("{Enter}");
  await settled();
  expect(focused()).toBe(button("Stop"));
  expect(screen.getByRole("status").textContent).toContain("Stop");
  await user.keyboard("{Enter}");
  await settled();
  expect(focused()).toBe(button("Load all"));
});

test("Load all done while its Stop has the focus hands it to the chat, all of it loaded", async () => {
  const user = await setup();
  button("Load all").focus();
  await user.keyboard("{Enter}");
  await settled();
  expect(focused()).toBe(button("Stop"));
  await answer([18, 17], "b2", 5);
  expect(focused()).toBe(button("Stop"));
  await answer([16], null);
  await settled();
  expect(screen.queryByRole("button", { name: /Stop|Load all|Older messages/ })).toBeNull();
  expect(focused()).toBe(chat());
});

test("Load all stays a stop, aria-disabled, while an older page loads, and does nothing then", async () => {
  const user = await setup();
  button("Older messages").focus();
  await user.keyboard("{Enter}");
  button("Load all").focus();
  expect(button("Load all").getAttribute("aria-disabled")).toBe("true");
  await user.keyboard("{Enter}");
  expect(asked).toHaveLength(1);
  expect(focused()).toBe(button("Load all"));
  await answer([18], "b2");
  expect(button("Load all").hasAttribute("aria-disabled")).toBe(false);
});

// The chat's own events: one deleted (gone from the archive's next answer) with the focus on its bubble.

const ADA: GroupPerson = { id: 1, name: "Ada Sample", aliases: [] };
const hangout = (id: number, day: string, note: string): CatchUp => ({ id, day, time: "19:30", trip: null, hours: 2, note, others: 0, people: [{ ...ADA, involvement: 100 }] });
const DINNER = hangout(31, "2026-02-02", "Dinner");
const LUNCH = hangout(32, "2026-02-02", "Lunch");
const PICNIC = hangout(33, "2026-02-03", "Picnic");

/** Ada's chat with these hangouts in it, all of it loaded; `again` draws it with others. */
const withHangouts = async (list: CatchUp[]) => {
  const chatOf = (now: CatchUp[]) => (
    <main>
      <Timeline title="Events" source={{ person: 1, groups: false }} version="1" catchUps={{ list: now, person: ADA }} />
    </main>
  );
  const view = render(chatOf(list));
  await answer([20, 19], null);
  return { again: (now: CatchUp[]) => view.rerender(chatOf(now)) };
};
const bubbleOf = (note: string) => screen.getAllByRole("button", { name: /^Hangout/ }).find((bubble) => bubble.textContent?.includes(note))!;

test("a hangout that leaves the chat with the focus on it hands the focus to its day's + event", async () => {
  const { again } = await withHangouts([DINNER, LUNCH, PICNIC]);
  bubbleOf("Lunch").focus();
  again([DINNER, PICNIC]);
  await settled();
  expect(focused()).toBe(document.querySelector('[data-day="2026-02-02"] .timeline__add-catch-up'));
});

test("one that takes its day with it hands the focus to the chat; one the focus is not on moves nothing", async () => {
  const { again } = await withHangouts([DINNER, PICNIC]);
  bubbleOf("Picnic").focus();
  again([DINNER]);
  await settled();
  expect(focused()).toBe(chat());
  // Dinner leaves while the focus is on the chat: it stays there.
  again([]);
  await settled();
  expect(focused()).toBe(chat());
});

test("a button the focus is not on leaves without moving the focus", async () => {
  const user = await setup();
  await user.click(button("Older messages"));
  screen.getByRole("heading", { name: "Events" }).setAttribute("tabindex", "-1");
  screen.getByRole("heading", { name: "Events" }).focus();
  await answer([18], null);
  await settled();
  expect(focused()).toBe(screen.getByRole("heading", { name: "Events" }));
});
