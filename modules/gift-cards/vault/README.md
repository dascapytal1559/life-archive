# Gift card vault

The shared part of [Gift Cards](../README.md), served by Tailscale Serve at `/gift-cards/` on one NAS.
The same app handles balances, spends, expiry, barcodes and attached pictures and PDFs in the console and on a phone.
Installing or updating an archive does not deploy the vault or copy its data.

| Part | What runs |
|---|---|
| `server.py`, `store.py` | Web page, API and SQLite store, Python standard library only |
| `merchants.json` | The registry of merchants, served at `/gift-cards/api/merchants`: how each one's balance is checked, or that it is typed by hand, and its own website (`site`), where its logo is looked for |
| `agents.py` | Separate MCP endpoint for members at `/gift-cards/mcp` |
| `web/` | Vite and React, built before deployment; barcodes read from a card's files and drawn in the browser |
| `deploy.sh`, `update.sh`, `before_deploy.py` | Local build and upload, checked backup and code replacement |
| `install.sh` | First container and Tailscale Serve mapping on the NAS |
| `backup.py`, `restore.sh` | Nightly copies and recovery |

## Access

- Only `GET /health` is open. It checks that the store can be read. Every other route requires a member's
  Tailscale login from Serve. A tagged device has no login. Do not expose the socket through another proxy.
- `MEMBERS` in `config` on the NAS ([example](config.example)) is read on each request. Members see and change
  every card: the owner field is a label, not a permission. The browser can write only from the configured origin.
  The archive can frame the page on loopback and on the same tailnet. Other apps on the same NAS web origin
  could call the vault as a member, so only share that origin with trusted apps.
- A card's page shows its number, PIN and claim link as it opens. The trail records that as a reveal under the
  member, once each time the page is opened, and again when the card changes while it is open, since its code may have
  changed too. Coming back to a page left open records nothing. The list shows no code.
- An MCP client acts as its device's member. It can add and change cards whole, PIN included, and read codes, PINs,
  claim links and attachments, each reveal logged under that member. Only `reveal_card` gives a PIN back; the trail
  records that a PIN was set, not what it was. The archive's own agents do not connect to the endpoint through the
  module.

## Barcodes

A card's page shows a barcode to scan, worked out in the browser from the card's own pictures and PDFs, which it
lists under Attachments to open whole. The page reads every barcode in them (zxing-wasm;
PDF pages drawn by pdf.js), with the reader's WebAssembly served by the vault itself, never from elsewhere.

- When a file's barcode holds exactly the card's number as plain text, the page draws that barcode again, in the
  file's symbology, large and sharp.
- When it holds something else, such as the number and the PIN, the page shows it as printed, cut from the file.
- A card with no picture or PDF draws a barcode from its number only when the registry gives its merchant a `barcode`
  rule, written once real cards of that merchant proved how its barcode is made: the symbology (`draw`), the card
  number's length (`digits`), the start of the numbers it is known for (`starts`), the fixed `front` part the till
  reads before them, and the start of a card number saved with a front part already on it (`wholeStarts`). Coles and
  Coles Group & Myer have one. A Coles till refuses the 17-digit number alone and reads one Code 128 barcode of 30
  digits: 9801935396600, then a number starting 627340. All 30 digits saved as the number are drawn as saved. A
  17-digit number starting otherwise, such as 627335, gets no barcode, as no front part for it is proven. The page
  shows the digits under the bars, for staff to type in, and for a number it cannot build from, says what to add.
- Any other card with no picture or PDF, or one whose files hold no barcode, shows no barcode: `barcode_format`,
  which the store fills in with Code 128 for any number, is not used to draw one.

## Balance checks

The registry marks a merchant `auto` when the Mac's [balance checker](../jobs/balance-check/README.md) can read its
balance. For such a card the vault keeps when it was last checked, the state of the last try and the words it left
(`check_state`, `checked_at`, `check_asked_at`, `check_words`; the words never hold a number or PIN).

- `POST /api/cards/<id>/check` (the page's Check now) asks for a check ahead of the weekly one.
- `GET /api/checks` lists the cards due and the cards of merchants that are not `auto`, with no secret in either (a card is due a week after a balance was read, a day after a check that stopped);
  `?card=<id>` adds one card whether due or not.
- `POST /api/cards/<id>/reveal` with purpose `check` gives the number and PIN to the checker only, logged as given to a
  balance check; `POST /api/cards/<id>/checked` records the outcome, counted once per `client_id`.
- These two writes, and a logo below, are the only ones accepted with no `Origin`, and only as `application/json`:
  the checker is a program on a member's device, not a browser. Every other write still needs the configured origin.
- Editing a card's number or PIN clears a `rejected` state so the next check tries them.

## Logos

The checker's Mac also finds each merchant's logo ([Logos](../jobs/balance-check/README.md#logos)); the vault keeps it.

- `GET /api/logos` gives each card's merchant name, made plain (lowercase letters and digits), with its logo's SHA-256;
  `GET /api/logos/<sha256>` gives the PNG, which the browser may keep, as its address never changes.
- `GET /api/logos/wanted` lists the merchants a logo is still wanted for: never looked for, or none found 30 days ago.
  A merchant is its registry id, so its names share one logo, or the plain name of one the registry lacks.
- `POST /api/logos/<key>` with `png` (base64) and `source` keeps a logo; with neither, that none was found. Only a PNG
  of at most 40 KB and 512 px a side is kept, as the page shows it at the vault's own address. Like the checker's two
  writes it is accepted with no `Origin`, only as JSON.

## Deploy

Run from the checkout root after `npm ci`. The deployment machine needs SSH access to a QNAP NAS with Container
Station, Tailscale Serve and curl. Set these in the deploying checkout's `.env.local` or export them for the command:

```
GIFT_CARDS_URL=https://wallet.example.ts.net/gift-cards/
GIFT_CARDS_NAS=wallet-host
GIFT_CARDS_DIR=/share/example/gift-cards
```

Use the NAS's actual HTTPS Serve URL, SSH alias and absolute app directory on the volume containing `.qpkg`.
Only the URL belongs on the other archives. Keep `config`, the store and the backups outside every checkout.

**Update a running vault:**

```sh
sh modules/gift-cards/vault/deploy.sh
```

The build uploads only the server, scripts, configured origin and built page. The update checks the running mount,
health, origin and member list, then uses the running vault's SQLite backup and verifies the attachments before
replacing any live code. It restarts the same container without changing its mounts, members or Serve path.
On successful health check it removes the temporary `before-deploy` copy. On failure during replacement it puts
the previous code back and retains that copy. Check the service and resolve any interrupted `.deploy` or
`before-deploy` before another attempt. Never clear the store to retry a deployment.

**First installation only:** Reserve UID 1915 and group 100 for the service. Create the app directory and a
private `config` there with the intended members. Check that `/gift-cards` is free and the NAS account may
publish it using Tailscale Serve. Run `sh modules/gift-cards/vault/deploy.sh install` once. It requires absent
store and backup folders. Do not run it to repair an existing installation.

The server uses a pinned Python image, read-only root, no network or capabilities, `no-new-privileges`, 128 MB,
64 processes and half a CPU. Only its own user and root may open `run/vault.sock`. The NAS host's baseline,
`/gift-cards/health` read and `gift-cards-dated` backup watch belong to the host's monitoring, not this deployment.
Keep the baseline in sync with any container change. The watch alerts when the latest nightly copy is over 26 hours old.

## Data and recovery

Beside the `gift-cards` app folder, `gift-cards-store` (mode 700) holds `vault.db` and `files/` (attachments and
logos, each under its SHA-256). Card numbers and
PINs are stored as entered, protected by filesystem permissions. Removing a card hides it but keeps the row,
spends and trail. The trail records that a secret changed, not what it was.

At 03:10 by the NAS clock the server writes `gift-cards-backups/<date>/` on the same disk (30 nights,
unchanged files hard-linked). Run `sh restore.sh <date> <empty-private-folder>` in the NAS app directory for a
separate recovery. `sh restore.sh <date>` **replaces the live store**, keeping the previous one inside the store
under `before-restore-<time>`. A retained `before-deploy` may replace the date. Treat every recovery copy as secret.

## Check on made-up stores

From the checkout root, with Python 3.12 or later on a Unix system:

```sh
npm run test:vault -w modules/gift-cards
npm run build:vault -w modules/gift-cards
```
