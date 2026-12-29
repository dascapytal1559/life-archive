# Gift cards

A shared vault and a Gift Cards page in the life archive. The [vault](vault/README.md) runs on a NAS, so the same
app works on a phone even when the archive is off. The console frames its Active, Used & Expired and Activity pages.
The archive server does not open the store or proxy requests to it. Switching the module off hides the frame, not the vault.

## Set it up

1. [Deploy the vault](vault/README.md#deploy) once for the household, or use one already running.
2. On each archive, put its address in `.env.local`:

   ```
   GIFT_CARDS_URL=https://wallet.example.ts.net/gift-cards/
   ```

3. Switch the module on (unless `pages: "all"` already includes it) and restart the archive server:

   ```sh
   npm run modules -- on gift-cards
   ```

The vault's address is read as the server starts. It follows the console's light or dark look through the frame's
`color-scheme`, and may copy to the clipboard. The browser must be on the tailnet as a vault member.

## Balance checks

On a Mac, a job reads the balance of a card from a merchant's own page through the archive's export browser, so all you
enter is the merchant, number and PIN. The merchants it can read, and those it cannot, are in the vault's registry; see
the [balance checker](jobs/balance-check/README.md) for what it does, its limits and how to install it.

## Logos

Each card shows its merchant's logo, or the merchant's initial when none was found. The vault keeps the logos with
its cards and the pages load them from it, so viewing a page asks nothing of any other site. The same Mac job finds
the logo of a merchant new to the vault within a pass or two of the card being added, whoever added it; see the
balance checker's [Logos](jobs/balance-check/README.md#logos).

## The demo

A demo has no vault, so it shows a read-only preview of made-up cards (`fixtures/cards.ts`):

```sh
npm run demo
```

## Its files

- `module.ts`: the server half: the vault's address for the page, and the privacy lines (`server/privacy.ts`).
- `viewer.tsx`: the page and its three tabs.
- `viewer/VaultFrame.tsx`: the frame; `viewer/address.ts`: the addresses it opens.
- `viewer/DemoPreview.tsx`: the demo's preview.
- `vault/`: the NAS server, store, agent tools, web app, backup, restore and deployment scripts.
