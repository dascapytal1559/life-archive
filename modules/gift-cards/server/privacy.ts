// The gift cards module's lines of the privacy policy (sdk/server.ts's ModulePrivacy; the core's policy is
// server/privacy/policy.ts, and docs/privacy.md is them all). The archive holds only the vault's address.

import type { ModulePrivacy } from "life-archive/sdk/server.ts";

export const GIFT_CARDS_PRIVACY: ModulePrivacy = {
  personal: [
    "the gift card vault's address (`GIFT_CARDS_URL` in `.env.local`, the gift-cards module), which names a host on your network: the only vault setting the archive server reads",
  ],
  guards: [
    "gift card records, card numbers, PINs and claim links stay on the vault you configured: the Gift Cards page is that vault's own app in a frame, and the archive's server never asks the vault for anything (only the balance checker, a job of its own, does, below), so none of it reaches the archive through the module",
    "the vault's separate agent endpoint lets members' agents add cards whole, PIN included, and read codes, PINs, claim links and files, each reveal logged in the vault under the member; the NAS keeps the member list, store and backups outside every checkout",
    "the balance checker (`jobs/balance-check/`, a Mac job) reads one card's number and PIN from the vault into its memory for a check, each read logged in the vault as given to a balance check, types them into the merchant's own page in the export browser, and keeps neither: its state file, log and notes hold no number, PIN or page text, and no model reads them",
    "the checker visits only the page its recipe names for a merchant, reads the balance, expiry and any refusal from it, and never solves a robot puzzle: it shows the page to you instead",
    "the checker also finds each card's merchant a logo from the merchant's name alone: the registry's site for it, or the official website Wikidata gives a business of that name, then that site's own icon or Google's icon service for it. No card's number, PIN or balance is in any of those requests; the logo is kept in the vault, and its pages load it from there with no outside request",
    "the static demo shows made-up cards built into the module and contacts no vault",
  ],
};
