// An inspiration's link, reduced to one canonical form per platform, so saves of the same thing from anywhere are
// one item (inspirations.ts): what the captain shared from his phone, what his Grok Bot agent sends, and later what
// a back-fill importer reads. Pure: nothing here fetches or reads a file.
//
//   Instagram  /p/<code>/, /reel/<code>/, /reels/<code>/, /tv/<code>/ (also under a user's path) -> /p/<code>/,
//              the form a reel when it was one
//   X          twitter.com, x.com, mobile. and the like, /<user>/status/<id> or /i/status/<id> -> x.com/i/status/<id>
//   YouTube    youtu.be/<id>, /watch?v=<id>, /shorts/<id>, /embed/<id>, /live/<id>, m. and music. -> /watch?v=<id>,
//              the form a short when it was one
//   any other  the scheme and host lowercase, no fragment, no tracking parameters (utm_*, fbclid, igsh, si, ...),
//              no trailing slash; the platform named from the host when it is one of a few, else "web"

import { isIP } from "node:net";
import { InvalidInputError } from "life-archive/sdk/server.ts";

/** What a shared thing is, as far as its link (or file) says. */
export const INSPIRATION_FORMS = ["post", "reel", "video", "short", "tweet", "article", "image", "other"] as const;
export type InspirationForm = (typeof INSPIRATION_FORMS)[number];

/** A link as the archive keeps it: canonical (the item's key), its platform and form, and the platform's own id when it has one. */
export interface CanonicalLink {
  link: string;
  platform: string;
  form: InspirationForm;
  /** The post's code, the status's id or the video's id; null for any other link. */
  nativeId: string | null;
}

/** Query parameters that only say where a link was shared from, dropped everywhere. */
const TRACKING = /^(utm_.*|fbclid|gclid|dclid|msclkid|mc_cid|mc_eid|igsh|igshid|si|ref_src|ref_url|_hsenc|_hsmi|mkt_tok|spm|share_id)$/i;

/** Hosts named for their platform when the link is none of the three above. */
const HOSTS: Array<[RegExp, string]> = [
  [/(^|\.)tiktok\.com$/, "tiktok"],
  [/(^|\.)pinterest\.[a-z.]+$|(^|\.)pin\.it$/, "pinterest"],
  [/(^|\.)reddit\.com$|(^|\.)redd\.it$/, "reddit"],
  [/(^|\.)vimeo\.com$/, "vimeo"],
  [/(^|\.)threads\.net$|(^|\.)threads\.com$/, "threads"],
  [/(^|\.)facebook\.com$|(^|\.)fb\.watch$/, "facebook"],
  [/(^|\.)spotify\.com$/, "spotify"],
  [/(^|\.)soundcloud\.com$/, "soundcloud"],
  [/(^|\.)behance\.net$/, "behance"],
  [/(^|\.)dribbble\.com$/, "dribbble"],
];

/** Whether `text` reads as a web link (http or https, or a bare host such as youtu.be/... or www.example.com/...). */
export function looksLikeLink(text: string): boolean {
  return /^https?:\/\//i.test(text.trim()) || /^(www\.)?[a-z0-9-]+(\.[a-z0-9-]+)+\/\S*$/i.test(text.trim());
}

/** The canonical form of `raw` (see the top); throws InvalidInputError for anything that is not a web link. */
export function canonicalLink(raw: string): CanonicalLink {
  const text = raw.trim();
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    throw new InvalidInputError(`"${raw}" is not a link`);
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new InvalidInputError(`"${raw}" is not a web link`);
  if (!url.hostname.includes(".")) throw new InvalidInputError(`"${raw}" is not a web link`);
  const host = url.hostname.toLowerCase().replace(/^(www|m|mobile|music)\./, "");
  const parts = url.pathname.split("/").filter(Boolean);

  if (host === "instagram.com" || host === "instagr.am") {
    const at = parts.findIndex((part) => ["p", "reel", "reels", "tv"].includes(part));
    const code = at >= 0 ? parts[at + 1] : undefined;
    if (code && /^[\w-]+$/.test(code)) {
      const form: InspirationForm = parts[at] === "p" ? "post" : parts[at] === "tv" ? "video" : "reel";
      return { link: `https://www.instagram.com/p/${code}/`, platform: "instagram", form, nativeId: code };
    }
    return { link: cleaned(url, "www.instagram.com"), platform: "instagram", form: "other", nativeId: null };
  }

  if (host === "x.com" || host === "twitter.com" || host === "fxtwitter.com" || host === "vxtwitter.com" || host === "fixupx.com") {
    const at = parts.findIndex((part) => part === "status" || part === "statuses");
    const id = at >= 0 ? parts[at + 1] : undefined;
    if (id && /^\d{1,25}$/.test(id)) return { link: `https://x.com/i/status/${id}`, platform: "x", form: "tweet", nativeId: id };
    return { link: cleaned(url, "x.com"), platform: "x", form: "other", nativeId: null };
  }

  if (host === "youtube.com" || host === "youtu.be" || host === "youtube-nocookie.com") {
    const id = host === "youtu.be"
      ? parts[0]
      : parts[0] === "watch"
        ? url.searchParams.get("v") ?? undefined
        : ["shorts", "embed", "live", "v"].includes(parts[0] ?? "")
          ? parts[1]
          : undefined;
    if (id && /^[\w-]{6,20}$/.test(id)) {
      return { link: `https://www.youtube.com/watch?v=${id}`, platform: "youtube", form: parts[0] === "shorts" ? "short" : "video", nativeId: id };
    }
    return { link: cleaned(url, "www.youtube.com"), platform: "youtube", form: "other", nativeId: null };
  }

  const platform = HOSTS.find(([pattern]) => pattern.test(host))?.[1] ?? "web";
  return { link: cleaned(url, url.hostname.toLowerCase()), platform, form: platform === "web" ? "article" : "post", nativeId: null };
}

/** `url` on `host` over https, with no fragment, no tracking parameters and no trailing slash. */
function cleaned(url: URL, host: string): string {
  const params = [...url.searchParams].filter(([key]) => !TRACKING.test(key));
  const query = params.length > 0 ? `?${new URLSearchParams(params).toString()}` : "";
  const path = url.pathname.replace(/\/+$/, "");
  return `https://${host}${url.port ? `:${url.port}` : ""}${path}${query}`;
}

/** The form of a kept file with no link, from its name: an image, a video, or something else. */
export function fileForm(fileName: string): InspirationForm {
  if (/\.(jpe?g|png|gif|webp|heic|heif|avif|bmp|tiff?)$/i.test(fileName)) return "image";
  if (/\.(mp4|mov|m4v|webm|mkv|avi)$/i.test(fileName)) return "video";
  return "other";
}

/** A link as the agents' call log keeps it: its canonical form, or a word when it is not a link. */
export function loggedLink(link: string): string {
  try {
    return canonicalLink(link).link;
  } catch {
    return "not a link";
  }
}

/** Host suffixes that name this Mac, the local network or the tailnet, never fetched. */
const PRIVATE_HOST_SUFFIXES = [".localhost", ".local", ".internal", ".ts.net", ".home.arpa", ".lan", ".home", ".localdomain"] as const;

/** Whether a link may be fetched: http or https, with no userinfo, to a public host by name (never this Mac, a private network or an IP address). */
export function mayFetch(link: string): boolean {
  let url: URL;
  try {
    url = new URL(link);
  } catch {
    return false;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return false;
  if (url.username || url.password) return false;
  // Strip trailing DNS root dots so `localhost.` or `mac.local.` cannot slip past suffix checks.
  const host = url.hostname.toLowerCase().replace(/\.+$/, "");
  if (!host || host === "localhost" || PRIVATE_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix))) return false;
  // An address alone (IPv4 or IPv6) is never fetched: the archive fetches sites by name.
  if (host.startsWith("[") || /^\d+(\.\d+){3}$/.test(host) || isIP(host) !== 0) return false;
  return host.includes(".");
}

/** Whether four IPv4 octets fall in a loopback, private, CGNAT/Tailscale, link-local, multicast or reserved range (matching server/siteHost/remote/firewall.sh). */
function isPrivateIpv4(a: number, b: number): boolean {
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    a >= 224
  );
}

/** Parses an IPv6 address into eight 16-bit groups (supporting `::` and trailing dotted IPv4), or null. */
function ipv6Groups(ip: string): number[] | null {
  const lowered = ip.toLowerCase();
  const [headText, tailText, extra] = lowered.split("::");
  if (extra !== undefined) return null;
  const parsePart = (part: string): number[] | null => {
    if (!part) return [];
    const pieces = part.split(":");
    const out: number[] = [];
    for (let i = 0; i < pieces.length; i++) {
      const piece = pieces[i]!;
      if (piece.includes(".")) {
        if (i !== pieces.length - 1 || isIP(piece) !== 4) return null;
        const [a, b, c, d] = piece.split(".").map(Number);
        out.push((a! << 8) | b!, (c! << 8) | d!);
      } else {
        if (!/^[0-9a-f]{1,4}$/.test(piece)) return null;
        out.push(parseInt(piece, 16));
      }
    }
    return out;
  };
  const head = parsePart(headText ?? "");
  const tail = tailText === undefined ? [] : parsePart(tailText);
  if (!head || !tail) return null;
  if (tailText === undefined) return head.length === 8 ? head : null;
  const missing = 8 - head.length - tail.length;
  if (missing < 1) return null;
  return [...head, ...Array<number>(missing).fill(0), ...tail];
}

/** Whether a resolved IP address (IPv4 or IPv6) points at this Mac, a private network, link-local, CGNAT/Tailscale, multicast or reserved space. Fails closed on unrecognised input. */
export function isPrivateAddress(raw: string): boolean {
  const ip = raw.trim().replace(/^\[|\]$/g, "").replace(/%.*$/, "");
  const kind = isIP(ip);
  if (kind === 4) {
    const [a, b] = ip.split(".").map(Number);
    return isPrivateIpv4(a!, b!);
  }
  if (kind === 6) {
    const g = ipv6Groups(ip);
    if (!g) return true;
    const allZero = (end: number) => g.slice(0, end).every((x) => x === 0);
    if (allZero(8)) return true; // ::
    if (allZero(7) && g[7] === 1) return true; // ::1
    if (allZero(5) && g[5] === 0xffff) return isPrivateIpv4(g[6]! >> 8, g[6]! & 0xff); // ::ffff:0:0/96
    if (g[0] === 0x0064 && g[1] === 0xff9b && g[2] === 0 && g[3] === 0 && g[4] === 0 && g[5] === 0) return isPrivateIpv4(g[6]! >> 8, g[6]! & 0xff); // 64:ff9b::/96
    if ((g[0]! & 0xfe00) === 0xfc00) return true; // fc00::/7 (ULA, includes Tailscale)
    if ((g[0]! & 0xffc0) === 0xfe80) return true; // fe80::/10 (link-local)
    if ((g[0]! & 0xff00) === 0xff00) return true; // ff00::/8 (multicast)
    return false;
  }
  return true;
}

/** Refuses a link that `mayFetch` does not admit, with why. */
export function assertMayFetch(link: string): void {
  if (!mayFetch(link)) throw new InvalidInputError(`${link} is not a link the archive fetches: only public http and https links by host name are allowed, never this computer or a private network`);
}

/** Parses and validates a raw user-supplied link for fetching: must be http or https, public (mayFetch), and canonicalised. */
export function fetchableLink(raw: string): CanonicalLink {
  const text = raw.trim();
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    throw new InvalidInputError(`"${raw}" is not an http or https link`);
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new InvalidInputError(`"${raw}" is not an http or https link`);
  assertMayFetch(url.toString());
  const canonical = canonicalLink(url.toString());
  assertMayFetch(canonical.link);
  return canonical;
}
