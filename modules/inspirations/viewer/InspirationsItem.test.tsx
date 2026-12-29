// @vitest-environment jsdom
// The item's panel (InspirationsItem.tsx), with the module's routes mocked, under StrictMode: no press in it drops the
// focus on nothing. While an edit is saved its buttons cannot act but keep the focus (aria-disabled); a tag taken off
// hands the focus to the next tag's × (else the one before, else the box), a tag offered and taken to the next offered
// (else the box), Save and Put back to the words, Make again (gone while the AI works) to Hide, the Instagram post's
// button to the post; and axe.

import "../testing/viewerDom.ts";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { InspirationDetail, InspirationSaved } from "../wire.ts";
import { focused, noViolations, settle } from "../testing/viewerDom.ts";
import { detail, summary } from "../testing/viewerItems.ts";
import { askAiTagsAgain, fetchItem, saveCaption, saveHidden, saveTags } from "./api.ts";
import { ItemPanel } from "./InspirationsItem.tsx";

vi.mock("./api.ts", () => ({
  fetchItem: vi.fn(),
  fileUrl: (id: number) => `/files/${id}`,
  saveCaption: vi.fn(),
  saveTags: vi.fn(),
  saveHidden: vi.fn(),
  askAiTagsAgain: vi.fn(),
}));

/** The item as the server keeps it now: each save changes it. */
let kept: InspirationDetail;
/** An answer the test holds back until it lets it go. */
let held: { release: () => void } | null = null;
const answer = <T,>(value: () => T): Promise<T> =>
  new Promise((resolve) => {
    held = { release: () => resolve(value()) };
  });

beforeEach(() => {
  kept = detail(summary(5, "a lantern festival", { tags: ["lights", "night", "paper"], caption: "warm" }));
  held = null;
  vi.mocked(fetchItem).mockImplementation(async () => kept);
  vi.mocked(saveTags).mockImplementation((_, tags) => answer<InspirationSaved>(() => ((kept = { ...kept, tags }), { item: kept, changeset: 3 })));
  vi.mocked(saveCaption).mockImplementation((_, caption) => answer<InspirationSaved>(() => ((kept = { ...kept, caption }), { item: kept, changeset: 4 })));
  vi.mocked(saveHidden).mockImplementation((_, hidden) => answer<InspirationSaved>(() => ((kept = { ...kept, hidden }), { item: kept, changeset: 5 })));
  vi.mocked(askAiTagsAgain).mockImplementation(() => answer(() => (kept = { ...kept, aiState: "pending", ai: { ...kept.ai, state: "pending" } })));
});
afterEach(() => vi.clearAllMocks());

const onDone = vi.fn();
function open(vocabulary = ["lights", "night", "paper", "river", "smoke", "stone"]) {
  render(<ItemPanel id={5} version={0} vocabulary={vocabulary} onClose={() => {}} onDone={onDone} />);
  return userEvent.setup();
}
const panel = () => screen.getByRole("dialog", { name: "Inspiration" });
const button = (name: string) => within(panel()).getByRole("button", { name });
/** Lets the held answer go, and waits for the page to settle into it. */
const release = async () => {
  held!.release();
  await settle();
};

test("a tag taken off: the buttons wait, keeping the focus; then the next tag's ×, else the one before, else the box", async () => {
  const user = open();
  await screen.findByRole("button", { name: "Take off night" });
  await user.click(button("Take off night"));
  // While it is saved: every tag button and Add cannot act, and the focus stays where it was.
  for (const name of ["Take off lights", "Take off night", "Take off paper", "+ river", "Add"]) expect(button(name).getAttribute("aria-disabled")).toBe("true");
  expect(focused()).toBe("Take off night");
  await user.keyboard("{Enter}");
  expect(saveTags).toHaveBeenCalledTimes(1);
  await release();
  expect(saveTags).toHaveBeenLastCalledWith(5, ["lights", "paper"]);
  expect(onDone).toHaveBeenLastCalledWith({ text: "Took off night.", changeset: 3 });
  expect(focused()).toBe("Take off paper");
  // The last: the one before.
  await user.click(button("Take off paper"));
  await release();
  expect(focused()).toBe("Take off lights");
  // None left: the box.
  await user.click(button("Take off lights"));
  await release();
  expect(focused()).toBe("Add a tag");
  expect(within(panel()).queryAllByRole("button", { name: /^Take off/ })).toEqual([]);
});

test("a tag offered and taken: the next offered, else the one before, else the box", async () => {
  const user = open(["lights", "night", "paper", "river", "smoke"]);
  await user.click(await screen.findByRole("button", { name: "+ river" }));
  expect(button("+ smoke").getAttribute("aria-disabled")).toBe("true");
  await release();
  expect(kept.tags).toEqual(["lights", "night", "paper", "river"]);
  expect(focused()).toBe("+ smoke");
  await user.click(button("+ smoke"));
  await release();
  expect(focused()).toBe("Add a tag");
  // Typed and added: the box keeps the focus, Add cannot act with nothing typed and stays a stop.
  await user.type(screen.getByRole("combobox", { name: "Add a tag" }), "tide{Enter}");
  await release();
  expect(kept.tags).toEqual(["lights", "night", "paper", "river", "smoke", "tide"]);
  expect(focused()).toBe("Add a tag");
  expect(button("Add").getAttribute("aria-disabled")).toBe("true");
  await user.click(button("Add"));
  expect(saveTags).toHaveBeenCalledTimes(3);
});

test("your words: Save and Put back, gone once used, hand the focus back to the words", async () => {
  const user = open();
  const words = await screen.findByPlaceholderText("How it makes you feel, why you kept it");
  await user.type(words, " light");
  await user.click(button("Save"));
  expect(button("Save").getAttribute("aria-disabled")).toBe("true");
  await user.click(button("Save"));
  expect(saveCaption).toHaveBeenCalledTimes(1);
  await release();
  expect(saveCaption).toHaveBeenCalledWith(5, "warm light");
  expect(within(panel()).queryByRole("button", { name: "Save" })).toBeNull();
  expect(document.activeElement).toBe(words);
  await user.type(words, "!");
  await user.click(button("Put back"));
  await settle();
  expect(within(panel()).queryByRole("button", { name: "Put back" })).toBeNull();
  expect(document.activeElement).toBe(words);
});

test("Make again, gone while the AI works, hands the focus to Hide; Hide keeps it, through the save, as it becomes Show again", async () => {
  const user = open();
  await user.click(await screen.findByRole("button", { name: "Make again" }));
  expect(button("Make again").getAttribute("aria-disabled")).toBe("true");
  expect(button("Hide").getAttribute("aria-disabled")).toBe("true");
  await release();
  expect(within(panel()).queryByRole("button", { name: "Make again" })).toBeNull();
  expect(focused()).toBe("Hide");
  await user.click(button("Hide"));
  await user.click(button("Hide"));
  expect(saveHidden).toHaveBeenCalledTimes(1);
  await release();
  expect(focused()).toBe("Show again");
  await noViolations();
});

test("an Instagram post: its button hands the focus to the post that takes its place", async () => {
  kept = detail(summary(5, "a lantern festival", { platform: "instagram", form: "post", link: "https://www.instagram.com/p/madeUp123/" }));
  const user = open();
  await user.click(await screen.findByRole("button", { name: "Show the post, live from Instagram" }));
  await settle();
  const post = within(panel()).getByTitle("Instagram post madeUp123");
  expect(document.activeElement).toBe(post);
  await waitFor(() => expect(post.tagName).toBe("IFRAME"));
});

test("what an agent saw opens at full size over the page, never in a new tab; Escape puts the focus back on its thumbnail", async () => {
  const seen = (id: number) => ({ id, role: "seen" as const, mime: "image/jpeg", bytes: 2048 });
  kept = { ...detail(summary(5, "a lantern festival")), files: [seen(71), seen(72)], agentNote: { agent: "claude-code", at: 1_760_000_000_000, description: "Two frames.", words: [] } };
  const user = open();
  const second = await screen.findByRole("button", { name: "Open what an agent saw, 2 of 2" });
  expect(panel().querySelector("a[target]")).toBeNull();
  await user.click(second);
  const viewer = await screen.findByRole("dialog", { name: "What an agent saw, 2 of 2" });
  expect(within(viewer).getByRole("img", { name: "What an agent saw, 2 of 2" }).getAttribute("src")).toBe("/files/72");
  await noViolations();
  await user.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByRole("dialog", { name: "What an agent saw, 2 of 2" })).toBeNull());
  // The item's panel stays open under it.
  expect(panel()).toBeTruthy();
  expect(focused()).toBe("Open what an agent saw, 2 of 2");
});
