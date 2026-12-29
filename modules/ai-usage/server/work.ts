// The AI usage page's kinds of work a day (usage.ts), shared ones spread as T3 Code's Usage page spreads them (its
// packages/shared/src/usageMerge.ts's spreadSharedWork), so the archive's bars by kind of work are T3's. A shared group
// (warehouse/t3Work.ts), and Other when the captain shares it, holds work done for all the others (coordinating them,
// say), so its usage is not a part of its own in a bar: it goes to the groups that are neither shared nor Other, in
// proportion to their own usage that day, or, on a day they have none, to their usage over the whole range; with none
// in the range either it stays Other. Tokens and cost spread each by their own measure, so every day still adds up.
// A group that opens into its members (the projects and folders in it) goes over them the same way: memberBands.

import { OTHER_WORK, type UsageAmount } from "../wire.ts";

type Amounts = Map<string, UsageAmount>;

const addAmount = (into: Amounts, key: string, tokens: number, costUsd: number) => {
  const amount = into.get(key) ?? { tokens: 0, costUsd: 0 };
  amount.tokens += tokens;
  amount.costUsd += costUsd;
  into.set(key, amount);
};

const sumOf = (amounts: ReadonlyArray<readonly [string, UsageAmount]>, measure: keyof UsageAmount) => amounts.reduce((n, [, a]) => n + a[measure], 0);

/** `days`' amounts by kind of work (OTHER_WORK for none), the `shared` ones' spread over the rest (see the top). */
export function spreadSharedWork(days: ReadonlyMap<string, Amounts>, shared: ReadonlySet<string>): Map<string, Amounts> {
  if (shared.size === 0) return new Map(days);
  const receives = (key: string) => key !== OTHER_WORK && !shared.has(key);
  const range: Amounts = new Map();
  for (const amounts of days.values()) for (const [key, a] of amounts) if (receives(key)) addAmount(range, key, a.tokens, a.costUsd);
  const out = new Map<string, Amounts>();
  for (const [day, amounts] of days) {
    const next: Amounts = new Map();
    const spread = { tokens: 0, costUsd: 0 };
    for (const [key, a] of amounts) {
      if (shared.has(key)) {
        spread.tokens += a.tokens;
        spread.costUsd += a.costUsd;
      } else addAmount(next, key, a.tokens, a.costUsd);
    }
    const own = [...amounts].filter(([key]) => receives(key));
    for (const measure of ["tokens", "costUsd"] as const) {
      const amount = spread[measure];
      if (amount === 0) continue;
      const weights = sumOf(own, measure) > 0 ? own : [...range];
      const sum = sumOf(weights, measure);
      const add = (key: string, value: number) => addAmount(next, key, measure === "tokens" ? value : 0, measure === "costUsd" ? value : 0);
      if (sum === 0) add(OTHER_WORK, amount);
      else for (const [key, weight] of weights) add(key, (amount * weight[measure]) / sum);
    }
    out.set(day, next);
  }
  return out;
}

/**
 * One kind of work's amount each day (`group`, day by day, as the bars show it: shared usage already spread in) over
 * its members' rows, as T3's Usage page opens a group (its usageMemberBands): in proportion to the rows' own usage that
 * day (`members`, day by day, row by row), or, on a day they have none (a day of shared usage alone, or of calls T3
 * placed in no member), to their usage over the whole range; with none in the range, the day is not opened. Tokens and
 * cost go each by their own measure, so the rows add up to the group.
 */
export function memberBands(group: ReadonlyMap<string, UsageAmount>, members: ReadonlyMap<string, Amounts>): Map<string, Amounts> {
  const range: Amounts = new Map();
  for (const amounts of members.values()) for (const [key, a] of amounts) addAmount(range, key, a.tokens, a.costUsd);
  const out = new Map<string, Amounts>();
  for (const [day, target] of group) {
    const own = [...(members.get(day) ?? new Map<string, UsageAmount>())];
    const next: Amounts = new Map();
    for (const measure of ["tokens", "costUsd"] as const) {
      const weights = sumOf(own, measure) > 0 ? own : [...range];
      const sum = sumOf(weights, measure);
      if (sum === 0) continue;
      for (const [key, weight] of weights) {
        const value = (target[measure] * weight[measure]) / sum;
        addAmount(next, key, measure === "tokens" ? value : 0, measure === "costUsd" ? value : 0);
      }
    }
    out.set(day, next);
  }
  return out;
}
