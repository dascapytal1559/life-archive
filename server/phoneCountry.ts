// The process's phone country: the country calling code a local number (0 and nine digits) is read in, such as "61",
// from the archive's settings (settings.ts's phoneCountry); null when they name none, and a local number is left as
// written. Like the clock (src/time.ts's setClock), it is set once as each entry point starts (onSettings.ts), and read
// by whoever normalises a phone number (friend map's names.ts, normalizeHandle).

let current: string | null = null;

/** The country calling code local numbers are read in ("61"), or null to leave them as written. */
export function phoneCountry(): string | null {
  return current;
}

/** Sets it: onSettings.ts, from the settings, and a test that reads a number in another country. */
export function setPhoneCountry(code: string | null): void {
  current = code;
}
