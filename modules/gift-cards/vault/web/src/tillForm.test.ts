// The owner's ask for working barcodes: what a till's scanner reads off the drawing, at the size a
// phone shows it, is all 30 digits a Coles till wants. The number is made up in the shape Coles uses.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { code128, drawingSVG } from "bwip-js/generic";
import sharp from "sharp";
import { expect, it } from "vitest";
import { prepareZXingModule, readBarcodes } from "zxing-wasm/reader";
import merchants from "../../merchants.json" with { type: "json" };
import type { Merchant } from "./api.ts";
import { drawFromNumber } from "./barcodeChoice.ts";

const coles = (merchants as Merchant[]).find((row) => row.id === "coles")?.barcode;

it("scans back from a phone-width drawing to all 30 digits", async () => {
  const wasm = createRequire(import.meta.url).resolve("zxing-wasm/reader/zxing_reader.wasm");
  prepareZXingModule({ overrides: { wasmBinary: readFileSync(wasm).buffer as ArrayBuffer } });
  const drawn = drawFromNumber(coles, "62734000123456785")!;
  const svg = code128({ bcid: drawn.bcid, text: drawn.text, scale: 3, height: 18 }, drawingSVG());
  const { data, info } = await sharp(Buffer.from(svg), { density: 200 }).resize({ width: 338 * 3 })
    .extend({ left: 54, right: 54, top: 48, bottom: 48, background: "#fff" })
    .flatten({ background: "#fff" }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const [read] = await readBarcodes({ data: new Uint8ClampedArray(data), width: info.width, height: info.height, colorSpace: "srgb" } as ImageData);
  expect([read.format, read.isValid, read.text]).toEqual(["Code128", true, "980193539660062734000123456785"]);
});
