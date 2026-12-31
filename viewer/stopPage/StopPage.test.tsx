// @vitest-environment jsdom
// The phone's controls while nothing they send could reach the tab, or its owner does not see it (StopPage.tsx). Intent,
// from the reviews of this page: until the tab is shown with the host it is at, while the stop is held, and while the
// archive does not answer, they wait, and what was typed stays in its box. The holder's
// answers are made up; what it answers for real is server/archive/stop.test.ts's.

import "../ui/testing/setup.ts";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { StopState } from "../stopWire.ts";
import { StopPage } from "./StopPage.tsx";

/** Answers a request for the state still waiting: with a state, or not at all (null: the archive is gone). */
let answer: (state: Partial<StopState> | null) => void;
const sent: unknown[] = [];
let refuses = false;
/** What a request that sends something waits for before it is answered. */
let slow: Promise<void> | null;

beforeEach(() => {
  sent.length = 0;
  refuses = false;
  slow = null;
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  // jsdom draws no picture, so it decodes none.
  vi.stubGlobal("Image", class { decode = async () => {}; });
  let version = 0;
  vi.stubGlobal("fetch", vi.fn((address: string, { body }: { body?: string } = {}) => {
    if (body) {
      if (refuses) return Promise.reject(new TypeError("no network"));
      sent.push(JSON.parse(body));
      return Promise.resolve(slow).then(() => Response.json({ problem: null }));
    }
    return new Promise<Response>((done, fail) => {
      answer = (state) => (state === null ? fail(new TypeError("no network")) : done(Response.json({ version: ++version, phase: "waiting", site: "Made-up", asks: "code", until: Date.now() + 60_000, held: null, at: "login.example.com", picture: "bWFkZS11cA==", ...state } satisfies StopState)));
      void address;
    });
  }));
});
afterEach(() => vi.unstubAllGlobals());

const code = () => screen.getByRole<HTMLInputElement>("textbox", { name: "Code" });
const controls = () => [code(), screen.getByRole("textbox", { name: "Type into the page" }), screen.getByRole("button", { name: "Send" }), screen.getByRole("button", { name: "Done" })] as Array<HTMLInputElement | HTMLButtonElement>;

test.each([
  ["another program is connected", { held: "Another program is connected to the browser.", at: null, picture: null }],
  ["the archive does not answer", null],
])("while %s, every control waits, and what was typed is still there to send once it is over", async (_, trouble) => {
  const user = userEvent.setup();
  render(<StopPage link="/life-archive/stop/made-up" />);
  const ALL = [true, true, true, true];
  const waiting = () => controls().map((one) => one.disabled);
  /** The next answer, once the page has asked for it, and what it changed drawn. */
  const next = async (state: Partial<StopState> | null, drawn: () => void) => {
    const asked = vi.mocked(fetch).mock.calls.length;
    answer(state);
    await waitFor(drawn);
    await waitFor(() => expect(vi.mocked(fetch).mock.calls.length).toBeGreaterThan(asked), { timeout: 3000 });
  };
  const undrawn = { at: null, picture: null };
  await next(undrawn, () => expect(code()).toBeTruthy());
  expect(waiting()).toEqual(ALL);
  await next({}, () => expect(code().disabled).toBe(false));
  await user.type(code(), "482913");
  expect(waiting()).toEqual([false, false, false, false]);

  await next(trouble, () => void screen.getByRole("alert"));
  expect(waiting()).toEqual(ALL);
  expect(code().value).toBe("482913");

  // Over, but the tab is not drawn yet, and may be at another host than before.
  await next(undrawn, () => expect(screen.queryByRole("alert")).toBeNull());
  expect(waiting()).toEqual(ALL);
  expect(document.body.textContent).not.toContain("login.example.com");
  await next({ at: "verify.example.com" }, () => expect(code().disabled).toBe(false));
  expect(document.body.textContent).toContain("verify.example.com");
  await user.click(screen.getByRole("button", { name: "Send" }));
  expect(sent).toEqual([{ site: "Made-up", acts: [{ do: "code", code: "482913" }] }]);
  expect(code().value).toBe("");
});

// The holder puts in what was done at one site only while the tab is there (server/archive/stop.test.ts).
test("what is done is sent with the site the page showed then, though it waits its turn until the page shows another", async () => {
  const user = userEvent.setup();
  render(<StopPage link="/life-archive/stop/made-up" />);
  answer({});
  await waitFor(() => expect(code().disabled).toBe(false));
  let go = () => {};
  slow = new Promise((now) => (go = now));
  const typeInto = () => screen.getByRole("textbox", { name: "Type into the page" });
  await user.type(typeInto(), "482");
  // What it asks is not read yet, so it is not said to ask anything.
  answer({ site: "Made-up too", asks: null });
  await screen.findByRole("heading", { name: "Made-up too's page" });
  await user.type(typeInto(), "91");
  go();
  await waitFor(() => expect(sent).toHaveLength(3));
  expect(sent).toEqual([["Made-up", "4"], ["Made-up", "82"], ["Made-up too", "91"]].map(([site, text]) => ({ site, acts: [{ do: "type", text }] })));
});

test("what a phone's keyboard puts together as the page goes on to another site is not sent there, and typing at that site is", async () => {
  const user = userEvent.setup();
  render(<StopPage link="/life-archive/stop/made-up" />);
  answer({});
  await waitFor(() => expect(code().disabled).toBe(false));
  const typeInto = () => screen.getByRole<HTMLInputElement>("textbox", { name: "Type into the page" });
  const field = typeInto();
  fireEvent.compositionStart(field);
  fireEvent.input(field, { target: { value: "hunter" } });
  answer({ site: "Made-up too" });
  await screen.findByRole("heading", { name: /^Made-up too/ });
  for (const one of new Set([field, typeInto()])) fireEvent.compositionEnd(one);
  await user.type(typeInto(), "9");
  await waitFor(() => expect(sent).toContainEqual({ site: "Made-up too", acts: [{ do: "type", text: "9" }] }));
  expect(sent.filter((one) => JSON.stringify(one).includes("hunter") && !JSON.stringify(one).includes('"site":"Made-up",'))).toEqual([]);

  // At one site it goes in whole, once the keyboard has put it together.
  sent.length = 0;
  fireEvent.compositionStart(typeInto());
  fireEvent.input(typeInto(), { target: { value: "hunt" } });
  fireEvent.input(typeInto(), { target: { value: "hunter" } });
  expect(sent).toEqual([]);
  fireEvent.compositionEnd(typeInto());
  await waitFor(() => expect(sent).toEqual([{ site: "Made-up too", acts: [{ do: "type", text: "hunter" }] }]));
});

test("a code that could not be sent goes back in its box", async () => {
  const user = userEvent.setup();
  render(<StopPage link="/life-archive/stop/made-up" />);
  answer({});
  await waitFor(() => expect(code().disabled).toBe(false));
  refuses = true;
  await user.type(code(), "482913{Enter}");
  expect((await screen.findByRole("alert")).textContent).toBe("That was not sent. Try again.");
  expect(code().value).toBe("482913");
});
