import { useState } from "react";
import { api, type Card, type Logos, type Merchant } from "./api.ts";
import { useLoaded } from "./app.tsx";
import { daysLeft, expiry, findMerchant, live, money, moment } from "./format.ts";
import { Logo } from "./Logo.tsx";
import { linkTo } from "./router.ts";

/** The cards still to spend, or with `done` those used, expired or put away. */
export function ListPage({ done }: { done: boolean }) {
  const { data, error } = useLoaded(api.cards);
  const [words, setWords] = useState("");
  const { data: registry } = useLoaded(api.merchants);
  const { data: logos } = useLoaded(api.logos);
  if (error) return <p className="error" role="alert">{error}</p>;
  if (data === null) return <p className="note">Loading…</p>;
  const kept = data.filter((card) => live(card) !== done);
  const shown = kept.filter((card) => card.merchant.toLowerCase().includes(words.trim().toLowerCase()));
  return (
    <>
      <div className="head">
        {done ? <h1>Used and expired</h1> : <Totals cards={kept} />}
        <a className="button button--main" {...linkTo("add")}>Add card</a>
      </div>
      {kept.length > 0 && (
        <div className="filters">
          <input type="search" aria-label="Search by merchant" placeholder="Search merchant" value={words}
            onChange={(event) => setWords(event.target.value)} />
        </div>
      )}
      {shown.length === 0 && (
        <p className="note">{kept.length > 0 ? "No card matches." : done ? "Nothing here yet." : "No cards yet. Add the first one."}</p>
      )}
      <ul className="grid">
        {shown.map((card) => <Tile key={card.id} card={card} registry={registry ?? null} logos={logos} />)}
      </ul>
    </>
  );
}

function Totals({ cards }: { cards: Card[] }) {
  const sums = new Map<string, number>();
  for (const card of cards) {
    if (card.balance_cents !== null) sums.set(card.currency, (sums.get(card.currency) ?? 0) + card.balance_cents);
  }
  const soon = cards.filter((card) => card.expires_at !== null && daysLeft(card.expires_at) <= 30).length;
  return (
    <div>
      <h1>{[...sums].map(([currency, cents]) => money(cents, currency)).join(" + ") || "Gift cards"}</h1>
      <p className="note">
        {cards.length} active {cards.length === 1 ? "card" : "cards"}
        {soon > 0 && <span className="badge badge--out">{soon} expiring within 30 days</span>}
      </p>
    </div>
  );
}

const autoLine = (card: Card) =>
  card.check_state === "needs-you" ? "Needs you"
    : card.check_state === "rejected" ? "Number or PIN refused"
    : card.check_state === "asked" ? "Waiting for a check"
    : card.check_state === "ok" && card.checked_at ? `Checked ${moment(card.checked_at)}`
    : card.checked_at ? "Check stopped" : "Not checked yet";

function Tile({ card, registry, logos }: { card: Card; registry: Merchant[] | null; logos: Logos | null }) {
  const { label, tone } = expiry(card);
  const auto = registry !== null && findMerchant(registry, card.merchant)?.check === "auto";
  return (
    <li>
      <a className="tile" {...linkTo(`cards/${card.id}`)}>
        <Logo merchant={card.merchant} logos={logos} size="medium" />
        <span className="tile__row">
          <strong>{card.merchant}</strong>
          <span className="tile__money">{money(card.balance_cents, card.currency)}</span>
        </span>
        <span className="tile__row note">
          <span className="mono">{card.card_last4 ? `•••• ${card.card_last4}` : card.has_claim_url ? "Claim link" : "No number"}</span>
          {card.status !== "active" ? <span className="badge">{card.status === "used" ? "Used" : "Archived"}</span>
            : card.expires_at !== null && <span className={tone ? `badge badge--${tone}` : ""}>{label}</span>}
        </span>
        <span className="tile__row note">
          <span>{auto ? autoLine(card) : "By hand"}</span>
        </span>
      </a>
    </li>
  );
}
