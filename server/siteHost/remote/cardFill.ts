// A one-time card typed into a checkout (browser.ts's Tab.fillCard; the purchases module's purchases_pay, through
// ../cardFill.ts on the archive's machine), by the bridge's own checks for a login (browser.ts's login), with one
// allowance a login never has: a card's boxes usually sit in the payment provider's own frame (Stripe, Adyen,
// Braintree, Shopify), so a box may be in a frame of another origin, but only of an origin the purchase names as its
// payment provider's, and only in a frame the checkout's page itself holds and shows.
//
//   where       the tab's origin exactly one of the purchase's (https); a box in the page's own document, or in a frame of
//               the page whose origin is exactly one of the purchase's payment frames, its frame element shown in the
//               page; never a hidden box, and never a frame of any other origin
//   which       by the box's own words (autocomplete's cc-*, else its name, id, label or placeholder): one card-number
//               box, one expiry box or one month and one year, at most one security-code box and at most one name box;
//               more than one of a kind shown, or none for the number or the expiry, and nothing is typed
//   typing      each box given the focus and typed only while the focus is on it (Frame.typeInto), a list's choice the
//               option that says it (choiceOf); the tab's address and each frame's read again once all are typed, and the
//               fill refused if either moved. A fill refused once a box is typed clears every box it typed and sets
//               every list it chose back to its earlier choice first, and says which it could not (a box the focus will
//               not go back on, a list that will not take its choice back)
//   after       nothing is sent: the agent places the order, as a person would press Pay. The boxes are kept among those an
//               outline writes nothing under. The answer says which boxes were filled, never with what
//
// Plain TypeScript run by Node's own type stripping, with no package (session.ts says why).

import { type Cdp, Refused } from "./cdp.ts";
import { Frame } from "./frame.ts";

/** A fill refused once some of the card reached the page's boxes: each cleared first, or said. */
export class RefusedOnceTyped extends Refused {}

/** A one-time card, as the purchases module hands it over and nobody else sees it. */
export interface OneTimeCard {
  readonly number: string;
  readonly expMonth: number;
  readonly expYear: number;
  readonly cvc: string | null;
  /** The name on the card, for a checkout that asks it. */
  readonly name: string | null;
}

/** Where a card may be typed: the checkout's origins, and its payment provider's frames' origins. */
export interface CardRule {
  readonly origins: readonly string[];
  readonly frames: readonly string[];
}

/** A box of a card form, by what it asks. */
export type CardBox = "number" | "expiry" | "month" | "year" | "cvc" | "name";

/** What a fill answers: the page it was typed on, the boxes filled, and the frames' origins they were in. */
export interface CardFilled {
  readonly status: "filled";
  readonly page: string;
  readonly boxes: readonly CardBox[];
  readonly frames: readonly string[];
}

/** The tab a card is typed into, as Tab lends it. */
export interface CardTab {
  readonly cdp: Cdp;
  readonly page: Frame;
  /** The tab's address, read now. */
  readonly address: () => Promise<string>;
}

/** The words a box is known by, lower-cased: each of its attributes that names what it asks. */
const WORDS = ["autocomplete", "name", "id", "placeholder", "aria-label", "data-fieldtype", "data-elements-stable-field-name", "title"];

/** Which card box a box is, by its attributes; null for any other. autocomplete's own word wins when it gives one. */
export function cardBoxOf(attributes: Readonly<Record<string, string>>): CardBox | null {
  const auto = (attributes.autocomplete ?? "").toLowerCase().split(/\s+/);
  if (auto.includes("cc-number")) return "number";
  if (auto.includes("cc-exp")) return "expiry";
  if (auto.includes("cc-exp-month")) return "month";
  if (auto.includes("cc-exp-year")) return "year";
  if (auto.includes("cc-csc")) return "cvc";
  if (auto.includes("cc-name")) return "name";
  const said = WORDS.filter((word) => word !== "autocomplete").map((word) => attributes[word] ?? "").join(" ").toLowerCase();
  if (/(card|cc)[\s_-]*(number|num|no\b)|cardnumber|encryptedcardnumber/.test(said)) return "number";
  if (/cvc|cvv|\bcsc\b|security[\s_-]*code|card[\s_-]*code|encryptedsecuritycode/.test(said)) return "cvc";
  if (/exp\w*[\s_-]*month|encryptedexpirymonth/.test(said)) return "month";
  if (/exp\w*[\s_-]*year|encryptedexpiryyear/.test(said)) return "year";
  if (/expir|\bexp\b|mm\s*\/\s*yy|encryptedexpirydate/.test(said)) return "expiry";
  if (/name[\s_-]*on[\s_-]*card|card[\s_-]*holder|holder[\s_-]*name/.test(said)) return "name";
  return null;
}

/** What is typed into a box of `kind` for `card`: an expiry as its box shows it (MM/YY, or MM/YYYY when it asks a four-digit year). */
export function cardText(kind: CardBox, card: OneTimeCard, attributes: Readonly<Record<string, string>>): string | null {
  const month = String(card.expMonth).padStart(2, "0");
  const year = String(card.expYear);
  switch (kind) {
    case "number":
      return card.number.replace(/\D/g, "");
    case "expiry":
      return /yyyy/i.test(attributes.placeholder ?? "") ? `${month}/${year}` : `${month}/${year.slice(-2)}`;
    case "month":
      return month;
    case "year":
      return /^\d{2}$/.test(attributes.placeholder ?? "") || /^yy$/i.test(attributes.placeholder ?? "") || attributes.maxlength === "2" ? year.slice(-2) : year;
    case "cvc":
      return card.cvc;
    case "name":
      return card.name;
  }
}

/** A box found: its document, its node there, what it asks, its attributes, and whether it is a <select>. */
interface Found {
  readonly frame: Frame;
  readonly nodeId: number;
  /** Its node's backend id, which stays its own while the page keeps it. */
  readonly backendNodeId: number;
  readonly kind: CardBox;
  readonly attributes: Record<string, string>;
  readonly select: boolean;
  /** The frame's origin, or null for the page's own document. */
  readonly origin: string | null;
}

const BOXES = "input:not([type=hidden]):not([type=checkbox]):not([type=radio]):not([type=submit]):not([type=button]), select";

/** The shown card boxes of one document. */
async function boxesOf(frame: Frame, origin: string | null): Promise<Found[]> {
  const found: Found[] = [];
  for (const nodeId of await frame.shownAll(await frame.root(), BOXES)) {
    const { node } = (await frame.cdp.send("DOM.describeNode", { nodeId }, frame.sessionId)) as { node: { backendNodeId: number; nodeName?: string; attributes?: string[] } };
    const list = node.attributes ?? [];
    const attributes: Record<string, string> = {};
    for (let i = 0; i + 1 < list.length; i += 2) attributes[list[i]!.toLowerCase()] = list[i + 1]!;
    const kind = cardBoxOf(attributes);
    if (kind) found.push({ frame, nodeId, backendNodeId: node.backendNodeId, kind, attributes, select: (node.nodeName ?? "").toUpperCase() === "SELECT", origin });
  }
  return found;
}

const originOf = (address: string): string | null => {
  try {
    return new URL(address).origin;
  } catch {
    return null;
  }
};

/** The frames of the page another process draws, each attached for the fill: its session, its frame (target) id and its address. */
async function childFrames(tab: CardTab): Promise<{ frames: Array<{ sessionId: string; targetId: string; url: string }>; done: () => Promise<void> }> {
  const frames: Array<{ sessionId: string; targetId: string; url: string }> = [];
  const stop = tab.cdp.on("Target.attachedToTarget", tab.page.sessionId, (params) => {
    const info = params.targetInfo as { type?: string; targetId?: string; url?: string } | undefined;
    if (info?.type === "iframe" && info.targetId && typeof params.sessionId === "string") frames.push({ sessionId: params.sessionId, targetId: info.targetId, url: info.url ?? "" });
  });
  await tab.cdp.send("Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: false, flatten: true }, tab.page.sessionId);
  // Chrome tells each frame already there as it attaches, before or just after its answer.
  await new Promise((done) => setTimeout(done, 300));
  stop();
  return {
    frames,
    done: async () => {
      await tab.cdp.send("Target.setAutoAttach", { autoAttach: false, waitForDebuggerOnStart: false, flatten: true }, tab.page.sessionId).catch(() => {});
      for (const { sessionId } of frames) await tab.cdp.send("Target.detachFromTarget", { sessionId }).catch(() => {});
    },
  };
}

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];

/**
 * The index of the option of a <select> of `kind` (its options as [value, words]) that says `text`, or -1 for none: an
 * option says it by its value or words, whole or one word of them, as the number (03 or 3), a month's name or its first
 * three letters (March, Mar), or a year's last two digits (29 for 2029).
 */
export function choiceOf(options: ReadonlyArray<readonly [string, string]>, kind: CardBox, text: string): number {
  const says = new Set([text.toLowerCase()]);
  if (/^\d+$/.test(text)) says.add(String(Number(text)));
  const month = kind === "month" ? MONTHS[Number(text) - 1] : undefined;
  if (month) says.add(month).add(month.slice(0, 3));
  if (kind === "year" && /^\d{4}$/.test(text)) says.add(text.slice(-2));
  return options.findIndex((option) =>
    option.some((said) => {
      const words = said.trim().toLowerCase();
      return says.has(words) || words.split(/[^\p{L}\p{N}]+/u).some((word) => says.has(word));
    }),
  );
}

/**
 * Sets a <select> to the option that says `text` (choiceOf), or with `text` null to the option numbered `back`, as a
 * person's choice would, firing input and change: the index it held before.
 */
async function choose(found: Found, text: string | null, back = -1): Promise<number> {
  await found.frame.focusOn({ nodeId: found.nodeId });
  const { object } = (await found.frame.cdp.send("DOM.resolveNode", { nodeId: found.nodeId }, found.frame.sessionId)) as { object: { objectId?: string } };
  if (!object.objectId) throw new Refused("the card was not typed: a box left the page");
  const call = (functionDeclaration: string, args: unknown[]) =>
    found.frame.cdp.send("Runtime.callFunctionOn", { objectId: object.objectId, functionDeclaration, arguments: args.map((value) => ({ value })), returnByValue: true }, found.frame.sessionId) as Promise<{ result: { value?: unknown } }>;
  try {
    let index = back;
    if (text !== null) {
      const { result: listed } = await call("function () { return [...this.options].map((o) => [o.value, o.textContent]); }", []);
      const options = Array.isArray(listed.value) ? (listed.value as Array<[string, string]>) : [];
      index = choiceOf(options, found.kind, text);
      if (index < 0) throw new Refused(`the card was not typed: its ${found.kind} list has no choice for it`);
    }
    const set = `function (index) {
      const before = this.selectedIndex;
      this.selectedIndex = index;
      this.dispatchEvent(new Event("input", { bubbles: true }));
      this.dispatchEvent(new Event("change", { bubbles: true }));
      return before;
    }`;
    const { result } = await call(set, [index]);
    if (typeof result.value !== "number") throw new Refused(`the card was not typed: its ${found.kind} list took no choice`);
    return result.value;
  } finally {
    await found.frame.cdp.send("Runtime.releaseObject", { objectId: object.objectId }, found.frame.sessionId).catch(() => {});
  }
}

/** `card` typed into the tab's checkout by `rule` (see the top). */
export async function fillCard(tab: CardTab, card: OneTimeCard, rule: CardRule): Promise<CardFilled> {
  const before = await tab.address();
  const origin = originOf(before);
  if (!origin || !before.startsWith("https://")) throw new Refused("the card was not typed: the tab is at no https address");
  if (!rule.origins.includes(origin)) throw new Refused(`the card was not typed: the tab is at ${origin}, not the checkout the purchase was approved for`);
  const page = (() => {
    const url = new URL(before);
    return url.origin + url.pathname;
  })();
  const children = await childFrames(tab);
  const typed: Found[] = [];
  const chosen = new Map<Found, number>();
  try {
    const found = await boxesOf(tab.page, null);
    for (const child of children.frames) {
      const frameOrigin = originOf(child.url);
      if (!frameOrigin || !rule.frames.includes(frameOrigin)) continue;
      // The frame's element in the page must be shown: a payment frame tucked away is no box a person sees.
      const { backendNodeId } = (await tab.cdp.send("DOM.getFrameOwner", { frameId: child.targetId }, tab.page.sessionId).catch(() => ({}))) as { backendNodeId?: number };
      const owner = backendNodeId === undefined ? null : await tab.page.nodeOf(backendNodeId);
      if (owner === null || !(await tab.page.shown(owner))) continue;
      const frame = new Frame(tab.cdp, child.sessionId, tab.page.typed);
      await tab.cdp.send("DOM.enable", {}, child.sessionId).catch(() => {});
      found.push(...(await boxesOf(frame, frameOrigin)));
    }
    const of = (kind: CardBox) => found.filter((box) => box.kind === kind);
    for (const kind of ["number", "expiry", "month", "year", "cvc", "name"] as const) {
      if (of(kind).length > 1) throw new Refused(`the card was not typed: more than one ${kind} box is shown`);
    }
    if (of("number").length === 0) throw new Refused("the card was not typed: no card-number box is shown in the page or its payment provider's frame");
    const expiry = of("expiry").length === 1 ? of("expiry") : of("month").length === 1 && of("year").length === 1 ? [...of("month"), ...of("year")] : null;
    if (!expiry) throw new Refused("the card was not typed: no expiry box (or month and year) is shown");
    const plan = [...of("number"), ...expiry, ...of("cvc"), ...of("name")];
    try {
      for (const box of plan) {
        const text = cardText(box.kind, card, box.attributes);
        if (text === null) continue;
        if (box.select) {
          typed.push(box);
          chosen.set(box, await choose(box, text));
        } else await box.frame.typeInto({ backendNodeId: box.backendNodeId }, text, () => typed.push(box));
      }
      // Read again where it was all typed: the tab and each frame used.
      const moved = (await tab.address()) !== before
        || (await Promise.all([...new Set(typed.map((box) => box.frame))].filter((frame) => frame !== tab.page).map(async (frame) => {
          const child = children.frames.find((one) => one.sessionId === frame.sessionId)!;
          const { targetInfo } = (await tab.cdp.send("Target.getTargetInfo", { targetId: child.targetId }).catch(() => ({ targetInfo: {} }))) as { targetInfo: { url?: string } };
          return originOf(targetInfo.url ?? "") !== originOf(child.url);
        }))).some(Boolean);
      if (moved) throw new Refused("the card was not left typed: the page or its payment frame moved while it was typed");
    } catch (error) {
      const boxes = typed.filter((box) => !box.select);
      if (boxes.length === 0 && chosen.size === 0) throw error;
      const kept: CardBox[] = [];
      for (const box of boxes) if (!(await box.frame.clear({ backendNodeId: box.backendNodeId }).catch(() => false))) kept.push(box.kind);
      const back: CardBox[] = [];
      const held: CardBox[] = [];
      for (const [box, before] of chosen) ((await choose(box, null, before).then(() => true, () => false)) ? back : held).push(box.kind);
      const lists = (kinds: CardBox[]) => `its ${kinds.join(" and ")} list${kinds.length === 1 ? " was" : "s were"}`;
      const why = error instanceof Error ? error.message : String(error);
      if (kept.length === 0 && held.length === 0) {
        throw new RefusedOnceTyped(`${why}, and ${[...(boxes.length > 0 ? ["what was typed was cleared"] : []), ...(back.length > 0 ? [`${lists(back)} set back`] : [])].join(" and ")}`);
      }
      const left = [
        ...(kept.length > 0 ? [`its ${kept.join(" and ")} box${kept.length === 1 ? "" : "es"} could not be cleared (the browser could not be asked, the focus would not go on ${kept.length === 1 ? "it, or it" : "them, or they"} did not read back empty)`] : []),
        ...(held.length > 0 ? [`${lists(held)} not set back`] : []),
      ];
      throw new RefusedOnceTyped(`${why}; ${left.join(", and ")}, so the card may still be typed there: no snapshot or screenshot of the page until he clears it`);
    }
    return { status: "filled", page, boxes: typed.map((box) => box.kind), frames: [...new Set(typed.flatMap((box) => (box.origin ? [box.origin] : [])))] };
  } finally {
    await children.done();
  }
}
