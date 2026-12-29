// The card fill (cardFill.ts) over a made-up DevTools connection that answers as Chrome would for a made-up checkout:
// its page at https://shop.example, its card boxes in a payment provider's frame of another origin (a process of its
// own, reached through a session of its own), and a decoy frame of a third origin with a card box of its own. No browser,
// no site, no real card: a test card number.

import { describe, expect, it } from "vitest";
import { BrowserError, type Cdp, Refused } from "./cdp.ts";
import { cardBoxOf, cardText, choiceOf, fillCard, type OneTimeCard, RefusedOnceTyped } from "./cardFill.ts";
import { Frame } from "./frame.ts";
import { chooseCheckout } from "../cardFill.ts";

const CARD: OneTimeCard = { number: "4242 4242 4242 4242", expMonth: 3, expYear: 2029, cvc: "123", name: "Made-up Name" };
const RULE = { origins: ["https://shop.example"], frames: ["https://js.payments.example"] };
const PAGE = "https://shop.example/checkout";

interface Box {
  readonly session: string;
  readonly attributes: Record<string, string>;
  readonly nodeName?: string;
  /** A <select>'s options, as [value, words]. */
  readonly options?: ReadonlyArray<readonly [string, string]>;
  /** Whether the page lets the box take the focus (true unless said). */
  readonly focusable?: boolean;
  /** The page lets the box take the focus once only (a modal drawn over it after). */
  readonly focusOnce?: boolean;
  /** The box of its document the page moves the focus to when this one gets a key (a widget that takes the keys typed). */
  readonly onKey?: number;
  /** The box of its document the page moves the focus to when this one's contents are chosen. */
  readonly onChosen?: number;
}

interface Made {
  /** The boxes of each document, by node id: the page's ("page") and each frame's session. */
  boxes: Record<number, Box>;
  /** The frames the page holds: their session, target, address and element in the page (by node id). */
  frames: Array<{ sessionId: string; targetId: string; url: string; owner: number }>;
  /** Elements not shown. */
  hidden?: number[];
  /** What happens to the tab as text goes in: its address, its DevTools connection lost, a box gone from the page. */
  onText?: (page: { address: string; lost: boolean; gone: Set<number> }) => void;
}

/** A made-up DevTools connection over the made-up checkout; every call kept, with its session. */
function madeUp(made: Made) {
  const page = { address: PAGE, focus: new Map<string, number>(), chosen: new Map<number, string>(), selected: new Map<number, number>(), focused: new Set<number>(), into: [] as string[], values: new Map<number, string>(), emptied: [] as number[], lost: false, gone: new Set<number>() };
  const sent: Array<{ method: string; params: Record<string, unknown>; sessionId?: string }> = [];
  const listeners: Array<{ method: string; sessionId?: string; listen: (params: Record<string, unknown>) => void }> = [];
  const id = (params: Record<string, unknown>) => (params.nodeId ?? params.backendNodeId) as number;
  /** What a box holds, deleted. */
  const empty = (node: number) => {
    page.values.set(node, "");
    page.emptied.push(node);
  };
  const answer = (method: string, params: Record<string, unknown>, sessionId?: string): Record<string, unknown> => {
    switch (method) {
      case "Target.setAutoAttach":
        if (params.autoAttach) for (const frame of made.frames) for (const one of listeners) if (one.method === "Target.attachedToTarget" && one.sessionId === sessionId) one.listen({ sessionId: frame.sessionId, targetInfo: { type: "iframe", targetId: frame.targetId, url: frame.url } });
        return {};
      case "Target.getTargetInfo":
        return { targetInfo: { url: made.frames.find((frame) => frame.targetId === params.targetId)?.url ?? page.address } };
      case "DOM.getDocument":
        return { root: { nodeId: sessionId === "page" ? 1 : 1000 } };
      case "DOM.querySelectorAll":
        return { nodeIds: Object.entries(made.boxes).filter(([, box]) => box.session === sessionId).map(([n]) => Number(n)) };
      case "DOM.getContentQuads":
        return { quads: made.hidden?.includes(id(params)) ? [] : [[10, 10, 210, 10, 210, 40, 10, 40]] };
      case "CSS.getComputedStyleForNode":
        return { computedStyle: [{ name: "display", value: "block" }, { name: "visibility", value: "visible" }, { name: "opacity", value: "1" }] };
      case "DOM.describeNode": {
        const box = made.boxes[id(params)];
        return { node: { backendNodeId: id(params), nodeName: box?.nodeName ?? "INPUT", attributes: Object.entries(box?.attributes ?? {}).flat() } };
      }
      case "DOM.getFrameOwner":
        return { backendNodeId: made.frames.find((frame) => frame.targetId === params.frameId)!.owner };
      case "DOM.pushNodesByBackendIdsToFrontend":
        return { nodeIds: params.backendNodeIds };
      case "DOM.focus": {
        const box = made.boxes[id(params)];
        if (box?.focusable !== false && !(box?.focusOnce && page.focused.has(id(params)))) page.focus.set(sessionId!, id(params));
        page.focused.add(id(params));
        return {};
      }
      case "DOM.resolveNode":
        if (page.gone.has(id(params))) throw new BrowserError("No node found for given backend id");
        return { object: { objectId: `${sessionId}:${id(params)}` } };
      case "Runtime.callFunctionOn": {
        const [session, node] = String(params.objectId).split(":");
        const declaration = String(params.functionDeclaration);
        if (declaration.includes("execCommand")) {
          if (page.focus.get(session!) !== Number(node)) return { result: { value: false } };
          empty(Number(node));
          return { result: { value: page.values.get(Number(node)) === "" } };
        }
        if (declaration.includes("activeElement")) return { result: { value: page.focus.get(session!) === Number(node) } };
        if (declaration.includes("isConnected")) return { result: { value: Number(node) in made.boxes } };
        if (declaration.includes("getSelection")) {
          const to = made.boxes[Number(node)]?.onChosen;
          if (to !== undefined) page.focus.set(session!, to);
          return { result: {} };
        }
        const options = made.boxes[Number(node)]?.options ?? [];
        if (declaration.includes("this.options")) return { result: { value: options } };
        const index = (params.arguments as Array<{ value: number }>)[0]!.value;
        const before = page.selected.get(Number(node)) ?? 0;
        page.selected.set(Number(node), index);
        page.chosen.set(Number(node), options[index]![1]);
        return { result: { value: before } };
      }
      case "Input.dispatchKeyEvent": {
        const to = made.boxes[page.focus.get(sessionId!) ?? -1]?.onKey;
        if (params.type === "rawKeyDown" && params.key !== "Enter" && to !== undefined) page.focus.set(sessionId!, to);
        if (params.type === "rawKeyDown" && params.key === "Backspace" && page.focus.has(sessionId!)) empty(page.focus.get(sessionId!)!);
        return {};
      }
      case "Input.insertText":
        page.into.push(`${sessionId}:${page.focus.get(sessionId!)}`);
        if (page.focus.has(sessionId!)) page.values.set(page.focus.get(sessionId!)!, String(params.text));
        made.onText?.(page);
        return {};
      default:
        return {};
    }
  };
  const cdp = {
    send: async (method: string, params: Record<string, unknown> = {}, sessionId?: string) => {
      sent.push({ method, params, sessionId });
      if (page.lost) throw new Refused("the browser's DevTools connection closed");
      return answer(method, params, sessionId);
    },
    on: (method: string, sessionId: string | undefined, listen: (params: Record<string, unknown>) => void) => {
      const one = { method, sessionId, listen };
      listeners.push(one);
      return () => listeners.splice(listeners.indexOf(one), 1);
    },
  } as unknown as Cdp;
  const tab = { cdp, page: new Frame(cdp, "page", new Set()), address: async () => page.address };
  /** What was typed, by session, in order. */
  const typed = () => sent.filter((one) => one.method === "Input.insertText").map((one) => `${one.sessionId}: ${one.params.text}`);
  /** The boxes whose contents were deleted, by node id, in order. */
  const cleared = () => [...page.emptied];
  return { tab, sent, typed, cleared, page };
}

const stripeLike = (): Made => ({
  boxes: {
    10: { session: "page", attributes: { autocomplete: "email", name: "email" } },
    50: { session: "page", attributes: { title: "Secure payment input frame" }, nodeName: "IFRAME" },
    101: { session: "pay", attributes: { autocomplete: "cc-number", name: "cardnumber" } },
    102: { session: "pay", attributes: { autocomplete: "cc-exp", placeholder: "MM / YY" } },
    103: { session: "pay", attributes: { autocomplete: "cc-csc", placeholder: "CVC" } },
    201: { session: "decoy", attributes: { autocomplete: "cc-number" } },
  },
  frames: [
    { sessionId: "pay", targetId: "pay-frame", url: "https://js.payments.example/v3/elements-inner-card.html", owner: 50 },
    { sessionId: "decoy", targetId: "decoy-frame", url: "https://tracker.example/frame.html", owner: 51 },
  ],
});

describe("the card fill", () => {
  it("types the card into the payment provider's frame the purchase names, and never into a frame of another origin", async () => {
    const { tab, typed, sent } = madeUp(stripeLike());
    expect(await fillCard(tab, CARD, RULE)).toEqual({ status: "filled", page: PAGE, boxes: ["number", "expiry", "cvc"], frames: ["https://js.payments.example"] });
    expect(typed()).toEqual(["pay: 4242424242424242", "pay: 03/29", "pay: 123"]);
    expect(sent.some((one) => one.sessionId === "decoy" && one.method === "DOM.querySelectorAll")).toBe(false);
    expect(sent.filter((one) => one.method === "Target.detachFromTarget").map((one) => one.params.sessionId)).toEqual(["pay", "decoy"]);
  });

  it("types into the page's own document, and chooses a month and a year from their lists", async () => {
    const months = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
    const { tab, typed, page } = madeUp({
      boxes: {
        11: { session: "page", attributes: { name: "card_number", id: "card-number" } },
        12: { session: "page", attributes: { autocomplete: "cc-exp-month" }, nodeName: "SELECT", options: [["", "Month"], ...months.map((name, i) => [String(i + 1), name] as const)] },
        13: { session: "page", attributes: { autocomplete: "cc-exp-year" }, nodeName: "SELECT", options: [["", "YY"], ...[26, 27, 28, 29, 30].map((yy) => [String(yy), String(yy)] as const)] },
        14: { session: "page", attributes: { name: "cvv", type: "password" } },
      },
      frames: [],
    });
    expect((await fillCard(tab, CARD, RULE)).boxes).toEqual(["number", "month", "year", "cvc"]);
    expect(typed()).toEqual(["page: 4242424242424242", "page: 123"]);
    expect([page.chosen.get(12), page.chosen.get(13)]).toEqual(["March", "29"]);
  });

  it("clears the card number it typed when a list has no choice for the card, before it refuses", async () => {
    const { tab, typed, cleared } = madeUp({
      boxes: {
        11: { session: "page", attributes: { autocomplete: "cc-number" } },
        12: { session: "page", attributes: { autocomplete: "cc-exp-month" }, nodeName: "SELECT", options: [["", "Mois"], ["janvier", "janvier"], ["mars", "mars"]] },
        13: { session: "page", attributes: { autocomplete: "cc-exp-year" }, nodeName: "SELECT", options: [["2029", "2029"]] },
      },
      frames: [],
    });
    await expect(fillCard(tab, CARD, RULE)).rejects.toThrow(/month list has no choice/);
    expect(typed()).toEqual(["page: 4242424242424242"]);
    expect(cleared()).toEqual([11]);
  });

  it("sets a list it chose back to its earlier choice when a later list has no choice for the card, and says so", async () => {
    const { tab, typed, cleared, page } = madeUp({
      boxes: {
        11: { session: "page", attributes: { autocomplete: "cc-number" } },
        12: { session: "page", attributes: { autocomplete: "cc-exp-month" }, nodeName: "SELECT", options: [["", "Month"], ["01", "January"], ["02", "February"], ["03", "March"]] },
        13: { session: "page", attributes: { autocomplete: "cc-exp-year" }, nodeName: "SELECT", options: [["", "Year"], ["2027", "2027"], ["2028", "2028"]] },
      },
      frames: [],
    });
    const refused = fillCard(tab, CARD, RULE);
    await expect(refused).rejects.toThrow(/year list has no choice for it, and what was typed was cleared and its month list was set back$/);
    await expect(refused).rejects.toBeInstanceOf(RefusedOnceTyped);
    expect(typed()).toEqual(["page: 4242424242424242"]);
    expect(cleared()).toEqual([11]);
    expect([page.chosen.get(12), page.selected.get(12)]).toEqual(["Month", 0]);
  });

  it("clears every box it typed when a later box cannot be typed, before it refuses", async () => {
    const made = stripeLike();
    made.boxes[103] = { ...made.boxes[103]!, focusable: false };
    const { tab, typed, cleared } = madeUp(made);
    await expect(fillCard(tab, CARD, RULE)).rejects.toThrow(/focus is not on the box/);
    expect(typed()).toEqual(["pay: 4242424242424242", "pay: 03/29"]);
    expect(cleared()).toEqual([101, 102]);
  });

  it("sends no key a box's page could move the focus on: each box's text goes into that box", async () => {
    const made = stripeLike();
    made.boxes[101] = { ...made.boxes[101]!, onKey: 103 };
    const { tab, page } = madeUp(made);
    await fillCard(tab, CARD, RULE);
    expect(page.into).toEqual(["pay:101", "pay:102", "pay:103"]);
  });

  it("types nothing, and says none of the card reached a box, when the focus leaves the number box as its contents are chosen", async () => {
    const made = stripeLike();
    made.boxes[101] = { ...made.boxes[101]!, onChosen: 103 };
    const { tab, typed } = madeUp(made);
    const refused = fillCard(tab, CARD, RULE);
    await expect(refused).rejects.toThrow(/the focus left the box it was meant for/);
    await expect(refused).rejects.not.toBeInstanceOf(RefusedOnceTyped);
    expect(typed()).toEqual([]);
  });

  it("types nothing on a tab of another origin than the purchase's", async () => {
    const { tab, typed, page } = madeUp(stripeLike());
    page.address = "https://elsewhere.example/checkout";
    const refused = fillCard(tab, CARD, RULE);
    await expect(refused).rejects.toThrow(/not the checkout the purchase was approved for/);
    await expect(refused).rejects.not.toBeInstanceOf(RefusedOnceTyped);
    expect(typed()).toEqual([]);
  });

  it("types nothing when the only card boxes are in a frame of an origin the purchase does not name, or a frame not shown", async () => {
    const made = stripeLike();
    const other = madeUp(made);
    await expect(fillCard(other.tab, CARD, { ...RULE, frames: ["https://js.other.example"] })).rejects.toThrow(/no card-number box/);
    const tucked = madeUp({ ...made, hidden: [50] });
    await expect(fillCard(tucked.tab, CARD, RULE)).rejects.toThrow(/no card-number box/);
    expect([...other.typed(), ...tucked.typed()]).toEqual([]);
  });

  it("types nothing when two card-number boxes are shown", async () => {
    const made = stripeLike();
    made.boxes[12] = { session: "page", attributes: { autocomplete: "cc-number" } };
    const { tab, typed } = madeUp(made);
    await expect(fillCard(tab, CARD, RULE)).rejects.toThrow(/more than one number box/);
    expect(typed()).toEqual([]);
  });

  it("clears every box it typed when the page moved while it typed", async () => {
    const { tab, page, cleared } = madeUp({ ...stripeLike(), onText: (page) => (page.address = "https://shop.example/elsewhere") });
    await expect(fillCard(tab, CARD, RULE)).rejects.toThrow(/moved while it was typed, and what was typed was cleared$/);
    expect(cleared()).toEqual([101, 102, 103]);
    expect([...page.values.values()]).toEqual(["", "", ""]);
  });

  it("clears a box whose page moves the focus on a key, with no key, and says so only once it holds nothing", async () => {
    const made = stripeLike();
    made.boxes[101] = { ...made.boxes[101]!, onKey: 103 };
    const { tab, page, sent } = madeUp({ ...made, onText: (at) => (at.address = "https://shop.example/elsewhere") });
    await expect(fillCard(tab, CARD, RULE)).rejects.toThrow(/what was typed was cleared$/);
    expect(page.values.get(101)).toBe("");
    expect(sent.filter((one) => one.method === "Input.dispatchKeyEvent")).toEqual([]);
  });

  it("says the card may still be typed when the browser's connection is lost after a box is typed, and never that it was cleared", async () => {
    const { tab, page } = madeUp({ ...stripeLike(), onText: (at) => (at.lost = true) });
    const refused = fillCard(tab, CARD, RULE);
    await expect(refused).rejects.toThrow(/its number box could not be cleared .* so the card may still be typed there/);
    await expect(refused).rejects.not.toThrow(/what was typed was cleared/);
    expect(page.values.get(101)).toBe("4242424242424242");
  });

  it("says what was typed was cleared when a box it typed is gone from the page, the browser saying it has no such node", async () => {
    const { tab, cleared } = madeUp({
      ...stripeLike(),
      onText: (at) => {
        at.address = "https://shop.example/elsewhere";
        at.gone.add(101);
      },
    });
    await expect(fillCard(tab, CARD, RULE)).rejects.toThrow(/moved while it was typed, and what was typed was cleared$/);
    expect(cleared()).toEqual([102, 103]);
  });

  it("says the card may still be typed when a box it typed will not take the focus back to be cleared", async () => {
    const made = stripeLike();
    made.boxes[101] = { ...made.boxes[101]!, focusOnce: true };
    const { tab, page, cleared } = madeUp({ ...made, onText: (at) => (at.address = "https://shop.example/elsewhere") });
    const refused = fillCard(tab, CARD, RULE);
    await expect(refused).rejects.toThrow(/its number box could not be cleared .* so the card may still be typed there/);
    await expect(refused).rejects.not.toThrow(/what was typed was cleared/);
    expect(page.focus.get("pay")).not.toBe(101);
    expect(cleared()).toEqual([102, 103]);
    expect(page.values.get(101)).toBe("4242424242424242");
  });
});

describe("a card box", () => {
  it("is known by autocomplete first, else by its words", () => {
    expect(cardBoxOf({ autocomplete: "cc-number" })).toBe("number");
    expect(cardBoxOf({ "data-fieldtype": "encryptedCardNumber" })).toBe("number");
    expect(cardBoxOf({ name: "exp-date", placeholder: "MM / YY" })).toBe("expiry");
    expect(cardBoxOf({ name: "expiryMonth" })).toBe("month");
    expect(cardBoxOf({ "aria-label": "Security code" })).toBe("cvc");
    expect(cardBoxOf({ name: "phone_number" })).toBeNull();
    expect(cardBoxOf({ name: "email" })).toBeNull();
  });

  it("is chosen from a list by the option that says the month or the year, in any of the forms a checkout lists them", () => {
    const months: Array<[string, string]> = [["", "Month"], ["01", "01 - Jan"], ["02", "02 - Feb"], ["03", "03 - Mar"], ["11", "11 - Nov"]];
    expect(choiceOf(months, "month", "03")).toBe(3);
    expect(choiceOf([["", "Month"], ["1", "1"], ["3", "3"], ["11", "11"]], "month", "01")).toBe(1);
    expect(choiceOf([["", "Month"], ["m1", "January"], ["m3", "March"]], "month", "03")).toBe(2);
    expect(choiceOf([["", "Year"], ["2028", "2028"], ["2029", "2029"]], "year", "2029")).toBe(2);
    expect(choiceOf([["", "YY"], ["28", "28"], ["29", "29"]], "year", "2029")).toBe(2);
    expect(choiceOf([["", "Year"], ["2129", "2129"], ["2928", "2928"]], "year", "2029")).toBe(-1);
    expect(choiceOf([["", "Month"], ["11", "11"], ["12", "12"]], "month", "01")).toBe(-1);
  });

  it("is typed as it shows the expiry", () => {
    expect(cardText("expiry", CARD, { placeholder: "MM / YYYY" })).toBe("03/2029");
    expect(cardText("year", CARD, { maxlength: "2" })).toBe("29");
    expect(cardText("year", CARD, {})).toBe("2029");
  });
});

describe("the checkout tab", () => {
  const pages = [
    { targetId: "a", url: "https://shop.example/checkout?step=payment" },
    { targetId: "b", url: "https://news.example/" },
  ];
  it("is the one open at the address named, else at its page, on the purchase's own origin", () => {
    expect(chooseCheckout(pages, "https://shop.example/checkout?step=payment", ["https://shop.example"])).toBe("a");
    expect(chooseCheckout(pages, "https://shop.example/checkout", ["https://shop.example"])).toBe("a");
    expect(() => chooseCheckout(pages, "https://news.example/", ["https://shop.example"])).toThrow(/not the checkout/);
    expect(() => chooseCheckout([...pages, { targetId: "c", url: "https://shop.example/checkout?x=1" }], "https://shop.example/checkout", ["https://shop.example"])).toThrow(/2 tabs/);
  });

  // The owner's browser direction: his everyday Chrome is never reached over remote debugging, so no other browser is looked in.
  it("is refused when the export browser has none, naming that browser alone", () => {
    expect(() => chooseCheckout([{ targetId: "e", url: "https://news.example/" }], PAGE, RULE.origins)).toThrow(/^no tab of the export browser is open at https:\/\/shop\.example\/checkout$/);
  });
});
