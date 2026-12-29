// The owner's Link wallet as the purchases module uses it, over Stripe's Link SDK (@stripe/link-sdk) and the
// connection the archive keeps (link/connection.ts): his saved cards (which one pays), his wallet's limits, and spend
// requests (asked, read, cancelled, and an approved one's one-time card). Nothing else of the SDK is used: never his
// transactions, balances, connected accounts or insights, which the connection is not even granted. A narrow interface,
// so the tests and the testing data use a made-up wallet.

// The SDK's own declarations name its types by a path alias of its build (@/types), which no reader resolves: each answer is typed here by the types the package exports.
import { Link, LinkApiError, LinkSdkError, type PaymentMethod, type SpendRequest, type UserInfo } from "@stripe/link-sdk";
import type { OneTimeCard } from "life-archive/sdk/server.ts";
import { accessTokens, connectionFile, LinkConnectionError } from "./link/connection.ts";

/** A spend request as the module reads it: never its card. */
export interface SpendState {
  readonly id: string;
  /** Link's word: pending_approval, approved, denied, expired, canceled, submitted, succeeded, failed, requires_action. */
  readonly status: string;
  readonly approvalUrl: string | null;
  readonly cardLast4: string | null;
  /** What Link asks of him before it can go on (an identity check, a card to update), in its own words, with its page. */
  readonly nextAction: { readonly message: string; readonly url: string | null } | null;
}

/** What is asked of Link for one purchase. */
export interface SpendAsk {
  readonly shop: string;
  readonly checkout: string;
  /** What the approval screen tells him the agent is buying and why: at least 100 characters. */
  readonly context: string;
  readonly items: ReadonlyArray<{ name: string; quantity: number; unitAmount: number }>;
  readonly amount: number;
  readonly currency: string;
  /** For a booking that may charge later: when the card stops (Unix seconds). */
  readonly expiresAt: number | null;
  /** The same key for a retried ask, so Link makes it once. */
  readonly key: string;
}

/** His wallet's facts a purchase is checked against: its country, currency and limits, and whether Link asks an identity check. */
export interface WalletFacts {
  readonly country: string | null;
  readonly currency: string | null;
  readonly perPurchase: number | null;
  readonly dailyRemaining: number | null;
  readonly identityCheck: { readonly status: string; readonly url: string | null } | null;
  readonly cards: ReadonlyArray<{ brand: string | null; isDefault: boolean }>;
}

export interface Wallet {
  facts(): Promise<WalletFacts>;
  /** A spend request asked of Link for `ask`, paid by his default card, its approval asked of him at once; one whose approval could not be asked is cancelled at Link before the refusal. */
  ask(ask: SpendAsk): Promise<SpendState>;
  read(id: string): Promise<SpendState>;
  /** An approved request's one-time card, for the fill alone: never kept, logged or answered. */
  card(id: string): Promise<OneTimeCard & { readonly last4: string }>;
  cancel(id: string): Promise<SpendState>;
}

/** Why Link would not, said as it is (never a token or a card: Link's errors carry neither). */
export class WalletRefused extends Error {
  constructor(message: string) {
    super(message);
    this.name = "WalletRefused";
  }
}

/** Link's error as a refusal to say; anything else thrown on. */
const said = (doing: string) => (error: unknown): never => {
  if (error instanceof LinkConnectionError) throw new WalletRefused(error.message);
  if (error instanceof LinkApiError) throw new WalletRefused(`Link would not ${doing} (${error.status}${error.code ? `, ${error.code}` : ""}): ${error.message}`);
  if (error instanceof LinkSdkError) throw new WalletRefused(`Link could not ${doing}: ${error.message}`);
  throw error;
};

const stateOf = (spend: SpendRequest): SpendState => {
  const action = spend.status_details?.requires_action?.next_action ?? spend.status_details?.failed?.next_action ?? null;
  return {
    id: spend.id,
    status: spend.status,
    approvalUrl: spend.approval_url ?? null,
    cardLast4: spend.card_last4 ?? spend.card?.number.slice(-4) ?? null,
    nextAction: action ? { message: action.display_message, url: action.action_url } : null,
  };
};

/** His Link wallet, over the archive's connection kept in `file`. */
export function linkWallet(file = connectionFile(), fetch: typeof globalThis.fetch = globalThis.fetch): Wallet {
  const link = new Link({ getAccessToken: accessTokens(file, fetch), fetch, defaultHeaders: { "X-Agent-Version": "life-archive-purchases/1" } });
  return {
    facts: async () => {
      const [info, methods]: [UserInfo, PaymentMethod[]] = await Promise.all([link.userInfo.retrieve(), link.paymentMethods.list()]).catch(said("read his wallet"));
      const limits = info.agent_wallet_spend_limits;
      const check = info.agent_wallet_verification_requirement;
      return {
        country: info.address?.country ?? null,
        currency: info.default_spend_request_currency ?? null,
        perPurchase: limits?.per_transaction.limit ?? null,
        dailyRemaining: limits?.daily.remaining ?? null,
        identityCheck: check && check.status !== "not_required" && check.status !== "complete" ? { status: check.status, url: check.action_url } : null,
        cards: methods.filter((method) => method.type.toUpperCase() === "CARD").map((method) => ({ brand: method.card_details?.brand ?? null, isDefault: method.is_default })),
      };
    },
    ask: async (ask) => {
      const methods: PaymentMethod[] = await link.paymentMethods.list().catch(said("list his cards"));
      const cards = methods.filter((method) => method.type.toUpperCase() === "CARD");
      const card = cards.find((method) => method.is_default) ?? cards[0];
      if (!card) throw new WalletRefused("his Link wallet holds no card: he adds one at app.link.com/wallet");
      const spend: SpendRequest = await link.spendRequests
        .create({
          idempotency_key: ask.key,
          payment_details: card.id,
          credential_type: "card",
          amount: ask.amount,
          currency: ask.currency.toLowerCase(),
          merchant_name: ask.shop,
          merchant_url: ask.checkout,
          context: ask.context,
          line_items: ask.items.map((item) => ({ name: item.name, quantity: item.quantity, unit_amount: item.unitAmount })),
          totals: [{ type: "total", display_text: "Total", amount: ask.amount }],
          request_approval: true,
          ...(ask.expiresAt === null ? {} : { expires_at: ask.expiresAt }),
        })
        .catch(said("ask for the purchase"));
      if (spend.approval_url) return stateOf(spend);
      try {
        const approval: { approval_url: string } = await link.spendRequests.requestApproval(spend.id);
        return { ...stateOf(spend), approvalUrl: approval.approval_url };
      } catch (error) {
        // The purchase is refused and the archive keeps no row of it, so the request is taken back at Link: none is
        // left for him to be pushed to approve, which the archive could not show, pay or cancel.
        const left: unknown = await link.spendRequests.cancel(spend.id).then(() => null, (failed: unknown) => failed ?? "no reason");
        if (left === null) return said("ask his approval")(error);
        const why = left instanceof Error ? left.message : String(left);
        throw new WalletRefused(`Link would not ask his approval (${error instanceof Error ? error.message : String(error)}), and its request ${spend.id} could not be cancelled (${why}): he declines it on Link if it reaches him`);
      }
    },
    read: async (id) => {
      const spend: SpendRequest | null = await link.spendRequests.retrieve(id).catch(said("read the purchase"));
      if (!spend) throw new WalletRefused(`Link knows no spend request ${id}`);
      return stateOf(spend);
    },
    card: async (id) => {
      const spend: SpendRequest | null = await link.spendRequests.retrieve(id, { include: ["card"] }).catch(said("hand over the purchase's card"));
      if (!spend) throw new WalletRefused(`Link knows no spend request ${id}`);
      if (spend.status !== "approved" || !spend.card) throw new WalletRefused(`Link hands no card for a purchase it holds as ${spend.status}`);
      const { number, exp_month, exp_year, cvc, billing_address } = spend.card;
      return { number, expMonth: exp_month, expYear: exp_year, cvc: cvc ?? null, name: billing_address?.name ?? null, last4: number.slice(-4) };
    },
    cancel: async (id) => stateOf((await link.spendRequests.cancel(id).catch(said("cancel the purchase"))) as SpendRequest),
  };
}
