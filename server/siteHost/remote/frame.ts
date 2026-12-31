// One document of a tab, as the bridge types into it (browser.ts's Tab for a sign-in, cardFill.ts): the tab's own page,
// or a frame of another origin in it that DevTools reaches through a session of its own (a payment provider's card
// box). What it checks before a key goes in: that a box is shown (laid out, not hidden, and when see-through, the topmost
// element at its centre), that the focus is on it, and that it is still in the document.
//
// Plain TypeScript run by Node's own type stripping, with no package (session.ts says why).

import { BrowserError, type Cdp, Refused } from "./cdp.ts";

/** The centre of a DevTools quad (four corners, x then y). */
export const centre = (quad: readonly number[]) => ({ x: (quad[0]! + quad[2]! + quad[4]! + quad[6]!) / 4, y: (quad[1]! + quad[3]! + quad[5]! + quad[7]!) / 4 });

/** The page's area, in the viewport's coordinates; null when unknown, and then nothing is clipped to it. */
export type PageArea = { readonly left: number; readonly right: number; readonly top: number; readonly bottom: number } | null;

/**
 * The part of `quad` (in the viewport's coordinates) that lies on the page `page`, as a rectangle in the viewport's
 * coordinates; undefined when none does. A box laid out off the page's edge is no box of it.
 */
const onPage = (quad: readonly number[], page: PageArea): number[] | undefined => {
  const xs = [quad[0]!, quad[2]!, quad[4]!, quad[6]!];
  const ys = [quad[1]!, quad[3]!, quad[5]!, quad[7]!];
  const left = Math.max(Math.min(...xs), page?.left ?? -Infinity);
  const right = Math.min(Math.max(...xs), page?.right ?? Infinity);
  const top = Math.max(Math.min(...ys), page?.top ?? -Infinity);
  const bottom = Math.min(Math.max(...ys), page?.bottom ?? Infinity);
  if (right <= left || bottom <= top) return undefined;
  return [left, top, right, top, right, bottom, left, bottom];
};

/**
 * A box, as DevTools names it: by its node in the document as it was last fetched (DOM.getDocument hands out new ones
 * each time), or by its backend id, which stays its own while the page keeps it.
 */
export type BoxRef = { readonly nodeId: number } | { readonly backendNodeId: number };

/** Page script, run with a box as `this`, that chooses everything it holds: its text when it is a text box, else its contents. */
const CHOOSE_ALL = `if (typeof this.select === "function") this.select();
      else {
        const range = this.ownerDocument.createRange();
        range.selectNodeContents(this);
        const selection = this.ownerDocument.getSelection();
        selection.removeAllRanges();
        selection.addRange(range);
      }`;

export class Frame {
  readonly cdp: Cdp;
  readonly sessionId: string;
  /** The DOM nodes (by backend id) of every box a secret was typed into: an outline writes nothing under them. */
  readonly typed: Set<number>;

  constructor(cdp: Cdp, sessionId: string, typed: Set<number>) {
    this.cdp = cdp;
    this.sessionId = sessionId;
    this.typed = typed;
  }

  /** Its document's root node. */
  async root(): Promise<number> {
    const { root } = (await this.cdp.send("DOM.getDocument", { depth: 0 }, this.sessionId)) as { root: { nodeId: number } };
    return root.nodeId;
  }

  /** The box `box` given the focus; refused, nothing typed, when the page's focus is then anywhere else. */
  async focusOn(box: BoxRef): Promise<void> {
    await this.cdp.send("DOM.focus", box, this.sessionId);
    const focused = await this.focused(box);
    if (focused === null) throw new Refused("nothing was typed: the box is no longer in the page");
    if (!focused) throw new Refused("nothing was typed: the focus is not on the box it was meant for");
  }

  /** Whether the page's focus is on the box `box` now (nothing moved to it); null when the box is no longer in the page. */
  async focused(box: BoxRef): Promise<boolean | null> {
    return this.saidOf(box, "return this.getRootNode().activeElement === this;");
  }

  /** Whether the box `box` is still the page's, can be typed into and holds something: false once the page took it. */
  async holds(box: BoxRef): Promise<boolean> {
    return (await this.saidOf(box, "return this.isConnected && !this.disabled && Boolean(this.value ?? this.textContent);")) === true;
  }

  /** What `asked`, a function's body run on the box `box`, answers: whether it is true, or null when the box is gone. */
  private async saidOf(box: BoxRef, asked: string): Promise<boolean | null> {
    const { object } = (await this.cdp.send("DOM.resolveNode", box, this.sessionId).catch(() => ({ object: null }))) as { object: { objectId?: string } | null };
    if (!object?.objectId) return null;
    const { result } = (await this.cdp.send("Runtime.callFunctionOn", { objectId: object.objectId, functionDeclaration: `function () { ${asked} }`, returnByValue: true }, this.sessionId).catch(() => ({ result: { value: false } }))) as { result: { value?: unknown } };
    await this.cdp.send("Runtime.releaseObject", { objectId: object.objectId }, this.sessionId).catch(() => {});
    return result.value === true;
  }

  /**
   * Everything the box `box` holds chosen with no key sent (a key runs the page's own handlers, and they may move the
   * focus); whether the focus is on the box after.
   */
  private async chooseAll(box: BoxRef): Promise<boolean> {
    const { object } = (await this.cdp.send("DOM.resolveNode", box, this.sessionId).catch(() => ({ object: null }))) as { object: { objectId?: string } | null };
    if (!object?.objectId) return false;
    const chose = await this.cdp.send("Runtime.callFunctionOn", { objectId: object.objectId, functionDeclaration: `function () { ${CHOOSE_ALL} }` }, this.sessionId).then(() => true, () => false);
    await this.cdp.send("Runtime.releaseObject", { objectId: object.objectId }, this.sessionId).catch(() => {});
    return chose && (await this.focused(box)) === true;
  }

  /**
   * `text` put into the box `box` in place of what it holds: the focus given it, everything in it chosen, and the text
   * inserted only while the focus is still on it (refused, nothing typed, when it is not). `sending` is called just
   * before the text goes in.
   */
  async replaceText(box: BoxRef, text: string, sending?: () => void): Promise<void> {
    await this.focusOn(box);
    if (!(await this.chooseAll(box))) throw new Refused("nothing was typed: the focus left the box it was meant for");
    sending?.();
    await this.cdp.send("Input.insertText", { text }, this.sessionId);
  }

  /**
   * `value` typed into the box `box` in place of what it holds (replaceText), the box kept among those an outline writes
   * nothing under; its backend id.
   */
  async typeInto(box: BoxRef, value: string, sending?: () => void): Promise<number> {
    const backendNodeId = "backendNodeId" in box ? box.backendNodeId : ((await this.cdp.send("DOM.describeNode", box, this.sessionId)) as { node: { backendNodeId: number } }).node.backendNodeId;
    this.typed.add(backendNodeId);
    await this.replaceText(box, value, sending);
    return backendNodeId;
  }

  /** The node a DOM node of the backend's id is now, in the document as DevTools sees it; null when it is gone. */
  async nodeOf(backendNodeId: number): Promise<number | null> {
    const { nodeIds } = (await this.cdp.send("DOM.pushNodesByBackendIdsToFrontend", { backendNodeIds: [backendNodeId] }, this.sessionId).catch(() => ({ nodeIds: [0] }))) as { nodeIds: number[] };
    return nodeIds[0] || null;
  }

  private styled = false;

  /** DevTools' DOM and CSS turned on, which reading an element's style needs; once, until `unstyled`. */
  async styledOn(): Promise<void> {
    if (this.styled) return;
    await this.cdp.send("DOM.enable", {}, this.sessionId);
    await this.cdp.send("CSS.enable", {}, this.sessionId);
    this.styled = true;
  }

  /**
   * DevTools' DOM and CSS turned off again, so a document fetched whole (a sign-in's reads) sends no word of every
   * change it makes after. Every node of it fetched before is forgotten with them.
   */
  async unstyled(): Promise<void> {
    if (!this.styled) return;
    this.styled = false;
    await this.cdp.send("CSS.disable", {}, this.sessionId).catch(() => {});
    await this.cdp.send("DOM.disable", {}, this.sessionId).catch(() => {});
  }

  /**
   * Whether the element `nodeId` is shown: laid out with an area, not hidden or made invisible by its style, and either
   * not see-through or the topmost element at its centre, the one a person's click there reaches. A code box drawn
   * see-through over the digits it shows (Facebook's PIN box, an <input> at opacity 0 over its six circles) is shown; a
   * see-through box under something else (X's password box under its username's), off the screen or tucked away is not.
   */
  async shown(nodeId: number, page?: PageArea): Promise<boolean> {
    const { quads } = (await this.cdp.send("DOM.getContentQuads", { nodeId }, this.sessionId).catch(() => ({ quads: [] }))) as { quads: number[][] };
    const area = (q: number[]) => Math.abs((q[2]! - q[0]!) * (q[5]! - q[3]!));
    const laidOut = quads.find((q) => q.length >= 8 && area(q) >= 16);
    if (!laidOut) return false;
    const quad = onPage(laidOut, page === undefined ? await this.pageArea() : page);
    if (!quad || area(quad) < 16) return false;
    await this.styledOn();
    const { computedStyle } = (await this.cdp.send("CSS.getComputedStyleForNode", { nodeId }, this.sessionId)) as { computedStyle: Array<{ name: string; value: string }> };
    const style = (name: string) => computedStyle.find((one) => one.name === name)?.value ?? "";
    if (style("display") === "none" || ["hidden", "collapse"].includes(style("visibility"))) return false;
    return Number(style("opacity") || "1") > 0.05 || this.onTop(nodeId, quad);
  }

  /**
   * The page, the area a person can scroll to, as it lies in the viewport now; null when DevTools will not say. Read
   * once for every box of one look (`shown`'s `page`), so a look takes no more round trips than its boxes need.
   */
  async pageArea(): Promise<PageArea> {
    const metrics = (await this.cdp.send("Page.getLayoutMetrics", {}, this.sessionId).catch(() => ({}))) as {
      cssContentSize?: { x: number; y: number; width: number; height: number };
      cssLayoutViewport?: { pageX: number; pageY: number };
    };
    const page = metrics.cssContentSize;
    const scrolled = metrics.cssLayoutViewport;
    if (!page || !scrolled) return null;
    return { left: page.x - scrolled.pageX, right: page.x + page.width - scrolled.pageX, top: page.y - scrolled.pageY, bottom: page.y + page.height - scrolled.pageY };
  }

  /** Whether the element `nodeId` is the topmost at the centre of its `quad`: what a click there would reach. */
  async onTop(nodeId: number, quad: readonly number[]): Promise<boolean> {
    const { x, y } = centre(quad);
    const { node } = (await this.cdp.send("DOM.describeNode", { nodeId }, this.sessionId)) as { node: { backendNodeId: number } };
    const hit = (await this.cdp.send("DOM.getNodeForLocation", { x: Math.round(x), y: Math.round(y), includeUserAgentShadowDOM: false, ignorePointerEventsNone: false }, this.sessionId).catch(() => null)) as { backendNodeId?: number } | null;
    return hit?.backendNodeId === node.backendNodeId;
  }

  /** The shown elements matching `selector` under the node `under` (the page's own document, never a frame's), in order. */
  async shownAll(under: number, selector: string): Promise<number[]> {
    const { nodeIds } = (await this.cdp.send("DOM.querySelectorAll", { nodeId: under, selector }, this.sessionId)) as { nodeIds: number[] };
    const shown: number[] = [];
    const page = nodeIds.length ? await this.pageArea() : null;
    for (const id of nodeIds) if (await this.shown(id, page)) shown.push(id);
    return shown;
  }

  /**
   * What a box holds, taken away: focused, everything chosen, and deleted with no key sent (a key runs the page's own
   * handlers, which may move the focus), only while the focus is on it. Whether nothing of it is left in the page, known
   * for sure: the browser said it has no such node, the box is out of the document, or it read back empty; false when
   * it still holds anything, the focus would not go on it or stay, or the browser could not be asked.
   */
  async clear(box: BoxRef): Promise<boolean> {
    await this.cdp.send("DOM.focus", box, this.sessionId).catch(() => {});
    const objectId = await this.cdp.send("DOM.resolveNode", box, this.sessionId).then(
      (answer) => (answer as { object?: { objectId?: string } }).object?.objectId ?? null,
      (error: unknown) => (error instanceof BrowserError && /^no node/i.test(error.said) ? "gone" : null),
    );
    if (objectId === "gone") return true;
    if (objectId === null) return false;
    const remove = `function () {
      if (!this.isConnected) return true;
      const root = this.getRootNode();
      if (root.activeElement !== this) return false;
      ${CHOOSE_ALL}
      if (root.activeElement !== this) return false;
      this.ownerDocument.execCommand("delete");
      return !this.isConnected || ("value" in this ? this.value : this.textContent) === "";
    }`;
    const { result } = (await this.cdp.send("Runtime.callFunctionOn", { objectId, functionDeclaration: remove, returnByValue: true }, this.sessionId).catch(() => ({ result: { value: false } }))) as { result: { value?: unknown } };
    await this.cdp.send("Runtime.releaseObject", { objectId }, this.sessionId).catch(() => {});
    return result.value === true;
  }

  /** Enter, pressed in the box `box` only while the page's focus is on it (never into whatever took the focus); whether it was. */
  async pressEnterIn(box: BoxRef): Promise<boolean> {
    if ((await this.focused(box)) !== true) return false;
    await this.cdp.send("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 }, this.sessionId);
    await this.cdp.send("Input.dispatchKeyEvent", { type: "char", key: "Enter", text: "\r" }, this.sessionId);
    await this.cdp.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 }, this.sessionId);
    return true;
  }
}
