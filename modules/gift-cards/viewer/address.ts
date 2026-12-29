// Where the vault's app is, from what the server half told the page.

import { moduleSettings } from "life-archive/sdk/viewer.ts";
import { GIFT_CARDS, type GiftCardsViewerSettings } from "../wire.ts";

/**
 * The vault's address ending in "/", or null when what GIFT_CARDS_URL says is not a web address. The slash matters: a
 * vault served under a path ("…/gift-cards") would otherwise have each page's address resolved beside that path, which
 * on a shared host is another app.
 */
export function vaultSite(url: string): string | null {
  const parsed = URL.parse(url);
  if (parsed === null || (parsed.protocol !== "https:" && parsed.protocol !== "http:")) return null;
  if (!parsed.pathname.endsWith("/")) parsed.pathname += "/";
  return parsed.href;
}

/** The address of the app's page `section` on the vault at `site`, with what followed the console's address. */
export function vaultAddress(section: string, site: string, search = "", hash = ""): string {
  return new URL(`${section}${search}${hash}`, site).href;
}

/** The vault the server told the page of, or null when none is set. */
export function configuredSite(): string | null {
  const told = moduleSettings(GIFT_CARDS) as Partial<GiftCardsViewerSettings> | undefined;
  return vaultSite(typeof told?.url === "string" ? told.url : "");
}
