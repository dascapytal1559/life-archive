import { useEffect, useRef, useState } from "react";
import { api, type CardDetail, type Merchant, type Secrets } from "./api.ts";
import { CardBarcode, useFileBarcodes } from "./CardBarcode.tsx";

/** The card's secrets, shown as its page opens. The vault logs each asking, so they are asked for once, and again only
 * when the card has changed, as its PIN may have: looking at an open page again adds nothing to the trail. */
export function CodePanel({ card, merchant }: { card: CardDetail; merchant: Merchant | undefined }) {
  const [secrets, setSecrets] = useState<Secrets | null>(null);
  const [said, setSaid] = useState("");
  const reading = useFileBarcodes(card);
  const asked = useRef<number | null>(null);
  const empty = !card.has_card_number && !card.has_pin && !card.has_claim_url;

  useEffect(() => {
    if (empty || asked.current === card.version) return;
    asked.current = card.version;
    api.reveal(card.id, "reveal").then(
      (given) => {
        setSecrets(given);
        setSaid("");
      },
      (problem: Error) => {
        // Asked again when the page is next looked at, which reads the card afresh.
        asked.current = null;
        setSaid(problem.message);
      },
    );
  }, [card]);

  if (empty) return null;

  async function copy(field: "card_number" | "pin", name: string) {
    setSaid("");
    // Safari takes a copy only inside the tap itself, so the clipboard is handed the answer before it arrives.
    const answer = secrets ? Promise.resolve(secrets) : api.reveal(card.id, "copy");
    const text = answer.then((given) => new Blob([given[field] ?? ""], { type: "text/plain" }));
    // A clipboard that refuses outright never reads it, and a failed answer is reported below.
    text.catch(() => {});
    try {
      await navigator.clipboard.write([new ClipboardItem({ "text/plain": text })]);
    } catch {
      // Either the vault gave no answer, or a frame was refused the clipboard: then show it, to copy by hand.
      try {
        setSecrets(await answer);
        setSaid("Copying was not allowed here. Select it and copy.");
      } catch (problem) {
        setSaid((problem as Error).message);
      }
      return;
    }
    setSaid(`${name} copied.`);
    // A copy from codes already on screen is logged here; otherwise the asking above logged it.
    if (secrets) {
      api.reveal(card.id, "copy").catch((problem: Error) => setSaid(`${name} copied, but not logged: ${problem.message}`));
    }
  }

  return (
    <section className="panel">
      <h2>Code</h2>
      {secrets?.card_number && <CardBarcode card={card} merchant={merchant} number={secrets.card_number} reading={reading} />}
      <dl className="secrets">
        {card.has_card_number && (
          <><dt>Number</dt><dd className="mono">{secrets ? secrets.card_number : `•••• ${card.card_last4 ?? ""}`}</dd></>
        )}
        {card.has_pin && <><dt>PIN</dt><dd className="mono">{secrets ? secrets.pin : "••••"}</dd></>}
        {card.has_claim_url && (
          <><dt>Claim link</dt><dd>{secrets?.claim_url
            ? <a href={secrets.claim_url} target="_blank" rel="noreferrer">{secrets.claim_url}</a> : "••••"}</dd></>
        )}
      </dl>
      <div className="actions">
        {card.has_card_number && <button className="button" onClick={() => copy("card_number", "Number")}>Copy number</button>}
        {card.has_pin && <button className="button" onClick={() => copy("pin", "PIN")}>Copy PIN</button>}
      </div>
      <p className="note" role="status">{said}</p>
    </section>
  );
}
