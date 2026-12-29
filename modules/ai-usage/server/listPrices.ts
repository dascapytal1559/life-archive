// The list prices of the models Infinitary's ledger gives no price for: Google's, which it runs on a subscription. T3
// Code prices the same models' calls at these, so the AI usage page's cost counts both apps' alike (usage.ts). An
// estimate: what the calls would have cost bought by the token.

import type { UsageTokens } from "../wire.ts";

/** USD a million tokens, by model: input, input read from the cache, and output. */
const LIST_PRICES: Readonly<Record<string, readonly [input: number, cached: number, output: number]>> = {
  "gemini-4-neon": [3, 0.15, 15],
  "gemini-4-hydrogen": [1.5, 0.075, 7.5],
};

/** What `tokens` of `model` cost at its list price; null for a model with none here. */
export function listPrice(model: string | null, { input, cacheRead, cacheWrite, output }: UsageTokens): number | null {
  const price = Object.hasOwn(LIST_PRICES, model ?? "") ? LIST_PRICES[model!]! : null;
  return price === null ? null : ((input + cacheWrite) * price[0] + cacheRead * price[1] + output * price[2]) / 1e6;
}
