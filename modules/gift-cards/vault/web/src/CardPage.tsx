import { useCallback, useState } from "react";
import { api, type CardDetail, type Merchant } from "./api.ts";
import { useLoaded } from "./app.tsx";
import { CardForm } from "./CardForm.tsx";
import { CodePanel } from "./CodePanel.tsx";
import { Files } from "./Files.tsx";
import { Logo } from "./Logo.tsx";
import { expiry, findMerchant, live, money, moment, newId, parseCents, site } from "./format.ts";
import { go, linkTo } from "./router.ts";

export function CardPage({ id }: { id: string }) {
  const load = useCallback(() => api.card(id), [id]);
  const { data: card, error, reload } = useLoaded(load);
  const { data: registry } = useLoaded(api.merchants);
  const { data: logos } = useLoaded(api.logos);
  const [problem, setProblem] = useState("");
  const [editing, setEditing] = useState(false);
  const [removing, setRemoving] = useState(false);

  /** Carries out one change, then reads the card again whether or not it was taken. */
  const act: Act = async (change) => {
    setProblem("");
    try {
      await change();
      return true;
    } catch (refused) {
      setProblem((refused as Error).message);
      return false;
    } finally {
      reload();
    }
  };

  if (card === null) return <p className={error ? "error" : "note"}>{error || "Loading…"}</p>;
  const merchant = registry ? findMerchant(registry, card.merchant) : undefined;
  return (
    <article className="card">
      <a className="back" {...linkTo(live(card) ? "active" : "archive")}>‹ Back</a>
      <div className="head head--card">
        <div className="head__title">
          <Logo merchant={card.merchant} logos={logos} size="large" />
          <h1>{card.merchant}</h1>
        </div>
        <p className="money">{money(card.balance_cents, card.currency)}</p>
      </div>
      {problem && <p className="error" role="alert">{problem}</p>}
      {error && <p className="error" role="alert">{error}</p>}
      <Status card={card} merchant={merchant} registryLoaded={registry !== undefined && registry !== null} act={act} />
      <CodePanel card={card} merchant={merchant} />
      <Files card={card} />
      <div className="actions">
        <button className="button" onClick={() => setEditing(!editing)}>{editing ? "Close edit" : "Edit"}</button>
        {removing ? (
          <>
            <button className="button button--danger" onClick={() => api.remove(card.id, card.version).then(
              () => go("active", true),
              (refused: Error) => {
                setProblem(refused.message);
                reload();
              },
            )}>Remove this card</button>
            <button className="button" onClick={() => setRemoving(false)}>Keep it</button>
          </>
        ) : <button className="button" onClick={() => setRemoving(true)}>Remove</button>}
      </div>
      {editing && <CardForm card={card} onSaved={() => { setEditing(false); reload(); }} />}
    </article>
  );
}

/** A check that ended without a balance: the way out is typing the balance by hand. */
const stopped = (card: CardDetail) => ["rejected", "needs-you", "blocked", "site-changed", "error"].includes(card.check_state ?? "");

/** What the balance checker last did with the card, in the words it left; "Not checked yet" before any. */
function checkLine(card: CardDetail, where: string): string {
  const done = card.checked_at ? `Checked on ${where} · ${moment(card.checked_at)}` : "Not checked yet";
  switch (card.check_state) {
    case "asked": return `${done}. Waiting for the Mac to check it.`;
    case "needs-you": return `${done}. The site wants a puzzle solved: press Check now, and solve it from the note on your phone or in the window on the Mac.`;
    case "rejected": return `${done}. The site refused the number or PIN: edit them to try again.`;
    case "blocked": return `${done}. The site is not answering the Mac for now; it will wait a day.`;
    case "site-changed": return `${done}. The site's page changed, so it could not be read.`;
    case "error": return `${done}. The last check failed; it will try again.`;
    default: return done;
  }
}

type Act = (change: () => Promise<unknown>) => Promise<boolean>;

/** One line under the title: what is known of the balance's source, and the way to change it. */
function Status({ card, merchant, registryLoaded, act }: {
  card: CardDetail; merchant: Merchant | undefined; registryLoaded: boolean; act: Act;
}) {
  const { label, tone } = expiry(card);
  const badge = card.expires_at !== null && <span className={tone ? `badge badge--${tone}` : "badge"}>{label}</span>;
  const state = card.status !== "active" && <span className="badge">{card.status === "used" ? "Used" : "Archived"}</span>;
  if (!registryLoaded) return <p className="note">{state}{badge}</p>;
  if (merchant?.check === "auto") {
    return (
      <>
      <p className="note status">
        <span>{state}{badge}{checkLine(card, site(merchant.page))}</span>
        <button className="button button--small" onClick={() => act(() => api.check(card.id))}>Check now</button>
      </p>
      {card.status !== "archived" && (stopped(card) || !card.has_card_number || !card.has_pin) && <BalanceField card={card} page={merchant.page} act={act} />}
    </>
    );
  }
  return (
    <>
      <p className="note reason">{state}{badge}{merchant?.reason ?? "This merchant's balance is checked by hand."}</p>
      {card.status !== "archived" && <BalanceField card={card} page={merchant?.page ?? null} act={act} />}
    </>
  );
}

function BalanceField({ card, page, act }: { card: CardDetail; page: string | null; act: Act }) {
  // Kept until the change is taken, so sending it again after a lost reply does not record it twice.
  const [clientId, setClientId] = useState(newId);
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState(false);
  const cents = parseCents(amount);

  return (
    <section className="panel">
      <h2>Balance</h2>
      <form className="balance" onSubmit={async (event) => {
        event.preventDefault();
        setBusy(true);
        if (await act(() => api.transact(card.id, { type: "adjustment", client_id: `${clientId}:adjustment`, balance_cents: cents }))) {
          setClientId(newId());
          setAmount("");
        }
        setBusy(false);
      }}>
        <input aria-label="Balance" inputMode="decimal" placeholder={card.balance_cents === null ? "50.00" : (card.balance_cents / 100).toFixed(2)}
          value={amount} onChange={(event) => setAmount(event.target.value)} />
        <button className="button button--main" disabled={busy || cents === null}>Save</button>
      </form>
      {page && <p className="note"><a href={page} target="_blank" rel="noreferrer">Check on {site(page)}</a></p>}
    </section>
  );
}
