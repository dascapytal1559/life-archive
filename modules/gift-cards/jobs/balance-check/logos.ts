// Merchant logos for the vault's pages (README.md's "Logos"). The vault's container has no network, so each scheduled
// pass this Mac asks the vault which merchants still want a logo, finds each one's website by its name alone (the
// registry's site, else the official website Wikidata gives a business of exactly that name), fetches the site's
// home-screen icon or Google's copy of its icon, whichever is larger, and sends the vault a 128 px PNG made here.
// The vault's list carries no card, number or PIN, so none can leave with a lookup.

import sharp from "sharp";
import type { Vault, WantedLogo } from "./vault.ts";

export const LOGO_SIDE = 128;
/** Merchants looked up a pass: a pass runs every 15 minutes, and most find none wanted. */
export const LOGOS_A_PASS = 5;
const FETCH_MS = 15_000;
const MOST_BYTES = 2_000_000;
/** A picture smaller than this is a stand-in or a tab's dot, too coarse to read as a logo at 40 px. */
const SMALLEST_SIDE = 32;
// Formats decoded here. Not SVG: its renderer may follow links inside it, and an icon in it comes also as a PNG.
const PICTURES = new Set(["png", "jpeg", "webp", "gif"]);
const AGENT = "life-archive-gift-cards/1 (merchant logos)";

type Fetcher = typeof fetch;
/** What a lookup came to: a logo, none there to find, or no answer (the network), which is tried again next pass. */
export type Found = { readonly png: Buffer; readonly from: string } | "none" | "unreachable";

const plain = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, "");

async function get(fetcher: Fetcher, url: string): Promise<Response> {
  return fetcher(url, { headers: { "User-Agent": AGENT }, redirect: "follow", signal: AbortSignal.timeout(FETCH_MS) });
}

/** The host of the official website Wikidata gives a business named exactly `name`: one with an industry (P452), as a
 * city, a game or a show of the same name has none, an Australian one first, and its Australian site first. */
export async function officialSite(name: string, fetcher: Fetcher = fetch): Promise<string | null | "unreachable"> {
  const api = "https://www.wikidata.org/w/api.php?format=json&";
  try {
    const search = await get(fetcher, `${api}action=wbsearchentities&language=en&type=item&limit=7&search=${encodeURIComponent(name)}`);
    if (!search.ok) return "unreachable";
    const ids = ((await search.json()) as { search?: Array<{ id: string }> }).search?.map((one) => one.id) ?? [];
    if (ids.length === 0) return null;
    const read = await get(fetcher, `${api}action=wbgetentities&props=labels|aliases|claims&languages=en&ids=${ids.join("|")}`);
    if (!read.ok) return "unreachable";
    const { entities } = (await read.json()) as { entities: Record<string, Entity> };
    const named = ids.map((id) => entities[id]).filter((one): one is Entity => {
      if (!one) return false;
      const names = [one.labels?.en?.value, ...(one.aliases?.en ?? []).map((alias) => alias.value)];
      return names.some((known) => known !== undefined && plain(known) === plain(name)) && claims(one, "P452").length > 0;
    });
    const chosen = named.find((one) => claims(one, "P17").includes("Q408")) ?? named[0];
    const hosts = (chosen ? claims(chosen, "P856") : []).flatMap((site) => (URL.canParse(site) ? [new URL(site).hostname.replace(/^www\./, "")] : []));
    return hosts.find((host) => host.endsWith(".au")) ?? hosts[0] ?? null;
  } catch {
    return "unreachable";
  }
}

interface Entity {
  readonly labels?: { readonly en?: { readonly value: string } };
  readonly aliases?: { readonly en?: ReadonlyArray<{ readonly value: string }> };
  readonly claims?: Record<string, ReadonlyArray<{ readonly mainsnak?: { readonly datavalue?: { readonly value: unknown } } }>>;
}

/** A property's values: a URL's text, or an item's id. */
function claims(entity: Entity, property: string): string[] {
  return (entity.claims?.[property] ?? []).flatMap((one) => {
    const value = one.mainsnak?.datavalue?.value;
    if (typeof value === "string") return [value];
    if (value && typeof value === "object" && "id" in value) return [String((value as { id: unknown }).id)];
    return [];
  });
}

/** A fetched picture as a 128 px square PNG, the picture centred on a clear ground, with the side it came at. */
export async function shapeLogo(bytes: Buffer): Promise<{ readonly png: Buffer; readonly side: number } | null> {
  try {
    const picture = sharp(bytes, { limitInputPixels: 4096 * 4096 });
    const { format, width, height } = await picture.metadata();
    if (!format || !PICTURES.has(format) || !width || !height || Math.min(width, height) < SMALLEST_SIDE) return null;
    const png = await picture
      .resize(LOGO_SIDE, LOGO_SIDE, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .png({ compressionLevel: 9 })
      .toBuffer();
    return { png, side: Math.min(width, height) };
  } catch {
    return null;
  }
}

/** The larger of the site's own home-screen icon and Google's copy of its icon. */
export async function logoOf(site: string, fetcher: Fetcher = fetch): Promise<Found> {
  const places = [
    `https://${site}/apple-touch-icon.png`,
    `https://www.google.com/s2/favicons?domain=${encodeURIComponent(site)}&sz=256`,
  ];
  let best: { png: Buffer; side: number; from: string } | null = null;
  let answered = false;
  for (const place of places) {
    try {
      const answer = await get(fetcher, place);
      answered = true;
      // Google answers a site it has no icon for with 404 and a stand-in globe.
      if (!answer.ok || Number(answer.headers.get("content-length") ?? 0) > MOST_BYTES) continue;
      const bytes = Buffer.from(await answer.arrayBuffer());
      const shaped = bytes.length <= MOST_BYTES ? await shapeLogo(bytes) : null;
      if (shaped && (!best || shaped.side > best.side)) best = { ...shaped, from: new URL(place).hostname };
    } catch {
      // A site that refuses or times out leaves the other place to answer.
    }
  }
  if (best) return { png: best.png, from: best.from };
  return answered ? "none" : "unreachable";
}

/** One round: up to LOGOS_A_PASS wanted merchants looked up and the vault told of each. Gives a line for the log. */
export async function logoRound(vault: Vault, fetcher: Fetcher = fetch, most = LOGOS_A_PASS): Promise<string> {
  const wanted = await vault.wantedLogos();
  if (wanted.length === 0) return "logos: none wanted";
  const said: string[] = [];
  for (const one of wanted.slice(0, most)) said.push(`${one.name} ${await lookUp(vault, one, fetcher)}`);
  return `logos: ${said.join("; ")}${wanted.length > most ? `; ${wanted.length - most} more next pass` : ""}`;
}

async function lookUp(vault: Vault, one: WantedLogo, fetcher: Fetcher): Promise<string> {
  // A merchant the registry knows has no site there when its own could not be told apart: it keeps its initial.
  const site = one.site ?? (one.registered ? null : await officialSite(one.name, fetcher));
  if (site === "unreachable") return "waits: Wikidata did not answer";
  const found = site === null ? "none" : await logoOf(site, fetcher);
  if (found === "unreachable") return `waits: ${site} did not answer`;
  await vault.keepLogo(one.key, found === "none" ? {} : { png: found.png.toString("base64"), source: site as string });
  return found === "none" ? `has no logo to be found${site ? ` on ${site}` : ""}` : `kept from ${found.from}`;
}
