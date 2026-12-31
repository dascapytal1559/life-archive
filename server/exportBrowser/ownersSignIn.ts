// What a stop of the export browser's is looked at by (ownerStop.ts's `look`), for the jobs that sign in with the vault's
// login and for a round, which stops where its model says so:
//
//   signInWithOwner   the vault's sign-in, and when it stops at something only the owner can give, that asked of them;
//                     then the sign-in taken up again when the page goes on to ask for the password (a site that asks
//                     for a code before it), which then says of that page only what it typed and how it ended: the
//                     page may repeat what they gave it
//   stopLook          a page a round stopped at: what it asks, read from its boxes, words and frames; one that cannot
//                     be read is over once the owner says so, or once the tab has moved on

import { Effect } from "effect";
import type { OwnersAsk } from "../../viewer/stopWire.ts";
import type { Tab } from "../siteHost/remote/browser.ts";
import { type Look, lookFor, placeOf, type SignInAnswer, type SignInOptions } from "../siteHost/remote/signIn.ts";
import { answerWords, policyOf, type SignInFor, signInOnThisMachine, withoutItsPage } from "../siteHost/signInDoor.ts";
import type { LoginRule } from "../siteHost/vault.ts";
import type { ExportBrowser } from "./browser.ts";
import { type TypingWatch, typingWatched } from "./handBack.ts";
import { type Looked, ownerStop } from "./ownerStop.ts";

/** How long a sign-in waits for its owner. */
export const OWNER_WAIT_MS = 10 * 60_000;
/** How long each look at a sign-in's page waits for its boxes. */
const LOOK_WAIT_MS = 3000;
/** The most times a sign-in is taken up again after its owner: a site asks for the password once more at most, and each is a hand-over of the login. */
const MOST_AGAIN = 1;

/** A login's site as its owner reads it: "example-bank" is "Example bank". */
export const siteName = (key: string): string => {
  const words = key.replace(/-+/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
};

/**
 * Whether the page asks nothing more of the owner, by a look that could read it: it asks nothing; the tab has left where
 * the login is typed, for a page that asks for neither a code nor a password; or it asks for a username on a page that is
 * none of those the sign-in went through (`signInPages`: those it typed on and the one it stopped at): a signed-in page's
 * own email or contact box, as the sign-in loop takes one. A tab sent back to where the username was typed still asks.
 */
const askedNoMore = (now: Look, signInPages: ReadonlySet<string>): boolean =>
  !now.owners && !now.unread && !now.anothers && ((!now.ready && now.asks === "nothing") || (now.elsewhere === true && (now.asks === "username" || now.asks === "unclear")) || (now.asks === "username" && now.page !== null && !signInPages.has(now.page)));

export interface OwnersSignIn {
  readonly browser: ExportBrowser;
  readonly tab: Tab;
  readonly rule: LoginRule;
  readonly whose: SignInFor;
  readonly options: SignInOptions;
  /** When the owner is waited for no longer, in milliseconds: OWNER_WAIT_MS from the stop unless it comes sooner. */
  readonly until?: number;
  /** Told of the stop before its owner is: what the job says or shows then. */
  readonly stopped: (answer: SignInAnswer) => Effect.Effect<void>;
  readonly say: (line: string) => void;
}

/** How it ended: the last sign-in's answer, and whether its owner finished what it stopped at (null: it asked them nothing). */
export interface OwnersSignInEnd {
  readonly answer: SignInAnswer;
  readonly finished: boolean | null;
}

/** The vault's sign-in, with its owner (see the top). */
export const signInWithOwner = (asked: OwnersSignIn) =>
  Effect.scoped(Effect.gen(function* () {
    const { browser, tab, whose, options, say } = asked;
    const { sealed, want } = lookFor(policyOf(asked.rule));
    /** Whether its owner finished what it asked last, and it asks no more. */
    let over = false;
    // One watch for every stop of this sign-in: the tab stays at the page the sign-in goes on with, and is cleared once it is done with it.
    let typing: TypingWatch | undefined;
    for (let again = 0; ; again++) {
      over = false;
      const afterOwner = again > 0;
      const read = yield* signInOnThisMachine(tab, { ...whose, asksOwner: true, afterOwner }, afterOwner ? { ...options, say: () => {} } : options);
      const answer = afterOwner ? withoutItsPage(read) : read;
      const asks = answer.status === "stopped" ? answer.owners : undefined;
      if (!asks) return { answer, finished: null } satisfies OwnersSignInEnd;
      // Before the job puts the browser's window in front of them.
      typing ??= yield* typingWatched(browser, tab.targetId, say, () => over);
      yield* asked.stopped(answer);
      const signInPages = new Set([...read.typedOn, read.after ?? read.page].filter((page): page is string => page !== null));
      const passwordTyped = answer.typed.includes("password");
      const maySignIn = !passwordTyped && again < MOST_AGAIN;
      let wantsPassword = false;
      const { finished } = yield* ownerStop({
        browser, targetId: tab.targetId, where: () => tab.where(), say, typing,
        sites: [{ name: siteName(whose.site), origins: sealed.origins, domains: tab.registered(sealed.origins) }],
        ...(options.guard ? { guard: options.guard } : {}),
        until: Math.min(Date.now() + OWNER_WAIT_MS, asked.until ?? Infinity),
        look: async () => {
          const now = await tab.asks(sealed, want, { firstMs: LOOK_WAIT_MS, alerts: "page" });
          wantsPassword = maySignIn && now.ready && now.asks === "password";
          if (wantsPassword || askedNoMore(now, signInPages)) return null;
          if (now.owners || now.unread || now.anothers) return now.owners ?? "unsure";
          // A login's boxes are read before the page's words, and may stay behind what asks for its owner.
          return (await tab.ownersAsk()) ?? "unsure";
        },
      });
      over = finished;
      if (!finished || !wantsPassword) return { answer, finished } satisfies OwnersSignInEnd;
      say(answerWords(whose.site, answer));
    }
  }));

/**
 * Each look at a page a round stopped at. `told`, what the round said it asks, stands only while the tab is at that page
 * and nothing it asks was ever read: it is no word of what a page after it asks.
 */
export async function stopLook(tab: Pick<Tab, "ownersAsk" | "asksPassword" | "url">, told: OwnersAsk): Promise<(done: boolean) => Promise<Looked>> {
  const read = async (): Promise<OwnersAsk | null> => (await tab.ownersAsk()) ?? ((await tab.asksPassword()) ? "sign-in" : null);
  const place = async () => placeOf(await tab.url().catch(() => ""));
  const from = await place();
  let wasRead = false;
  /** Where the look before this one found nothing asked. */
  let emptyAt: string | null = null;
  return async (done) => {
    const at = await place();
    const now = await read().catch(() => "unsure" as const);
    const before = emptyAt;
    emptyAt = null;
    if (now !== null && now !== "unsure") {
      wasRead = true;
      return now;
    }
    if (now === null && done) return null;
    if (at === null) return "unsure";
    if (!wasRead && at === from) return told;
    // Twice in a row at one page: one on its way to the next asks nothing for a moment.
    if (now === null && at === before) return null;
    if (now === null) emptyAt = at;
    return "unsure";
  };
}
