// @vitest-environment jsdom
// Where the page is mounted (mount.ts): the path its document's <meta name="life-archive-page-mount"> says, which the
// core writes into the page's html, else Vite's base ("" in the tests, so the page is at the root), as before the tag;
// and every address the page makes and reads, under that mount.

import { afterEach, describe, expect, it, vi } from "vitest";
import { address, appPath, MOUNT_META, mountOf, pageBase } from "./mount.ts";

/** A document whose head holds the mount tag saying `content`, or no such tag for null. */
function documentSaying(content: string | null): Document {
  const doc = document.implementation.createHTMLDocument("friend-map");
  if (content !== null) {
    const meta = doc.createElement("meta");
    meta.name = MOUNT_META;
    meta.content = content;
    doc.head.append(meta);
  }
  return doc;
}

/** The page's mount as the page reads it as it opens, at `pathname` in a document saying `content` (null: no tag). */
async function openedAt(pathname: string, content: string | null): Promise<typeof import("./mount.ts")> {
  document.head.replaceChildren(...documentSaying(content).head.childNodes);
  window.history.replaceState(null, "", pathname);
  vi.resetModules();
  return import("./mount.ts");
}

afterEach(() => {
  document.head.replaceChildren();
  window.history.replaceState(null, "", "/");
});

describe("the page's own path", () => {
  it("is what its document's mount tag says", () => {
    expect(pageBase(documentSaying("/life-archive/pages/friend-map"), "/elsewhere")).toBe("/life-archive/pages/friend-map");
  });

  it("is Vite's base when its document has no mount tag, as before the tag", () => {
    expect(pageBase(documentSaying(null), "/life-archive/pages/friend-map")).toBe("/life-archive/pages/friend-map");
    expect(pageBase(undefined, "/life-archive/pages/friend-map")).toBe("/life-archive/pages/friend-map");
    // The tests' own Vite base: the root.
    expect(pageBase(documentSaying(null))).toBe("");
  });

  it("has no slash at its end, given one or not", () => {
    expect(pageBase(documentSaying("/life-archive/pages/friend-map/"), "")).toBe("/life-archive/pages/friend-map");
    expect(pageBase(documentSaying("/life-archive/pages/friend-map//"), "")).toBe("/life-archive/pages/friend-map");
    expect(pageBase(documentSaying(" /life-archive/pages/friend-map/ "), "")).toBe("/life-archive/pages/friend-map");
  });

  it("is the root when the tag says the root, not Vite's base", () => {
    expect(pageBase(documentSaying("/"), "/life-archive/pages/friend-map")).toBe("");
    expect(pageBase(documentSaying(""), "/life-archive/pages/friend-map")).toBe("");
  });
});

describe("the mount the page was opened at", () => {
  it("is the path the tag says, read as the page opens, and every address goes under it", async () => {
    const page = await openedAt("/life-archive/pages/friend-map/spider", "/life-archive/pages/friend-map");
    expect(page.mount).toBe("/life-archive/pages/friend-map");
    expect(page.appPath("/life-archive/pages/friend-map/spider")).toBe("/spider");
    expect(page.appPath("/life-archive/pages/friend-map")).toBe("/");
    expect(page.address("/api/view-settings")).toBe("/life-archive/pages/friend-map/api/view-settings");
  });

  it("is the root with no tag, under the tests' Vite base, as before the tag", async () => {
    const page = await openedAt("/spider", null);
    expect(page.mount).toBe("");
    expect(page.appPath("/spider")).toBe("/spider");
    expect(page.address("/api/view-settings")).toBe("/api/view-settings");
  });

  it("is the root when the page was opened outside the path its tag says", async () => {
    const page = await openedAt("/spider", "/life-archive/pages/friend-map");
    expect(page.mount).toBe("");
  });
});

describe("addresses under a mount", () => {
  it("find the mount a path is under", () => {
    expect(mountOf("/life-archive/pages/friend-map/spider", "/life-archive/pages/friend-map")).toBe("/life-archive/pages/friend-map");
    expect(mountOf("/life-archive/pages/friend-map", "/life-archive/pages/friend-map")).toBe("/life-archive/pages/friend-map");
    expect(mountOf("/life-archive/pages/friend-mapper", "/life-archive/pages/friend-map")).toBe("");
    expect(mountOf("/spider", "")).toBe("");
  });

  it("take the mount off a path and put it on one", () => {
    expect(appPath("/life-archive/pages/friend-map/orbits-3d", "/life-archive/pages/friend-map")).toBe("/orbits-3d");
    expect(appPath("/elsewhere/spider", "/life-archive/pages/friend-map")).toBe("/elsewhere/spider");
    expect(address("/spider", "/life-archive/pages/friend-map")).toBe("/life-archive/pages/friend-map/spider");
    expect(address("/spider", "")).toBe("/spider");
  });
});
