// @vitest-environment jsdom
// Events' Sources (SourcesView.tsx): what only a hover said before is a Tip now, reached by the pointer, the focus and a
// tap, and a screen reader's description of its thing: why a source fails and since when (or its live state) on its
// status, its description on its name, the exact time on how long ago it synced, and all it brought where the cell
// cuts it short; what the page already says is no Tip and no title; and axe, at rest and with a note shown.

import "../ui/testing/setup.ts";
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { SourceRow, SourcesAnswer } from "../sourcesWire.ts";
import { instantText } from "../sources/format.ts";
import { SourcesView } from "./SourcesView.tsx";

const NOW = Date.UTC(2026, 10, 17, 9, 0);
const HOUR = 3_600_000;

const row = (over: Partial<SourceRow>): SourceRow => ({
  connector: "chat-export",
  label: "Chat export",
  description: "",
  platform: null,
  way: "job",
  runner: null,
  note: null,
  cadence: { kind: "every", ms: 6 * HOUR },
  overdueAfterMs: 12 * HOUR,
  lastOkAt: NOW - 3 * HOUR,
  failing: null,
  live: null,
  enabled: true,
  brought: [],
  waitingWork: [],
  overdue: false,
  ...over,
});

const ANSWER: SourcesAnswer = {
  at: NOW,
  rows: [
    row({
      connector: "chat-export",
      label: "Chat export",
      description: "Reads the chat platform's exports as they land.",
      failing: { since: NOW - 2 * HOUR, error: "the export's token expired" },
      brought: [
        { kind: "message", count: 1200, words: { one: "message", many: "messages" } },
        { kind: "call", count: 30, words: { one: "call", many: "calls" } },
        { kind: "workout", count: 4, words: { one: "workout", many: "workouts" } },
      ],
    }),
    row({ connector: "call-log", label: "Call log", lastOkAt: null, brought: [{ kind: "call", count: 5, words: { one: "call", many: "calls" } }] }),
    row({
      connector: "live-chat",
      label: "Live chat",
      way: "server",
      description: "Keeps the chats in step while the server runs.",
      cadence: { kind: "messages-come" },
      overdueAfterMs: null,
      live: { state: "waiting", detail: "its service is not up", since: NOW - HOUR },
      waitingWork: [{ count: 12, words: { one: "message whose pictures wait to be read", many: "messages whose pictures wait to be read" } }],
    }),
  ],
};

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(ANSWER), { status: 200, headers: { "content-type": "application/json" } })));
});
afterEach(() => vi.unstubAllGlobals());

const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 40)));

async function setup() {
  const view = render(<SourcesView />);
  await screen.findByRole("table", { name: "Scheduled job on this computer" });
  return { user: userEvent.setup(), container: view.container };
}

/** The note describing `thing`. */
const noteOf = (thing: HTMLElement) => document.getElementById(thing.getAttribute("aria-describedby") ?? "")!;
const rowOf = (name: string) => screen.getAllByRole("row").find((el) => el.textContent?.startsWith(name))!;

test("a failing source's status says why and since when, on the pointer, the focus and a tap", async () => {
  const { user } = await setup();
  const status = within(rowOf("Chat export")).getByRole("button", { name: "Failing since 2 hours" });
  expect(status.className).toBe("c-status c-status--out");
  const note = noteOf(status);
  expect(note.textContent).toBe(`Failing since ${instantText(NOW - 2 * HOUR)}: the export's token expired`);
  expect(note.className).toBe("sources__why");
  expect(note.hasAttribute("data-open")).toBe(false);
  // The keyboard's focus (a press's focus shows nothing of itself): Tab from the sync's time before it.
  within(rowOf("Chat export")).getByRole("button", { name: "3 hours ago" }).focus();
  await user.tab();
  expect(document.activeElement).toBe(status);
  await settle();
  expect(note.hasAttribute("data-open")).toBe(true);
  await user.keyboard("{Escape}");
  await settle();
  expect(note.hasAttribute("data-open")).toBe(false);
  await user.pointer({ keys: "[TouchA]", target: status });
  await settle();
  expect(note.hasAttribute("data-open")).toBe(true);
});

test("a live source's status says its state's detail and since when", async () => {
  await setup();
  const status = within(rowOf("Live chat")).getByRole("button", { name: "Waiting for its service" });
  expect(status.className).toBe("c-status c-status--mild");
  expect(noteOf(status).textContent).toBe(`waiting since ${instantText(NOW - HOUR)}: its service is not up`);
});

test("what still waits for a source's module's work is said under its status, in the column a phone keeps", async () => {
  await setup();
  const status = within(rowOf("Live chat")).getAllByRole("cell")[3]!;
  expect(within(status).getByText("12 messages whose pictures wait to be read").className).toBe("sources__note");
  expect(within(rowOf("Call log")).getAllByRole("cell")[3]!.querySelector(".sources__note")).toBeNull();
});

test("a source's description on its name, the exact time on how long ago, all it brought where the cell cuts it", async () => {
  await setup();
  const chat = rowOf("Chat export");
  const name = within(chat).getByRole("button", { name: "Chat export" });
  expect(name.className).toBe("sources__name");
  expect(noteOf(name).textContent).toBe("Reads the chat platform's exports as they land.");
  const ago = within(chat).getByRole("button", { name: "3 hours ago" });
  expect(noteOf(ago).textContent).toBe(instantText(NOW - 3 * HOUR));
  // The whole list on one line, which the stylesheet cuts where its column ends, and whole again in its note.
  const brought = within(chat).getByRole("button", { name: /messages, 30 calls, 4 workouts$/ });
  expect(brought.className).toBe("sources__brought");
  expect(noteOf(brought).textContent).toBe(brought.textContent);
});

test("what the page already says carries no note: a status with nothing more, a sync never made, a short list, no description", async () => {
  const { container } = await setup();
  const log = rowOf("Call log");
  expect(within(log).queryAllByRole("button")).toEqual([]);
  expect(within(log).getAllByRole("cell").map((el) => el.textContent)).toEqual(["Call logcall-log", "every 6 hours", "never", "On schedule", "5 calls"]);
  expect(container.querySelectorAll("[title]").length).toBe(0);
});

test("axe finds nothing wrong, at rest and with a note shown", async () => {
  const { user, container } = await setup();
  const check = async () => (await axe.run(container, { rules: { "color-contrast": { enabled: false } } })).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html).join(" | ")}`);
  expect(await check()).toEqual([]);
  const status = within(rowOf("Chat export")).getByRole("button", { name: "Failing since 2 hours" });
  await user.click(status);
  await settle();
  expect(noteOf(status).hasAttribute("data-open")).toBe(true);
  expect(await check()).toEqual([]);
});

test("an answer that is not the list of sources (a page served with a 200) says the archive is unavailable, and the page does not break", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => new Response("<!doctype html><title>Sign in</title>", { status: 200, headers: { "content-type": "text/html" } })));
  render(<SourcesView />);
  expect(await screen.findByText("The archive is unavailable: the answer was not the list of sources")).toBeTruthy();
});

test("a read made earlier that lands after a later one is dropped: the page shows the latest", async () => {
  let landEarlier: (res: Response) => void = () => {};
  const fresh = () => new Response(JSON.stringify(ANSWER), { status: 200, headers: { "content-type": "application/json" } });
  const stale = { ...ANSWER, rows: ANSWER.rows.slice(0, 1) };
  const fetched = vi.fn(async () => fresh());
  fetched.mockImplementationOnce(() => new Promise<Response>((resolve) => (landEarlier = resolve)));
  vi.stubGlobal("fetch", fetched);
  render(<SourcesView />, { reactStrictMode: false });
  await act(async () => document.dispatchEvent(new Event("visibilitychange")));
  await screen.findByRole("table", { name: "Scheduled job on this computer" });
  const shown = screen.getAllByRole("row").length;
  await act(async () => landEarlier(new Response(JSON.stringify(stale), { status: 200, headers: { "content-type": "application/json" } })));
  await settle();
  expect(fetched).toHaveBeenCalledTimes(2);
  expect(screen.getAllByRole("row").length).toBe(shown);
});
