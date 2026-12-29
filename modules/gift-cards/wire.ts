// What the gift cards module's two halves share: its id, and what its server half tells its page as the console opens
// (module.ts's viewerSettings; viewer/address.ts reads it). Browser-safe: no Node, no Effect.

/** The module's id: its folder's name, its aspect's key and its page's address. */
export const GIFT_CARDS = "gift-cards";

/** What the page is told: the vault's address as GIFT_CARDS_URL has it, empty when unset. */
export interface GiftCardsViewerSettings {
  readonly url: string;
}
