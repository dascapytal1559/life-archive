// @vitest-environment jsdom
// A photo in the chat opened larger (Attachment.tsx's ImageViewer, on the seam's Dialog): named for what it is, its ✕
// the first control and taking the focus, the page behind inert; Escape, the ✕, a press on the photo and a press on
// the dimmed page each close it, the focus back on its thumbnail; and Escape inside it is no key of the page's
// (pageKey), so the person panel behind stays open. The archive is a stand-in that only says where a file is.

import "life-archive/sdk/testingDom.ts";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { afterEach, beforeEach, expect, test } from "vitest";
import { pageKey } from "life-archive/sdk/page.ts";
import type { AttachmentInfo } from "./archive.ts";
import { provideArchive, type ArchiveApi } from "./archiveApi.ts";
import { Attachment } from "./Attachment.tsx";

provideArchive({ attachmentUrl: (id: number) => `/files/${id}` } as unknown as ArchiveApi);

/** Two frames: the dialog takes the focus, and gives it back, once the page has settled. */
const settled = () => act(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));

const PHOTO: AttachmentInfo = { id: 9, type: "image", mime: "image/jpeg", size: 2048, missing: false, like: null };

/** The keys the page would take for its own (the person panel's Escape asks pageKey). */
const pageKeys: string[] = [];
const hear = (event: KeyboardEvent) => {
  const key = pageKey(event);
  if (key !== null) pageKeys.push(key);
};
beforeEach(() => {
  pageKeys.length = 0;
  window.addEventListener("keydown", hear);
});
afterEach(() => window.removeEventListener("keydown", hear));

const thumbnail = () => screen.getByRole("button", { name: "Photo" });
const viewer = () => screen.queryByRole("dialog");
const focused = () => document.activeElement;

const noViolations = async () => {
  const result = await axe.run(document.body, { rules: { "color-contrast": { enabled: false } } });
  expect(result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html).join(", ")}`)).toEqual([]);
};

const setup = () => {
  render(
    <main>
      <button type="button">Before</button>
      <div className="message__body">
        <Attachment attachment={PHOTO} />
      </div>
    </main>,
  );
  return userEvent.setup();
};

/** Opens it from its thumbnail by the keyboard. */
const open = async (user: ReturnType<typeof setup>) => {
  await user.tab();
  await user.tab();
  expect(focused()).toBe(thumbnail());
  await user.keyboard("{Enter}");
  await settled();
};

test("the thumbnail opens the photo over the page, named for what it is, the focus on its ✕", async () => {
  const user = setup();
  await noViolations();
  await open(user);
  const dialog = screen.getByRole("dialog", { name: "Photo" });
  expect(dialog.getAttribute("data-part")).toBe("image-viewer");
  expect(dialog.getAttribute("aria-modal")).toBe("true");
  expect(dialog.querySelector("img")!.getAttribute("src")).toBe("/files/9");
  expect(focused()).toBe(screen.getByRole("button", { name: "Close" }));
  // The ✕ is its one control: Tab stays on it.
  await user.tab();
  expect(focused()).toBe(screen.getByRole("button", { name: "Close" }));
  await noViolations();
});

test("Escape closes it, the focus back on the thumbnail, and the key is not the page's", async () => {
  const user = setup();
  await open(user);
  await user.keyboard("{Escape}");
  await settled();
  expect(viewer()).toBeNull();
  expect(focused()).toBe(thumbnail());
  expect(pageKeys).not.toContain("Escape");
  // Once it has closed, an Escape on the thumbnail is the page's again (the panel's to close).
  await user.keyboard("{Escape}");
  expect(pageKeys).toContain("Escape");
});

test("its ✕ closes it, the focus back on the thumbnail", async () => {
  const user = setup();
  await open(user);
  await user.keyboard("{Enter}");
  await settled();
  expect(viewer()).toBeNull();
  expect(focused()).toBe(thumbnail());
});

test("a press on the photo closes it, as before", async () => {
  const user = setup();
  await open(user);
  await user.click(viewer()!.querySelector("img")!);
  await settled();
  expect(viewer()).toBeNull();
  expect(focused()).toBe(thumbnail());
});

test("a press on the dimmed page beside it closes it", async () => {
  const user = setup();
  await open(user);
  await user.click(document.querySelector('[data-part="dialog-scrim"]')!);
  await settled();
  expect(viewer()).toBeNull();
  expect(focused()).toBe(thumbnail());
});

test("any other file is a link that saves it, never one that opens a new tab: a home-screen app has no way back from one", () => {
  render(<Attachment attachment={{ id: 12, type: "file", mime: "application/pdf", size: 4096, missing: false, like: null }} />);
  const link = screen.getByRole("link", { name: "File · 4 KB" });
  expect([link.getAttribute("href"), link.hasAttribute("download"), link.getAttribute("target")]).toEqual(["/files/12", true, null]);
});
