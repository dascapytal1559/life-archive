// A sign-in, from the vault's side (docs/site-host.md's "Signing in"): the one door every sign-in this machine starts
// goes through, whichever bridge types it (a session's on the site host, or this process's own on a tab of the export
// browser).
//
//   look     the bridge reads what the page asks, with no login in hand (remote/signIn.ts's look)
//   hand     only when the page asks for something the login answers: the vault hands it over sealed (vault.ts's
//            handOver: its rule's jobs, its daily limit, the trail, an alert when refused)
//   type     the bridge opens it and runs the sign-in loop (remote/signIn.ts)
//   record   how it ended, in the trail (recordAnswer): accepted, or stopped with why, what was typed and what the page
//            showed; a stop is also an alert
//
// A page that never asks costs no hand-over and no alert: the trail keeps what the page showed of its boxes, never its
// alert's words (with no login in hand, a username in them could not be taken out). A round's logins are
// not this door's: they are handed over as the round starts (its bridge still reads the page before it types).

import { Effect } from "effect";
import type { Notifier } from "../notifier/notifier.ts";
import type { Tab } from "./remote/browser.ts";
import { handedLogins } from "./remote/login.ts";
import type { LoginPolicy } from "./remote/seal.ts";
import { type Look, lookFor, type SignInAnswer, type SignInOptions } from "./remote/signIn.ts";
import { handOver, localBridgeKeyFile, type LoginRule, recordAnswer, ruleOf, typedWords, VaultRefused } from "./vault.ts";

/** A bridge, as a sign-in asks it. */
export interface SignInDoor<E> {
  /** What the page asks of a login of `policy`, with none in hand. */
  readonly look: (policy: LoginPolicy) => Effect.Effect<Look, E>;
  /** The login, handed over sealed (base64), opened and typed by the sign-in loop. */
  readonly type: (sealed: string) => Effect.Effect<SignInAnswer, E>;
}

/** Whose sign-in it is: the site, the job its login is handed to, and through what. */
export interface SignInFor {
  readonly dataDir: string;
  readonly site: string;
  readonly job: string;
  readonly via: string;
}

/** What a look found the page showing, for a person: its boxes, and its alert's words when it showed one. */
export const lookShows = (looked: Look): string => (looked.says ? `${looked.shows}; it says ${looked.says}` : looked.shows);

/** A rule as a login is sealed with it: where it may be typed, and as what. */
export const policyOf = (rule: LoginRule): LoginPolicy => ({ kind: rule.kind, origins: rule.origins, pages: rule.pages, ...(rule.dialog ? { dialog: rule.dialog } : {}) });

/** A sign-in through `door` (see the top): how it ended. Fails when the vault would not hand the login over, or the bridge could not be asked. */
export const signInThrough = <E extends { readonly message: string }>(door: SignInDoor<E>, { dataDir, site, job, via }: SignInFor): Effect.Effect<SignInAnswer, E | VaultRefused, Notifier> =>
  Effect.gen(function* () {
    let rule: LoginRule;
    try {
      rule = ruleOf(site);
    } catch {
      // A site the settings name no rule for is the vault's to refuse, in its trail.
      yield* handOver(dataDir, site, job, via);
      return yield* new VaultRefused({ message: `the settings name no login ${site} (siteHost.logins)` });
    }
    const looked = yield* door.look(policyOf(rule));
    if (!looked.ready) {
      yield* recordAnswer(dataDir, { site, job, via, page: looked.page, outcome: "stopped", why: looked.why, typed: [], shows: looked.shows }, Date.now(), false);
      return { status: "stopped", page: looked.page, typed: [], typedOn: [], why: looked.why, shows: lookShows(looked), ...(looked.owners ? { owners: true as const } : {}) } satisfies SignInAnswer;
    }
    const sealed = yield* handOver(dataDir, site, job, via);
    const typed = yield* Effect.result(door.type(sealed));
    if (typed._tag === "Failure") {
      yield* recordAnswer(dataDir, { site, job, via, page: looked.page, outcome: "refused", why: typed.failure.message });
      return yield* Effect.fail(typed.failure);
    }
    const answer = typed.success;
    yield* recordAnswer(dataDir, {
      site, job, via, page: answer.page, outcome: answer.status, typed: answer.typed,
      ...(answer.after ? { after: answer.after } : {}), ...(answer.status === "stopped" ? { why: answer.why } : {}), ...(answer.shows ? { shows: answer.shows } : {}),
    });
    return answer;
  });

const refusal = (error: unknown) => new VaultRefused({ message: error instanceof Error ? error.message : String(error) });

/**
 * The door of a tab on this machine (the export browser's, Tab.local): this process is the bridge, and opens the login
 * with this machine's own bridge key (vault.ts's localBridgeKeyFile).
 */
export const localDoor = (tab: Pick<Tab, "asks" | "login">, site: string, options: SignInOptions = {}): SignInDoor<VaultRefused> => ({
  look: (policy) =>
    Effect.tryPromise({
      try: () => {
        const { sealed, want } = lookFor(policy);
        return tab.asks(sealed, want, options);
      },
      catch: refusal,
    }),
  type: (sealed) =>
    Effect.tryPromise({
      try: () => tab.login(handedLogins(new Map([[site, Buffer.from(sealed, "base64")]]), localBridgeKeyFile(), "session").login(site), options),
      catch: refusal,
    }),
});

/** A sign-in on a tab of this machine's, for a job (see the top): what a job on the export browser calls. */
export const signInOnThisMachine = (tab: Pick<Tab, "asks" | "login">, whose: SignInFor, options: SignInOptions = {}) => signInThrough(localDoor(tab, whose.site, options), whose);

/** How a sign-in ended, in words for a person: never a value. */
export function answerWords(site: string, answer: SignInAnswer): string {
  const typed = typedWords(answer.typed);
  if (answer.status === "accepted") return `${site}: accepted: ${answer.why}${answer.after ? ` to ${answer.after}` : ""}. Typed: ${typed}.`;
  return `${site}: stopped${answer.page ? ` at ${answer.page}` : ""}: ${answer.why}. Typed: ${typed}.${answer.shows ? ` The page showed: ${answer.shows}.` : ""}`;
}
