// What the static demo shows in the frame's place: a read-only preview of made-up cards (fixtures/cards.ts). A demo is
// plain files with no vault behind it, so nothing here asks a network for anything.

import { Card, dateText, Facts, Kpi, Kpis, LOCALE, Table } from "life-archive/sdk/viewer.ts";
import { CARDS, SPENDS, type MadeUpCard } from "../fixtures/cards.ts";

const DAY = 24 * 60 * 60 * 1000;

const money = new Intl.NumberFormat(LOCALE, { style: "currency", currency: "AUD" });
const dollars = (cents: number) => money.format(cents / 100);

const expiry = (card: MadeUpCard) => (card.expiresInDays === null ? "No expiry" : dateText(Date.now() + card.expiresInDays * DAY));
const merchantOf = (id: string) => CARDS.find((card) => card.id === id)!.merchant;

export function DemoPreview({ section }: { section: string }) {
  return (
    <>
      <p>A preview with made-up cards: nothing here can be changed. In your own life archive this page is your vault&apos;s app.</p>
      {section === "active" ? <Active /> : section === "archive" ? <Finished /> : <Activity />}
    </>
  );
}

function Active() {
  const active = CARDS.filter((card) => card.status === "active");
  const total = active.reduce((sum, card) => sum + card.balanceCents, 0);
  const soonest = Math.min(...active.flatMap((card) => (card.expiresInDays === null ? [] : [card.expiresInDays])));
  return (
    <>
      <Kpis label="Active gift cards">
        <Kpi label="To spend" value={dollars(total)} note={`${active.length} active cards`} />
        <Kpi label="Next expiry" value={`${soonest} days`} tone="mild" />
      </Kpis>
      <div className="c-grid">
        {active.map((card) => (
          <Card key={card.id} className="c-span-6" title={card.merchant} aside={dollars(card.balanceCents)}>
            <Facts
              facts={[
                { key: "Card", value: `•••• ${card.last4}` },
                { key: "Expires", value: expiry(card) },
                { key: "Redeem", value: card.redeem },
              ]}
            />
          </Card>
        ))}
      </div>
    </>
  );
}

function Finished() {
  return (
    <Card title="Used and expired" flush>
      <Table
        label="Used and expired gift cards"
        columns={[{ label: "Card", width: "minmax(0, 2fr)" }, { label: "State" }, { label: "Left", mono: true, numeric: true }, { label: "Expiry", mono: true, numeric: true }]}
        rows={CARDS.filter((card) => card.status !== "active").map((card) => ({
          key: card.id,
          cells: [`${card.merchant} •••• ${card.last4}`, card.status === "used" ? "Used" : "Expired", dollars(card.balanceCents), expiry(card)],
        }))}
      />
    </Card>
  );
}

function Activity() {
  return (
    <Card title="Activity" flush>
      <Table
        label="Gift card activity"
        columns={[{ label: "Day", mono: true }, { label: "Card", width: "minmax(0, 2fr)" }, { label: "What" }, { label: "Who" }, { label: "Amount", mono: true, numeric: true }]}
        rows={SPENDS.map((spend) => ({
          key: spend.id,
          cells: [dateText(Date.now() - spend.daysAgo * DAY), merchantOf(spend.cardId), spend.what, spend.by, dollars(spend.cents)],
        }))}
      />
    </Card>
  );
}
