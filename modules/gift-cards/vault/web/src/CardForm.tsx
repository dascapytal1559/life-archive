import { useState } from "react";
import { api, type Card, type Merchant } from "./api.ts";
import { useLoaded } from "./app.tsx";
import { findMerchant, newId } from "./format.ts";
import { linkTo } from "./router.ts";

/** Adds a card, or with `card` edits one. Its secrets are not filled in: a field left empty keeps what is there. */
export function CardForm({ card, onSaved }: { card?: Card; onSaved: (card: Card) => void }) {
  // One id for this form, so a second tap on a slow connection adds nothing.
  const [clientId] = useState(newId);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [merchant, setMerchant] = useState(card?.merchant ?? "");
  const { data: registry } = useLoaded(api.merchants);

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const text = (name: string) => String(form.get(name) ?? "").trim();
    const fields: Record<string, unknown> = { merchant: text("merchant") };
    for (const name of ["card_number", "pin"]) {
      if (text(name)) fields[name] = text(name);
    }
    setBusy(true);
    setError("");
    try {
      if (card) onSaved((await api.edit(card.id, { ...fields, expected_version: card.version })).card);
      else onSaved(await api.add({ ...fields, client_id: clientId }));
    } catch (problem) {
      setError((problem as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const keep = (there?: boolean) => (there ? "Leave empty to keep" : "");
  return (
    <form className="panel form" onSubmit={save} autoComplete="off">
      {!card && <div className="head"><h1>Add a card</h1><a {...linkTo("active")}>Cancel</a></div>}
      <label>Merchant
        <input name="merchant" required maxLength={80} list="merchant-names" value={merchant}
          onChange={(event) => setMerchant(event.target.value)} />
        <datalist id="merchant-names">
          {registry?.flatMap((row) => row.names.slice(0, 1).map((name) => <option key={row.id} value={name} />))}
        </datalist>
        <Checking registry={registry ?? null} merchant={merchant} />
      </label>
      <label>Card number<input name="card_number" maxLength={200} placeholder={keep(card?.has_card_number)} /></label>
      <label>PIN<input name="pin" maxLength={40} placeholder={keep(card?.has_pin)} /></label>
      {error && <p className="error" role="alert">{error}</p>}
      <button className="button button--main" disabled={busy}>{card ? "Save changes" : "Add card"}</button>
    </form>
  );
}

function Checking({ registry, merchant }: { registry: Merchant[] | null; merchant: string }) {
  if (registry === null || merchant.trim() === "") return null;
  const row = findMerchant(registry, merchant);
  return <span className="note">{row?.check === "auto" ? "Balance checked automatically" : "Balance by hand"}</span>;
}
