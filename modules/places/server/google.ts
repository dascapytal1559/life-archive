// Google's own id for a place, the one thing of Google's the archive keeps: its terms let the id be kept for good
// (the Maps Service Terms, A.3), and the id opens the exact place in Google Maps (wire.ts's mapsUrl). Its name,
// address and coordinates are never kept from Google. The id comes from his own data (his Timeline's visits carry it)
// or from a Google Maps address he pasted that holds it (`query_place_id=`, `place_id:`); the archive asks Google
// nothing.

/** What Google's ids for places look like: letters, digits, "_" and "-" ("ChIJ…"). */
const PLACE_ID = /^[A-Za-z0-9_-]{10,300}$/;

/** Google's id for a place given as itself or inside a Google Maps address; undefined when `given` is neither. */
export function googlePlaceIdOf(given: string): string | undefined {
  const text = given.trim();
  if (PLACE_ID.test(text)) return text;
  try {
    const url = new URL(text);
    if (url.protocol !== "https:" || !/(^|\.)google\.[a-z.]+$/.test(url.hostname) || !url.pathname.startsWith("/maps")) return undefined;
    const found = url.searchParams.get("query_place_id") ?? /place_id:([A-Za-z0-9_-]+)/.exec(decodeURIComponent(url.search + url.pathname))?.[1];
    return found !== undefined && found !== null && PLACE_ID.test(found) ? found : undefined;
  } catch {
    return undefined;
  }
}
