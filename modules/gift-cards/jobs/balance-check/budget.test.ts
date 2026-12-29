// The budget per site: 60 s apart, 6 an hour, 1 automatic check per card a day, a 24 h pause after a block or two
// system errors; Check now is exempt from the daily rule alone.

import { expect, it } from "vitest";
import { askedRecently, began, cardVerdict, DAY_MS, EMPTY_BUDGET, ended, siteVerdict } from "./budget.ts";

const T0 = Date.parse("2026-12-18T09:00:00Z");
const card = (over: Partial<Parameters<typeof cardVerdict>[1]> = {}) => ({ id: "gc-0001", merchant: "Coles", merchantId: "coles", asked: false, askedAt: null, ...over });

it("asks a site once a minute and six times an hour", () => {
  let state = began(EMPTY_BUDGET, "giftcards.com.au", "gc-0001", T0);
  expect(siteVerdict(state, "giftcards.com.au", T0 + 59_000)).toMatchObject({ can: false });
  expect(siteVerdict(state, "giftcards.com.au", T0 + 60_000)).toEqual({ can: true });
  for (let n = 1; n < 6; n++) state = began(state, "giftcards.com.au", `gc-000${n + 1}`, T0 + n * 120_000);
  expect(siteVerdict(state, "giftcards.com.au", T0 + 11 * 60_000)).toMatchObject({ can: false, why: expect.stringContaining("6 times this hour") });
  expect(siteVerdict(state, "giftcards.com.au", T0 + 61 * 60_000)).toEqual({ can: true });
  expect(siteVerdict(state, "another.example", T0 + 11 * 60_000)).toEqual({ can: true });
});

it("lets a card be checked automatically once a day, and Check now at any time", () => {
  const state = began(EMPTY_BUDGET, "giftcards.com.au", "gc-0001", T0);
  const later = T0 + 2 * 60_000;
  expect(cardVerdict(state, card(), "giftcards.com.au", later)).toMatchObject({ can: false, why: expect.stringContaining("last day") });
  expect(cardVerdict(state, card({ asked: true }), "giftcards.com.au", later)).toEqual({ can: true });
  expect(cardVerdict(state, card(), "giftcards.com.au", T0 + DAY_MS)).toEqual({ can: true });
});

it("rests a site for a day after a block, and after the second system error in a row, but not after two apart", () => {
  const blocked = ended(EMPTY_BUDGET, "giftcards.com.au", "blocked", T0);
  expect(siteVerdict(blocked, "giftcards.com.au", T0 + DAY_MS - 1)).toMatchObject({ can: false });
  expect(siteVerdict(blocked, "giftcards.com.au", T0 + DAY_MS)).toEqual({ can: true });
  expect(cardVerdict(blocked, card({ asked: true }), "giftcards.com.au", T0 + 1000)).toMatchObject({ can: false });

  const once = ended(EMPTY_BUDGET, "giftcards.com.au", "error", T0);
  expect(siteVerdict(once, "giftcards.com.au", T0 + 1000)).toEqual({ can: true });
  expect(siteVerdict(ended(once, "giftcards.com.au", "error", T0 + 1000), "giftcards.com.au", T0 + 2000)).toMatchObject({ can: false });
  const apart = ended(ended(once, "giftcards.com.au", "ok", T0 + 1000), "giftcards.com.au", "error", T0 + 2000);
  expect(siteVerdict(apart, "giftcards.com.au", T0 + 3000)).toEqual({ can: true });
});

it("calls a person to a puzzle only if they pressed Check now within 15 minutes", () => {
  const asked = (minutes: number) => askedRecently({ asked: true, askedAt: new Date(T0 - minutes * 60_000).toISOString() }, T0);
  expect([asked(14), asked(15), asked(60)]).toEqual([true, false, false]);
  expect(askedRecently({ asked: false, askedAt: null }, T0)).toBe(false);
});
