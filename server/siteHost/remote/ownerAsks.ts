// What a page asks that only its owner can give, when it shows no box a sign-in could answer (docs/site-host.md's
// "Signing in"): a tap in the site's own app, a puzzle, "was this you?", or a code whose box is in a frame (a
// page's own code box is read as a box, asks.ts). By its boxes alone such a page asks nothing more, and so would read as
// signed in.
//
// It reads a page's words, and the frames it shows, so it is asked only of a page the owner named as a sign-in's
// (signIn.ts's `alerts: "page"`) or one a round stopped at, and only a short page is read: a signed-in home page, long
// with other people's words, never is.
//
// Pure, with no import, as it runs inside the site host's container (session.ts) and on the archive's machine alike.

/**
 * What only the owner can give: `sign-in`, their own way in, where a job stops at a log-in page; `code`, typed; `app`, a tap in the site's own app, which needs nothing on the page;
 * `puzzle`, solved on the page; `check`, a question about whether it is them; `other`, whatever else a round stopped at.
 */
export type OwnersAsk = "sign-in" | "code" | "app" | "puzzle" | "check" | "other";

/** A page as this reads it: its words as a person sees them, and the addresses of the frames it shows. */
export interface PageWords {
  readonly text: string;
  readonly frames: readonly string[];
}

/** The most words, in characters, of a page that is a question and nothing else. */
export const SHORT_PAGE = 1500;

/** A frame that is a puzzle: reCAPTCHA's box when it shows one and its pictures, hCaptcha's, Arkose's, Cloudflare's. */
const PUZZLE_FRAME = /recaptcha\/(?:api2|enterprise)\/(?:bframe|anchor(?!.*[?&]size=invisible))|hcaptcha\.com\/.*(?:challenge|checkbox)|arkoselabs\.com|funcaptcha\.com|challenges\.cloudflare\.com/i;
const PUZZLE = /solve (?:this|the|a) puzzle|select all (?:the )?(?:images|pictures|squares)|(?:i['’]?m|you are|you['’]re) not a robot|(?:confirm|prove|verify)(?: that)? you(?:['’]?re| are) (?:a )?human|complete the (?:puzzle|captcha|security check)|characters you see/i;
const CODE = /(?:enter|type|input)\b[^.!?]{0,60}\bcode\b|(?:sent|texted|emailed)\b[^.!?]{0,60}\bcode\b|\bcode (?:we|was|has been) (?:just )?(?:sent|texted|emailed)/i;
const APP = /(?:approve|confirm|accept|allow|respond to|tap yes)\b[^.!?]{0,80}\b(?:in|on|from|using|with|open)\b[^.!?]{0,40}\b(?:app|phone|device|tablet)\b|check your (?:notifications|phone|other devices?)|sent (?:a|you a) (?:sign-?in |login )?(?:notification|request|prompt)\b|waiting for (?:your )?approval/i;
const CHECK = /(?:was|is) (?:this|it|that) (?:really )?you\b|(?:confirm|verify)(?: that)? (?:it['’]?s|this is|it is) (?:really )?you\b|(?:confirm|verify) your identity|unusual (?:sign-?in|login|log-?in|activity)|suspicious (?:sign-?in|login|log-?in|activity)/i;

/** What `page` asks of its owner; null when it reads as asking nothing of them. */
export function ownersAsk(page: PageWords): Exclude<OwnersAsk, "sign-in" | "other"> | null {
  if (page.frames.some((frame) => PUZZLE_FRAME.test(frame))) return "puzzle";
  const text = page.text.replace(/\s+/g, " ").trim();
  if (text.length > SHORT_PAGE) return null;
  if (PUZZLE.test(text)) return "puzzle";
  // Before a tap: a page that takes either has to be shown for the code.
  if (CODE.test(text)) return "code";
  if (APP.test(text)) return "app";
  return CHECK.test(text) ? "check" : null;
}
