// A tag as the archive writes it, the one rule every tagged thing shares (a person's, in friend map, and an
// inspiration's alike), kept apart so a page can load it as well as the server. The server also checks what is left
// (normalizeTag in server/archive/textFields.ts). Nothing here runs anywhere in particular.

/**
 * A tag as the archive writes it: lower case, with any run of spaces a dash
 * ("Tokyo era" is "tokyo-era").
 */
export function writtenTag(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, "-");
}
