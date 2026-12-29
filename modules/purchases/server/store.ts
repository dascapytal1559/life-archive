// The purchases module's database (purchases.sqlite in modules/purchases/ of the archive's folder): one row a purchase
// his agent asked Link for, from the request to the order it became. Never a card's number, expiry or code: those exist
// only in the server's memory, from Link's answer to the fill. Each placed purchase is a moment of the core's calendar
// (calendar.ts), which the Purchases table on the Events page's Tables lists.

import type { DatabaseSync } from "node:sqlite";
import type { ModuleDatabase } from "life-archive/sdk/server.ts";
import { PURCHASES } from "../wire.ts";

/** Its database: each migration one step, run once, in order; add one at the end, never change one. */
export const PURCHASES_DATABASE: ModuleDatabase = {
  file: `${PURCHASES}.sqlite`,
  migrations: [
    `CREATE TABLE purchase (
      id INTEGER PRIMARY KEY,
      proposed_at INTEGER NOT NULL,
      day TEXT NOT NULL CHECK (day GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
      shop TEXT NOT NULL,
      checkout TEXT NOT NULL,
      origin TEXT NOT NULL,
      what TEXT NOT NULL,
      items TEXT NOT NULL,
      amount INTEGER NOT NULL CHECK (amount > 0),
      currency TEXT NOT NULL,
      later_charge_until TEXT,
      spend_request TEXT NOT NULL UNIQUE,
      approval_url TEXT,
      status TEXT NOT NULL,
      card_last4 TEXT,
      approved_at INTEGER,
      filled_at INTEGER,
      placed_at INTEGER,
      order_number TEXT,
      delivery TEXT,
      return_by TEXT,
      inventory_item INTEGER,
      logbook_entry INTEGER,
      mail_message TEXT,
      why TEXT NOT NULL
    )`,
    `CREATE INDEX purchase_day ON purchase (day)`,
    // When the card last reached the checkout page's boxes: a fill, or a fill refused once some of it was typed (the
    // page may hold it, and the shop take it), so such a purchase is never cancelled at Link and may be filed.
    `ALTER TABLE purchase ADD COLUMN typed_at INTEGER;
     UPDATE purchase SET typed_at = filled_at`,
    // An order its gift card balance pays whole: how much it pays (all of its amount), and when, once he approved it on
    // Link, it was cleared to be placed with no card typed and Link's unused card closed. Such a purchase may be filed
    // once cleared, as a typed one may once typed.
    `ALTER TABLE purchase ADD COLUMN gift_card INTEGER CHECK (gift_card IS NULL OR gift_card = amount);
     ALTER TABLE purchase ADD COLUMN cleared_at INTEGER`,
  ],
};

/** A line of what is bought: its name, how many, and the price of one in the currency's minor unit (cents). */
export interface Item {
  readonly name: string;
  readonly quantity: number;
  readonly unitAmount: number;
}

export interface Purchase {
  readonly id: number;
  readonly proposedAt: number;
  /** The archive's day it was asked on (06:00 to 06:00). */
  readonly day: string;
  readonly shop: string;
  /** The checkout page the agent showed him, where the card may be typed (its origin alone is held to). */
  readonly checkout: string;
  readonly origin: string;
  /** What it is, in a few words: its items' names. */
  readonly what: string;
  readonly items: readonly Item[];
  /** The order's full value in the currency's minor unit (cents): what Link's card is capped at, and what he approves. */
  readonly amount: number;
  readonly currency: string;
  /** For a booking that may charge later: the day the card stays open until. */
  readonly laterChargeUntil: string | null;
  readonly spendRequest: string;
  readonly approvalUrl: string | null;
  /** Link's word for where the request is: pending_approval, approved, denied, expired, canceled, succeeded and the rest. */
  readonly status: string;
  readonly cardLast4: string | null;
  readonly approvedAt: number | null;
  readonly filledAt: number | null;
  /** When the card last reached the checkout page: a fill (filledAt), or a fill refused once some of it was typed. */
  readonly typedAt: number | null;
  /** For an order its gift card balance pays whole: what it pays (its whole amount), so nothing is due on a card. */
  readonly giftCard: number | null;
  /** When such an order, approved on Link, was cleared to be placed: no card typed, and Link's unused card closed. */
  readonly clearedAt: number | null;
  readonly placedAt: number | null;
  readonly orderNumber: string | null;
  readonly delivery: string | null;
  readonly returnBy: string | null;
  readonly inventoryItem: number | null;
  readonly logbookEntry: number | null;
  readonly mailMessage: string | null;
  /** His words asking for it. */
  readonly why: string;
}

type Row = Record<string, unknown>;

const purchaseOf = (row: Row): Purchase => ({
  id: Number(row.id),
  proposedAt: Number(row.proposed_at),
  day: String(row.day),
  shop: String(row.shop),
  checkout: String(row.checkout),
  origin: String(row.origin),
  what: String(row.what),
  items: JSON.parse(String(row.items)) as Item[],
  amount: Number(row.amount),
  currency: String(row.currency),
  laterChargeUntil: (row.later_charge_until as string | null) ?? null,
  spendRequest: String(row.spend_request),
  approvalUrl: (row.approval_url as string | null) ?? null,
  status: String(row.status),
  cardLast4: (row.card_last4 as string | null) ?? null,
  approvedAt: row.approved_at === null ? null : Number(row.approved_at),
  filledAt: row.filled_at === null ? null : Number(row.filled_at),
  typedAt: row.typed_at === null ? null : Number(row.typed_at),
  giftCard: row.gift_card === null ? null : Number(row.gift_card),
  clearedAt: row.cleared_at === null ? null : Number(row.cleared_at),
  placedAt: row.placed_at === null ? null : Number(row.placed_at),
  orderNumber: (row.order_number as string | null) ?? null,
  delivery: (row.delivery as string | null) ?? null,
  returnBy: (row.return_by as string | null) ?? null,
  inventoryItem: row.inventory_item === null ? null : Number(row.inventory_item),
  logbookEntry: row.logbook_entry === null ? null : Number(row.logbook_entry),
  mailMessage: (row.mail_message as string | null) ?? null,
  why: String(row.why),
});

export type NewPurchase = Pick<Purchase, "proposedAt" | "day" | "shop" | "checkout" | "origin" | "what" | "items" | "amount" | "currency" | "laterChargeUntil" | "spendRequest" | "approvalUrl" | "status" | "why"> & Partial<Pick<Purchase, "giftCard">>;

/** A purchase asked of Link kept; its number. */
export function addPurchase(db: DatabaseSync, p: NewPurchase): number {
  const { lastInsertRowid } = db
    .prepare("INSERT INTO purchase (proposed_at, day, shop, checkout, origin, what, items, amount, currency, later_charge_until, spend_request, approval_url, status, why, gift_card) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
    .run(p.proposedAt, p.day, p.shop, p.checkout, p.origin, p.what, JSON.stringify(p.items), p.amount, p.currency, p.laterChargeUntil, p.spendRequest, p.approvalUrl, p.status, p.why, p.giftCard ?? null);
  return Number(lastInsertRowid);
}

export const purchase = (db: DatabaseSync, id: number): Purchase | null => {
  const row = db.prepare("SELECT * FROM purchase WHERE id = ?").get(id) as Row | undefined;
  return row ? purchaseOf(row) : null;
};

/** The latest purchases first, at most `limit`. */
export const purchases = (db: DatabaseSync, limit = 1000): Purchase[] => (db.prepare("SELECT * FROM purchase ORDER BY id DESC LIMIT ?").all(limit) as Row[]).map(purchaseOf);

/** How many purchases were asked of Link on the archive's day `day`. */
export const askedOn = (db: DatabaseSync, day: string): number => Number((db.prepare("SELECT count(*) AS n FROM purchase WHERE day = ?").get(day) as { n: number }).n);

const COLUMNS = {
  status: "status",
  cardLast4: "card_last4",
  approvedAt: "approved_at",
  filledAt: "filled_at",
  typedAt: "typed_at",
  clearedAt: "cleared_at",
  placedAt: "placed_at",
  orderNumber: "order_number",
  delivery: "delivery",
  returnBy: "return_by",
  inventoryItem: "inventory_item",
  logbookEntry: "logbook_entry",
  mailMessage: "mail_message",
  approvalUrl: "approval_url",
} as const;

export type PurchaseChange = Partial<Pick<Purchase, keyof typeof COLUMNS>>;

/** A purchase's changes kept; the purchase as it is now. */
export function changePurchase(db: DatabaseSync, id: number, change: PurchaseChange): Purchase {
  const keys = (Object.keys(change) as Array<keyof typeof COLUMNS>).filter((key) => change[key] !== undefined);
  if (keys.length > 0) db.prepare(`UPDATE purchase SET ${keys.map((key) => `${COLUMNS[key]} = ?`).join(", ")} WHERE id = ?`).run(...keys.map((key) => change[key] as string | number | null), id);
  return purchase(db, id)!;
}
