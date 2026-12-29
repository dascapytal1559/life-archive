/** One barcode read from one of a card's files, where it sits on the page it was read from. */
export type Found = {
  /** The file's name, as the card lists it. */
  file: string;
  /** zxing's name for the symbology, such as Code128 or QRCode. */
  format: string;
  text: string;
  /** zxing's reading of what the symbols carry: "Text" for plain characters, "GS1" for application identifiers. */
  contentType: string;
  /** The symbol's own check (a checksum or error correction) passed. */
  isValid: boolean;
  /** The barcode cut from its page with a margin around it, ready to show: a blob: or data: address. */
  image: string;
};

/** What the page shows for a card's barcode. */
export type Choice =
  | { kind: "drawn"; bcid: Drawable; label: string; text: string }
  | { kind: "cut"; found: Found[] }
  | { kind: "none" };

/** zxing's names for the symbologies bwip-js can draw again, each with bwip-js's encoder and the name people know. */
const DRAWN = {
  Code128: ["code128", "Code 128"],
  EAN13: ["ean13", "EAN-13"],
  EAN8: ["ean8", "EAN-8"],
  UPCA: ["upca", "UPC-A"],
  UPCE: ["upce", "UPC-E"],
  Code39: ["code39", "Code 39"],
  Code39Std: ["code39", "Code 39"],
  Code93: ["code93", "Code 93"],
  ITF: ["interleaved2of5", "ITF"],
  QRCode: ["qrcode", "QR code"],
  QRCodeModel2: ["qrcode", "QR code"],
  PDF417: ["pdf417", "PDF417"],
  DataMatrix: ["datamatrix", "Data Matrix"],
  Aztec: ["azteccode", "Aztec"],
  AztecCode: ["azteccode", "Aztec"],
} as const;
export type Drawable = (typeof DRAWN)[keyof typeof DRAWN][0];

/** A number as a till reads it: people write card numbers with spaces or dashes between groups, a barcode has none. */
const plain = (text: string) => text.replace(/[\s-]/g, "");

/**
 * The card's barcode, decided from what its own files hold. It is drawn here only when a file's barcode holds exactly
 * the card's number, as plain text in a symbology that can be drawn again: then the drawing, of that barcode's own
 * text, scans to what the file's does. Otherwise the file's own barcode is shown as cut from it, preferring those that
 * hold the number among several; with no barcode in any file, none.
 */
export function chooseBarcode(found: Found[], number: string): Choice {
  const wanted = plain(number);
  const read = found.filter((one) => one.isValid);
  if (wanted !== "") {
    for (const one of read) {
      const drawn = DRAWN[one.format as keyof typeof DRAWN];
      if (drawn && one.contentType === "Text" && plain(one.text) === wanted) {
        return { kind: "drawn", bcid: drawn[0], label: drawn[1], text: one.text };
      }
    }
  }
  const holding = wanted === "" ? [] : read.filter((one) => plain(one.text).includes(wanted));
  const shown = holding.length > 0 ? holding : read;
  return shown.length > 0 ? { kind: "cut", found: shown } : { kind: "none" };
}

/**
 * A merchant's rule for drawing its cards' barcode from the number alone (the registry's `barcode`), written only once
 * a real card of that merchant proved how its barcode is made.
 */
export type NumberRule = {
  draw: Drawable;
  /** How many digits the merchant's card number has. */
  digits: number;
  /** A card number of that length starting with these gets `front` put before it. */
  starts: string;
  front: string;
  /** A number saved with its front part already on it is drawn as saved when its card number starts with these. */
  wholeStarts: string;
  /** Who reads the barcode, named when a number cannot make one, such as "a Coles till". */
  till: string;
  reason: string;
};

export type FromNumber = {
  bcid: Drawable;
  label: string;
  /** What the barcode holds: the front part, then the card number. */
  text: string;
  front: string;
};

/**
 * The barcode a card with no file of its own gets from its merchant's rule. A till refuses anything but the front part
 * followed by the card number, so a number the rule cannot make that from gets none.
 */
export function drawFromNumber(rule: NumberRule | null | undefined, number: string): FromNumber | null {
  if (!rule) return null;
  const digits = plain(number);
  const label = Object.values(DRAWN).find(([bcid]) => bcid === rule.draw)?.[1];
  if (!label || !/^\d+$/.test(digits)) return null;
  const whole = rule.front.length + rule.digits;
  let text: string;
  if (digits.length === rule.digits && digits.startsWith(rule.starts)) text = rule.front + digits;
  else if (digits.length === whole && digits.slice(rule.front.length).startsWith(rule.wholeStarts)) text = digits;
  else return null;
  return { bcid: rule.draw, label, text, front: text.slice(0, rule.front.length) };
}
