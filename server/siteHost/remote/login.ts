// Where a bridge's logins come from (docs/site-host.md's "The vault"), behind one small interface, LoginSource: logins
// handed in sealed (seal.ts) by the archive's machine, for one session or one round, held in memory and opened with the
// bridge's key (vault/bridge.key, the bridge's alone) only at the moment one is typed; and a count of each site's fills
// in that session or round, past which it refuses (MAX_FILLS). The archive's machine keeps its own daily limit.
//
// Plain TypeScript run by Node's own type stripping, with no package (session.ts says why).

import { readFileSync } from "node:fs";
import { Refused } from "./cdp.ts";
import { openLogin, type SavedLogin } from "./seal.ts";

export type { SavedLogin } from "./seal.ts";

/** A site's fills one session or round may make: a re-entry at a start and at a download, for a few exports, and spare. */
export const MAX_FILLS = 6;

/** A bridge's logins: one site's opened as it is about to be typed, its fill counted; refused with why, when it cannot be. */
export interface LoginSource {
  readonly login: (site: string) => SavedLogin;
}

/** Logins handed in sealed (`handed`, by site) to one session or round (`to`), opened with the private key in the file `keyFile`. */
export function handedLogins(handed: ReadonlyMap<string, Buffer>, keyFile: string, to: "session" | "round"): LoginSource {
  const fills = new Map<string, number>();
  return {
    login: (site) => {
      const sealed = handed.get(site);
      if (!sealed) throw new Refused(`no login for ${site} was handed to this ${to}`);
      const count = fills.get(site) ?? 0;
      if (count >= MAX_FILLS) throw new Refused(`${site}'s login was typed ${MAX_FILLS} times already in this ${to}`);
      let key: string;
      try {
        key = readFileSync(keyFile, "utf8");
      } catch {
        throw new Refused("the bridge has no key to open a login with: the deploy makes it (vault/bridge.key)");
      }
      const login = openLogin(site, sealed, key);
      fills.set(site, count + 1);
      return login;
    },
  };
}

/** Why the page at `address` may not be given `login`, or null when it may: its origin exactly one sealed, its path one sealed. */
export function refusedAt(login: Pick<SavedLogin, "origins" | "paths">, address: string): string | null {
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    return "the tab is at no address";
  }
  if (!login.origins.includes(url.origin)) return `the tab is at ${url.origin}, not an address its login is for`;
  if (login.paths.length > 0 && !login.paths.some((path) => path.test(url.pathname))) return `the tab is at a page of ${url.origin} its login is not for`;
  return null;
}
