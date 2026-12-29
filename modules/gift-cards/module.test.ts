// The gift cards module's one fact of its own: where each tab points the frame, from the address GIFT_CARDS_URL gives
// (the plan's three pages, /active, /archive and /activity, under the vault's path).

import { afterEach, expect, it, vi } from "vitest";
import giftCards from "./module.ts";
import { vaultAddress, vaultSite } from "./viewer/address.ts";

afterEach(() => vi.unstubAllEnvs());

it("opens each tab under the vault's own path, whether or not GIFT_CARDS_URL ends in a slash, and frames nothing that is no web address", () => {
  for (const set of ["https://vault.example/gift-cards/", "https://vault.example/gift-cards"]) {
    vi.stubEnv("GIFT_CARDS_URL", set);
    const { url } = giftCards.viewerSettings!() as { url: string };
    expect(["active", "archive", "activity"].map((page) => vaultAddress(page, vaultSite(url)!))).toEqual([
      "https://vault.example/gift-cards/active",
      "https://vault.example/gift-cards/archive",
      "https://vault.example/gift-cards/activity",
    ]);
  }
  expect([vaultSite(""), vaultSite("vault.example/gift-cards/"), vaultSite("javascript:alert(1)")]).toEqual([null, null, null]);
});
