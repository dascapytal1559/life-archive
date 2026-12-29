// The purchase steps (purchases.ts) over a made-up wallet and card fill, in a folder of the test's own: each of his
// rules refuses before Link is asked, says so in an alert and in the trail; a purchase within them is asked of Link for
// its total in cents; its card is typed only once he approved it, only on its checkout's origin and the allowed
// payment frames, at most three times, and never lands in an answer, the database or the trail; a cancel and a filed
// order go in the trail, the filed order on the calendar; and an edit of the trail breaks its chain where it was made.

import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { calendarDayOf, CardFillRefused, Effect, Schema, type CalendarRow, type CardFilled, type CardRule, type OneTimeCard } from "life-archive/sdk/server.ts";
import { openModuleDatabase } from "life-archive/sdk/testing.ts";
import { DEFAULT_RULES, type PurchaseRules, PurchasesSettingsSchema } from "../settings.ts";
import { PURCHASE_KIND } from "./calendar.ts";
import { cancel, file, minorOf, MOST_FILLS, pay, propose, type Proposal, PurchaseRefused, type Purchasing, status } from "./purchases.ts";
import { PURCHASES_DATABASE, purchase } from "./store.ts";
import { readTrail, repairTrail, trailFile } from "./trail.ts";
import { type SpendAsk, type SpendState, type Wallet, WalletRefused } from "./wallet.ts";

// A made-up card: a number set aside for tests, never anyone's.
const CARD: OneTimeCard & { last4: string } = { number: "4242424242424242", expMonth: 3, expYear: 2029, cvc: "123", name: null, last4: "4242" };

const NOW = Date.parse("2026-11-20T03:00:00Z");

let root: string;
let p: Purchasing;
let rules: PurchaseRules;
let asks: SpendAsk[];
let states: Map<string, SpendState>;
let alerts: string[];
let fills: Array<{ address: string; rule: CardRule; number: string }>;
let fillAnswer: () => Promise<CardFilled>;
let pushed: CalendarRow[];
let cardAnswer: () => Promise<void>;

const wallet = (): Wallet => ({
  facts: async () => ({ country: "AU", currency: "aud", perPurchase: 50000, dailyRemaining: 500000, identityCheck: null, cards: [{ brand: "visa", isDefault: true }] }),
  ask: async (ask) => {
    asks.push(ask);
    const state = { id: `lsrq_${asks.length}`, status: "pending_approval", approvalUrl: `https://app.link.example/approve/${asks.length}`, cardLast4: null, nextAction: null };
    states.set(state.id, state);
    return state;
  },
  read: async (id) => states.get(id)!,
  card: async (id) => {
    if (states.get(id)?.status !== "approved") throw new Error("no card for a request not approved");
    await cardAnswer();
    return CARD;
  },
  cancel: async (id) => {
    const state = { ...states.get(id)!, status: "canceled" };
    states.set(id, state);
    return state;
  },
});

const PROPOSAL: Proposal = {
  shop: "Made-up Coffee Supplies",
  checkout: "https://shop.example/checkout/payment?step=3",
  items: [{ name: "Paper filters", quantity: 2, price: "6.95" }],
  total: "23.90",
  currency: "AUD",
  context: "Two packs of paper coffee filters from Made-up Coffee Supplies, delivered by standard post in two to four days, because he ran out.",
  why: "We're out of filters, grab two packs.",
};

// An order a checkout's gift card balance pays whole: the checkout shows A$425.00 and nothing due on a card.
const GIFT_CARD_ORDER: Proposal = {
  shop: "Made-up Appliances",
  checkout: "https://appliances.example/checkout/payment",
  items: [{ name: "Espresso machine", quantity: 1, price: "425.00" }],
  total: "425.00",
  giftCard: "425.00",
  currency: "AUD",
  context: "An espresso machine from Made-up Appliances, delivered in three to five days, paid in full with the gift card balance he holds there.",
  why: "Use the gift card on the espresso machine.",
};

const run = <A>(work: Effect.Effect<A, PurchaseRefused>) => Effect.runPromise(work);
const refusal = async (work: Effect.Effect<unknown, PurchaseRefused>) => {
  const result = await Effect.runPromise(Effect.result(work));
  if (result._tag === "Success") throw new Error("it was not refused");
  return result.failure.message;
};
const events = async () => (await readTrail(root)).lines.map((line) => line.event);

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "life-archive-purchases-"));
  const { db } = openModuleDatabase(join(root, "modules", "purchases", PURCHASES_DATABASE.file), PURCHASES_DATABASE, { folder: root });
  rules = { ...DEFAULT_RULES, ceiling: 50 };
  asks = [];
  states = new Map();
  alerts = [];
  fills = [];
  pushed = [];
  cardAnswer = async () => {};
  fillAnswer = async () => ({ status: "filled", page: "https://shop.example/checkout/payment", boxes: ["number", "expiry", "cvc"], frames: ["https://js.stripe.com"] });
  p = {
    db,
    folder: root,
    wallet: wallet(),
    fill: async (card, address, rule) => {
      fills.push({ address, rule, number: card.number });
      return fillAnswer();
    },
    alert: (_id, text) => Effect.sync(() => void alerts.push(text)),
    rules: () => rules,
    calendar: { push: (rows) => (pushed.push(...rows), { added: rows.length, changed: 0, same: 0 }) as never },
  };
});

afterEach(async () => {
  p.db.close();
  await rm(root, { recursive: true, force: true });
});

describe("his rules", () => {
  it("reads an amount in cents, and nothing else as one", () => {
    expect([minorOf("23.90"), minorOf("120"), minorOf("0.5"), minorOf(" 7.05 ")]).toEqual([2390, 12000, 50, 705]);
    expect([minorOf("1,200"), minorOf("-3"), minorOf("12.345"), minorOf("A$5")]).toEqual([null, null, null, null]);
  });

  it.each<[string, Partial<PurchaseRules>, Partial<Proposal>, RegExp]>([
    ["no ceiling set", { ceiling: null }, {}, /no ceiling/],
    ["over the ceiling", { ceiling: 20 }, {}, /A\$23\.90 is over his ceiling of A\$20\.00/],
    ["another currency", {}, { currency: "usd" }, /in USD, and his ceiling is in AUD/],
    ["a later charge not allowed", {}, { laterChargeUntil: "2026-12-01" }, /not allowed bookings with later charges/],
    ["items over the total", {}, { total: "10.00" }, /more than its total/],
    ["a short context", {}, { context: "Filters." }, /shorter than Link's 100/],
    ["no https checkout", {}, { checkout: "http://shop.example/pay" }, /not an https page/],
    ["no total", {}, { total: "0" }, /no amount/],
    // A checkout its gift card balance pays whole shows nothing due: that is not what he is held to or approves.
    ["the nothing due of a gift-card order", {}, { total: "0.00" }, /"0\.00" is no amount: an order a gift card balance pays whole is proposed at its full value/],
    ["a gift-card order over the ceiling, on its full value", {}, GIFT_CARD_ORDER, /A\$425\.00 is over his ceiling of A\$50\.00/],
    ["a gift card paying part of the total", { ceiling: 500 }, { ...GIFT_CARD_ORDER, giftCard: "400.00" }, /gift card balance pays A\$400\.00 of its total of A\$425\.00/],
    ["a gift-card booking with a later charge", { ceiling: 500, laterCharges: true }, { ...GIFT_CARD_ORDER, laterChargeUntil: "2026-12-01" }, /later charge, which needs a card left open/],
  ])("refuses %s before Link is asked, in the trail and an alert", async (_name, rule, change, why) => {
    rules = { ...rules, ...rule };
    expect(await refusal(propose(p, { ...PROPOSAL, ...change }, NOW))).toMatch(why);
    expect(asks).toEqual([]);
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toMatch(why);
    expect(await events()).toEqual(["refused"]);
  });

  it("refuses past his daily count", async () => {
    rules = { ...rules, dailyCount: 2 };
    await run(propose(p, PROPOSAL, NOW));
    await run(propose(p, PROPOSAL, NOW + 60_000));
    expect(await refusal(propose(p, PROPOSAL, NOW + 120_000))).toMatch(/2 purchases were asked today/);
    expect(asks).toHaveLength(2);
  });

  it("asks Link no more than his daily count when proposals come at once", async () => {
    rules = { ...rules, dailyCount: 1 };
    const results = await Promise.all([0, 1, 2].map((i) => Effect.runPromise(Effect.result(propose(p, PROPOSAL, NOW + i)))));
    expect(results.filter((result) => result._tag === "Success")).toHaveLength(1);
    expect(asks).toHaveLength(1);
  });

  it.each([
    ["AUD", null],
    ["USD", null],
    ["JPY", /JPY does not have two decimal places/],
    ["KWD", /KWD does not have two decimal places/],
    ["aud", /not an ISO 4217 code/],
  ])("takes %s as his currency only with two decimal places", (currency, refused) => {
    const decode = () => Schema.decodeUnknownSync(PurchasesSettingsSchema)({ currency });
    if (refused === null) expect(decode()).toEqual({ currency });
    else expect(decode).toThrow(refused);
  });

  it("asks for a later charge he allows, open to the day's end, within Link's year", async () => {
    rules = { ...rules, laterCharges: true };
    await run(propose(p, { ...PROPOSAL, laterChargeUntil: "2026-12-01" }, NOW));
    expect(asks[0].expiresAt).toBeGreaterThan(NOW / 1000);
    expect(await refusal(propose(p, { ...PROPOSAL, laterChargeUntil: "2028-01-01" }, NOW))).toMatch(/between three hours and a year/);
  });
});

describe("a purchase", () => {
  it("is asked of Link for its total in cents, and kept waiting for his approval", async () => {
    const asked = await run(propose(p, PROPOSAL, NOW));
    expect(asks).toEqual([expect.objectContaining({ shop: "Made-up Coffee Supplies", amount: 2390, currency: "AUD", expiresAt: null, items: [{ name: "Paper filters", quantity: 2, unitAmount: 695 }] })]);
    expect(asked).toMatchObject({ purchase: 1, total: "A$23.90", status: "pending_approval", approve: "https://app.link.example/approve/1", what: "2 × Paper filters" });
    expect(purchase(p.db, 1)).toMatchObject({ day: calendarDayOf(NOW), origin: "https://shop.example", spendRequest: "lsrq_1" });
    expect(alerts).toEqual([]);
    expect(await events()).toEqual(["proposed"]);
  });

  it("has no card to type until he approves it, then types it on its checkout's origin and the allowed frames", async () => {
    await run(propose(p, PROPOSAL, NOW));
    expect(await refusal(pay(p, 1, PROPOSAL.checkout, NOW))).toMatch(/not approved purchase 1 on Link yet/);
    expect(fills).toEqual([]);

    // Link's read says no card ending here: the one kept is the typed card's own.
    states.set("lsrq_1", { ...states.get("lsrq_1")!, status: "approved" });
    expect(await run(status(p, 1, NOW + 1000))).toMatchObject({ status: "approved" });
    const paid = await run(pay(p, 1, PROPOSAL.checkout, NOW + 2000));
    expect(fills).toEqual([{ address: PROPOSAL.checkout, rule: { origins: ["https://shop.example"], frames: rules.paymentFrames }, number: CARD.number }]);
    expect(paid).toEqual({ purchase: 1, filled: ["number", "expiry", "cvc"], inFrame: ["https://js.stripe.com"], cardEnding: "4242", page: "https://shop.example/checkout/payment" });
    expect(await events()).toEqual(["proposed", "approved", "filled"]);
    expect(purchase(p.db, 1)).toMatchObject({ cardLast4: "4242", filledAt: NOW + 2000 });

    // Link moves on and its read names another card's ending (the card behind it): the typed card's is kept.
    states.set("lsrq_1", { ...states.get("lsrq_1")!, status: "succeeded", cardLast4: "0005" });
    expect(await run(status(p, 1, NOW + 3000))).toMatchObject({ status: "succeeded", cardEnding: "4242" });
    expect(purchase(p.db, 1)).toMatchObject({ status: "succeeded", cardLast4: "4242" });

    // The card is in no answer, row or line of the trail.
    const kept = JSON.stringify([paid, purchase(p.db, 1)]) + (await readFile(trailFile(root), "utf8"));
    for (const secret of [CARD.number, CARD.cvc!, "2029"]) expect(kept).not.toContain(secret);
  });

  it("says a refused fill in the trail and an alert, and types no more than three times", async () => {
    await run(propose(p, PROPOSAL, NOW));
    states.set("lsrq_1", { ...states.get("lsrq_1")!, status: "approved" });
    fillAnswer = async () => {
      throw new CardFillRefused({ message: "the page moved while it was typed, and what was typed was cleared", typed: true });
    };
    for (let i = 0; i < MOST_FILLS; i++) expect(await refusal(pay(p, 1, PROPOSAL.checkout, NOW + i))).toMatch(/moved while it was typed/);
    expect(await refusal(pay(p, 1, PROPOSAL.checkout, NOW + 10))).toMatch(/typed or tried 3 times/);
    expect(fills).toHaveLength(MOST_FILLS);
    expect(alerts).toHaveLength(MOST_FILLS + 1);
    expect((await events()).slice(2)).toEqual([...Array<string>(MOST_FILLS).fill("fill-refused"), "refused"]);
  });

  it("types no more than three times when pays come at once", async () => {
    await run(propose(p, PROPOSAL, NOW));
    states.set("lsrq_1", { ...states.get("lsrq_1")!, status: "approved" });
    fillAnswer = async () => {
      throw new CardFillRefused({ message: "a box would not take the focus, and what was typed was cleared", typed: true });
    };
    for (let i = 0; i < MOST_FILLS - 1; i++) await refusal(pay(p, 1, PROPOSAL.checkout, NOW + i));
    fillAnswer = async () => ({ status: "filled", page: "https://shop.example/checkout/payment", boxes: ["number"], frames: [] });
    await Promise.all([0, 1, 2].map((i) => Effect.runPromise(Effect.result(pay(p, 1, PROPOSAL.checkout, NOW + 10 + i)))));
    expect(fills).toHaveLength(MOST_FILLS);
  });

  it("spends none of its three tries on a fill refused before any of the card reached a page", async () => {
    await run(propose(p, PROPOSAL, NOW));
    states.set("lsrq_1", { ...states.get("lsrq_1")!, status: "approved" });
    fillAnswer = async () => {
      throw new CardFillRefused({ message: "no tab of the export browser is open at https://shop.example/checkout/payment", typed: false });
    };
    for (let i = 0; i <= MOST_FILLS; i++) expect(await refusal(pay(p, 1, PROPOSAL.checkout, NOW + i))).toMatch(/no tab of the export browser is open/);
    expect(alerts).toHaveLength(MOST_FILLS + 1);
    expect((await events()).slice(2)).toEqual(Array<string>(MOST_FILLS + 1).fill("refused"));
    fillAnswer = async () => ({ status: "filled", page: "https://shop.example/checkout/payment", boxes: ["number", "expiry"], frames: [] });
    expect(await run(pay(p, 1, PROPOSAL.checkout, NOW + 20))).toMatchObject({ cardEnding: "4242" });
    expect(fills).toHaveLength(MOST_FILLS + 2);
  });

  it("writes Link's approval and the order's placing once when calls come at once", async () => {
    await run(propose(p, PROPOSAL, NOW));
    states.set("lsrq_1", { ...states.get("lsrq_1")!, status: "approved" });
    await Promise.all([0, 1, 2].map((i) => run(status(p, 1, NOW + 1 + i))));
    await run(pay(p, 1, PROPOSAL.checkout, NOW + 10));
    await Promise.all([0, 1, 2].map((i) => run(file(p, 1, { orderNumber: "MC-2" }, NOW + 20 + i))));
    expect(await events()).toEqual(["proposed", "approved", "filled", "placed"]);
  });

  it("writes a cancel once when cancels come at once", async () => {
    await run(propose(p, PROPOSAL, NOW));
    await Promise.all([0, 1, 2].map((i) => run(cancel(p, 1, "the price moved", NOW + 1 + i))));
    expect(await events()).toEqual(["proposed", "cancelled"]);
  });

  it("spends none of its three tries while Link asks something of him, or will not hand its card", async () => {
    await run(propose(p, PROPOSAL, NOW));
    states.set("lsrq_1", { ...states.get("lsrq_1")!, status: "requires_action", nextAction: { message: "Confirm it is you", url: "https://app.link.example/verify" } });
    for (let i = 0; i <= MOST_FILLS; i++) expect(await refusal(pay(p, 1, PROPOSAL.checkout, NOW + i))).toMatch(/Link asks something of him before purchase 1 can be paid: Confirm it is you \(https:\/\/app\.link\.example\/verify\)/);
    states.set("lsrq_1", { ...states.get("lsrq_1")!, status: "approved", nextAction: null });
    cardAnswer = async () => {
      throw new WalletRefused("Link would not hand the card (503)");
    };
    for (let i = 0; i <= MOST_FILLS; i++) expect(await refusal(pay(p, 1, PROPOSAL.checkout, NOW + 10 + i))).toMatch(/would not hand the card/);
    expect(fills).toEqual([]);
    cardAnswer = async () => {};
    expect(await run(pay(p, 1, PROPOSAL.checkout, NOW + 20))).toMatchObject({ cardEnding: "4242" });
    expect(fills).toHaveLength(1);
  });

  it("is refused a card once Link ended it", async () => {
    await run(propose(p, PROPOSAL, NOW));
    states.set("lsrq_1", { ...states.get("lsrq_1")!, status: "denied" });
    expect(await refusal(pay(p, 1, PROPOSAL.checkout, NOW))).toMatch(/holds purchase 1 as denied/);
    expect(await events()).toEqual(["proposed", "ended", "refused"]);
  });

  it("is cancelled at Link while not yet paid", async () => {
    await run(propose(p, PROPOSAL, NOW));
    expect(await run(cancel(p, 1, "the price moved", NOW))).toMatchObject({ status: "canceled" });
    expect(await events()).toEqual(["proposed", "cancelled"]);
  });

  it("is not cancelled once its card was typed, though the trail could not be written after", async () => {
    await run(propose(p, PROPOSAL, NOW));
    states.set("lsrq_1", { ...states.get("lsrq_1")!, status: "approved" });
    const typed = fillAnswer;
    fillAnswer = async () => {
      // The trail cannot be written once the card is typed.
      await rm(trailFile(root));
      await mkdir(trailFile(root));
      return typed();
    };
    await expect(run(pay(p, 1, PROPOSAL.checkout, NOW + 1000))).rejects.toThrow();
    await rm(trailFile(root), { recursive: true });
    expect(await refusal(cancel(p, 1, "the checkout failed", NOW + 2000))).toMatch(/card was typed into the checkout .* may have taken it/);
    expect(states.get("lsrq_1")!.status).toBe("approved");
  });

  it("is not cancelled once its card was typed, since the shop may have taken it", async () => {
    await run(propose(p, PROPOSAL, NOW));
    states.set("lsrq_1", { ...states.get("lsrq_1")!, status: "approved" });
    await run(pay(p, 1, PROPOSAL.checkout, NOW + 1000));
    // The confirmation page stalled, and the agent takes the checkout as failed.
    expect(await refusal(cancel(p, 1, "the checkout failed", NOW + 2000))).toMatch(/card was typed into the checkout .* may have taken it/);
    expect(states.get("lsrq_1")!.status).toBe("approved");
    expect(purchase(p.db, 1)).toMatchObject({ status: "approved" });
    expect(await events()).toEqual(["proposed", "approved", "filled"]);
  });

  it("is not cancelled, and may be filed, once a fill was refused after some of its card reached the page", async () => {
    await run(propose(p, PROPOSAL, NOW));
    states.set("lsrq_1", { ...states.get("lsrq_1")!, status: "approved" });
    fillAnswer = async () => {
      throw new CardFillRefused({ message: "the page moved while it was typed, and a box could not be cleared", typed: true });
    };
    expect(await refusal(pay(p, 1, PROPOSAL.checkout, NOW + 1000))).toMatch(/a box could not be cleared/);
    const shown = await run(status(p, 1, NOW + 1500));
    expect(shown).toMatchObject({ typed: new Date(NOW + 1000).toISOString(), cardEnding: "4242" });
    expect(shown).not.toHaveProperty("filled");
    expect(await refusal(cancel(p, 1, "the checkout failed", NOW + 2000))).toMatch(/card was typed into the checkout .* may have taken it/);
    expect(states.get("lsrq_1")!.status).toBe("approved");
    expect(await run(file(p, 1, { orderNumber: "MC-2" }, NOW + 3000))).toMatchObject({ order: "MC-2", placed: new Date(NOW + 3000).toISOString() });
    expect(await events()).toEqual(["proposed", "approved", "fill-refused", "placed"]);

    // Link moves on and its read names another card's ending: the typed card's is kept.
    states.set("lsrq_1", { ...states.get("lsrq_1")!, status: "succeeded", cardLast4: "0005" });
    expect(await run(status(p, 1, NOW + 4000))).toMatchObject({ status: "succeeded", cardEnding: "4242" });
  });

  it("is cancelled, and never filed, after a fill refused before any of its card reached the page", async () => {
    await run(propose(p, PROPOSAL, NOW));
    states.set("lsrq_1", { ...states.get("lsrq_1")!, status: "approved" });
    fillAnswer = async () => {
      throw new CardFillRefused({ message: "no tab of the export browser is open at https://shop.example/checkout/payment", typed: false });
    };
    await refusal(pay(p, 1, PROPOSAL.checkout, NOW + 1000));
    expect(await refusal(file(p, 1, { orderNumber: "MC-3" }, NOW + 1500))).toMatch(/never typed/);
    expect(await run(cancel(p, 1, "the checkout failed", NOW + 2000))).toMatchObject({ status: "canceled" });
  });

  it("is filed once paid, put on the calendar, and its later details added", async () => {
    await run(propose(p, PROPOSAL, NOW));
    expect(await refusal(file(p, 1, { orderNumber: "MC-1" }, NOW))).toMatch(/never typed/);
    states.set("lsrq_1", { ...states.get("lsrq_1")!, status: "approved", cardLast4: "4242" });
    await run(pay(p, 1, PROPOSAL.checkout, NOW + 1000));
    expect(await run(file(p, 1, { orderNumber: "MC-1", returnBy: "2026-12-20" }, NOW + 2000))).toMatchObject({ order: "MC-1", returnBy: "2026-12-20", placed: new Date(NOW + 2000).toISOString() });
    await run(file(p, 1, { delivery: "Tuesday by post" }, NOW + 3000));
    expect(pushed.map((row) => [row.kind, row.nativeId, row.at, row.facts.order])).toEqual([
      [PURCHASE_KIND, "purchase/1", NOW + 2000, "MC-1"],
      [PURCHASE_KIND, "purchase/1", NOW + 2000, "MC-1"],
    ]);
    expect(await refusal(cancel(p, 1, "changed his mind", NOW + 4000))).toMatch(/cancel the order with Made-up Coffee Supplies/);
    expect(await refusal(pay(p, 1, PROPOSAL.checkout, NOW + 5000))).toMatch(/placed as order MC-1, so its card is not typed again/);
    expect(fills).toHaveLength(1);
    expect(await events()).toEqual(["proposed", "approved", "filled", "placed", "refused"]);
  });
});

describe("an order its gift card balance pays whole", () => {
  it("is asked of Link and approved at its full value, then cleared with no card read or typed, Link's card closed, and filed", async () => {
    rules = { ...rules, ceiling: 500 };
    cardAnswer = async () => {
      throw new Error("the card of a gift-card order was read");
    };
    const asked = await run(propose(p, GIFT_CARD_ORDER, NOW));
    expect(asks).toHaveLength(1);
    expect(asks[0]).toMatchObject({ amount: 42500, currency: "AUD" });
    expect(asks[0].context).toBe(`${GIFT_CARD_ORDER.context} Its gift card balance pays all A$425.00, so nothing is charged to this card, which the archive closes unused once it is approved.`);
    expect(asked).toMatchObject({ purchase: 1, total: "A$425.00", giftCard: "A$425.00", due: "A$0.00", status: "pending_approval" });

    expect(await refusal(pay(p, 1, GIFT_CARD_ORDER.checkout, NOW + 1000))).toMatch(/not approved purchase 1 on Link yet/);
    expect(await refusal(file(p, 1, { orderNumber: "MA-1" }, NOW + 1500))).toMatch(/never cleared to be placed/);
    expect(states.get("lsrq_1")!.status).toBe("pending_approval");

    states.set("lsrq_1", { ...states.get("lsrq_1")!, status: "approved" });
    const cleared = await run(pay(p, 1, GIFT_CARD_ORDER.checkout, NOW + 2000));
    expect(cleared).toMatchObject({ purchase: 1, giftCard: "A$425.00", due: "A$0.00" });
    expect(fills).toEqual([]);
    expect(states.get("lsrq_1")!.status).toBe("canceled");
    expect(purchase(p.db, 1)).toMatchObject({ giftCard: 42500, clearedAt: NOW + 2000, typedAt: null, cardLast4: null });
    // Asked again, it answers the same and asks nothing more of Link.
    expect(await run(pay(p, 1, GIFT_CARD_ORDER.checkout, NOW + 2500))).toEqual(cleared);

    expect(await run(file(p, 1, { orderNumber: "MA-1" }, NOW + 3000))).toMatchObject({ order: "MA-1", total: "A$425.00", cleared: new Date(NOW + 2000).toISOString() });
    expect(pushed.map((row) => [row.nativeId, row.facts.total])).toEqual([["purchase/1", "A$425.00"]]);
    expect(await events()).toEqual(["proposed", "approved", "cleared", "placed"]);
  });

  it("is not cleared while Link would not close its unused card", async () => {
    rules = { ...rules, ceiling: 500 };
    await run(propose(p, GIFT_CARD_ORDER, NOW));
    states.set("lsrq_1", { ...states.get("lsrq_1")!, status: "approved" });
    p = { ...p, wallet: { ...p.wallet, cancel: async () => { throw new WalletRefused("Link would not cancel the purchase (503)"); } } };
    expect(await refusal(pay(p, 1, GIFT_CARD_ORDER.checkout, NOW + 1000))).toMatch(/Link would not close its unused card \(Link would not cancel the purchase \(503\)\), so it is not cleared/);
    expect(purchase(p.db, 1)).toMatchObject({ clearedAt: null, status: "approved" });
    expect(await refusal(file(p, 1, { orderNumber: "MA-2" }, NOW + 2000))).toMatch(/never cleared to be placed/);
  });
});

describe("the trail", () => {
  it("chains each line to the one before, so an edit breaks it where it was made", async () => {
    await run(propose(p, PROPOSAL, NOW));
    await run(propose(p, PROPOSAL, NOW + 1));
    await run(cancel(p, 1, "a second thought", NOW + 2));
    expect((await readTrail(root)).breaks).toEqual([]);
    const lines = (await readFile(trailFile(root), "utf8")).split("\n");
    lines[1] = lines[1].replace("Made-up Coffee Supplies", "Made-up Bakery");
    await writeFile(trailFile(root), lines.join("\n"));
    expect(await readTrail(root)).toMatchObject({ breaks: [3], cutShort: [] });
  });

  it("says where a line that is no JSON (an append cut short) breaks it, reads the rest, and types no card while it is broken", async () => {
    await run(propose(p, PROPOSAL, NOW));
    states.set("lsrq_1", { ...states.get("lsrq_1")!, status: "approved" });
    await run(pay(p, 1, PROPOSAL.checkout, NOW + 1));
    await run(pay(p, 1, PROPOSAL.checkout, NOW + 2));
    await writeFile(trailFile(root), `${await readFile(trailFile(root), "utf8")}{"at":"2026-11-20T03:00:00.003Z","event":"fill`);
    expect(await readTrail(root)).toMatchObject({ breaks: [5], cutShort: [5], lines: [{ event: "proposed" }, { event: "approved" }, { event: "filled" }, { event: "filled" }] });
    expect(await refusal(pay(p, 1, PROPOSAL.checkout, NOW + 4))).toMatch(/trail breaks at line 5 \(no JSON: an append cut short, or the line before it changed\), so .* no card is typed until he repairs it/);
    expect(fills).toHaveLength(2);
  });

  it("is repaired by acknowledging its break: cards are typed again, and the fills before the break still count", async () => {
    await run(propose(p, PROPOSAL, NOW));
    states.set("lsrq_1", { ...states.get("lsrq_1")!, status: "approved" });
    await run(pay(p, 1, PROPOSAL.checkout, NOW + 1));
    await run(pay(p, 1, PROPOSAL.checkout, NOW + 2));
    // An append cut short is line 5; the refusal after it chains to it, so only line 5 breaks.
    await writeFile(trailFile(root), `${await readFile(trailFile(root), "utf8")}{"at":"2026-11-20T03:00:00.003Z","event":"pro`);
    expect(await refusal(pay(p, 1, PROPOSAL.checkout, NOW + 4))).toMatch(/trail breaks at line 5/);
    expect(await readTrail(root)).toMatchObject({ breaks: [5] });

    // Only the breaks he saw: a repair that names others refuses, and writes nothing.
    await expect(run(repairTrail(root, "the server stopped while it wrote", [4], NOW + 5))).rejects.toThrow(/breaks at line 5 now, not 4 as he saw it, so nothing was acknowledged/);
    await expect(run(repairTrail(root, "the server stopped while it wrote", [5, 6], NOW + 5))).rejects.toThrow(/not 5, 6 as he saw it/);
    expect((await events()).at(-1)).toBe("refused");
    expect(await run(repairTrail(root, "the server stopped while it wrote", [5], NOW + 5))).toEqual([5]);
    expect(await readTrail(root)).toMatchObject({ breaks: [] });
    expect((await events()).slice(-2)).toEqual(["refused", "acknowledged"]);
    // Nothing more to repair: nothing is written.
    expect(await run(repairTrail(root, "again", [5], NOW + 6))).toEqual([]);
    expect((await events()).at(-1)).toBe("acknowledged");

    // The two fills before the break count: one more is typed, and a fourth is refused.
    await run(pay(p, 1, PROPOSAL.checkout, NOW + 7));
    expect(fills).toHaveLength(3);
    expect(await refusal(pay(p, 1, PROPOSAL.checkout, NOW + 8))).toMatch(/typed or tried 3 times/);
    expect(fills).toHaveLength(3);
  });

  it("needs a repair of its own for a later break, or a line changed before the acknowledgment", async () => {
    await run(propose(p, PROPOSAL, NOW));
    await writeFile(trailFile(root), `${await readFile(trailFile(root), "utf8")}{"at":"cut`);
    await run(repairTrail(root, "a cut-short append", [2], NOW + 1));
    await run(propose(p, PROPOSAL, NOW + 2));
    expect((await readTrail(root)).breaks).toEqual([]);

    // A second cut-short append, after the acknowledgment.
    await writeFile(trailFile(root), `${await readFile(trailFile(root), "utf8")}{"at":"cut again`);
    await run(propose(p, PROPOSAL, NOW + 3));
    expect(await readTrail(root)).toMatchObject({ breaks: [5] });
    expect(await run(repairTrail(root, "a second cut-short append", [5], NOW + 4))).toEqual([5]);
    expect((await readTrail(root)).breaks).toEqual([]);

    // A line changed before the first acknowledgment: that acknowledgment no longer holds, nor the ones after.
    const lines = (await readFile(trailFile(root), "utf8")).split("\n");
    lines[0] = lines[0].replace("Made-up Coffee Supplies", "Made-up Bakery");
    await writeFile(trailFile(root), lines.join("\n"));
    // Line 2 (the first cut-short append) breaks again, and line 5 (the second) with it: both no JSON.
    expect(await readTrail(root)).toMatchObject({ breaks: [2, 5], cutShort: [2, 5] });
    // The breaks he saw, named in any order and more than once, are the same breaks.
    expect(await run(repairTrail(root, "a line changed by hand", [5, 2, 5], NOW + 5))).toEqual([2, 5]);
    expect((await readTrail(root)).breaks).toEqual([]);
  });

  it("names every break to be repaired, each with what broke it, when a card is asked for", async () => {
    await run(propose(p, PROPOSAL, NOW));
    states.set("lsrq_1", { ...states.get("lsrq_1")!, status: "approved" });
    await run(pay(p, 1, PROPOSAL.checkout, NOW + 1));
    await run(propose(p, PROPOSAL, NOW + 2));
    // Line 3 (the fill) changed after it was written breaks line 4, whose chain names it; an append cut short is line 5.
    const lines = (await readFile(trailFile(root), "utf8")).split("\n");
    lines[2] = lines[2].replace("checkout", "elsewhere");
    await writeFile(trailFile(root), `${lines.join("\n")}{"at":"cut`);
    expect(await refusal(pay(p, 1, PROPOSAL.checkout, NOW + 3))).toMatch(
      /trail breaks at line 4 \(it, or the line before it, was changed after it was written\), line 5 \(no JSON: an append cut short, or the line before it changed\), so/,
    );
  });
});
