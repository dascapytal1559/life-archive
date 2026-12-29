// The Inventory table, the module's (sdk/server.ts's `tabs`), one of the tables the Events page's Tables lists: each
// item of the owner's inventory, one row each, read-only: when he told it, what it is, its brand and model, its domain,
// whether he has it, its owner when it names one, the setup it is in, what it plugs into there and by what cable, and how many sayings of his it
// keeps (never their words, which inventory_list and inventory_profile answer). One SELECT over the module's own database (`over: "own"`): the inventory is no event, so
// the calendar holds none of it; a row's time is when he first told it, which the table's chart counts by.

import { sourceTab, type SourceRow } from "life-archive/sdk/server.ts";
import { HIS_OWN, TABLE_KIND } from "../wire.ts";
import { INVENTORY, STATUSES } from "./store.ts";

const SOURCE = `
  SELECT i.id, 'inventory' AS origin, i.id AS native_id, 'inventory_item' AS kind, i.told_at AS at,
    i.what, i.brand, i.model, i.domain, i.status, i.owner, i.setup, i.via,
    (SELECT trim(coalesce(h.brand, '') || ' ' || coalesce(h.model, h.what)) FROM item h WHERE h.id = i.plugs_into) AS into_name,
    (SELECT count(*) FROM said s WHERE s.item_id = i.id) AS sayings
  FROM item i`;

const STATUS_NAMES: Record<string, string> = { owned: "Owned", wanted: "Wanted", gone: "Gone" };

/** An owner as the table names them: "Me" for him. */
const ownerName = (owner: string): string => (owner === HIS_OWN ? "Me" : owner);

export const INVENTORY_TAB = sourceTab({
  kind: TABLE_KIND,
  label: "Inventory",
  noun: ["item", "items"],
  module: INVENTORY,
  over: "own",
  columns: [
    { key: "when", label: "Told", kind: "time", width: 175, sortable: true },
    { key: "what", label: "What", kind: "text", width: 200, sortable: true },
    { key: "brand", label: "Brand", kind: "text", width: 150, sortable: true },
    { key: "model", label: "Model", kind: "text", width: 160 },
    { key: "domain", label: "Domain", kind: "text", width: 120, sortable: true },
    { key: "status", label: "Status", kind: "text", width: 100 },
    { key: "owner", label: "Owner", kind: "text", width: 110, sortable: true },
    { key: "setup", label: "Setup", kind: "text", width: 110, sortable: true },
    { key: "into", label: "Plugs into", kind: "text", width: 180 },
    { key: "via", label: "Via", kind: "text", width: 130 },
    { key: "sayings", label: "His words", kind: "count", width: 100, numeric: true },
  ],
  sort: "when",
  splits: ["domain", "status"],
  sorts: { when: "at", what: "lower(what)", brand: "lower(brand)", domain: "domain", owner: "lower(owner)", setup: "setup" },
  source: SOURCE,
  filters: [
    { key: "domain", label: "Domain", kind: "choice", expr: "domain", name: (value) => value },
    { key: "status", label: "Status", kind: "choice", expr: "status", name: (value) => STATUS_NAMES[value] ?? value, order: STATUSES },
    // An item that names no owner is its own choice: his, or owned together.
    { key: "owner", label: "Owner", kind: "choice", expr: "coalesce(owner, '')", name: (value) => (value === "" ? "None named" : ownerName(value)) },
    // An item in no setup is its own choice, "None": a choice's value is never null.
    { key: "setup", label: "Setup", kind: "choice", expr: "coalesce(setup, '')", name: (value) => (value === "" ? "None" : value) },
  ],
  measures: [{ key: "items", label: "Items", unit: "count", expr: "count(r.id)" }],
  row: (raw: SourceRow) => ({
    id: String(raw.id),
    cells: {
      when: raw.at,
      what: String(raw.what),
      brand: raw.brand === null ? null : String(raw.brand),
      model: raw.model === null ? null : String(raw.model),
      domain: String(raw.domain),
      status: STATUS_NAMES[String(raw.status)] ?? String(raw.status),
      owner: raw.owner === null ? null : ownerName(String(raw.owner)),
      setup: raw.setup === null ? null : String(raw.setup),
      into: raw.into_name === null ? null : String(raw.into_name),
      via: raw.via === null ? null : String(raw.via),
      sayings: Number(raw.sayings),
    },
  }),
});
