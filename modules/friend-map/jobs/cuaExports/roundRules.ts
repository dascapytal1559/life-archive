// What an export round may do through its bridge (server/siteHost/remote/bridgeCore.ts), wherever it runs: the site
// host's round reads these from its round.json (site-host-exports.ts's setup writes it), and this Mac's bridge takes
// them as they are (macExports/bridge.ts). And which of the vault's logins a round is handed, from its plan's tasks.

import type { RoundRules } from "life-archive/sdk/server.ts";
import { EXPORT_PLATFORMS, type PlatformId } from "./plan.ts";

/**
 * The four pages a round opens, the origins it may read whole (the two Accounts Centres, whose export pages it opens
 * and which show no conversation: every other page, Messenger's facebook.com/messages and Discord's among them, is
 * read only in its dialogs, menus and buttons), and the vault's logins it types (Facebook's for Meta's re-entry box,
 * wherever Meta asks, Messenger's PIN for its restore box).
 */
export const ROUND_RULES = {
  pages: {
    instagram_dyi: "https://accountscenter.instagram.com/info_and_permissions/dyi/",
    facebook_dyi: "https://accountscenter.facebook.com/info_and_permissions/dyi/",
    messenger: "https://www.facebook.com/messages/",
    discord: "https://discord.com/channels/@me",
  },
  open: ["https://accountscenter.instagram.com", "https://accountscenter.facebook.com"],
  logins: { password: "facebook", pin: "messenger-pin" },
} as const;

/** The rules with the names each platform's downloads are reported by (plan.ts's EXPORT_PLATFORMS). */
export const roundRules = (): RoundRules => ({ ...ROUND_RULES, files: Object.fromEntries(EXPORT_PLATFORMS.map((p) => [p.id, p.files])) });

/** The rules as the site host's round.json holds them: each platform's names as a pattern's source. */
export const roundJson = () => ({ ...ROUND_RULES, files: Object.fromEntries(EXPORT_PLATFORMS.map((p) => [p.id, p.files.source])) });

/** The vault's logins a round may type, by site: Meta's password, for its re-entry box, and Messenger's PIN. */
export interface RoundLogins {
  readonly password: string;
  readonly pin: string;
}

/**
 * Of `logins`, the sites a plan's tasks need: Meta's password for a Facebook, Instagram or Messenger task (Meta asks
 * for it again at an Accounts Center's export and at Messenger's secure storage), and the PIN for a Messenger one.
 */
export function roundLogins(logins: RoundLogins, tasks: ReadonlyArray<{ platform: PlatformId }>): string[] {
  const needs = (...platforms: PlatformId[]) => tasks.some((task) => platforms.includes(task.platform));
  return [
    ...(needs("facebook", "instagram", "messenger") ? [logins.password] : []),
    ...(needs("messenger") ? [logins.pin] : []),
  ];
}
