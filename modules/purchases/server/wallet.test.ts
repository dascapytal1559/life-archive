// His Link wallet (wallet.ts) over a made-up Link: a spend request whose approval Link would not ask is taken back at
// Link before the purchase is refused, so no request is left there for him to be pushed to approve that the archive
// keeps no row of, and cannot show, pay or cancel.

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { keepConnection } from "./link/connection.ts";
import { linkWallet, type SpendAsk, WalletRefused } from "./wallet.ts";

let folder: string;
let file: string;
beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), "purchases-wallet-"));
  file = join(folder, "link", "connection.json");
  await keepConnection({ access_token: "made-up-access", refresh_token: "made-up-refresh", expires_at: Date.now() + 3_600_000, scope: "userinfo:read payment_methods.agentic", authorization_details: [], connected_at: 1 }, file);
});
afterEach(() => rm(folder, { recursive: true, force: true }));

const ASK: SpendAsk = {
  shop: "Made-up Coffee Supplies",
  checkout: "https://shop.example/checkout/payment",
  context: "Two packs of paper coffee filters from Made-up Coffee Supplies, delivered by standard post in two to four days, because he ran out.",
  items: [{ name: "Paper filters", quantity: 2, unitAmount: 695 }],
  amount: 2390,
  currency: "AUD",
  expiresAt: null,
  key: "life-archive-made-up-key",
};

const SPEND = { id: "lsrq_made_up", status: "created", created_at: "2026-11-20T03:00:00Z", updated_at: "2026-11-20T03:00:00Z" };

/** A made-up Link: one saved card, a spend request created without its approval page, and `approval` and `cancel` as each answers. */
function madeUpLink(approval: { status: number; body: unknown }, cancel: { status: number; body: unknown }) {
  const calls: string[] = [];
  const fetch = (async (url: string | URL, init?: RequestInit) => {
    const call = `${init?.method ?? "GET"} ${new URL(String(url)).pathname}`;
    calls.push(call);
    const answer =
      call.endsWith("/payment-details") ? { status: 200, body: { payment_details: [{ id: "csmrpd_made_up", type: "CARD", is_default: true, name: "Visa" }] } }
      : call.endsWith("/spend_requests") ? { status: 200, body: SPEND }
      : call.endsWith("/request_approval") ? approval
      : call.endsWith("/cancel") ? cancel
      : { status: 404, body: { error: { message: "no such page" } } };
    return new Response(JSON.stringify(answer.body), { status: answer.status });
  }) as typeof globalThis.fetch;
  return { fetch, calls };
}

const REFUSED = { status: 500, body: { error: { message: "made-up trouble" } } };

it("asks his approval for a request Link made without it", async () => {
  const link = madeUpLink({ status: 200, body: { id: SPEND.id, approval_link: "https://app.link.example/approve/1" } }, REFUSED);
  expect(await linkWallet(file, link.fetch).ask(ASK)).toMatchObject({ id: SPEND.id, approvalUrl: "https://app.link.example/approve/1" });
  expect(link.calls.filter((call) => call.endsWith("/cancel"))).toEqual([]);
});

it("cancels the request at Link when its approval could not be asked, then refuses", async () => {
  const link = madeUpLink(REFUSED, { status: 200, body: { ...SPEND, status: "canceled" } });
  const refused = await linkWallet(file, link.fetch).ask(ASK).then(() => null, (error: unknown) => error);
  expect(refused).toBeInstanceOf(WalletRefused);
  expect((refused as Error).message).toMatch(/^Link would not ask his approval \(500, /);
  expect(link.calls.at(-1)).toMatch(new RegExp(`^POST .*/spend_requests/${SPEND.id}/cancel$`));
});

it("says the request it could not cancel, so he knows one is left at Link", async () => {
  const link = madeUpLink(REFUSED, REFUSED);
  const refused = await linkWallet(file, link.fetch).ask(ASK).then(() => null, (error: unknown) => error);
  expect(refused).toBeInstanceOf(WalletRefused);
  expect((refused as Error).message).toMatch(new RegExp(`its request ${SPEND.id} could not be cancelled .*: he declines it on Link if it reaches him$`));
});
