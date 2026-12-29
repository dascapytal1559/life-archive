// Which host makes each platform's exports (plan.ts's Hosting), from the friend map's own settings in the archive's
// settings.json (its README's "Its settings"):
//
//   "friend-map": {"exports": {"hosts": {"instagram": "mac"}, "shadow": ["facebook"]}}
//
// A platform not named is made on this Mac, and nothing is shadowed unless named, so an archive with no section makes
// every export in this Mac's export browser (once its job is installed and set up). Read afresh on each run, so a
// change takes effect at the next 15 minutes' run.

import { moduleSettings, Schema } from "life-archive/sdk/server.ts";
import { ALL_ON_MAC, EXPORT_HOSTS, EXPORT_PLATFORMS, type Hosting, type PlatformId } from "./plan.ts";

const PLATFORM_IDS = EXPORT_PLATFORMS.map((p) => p.id) as [PlatformId, ...PlatformId[]];

const HostOf = Schema.optionalKey(Schema.Literals(EXPORT_HOSTS));

/** The friend map's own settings: its README's "Its settings". */
export const FriendMapSettings = Schema.Struct({
  calendar: Schema.optionalKey(Schema.Struct({
    hideCallsUpToMinutes: Schema.optionalKey(Schema.Number.check(Schema.isBetween({ minimum: 0, maximum: 24 * 60 }))),
  })),
  exports: Schema.optionalKey(Schema.Struct({
    hosts: Schema.optionalKey(Schema.Struct(Object.fromEntries(PLATFORM_IDS.map((id) => [id, HostOf])) as Record<PlatformId, typeof HostOf>)),
    shadow: Schema.optionalKey(Schema.Array(Schema.Literals(PLATFORM_IDS))),
  })),
});

/** The hosting `own` (the friend map's settings) names, every platform not named on this Mac. */
export function hostingOf(own: typeof FriendMapSettings.Type): Hosting {
  return { hosts: { ...ALL_ON_MAC.hosts, ...own.exports?.hosts }, shadow: own.exports?.shadow ?? [] };
}

/** The hosting the archive's settings name. */
export const hosting = (): Hosting => hostingOf(moduleSettings("friend-map", FriendMapSettings));
