// A site's login, sealed to the bridge's key (docs/site-host.md's "The vault"): the archive's machine keeps one sealed
// file a site and cannot open it; the site host's bridges hold the only key that does, and open one at the moment they
// type it. lock.ts's construction on bytes (a fresh AES-256-GCM key wrapped to the bridge's RSA-4096 key), with the
// site's name bound in: a sealed login given as another site's does not open. Sealed with the secret, and so never
// widened but by sealing again (the owner's own act):
//
//   kind      "password" (typed into a sign-in form's password box, with its username where the form asks) or "pin"
//             (typed into the code box of the one dialog `dialog` names)
//   origins   the https origins it may be typed on, matched exactly
//   pages     patterns of the page's path it may be typed on; none, any page of those origins
//   dialog    a PIN's dialog, by a pattern of its accessible name, or of its heading when it has none (outline.ts's
//             dialogLabel)
//
// Plain TypeScript run by Node's own type stripping, with no package (session.ts says why).

import { Refused } from "./cdp.ts";
import { LockRefused, openBytes, sealBytes } from "./lock.ts";

const MAGIC = Buffer.from("LASEAL1\n");

export type LoginKind = "password" | "pin";

/** Where a login may be typed, and as what: sealed with it. */
export interface LoginPolicy {
  readonly kind: LoginKind;
  readonly origins: readonly string[];
  readonly pages: readonly string[];
  readonly dialog?: string;
}

/** What a sealed login holds. */
export interface LoginContent extends LoginPolicy {
  readonly username: string | null;
  readonly secret: string;
}

/** A login opened, as the bridge types it. */
export interface SavedLogin {
  readonly kind: LoginKind;
  readonly origins: readonly string[];
  readonly paths: readonly RegExp[];
  readonly dialog: RegExp | null;
  readonly username: string | null;
  readonly secret: string;
}

/** A site's name: lower-case letters, digits and dashes. */
export const SITE_NAME = /^[a-z0-9][a-z0-9-]{0,40}$/;

const bound = (site: string) => `life-archive-login:${site}`;

/** Why `policy` cannot be sealed, or null. */
export function policyProblem(policy: LoginPolicy): string | null {
  if (policy.kind !== "password" && policy.kind !== "pin") return "its kind is password or pin";
  if (policy.origins.length === 0 || policy.origins.some((origin) => !/^https:\/\/[^/]+$/.test(origin))) return "its origins are https://<address>, with no path, at least one";
  for (const page of policy.pages) {
    try {
      new RegExp(page);
    } catch {
      return `${JSON.stringify(page)} is not a pattern`;
    }
  }
  if (policy.kind === "pin" && !policy.dialog) return "a PIN names the dialog it is typed into";
  return null;
}

/** `content` sealed for `site` to the bridge's public key. */
export function sealLogin(site: string, content: LoginContent, bridgePublicKey: string): Buffer {
  if (!SITE_NAME.test(site)) throw new Refused(`${JSON.stringify(site.slice(0, 50))} is no site's name`);
  const problem = policyProblem(content);
  if (problem) throw new Refused(`${site}'s login cannot be sealed: ${problem}`);
  if (!content.secret) throw new Refused(`${site}'s login has no ${content.kind}`);
  const plain = { kind: content.kind, origins: content.origins, pages: content.pages, ...(content.dialog ? { dialog: content.dialog } : {}), username: content.username, secret: content.secret };
  return sealBytes(Buffer.from(JSON.stringify(plain), "utf8"), bridgePublicKey, MAGIC, bound(site));
}

/** `sealed`, given as `site`'s login, opened with the bridge's private key; refused when it does not open as that site's. */
export function openLogin(site: string, sealed: Buffer, bridgePrivateKey: string): SavedLogin {
  if (!SITE_NAME.test(site)) throw new Refused(`${JSON.stringify(site.slice(0, 50))} is no site's name`);
  let said: Partial<LoginContent>;
  try {
    said = JSON.parse(openBytes(sealed, bridgePrivateKey, MAGIC, bound(site), `${site}'s sealed login`).toString("utf8"));
  } catch (error) {
    throw new Refused(error instanceof LockRefused ? error.message : `${site}'s sealed login could not be read`);
  }
  const policy = { kind: said.kind, origins: said.origins ?? [], pages: said.pages ?? [], dialog: said.dialog } as LoginPolicy;
  const problem = policyProblem(policy);
  if (problem || typeof said.secret !== "string" || !said.secret) throw new Refused(`${site}'s sealed login is not whole: ${problem ?? "no secret"}`);
  return {
    kind: policy.kind,
    origins: policy.origins,
    paths: policy.pages.map((page) => new RegExp(page)),
    dialog: policy.dialog ? new RegExp(policy.dialog) : null,
    username: typeof said.username === "string" && said.username ? said.username : null,
    secret: said.secret,
  };
}
