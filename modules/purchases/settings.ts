// The purchases module's own settings, settings.json's `purchases` (docs/settings.md's "A module's own settings"; the
// README's "Its settings"): the owner's rules for what his agent may buy, which the archive holds every purchase to
// (server/purchases.ts's judged), whatever the agent's own instructions say. Read once as the server starts: a change holds from its
// next start. Every reader reads the whole section against this one schema: a key it does not know stops the reader.

import { moduleSettings, Schema, type Settings } from "life-archive/sdk/server.ts";
import { PURCHASES } from "./wire.ts";

/**
 * The payment providers' frames a card may be typed into (remote/cardFill.ts's allowance), by origin: the frames the
 * common checkouts draw their card boxes in. `paymentFrames` in the settings adds to them.
 */
export const PAYMENT_FRAMES = [
  "https://js.stripe.com", // Stripe Elements and Checkout
  "https://checkoutshopper-live.adyen.com", // Adyen
  "https://checkoutshopper-live-au.adyen.com", // Adyen, Australia
  "https://assets.braintreegateway.com", // Braintree's hosted fields
  "https://checkout.pci.shopifyinc.com", // Shopify's checkout
  "https://web.squarecdn.com", // Square
  "https://checkout-web-components.checkout.com", // Checkout.com
  "https://js.checkout.com", // Checkout.com's Frames
  "https://sec.windcave.com", // Windcave
  "https://secure.ewaypayments.com", // Eway
] as const;

/** Whether `currency` (ISO 4217) has two decimal places, as every amount here is counted in hundredths of it. */
export const inHundredths = (currency: string): boolean => new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions().maximumFractionDigits === 2;

export const PurchasesSettingsSchema = Schema.Struct({
  /** The most one purchase may cost, delivery and fees included, in `currency` (24.95 is A$24.95): none set, nothing is bought. */
  ceiling: Schema.optionalKey(Schema.Number.check(Schema.isGreaterThan(0))),
  /** The currency the ceiling is in, and the only one a purchase may be in (ISO 4217: "AUD"), one with two decimal places. */
  currency: Schema.optionalKey(
    Schema.String.check(
      Schema.makeFilter((currency: string) =>
        !/^[A-Z]{3}$/.test(currency)
          ? "it is not an ISO 4217 code in capitals (AUD)"
          : inHundredths(currency) || `${currency} does not have two decimal places, and purchases are counted in hundredths of the currency: name one that does (AUD, USD, EUR)`,
      ),
    ),
  ),
  /** How many purchases may be asked of Link in a day (the archive's day, 06:00 to 06:00). */
  dailyCount: Schema.optionalKey(Schema.Int.check(Schema.isGreaterThan(0))),
  /** Whether a booking may leave its card open for a charge after the purchase (a deposit, a no-show fee), up to a year. */
  laterCharges: Schema.optionalKey(Schema.Boolean),
  /** More payment providers' frames a card may be typed into, by origin (https://...), beside PAYMENT_FRAMES. */
  paymentFrames: Schema.optionalKey(Schema.Array(Schema.String.check(Schema.isPattern(/^https:\/\/[a-z0-9.-]+(:\d+)?$/)))),
});

/** His rules, each at its default where the settings leave it out. */
export interface PurchaseRules {
  readonly ceiling: number | null;
  readonly currency: string;
  readonly dailyCount: number;
  readonly laterCharges: boolean;
  readonly paymentFrames: readonly string[];
}

/** The defaults: no ceiling (so nothing is bought until he names one), Australian dollars, five a day, no later charges. */
export const DEFAULT_RULES: PurchaseRules = { ceiling: null, currency: "AUD", dailyCount: 5, laterCharges: false, paymentFrames: PAYMENT_FRAMES };

/** His rules, from the settings `from` (this process's unless given). */
export function purchaseRules(from?: Settings): PurchaseRules {
  const own = moduleSettings(PURCHASES, PurchasesSettingsSchema, from);
  return {
    ceiling: own.ceiling ?? DEFAULT_RULES.ceiling,
    currency: own.currency ?? DEFAULT_RULES.currency,
    dailyCount: own.dailyCount ?? DEFAULT_RULES.dailyCount,
    laterCharges: own.laterCharges ?? DEFAULT_RULES.laterCharges,
    paymentFrames: [...new Set([...PAYMENT_FRAMES, ...(own.paymentFrames ?? [])])],
  };
}
