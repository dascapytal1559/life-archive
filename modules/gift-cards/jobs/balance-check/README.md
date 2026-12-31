# Balance checker

A Mac job that reads a gift card's balance from the merchant's own page, so the vault needs only the merchant, number
and PIN. Today it knows one site: Coles' group on giftcards.com.au (Coles, Coles Group & Myer, Kmart, Target,
Liquorland, First Choice, Vintage Cellars). The vault's registry (`../../vault/merchants.json`) says which merchants
are `auto`; the others stay by hand, and the job tells you once about a card it cannot check.

```sh
npm run module -- gift-cards check [--card <id>] [--look <merchant>]   # one pass; --look only reads a page's form
npm run module -- gift-cards install     # launchd, every 15 minutes (macOS; on Linux run `check` from cron)
npm run module -- gift-cards uninstall
npm run module -- gift-cards status
```

## One check

A pass takes the export browser's hold (waiting at most 2 minutes), reveals the number and PIN into memory (logged by the
vault), opens the recipe's page, confirms no other program is connected to the browser, types the number and PIN into the
boxes on the exact origin and path, ticks the robot box once, presses the button once, reads the balance, expiry or
refusal, clears them and tells the vault. It never tries again after a refusal, never solves a puzzle, and uses no
stealth plugin or changed user agent. When you pressed Check now in the last 15 minutes, a puzzle is asked of
you on your phone, and shown in the browser's window too, for 10 minutes (docs/data.md's "A stop on your phone");
otherwise the card is marked needs-you.

A check that stops at the form, before anything is typed, logs one line of what the page was: its address without a
query, the names of its text boxes and buttons, and its robot box (`none`, `unticked`, `ticked`, `puzzle`, or `unread`
when it could not be read), with every run of four or more digits taken out. The log is `gift-card-balance.log` in the
archive's logs folder (`~/Library/Logs/LifeArchive` on a Mac). Its outcome says which stop it was:

- **`error`**, "did not appear in time": after a minute the page still had no text box and not the recipe's button. The
  site was slow, or its bot check held the visit, which it does at the form's own address. The recipe is not in doubt.
- **`site-changed`**: a form is there under other names, a part or the robot box is missing, or the site sent the page
  to another address. The recipe needs a look, and the line holds what it needs.
- **`blocked`**: the page's own words say so.

## Limits

Per site: 60 seconds apart, 6 an hour, and a 24 hour pause after a block or two system errors in a row (a form that
did not appear is one). Per card the vault asks again a week after a balance was read, a day after a check that
stopped, and at once on Check now (also asked by adding the card). The Mac also never checks a card twice in a day unless asked. The state (`balance-check/state.json` in the archive's folder) holds these and no secret.

It tells you only for needs-you, rejected, site-changed, and a card of a merchant a recipe could be built for or one the
registry lacks; by-hand merchants are not mentioned.

## Logos

The vault's container has no network, so after each scheduled pass (not `--card`) the job finds logos for it
(`logos.ts`). It asks the vault which merchants want one (`GET /api/logos/wanted`: a name and the registry's site,
nothing of any card), and for at most 5 of them:

1. The merchant's website: the registry's `site`, or for a merchant the registry lacks, the official website Wikidata
   gives a business of exactly that name: one with an industry, so a city, game or show of the name is passed over;
   an Australian one first, and its Australian site first. A registry row with `site: null` keeps its initial.
2. The larger of the site's `/apple-touch-icon.png` and Google's icon service's copy of the site's icon, at least
   32 px, as PNG, JPEG, WebP or GIF (never SVG).
3. That picture as a 128 px square PNG, sent to the vault (`POST /api/logos/<key>`, no Origin, as JSON).

When nothing is found the vault is told so and asks again 30 days later; when a site or Wikidata does not answer, the
merchant waits for the next pass. A logo once kept stays. The log says what each pass found.
