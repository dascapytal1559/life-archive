// @vitest-environment jsdom
// The session behind an LLM row (Session.tsx), its route's answers made up and its fetch stood in for: drawn in the
// core's frame, named by its project's folder, its app and its turns under it; his prompts and the model's replies,
// a run of tool calls folded to their names, fenced code set apart, pictures counted; asked once at the row's own
// event as it opens, an earlier page only when asked for, at its offset; and a refusal said in the server's words.
// What the drawer offers ("Show the conversation") is viewer.test.ts's and the core's drawer tests'.

import "life-archive/sdk/testingDom.ts";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { SessionPage, SessionTurn } from "../wire.ts";
import { Session } from "./Session.tsx";

/** A turn of the made-up session, at minute `n` of 7 March 2026. */
const turn = (n: number, role: SessionTurn["role"], parts: SessionTurn["parts"], images = 0): SessionTurn => ({
  event: 100 + n,
  role,
  at: Date.UTC(2026, 2, 7, 9, n),
  model: role === "reply" ? "claude-opus-5-5" : null,
  images,
  parts,
});

/** The last two turns of a session of 42, opened at its reply (its first page, as the route answers it). */
const LAST: SessionPage = {
  session: { event: 100, project: "/home/sample/Projects/garden-planner", app: "Claude Code" },
  total: 42,
  offset: 40,
  turns: [
    turn(40, "prompt", [{ type: "text", text: "Plan the beds" }], 1),
    turn(41, "reply", [
      { type: "text", text: "Here is the plan:\n```\nbeds = 4\n```\nDone." },
      { type: "tool", name: "Read", input: "beds.md" },
      { type: "tool", name: "Read", input: "soil.md" },
      { type: "tool", name: "Edit", input: "plan.md" },
    ]),
  ],
  focus: 141,
};

/** The session's first page, from its start. */
const FIRST: SessionPage = { ...LAST, offset: 0, turns: Array.from({ length: 40 }, (_, n) => turn(n, n % 2 ? "reply" : "prompt", [{ type: "text", text: `Turn ${n}` }])), focus: null };

const asked: string[] = [];
let answer: (url: string) => Response;

beforeEach(() => {
  asked.length = 0;
  answer = (url) => new Response(JSON.stringify(url.includes("offset=0") ? FIRST : LAST), { status: 200 });
  vi.stubGlobal("fetch", vi.fn(async (url: string) => (asked.push(url), answer(url))));
  // What the frame's ways to more watch for, which jsdom lacks: nothing comes into view by itself here.
  vi.stubGlobal("IntersectionObserver", class { observe() {} disconnect() {} });
});
afterEach(() => vi.unstubAllGlobals());

test("draws the session in the core's frame: its project's folder, its app and turns, his prompts and the replies, tool calls folded, code apart, pictures counted", async () => {
  render(<Session id={141} onClose={() => {}} />);
  const dialog = await screen.findByRole("dialog", { name: "garden-planner" });
  expect(await within(dialog).findByText("Plan the beds")).toBeTruthy();
  expect(dialog.textContent).toContain("Claude Code · 42 turns");
  const turns = [...dialog.querySelectorAll(".turn")];
  expect(turns.map((one) => one.className)).toEqual(["turn turn--prompt", "turn turn--reply turn--focus"]);
  expect(turns[1]!.hasAttribute("data-focus")).toBe(true);
  expect(within(turns[0] as HTMLElement).getByText(/^You · /)).toBeTruthy();
  expect(within(turns[1] as HTMLElement).getByText(/^claude-opus-5-5 · /)).toBeTruthy();
  expect(dialog.querySelector(".turn__chip")!.textContent).toBe("a picture");
  expect(dialog.querySelector("pre.turn__code")!.textContent).toBe("beds = 4");
  expect([...dialog.querySelectorAll(".turn__text")].map((p) => p.textContent)).toEqual(["Plan the beds", "Here is the plan:", "Done."]);
  expect(dialog.querySelector(".turn__tools summary")!.textContent).toBe("3 tool calls: Read, Edit");
  expect([...dialog.querySelectorAll(".turn__tools li")].map((li) => li.textContent)).toEqual(["Read beds.md", "Read soil.md", "Edit plan.md"]);
  // One read as it opens, at the row's own event, around it; no later page, as it ends there.
  expect(asked).toEqual(["/life-archive/api/content/llm/141/session"]);
  expect(within(dialog).queryByRole("button", { name: "Later turns" })).toBeNull();
});

test("reads an earlier page only when asked, at its offset, the turns before shown above", async () => {
  const user = userEvent.setup();
  render(<Session id={141} onClose={() => {}} />);
  const dialog = await screen.findByRole("dialog", { name: "garden-planner" });
  await user.click(await within(dialog).findByRole("button", { name: "Earlier turns" }));
  expect(await within(dialog).findByText("Turn 0")).toBeTruthy();
  expect(asked).toEqual(["/life-archive/api/content/llm/141/session", "/life-archive/api/content/llm/141/session?offset=0"]);
  expect(dialog.querySelectorAll(".turn")).toHaveLength(42);
  expect(within(dialog).queryByRole("button", { name: "Earlier turns" })).toBeNull();
});

test("says a refusal in the server's words, and goes back to the row on ✕", async () => {
  answer = () => new Response(JSON.stringify({ error: "no LLM event 141" }), { status: 404 });
  const onClose = vi.fn();
  const user = userEvent.setup();
  render(<Session id={141} onClose={onClose} />);
  const dialog = await screen.findByRole("dialog", { name: "Conversation" });
  expect(await within(dialog).findByText("no LLM event 141")).toBeTruthy();
  await user.click(within(dialog).getByRole("button", { name: "Back to the row" }));
  expect(onClose).toHaveBeenCalledOnce();
});
