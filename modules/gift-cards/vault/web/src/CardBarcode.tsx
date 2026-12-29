import { useEffect, useState } from "react";
import { api, type CardDetail, type Merchant } from "./api.ts";
import { Barcode } from "./Barcode.tsx";
import { chooseBarcode, drawFromNumber, type Found, type NumberRule } from "./barcodeChoice.ts";
import { fileBarcodes, readable } from "./fileBarcodes.ts";

export type Reading = { state: "reading" } | { state: "read"; found: Found[]; problem: string };

/** The barcodes in a card's pictures and PDFs, read as its page opens. */
export function useFileBarcodes(card: CardDetail): Reading {
  const files = card.has_card_number ? card.attachments.filter(readable) : [];
  const key = files.map((file) => file.sha256).join(" ");
  const [reading, setReading] = useState<Reading>({ state: "reading" });
  useEffect(() => {
    let current = true;
    setReading({ state: "reading" });
    Promise.allSettled(files.map((file) => fileBarcodes(file, api.fileUrl(file.sha256)))).then((results) => {
      if (!current) return;
      const found = results.flatMap((result) => (result.status === "fulfilled" ? result.value : []));
      const failed = files.filter((_, index) => results[index].status === "rejected").map((file) => file.name);
      setReading({ state: "read", found, problem: failed.length ? `${failed.join(", ")} could not be read.` : "" });
    });
    return () => {
      current = false;
    };
    // The files are named by their contents, so the same key is the same files.
  }, [key]);
  return reading;
}

/** The card's barcode: drawn when a file proves what it holds, else cut from the file, else a line why not.
 * A card with no file gets one drawn from its number only by its merchant's rule. */
export function CardBarcode({ card, merchant, number, reading }: {
  card: CardDetail; merchant: Merchant | undefined; number: string; reading: Reading;
}) {
  const files = card.attachments.filter(readable);
  if (files.length === 0) {
    const ruled = drawFromNumber(merchant?.barcode, number);
    if (ruled === null) {
      return <p className="note">{merchant?.barcode ? unbuildable(merchant.barcode, number)
        : "No barcode: the vault shows one only from a picture or PDF of the card, and this card has none."}</p>;
    }
    return (
      <figure className="barcode">
        <Barcode bcid={ruled.bcid} text={ruled.text} label={ruled.label} />
        {/* Staff can type these in when the bars do not scan. */}
        <p className="barcode__digits mono"><span>{ruled.front}</span> <span>{inFours(ruled.text.slice(ruled.front.length))}</span></p>
      </figure>
    );
  }
  if (reading.state === "reading") return <p className="note">Reading the barcode in {names(files)}…</p>;
  const choice = chooseBarcode(reading.found, number);
  const problem = reading.problem && <p className="note">{reading.problem}</p>;
  if (choice.kind === "drawn") {
    return (
      <>
        <figure className="barcode">
          <Barcode bcid={choice.bcid} text={choice.text} label={choice.label} />
        </figure>
        {problem}
      </>
    );
  }
  if (choice.kind === "cut") {
    return (
      <>
        {choice.found.map((one, index) => (
          <figure className={`barcode ${one.format.startsWith("QR") || one.format === "DataMatrix" || one.format.startsWith("Aztec") ? "barcode--square" : ""}`}
            key={index}>
            <img src={one.image} alt={`The barcode as it is in ${one.file}`} />
          </figure>
        ))}
        {problem}
      </>
    );
  }
  return <p className="note">{reading.problem || `No barcode was found in ${names(files)}.`}</p>;
}

/** As the card prints its number, after the front part printed whole. */
const inFours = (digits: string) => digits.match(/.{1,4}/g)?.join(" ");

function unbuildable(rule: NumberRule, number: string) {
  const whole = rule.front.length + rule.digits;
  const has = number.replace(/[\s-]/g, "").length === rule.digits ? `the vault has only the ${rule.digits}-digit number`
    : "the number the vault has does not give them";
  return `No barcode: ${rule.till} needs the ${whole} digits printed under the card's own barcode, and ${has}. `
    + `Add the card's PDF or a picture, or save all ${whole} digits as its number.`;
}

const names = (files: { name: string }[]) => files.map((file) => file.name).join(", ");
