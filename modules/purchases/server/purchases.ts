// What his agent may do about a purchase, each held to his rules here, in the archive, never in the agent's own
// instructions (the module's README, "The rules"):
//
//   propose   a purchase asked of Link for the exact total of the checkout his agent filled: refused, and said in an
//             alert, when no ceiling is set, it costs more than his ceiling, it is in another currency, today's count is
//             reached, a booking asks for a later charge he has not allowed, or what it says does not add up. Link then
//             asks him on its own screen, with Face ID or his passkey: that approval is his yes, and nothing pays without it.
//             An order his gift card balance pays whole (nothing due on a card) is proposed, judged and approved at its
//             full value all the same: the gift card is money of his too, and a total of nothing would pass every rule
//   status    where Link holds it: waiting for him, approved, denied, expired, and what Link asks of him if anything
//   pay       an approved purchase's one-time card typed into the checkout tab of the agents' browser, only on the origin it was
//             approved for and its payment provider's frame (the SDK's fillCard); the card is read from Link into memory,
//             typed, and dropped: no answer, log or trail holds it. At most three fills a purchase that reached its
//             boxes (a fill refused before any of the card reached a page is no try), and none once its order is placed
//             For an order its gift card balance pays whole, nothing is typed: once he approved it, Link's unused card is
//             closed unread and the order cleared to be placed (`cleared`)
//   cancel    a purchase whose card was not yet typed cancelled at Link, its card with it
//   file      the order it became (its number, delivery, return-by, and the inventory item, logbook entry and mail that
//             go with it), put on the calendar
//
// Every step goes in the trail (trail.ts); every refusal also goes to the notifier, so he hears of it.

import type { DatabaseSync } from "node:sqlite";
import { Semaphore } from "effect";
import { calendarDayOf, type CardFilled, CardFillRefused, type CardRule, Effect, type ModuleCalendar, type OneTimeCard, wallClock } from "life-archive/sdk/server.ts";
import type { PurchaseRules } from "../settings.ts";
import { amountText, placed, purchaseRow } from "./calendar.ts";
import { addPurchase, askedOn, changePurchase, type Item, type Purchase, purchase as purchaseOf, purchases } from "./store.ts";
import { breaksSaid, readTrail, type TrailEvent, writeTrail } from "./trail.ts";
import { type SpendState, type Wallet, WalletRefused } from "./wallet.ts";

/** Why a purchase step was not taken, said as it is. */
export class PurchaseRefused extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PurchaseRefused";
  }
}

/** What the steps work with: the module's database and folder, his wallet, the card fill, the notifier and his rules. */
export interface Purchasing {
  readonly db: DatabaseSync;
  readonly folder: string;
  readonly wallet: Wallet;
  readonly fill: (card: OneTimeCard, address: string, rule: CardRule) => Promise<CardFilled>;
  readonly alert: (id: string, text: string) => Effect.Effect<void>;
  readonly rules: () => PurchaseRules;
  readonly calendar: Pick<ModuleCalendar, "push">;
}

/** Link's words for a request that ended without a purchase. */
const ENDED = ["denied", "expired", "canceled", "failed"];
/** At most this many card fills a purchase (a reload, a second try after a slip). */
export const MOST_FILLS = 3;
/** Link's limits on a later charge: at least 3 hours ahead, at most a year. */
const LATER_SOONEST_MS = 3 * 3_600_000;
const LATER_LATEST_MS = 365 * 86_400_000;
/** The approval screen's description must be at least this long (Link's rule). */
export const CONTEXT_LEAST = 100;

/** An amount as words say it ("24.95", "120") in the currency's minor unit (2495, 12000); null when it is no amount. */
export function minorOf(text: string): number | null {
  const match = /^(\d{1,7})(?:\.(\d{1,2}))?$/.exec(text.trim());
  if (!match) return null;
  return Number(match[1]) * 100 + Number((match[2] ?? "0").padEnd(2, "0"));
}

/** What his agent asks to buy. */
export interface Proposal {
  readonly shop: string;
  /** The checkout page at its payment step, where the card will be typed. */
  readonly checkout: string;
  readonly items: ReadonlyArray<{ readonly name: string; readonly quantity: number; readonly price: string }>;
  /** The total the checkout shows, delivery and fees included: for an order a gift card balance pays, its full value before the gift card. */
  readonly total: string;
  /** When the checkout's gift card balance pays the whole total, so nothing is due on a card: what it pays, the same as `total`. */
  readonly giftCard?: string;
  readonly currency: string;
  /** What Link's approval screen tells him the agent buys and why. */
  readonly context: string;
  /** For a booking whose venue may charge later (a deposit, a no-show fee): the last day it may. */
  readonly laterChargeUntil?: string;
  /** His words asking for it. */
  readonly why: string;
}

/** Writes `event` to the trail. */
const trail = (p: Purchasing, event: TrailEvent, now: number) => writeTrail(p.folder, event, now);

/** A refusal: in the trail, said in an alert, and failed with. */
const refuse = (p: Purchasing, why: string, about: Omit<TrailEvent, "event" | "why">, now: number, event: "refused" | "fill-refused" = "refused") =>
  Effect.gen(function* () {
    yield* trail(p, { event, ...about, why }, now);
    const which = about.purchase === undefined ? "a purchase" : `purchase ${about.purchase}${about.shop ? ` (${about.shop})` : ""}`;
    yield* p.alert(`purchases-${event}-${about.purchase ?? "new"}-${now}`, `[life-archive purchases, automated] ${event === "refused" ? `${which} was refused` : `the card for ${which} was not typed`}: ${why}`);
    return yield* Effect.fail(new PurchaseRefused(why));
  });

/**
 * One step at a time, so what a step checks (today's purchases, a purchase's fills, Link's status the trail last kept)
 * holds until its step is kept.
 */
const oneStepAtATime = Semaphore.makeUnsafe(1);

/** A promise of the wallet's, its refusal a PurchaseRefused; anything else a defect, as it is. */
const asking = <A>(work: () => Promise<A>): Effect.Effect<A, PurchaseRefused> =>
  Effect.tryPromise({ try: work, catch: (error) => error }).pipe(
    Effect.catch((error) => (error instanceof WalletRefused ? Effect.fail(new PurchaseRefused(error.message)) : Effect.die(error))),
  );

/** The purchase numbered `id`, or a refusal. */
const find = (p: Purchasing, id: number) => Effect.suspend(() => {
  const found = purchaseOf(p.db, id);
  return found ? Effect.succeed(found) : Effect.fail(new PurchaseRefused(`no purchase ${id}`));
});

/** Why `proposal` breaks his rules, or null; with what it comes to when it does not. */
function judged(p: Purchasing, proposal: Proposal, now: number): { why: string } | { amount: number; giftCard: number | null; items: Item[]; origin: string; expiresAt: number | null } {
  const rules = p.rules();
  let checkout: URL;
  try {
    checkout = new URL(proposal.checkout);
  } catch {
    return { why: "its checkout is no address" };
  }
  if (checkout.protocol !== "https:") return { why: "its checkout is not an https page" };
  if (rules.ceiling === null) return { why: "he has set no ceiling for a purchase yet (the settings' purchases.ceiling)" };
  const currency = proposal.currency.toUpperCase();
  if (currency !== rules.currency) return { why: `it is in ${currency}, and his ceiling is in ${rules.currency}` };
  const amount = minorOf(proposal.total);
  if (amount === 0) return { why: `its total ${JSON.stringify(proposal.total)} is no amount: an order a gift card balance pays whole is proposed at its full value, with \`giftCard\` saying what the gift card pays` };
  if (amount === null) return { why: `its total ${JSON.stringify(proposal.total)} is no amount` };
  const ceiling = Math.round(rules.ceiling * 100);
  if (amount > ceiling) return { why: `its total ${amountText(amount, currency)} is over his ceiling of ${amountText(ceiling, currency)} a purchase` };
  const items: Item[] = [];
  for (const item of proposal.items) {
    const unit = minorOf(item.price);
    if (unit === null) return { why: `the price ${JSON.stringify(item.price)} of ${item.name} is no amount` };
    if (!Number.isInteger(item.quantity) || item.quantity < 1) return { why: `${item.name}'s quantity is not a whole number of one or more` };
    items.push({ name: item.name, quantity: item.quantity, unitAmount: unit });
  }
  if (items.length === 0) return { why: "it names nothing bought" };
  const itemsTotal = items.reduce((sum, item) => sum + item.unitAmount * item.quantity, 0);
  if (itemsTotal > amount) return { why: `its items come to ${amountText(itemsTotal, currency)}, more than its total of ${amountText(amount, currency)}` };
  let giftCard: number | null = null;
  if (proposal.giftCard !== undefined) {
    giftCard = minorOf(proposal.giftCard);
    if (giftCard === null) return { why: `what its gift card pays, ${JSON.stringify(proposal.giftCard)}, is no amount` };
    if (giftCard !== amount) return { why: `its gift card balance pays ${amountText(giftCard, currency)} of its total of ${amountText(amount, currency)}, and only an order it pays whole, with nothing due on a card, is paid by gift card` };
    // Its card is closed once he approves, so nothing could be charged later.
    if (proposal.laterChargeUntil !== undefined) return { why: "it asks for a later charge, which needs a card left open, and its gift card balance pays it with no card" };
  }
  if (proposal.context.trim().length < CONTEXT_LEAST) return { why: `what Link's screen will tell him is shorter than Link's ${CONTEXT_LEAST} characters` };
  const today = calendarDayOf(now);
  const asked = askedOn(p.db, today);
  if (asked >= rules.dailyCount) return { why: `${asked} purchases were asked today, his daily count` };
  let expiresAt: number | null = null;
  if (proposal.laterChargeUntil !== undefined) {
    if (!rules.laterCharges) return { why: "it asks for a later charge, and he has not allowed bookings with later charges (the settings' purchases.laterCharges)" };
    if (!/^\d{4}-\d{2}-\d{2}$/.test(proposal.laterChargeUntil)) return { why: "its later charge's last day is not YYYY-MM-DD" };
    const until = wallClock(proposal.laterChargeUntil, "23:59");
    if (until < now + LATER_SOONEST_MS || until > now + LATER_LATEST_MS) return { why: "its later charge's last day is not between three hours and a year away" };
    expiresAt = Math.floor(until / 1000);
  }
  return { amount, giftCard, items, origin: checkout.origin, expiresAt };
}

/** A purchase brought up to date with what Link says of it now; each change of Link's in the trail. */
const refreshed = (p: Purchasing, before: Purchase, now: number): Effect.Effect<{ purchase: Purchase; state: SpendState }, PurchaseRefused> =>
  Effect.gen(function* () {
    const state = yield* asking(() => p.wallet.read(before.spendRequest));
    if (state.status === before.status) return { purchase: before, state };
    const after = changePurchase(p.db, before.id, {
      status: state.status,
      ...(state.cardLast4 && before.typedAt === null ? { cardLast4: state.cardLast4 } : {}),
      ...(state.status === "approved" && before.approvedAt === null ? { approvedAt: now } : {}),
    });
    const about = { purchase: before.id, shop: before.shop, status: state.status };
    if (state.status === "approved") yield* trail(p, { event: "approved", ...about }, now);
    else if (ENDED.includes(state.status) && before.status !== "canceled") yield* trail(p, { event: "ended", ...about }, now);
    return { purchase: after, state };
  });

/** A purchase as the tools answer it: its facts, never a card's. */
export const purchaseFacts = (purchase: Purchase) => ({
  purchase: purchase.id,
  shop: purchase.shop,
  checkout: purchase.checkout,
  what: purchase.what,
  items: purchase.items.map((item) => ({ name: item.name, quantity: item.quantity, price: amountText(item.unitAmount, purchase.currency) })),
  total: amountText(purchase.amount, purchase.currency),
  ...(purchase.giftCard !== null ? { giftCard: amountText(purchase.giftCard, purchase.currency), due: amountText(purchase.amount - purchase.giftCard, purchase.currency) } : {}),
  status: purchase.status,
  ...(purchase.status === "pending_approval" && purchase.approvalUrl ? { approve: purchase.approvalUrl } : {}),
  ...(purchase.laterChargeUntil ? { laterChargeUntil: purchase.laterChargeUntil } : {}),
  ...(purchase.cardLast4 ? { cardEnding: purchase.cardLast4 } : {}),
  asked: new Date(purchase.proposedAt).toISOString(),
  ...(purchase.approvedAt ? { approved: new Date(purchase.approvedAt).toISOString() } : {}),
  ...(purchase.typedAt ? { typed: new Date(purchase.typedAt).toISOString() } : {}),
  ...(purchase.clearedAt ? { cleared: new Date(purchase.clearedAt).toISOString() } : {}),
  ...(purchase.filledAt ? { filled: new Date(purchase.filledAt).toISOString() } : {}),
  ...(purchase.placedAt ? { placed: new Date(purchase.placedAt).toISOString() } : {}),
  ...(purchase.orderNumber ? { order: purchase.orderNumber } : {}),
  ...(purchase.delivery ? { delivery: purchase.delivery } : {}),
  ...(purchase.returnBy ? { returnBy: purchase.returnBy } : {}),
  ...(purchase.inventoryItem !== null ? { inventoryItem: purchase.inventoryItem } : {}),
  ...(purchase.logbookEntry !== null ? { logbookEntry: purchase.logbookEntry } : {}),
  ...(purchase.mailMessage ? { mailMessage: purchase.mailMessage } : {}),
});

/** A purchase asked of Link (see the top): its facts, with the page he approves it on. */
export const propose = (p: Purchasing, proposal: Proposal, now: number) =>
  oneStepAtATime.withPermits(1)(Effect.gen(function* () {
    const verdict = judged(p, proposal, now);
    if ("why" in verdict) return yield* refuse(p, verdict.why, { shop: proposal.shop }, now);
    const currency = proposal.currency.toUpperCase();
    const key = `life-archive-${calendarDayOf(now)}-${now}`;
    const context = proposal.context.trim() + (verdict.giftCard === null ? "" : ` Its gift card balance pays all ${amountText(verdict.giftCard, currency)}, so nothing is charged to this card, which the archive closes unused once it is approved.`);
    const state = yield* asking(() => p.wallet.ask({ shop: proposal.shop, checkout: proposal.checkout, context, items: verdict.items, amount: verdict.amount, currency, expiresAt: verdict.expiresAt, key })).pipe(
      Effect.catch((error) => refuse(p, error.message, { shop: proposal.shop, amount: verdict.amount, currency }, now)),
    );
    const id = addPurchase(p.db, {
      proposedAt: now,
      day: calendarDayOf(now),
      shop: proposal.shop,
      checkout: proposal.checkout,
      origin: verdict.origin,
      what: verdict.items.map((item) => (item.quantity > 1 ? `${item.quantity} × ${item.name}` : item.name)).join(", "),
      items: verdict.items,
      amount: verdict.amount,
      currency,
      laterChargeUntil: proposal.laterChargeUntil ?? null,
      spendRequest: state.id,
      approvalUrl: state.approvalUrl,
      status: state.status,
      why: proposal.why,
      giftCard: verdict.giftCard,
    });
    yield* trail(p, { event: "proposed", purchase: id, shop: proposal.shop, amount: verdict.amount, currency, status: state.status }, now);
    return purchaseFacts(purchaseOf(p.db, id)!);
  }));

/** A purchase as Link holds it now: its facts, with what Link asks of him if anything. */
export const status = (p: Purchasing, id: number, now: number) =>
  oneStepAtATime.withPermits(1)(Effect.gen(function* () {
    const { purchase, state } = yield* refreshed(p, yield* find(p, id), now);
    return { ...purchaseFacts(purchase), ...(state.nextAction ? { linkAsks: state.nextAction } : {}) };
  }));

/** An approved purchase's card typed into the checkout tab of the agents' browser at `address`: which boxes, and the card's ending; for an order its gift card balance pays whole, nothing typed and the order cleared to be placed. */
export const pay = (p: Purchasing, id: number, address: string, now: number) =>
  oneStepAtATime.withPermits(1)(Effect.gen(function* () {
    const { purchase, state } = yield* refreshed(p, yield* find(p, id), now);
    const about = { purchase: purchase.id, shop: purchase.shop };
    if (purchase.status === "pending_approval" || purchase.status === "created") return yield* Effect.fail(new PurchaseRefused(`he has not approved purchase ${id} on Link yet${purchase.approvalUrl ? `: ${purchase.approvalUrl}` : ""}`));
    if (purchase.status === "requires_action") return yield* Effect.fail(new PurchaseRefused(`Link asks something of him before purchase ${id} can be paid${state.nextAction ? `: ${state.nextAction.message}${state.nextAction.url ? ` (${state.nextAction.url})` : ""}` : ""}`));
    if (purchase.placedAt !== null) return yield* refuse(p, `purchase ${id} was placed as order ${purchase.orderNumber ?? "(no number)"}, so its card is not typed again`, about, now);
    if (purchase.clearedAt !== null && purchase.giftCard !== null) return clearedAnswer(purchase, purchase.giftCard);
    if (purchase.status !== "approved") return yield* refuse(p, `Link holds purchase ${id} as ${purchase.status}, so it has no card to pay with`, about, now);
    const read = yield* Effect.promise(() => readTrail(p.folder));
    const { lines } = read;
    const held = purchase.giftCard === null ? "its fills cannot be counted and no card is typed" : "no purchase is cleared to be placed";
    if (read.breaks.length > 0) return yield* refuse(p, `the purchases' trail breaks at ${breaksSaid(read)}, so ${held} until he repairs it: \`npm run module -- purchases trail\` shows where, with the command that acknowledges the breaks it shows (\`purchases trail repair --expect <line,...> --why "<what happened>"\`)`, about, now);
    if (purchase.giftCard !== null) {
      // Nothing is due on a card, so his approval is all that is needed: the card Link made for it is closed unread
      // before the order may be placed, so no charge can ever reach it.
      const closed = yield* asking(() => p.wallet.cancel(purchase.spendRequest)).pipe(
        Effect.catch((error) => refuse(p, `he approved it, but Link would not close its unused card (${error.message}), so it is not cleared to be placed yet: try again`, about, now)),
      );
      const cleared = changePurchase(p.db, id, { status: closed.status, clearedAt: now });
      yield* trail(p, { event: "cleared", ...about, amount: purchase.amount, currency: purchase.currency, status: closed.status }, now);
      return clearedAnswer(cleared, purchase.giftCard);
    }
    const fills = lines.filter((line) => line.purchase === id && (line.event === "filled" || line.event === "fill-refused")).length;
    if (fills >= MOST_FILLS) return yield* refuse(p, `its card was typed or tried ${fills} times already, the most a purchase may`, about, now);
    const rule: CardRule = { origins: [purchase.origin], frames: p.rules().paymentFrames };
    // The card lives only inside this step: read, typed, its last four kept, and dropped.
    const card = yield* asking(() => p.wallet.card(purchase.spendRequest)).pipe(Effect.catch((error) => refuse(p, error.message, about, now)));
    const filled = yield* Effect.tryPromise({ try: () => p.fill(card, address, rule), catch: (error) => error }).pipe(
      Effect.catch((error) => {
        if (!(error instanceof CardFillRefused)) return Effect.die(error);
        if (error.typed) changePurchase(p.db, id, { typedAt: now, cardLast4: card.last4 });
        return refuse(p, error.message, about, now, error.typed ? "fill-refused" : "refused");
      }),
    );
    changePurchase(p.db, id, { filledAt: now, typedAt: now, cardLast4: card.last4 });
    yield* trail(p, { event: "filled", ...about, page: filled.page }, now);
    return { purchase: id, filled: filled.boxes, ...(filled.frames.length > 0 ? { inFrame: filled.frames } : {}), cardEnding: card.last4, page: filled.page };
  }));

/** What pay answers for an order its gift card balance pays whole, once cleared: nothing typed, and what to do next. */
const clearedAnswer = (purchase: Purchase, giftCard: number) => ({
  purchase: purchase.id,
  typed: "nothing: nothing is due on a card",
  giftCard: amountText(giftCard, purchase.currency),
  due: amountText(purchase.amount - giftCard, purchase.currency),
  next: `he approved it on Link and its unused card is closed: place the order with its gift card balance as the checkout shows it, then file it (purchases_file). If ${purchase.shop} asks for a card after all, do not place it, and tell him`,
});

/** A purchase whose card was not yet typed (purchases_pay) cancelled at Link: its facts after. */
export const cancel = (p: Purchasing, id: number, why: string, now: number) =>
  oneStepAtATime.withPermits(1)(Effect.gen(function* () {
    const { purchase } = yield* refreshed(p, yield* find(p, id), now);
    if ([...ENDED, "succeeded"].includes(purchase.status)) return purchaseFacts(purchase);
    if (purchase.placedAt !== null) return yield* Effect.fail(new PurchaseRefused(`purchase ${id} was placed as order ${purchase.orderNumber ?? "(no number)"}: cancel the order with ${purchase.shop}, which refunds to Link`));
    // Once its card was typed the shop may have taken it, whatever the checkout page showed after: a cancel here would
    // record as cancelled an order that may stand. Whether it did is his to see, at the shop and on Link.
    if (purchase.typedAt !== null) return yield* Effect.fail(new PurchaseRefused(`purchase ${id}'s card was typed into the checkout (purchases_pay), so ${purchase.shop} may have taken it: if the order went through, file it (purchases_file) and cancel it with ${purchase.shop}; if not, tell him, and he cancels it on Link`));
    const state = yield* asking(() => p.wallet.cancel(purchase.spendRequest));
    const after = changePurchase(p.db, id, { status: state.status });
    yield* trail(p, { event: "cancelled", purchase: id, shop: purchase.shop, status: state.status, why }, now);
    return purchaseFacts(after);
  }));

/** What an order became, as `file` takes it: each given is kept, the rest left as they are. */
export interface Filing {
  readonly orderNumber?: string;
  readonly delivery?: string;
  readonly returnBy?: string;
  readonly inventoryItem?: number;
  readonly logbookEntry?: number;
  readonly mailMessage?: string;
}

/** A purchase's order filed: placed (the first time), what it became kept, and put on the calendar. */
export const file = (p: Purchasing, id: number, filing: Filing, now: number) =>
  oneStepAtATime.withPermits(1)(Effect.gen(function* () {
    const before = yield* find(p, id);
    if (before.giftCard !== null && before.clearedAt === null) return yield* Effect.fail(new PurchaseRefused(`purchase ${id} was never cleared to be placed (purchases_pay, once he approved it on Link), so no order was placed for it`));
    if (before.giftCard === null && before.typedAt === null) return yield* Effect.fail(new PurchaseRefused(`purchase ${id}'s card was never typed (purchases_pay), so no order was placed with it`));
    const after = changePurchase(p.db, id, { ...filing, ...(before.placedAt === null ? { placedAt: now } : {}) });
    if (before.placedAt === null) yield* trail(p, { event: "placed", purchase: id, shop: before.shop, amount: before.amount, currency: before.currency }, now);
    if (placed(after)) p.calendar.push([purchaseRow(after)]);
    return purchaseFacts(after);
  }));

/** The latest purchases, each's facts. */
export const list = (p: Purchasing, limit: number) => Effect.sync(() => purchases(p.db, limit).map(purchaseFacts));
