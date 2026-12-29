// The map's close-ups (mapPictures.ts) as the canvas asks for them frame after frame, against a made-up fetch and
// decoder: never a server. A view with more close-ups on it than are kept keeps every one it draws, rather than letting
// one go and asking for it again, frame after frame.

import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { MapPictures } from "./mapPictures.ts";

let fetched: string[];

beforeEach(() => {
  fetched = [];
  vi.stubGlobal("fetch", async (url: string) => {
    fetched.push(url);
    return { ok: true, blob: async () => new Blob() };
  });
  vi.stubGlobal("createImageBitmap", async () => ({ close: () => {} }));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

it("asks once for each close-up a still view draws, however many more than it keeps", async () => {
  const pictures = new MapPictures("real", null, () => {}, () => {});
  // More than the 300 kept at once, all on the view.
  const onView = Array.from({ length: 340 }, (_, i) => ({ item: i + 1, version: `v${i + 1}` }));
  let drawn = 0;
  for (let frame = 0; frame < 120; frame++) {
    const missing = onView.filter((one) => pictures.closeUp(one.item) === null);
    drawn = onView.length - missing.length;
    pictures.want(missing);
    await settle();
  }
  expect(drawn).toBe(onView.length);
  expect(fetched).toHaveLength(onView.length);
  expect(new Set(fetched).size).toBe(onView.length);
  pictures.dispose();
});

it("lets the least lately drawn go once the view has moved on", async () => {
  const pictures = new MapPictures("real", null, () => {}, () => {});
  const frames = async (onView: Array<{ item: number; version: string }>, count: number) => {
    for (let frame = 0; frame < count; frame++) {
      pictures.want(onView.filter((one) => pictures.closeUp(one.item) === null));
      await settle();
    }
  };
  const first = Array.from({ length: 300 }, (_, i) => ({ item: i + 1, version: "a" }));
  const next = Array.from({ length: 300 }, (_, i) => ({ item: i + 1001, version: "b" }));
  await frames(first, 80);
  await frames(next, 80);
  // The first view's are let go: back there, each is asked for again.
  const before = fetched.length;
  await frames(first.slice(0, 10), 10);
  expect(fetched.length - before).toBe(10);
  pictures.dispose();
});
