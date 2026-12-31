// What a page asks for, read from its boxes (docs/site-host.md's "Signing in"): the one reader every sign-in goes
// through (signIn.ts's loop, whichever bridge runs it). A sign-in page is a conversation that changes, and sites lay it
// out their own way: a username alone and the password on a later screen (most of them), both together, a password
// alone, a code; with boxes that are drawn and cannot be used (a see-through password box under the username's, the
// username greyed out beside the password, a trap for robots). So each box is asked two things, once, here:
//
//   can it be used now   shown, able to take the focus, not switched off, not read-only, not inert, and in the page's
//                        own document (never a frame's)
//   what is it for       by the marks sites put on their boxes for password managers first (type=password, and
//                        autocomplete's current-password, username, email, one-time-code), then its type, its name and
//                        its label; a new-password box is a sign-up's or a reset's, never a sign-in's, a box for
//                        searching, a newsletter or an invitation is no sign-in's whatever else it says, and a password
//                        is typed only into a box of type=password, which never shows what is typed
//
// and from the usable boxes the page is named as asking for one of seven things: a username, a password, a username
// and password, a code, busy (its sign-in boxes are there, switched off: the page is working), nothing, or unclear.
// A PIN's login reads only the one dialog its sealed pattern names.
//
// Pure, over facts about boxes and never a value in one, so it is tested everywhere with no browser, against the
// shapes real pages were recorded to have (asks.test.ts). Plain TypeScript with no import, as it runs inside the site
// host's container (session.ts) and on the archive's machine alike.

/** One box (an <input> a person could type into) of the page, as facts: never what it holds. */
export interface Box {
  /** Its DOM node's backend id: the same for as long as the element lives. */
  readonly backend: number;
  /** Its type, lower case; "text" when it names none. */
  readonly type: string;
  readonly name: string;
  readonly id: string;
  /** Its autocomplete tokens, lower case. */
  readonly autocomplete: readonly string[];
  /** What it is called: its accessible name, else its aria-label, else its placeholder. */
  readonly label: string;
  readonly maxlength: number | null;
  /** Laid out where a person could see or reach it (browser.ts's shown). */
  readonly shown: boolean;
  /** The accessibility tree says it takes the focus. */
  readonly focusable: boolean;
  readonly disabled: boolean;
  readonly readonly: boolean;
  /** It, or something it is inside, is inert. */
  readonly inert: boolean;
  /** It is in a frame's document, not the page's own. */
  readonly inFrame: boolean;
  /** The form that holds it (its backend id), or null. */
  readonly form: number | null;
  /** Every dialog it is inside (backend ids), the nearest first. */
  readonly dialogs: readonly number[];
}

/** A dialog of the page: what it is called (its name, or its heading when it has none), and whether it is shown. */
export interface Dialog {
  readonly backend: number;
  readonly label: string | null;
  readonly shown: boolean;
}

/** A page as the reader sees it. */
export interface Seen {
  /** Its boxes, in the order the page holds them. */
  readonly boxes: readonly Box[];
  readonly dialogs: readonly Dialog[];
  /** How many frames it holds, whose boxes are never read. */
  readonly frames: number;
}

/** What the login to be typed is: a password (with its username, where the page asks), or a PIN for the dialog `dialog` names, of `digits` digits when that is known. */
export type Want = { readonly kind: "password" } | { readonly kind: "pin"; readonly dialog: RegExp; readonly digits: number | null };

export type Asks = "username" | "password" | "username and password" | "code" | "busy" | "nothing" | "unclear";

/** What the page asks for now, and the boxes it asks with. */
export interface Reading {
  readonly asks: Asks;
  /** Why it is read so, in words for a person. */
  readonly why: string;
  readonly username?: Box;
  readonly password?: Box;
  /** A code's boxes: one box, or a row of one-character boxes. */
  readonly code?: readonly Box[];
}

export type Kind = "password" | "new password" | "code" | "username" | "other";

/** Words that say a code, wherever a person reads them. */
const CODE_WORDS = /\b(code|otp|one.?time|verification|2fa|two.?factor|authenticator|token|pin|passcode|captcha)\b/i;
/** Words that say a code in a box's label, name or id, unless its label says a username ("Verify your email", a box named login_token). */
const CODE_MARKS = /\b(code|otp|one.?time|verification|verify|2fa|two.?factor|authenticator|token|pin|passcode|captcha)\b/i;
const NAME_WORDS = /(user|e-?mail|login|phone|mobile|account|identifier|handle(?!r))/i;
/** Words of a box that takes an address or a name for something other than signing in. */
const NOT_SIGN_IN = /\b(search|find|filter|newsletter|subscribe|invite|coupon|promo|referral)\b/i;
/** The types a username or a code is typed into. */
const TEXT_TYPES: ReadonlySet<string> = new Set(["text", "email", "tel", "number"]);
/** The types of an <input> that is no box at all: nothing is typed into one. */
export const NOT_BOXES: ReadonlySet<string> = new Set(["hidden", "checkbox", "radio", "submit", "button", "file", "image", "reset", "range", "color"]);

/** What a box says of itself: its label, name and id. */
const wordsOf = (box: Box): string => [box.label, box.name, box.id].join(" ");

/** What a box is for. */
export function kindOf(box: Box): Kind {
  const words = wordsOf(box);
  if (box.autocomplete.includes("one-time-code")) return "code";
  if (box.type === "password") {
    if (box.autocomplete.includes("new-password")) return "new password";
    // A code masked as it is typed (a PIN's box) is a code, unless it is called a password.
    return CODE_WORDS.test(box.label) && !/password/i.test(box.label) ? "code" : "password";
  }
  if (box.autocomplete.includes("current-password")) return "password";
  if (box.autocomplete.includes("new-password")) return "new password";
  if (!TEXT_TYPES.has(box.type) || NOT_SIGN_IN.test(words)) return "other";
  if (CODE_WORDS.test(box.label) || (CODE_MARKS.test(words) && !NAME_WORDS.test(box.label))) return "code";
  if (box.autocomplete.some((token) => token === "username" || token === "email" || token === "tel") || box.type === "email" || NAME_WORDS.test(words)) return "username";
  // One character a box, with nothing saying what for: a row of a code's digits.
  return box.maxlength === 1 ? "code" : "other";
}

/** Whether a person could type into the box now. */
export const usable = (box: Box): boolean => box.shown && box.focusable && !box.disabled && !box.readonly && !box.inert && !box.inFrame;

/** Where a box sits: its form, else its nearest dialog, else the page. A username belongs with a password in the same place. */
const placeOf = (box: Box): string => (box.form !== null ? `form ${box.form}` : box.dialogs.length > 0 ? `dialog ${box.dialogs[0]}` : "page");

/**
 * Of `boxes`, a page's usable code boxes, those `code` goes into: its one box, or one row of one-character boxes in the
 * same place, a character each. Null when they are neither, so a code is never spread over boxes that ask for other things.
 */
export function codeRow(boxes: readonly Box[], code: string): readonly Box[] | null {
  if (boxes.length === 1 && (boxes[0]!.maxlength !== 1 || code.length === 1)) return boxes;
  const row = boxes.length > 1 && boxes.length === code.length && boxes.every((box) => box.maxlength === 1 && placeOf(box) === placeOf(boxes[0]!));
  return row ? boxes : null;
}

/** What a page's words are made, before they are cut and quoted: whatever must not be kept of them taken out. */
export type Clean = (text: string) => string;

const asIs: Clean = (text) => text;

/** What a box is called, in a few words, quoted: `clean` first, then cut. */
const called = (box: Box, clean: Clean): string => JSON.stringify(clean(box.label || box.name || box.id).slice(0, 60));

/** The one username box among `boxes`: the only one, or the only one marked autocomplete=username; null when they cannot be told apart. */
function oneUsername(boxes: readonly Box[]): Box | null {
  if (boxes.length === 1) return boxes[0]!;
  const marked = boxes.filter((box) => box.autocomplete.includes("username"));
  return marked.length === 1 ? marked[0]! : null;
}

/** What `seen` asks of a login that is `want`, its words of the page's boxes made `clean`. */
export function asks(seen: Seen, want: Want, clean: Clean = asIs): Reading {
  return want.kind === "pin" ? asksPin(seen, want.dialog, want.digits) : asksPassword(seen, clean);
}

function asksPassword(seen: Seen, clean: Clean): Reading {
  const open = seen.boxes.filter(usable);
  const of = (kind: Kind) => open.filter((box) => kindOf(box) === kind);
  const passwords = of("password");
  const usernames = of("username");
  const codes = of("code");
  if (of("new password").length > 0) return { asks: "unclear", why: "the page asks for a new password: a sign-up or a reset, not a sign-in" };
  if (passwords.length > 1) return { asks: "unclear", why: `the page shows ${passwords.length} usable password boxes` };
  if (passwords.length === 1) {
    const password = passwords[0]!;
    if (password.type !== "password") return { asks: "unclear", why: `the page's password box (${called(password, clean)}) would show the password as it is typed` };
    const here = (box: Box) => placeOf(box) === placeOf(password);
    if (codes.some(here)) return { asks: "code", code: codes.filter(here), why: `a code box beside the password box (${called(codes.find(here)!, clean)})` };
    const beside = usernames.filter(here);
    if (beside.length === 0) {
      // A form whose username box says nothing of what it is for: the one usable text box before its password box, as a
      // password manager takes it.
      const before = password.form === null ? [] : open.slice(0, open.indexOf(password)).filter((box) => box.form === password.form && kindOf(box) === "other" && (box.type === "text" || box.type === "tel") && !NOT_SIGN_IN.test(wordsOf(box)));
      if (before.length === 1) return { asks: "username and password", username: before[0], password, why: "one usable password box, and the one text box before it in its form" };
      return { asks: "password", password, why: "one usable password box, and no usable username box with it" };
    }
    const username = oneUsername(beside);
    if (!username) return { asks: "unclear", why: `the page shows ${beside.length} usable username boxes beside its password box` };
    return { asks: "username and password", username, password, why: "one usable username box and one usable password box together" };
  }
  if (codes.length > 0) return { asks: "code", code: codes, why: `a code box (${called(codes[0]!, clean)})` };
  if (usernames.length > 0) {
    const username = oneUsername(usernames);
    if (!username) return { asks: "unclear", why: `the page shows ${usernames.length} usable username boxes and no password box` };
    return { asks: "username", username, why: "one usable username box, and no usable password box" };
  }
  const signIn = (box: Box) => kindOf(box) === "password" || kindOf(box) === "username";
  if (seen.boxes.some((box) => signIn(box) && box.shown && !box.inFrame && !box.inert && (box.disabled || !box.focusable))) return { asks: "busy", why: "its sign-in boxes are there but switched off" };
  return { asks: "nothing", why: seen.frames > 0 ? `no sign-in box a person could use in the page's own document (it holds ${seen.frames === 1 ? "a frame" : `${seen.frames} frames`}, where the bridge never reads or types)` : "no sign-in box a person could use" };
}

function asksPin(seen: Seen, pattern: RegExp, digits: number | null): Reading {
  const named = seen.dialogs.filter((dialog) => dialog.shown && dialog.label !== null && pattern.test(dialog.label));
  if (named.length === 0) return { asks: "nothing", why: "no shown dialog is named or headed like the one its PIN is for" };
  if (named.length > 1) return { asks: "unclear", why: "more than one dialog is named or headed like the one its PIN is for" };
  const inside = seen.boxes.filter((box) => box.dialogs.includes(named[0]!.backend) && !box.inFrame);
  const open = inside.filter(usable);
  if (open.length === 0) return { asks: "busy", why: inside.length > 0 ? "its dialog's boxes are there, but none a person could type into now" : "its dialog shows no box yet" };
  if (open.length === 1) return { asks: "code", code: open, why: "its dialog's one box" };
  if (open.every((box) => box.maxlength === 1) && (digits === null || open.length === digits)) return { asks: "code", code: open, why: `its dialog's row of ${open.length} one-digit boxes` };
  return { asks: "unclear", why: `its dialog's boxes are not one box or one a digit (${open.length} boxes)` };
}

/** A reading as one string: the same for as long as the page asks the same thing with the same boxes. */
export const readingKey = (reading: Reading): string => JSON.stringify([reading.asks, reading.username?.backend ?? null, reading.password?.backend ?? null, reading.code?.map((box) => box.backend) ?? null]);

/** The boxes a reading asks with. */
export const boxesOf = (reading: Reading): Box[] => [...(reading.username ? [reading.username] : []), ...(reading.password ? [reading.password] : []), ...(reading.code ?? [])];

/**
 * What the page showed, for a stop's record: each box a sign-in could be about, by what it is for, what it is called
 * and why it cannot be used when it cannot; how many other boxes; and how many frames. Facts and labels alone, never a
 * value, and no other box's label (a page behind a dialog may name its boxes after people).
 */
export function shows(seen: Seen, clean: Clean = asIs): string {
  const lines: string[] = [];
  let others = 0;
  for (const box of seen.boxes) {
    const kind = kindOf(box);
    if (kind === "other") {
      others++;
      continue;
    }
    const off = [!box.shown && "not shown", box.shown && !box.focusable && "takes no focus", box.disabled && "switched off", box.readonly && "read-only", box.inert && "inert", box.inFrame && "in a frame"].filter(Boolean);
    const dialog = seen.dialogs.find((one) => one.backend === box.dialogs[0])?.label;
    lines.push(`${usable(box) ? "usable" : "unusable"} ${kind} box ${called(box, clean)}${off.length > 0 ? ` (${off.join(", ")})` : ""}${dialog ? ` in the dialog ${JSON.stringify(clean(dialog).slice(0, 60))}` : ""}`);
  }
  if (others > 0) lines.push(`${others} other box${others === 1 ? "" : "es"}`);
  if (seen.frames > 0) lines.push(`${seen.frames} frame${seen.frames === 1 ? "" : "s"}`);
  return lines.join("; ") || "no boxes";
}
