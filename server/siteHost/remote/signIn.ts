// A sign-in, as one loop (docs/site-host.md's "Signing in"), whichever bridge runs it and whatever the page looks
// like: read what the page asks for now (asks.ts), answer it only with what the login holds, wait for the page to
// change, and read again; stop, typing nothing more, when it asks for anything else, and say what it showed.
//
//   busy, nothing yet, unclear    wait for the page to change, up to a deadline
//   a username                    type it, send it, wait for the page to change
//   a username and password       type both, send
//   a password                    type it, send, wait for the page to change
//   a code                        a PIN's login: type it into its dialog; a password's: a stop, the owner's to give
//   no box, but a tap in the      a stop, the owner's to give (ownerAsks.ts), read only on a page its owner named as a
//   site's app, a puzzle, or      sign-in's (alerts: "page"), whether or not anything was typed yet
//   "was this you?"
//   after the password or PIN,    accepted: the page took it
//   nothing more is asked
//
// Its rules, each for a failure met:
//
//   - No fixed wait: every wait is for the page to change, with a deadline. A reading is acted on only when two looks
//     running say the same, so a form half drawn is not answered. A page that says something new in its alerts (read
//     where a stop reads them) after a step was sent, though it asks with the same boxes, has answered: nothing more is
//     pressed for that step, and if the page changes no more by the deadline, the stop says it asked again, so a
//     refusal given back at once, faster than a look, is never taken for a page that did not change.
//   - Where the login was sealed for (login.ts's refusedAt: its origin, and its page when the seal lists pages) is read
//     before anything is typed and again before it is sent; what was typed is cleared when the page moved under it.
//   - The password or PIN is typed at most once. A page that asks for it again is a stop that says the page's own words
//     ("Wrong password."), so a wrong saved password never locks an account.
//   - The username is typed at most once a box, and into two boxes at most. A form that shows its password box under the
//     username box it was given has only the password typed. For a round (withSecret), never on a page that does not ask
//     for the password or PIN with it.
//   - Nothing is typed into a frame, a box that is not shown, or one that cannot take the focus (asks.ts's usable).
//   - "Typed" is never "signed in": the answer is accepted only once the page has asked nothing more for a while (longer
//     when the tab is still on the page it was typed on) or has left where the login is typed, a username box counting
//     as the next page's own only on a page nothing was typed on; and every answer says what was typed, so a stop
//     after the username went never reads as nothing.
//   - A stop records what the page showed: its sign-in boxes by kind, label and state, and its alert's words, with
//     every copy of the username and the secret taken out before any of it is cut or quoted. Never a value. A look,
//     with no login in hand, takes out what reads as an email address or a phone number instead.
//   - What was typed is said to be cleared only when it was: a box the browser could not be asked of, the focus will not
//     go on to clear, or that does not read back empty, is said.
//
// `look` is the same loop with no login in hand: it ends where a sign-in would first type, saying what the page asks.
// The vault hands a login over only then (../signInDoor.ts), so a page that never asks costs no hand-over.
//
// The loop drives a page through SignInPage, which browser.ts's Tab is over DevTools and a test's made-up page is in
// memory. Plain TypeScript run by Node's own type stripping, with no package (session.ts says why).

import { type Asks, asks, type Box, boxesOf, type Clean, type Reading, readingKey, type Seen, shows, type Want } from "./asks.ts";
import { Refused } from "./cdp.ts";
import { refusedAt, type SavedLogin } from "./login.ts";
import type { OwnersAsk } from "./ownerAsks.ts";
import { type LoginPolicy, policyProblem } from "./seal.ts";

/** What a sign-in typed, in order: names, never values. */
export type Typed = "username" | "password" | "pin";

/** Where a tab is: its address, and the name its host is registered under ("example.com" for verify.example.com), "" when it is under none (browser.ts's whereOf). */
export interface Where {
  readonly address: string;
  readonly domain: string;
}

/** A page, as the loop drives it: boxes named by their backend ids (asks.ts's Box). */
export interface SignInPage {
  /** The tab's address now; "" when it has none. */
  readonly address: () => Promise<string>;
  readonly where: () => Promise<Where>;
  /** The names the hosts of `origins` are registered under, of those the tab was seen at. */
  readonly registered: (origins: readonly string[]) => string[];
  /** The page's boxes and dialogs, as facts. */
  readonly seen: () => Promise<Seen>;
  /** The words of the alerts the page shows, inside the dialog or form `within`, or anywhere in the page when null; null when it shows none. */
  readonly alerts: (within: number | null) => Promise<string | null>;
  /** `value` typed into a box in place of what it holds; refused, nothing typed, when the focus will not go on it. */
  readonly type: (box: number, value: string) => Promise<void>;
  /** Enter pressed in a box, only while the focus is on it; whether it was. */
  readonly enter: (box: number) => Promise<boolean>;
  /** The send button of the dialog a box is in, pressed once, when no form holds the box. */
  readonly pressSend: (box: number) => Promise<void>;
  /** What a box holds taken away, when the focus will go on it; whether it was. */
  readonly clear: (box: number) => Promise<boolean>;
  /** What a page with no box to answer asks that only its owner can give (ownerAsks.ts); null when nothing. */
  readonly owners: () => Promise<Exclude<OwnersAsk, "sign-in"> | null>;
}

/** The loop's waits. */
export interface SignInTimes {
  /** How long the page is given to ask for anything, before anything is typed. */
  firstMs: number;
  /** How long it is given to change after each thing sent, and to ask its next thing. */
  stepMs: number;
  /**
   * How long it must ask nothing more, once the password or PIN is sent, to be taken as having accepted it, when the
   * tab has left the page it was typed on; twice as long when it has not (a page that stays may yet draw its next
   * question, a code say, in the same place).
   */
  quietMs: number;
  /** How often it is read. */
  everyMs: number;
  /** How long a box Enter was pressed in is given before its dialog's own button is pressed (a box no form holds). */
  buttonMs: number;
  /** How long a PIN's box is given to send itself at its last digit before Enter is pressed in it. */
  selfSendMs: number;
}

export const SIGN_IN_TIMES: Readonly<SignInTimes> = { firstMs: 30_000, stepMs: 15_000, quietMs: 3_000, everyMs: 250, buttonMs: 3_000, selfSendMs: 1_500 };

export interface SignInOptions extends Partial<SignInTimes> {
  /**
   * Where a stop reads the page's alerts from: "place", the dialog or form the sign-in's boxes are in (the default: a
   * page behind a dialog may announce someone's message), or "page", anywhere in it (a sign-in page its owner named,
   * which shows nothing but the sign-in).
   */
  readonly alerts?: "place" | "page";
  /** Where each step is said as it is taken: what the page asked and what was typed, never a value. */
  readonly say?: (line: string) => void;
  /**
   * Type only into a page that asks for the password or PIN itself (a password box, a username with one, a PIN's code
   * box): one that asks only for a username is a stop with nothing typed. A round's reenter_password and enter_pin
   * (bridgeCore.ts), whose model calls them on a page it reads alone, so an account's own form with a box for an email
   * or a phone is never given the username and sent.
   */
  readonly withSecret?: true;
  /**
   * Asked before each value is typed and each thing is sent (Enter, a dialog's button): one that throws stops the
   * sign-in there, its words the stop's, nothing more typed or sent, and the password or PIN cleared from its box when
   * it was typed already. The export browser's fence (exportBrowser/fence.ts): that no other program is connected.
   */
  readonly guard?: () => Promise<void>;
}

/** How a sign-in ended. */
export interface SignInAnswer {
  /** accepted: the password or PIN was typed, and the page took it. stopped: it did not get that far, or the page asked for more. */
  readonly status: "accepted" | "stopped";
  /** The page (origin and path) the login was last typed on, or the tab's when nothing was typed. */
  readonly page: string | null;
  /** Where the tab was at the end, when that is another page. */
  readonly after?: string;
  /** What was typed, in order. */
  readonly typed: readonly Typed[];
  /** Every page (origin and path) anything was typed on, in order. */
  readonly typedOn: readonly string[];
  readonly why: string;
  /** A stop's: what the page showed (asks.ts's shows, and its alert's words). */
  readonly shows?: string;
  /** A stop that is the owner's to finish: what the page asks that no saved login holds. */
  readonly owners?: OwnersAsk;
}

/** What a page asks, with no login in hand. */
export interface Look {
  /** Whether it asks for something a login of this kind answers: a sign-in would type here. */
  readonly ready: boolean;
  readonly asks: Asks;
  readonly why: string;
  readonly page: string | null;
  /** What the page showed of its sign-in boxes (asks.ts's shows): facts and labels, never its alerts. */
  readonly shows: string;
  /** The words of the alert it showed, when it showed one, kept apart: no login is in hand to take a username out of them. */
  readonly says?: string;
  /** What it asks that only its owner can give. */
  readonly owners?: OwnersAsk;
  /** The tab is at an address the login is not for. */
  readonly elsewhere?: true;
  /** The tab is at another site than the login's, and that one asks for something only a person can give. */
  readonly anothers?: true;
  /** The page could not be read, so what else this says of it is not known. */
  readonly unread?: true;
}

/** Where a login may be typed: a sealed login's, or its rule's before it is handed over. */
export type SealedFor = Pick<SavedLogin, "origins" | "paths">;

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** An address as a record keeps it: its origin and path, never its query; null when it is none. */
export function placeOf(address: string): string | null {
  try {
    const url = new URL(address);
    // about:blank has no origin: URL says "null".
    return url.origin === "null" ? address.split(/[?#]/)[0]! : url.origin + url.pathname;
  } catch {
    return null;
  }
}

/** Whether `address` is at one of the origins a login is sealed for, whatever its page. */
function atSealedOrigin(sealed: SealedFor, address: string): boolean {
  try {
    return sealed.origins.includes(new URL(address).origin);
  } catch {
    return false;
  }
}

/** A site: where it is, and the names it is registered under, as far as they are known. */
export interface Site {
  readonly origins: readonly string[];
  /** Never worked out from an origin's own letters: s3.amazonaws.com is a name others register under, amazonaws.com is not theirs. */
  readonly domains: readonly string[];
}

/**
 * Whether a tab is on `site`: at one of its hosts, or at another registered under a name of the site's, where it may ask
 * its owner for a code though a login goes only where it is sealed. A site whose names are not known has its own hosts alone.
 */
export function onItsSite({ origins, domains }: Site, { address, domain }: Where): boolean {
  if (!URL.canParse(address)) return false;
  const { protocol, hostname } = new URL(address);
  return origins.some((origin) => {
    const own = new URL(origin);
    return own.protocol === protocol && (own.hostname === hostname || (domain !== "" && domains.includes(domain)));
  });
}

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** `text` with every copy of `login`'s username and secret taken out. */
function scrubbed(text: string, login: SavedLogin | null): string {
  let clean = text;
  if (login?.secret) clean = clean.split(login.secret).join("(the secret)");
  if (login?.username) clean = clean.replace(new RegExp(escaped(login.username), "gi"), "(the username)");
  return clean;
}

/** `text` with whatever reads as an email address or a phone number (nine digits or more) taken out: a look's, with no username to take out. */
export const withoutAddresses: Clean = (text) =>
  text
    .replace(/[^\s@"'<>()]+@[^\s@"'<>()]+\.[^\s@"'<>()]+/g, "(an address)")
    .replace(/\+?\d[\d\s().-]{7,}\d/g, (run) => (run.replace(/\D/g, "").length >= 9 ? "(a number)" : run));

/** The page's words, as the loop keeps them: `login`'s username and secret taken out, or with none in hand, addresses and numbers. */
const cleanFor = (login: SavedLogin | null): Clean => (login ? (text) => scrubbed(text, login) : withoutAddresses);

const called = (box: Box, clean: Clean): string => JSON.stringify(clean(box.label || box.name || box.id).slice(0, 60));

/** The part of the page a box's sign-in is in: its dialog, else its form; null when it is in neither. A stop reads the page's alerts only from there. */
const partOf = (box: Box): number | null => box.dialogs[0] ?? box.form ?? null;

interface Ended {
  readonly end: "ready" | "accepted" | "stopped";
  readonly why: string;
  readonly asks: Asks;
  readonly page: string | null;
  readonly after: string | null;
  readonly typed: readonly Typed[];
  readonly typedOn: readonly string[];
  readonly shows: string;
  /** What the page showed of its boxes alone, and the words of its alert, apart. */
  readonly boxes: string;
  readonly says: string | null;
  readonly owners: OwnersAsk | null;
  /** The tab was last read at an address the login is not for. */
  readonly elsewhere: boolean;
  readonly unread: boolean;
  readonly anothers: boolean;
}

/** What was sent, and what the page asked when it was: while it still asks the same, the page has not changed. */
interface Sent {
  readonly key: string;
  readonly at: number;
  readonly address: string;
  readonly box: number;
  readonly what: string;
  /** What is still to be tried if the page does not change: Enter in a PIN's box that did not send itself, or the dialog's own button for a box no form holds. */
  then: "enter" | "button" | null;
  /** The words of the page's alerts just before it was sent (alertsIn); undefined when they are not read there or could not be. */
  readonly says: string | null | undefined;
  /** Whether the page has said something new in its alerts since (saidAnew), once seen: words gone again since still count. */
  answered: boolean;
}

/** Why a page that asks its owner alone is a stop. */
const OWNERS_WORDS: Record<Exclude<OwnersAsk, "sign-in">, string> = {
  code: "the page asks for a code: the owner's to give",
  app: "the page waits for a tap in the site's own app: the owner's to give",
  puzzle: "the page shows a puzzle: the owner's to solve",
  check: "the page asks whether it is them: the owner's to answer",
  other: "the page asks for something only the owner can give",
};

/** The loop (see the top): with `login` null, it ends "ready" where a sign-in would first type. */
async function converse(page: SignInPage, sealed: SealedFor, want: Want, login: SavedLogin | null, options: SignInOptions): Promise<Ended> {
  const times = { ...SIGN_IN_TIMES };
  for (const name of Object.keys(times) as Array<keyof SignInTimes>) if (typeof options[name] === "number") times[name] = options[name];
  const clean = cleanFor(login);
  const say = (line: string) => options.say?.(scrubbed(line, login));
  const secret = want.kind === "pin" ? "PIN" : "password";
  const typed: Typed[] = [];
  const usernameBoxes = new Set<number>();
  /** The boxes the password or PIN went into, once it has. */
  let secretBoxes: number[] | null = null;
  /** The boxes the page held as the password or PIN was sent, but those it asked with: it is not read by them after. */
  let known: ReadonlySet<number> | null = null;
  /** Where something was last typed. */
  let typedAt: string | null = null;
  /** Every page something was typed on. */
  const typedOn = new Set<string | null>();
  const typedHere = (address: string) => {
    typedAt = placeOf(address);
    typedOn.add(typedAt);
  };
  /** The boxes a refusal has said could not be cleared. */
  const said = new Set<number>();
  /** `boxes` cleared: those that could not be (the browser could not be asked, the focus would not go on them, or they did not read back empty). */
  const uncleared = async (boxes: readonly number[]): Promise<number[]> => {
    const left: number[] = [];
    for (const box of boxes) if (!(await page.clear(box).catch(() => false))) left.push(box);
    return left;
  };
  /** `boxes` cleared: what a refusal says of them. */
  const clearing = async (boxes: readonly number[]): Promise<string> => {
    const failed = await uncleared(boxes);
    for (const box of failed) said.add(box);
    const left = failed.length;
    return left === 0 ? "what was typed was cleared" : `${left === boxes.length ? "what was typed" : `${left} of the ${boxes.length} boxes typed`} could not be cleared (the browser could not be asked, the focus would not go on ${left === 1 ? "it, or it" : "them, or they"} did not read back empty), so it may still be there`;
  };
  /** The dialog or form the last answered boxes were in. */
  let within: number | null = null;
  /** The words of the page's alerts where a stop reads them (`part`, or anywhere in a page its owner named); undefined where a stop reads none, or when they cannot be read. */
  const alertsIn = async (part: number | null): Promise<string | null | undefined> =>
    options.alerts === "page" || part !== null ? page.alerts(options.alerts === "page" ? null : part).catch(() => undefined) : undefined;
  /** Whether the page has said something new in its alerts since `step` was sent: alerts gone, or that cannot be read, say nothing. */
  const saidAnew = async (step: Sent): Promise<boolean> => {
    if (step.says === undefined) return false;
    const now = await alertsIn(within);
    return typeof now === "string" && now !== step.says;
  };
  /** The stop for a page that asks again what was answered (`reading`). */
  const askedAgain = (reading: Reading): string =>
    secretBoxes ? `the page asks for ${want.kind === "pin" ? "the PIN" : `the ${reading.asks}`} again after the ${secret} was sent (not accepted?): it is never typed twice` : "the page asks again for the username it was given (not accepted?)";
  let sent: Sent | null = null;
  let before: string | null = null;
  let since = Date.now();
  let quiet: number | null = null;
  let last: { address: string; seen: Seen; reading: Reading; off: string | null } | null = null;
  /** The page could not be read as it ended: what it asks is not known, whatever was read before. */
  let unread = false;
  /** Another site asks for what only a person can give. */
  let anothers = false;

  const end = async (how: Ended["end"], told: string, owners: OwnersAsk | null = null): Promise<Ended> => {
    let why = told;
    // Nothing of the secret is left in a box the page kept.
    if (how === "stopped" && secretBoxes && (await uncleared(secretBoxes)).some((box) => !said.has(box))) why = `${why}; the ${secret} could not be cleared from its box (the browser could not be asked, the focus would not go on it, or it did not read back empty), so it may still be there`;
    const now = placeOf(await page.address().catch(() => last?.address ?? ""));
    // The page's own words, from where it asks now (a dialog drawn again is a new one), else from where it was answered.
    const asking = last ? boxesOf(last.reading)[0] : undefined;
    const part = asking ? partOf(asking) : within;
    const alert = how === "stopped" && (options.alerts === "page" || part !== null) ? await page.alerts(options.alerts === "page" ? null : part).catch(() => null) : null;
    const boxes = last ? shows(last.seen, clean) : "the page was not read";
    const says = alert ? JSON.stringify(clean(alert.replace(/\s+/g, " ").trim()).slice(0, 200)) : null;
    return { end: how, why: scrubbed(why, login), asks: last?.reading.asks ?? "nothing", page: typedAt ?? now, after: typedAt !== null && now !== typedAt ? now : null, typed, typedOn: [...typedOn].filter((one): one is string => one !== null), shows: says ? `${boxes}; it says ${says}` : boxes, boxes, says, owners, elsewhere: (last?.off ?? null) !== null, unread, anothers };
  };

  for (;;) {
    const limit = typed.length > 0 ? times.stepMs : times.firstMs;
    let address: string;
    let seen: Seen;
    let off: string | null;
    // Where the login may not be typed, a code is still asked: a site may verify at an address of its own. Its owner is
    // told of the login's site by name, so what another site asks is never passed on as that one's.
    let another: boolean;
    try {
      address = await page.address();
      seen = await page.seen();
      off = refusedAt(sealed, address);
      // Asked at the login's own pages too: that is what tells the name they are registered under.
      const where = await page.where();
      another = off !== null && !onItsSite({ origins: sealed.origins, domains: page.registered(sealed.origins) }, where);
    } catch (error) {
      // A page between two documents cannot be read: looked at again, up to the deadline.
      if (Date.now() - (sent?.at ?? since) > limit) {
        unread = true;
        return end("stopped", `the page could not be read: ${error instanceof Error ? error.message : String(error)}`);
      }
      await sleep(times.everyMs);
      continue;
    }
    // Once the password or PIN is sent, the page is read only by what is new in it and what it asked with: a page
    // behind a dialog keeps boxes of its own, which ask nothing of a sign-in.
    const reading = asks(known ? { ...seen, boxes: seen.boxes.filter((box) => !known!.has(box.backend)) } : seen, want, clean);
    last = { address, seen, reading, off };
    const key = off ? "off" : readingKey(reading);

    // The page still asks what was answered, with the same boxes. New words in its alerts, though gone again, are its
    // answer: nothing more is pressed for the step, and a page that changes no more is one that asked again.
    if (sent && key === sent.key) {
      if (!sent.answered && (await saidAnew(sent))) {
        sent.answered = true;
        sent.then = null;
      }
      const waited = Date.now() - sent.at;
      if (waited > times.stepMs) return end("stopped", sent.answered ? askedAgain(reading) : `the page did not change after the ${sent.what} was sent`);
      try {
        if (sent.then === "enter" && waited >= times.selfSendMs) {
          sent.then = null;
          await page.enter(sent.box);
        } else if (sent.then === "button" && waited >= times.buttonMs) {
          sent.then = null;
          if (address === sent.address) await page.pressSend(sent.box);
        }
      } catch (error) {
        return end("stopped", error instanceof Error ? error.message : String(error));
      }
      await sleep(times.everyMs);
      continue;
    }
    if (sent) {
      sent = null;
      since = Date.now();
    }
    const settled = key === before;
    before = key;
    const waited = Date.now() - since;
    // After the password or PIN, a username box that is new, on a page the tab has moved on to and nothing was typed on, is the next page's own.
    const elsewhere = secretBoxes !== null && reading.asks === "username" && !usernameBoxes.has(reading.username!.backend) && !typedOn.has(placeOf(address));

    if (off !== null || reading.asks === "nothing" || elsewhere) {
      if (off !== null && reading.asks === "code" && want.kind === "password") {
        if (settled && another) {
          anothers = true;
          return end("stopped", `${off}, and that page asks for a code: another site's, so nobody is asked for it`);
        }
        if (settled) return end("stopped", `${secretBoxes ? "the page took the password and now" : "the page"} asks for a code, which this login does not hold (${reading.why}): the owner's to give`, "code");
        await sleep(times.everyMs);
        continue;
      }
      if (options.alerts === "page" && reading.asks === "nothing") {
        let owners: Awaited<ReturnType<SignInPage["owners"]>>;
        try {
          owners = await page.owners();
        } catch (error) {
          // Not read is not asked nothing: no quiet is counted on it.
          quiet = null;
          if (waited > limit) {
            unread = true;
            return end("stopped", `the page could not be read: ${error instanceof Error ? error.message : String(error)}`);
          }
          await sleep(times.everyMs);
          continue;
        }
        if (owners !== null && settled && another) {
          anothers = true;
          return end("stopped", `${off}, and that page asks for something only a person can give: another site's, so nobody is asked for it`);
        }
        if (owners !== null && settled) return end("stopped", OWNERS_WORDS[owners], owners);
        if (owners !== null) {
          await sleep(times.everyMs);
          continue;
        }
      }
      if (secretBoxes) {
        quiet ??= Date.now();
        const left = off !== null || placeOf(address) !== typedAt;
        if (Date.now() - quiet >= (left ? times.quietMs : times.quietMs * 2)) return end("accepted", left ? `the page took the ${secret} and moved on` : `the page took the ${secret} and asks nothing more`);
      } else if (off !== null && typed.length === 0 && settled && !atSealedOrigin(sealed, address)) {
        // Another site altogether, with nothing typed: it will not come to the login's by waiting.
        return end("stopped", off);
      } else if (waited > limit) {
        if (off !== null) return end("stopped", typed.length > 0 ? `after the username was sent, ${off}` : off);
        return end("stopped", typed.length > 0 ? "the page asks nothing more after the username was sent" : `the page shows no sign-in box: ${reading.why}`);
      }
      await sleep(times.everyMs);
      continue;
    }
    quiet = null;
    if (reading.asks === "busy" || reading.asks === "unclear") {
      if (waited > limit) return end("stopped", reading.asks === "busy" ? `the page stayed busy: ${reading.why}` : `what the page asks for is unclear: ${reading.why}`);
      await sleep(times.everyMs);
      continue;
    }
    if (!settled) {
      if (waited > limit) return end("stopped", `what the page asks kept changing: ${reading.why}`);
      await sleep(times.everyMs);
      continue;
    }

    // The page asks, and has for two looks running.
    if (secretBoxes) {
      if (reading.asks === "code" && want.kind === "password") return end("stopped", `the page took the password and now asks for a code, which this login does not hold (${reading.why}): the owner's to give`, "code");
      return end("stopped", askedAgain(reading));
    }
    if (reading.asks === "code" && want.kind === "password") return end("stopped", `the page asks for a code, which this login does not hold (${reading.why}): the owner's to give`, "code");
    if (login === null) return end("ready", reading.why);
    if (options.withSecret && !reading.password && !reading.code) return end("stopped", `the page asks only for a ${reading.asks}, not the ${secret}: this sign-in types only where the ${secret} is asked`);

    const step: number[] = [];
    /** Whether the page moved while this step was typed, and if it did, what the step typed cleared: what a refusal says of it. */
    const moved = async (): Promise<string | null> => ((await page.address()) === address ? null : clearing(step));
    try {
      const asked = boxesOf(reading);
      within = partOf(asked[0]!);
      // What the page says before anything is sent: a refusal is told from it (saidAnew).
      const says = await alertsIn(within);
      if (reading.code) {
        const row = reading.code;
        secretBoxes = row.map((box) => box.backend);
        for (let i = 0; i < row.length; i++) {
          await page.type(row[i]!.backend, row.length === 1 ? login.secret : login.secret[i]!);
          step.push(row[i]!.backend);
          if (i === 0) typed.push("pin");
        }
        typedHere(address);
        const left = await moved();
        if (left) return end("stopped", `the page moved while the PIN was typed, and ${left}`);
        say(`the page asks for its PIN (${reading.why}): typed`);
        // Many a PIN box sends itself at its last digit; Enter only when it has not, and only in it.
        sent = { key, at: Date.now(), address, box: step.at(-1)!, what: "PIN", then: "enter", says, answered: false };
      } else {
        const answered = reading.password !== undefined && reading.username !== undefined && usernameBoxes.has(reading.username.backend);
        if (reading.username && login.username && !answered) {
          if (usernameBoxes.has(reading.username.backend)) return end("stopped", askedAgain(reading));
          if (usernameBoxes.size >= 2) return end("stopped", "the page asks for a username a third time");
          if (reading.username.type === "email" && !login.username.includes("@")) return end("stopped", "the page asks for an email address, and the saved username is not one");
          if (reading.username.type === "tel" && !/^\+?[\d\s().-]+$/.test(login.username)) return end("stopped", "the page asks for a phone number, and the saved username is not one");
          await page.type(reading.username.backend, login.username);
          typed.push("username");
          usernameBoxes.add(reading.username.backend);
          step.push(reading.username.backend);
          typedHere(address);
        } else if (!reading.password) return end("stopped", "the page asks for a username, and this login holds none");
        if (reading.password) {
          const left = await moved();
          if (left) return end("stopped", `the page moved while the login was typed, and ${left}`);
          secretBoxes = [reading.password.backend];
          await page.type(reading.password.backend, login.secret);
          typed.push("password");
          step.push(reading.password.backend);
          typedHere(address);
        }
        const left = await moved();
        if (left) return end("stopped", `the page moved while the login was typed, and ${left}`);
        if (!(await page.enter(step.at(-1)!))) return end("stopped", `the focus left its box before it was sent, and ${await clearing(step)}`);
        say(`the page asks for a ${reading.asks}: typed into ${boxesOf(reading).filter((box) => step.includes(box.backend)).map((box) => called(box, clean)).join(" and ")} and sent`);
        sent = { key, at: Date.now(), address, box: step.at(-1)!, what: reading.password ? "password" : "username", then: "button", says, answered: false };
      }
      if (secretBoxes) {
        const kept = new Set([...asked.map((box) => box.backend), ...usernameBoxes]);
        known = new Set(seen.boxes.map((box) => box.backend).filter((box) => !kept.has(box)));
      }
    } catch (error) {
      return end("stopped", error instanceof Error ? error.message : String(error));
    }
    await sleep(times.everyMs);
  }
}

/** What a login to be typed is, for the reader. */
export const wantOf = (login: Pick<SavedLogin, "kind" | "dialog"> & { readonly secret?: string }): Want =>
  login.kind === "pin" ? { kind: "pin", dialog: login.dialog ?? /^$/, digits: login.secret?.length ?? null } : { kind: "password" };

/**
 * Where a login of `policy` may be typed and what the reader looks for, for a look before it is handed over: from its
 * rule (the settings'), as it would be sealed. The login itself is still typed only where its own seal says.
 */
export function lookFor(policy: LoginPolicy): { sealed: SealedFor; want: Want } {
  const problem = policyProblem(policy);
  if (problem) throw new Refused(`the login's rule cannot be read: ${problem}`);
  return {
    sealed: { origins: policy.origins, paths: policy.pages.map((page) => new RegExp(page)) },
    want: policy.kind === "pin" ? { kind: "pin", dialog: new RegExp(policy.dialog!), digits: null } : { kind: "password" },
  };
}

/** `page` with `guard` asked before each value typed and each thing sent (SignInOptions's guard). */
const guarded = (page: SignInPage, guard: () => Promise<void>): SignInPage => ({
  ...page,
  type: async (box, value) => (await guard(), page.type(box, value)),
  enter: async (box) => (await guard(), page.enter(box)),
  pressSend: async (box) => (await guard(), page.pressSend(box)),
});

/** `login` typed into `page`, as the loop says (see the top): how it ended, and what was typed. */
export async function signIn(page: SignInPage, login: SavedLogin, options: SignInOptions = {}): Promise<SignInAnswer> {
  const ended = await converse(options.guard ? guarded(page, options.guard) : page, login, wantOf(login), login, options);
  return {
    status: ended.end === "accepted" ? "accepted" : "stopped",
    page: ended.page,
    ...(ended.after ? { after: ended.after } : {}),
    typed: ended.typed,
    typedOn: ended.typedOn,
    why: ended.why,
    ...(ended.end === "accepted" ? {} : { shows: ended.shows }),
    ...(ended.owners ? { owners: ended.owners } : {}),
  };
}

/** What `page` asks of a login that is `want`, sealed for `sealed`, with none in hand: nothing is typed. */
export async function look(page: SignInPage, sealed: SealedFor, want: Want, options: SignInOptions = {}): Promise<Look> {
  const ended = await converse(page, sealed, want, null, options);
  return { ready: ended.end === "ready", asks: ended.asks, why: ended.why, page: ended.page, shows: ended.boxes, ...(ended.says ? { says: ended.says } : {}), ...(ended.owners ? { owners: ended.owners } : {}), ...(ended.elsewhere ? { elsewhere: true as const } : {}), ...(ended.unread ? { unread: true as const } : {}), ...(ended.anothers ? { anothers: true as const } : {}) };
}
