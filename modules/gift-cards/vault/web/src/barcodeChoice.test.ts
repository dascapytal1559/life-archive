// The owner's ask: draw a card's barcode only when certain of its symbology and contents, proven by the barcode in the
// card's own file; otherwise show the file's own barcode. The readings are zxing's, in the shape it gave for made-up
// vouchers like the real ones (a 30-digit Code 128 eGift PDF, a voucher whose barcode adds the PIN, a GS1 label).

import { expect, it } from "vitest";
import merchants from "../../merchants.json" with { type: "json" };
import type { Merchant } from "./api.ts";
import { chooseBarcode, drawFromNumber, type Found } from "./barcodeChoice.ts";

const reading = (file: string, format: string, text: string, contentType = "Text"): Found =>
  ({ file, format, text, contentType, isValid: true, image: `data:image/png;base64,${file}` });

it("draws a file's barcode again when it holds exactly the card's number, in the file's own symbology", () => {
  const found = [reading("voucher.pdf", "QRCode", "https://stationers.example/terms"),
    reading("voucher.pdf", "Code128", "628000123456789012345678901234")];
  expect(chooseBarcode(found, "6280 0012 3456 7890 1234 5678 9012 34")).toEqual(
    { kind: "drawn", bcid: "code128", label: "Code 128", text: "628000123456789012345678901234" });
});

it("shows the file's own barcode, not a drawing, when it holds more than the number", () => {
  const withPin = reading("books.pdf", "Code128", "50214400123456789917");
  const terms = reading("books.pdf", "QRCode", "https://books.example/terms");
  expect(chooseBarcode([terms, withPin], "5021 4400 1234 5678")).toEqual({ kind: "cut", found: [withPin] });
});

it("shows the file's own barcode when the number comes as GS1 data, which a plain drawing would not carry", () => {
  const gs1 = reading("label.png", "Code128", "9312345678907", "GS1");
  expect(chooseBarcode([gs1], "9312345678907")).toEqual({ kind: "cut", found: [gs1] });
});

it("draws nothing when no file has a barcode", () => {
  expect(chooseBarcode([], "6006 4912 3456 4821")).toEqual({ kind: "none" });
});

// The owner's ask for working barcodes, after a Coles till refused the 17-digit one as an invalid gift card: a Coles
// card with no file gets the 30 digits Coles prints under its own barcode, a fixed front part then the card number, by the registry's rule for Coles and Coles Group & Myer. The numbers are made up in the shapes Coles
// uses, and the front part is the one real Coles cards print, typed here so a slip in the registry's copy fails.
const registry = merchants as Merchant[];
const rule = (id: string) => registry.find((row) => row.id === id)?.barcode;
const FRONT = "9801935396600";

it("draws a Coles card's 17-digit number behind the front part, by the rule of either Coles merchant", () => {
  for (const id of ["coles", "coles-group-myer"]) {
    expect(drawFromNumber(rule(id), "6273 4000 1234 5678 5"), id).toEqual(
      { bcid: "code128", label: "Code 128", text: `${FRONT}62734000123456785`, front: FRONT });
  }
});

it("draws all 30 digits of a number saved whole, keeping the front part it came with", () => {
  for (const front of [FRONT, "6273350012345"]) {
    const number = `${front} 6273 3500 1234 5678 9`;
    expect(drawFromNumber(rule("coles-group-myer"), number), front).toEqual(
      expect.objectContaining({ text: `${front}62733500123456789`, front }));
  }
});

it("draws nothing for a Coles number of another shape", () => {
  // A 17-digit number starting 627335 is a Coles shape whose front part is not known.
  for (const number of ["6006 4912 3456 4821", "50214400123456789", "123450006789050214400123456789", "62733500123456789",
    "627340001234567890", "6273400012345678X"]) {
    expect(drawFromNumber(rule("coles"), number), number).toBeNull();
  }
});

it("draws nothing from the number for a merchant with no rule", () => {
  expect(rule("officeworks")).toBeUndefined();
  expect(drawFromNumber(rule("officeworks"), "62734000123456789")).toBeNull();
});
