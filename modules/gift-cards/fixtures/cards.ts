// The made-up gift cards the demo's preview shows: invented shops, people from the made-up pools
// (server/fixtures/madeUpNames.ts). Days are counted from the day the page is read, so the preview never ages.

export interface MadeUpCard {
  readonly id: string;
  readonly merchant: string;
  readonly last4: string;
  readonly initialCents: number;
  readonly balanceCents: number;
  /** Days from today to its expiry (negative once past), or null when it has none. */
  readonly expiresInDays: number | null;
  readonly redeem: "In store" | "Online" | "In store or online";
  readonly status: "active" | "used" | "expired";
}

export interface MadeUpSpend {
  readonly id: string;
  readonly cardId: string;
  readonly daysAgo: number;
  readonly by: string;
  readonly what: "Added" | "Spent" | "Used up";
  readonly cents: number;
}

export const CARDS: readonly MadeUpCard[] = [
  { id: "gc-0001", merchant: "Harbour Grocers", last4: "4821", initialCents: 10000, balanceCents: 5750, expiresInDays: 18, redeem: "In store", status: "active" },
  { id: "gc-0002", merchant: "Timber & Nail", last4: "9104", initialCents: 10000, balanceCents: 10000, expiresInDays: null, redeem: "In store or online", status: "active" },
  { id: "gc-0003", merchant: "Lantern Books", last4: "3370", initialCents: 5000, balanceCents: 3200, expiresInDays: 410, redeem: "Online", status: "active" },
  { id: "gc-0004", merchant: "Paper Kite Toys", last4: "6258", initialCents: 6000, balanceCents: 5550, expiresInDays: 96, redeem: "In store", status: "active" },
  { id: "gc-0005", merchant: "Corner Cinema", last4: "1187", initialCents: 4000, balanceCents: 0, expiresInDays: 200, redeem: "In store or online", status: "used" },
  { id: "gc-0006", merchant: "Meadow Garden Centre", last4: "7742", initialCents: 3000, balanceCents: 1200, expiresInDays: -34, redeem: "In store", status: "expired" },
];

export const SPENDS: readonly MadeUpSpend[] = [
  { id: "t-9", cardId: "gc-0001", daysAgo: 1, by: "Mira", what: "Spent", cents: 4250 },
  { id: "t-8", cardId: "gc-0004", daysAgo: 6, by: "Riley", what: "Spent", cents: 450 },
  { id: "t-7", cardId: "gc-0003", daysAgo: 12, by: "Riley", what: "Spent", cents: 1800 },
  { id: "t-6", cardId: "gc-0005", daysAgo: 20, by: "Mira", what: "Used up", cents: 4000 },
  { id: "t-5", cardId: "gc-0004", daysAgo: 41, by: "Mira", what: "Added", cents: 6000 },
  { id: "t-4", cardId: "gc-0001", daysAgo: 55, by: "Riley", what: "Added", cents: 10000 },
];
