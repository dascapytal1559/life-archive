// The site host's tab (browser.ts) as a round's bridge reads and types through it, over a made-up DevTools connection
// that answers as Chrome would for a made-up page: no browser, no site. A guarded page is guarded whichever side of the
// tree's read its address is, and nothing is typed into a box the page's focus is not on.

import { describe, expect, it } from "vitest";
import type { Cdp } from "./cdp.ts";
import { drawsFrames, guardedBut, Tab } from "./browser.ts";
import type { AxNode } from "./outline.ts";

const CHATS = "https://chat.example.org";

/** A made-up page: a dialog with a button, and behind it a conversation's text. */
const PAGE: AxNode[] = [
  { nodeId: "1", role: { value: "RootWebArea" }, childIds: ["2", "4"], backendDOMNodeId: 101 },
  { nodeId: "2", parentId: "1", role: { value: "dialog" }, name: { value: "Made-up settings" }, childIds: ["3"], backendDOMNodeId: 102 },
  { nodeId: "3", parentId: "2", role: { value: "textbox" }, name: { value: "Date" }, childIds: [], backendDOMNodeId: 103 },
  { nodeId: "4", parentId: "1", role: { value: "StaticText" }, name: { value: "Made-up message from Riley" }, childIds: [], backendDOMNodeId: 104 },
];

/**
 * A made-up DevTools connection: its addresses given out in turn, the focus on the box at each look as `focused` says
 * (its last answer kept for every look after); every call kept.
 */
function madeUpCdp({ addresses, focused = [true] }: { addresses: string[]; focused?: boolean[] }) {
  const sent: string[] = [];
  let address = 0;
  let look = 0;
  const answers: Record<string, (params: Record<string, unknown>) => Record<string, unknown>> = {
    "Target.getTargets": () => ({ targetInfos: [{ targetId: "made-up-target", type: "page" }] }),
    "Target.attachToTarget": () => ({ sessionId: "made-up-session" }),
    "Target.getTargetInfo": () => ({ targetInfo: { title: "Made-up", url: addresses[Math.min(address++, addresses.length - 1)] } }),
    "Accessibility.getFullAXTree": () => ({ nodes: PAGE }),
    "DOM.describeNode": () => ({ node: { backendNodeId: 103, attributes: ["type", "text"] } }),
    "DOM.resolveNode": () => ({ object: { objectId: "made-up-object" } }),
    "Runtime.callFunctionOn": (params) => (String(params.functionDeclaration).includes("activeElement") ? { result: { value: focused[Math.min(look++, focused.length - 1)] } } : { result: {} }),
  };
  const cdp = { send: async (method: string, params: Record<string, unknown> = {}) => (sent.push(method), answers[method]?.(params) ?? {}) } as unknown as Cdp;
  return { cdp, sent };
}

const tabOver = (cdp: Cdp): Promise<Tab> => (Tab as unknown as { take: (cdp: Cdp, processes: []) => Promise<Tab> }).take(cdp, []);
/** Every page guarded but the made-up export pages, as a round's rules open them. */
const guarded = guardedBut(["https://example.org/made-up"]);

describe("the guard of a round's reads", () => {
  it("opens only the places named and those below them, and guards every other page", () => {
    const isGuarded = guardedBut(["https://accountscenter.example.org", "https://example.org/made-up/"]);
    expect(["https://accountscenter.example.org/", "https://accountscenter.example.org/info/dyi/", "https://example.org/made-up/", "https://example.org/made-up/export"].map(isGuarded)).toEqual([false, false, false, false]);
    expect([
      "https://accountscenter.example.org.evil.test/", "https://example.org/", "https://example.org/made-upx", "http://accountscenter.example.org/", `${CHATS}/t/1`, "nullblank", "",
    ].map(isGuarded)).toEqual([true, true, true, true, true, true, true]);
    expect(guardedBut([])("https://example.org/made-up/export")).toBe(true);
  });
});

describe("a round's read of the tab", () => {
  it("on a page that is not guarded, gives what its query asks", async () => {
    const tab = await tabOver(madeUpCdp({ addresses: ["https://example.org/made-up/export"] }).cdp);
    const read = await tab.read(null, null, guarded);
    expect(read.nodes.map((node) => node.name)).toContain("Made-up message from Riley");
  });

  it.each([
    ["moved onto a guarded page while its tree was read", ["https://example.org/made-up/export", `${CHATS}/t/1`]],
    ["moved off one while its tree was read", [`${CHATS}/t/1`, "https://example.org/made-up/export"]],
  ])("is guarded when the tab %s", async (_how, addresses) => {
    const tab = await tabOver(madeUpCdp({ addresses }).cdp);
    await expect(tab.read(null, null, guarded)).rejects.toThrow("read it with a query, or within a dialog");
    const tab2 = await tabOver(madeUpCdp({ addresses }).cdp);
    const read = await tab2.read("made-up", null, guarded);
    expect(read.nodes.map((node) => node.name)).not.toContain("Made-up message from Riley");
    expect(read.title).toBeNull();
  });
});

describe("text a round types", () => {
  it("goes into its box when the page's focus is on it", async () => {
    const { cdp, sent } = madeUpCdp({ addresses: ["https://example.org/made-up/export"] });
    const tab = await tabOver(cdp);
    const box = (await tab.read("date", null, guarded)).nodes[0]!.ref;
    await tab.typeText(box, "2026-11-27");
    expect(sent).toContain("Input.insertText");
    expect(sent).not.toContain("Input.dispatchKeyEvent");
  });

  it("is never typed when the page's focus is anywhere else", async () => {
    const { cdp, sent } = madeUpCdp({ addresses: ["https://example.org/made-up/export"], focused: [false] });
    const tab = await tabOver(cdp);
    const box = (await tab.read("date", null, guarded)).nodes[0]!.ref;
    await expect(tab.typeText(box, "2026-11-27")).rejects.toThrow("the focus is not on the box it was meant for");
    expect(sent).not.toContain("Input.insertText");
  });

  it("is never typed when the focus leaves its box as its contents are chosen", async () => {
    const { cdp, sent } = madeUpCdp({ addresses: ["https://example.org/made-up/export"], focused: [true, false] });
    const tab = await tabOver(cdp);
    const box = (await tab.read("date", null, guarded)).nodes[0]!.ref;
    await expect(tab.typeText(box, "2026-11-27")).rejects.toThrow("the focus left the box it was meant for");
    expect(sent).not.toContain("Input.insertText");
  });
});

describe("whether a local browser's page draws", () => {
  /** A made-up page whose frames come as `frame` brings them: the check's own expression evaluated in it. */
  const page = (frame: (draw: () => void) => void) => async (method: string, params: Record<string, unknown>) => {
    expect(method).toBe("Runtime.evaluate");
    expect(params).toMatchObject({ awaitPromise: true, returnByValue: true });
    return { result: { value: await (new Function("requestAnimationFrame", "setTimeout", `return ${String(params.expression)}`) as (...args: unknown[]) => Promise<unknown>)(frame, setTimeout) } };
  };

  it("is true when a frame comes, and false when none comes in its time (Chrome's with the display asleep)", async () => {
    expect(await drawsFrames(page((draw) => setTimeout(draw, 5)), 1000)).toBe(true);
    expect(await drawsFrames(page(() => {}), 20)).toBe(false);
  });
});
