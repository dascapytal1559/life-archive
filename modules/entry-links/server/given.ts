// A link as an agent hands it over (entry_links_attach's `links`): the web address, his words for it (its caption, kept
// as he gave them, only the whitespace around them taken off) and the page's own title when the agent already knows it
// (from the page he shared or its preview in his chat; the archive never fetches a page for it). Words left out keep
// those a link already has; words given empty take them off. What cannot be kept is refused, naming it: an address that
// is not a web page's (http or https; never javascript:, data:, file: or a mail address), one with whitespace or a
// control character inside it (two addresses run together), one that carries a name and password of its own or names
// a sign-in key for a value in a path segment's parameters, its query or its fragment (isSignInKey; a bare anchor such as
// `#session` carries none), one longer than a browser's address bar would keep, and words
// longer than they may be or holding a control character.

/** The most characters an address may have: what every browser keeps whole. */
export const MOST_URL_CHARACTERS = 2048;

/** The most characters his words for a link may have (the bound its migration writes), as a photo's caption. */
export const MOST_CAPTION_CHARACTERS = 2000;

/** The most characters a page's title may have (the bound its migration writes). */
export const MOST_TITLE_CHARACTERS = 500;

/** The most links one call attaches. */
export const MOST_LINKS = 20;

/**
 * The names of an address's parts whose value is a sign-in secret (a meeting's password, a signed address's signature,
 * a sign-in's token, an API's key), in a path segment's `;name=` parameters, its query's or its fragment's `name=`, each
 * as signInWords writes its words: an address naming one for a value is never kept.
 */
export const SIGN_IN_KEYS: ReadonlySet<string> = new Set(["pwd", "pw", "pass", "passcode", "auth", "authorization", "authcode", "jwt", "sig", "sid", "session", "otp", "credential", "credentials", "ticket", "hmac", "xamzcredential"]);

/**
 * How a part's name ends when it carries a sign-in secret (`access_token`, `client_secret`, `X-Amz-Signature`,
 * `x-api-key`, Dropbox's `rlkey`, `jsessionid`, PHP's `PHPSESSID`): never kept either.
 */
export const SIGN_IN_ENDINGS: readonly string[] = ["token", "secret", "password", "passwd", "signature", "key", "sessionid", "sessid"];

/** The words of a part's name as they are matched against the sign-in keys: each bracketed part apart (`auth[token]`), lower-cased, with no `-` or `_`. */
const signInWords = (name: string): string[] =>
  name.split(/[[\]]/).map((word) => word.toLowerCase().replace(/[-_]/g, "")).filter((word) => word !== "");

/** Whether an address's part named `name` carries a sign-in secret (SIGN_IN_KEYS, SIGN_IN_ENDINGS), any word of it. */
export function isSignInKey(name: string): boolean {
  return signInWords(name).some((word) => SIGN_IN_KEYS.has(word) || SIGN_IN_ENDINGS.some((ending) => word.endsWith(ending)));
}

/** A link as an agent gave it. */
export interface Given {
  readonly url: string;
  readonly caption?: string | undefined;
  readonly title?: string | undefined;
}

/** A link as it is kept: its address as a browser writes it, his words and the page's title, each null for none and undefined when left out. */
export interface Handed {
  readonly url: string;
  readonly caption: string | null | undefined;
  readonly title: string | null | undefined;
}

const CONTROL_IN_WORDS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/u;

/** Words as they are kept: only the whitespace around them taken off; undefined when left out, null when given empty; a reason when they cannot be kept. */
function wordsOf(words: string | undefined, most: number, what: string): { words: string | null | undefined } | { refused: string } {
  if (words === undefined) return { words: undefined };
  const kept = words.trim();
  if (kept === "") return { words: null };
  if (CONTROL_IN_WORDS.test(kept)) return { refused: `${what} holds a control character; give his words as plain text` };
  const characters = [...kept].length;
  return characters > most ? { refused: `${what} is ${characters} characters long; it may be at most ${most}` } : { words: kept };
}

/** The names of the parts of a query or fragment that carry a value (`a=1&b=2`, or a route's `/x?a=1`), as written; never a bare anchor (`#session`). */
function partNames(text: string): string[] {
  return text.split(/[?&;]/).filter((part) => part.includes("=")).map((part) => {
    const name = part.split("=")[0]!;
    try {
      return decodeURIComponent(name);
    } catch {
      return name;
    }
  });
}

/** The names of the parameters of each segment of a path (`/cart.do;jsessionid=a;v=2`), as written; never a segment's own name. */
const pathParameterNames = (path: string): string[] => path.split("/").flatMap((segment) => (segment.includes(";") ? partNames(segment.slice(segment.indexOf(";") + 1)) : []));

/** An address as it is kept: a web page's, written as a browser writes it; a reason when it is not one that can be. */
export function urlOf(given: string): { url: string } | { refused: string } {
  const text = given.trim();
  if (/[\s\u0000-\u001F\u007F]/u.test(text)) return { refused: `${JSON.stringify(text.slice(0, 80))} holds whitespace or a control character; give one address, whole, with any space in it written %20` };
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return { refused: `${JSON.stringify(text.slice(0, 80))} is not a web address; give it whole, with its https://` };
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return { refused: `${JSON.stringify(text.slice(0, 80))} is not a web page's address (http or https)` };
  if (url.hostname === "") return { refused: `${JSON.stringify(text.slice(0, 80))} names no site` };
  if (url.username !== "" || url.password !== "") return { refused: "an address carrying a name and password of its own is never kept; give the page's address without them" };
  const key = [...pathParameterNames(url.pathname), ...partNames(url.search.slice(1)), ...partNames(url.hash.slice(1))].find(isSignInKey);
  if (key !== undefined) return { refused: `the address names a sign-in key (${JSON.stringify(key)}) in its path, query or fragment, and a secret is never kept; drop that part and give the page's address without it` };
  const href = url.href;
  return href.length > MOST_URL_CHARACTERS ? { refused: `the address is ${href.length} characters long; it may be at most ${MOST_URL_CHARACTERS}` } : { url: href };
}

/** The links of a call as they are kept, all or none: each given as it is kept, or the first reason one cannot be, naming it by its place. */
export function linksOf(given: readonly Given[]): { links: Handed[] } | { refused: string } {
  if (given.length > MOST_LINKS) return { refused: `${given.length} links in one call; at most ${MOST_LINKS}` };
  const links: Handed[] = [];
  for (const [i, one] of given.entries()) {
    const which = `link ${i + 1}`;
    const url = urlOf(one.url);
    if ("refused" in url) return { refused: `${which}: ${url.refused}` };
    const caption = wordsOf(one.caption, MOST_CAPTION_CHARACTERS, "its caption");
    if ("refused" in caption) return { refused: `${which}: ${caption.refused}` };
    const title = wordsOf(one.title, MOST_TITLE_CHARACTERS, "its title");
    if ("refused" in title) return { refused: `${which}: ${title.refused}` };
    links.push({ url: url.url, caption: caption.words, title: title.words });
  }
  const twice = links.findIndex((link, i) => links.findIndex((other) => other.url === link.url) !== i);
  if (twice !== -1) return { refused: `link ${twice + 1} is the same address as one before it; give each once` };
  return { links };
}
