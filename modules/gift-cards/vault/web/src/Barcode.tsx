import { azteccode, code128, code39, code93, datamatrix, drawingSVG, ean13, ean8, interleaved2of5, pdf417, qrcode, upca, upce } from "bwip-js/generic";
import { useMemo } from "react";
import type { Drawable } from "./barcodeChoice.ts";

const ENCODERS = { code128, code39, code93, ean13, ean8, upca, upce, interleaved2of5, qrcode, pdf417, datamatrix, azteccode };
const BARS: Drawable[] = ["code128", "code39", "code93", "ean13", "ean8", "upca", "upce", "interleaved2of5"];

/** The code as bars or squares, drawn here: nothing about it leaves the page. Always dark on white, which is what a
 * scanner reads, whatever the page's look. */
export function Barcode({ bcid, text, label }: { bcid: Drawable; text: string; label: string }) {
  const bars = BARS.includes(bcid);
  const svg = useMemo(() => {
    try {
      return ENCODERS[bcid]({ bcid, text, scale: 3, ...(bars ? { height: 18 } : {}) }, drawingSVG());
    } catch {
      return null;
    }
  }, [bcid, text, bars]);
  if (svg === null) return null;
  return (
    <div className={`barcode__drawing ${bars ? "" : "barcode__drawing--square"}`} role="img" aria-label={`${label} barcode of the card number`}
      dangerouslySetInnerHTML={{ __html: svg }} />
  );
}
