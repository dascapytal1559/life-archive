# Purchases

What the owner's agent buys for him, through his Link wallet (Stripe's, link.com): each purchase only once he approves
it on Link's own screen (with Face ID or his passkey), paid with a one-time card Link makes for that purchase alone,
capped at its total and good at that shop only. The archive holds every purchase to his rules before Link is even asked,
keeps each step in a hash-chained trail, tells him of every refusal, and puts each placed order on the Events calendar
(a card, and a row of the Purchases table in Tables).

It is unfinished, so off in a new archive (`"modules": {"purchases": true}` in `settings.json` switches it on, or
`"pages": "all"`).

## How a purchase goes

1. His agent fills the checkout in the agents' browser (the export browser, docs/data.md's "The agents' browser"; his
   details, delivery), up to its payment step, and calls `purchases_propose` with the exact total the checkout shows,
   its items, and what Link's screen is to tell him.
2. The archive checks it against his rules (below). Within them, it asks Link for a spend request of that total; Link
   pushes it to his phone (or he opens the `approve` page). Outside them, it is refused, in the trail and an alert.
3. He approves on Link, or denies, or lets it run out (30 minutes). `purchases_status` says which.
4. Approved, the agent calls `purchases_pay` with the checkout tab's address: the archive reads the one-time card from
   Link into memory, types it into that tab (on the checkout's own origin, or its payment provider's frame), and drops
   it. The agent places the order.
5. `purchases_file` files the order (its number, delivery, return-by, what was logged with it) and puts it on the
   calendar. `purchases_cancel` cancels one whose card was not yet typed; once `purchases_pay` typed it, the shop may
   have taken it (a fill refused once some of the card reached the page's boxes too), so it is refused: an order that
   went through is filed and cancelled with the shop, and he cancels one that did not on Link.

An order his gift card balance pays whole (the checkout shows nothing due on a card) goes the same way at its full
value: the agent proposes the total before the gift card as `total` and the same amount as `giftCard`. Every rule
below, Link's own limits and his approval on Link are on that full value, never on the nothing due, and Link's screen
says the gift card pays it. Once he approves, `purchases_pay` types nothing: it closes the one-time card Link made for it,
unread, and answers that the order is cleared to be placed; the agent places it and files it. A gift card that pays only
part of a total, or a booking with a later charge, is refused.

## The rules

`settings.json`'s `purchases` (read as the server starts: restart it after a change):

```json
{ "purchases": { "ceiling": 60, "currency": "AUD", "dailyCount": 5, "laterCharges": false } }
```

- `ceiling`: the most one purchase may cost, delivery and fees included, in `currency`. **None set, nothing is bought.**
- `currency`: the one currency a purchase may be in (default AUD), one with two decimal places (AUD, USD, EUR; not JPY or KWD), as every amount is counted in hundredths of it.
- `dailyCount`: how many purchases may be asked of Link in the archive's day, 06:00 to 06:00 (default 5); a refused
  one does not count, a denied one does.
- `laterCharges`: whether a booking may leave its card open after the purchase for a later charge (a deposit, a
  no-show fee), up to a year (default false).
- `paymentFrames`: more payment providers' frames, by origin (`https://...`), a card may be typed into, beside the
  common ones (`settings.ts`'s `PAYMENT_FRAMES`: Stripe, Adyen, Braintree, Shopify, Square, Checkout.com, Windcave, Eway).

Link keeps limits of its own on top (a purchase, a day, a month), set in his Link wallet; the stricter wins.

## The Link connection

```sh
npm run module -- purchases connect      # prints Link's page and a phrase; he approves "Life archive" there
npm run module -- purchases status       # his rules, and his wallet's facts once connected
npm run module -- purchases disconnect   # revokes it at Link
npm run module -- purchases trail        # every step, and whether the trail's chain holds
npm run module -- purchases trail repair --expect <line,...> --why "<what happened>"   # acknowledges where it broke (below)
```

The connection is the archive's own, through Stripe's Link SDK (`@stripe/link-sdk`), never the `link-cli`: it asks his
cards for spending alone (`payment_methods.agentic`) and his account's facts (`userinfo:read`), never his transactions,
balances or accounts; a connection Link granted more is taken back at once and not kept. Its tokens are kept outside
the archive's folder, so no backup holds them: `~/Library/Application Support/LifeArchive/link/connection.json` on a
Mac, `~/.local/share/life-archive/link/connection.json` elsewhere (`LIFE_ARCHIVE_LINK_CONNECTION` names another), in a
folder only he can read. It signs in as Link's own command-line client (the device flow of `link-cli`'s public client
id): Link registers clients of its own only for its US and Canadian customers.

The card fill types into the export browser alone, while an agent's session holds it and has a tab open at the checkout
(docs/data.md's "The agents' browser"), at its DevTools on loopback; his everyday Chrome is never looked in. With no
session, or no tab at the checkout, it is refused; a browser unanswered for 30 seconds, or a tab that stops answering,
and the fill is refused with nothing left typed (docs/site-host.md's "The card fill").

## The trail

`modules/purchases/trail.log` in the archive's folder: one JSON line a step (connected, disconnected, proposed,
approved, ended, filled, fill-refused, cleared, placed, cancelled, refused, acknowledged), each carrying the SHA-256 of the line before, so an
edit breaks the chain where it was made (`purchases trail` says where). While it is broken (a line changed, or an
append cut short) no card is typed: a purchase's fills are counted from it, so `purchases_pay` refuses until he repairs
it. Never a card's number, expiry or code, and never a token.

He repairs it by acknowledging the break, never by rewriting what was written: once he has looked at where it breaks,
`purchases trail repair --expect <line,...> --why "<what happened>"`, naming exactly the lines `purchases trail` showed
him (it prints the command with them; when the trail breaks elsewhere by then, the repair refuses and writes nothing,
as an edit's `--expect` does), appends a line of its own (`acknowledged`), chained like any other,
that names every line whose chain broke since the last acknowledgment, with his words, and carries the SHA-256 of
every line before it. From it on the chain is read as holding and cards are typed again; every line before it that
reads as JSON still counts, so a fill written before the break is still one of its purchase's three. A line cut short,
which reads as nothing, is not counted, and carries no chain to show whether the line before it was changed, so the
trail names both: when it may have been a fill, or the line before it may have been changed, he checks before he
repairs. An acknowledgment holds only while it names exactly the breaks before it and what it sealed is unchanged: a
later break (a new cut-short append, or any line changed, before the acknowledgment or after) stops cards again until
he repairs that one too.

## Its files

- `module.ts`: its server half; `wire.ts`: its id and name; `settings.ts`: his rules.
- `server/purchases.ts`: the steps, and the rules they hold to; `server/agents.ts`: the tools at the agents' door.
- `server/wallet.ts`: his Link wallet over the SDK; `server/link/connection.ts`: the connection, kept and renewed.
- `server/store.ts`: its database (`purchases.sqlite`); `server/trail.ts`: the trail; `server/calendar.ts`: the placed
  purchases on the calendar, and their table.
- The card fill is the core's (`sdk/server.ts`'s `fillCard`; docs/site-host.md's "The card fill").
- `calendarKind.ts`, `icons.ts`, `viewer.tsx`: its kind on the Events calendar (it has no tab of its own).
- `cli.ts`: its commands; `fixtures/purchases.ts`: its made-up purchases; `demo.ts`: its part of a demo.
