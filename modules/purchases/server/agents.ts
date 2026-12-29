// The purchases' tools at the archive's MCP door (module.ts's `agents`; docs/agents.md), each a step of purchases.ts:
//
//   purchases_list      facts  his rules, whether the archive is connected to his Link wallet, how many purchases are
//                              left today, and the latest purchases
//   purchases_status    facts  one purchase as Link holds it now (waiting for his approval, approved, denied, ...)
//   purchases_propose   write  a purchase asked of Link, for his approval on Link's own screen
//   purchases_pay       write  an approved purchase's one-time card typed into the checkout tab of the agents' browser,
//                              or, for an order his gift card balance pays whole, nothing typed and the order cleared
//   purchases_cancel    write  a purchase whose card was not yet typed cancelled at Link
//   purchases_file      write  the order it became filed, and put on the calendar
//
// A write needs `write:purchases` (or `write`). His approval on Link (Face ID or his passkey, on his phone or Link's
// page) is what lets money go: no tool here can give it, and the archive holds every purchase to his rules before Link
// is even asked. No answer, log or call log ever holds a card's number, expiry or code: `purchases_pay` answers which
// boxes it filled and the card's last four digits.

import { calendarDayOf, Clock, defineTool, Effect, fillCard, Notifier, notifierLayer, Schema, ToolRefused, type ModuleAgents, type ModuleLive, type ModuleStore } from "life-archive/sdk/server.ts";
import { purchaseRules, type PurchaseRules } from "../settings.ts";
import { connectionFile, readConnection } from "./link/connection.ts";
import { cancel, CONTEXT_LEAST, file, list, pay, propose, PurchaseRefused, type Purchasing, status } from "./purchases.ts";
import { askedOn } from "./store.ts";
import { linkWallet } from "./wallet.ts";

const Day = Schema.String.check(Schema.isPattern(/^\d{4}-\d{2}-\d{2}$/));
const Amount = Schema.String.check(Schema.isPattern(/^\d{1,7}(\.\d{1,2})?$/));
const PurchaseNumber = Schema.Number.check(Schema.isInt(), Schema.isGreaterThan(0)).annotate({ description: "The purchase's number, as purchases_propose answered it." });

/** A step's refusal said to the agent; anything else fails the call as it is. */
const toTool = <A, R>(work: Effect.Effect<A, PurchaseRefused, R>) => work.pipe(Effect.mapError((error) => new ToolRefused({ message: error.message })));

/** The alerts: the installation's notifier (Infinitary's inbox where INFINITARY_AXI names its command, else FirstMate's, else this Mac's notifications), a failure to send one logged and let go. */
const alertOf = (log: (line: string) => void) => (id: string, text: string) =>
  Effect.gen(function* () {
    const notifier = yield* Notifier;
    yield* notifier.note(id, text);
  }).pipe(
    Effect.provide(notifierLayer(log, "Life archive purchases")),
    Effect.catch((error) => Effect.sync(() => log(`purchases: the alert could not be sent (${String(error)}): ${text}`))),
  );

/** What the tools are given beyond the module's context, so the tests use a made-up wallet, fill and rules. */
export interface PurchasesSeams {
  readonly wallet?: Purchasing["wallet"];
  readonly fill?: Purchasing["fill"];
  readonly alert?: Purchasing["alert"];
  readonly rules?: () => PurchaseRules;
  /** Whether the archive holds a Link connection (link/connection.ts's file). */
  readonly connected?: () => Promise<boolean>;
}

/** The purchases' tools, over the module's database and folder. */
export function purchasesAgents(context: ModuleStore & ModuleLive, seams: PurchasesSeams = {}): ModuleAgents {
  const log = (line: string) => console.error(line);
  const settings = seams.rules ?? (() => purchaseRules());
  const p: Purchasing = {
    db: context.db,
    folder: context.folder,
    wallet: seams.wallet ?? linkWallet(),
    fill: seams.fill ?? fillCard,
    alert: seams.alert ?? alertOf(log),
    rules: settings,
    calendar: context.calendar,
  };
  const connected = seams.connected ?? (async () => (await readConnection(connectionFile())) !== null);
  return {
    about: [
      "What the owner's agent buys for him with his approval, through his Link wallet (Stripe's): `purchases_propose` asks Link for one purchase of the exact total a checkout shows, and Link asks him on its own screen; once he approves, `purchases_pay` types its one-time card into the checkout tab of the export browser, where you fill it in and which your session must hold, and `purchases_file` files the order. An order his gift card balance pays whole goes the same way at its full value, and `purchases_pay` types nothing and clears it to be placed. Nothing is bought without his approval on Link, which no tool gives, even when nothing is due on a card.",
      "The archive holds every purchase to his rules (`purchases_list` says them): a ceiling a purchase, a count a day, one currency, and bookings with later charges only when he allows them; a purchase over them is refused, and he hears of it. Never ask for, read or repeat a card's number, expiry or code: no tool answers one, and after `purchases_pay` take no snapshot or screenshot of the checkout until the order is placed.",
    ].join(" "),
    tools: [
      defineTool({
        name: "purchases_list",
        title: "His purchase rules and latest purchases",
        description:
          "His rules for what you may buy (`ceiling` a purchase in `currency`, delivery and fees included, or none set: then nothing may be bought until he sets one; `dailyCount`, and `leftToday`; whether bookings with `laterCharges` are allowed), whether the archive is `connected` to his Link wallet, and the latest purchases (at most `limit`, 20 unless given), newest first, each with its number, shop, items, total, Link's `status`, and once placed its order.",
        access: "facts",
        input: { limit: Schema.optionalKey(Schema.Number.check(Schema.isInt(), Schema.isGreaterThan(0)).annotate({ description: "How many purchases at most (default 20)." })) },
        run: (input) =>
          Effect.gen(function* () {
            const now = yield* Clock.currentTimeMillis;
            const rules = settings();
            const isConnected = yield* Effect.promise(connected);
            const latest = yield* list(p, Math.min(input.limit ?? 20, 200));
            return {
              connected: isConnected,
              ...(isConnected ? {} : { connect: "the archive holds no Link connection: he connects it with `npm run module -- purchases connect`" }),
              rules: { ceiling: rules.ceiling, currency: rules.currency, dailyCount: rules.dailyCount, laterCharges: rules.laterCharges },
              leftToday: Math.max(0, rules.dailyCount - askedOn(p.db, calendarDayOf(now))),
              purchases: latest,
            };
          }),
      }),
      defineTool({
        name: "purchases_status",
        title: "Where a purchase is at Link",
        description:
          "One purchase as Link holds it now: `status` is pending_approval (waiting for him: `approve` is the page he approves it on, or Link's push to his phone), approved (pay it with purchases_pay), denied, expired (he did not answer in time), canceled, or failed; `linkAsks` is what Link asks of him first, if anything (an identity check, a card to update), with its page. Ask again after he says he approved it.",
        access: "facts",
        input: { purchase: PurchaseNumber },
        run: (input) => Effect.gen(function* () { return yield* toTool(status(p, input.purchase, yield* Clock.currentTimeMillis)); }),
      }),
      defineTool({
        name: "purchases_propose",
        title: "Ask Link for a purchase",
        description: `Asks Link for one purchase, which Link then asks the owner to approve on its own screen (a push to his phone, or the \`approve\` page). Fill the checkout first, up to its payment step, with his details (delivery, contact), and propose its exact \`total\` as the checkout shows it, delivery and fees included, in his rules' currency; \`items\` as the cart lists them; \`checkout\` the payment page's address in the browser you fill it in. \`context\` is what Link's screen tells him: what it is, from whom, why, and when it arrives, in at least ${CONTEXT_LEAST} characters. \`why\` is his words asking for it. When the checkout's gift card balance pays the whole total and nothing is due on a card, propose the order's full value before the gift card as \`total\` and the same amount as \`giftCard\`: it is held to his rules and approved by him on Link at that value, never at nothing due; a gift card that pays only part is refused. A booking that may charge later (a deposit, a no-show fee) gives \`laterChargeUntil\`, the last day it may, and is refused unless his rules allow later charges. Refused, and he is told, when it breaks his rules (purchases_list). Answers its number, its \`status\` and \`approve\`; tell him the shop and total as Link will show them, then wait for his word and check purchases_status.`,
        access: "write",
        input: {
          shop: Schema.String.check(Schema.isMinLength(1)).annotate({ description: "The shop's name, as the checkout shows it." }),
          checkout: Schema.String.check(Schema.isPattern(/^https:\/\//)).annotate({ description: "The checkout's payment page, https://..., as the browser's address bar shows it." }),
          items: Schema.Array(
            Schema.Struct({
              name: Schema.String.check(Schema.isMinLength(1)),
              quantity: Schema.Number.check(Schema.isInt(), Schema.isGreaterThan(0)),
              price: Amount.annotate({ description: "The price of one, as digits with up to two decimals (24.95)." }),
            }),
          ).check(Schema.isMinLength(1)).annotate({ description: "What is bought, as the cart lists it." }),
          total: Amount.annotate({ description: "The total the checkout shows, delivery and fees included (32.90); for an order a gift card balance pays, its full value before the gift card, never the 0.00 due." }),
          giftCard: Schema.optionalKey(Amount.annotate({ description: "Only when the checkout's gift card balance pays the whole total, so nothing is due on a card: what it pays, the same as `total` (425.00)." })),
          currency: Schema.String.check(Schema.isPattern(/^[A-Za-z]{3}$/)).annotate({ description: "Its currency, ISO 4217 (AUD)." }),
          context: Schema.String.check(Schema.isMinLength(CONTEXT_LEAST)).annotate({ description: `What Link's approval screen tells him, at least ${CONTEXT_LEAST} characters.` }),
          laterChargeUntil: Schema.optionalKey(Day.annotate({ description: "For a booking that may charge later: the last day it may, YYYY-MM-DD." })),
          why: Schema.String.check(Schema.isMinLength(1)).annotate({ description: "His words asking for it." }),
        },
        scope: (input) => ({ op: "propose", shop: input.shop, total: input.total, currency: input.currency.toUpperCase() }),
        run: (input) => Effect.gen(function* () { return yield* toTool(propose(p, input, yield* Clock.currentTimeMillis)); }),
      }),
      defineTool({
        name: "purchases_pay",
        title: "Type an approved purchase's card into the checkout",
        description:
          "Once he approved a purchase on Link, types its one-time card (capped at its total, for that shop alone) into the checkout tab at `checkout` of the export browser, where you filled it in and which your session must hold as this is called, on the origin it was approved for, in the page's own card boxes or its payment provider's frame; then you place the order. Answers the boxes it filled and the card's last four digits, never the card. For an order its gift card balance pays whole (proposed with `giftCard`), it types nothing: once he approved it, it closes Link's unused card and answers that the order is cleared to be placed with its gift card balance, which you then place and file. Take no snapshot or screenshot of the checkout after it: place the order by the button you found before. Refused while he has not approved it yet or Link is still asking him something (answers Link's question; no try is used). Refused, and he is told, when the purchase was already placed or Link holds it as anything but approved, the tab is on another site, the boxes are not clear, or its card reached a checkout's boxes three times already (a refusal before any of it was typed uses no try); a refusal clears every box it had typed and sets back every list it chose, or names the one it could not.",
        access: "write",
        input: {
          purchase: PurchaseNumber,
          checkout: Schema.String.check(Schema.isPattern(/^https:\/\//)).annotate({ description: "The address of the checkout tab to type it into, as the browser shows it now." }),
        },
        scope: (input) => ({ op: "pay", purchase: input.purchase }),
        run: (input) => Effect.gen(function* () { return yield* toTool(pay(p, input.purchase, input.checkout, yield* Clock.currentTimeMillis)); }),
      }),
      defineTool({
        name: "purchases_cancel",
        title: "Cancel a purchase at Link",
        // Cancelled at Link, a purchase cannot be taken back: MCP's destructiveHint says so to his agent's client.
        destructive: true,
        description: "Cancels at Link a purchase whose card was not yet typed (he changed his mind, the price moved, the checkout failed before its payment step), its card with it. Refused once purchases_pay typed its card, since the shop may have taken it: an order that went through is filed (purchases_file) and cancelled with the shop, which refunds to his card; one that did not, tell him, and he cancels it on Link. `why` is what happened.",
        access: "write",
        input: { purchase: PurchaseNumber, why: Schema.String.check(Schema.isMinLength(1)).annotate({ description: "Why it is cancelled." }) },
        scope: (input) => ({ op: "cancel", purchase: input.purchase }),
        run: (input) => Effect.gen(function* () { return yield* toTool(cancel(p, input.purchase, input.why, yield* Clock.currentTimeMillis)); }),
      }),
      defineTool({
        name: "purchases_file",
        title: "File a placed order",
        description:
          "Files the order a paid purchase (or one its gift card balance paid, once purchases_pay cleared it) became, once the shop confirmed it: its `orderNumber`, its `delivery` (when and how it arrives), its `returnBy` day, and the numbers of what you logged with it (`inventoryItem`, `logbookEntry`) and the confirmation mail's id (`mailMessage`). The first call puts it on his calendar; call again to add what came later (a tracking line, the inventory item).",
        access: "write",
        input: {
          purchase: PurchaseNumber,
          orderNumber: Schema.optionalKey(Schema.String.check(Schema.isMinLength(1))),
          delivery: Schema.optionalKey(Schema.String.check(Schema.isMinLength(1)).annotate({ description: "When and how it arrives, as the shop says it." })),
          returnBy: Schema.optionalKey(Day.annotate({ description: "The last day it may be returned, YYYY-MM-DD." })),
          inventoryItem: Schema.optionalKey(Schema.Number.check(Schema.isInt(), Schema.isGreaterThan(0))),
          logbookEntry: Schema.optionalKey(Schema.Number.check(Schema.isInt(), Schema.isGreaterThan(0))),
          mailMessage: Schema.optionalKey(Schema.String.check(Schema.isMinLength(1))),
        },
        scope: (input) => ({ op: "file", purchase: input.purchase }),
        run: (input) =>
          Effect.gen(function* () {
            const { purchase, ...filing } = input;
            return yield* toTool(file(p, purchase, filing, yield* Clock.currentTimeMillis));
          }),
      }),
    ],
  };
}
