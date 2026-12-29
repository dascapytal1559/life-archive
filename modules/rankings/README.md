# Rankings

Tier lists, a board each: the owner's ranking of a board's items from S (best) to E (worst), beside the rankings of the
people he asked, side by side. The first board is Fish; a later one (films, say) is a board made with a command, data
and not code.

It is unfinished, so off in a new archive until it is switched on by name (`npm run modules -- on rankings`, then a
restart of the server).

## The page

Rankings, one level in the menu, with its own particle tier list for an icon. A board is one card:

- a column for each ranking, the owner's first ("You"), each headed by whose it is and the day it was ranked;
- its tiers down the side, best first, each tier's mark its letter drawn in particles, lit in the accent green at the
  top (green is "good") and fading to the muted ink at the bottom;
- in each column's tier, its items in the order they were placed. An item the ranker was torn on carries both tiers,
  the better first ("A/B"), and its few words when it has them ("about $70/kg");
- under the tiers, what each ranking has not placed yet.

The pointer on an item lights it in every column, so where the others put it is found at a glance. With more than one
board, a choice of board sits above the card, and the address names the board open (`?board=fish`).

On a desk each column has Edit, and the board has Add a ranking. Both open a sheet at the page's side. In it each item
has its tier (S to E, or – for not ranked), and once placed, whether it was torn with the tier above or below, and a
note. Each choice is kept as it is made, and the board beside it follows. Add a ranking takes a name and begins that
person's ranking with every item not ranked yet. A phone only reads, and so does the static demo.

## How a friend's ranking gets in

He enters it. She tells him hers (in person, in a message, on a screenshot of his board), and he uses Add a ranking,
types her name and picks a tier for each item. Nothing is asked of her: no account, no link, no app.

Why not a page she fills in herself: the archive runs on his Mac and answers only his own devices. A page for her would
need a second server reachable from her network, a door that writes into his archive from outside it, and a way to sync
the two. That is sharing between archives, a larger piece of work of its own, kept out of this module.

An agent can enter one too, with the command below.

## The command

`npm run archive -- rankings`, which the page's writes share their rules with:

```sh
npm run archive -- rankings                                   # every board, each ranking tier by tier
npm run archive -- rankings show fish                         # one board
npm run archive -- rankings add-board fish --name Fish        # a board, its tiers S to E (--tiers 1,2,3 for others,
                                                              # each once whatever its case, none with a "/")
npm run archive -- rankings add-item fish "King salmon" Trout # items added to a board
npm run archive -- rankings place fish "King salmon" S        # yours (or --by you)
npm run archive -- rankings place fish Mackerel A --between B # torn between A and B
npm run archive -- rankings place fish Cod D --note "about \$70/kg" --day 2026-12-04
npm run archive -- rankings place fish Cod C                   # moved: its note kept
npm run archive -- rankings place fish Cod C --note ""        # its note cleared (--between "" clears what it was torn with)
npm run archive -- rankings place fish Cod B --by Mira        # someone else's, begun the first time
npm run archive -- rankings unplace fish Cod --by Mira        # back to not ranked yet
npm run archive -- rankings remove-item fish Cod              # says what it would take out of the board and every ranking
npm run archive -- rankings remove-item fish Cod --apply      # and takes it
npm run archive -- rankings remove-ranking fish --by Mria --apply # a ranking begun under a name typed wrong
```

`--day` is the day the ranking was ranked (the day of its first place unless given). A place moved keeps its note, and
the tier it was torn with while its tier stays (a new tier drops it, as on the page); `--note ""` and `--between ""`
clear one. `remove-item` and `remove-ranking` say what they would take out and change nothing without `--apply`. "You"
(any case) is the owner's own ranking, never a person's name. `check-data` names a place whose tier its board has not,
one torn with a tier that is not beside its own, and a place in a ranking never begun.

## What it keeps

`rankings.sqlite`, in the module's folder in the archive: `board` (its key, name and tiers, best first), `item` (a
board's items, each name once whatever its case), `ranker` (the owner, who has no name, and each person by name),
`ranking` (a ranker's ranking of a board and the day it was ranked) and `place` (an item's tier in a ranking, the tier
beside it that it was torn with, its note, and its order in its tier).

Privacy (`server/privacy.ts`): the tier lists are open; the rankers' names are personal and go to the privacy check
(`guardNames.ts`), so a public page or demo never shows one; the notes are held back from anything public. The routes
answer the archive's own pages only, the page offers its writes on a desk alone, and the demo writes nothing.

## Its files

- `package.json`: its manifest: its name, what it tracks, its mark (unfinished), its page, and `npm run demo`.
- `wire.ts`: its id, its routes' addresses and the shapes both halves share, and how a torn place is written ("A/B").
- `module.ts`: its server half: its database, routes, command, check-data, made-up data, privacy and demo.
- `server/store.ts`: its database and every rule of a board, an item, a ranker, a ranking and a place.
- `server/http.ts`: the page's routes: the boards, and a place, an item and a ranking written.
- `server/commands.ts`: `npm run archive -- rankings`.
- `server/privacy.ts`: what of it is open, personal and held back, and its guards.
- `guardNames.ts`: the rankers' names, handed to the privacy check.
- `fixtures/rankings.ts`: a made-up Fish board, a dozen fish ranked by the owner and by a made-up friend.
- `viewer.tsx`: its page half: its page, its icon and its one view.
- `viewer/RankingsView.tsx`: the page; `viewer/Board.tsx`: a board drawn; `viewer/Editor.tsx`: the sheet's editor and
  Add a ranking; `viewer/answer.ts`: the boards fetched and written; `viewer/dots.ts`: a tier's letters as particles;
  `viewer/rankings.css` and `viewer/rankings.tokens.css`: its look and its own values.
- Its tests: `module.test.ts` (it loads, its made-up data, its guard), `server/store.test.ts` (the rules),
  `server/http.test.ts` (the routes), `server/commands.test.ts` (the command) and `viewer/RankingsView.test.tsx`
  (the page).

## Trying it

```sh
npx vitest run modules/rankings        # its tests
npm run testing-data -- /tmp/life-archive-rankings
LIFE_ARCHIVE_DATA=/tmp/life-archive-rankings LIFE_ARCHIVE_URL=http://127.0.0.1:4651 npm start
```

Then open <http://127.0.0.1:4651/life-archive/rankings>, on the testing data alone.
