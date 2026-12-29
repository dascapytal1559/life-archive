# Skins: tokens, parts and the seam

How the console's pages take their look, so that another look is one stylesheet and no page's code changes. The
states of a control are prescribed (what is open, chosen, focused); its looks are not. The states come from a
headless library through a seam; the looks from a skin's tokens.

## Tokens

A skin is a set of names with values: `viewer/skin/console.tokens.css` is the Console skin, for its two looks, under
`[data-skin="console"]` and `[data-skin="console"][data-theme="dark"]`. The console's root carries both attributes
(`viewer/console/Console.tsx`), so every part inside it reads them, a popup in the browser's top layer too.

| Names | What they are |
|---|---|
| `--c-page`, `--c-rail`, `--c-surface`, `--c-surface-2` | The surfaces: the page, the rail, a card or popup on the page, a fill a step off it |
| `--c-text`, `--c-muted`, `--c-faint`, `--c-disabled` | Text, secondary text, the faintest words (each at least 4.5:1 on the page, a surface and a card), and a control that does nothing yet (paler, so it looks off) |
| `--c-line`, `--c-line-2` | A hairline, and a stronger one (a control's edge) |
| `--c-accent`, `--c-accent-soft`, `--c-accent-line` | The one accent, its tint for a fill, its line for an edge |
| `--c-out`, `--c-mild`, `--c-in`, `--c-treated` and their `-soft`, and `--c-unjudged` | What a value says of itself: out of range, mildly out, in range, treated, not judged |
| `--c-blue`, `--c-teal` | Two more hues, for a second and third kind beside the accent |
| `--c-series-1` to `--c-series-8`, `--c-series-other` | A split chart's parts, in their slots' order |
| `--c-sans`, `--c-mono` | The faces |
| `--c-touch` | How big the area a finger can press is each way on a touch screen for a common action (44 px, Apple's 44 × 44 pt): the area, never the control drawn ("Touch" below; `viewer/ui/touch.css`) |
| `--c-touch-small` | The same for a rare action, and how tall a common one's area is at least where room up and down is scarce (28 px, Apple's least; it clears WCAG 2.2's 24 × 24) |
| `--c-size-2xs` (10 px) to `--c-size-5xl` (26 px), `--c-size-display` (40 px) | The sizes of type; `--c-size-base` (14 px) is the console's body. Nothing he reads is under `--c-size-xs` (11 px); `--c-size-2xs` is for incidental marks alone (a face's initials, a "+31") |
| `--c-radius-2xs` (2 px) to `--c-radius-xl` (14 px), `--c-radius-pill`, `--c-radius-round` | The corners; `--c-radius` (8 px) is a control's |
| `--c-shadow`, `--c-shadow-pop`, `--c-shadow-side` | Depth: a card on the page, a popup over it, a drawer at its side (a sheet may list `--c-shadow` among other shadows, so a look without one sets it to `0 0 transparent`, never `none`) |
| `--c-dur-fast`, `--c-dur`, `--c-dur-slow` | How long a change takes |
| `--c-ease`, `--c-ease-out`, `--c-ease-settle`, `--c-ease-linear` | How it eases |
| `--c-dur-pop`, `--c-pop-opacity`, `--c-pop-transform` | How a popup comes and goes: over how long, and from how faint and what shape (the console's appear and vanish: no time, nothing to come from) |
| `--c-dur-sheet`, `--c-sheet-opacity`, `--c-sheet-slide` | How a sheet comes and goes: over how long, from how faint, and from how far off its edge (the console's: no time) |
| `--c-dur-slide`, `--c-dur-settle`, `--c-ease-slide` | How a list put in another order moves: the others making way for a dragged one, a drop or a key's move settling, and how both ease (the rail's pages) |
| `--c-dur-press`, `--c-dur-release`, `--c-ease-release`, `--c-press-scale` | Feel, every day: how fast a press goes down, how long it takes to come back and how it eases home, and how far it sinks (the console's: 2%, calm) |
| `--c-dur-mark`, `--c-ease-mark`, `--c-mark-lag` | Feel, every day: the mark of the current one of a row going to another, and how much longer its trailing edge takes than its leading one (the console's: none, so it glides and stops) |
| `--c-ease-reward`, `--c-dur-reward`, `--c-reward-from` | Feel, a reward: what arrives goes past its place and comes back, over how long, from how small. Only for a thing the owner has named a reward ("Feel", below) |
| `--c-wait-opacity`, `--c-dur-turn` | Waiting ("Waiting", below): how faint what is held while it waits is drawn, and how long a control at work takes to turn its ring once |
| `--c-strip-fade`, `--c-strip-run`, `--c-strip-step-from`, `--c-strip-spent` | A strip that scrolls sideways: how far its edge fades when more lies that way (with a mouse, beside the button), over how much scrolling the fade and its button come in, from how small the button grows, and how faint a spent one is |

**The console's side room** is two more names, layout and not a skin's, set on the console's root (`.console` in
`viewer/console/console.css`) and read by everything inside it, a sheet in the top layer too: `--console-gutter`, the
surface's side room (28 px on a desk, 12 px on a phone), and `--console-inset`, a box's inner side room (18 px on a
desk, 12 px on a phone). A page, a module's included, that puts its words or its boxes at the surface's edge takes
them, never a pixel count of its own, so a phone's few pixels are cut in one place: a card's words start 25 px in.
What a card holds starts at the inset too, on its title's edge: a flush card's head and a table's rows take it as a
plain card does, and so does whatever a page lays in a flush card (the Location page's legend, lists and details).
Above and below what it holds a box has the same room, 16 px at every width: a card, a flush card's head (its title
in the middle of its band), a KPI and a module's own cards. What a card holds ends on its last line, with no room of
its own under it (a list of facts drops its last line's, as it drops its first's above).
Beside them is `--console-gap` (20 px at every width, so wider than the inset: two boxes stand further apart than a
box's words stand from its own edge), the room between two boxes, side by side or one over the other: a page that
lays out cards takes it for every gutter, as the console's own stack of blocks and its rows of cards do, so no two
gaps on a page differ (every page's were 20 px down the page and 16 px across it).
Friend map's page is a document of its own and cannot read them; its `--page-gutter` and `--page-inset`
(`page/src/app/base.css`) are the same two numbers.

**The console's frame** (`viewer/console/frame.css`) is where a page's content sits on the surface, the same on every
page and every tab, so nothing moves when a tab is switched: the gutter at both sides, the first box `--console-top` under the
tabs' line (28 px, 20 px on a phone), and a column as wide as the window allows up to `--console-column` (1,440 px of
content), which then holds and sits in the middle, the room left over shared by its two sides. A laptop's window is
filled; a wide screen's columns and figures do not drift apart. The tabs start on the column's left edge at every
width. A page takes the frame by doing nothing: the shell lays every view in it. Six more names, layout as the side
room's are, set beside them:

| Name | What it is |
|---|---|
| `--console-top` | The room from the tabs' line to a page's first line: a view that fills its area and is a page to read takes it as its own top padding |
| `--console-column` | The widest the column of content runs |
| `--console-frame` | The column with its two gutters: the `max-width` of a box that holds a page |
| `--console-side` | The room beside the column on a box as wide as the surface (the gutter, more on a wide window): the side padding of a row or a list that spans the surface and scrolls by itself |
| `--console-columns` | The grid's twelve columns, for `grid-template-columns` |
| `--console-measure` | The longest a line of running text runs: about 72 characters (60 `ch`, the width of a zero, which letters fall short of) |

- **A view that fills its area** (`fill` in the registry) has the whole of it and places itself. One that is a page
  to read all the same (the calendar, an open table) puts `console__column` on its root, lays its side room inside
  with the gutter and starts its first line `--console-top` down; one whose root scrolls by itself (the list of tables) keeps the whole width for its scroll bar and
  takes `--console-side` for its side padding. A canvas (a map, the photos' cloud, friend map's page) keeps the whole
  window, what floats over it the gutter in from its edges, and what stands above it (the Inspirations map's bar,
  search and chips) in the column. A page of panes (the Journal) keeps its panes: each is a box with its own inner
  room, as the rail is.
- **The grid** is twelve columns, a `--console-gap` apart. A row of boxes is `c-grid`, each box the whole row unless it
  says how many columns it spans (`c-span-8` and `c-span-4` for a main column and a side one, `c-span-6` twice for
  halves, `c-span-4` three times for thirds; `c-span-3` and `c-span-9` too); a page whose layout needs rows and places
  of its own takes `--console-columns` and `--console-gap` in its own sheet (the Location page, Fitness, the
  calendar's day, AI usage). So every page's columns split at the same places and a row's boxes end level. No page
  writes a split of its own (`2fr 1fr`, a fixed side column). On a phone every box is the whole row.
- **Running text** stops at `--console-measure` whatever the column's width: a paragraph, a note, a page's opening
  line. A table's cell, a card's fact and a label are not running text.

**The console's parts** (`viewer/console/blocks.tsx`, `blocks.css`; a module through `sdk/viewer.ts`) are what a page
draws its surface with, one of each, so a card, a chart and a table look the same on every page. A page takes the part;
it does not draw a box, an axis or a table of its own.

- **The card** is `Card`: a 1 px line of `--c-line`, corners of `--c-radius-xl`, the console's inset inside it
  (`--console-inset`) with 16 px above and below what it holds, no shadow, and the console's gap (`--console-gap`)
  between it and the next. Its head is its title and a word at the right, with no rule under it. A card is `flush`
  only where what it holds runs to its edges (a table, a map, a picture): then it has no inset of its own, and its head
  is ruled, the rule being the top edge of what runs under it. A box of a page's own that is a card with no head (a
  test's result, an item with its picture, a tile, a change) carries the card's class, `card`, and `card--flush` with
  it where its picture runs to its edges, and lays out only what it holds. A card's line never says a status: that is
  a badge inside it, or the name of the group it is in.
- **The chart frame** is `BarChart`'s, and any chart a page draws for itself takes it: a value scale at the left
  (nought and up to three round values, whole numbers for a chart of counts), a light line of `--c-line` across the
  chart at each and an axis of `--c-line-2` at nought, the bars standing on the axis, and under them names through the
  whole range (every bar's where they fit, else every few counted back from the latest; a narrow chart drops every
  second). Time runs old to new, left to right. Every label of an axis, a value on the scale, a date under it or an
  hour over a night, carries `c-axis`: the text face at `--c-size-xs`, `--c-muted`, figures of one width, never
  capitals or the mono face. Its bars are at least the height the page gave it (`--chart-least`: `BarChart`'s
  `height`, 150 px unless said, and no more than 120 px on a phone); in a card taller than it (a card in a row of the
  grid is as tall as the tallest beside it) the bars grow to fill the card, so no card is left half empty. (AI usage
  keeps T3's look, its scale at the right; the Fitness activity page's chart keeps its own labels.)
- **The table** is `Table`, and for a table of thousands of rows `VirtualTable`, which has the same header: the
  columns' names as they are written (no capitals, no mono face) at `--c-size-md` in `--c-muted` on a band of
  `--c-surface-2`. A row of one line is 34 px tall in both; a `Table`'s row that holds more (a name with its id under
  it, a note that wraps) is as tall as that takes, with the same 7 px above and below, so there is nothing to choose.
  Rows are on hairlines of `--c-line`, and a table's first column starts at the card's inset, where the card's title
  does, so a table sits in a `flush` card. On a phone a `Table`'s header goes and each row stacks: its first cell
  leads, and each cell after it stands beside its column's name (the cell's `data-label`), so a stacked row still says
  which value is which; a cell with nothing in it is left out.

**Numbers and words** are written one way on every page, so a figure, a length of time or a label reads the same
wherever it is.

- **The number face is for digits, never for words.** `--c-mono` keeps a column of figures in line; a word set in it
  is spaced apart and reads as code. A value is written through `Figures` (`viewer/console/figures.tsx`; a module
  through `sdk/viewer.ts`), which puts each run of digits in the number face (`c-num`: "12:28", "1,234.5", "91%",
  "2026-11-16" are one run each) and leaves every word, a unit among them, to the text face around it. So "7 h 53 min",
  "2:42 am", "just now" and "Updated 9 Dec 2026, 1:52 am" are each right by one rule, with no one saying which is a
  number. The blocks do it themselves: a `Kpi`'s value, a `Card`'s aside, a `Facts` value, and a `Table`'s cell in a
  column marked `mono`. A page sets `font-family: var(--c-mono)` only on what is digits alone (a count beside a
  heading, a week's number) or is code (an id, a path, a key).
- **A unit is small beside a big figure.** `Figures display` is for a figure at display size (a KPI's, a card's
  leading figures): each unit is `c-unit`, small and quiet beside its digits, and a value with no digit in it is words
  at the figure's size ("never").
- **One length of time:** "7 h 5 min", "45 min", "2 h", "41 min 2 s": a space before each unit, no nought before a
  digit, and a part that is nought left out. `durationText` (`src/time.ts`, through `sdk/wire.ts`) writes it; a module
  with its own (Fitness, to the second; Habits' weekly targets, in minutes) writes the same form.
- **One date and one time of day:** "9 Dec 2026" (`dateText`) and "1:52 am" (`timeText`), an instant the two with a
  comma between. A day is never written "09 Dec".
- **One label** is `c-label`: the text face at `--c-size-sm`, weight 500, `--c-muted`, written as a sentence, never in
  capitals or spaced out. It is what a KPI's label is, and what stands over a group on a page (a section of Medical's
  results, an owner's tables, a day's links and photos). A label beside a chart is `c-axis`, above.
- **Two weights of emphasis:** 600 for a heading and for words made strong, 500 for a label and a row's leading
  value, over the body's 400. The console gives a heading and a `strong` 600 where a page gives none
  (`console.css`), so nothing is the browser's 700.
- **One job for each colour.** The accent (`--c-accent`) says what is on (the page and tab he is on, today, a switch)
  and what is good (connected, in range, met). It is not for how much there is, for what can be edited, or for a
  button that takes something away: those are quiet ink, and a deletion `--c-out` under the pointer. How much is one
  hue on both calendars (`--cal-much`, `viewer/console/calendar/calendar.tokens.css`): a wash under a month's day,
  which holds words, and a fill of a year's small square.

(The Fitness activity page, AI usage, Journal, Photos, the Inspirations map and friend-map's page keep their own type,
as they keep their own looks.)

A module's own palette (Health's categories, a playback's trail) is a token file beside the module,
`modules/<id>/viewer/<name>.tokens.css`, under the same two selectors, imported by the module's page. A token file
holds names and nothing else.

**To add a skin:** write one file that sets these names again under `[data-skin="<its name>"]` (and its night look
under `[data-theme="dark"]`), import it beside the Console skin's, and set the root's `data-skin`. No part's
stylesheet and no page's code changes.

**The second skin is friend-map's page** (`modules/friend-map/page/src/friendMap.tokens.css`): one block,
`[data-skin="friend-map"]`, on the page's own root (`<html data-skin="friend-map" data-theme="dark">`; the page is a
document of its own, framed by the console). It sets every name above to the page's values and has no day look: the
page is night only, by the owner's choice. Beside them it sets the page's own names, `--fm-…` (its serif, the pair's
colours, its grounds and shadows, each view's own timings), as a module's token file does. Its sheets
(`page/src/app/`, `page/src/demos/`) are held to the rule below like any other; `friendMapSkin.test.ts` holds the
skin to every name the Console's file sets, so a part of the seam drawn on that page never meets an unset name. A
part of the page may set a name again for its own subtree where its colour is worked out at run time: the person
panel sets `--c-line`, `--c-surface`, `--c-surface-2` and `--c-accent` from the colour the owner picked
(`demos/sheets/panel-night.css`), so everything inside it, a popup too, takes the panel's look by itself.

## The rule, and its ratchet

A stylesheet that is not a token file writes no colour, typeface, size of type, corner, shadow with depth, duration
or easing outright: each is a token. Lengths of layout (a column's width, a gap, a border's width, a ring or
hairline drawn as a shadow with no blur) are the sheet's own, and so is a mix of tokens
(`color-mix(in srgb, var(--c-blue) 14%, transparent)`), which follows the skin, and a colour function whose every
argument is a token or an element's own custom property, with a number at most for its fallback
(`oklch(var(--cal-face-lightness) var(--cal-face-chroma) var(--face-h, 200))`: a person's hue, the skin's lightness and
chroma); a number written among its arguments (`oklch(0.9 var(--c) var(--h))`) writes a colour outright. A token's fallback is read like any
other value: `var(--zone, #888)` writes a colour outright, `var(--zone, var(--c-faint))` does not.

`npm run token-lint` (`tools/checks/tokenLint.ts`, run by `npm test`) holds every tracked stylesheet to it. The
sheets that bypassed the tokens when the rule came in (16 November 2026) are listed in `token-bypasses.json` with how
many of their declarations did: a listed sheet may not add one, the check asks for its ceiling to be lowered as it
is converted, and for it to leave the list at none. A new sheet starts at none. The list is its owner's: the core's
sheets are in the one at the repository's root, and each first-party module's in the one in its own folder
(`modules/<id>/token-bypasses.json`), with paths from there; a module with no list has no sheet that may bypass one.

```sh
npm run token-lint                        # the repository against the ratchets
npm run token-lint -- viewer/viewer.css   # each bypass in a sheet, by line and kind
npm run token-lint -- --counts            # every sheet's count now, as each ratchet's JSON, under its file's name
```

A value with no token on the console's scale (a 12.5 px size, a 7 px corner) is not given a step of its own there to
pass the check. It stays on the ratchet until it is moved onto the scale or the scale is given a step that other parts
will share. A module's own token file is where a value only that module draws is kept (a playback's trail and the
length of its pulse, the corner of a photograph's tile): it is still a token, so another skin sets it again.

## Touch

On a touch screen a control is drawn exactly as at a desk: the same size, in the same place, its row as tall. What a
finger needs is the area it can press, and that grows unseen, to one of the skin's two sizes (the captain, 3 December
2026: "Common actions 44 sounds fine, but rare actions can be small"):

- **A common action's: `--c-touch` each way (44 px).** The default, and what an action is when in doubt.
- **A rare action's: `--c-touch-small` each way (28 px), and never more.** A rare control leaves the room round it to
  what is common. It is also how tall a common control's area is at least where room up and down is scarce: rows that
  touch or sit close, a bar, a strip (the captain, the same day: "Rare controls and vertical scarcity gets 28"). No
  row is grown and no space added to reach 44 px there.

Common or rare is what the action is, by the first of these that fits:

1. A wrong tap costs more than one tap to undo: common.
2. It moves him through what he came for (a page, a tab, a view, back, close, next and previous, a row or a card that
   opens): common.
3. It is the page's main action, or it is pressed again and again: common.
4. What is left is rare: an option or a filter set and left, a tip, a credit or a source's link, a second way to what
   a full-size control on the same screen does, and editing or upkeep on a phone.

Not sure: common.

The seam's one sheet, `viewer/ui/touch.css`, owns the area: under `@media (pointer: coarse)` each control that holds
one has an unseen box, its `::before`, as much larger than the control as the control falls short of its size, which
takes the press for it. Nothing is drawn and nothing moves, so a page looks the same under a finger and under a
mouse. (A control grown to 44 px instead looks right on the page it was tried on and breaks the others: on 3 December
2026 that made the Habits page's check boxes 44 px squares.)

What holds an area, and how it says its tier:

- **A control of the seam's** (a button, a toolbar's button, a segment, the button of a menu, a popover, a choice or
  a pick list, a link of a row of links, a fold's line, a chip's ✕, a sheet's ✕ and a confirmation's two buttons)
  holds a common one as it is. `touch="rare"` on the control (`Button`, `ToolbarButton`, `Segmented`, `Menu`,
  `Popover`, `Choice`, `PickList`, `ChipsPicker` for its ✕s, `Disclosure`) makes it the small one. The seam's `Tip` is
  always rare; a sheet's ✕ and a confirmation's buttons are always common (closing, and the action it asks for).
- **Anything else of a page's own that is pressed** (a link, a stop of a set, a label round a field) holds one once it
  says `data-touch="common"` or `data-touch="rare"`. Until it does it holds none, and is as big as it is drawn.

What a page's sheet does and does not do:

- **It sizes nothing by the pointer.** No rule under `@media (pointer: …)` or `(hover: …)`, of either answer or bare, sets a
  width, a height, a padding, a margin, a border, a size of type, a line height, a gap, a display or a position, or a
  custom property any of those is worked out from (`--box: var(--c-touch)` read by `width: var(--box)`). A
  page laid out differently on a phone is laid out by the width (`@media (max-width: 899px)`), which is layout and
  says what it is. The one size any sheet may set by the pointer is a text box's type at `--c-size-xl` (16 px), under
  which an iPhone zooms the page in on the box.
- **It gives an area no size of its own.** An unseen area is as big as a tier says: a page's own (for a control that
  is not the seam's and cannot say `data-touch`) is sized by `var(--c-touch)` or `var(--c-touch-small)`, never by a
  length written out (`inset: -8px`, `width: 40px`).
- **It narrows the area where controls sit closer than their areas, and never widens it.** An area must not lie over
  a neighbour, or it takes the presses meant for the neighbour's edge: of two that overlap, what is painted on top
  takes them, which is the later of two that are both positioned, and otherwise the positioned one, whichever comes
  first. A seam control is `position: relative` on a touch screen, so its area lies over a neighbour that is not
  positioned on either side of it. `--touch-inline` (side
  to side) and `--touch-block` (up and down) say how far the area may go that way, and every control in what says it
  inherits it. A group whose controls sit a gap apart says half the gap (`gap: 6px` and `--touch-inline: 3px`; both,
  where they wrap into rows), so two areas meet in the middle of it; one whose controls touch says `0px`, as the seam
  does for a segmented control and a row or column of links. Each has a word for one side alone
  (`--touch-inline-start`, `--touch-inline-end`, `--touch-block-start`, `--touch-block-end`), and what one side may not
  take the other takes where it may: of two buttons that touch, the first says `--touch-inline-end: 0px` and grows
  away from the second. A reach is counted from inside the control's own border, where the area is placed: a control
  with a 1 px edge that says `3px` reaches 2 px past it.
- **Saying a reach up or down says room that way is scarce**: the control's area is then 28 px tall at least
  (`--c-touch-small`), where a common one's is 44 px otherwise. A row that is itself what is pressed (a moment of the
  day, an event of the week) says `data-touch="common"` and a reach as far as its own room goes; where its rows sit
  closer than 28 px apart, the page's layout at the phone's width gives each that much and no more. Side to side
  there is no such leave: a common control left under 44 px wide is given room by the layout at the phone's width
  (a short tab's `min-width`), never a size by the pointer.
- **It keeps an area inside its own row.** A later row that is positioned lies over an area that reaches down into
  it, and takes its presses: the area goes up over the room that is its own row's, and down no further than where the
  next begins (`--touch-block-end`).
- **It leaves a control's `::before` alone**, or knows it has drawn over the area (its own `inset` wins, and the area
  is then what it draws, as the console's tabs' fill is): a control's mark or fill goes in its `::after`, or in an
  element of its own.
- **It says `position: static` for a control that stretches a pseudo-element over what is round it** (a card opened
  by a button whose `::after` covers the card): on a touch screen every control is `position: relative`, at no
  weight, so the area is placed in it.
- A control that cannot act has no area beyond itself. One that clips what it holds (`overflow: hidden`, for an
  ellipsis) clips its area too: put the ellipsis on an element inside it (a table's chip, a habit's name).

Two checks hold this. `npm run touch-lint` (`tools/checks/touchLint.ts`, run by `npm test`) holds every tracked
stylesheet to the first two: no box sized by the pointer, no unseen area with a length of its own. The declarations
that do either are listed in `touch-sizes.json`, each by its sheet, its selector and its property, with why its sheet
may (an option of a list he opens; Friend Map's own page, from before the rule): one off the list fails, and so does
one listed that is gone. The list is its owner's, as the tokens' ratchet is: the core's at the repository's root,
each first-party module's in its own folder. An unseen area itself needs no entry in any sheet, since it sizes no
box: a rule of pseudo-elements alone that places them absolutely and gives them no content (`content: ""`, so it
draws nothing), `position: relative` on the control it is placed in, and the reaches. That is how
`viewer/ui/touch.css` passes, and how a page gives an area to a control of its own that is not the seam's (Friend
Map's own page does); a control of the seam's takes the seam's, and no second one.

And what a finger meets is measured: the browsers' lane (`npm run check-browsers`, [browsers.md](browsers.md)) opens
the pages read on a phone as an iPhone would and walks the area that answers for each control, which must be as big
as its tier says: 44 px each way for a common one, 28 px tall where its sheet says a reach up or down, 28 px each way
for a rare one, and 28 px for a control that says no tier. The kinds still short are on its ratchet,
`browser-checks.json`'s `tapAreas`, which may only shrink.

```sh
npm run touch-lint                          # the repository against the lists
npm run touch-lint -- viewer/ui/pick.css    # each such declaration in a sheet, by line
npm run touch-lint -- --lists               # every sheet's declarations now, as each list's JSON
```

## Drawn views

A view that paints in code (a canvas, a map, a scene in WebGL) holds no colour of its own: it reads the skin's tokens
where its element sits, through `viewer/skin/read.ts` (a module through `sdk/viewer.ts`), and paints again when the
look or the skin changes.

- **Reading.** `readColours(el, names)` gives each token resolved to plain sRGB (`Colour`: bytes and an alpha),
  whatever it is written in: a hex comes back as its own bytes, and `var()`, `color-mix()` and `oklch()` are resolved
  by the browser (a hidden probe in the element, and a 1 by 1 canvas for a space other than sRGB's). `css(colour)`
  hands it to a canvas, MapLibre or Cesium, `unit(colour)` to a shader; never a token's raw text. `readValues` and
  `readNumbers` read other tokens (a face, a fraction, a length in px, a time in ms). A token not set where it is read
  is an error, thrown while developing (the archive's own page is served by Vite's development server, so there too),
  null with a console error in a built page: never a fallback colour.
- **Repainting.** The skin's root says the look and the skin (`data-theme`, `data-skin`); `watchSkin(el, onChange)`
  hears either change, whoever made it, one observer a root. `useColours(ref, names)` (and `useValues`, `useNumbers`)
  is the palette for a React view, new when a colour changed and the same object otherwise; a scene made once
  outside React calls `watchSkin` and takes the palette by a setter. `paletteKey(palette)` is a cache's key.
- **Where its tokens live.** A view's own colours are its module's token file (`modules/<id>/viewer/<name>.tokens.css`,
  under the skin's two selectors, imported by the view), named for what they are for (`--loc-point`). The console's
  token file gains nothing for a module's view. The archive's basemap, which several modules' pages draw on, keeps its
  colours in a core token file of its own (`viewer/maps/basemap.tokens.css`, `--map-water` and the rest), imported with it.
- **What is not a token.** Data: a photo's own colour, and which of a set's colours a thing takes (a category's or a
  zone's, the Inspirations map's twenty for its clusters: the colours are module tokens, the choice is the data's).
  Not colours, for now: faces and sizes painted in code, line widths, corners,
  timings, and a map's label faces (glyphs the server serves).
- **Testing.** In Node, `readTokens(files)` (`viewer/skin/testing/tokens.ts`) reads the token files by look, so a test
  says a view's palette is what it drew before; in jsdom, `installTokens(files)` puts them in the page and the reader
  runs its own path (jsdom computes custom properties and colours, but paints no canvas). A module takes both from
  `sdk/testingDom.ts`, and names its own token files from its test's folder (`join(import.meta.dirname, "playback.tokens.css")`),
  so the name holds wherever the module is kept; the core's are named from the repository's root (the basemap's,
  `BASEMAP_TOKENS`, which `sdk/testingDom.ts` hands on).
- **friend-map's page** (`modules/friend-map/page/`, a page of its own with one skin of its own) reads its seven drawn
  views' tokens once, at its root: `demos/drawnColours.ts` (`useDrawnColours`) reads the skin file's "Drawn views" names through the
  reader (from `sdk/page.ts`) and its `DrawnProvider`, around the drawn views alone, hands them on as `Drawn`, plain `#rrggbb`, the form its colour helpers take: a
  component by `useDrawn()`, a draw function or a scene as an argument. Its tokens are in its skin file
  (`friendMap.tokens.css`), not a module token file, since that file is the page's whole look. A drawn token there
  is opaque (alphas are numbers beside the drawing): one with an alpha is wrong as one not set is, by the reader's
  own rule (`wrongToken(message)`, for a view's own demand of a token it has read: thrown while developing, said on
  the console in a built page, where the drawn views then draw nothing until the skin is right, and the rest of the
  page is drawn as ever). A change of skin remounts
  the views, and what a colour its owner picks is worked out to (the Spider web's theme, Orbits') stays arithmetic
  in TypeScript over the skin's fixed colours. `colourLiterals.test.ts` holds the page's code to the few colour
  literals that are data.

## Parts and states

A control's parts are named by `data-part` and its states by attributes (`data-open`, `data-selected`,
`data-highlighted`), never by a class that a script switches. A stylesheet then styles a state without knowing what
set it. Markup that is not a control (a card, a table, a page's layout) keeps its class names.

## Feel

How a control answers a press and a choice: what moves, what is heard, what is felt in the hand. It is the seam's,
said once, so every control answers the same way and a page writes none of its own.

**The owner's rule (17 November 2026):** "calm on normal navigation. bouncy on rewarding actions, which by definition
should be used sparingly because what makes something rewarding and positively reinforcing is that it has a ratio to
the non-rewarding parts of navigating." So there are two registers:

- **Every day** (a tab, a button, a row): calm. A press sinks a little and eases back; the mark of the current one of
  a row glides to the next and stops. Nothing goes past its place. The `--c-…-press`, `-release` and `-mark` tokens.
- **A reward**: what arrives goes past its place and comes back, with a sound that rises where every other falls. The
  `--c-…-reward` tokens and `feel("reward")`. A part uses them only for a thing done that the owner has named a
  reward, which he does himself as each page is polished ("Reward actions I will explicitly point out"); none is
  named yet, so nothing in the archive bounces. Never add one unasked: a bounce spread by habit is no reward.
  What makes a reward is exaggeration, in his words (18 November 2026): "squash and expand like overshoot"; "a smooth
  motion is just expected", and each everyday click has its satisfaction but is never exaggerated.
  `npm test` holds it (`tools/checks/rewards.ts`): a code file that names a reward token (any custom property with
  `reward` as a word of its name), the literal `"reward"`, or an easing curve that overshoots (a `cubic-bezier` or
  `linear()` going outside 0 to 1, whatever token holds it) fails unless its owner's `feel-rewards.json` lists it (the
  core's at the root, a first-party module's in its own folder, naming its files from there), one entry a
  reward: `file`, `action`, `approved` (the day he said yes), `words` (his) and `uses`, each use of the register the
  action makes in that file, written as the check writes it (`--c-ease-reward`, `"reward"`,
  `cubic-bezier(…), an overshoot`), the same use twice when it is made twice. A file is held to its entries' uses,
  counted: one more (a second bounce, a second use of an approved token) fails and is named with its line, one fewer
  asks for its entry to be trimmed. A file has one entry an action. The check, refusing a file, prints the uses to
  write. The list is empty (`[]`); an entry goes in only with his word, a use added to an entry as much as a new
  entry (`uses` is what he approved, not a way to approve another bounce), and an entry comes out when its file no
  longer uses the register. A use is code: a skin's token file setting a reward token's value, a comment of any kind,
  `viewer/ui/feel.ts` (which defines the kind) and tests are not uses. Past what the check can read: a curve a script
  computes itself (a canvas's easing function), and where in its file a use stands, so an approved use moved to
  another place in the same file still passes.

What a stylesheet can do is the stylesheet's, over those tokens. The two senses it cannot reach are
`viewer/ui/feel.ts`: a control calls `feel(kind, event)` where a person acts on it (`press`, `choose`, `step`, `edge`,
`reward`), and nothing else plays a sound or shakes a phone.

- **Sound** is made in the page (Web Audio, five short voices, no file), quiet at its loudest. It is off on every
  device, a desk's included, until the person chooses in the gear's panel (Off, Quiet, Normal, Loud;
  `viewer/console/Settings.tsx`), the public demo included, and kept on that device. It never plays for an event a
  script made, a key held down repeating, a page not showing, or within 45 ms of the last sound; nor for a hover or
  a focus moved by a key, which call nothing. On an iPhone Web Audio is ambient sound: the silent switch silences
  it and it mixes with music playing. `feel.ts` never asks for the "playback" kind, which the Journal's recordings are.
- **Haptics** (the small tap a phone gives under the finger) are on wherever the device can give them, one a tap,
  with what the tap did. Android: the browser's vibration. An iPhone has none, but gives its own haptic when a
  person's own tap flips a switch, so a control lays an unseen switch's label over what is tapped (the links'
  `link-haptic` part; `hapticBy` says which way a device has). A switch flipped by a script gave it too until iOS
  26.5; that way is gone.
- **Touch and pointer.** A hover look sits under `@media (hover: hover)`, so it never sticks after a tap; whatever can
  be pressed has a pressed look, and the browser's own tap flash is turned off where it has one.
- **No motion asked for** (`prefers-reduced-motion`): nothing sinks, bounces, slides or grows; colour and opacity
  still change, an effect tied to the scroll position stays (it is position, not motion), and a smooth scroll is
  instant.

**Waiting.** The owner's rule (5 and 6 December 2026): "good designs give immediate feedback. Upon user action, if
it's gonna take longer than an instant, then we should serve them in intermediary state." So when a press asks for
something that must be read (another week, another view, a filter's ticks):

- **The answer to the press is at once.** What says what was asked (the calendar's title, the address, the view
  chosen) moves to it on the press; what shows the answer (the view drawn, its counts) is held as it was, not emptied,
  and cannot be pressed meanwhile (`inert` on the held view, its own toggles disabled but kept in the tab order), so no
  press acts on what is going away.
- **Nothing says it waits for an instant** (`viewer/ui/slow.ts`'s `useSlow`, `INSTANT_MS`, 100 ms: Nielsen's limit for
  a response that feels instantaneous), so a quick read goes straight from the old view to the new one with no flash
  between. Past it, what is held is drawn faint, all of it alike (`--c-wait-opacity`, faded in over `--c-dur`): the
  view and its controls that cannot be pressed, their numbers too, shown as they were though out of date, the
  faintness saying so ("we're just accepting information is out of date but we've disabled it to hint to the user",
  6 December 2026); nothing is hidden or swapped for a placeholder, so nothing changes size twice. The control pressed is at work:
  `atWork` on a `Button`, a `Segmented` segment or a `Menu` (`viewer/ui/atWork.ts`) hides its words or its icon in
  place, so it keeps its size, turns a ring where they were (`atWork.css`, once each `--c-dur-turn`; under reduced
  motion it breathes instead) and says `aria-busy`; it can still be pressed.
- **The answer comes in one step**: the new view, its counts and its controls together, at full strength at once.
  A read that fails stops the control's work and says so; what was held stays held until a press asks again.

A first read, with nothing yet to hold, draws its view empty and busy, and shows no count rather than a placeholder
("…"), so a chip grows once. The calendar (`viewer/console/calendar/CalendarView.tsx`) is the first page to wait this way.

**A row that scrolls sideways** is the seam's strip (`viewer/ui/strip.tsx`), never `overflow-x` on a page's own
element: no scrollbar; an edge that fades only while more lies that way, by how far there is to scroll; for a mouse a
button at that edge, which stays under the pointer, faint and spent, once it has scrolled as far as it goes, so a
press meant for it never lands on what lies beneath, and the fade beside the button rather than under it; and the
keyboard's focus kept clear of both (the scroller's `scroll-padding`). Where the browser ties an animation to scrolling the fades and the buttons follow the scroll
itself, with no script running as it moves; elsewhere they come and go by two attributes.

## The seam

A control's keyboard, focus and ARIA come from UI SDK (`@ui-sdk/react`, pinned to an exact version in
`package.json`; its docs for that version are in the package, `node_modules/@ui-sdk/react/docs/llms.txt`). It is in
beta and its APIs may change, so it is reached only through the seam, `viewer/ui/`: one small file a kind of
control, each exporting a control whose props are this project's own (plain values and callbacks), never the
library's parts. A page composes those and does not know the library is there. If the library changes, or is
changed for another (the trial that chose it built the same controls on Base UI with the same stylesheets), those
files are rewritten and no page is.

| Control | File | What it is |
|---|---|---|
| `Button` | `viewer/ui/button.tsx` | A page's own button, its look the page's (its class, its sheet), answering a press with the seam's feel: it sinks a little at once and eases back (`scale`, never `transform`, so a page's own transform is kept), it is heard, and a phone that vibrates gives its haptic. A toggle (`pressed`), a form's submit (`type="submit"`), disabled out of the tab order or kept in it (`focusableWhenDisabled`), at work on what its press asked for (`atWork`, "Waiting" above), and the few ARIA states a button says beside its name (`aria-expanded`, `aria-controls`, …). Its rules weigh nothing, so a page whose button has transitions of its own lists `scale` among them. A page draws its buttons with this, not a `<button>` of its own (the console's pages and the modules' views do; friend-map's own page, `modules/friend-map/page/`, still draws `<button>`s of its own, not yet moved onto it) |
| `Disclosure` | `viewer/ui/disclosure.tsx` | A few words that open what they name in place under them, and close it again by the same press (the Modules page's Detail): a button that says whether it is open, Enter or Space toggling it with the focus staying put, its chevron turning with the motion tokens (and not at all under reduced motion). |
| `Toolbar`, `ToolbarButton`, `ToolbarField` | `viewer/ui/toolbar.tsx` | One tab stop; the arrow keys move along its stops. A button may be a toggle (`pressed`: the calendar's kind chips), carry a page's class, `data-*` and `style` and hear the pointer come and go (a chip of the page's), and stay a stop while it cannot act now (`disabled`: aria-disabled); a pick list's or a menu's button inside it is one of its stops |
| `PickList` | `viewer/ui/pick.tsx` | A button saying what is chosen, opening a list to pick one or several from, with a search field when asked for; its label unseen when the page asks (`hideLabel`: the chart's two lists); in a list of one, the one chosen picked again clears a filter's choice and keeps a setting's (`again="keeps"`: the chart's two lists, the Edits table's). A screen reader hears what it shows as its value, then its name, the label alone ("App All, App, combo box"); its caret is drawn, not written, and its words are one box of text, not the button's flex items, as VoiceOver read the caret and a letter or two past the button's end (UI SDK's hidden form field, the next button) as part of the value |
| `Segmented` | `viewer/ui/segmented.tsx` | One of a few, all showing: a radio group with one tab stop, the arrows moving and choosing at once (the chart's Count, the calendar's modes); a segment that cannot be chosen now is shown and skipped (`disabled`), and one at work on what choosing it asked for says so (`atWork`) |
| `Slider` | `viewer/ui/slider.tsx` | A number along a short scale, by a drag or the keys (the arrows a step, the Page keys, Home and End), its value written beside it with its unit and said with it (the settings' Event spacing); each step is the page's as it moves, so what it changes follows the drag |
| `Stops`, `Stop`, `useStops` | `viewer/ui/stops.tsx` (its primitive, `stops.ts`) | A page's own elements, at any depth, with one tab stop and the arrows among them: along a column, a row, or by where they lie. Behaviour alone: no element, role or look of its own (the day's moments, the week, the month, the year's months) |
| `GridRows`, `GridRow`, `useGridRows` | `viewer/ui/grid.tsx` (its primitive, `grid.ts`) | A table's rows as one tab stop, the arrows, Home, End and the Page keys along them, a row not drawn scrolled to and focused once it is (the virtualised table); a row says what it is of (`item`), so the focus a closing layer gives back finds it when the rows were redrawn (`Dialog`, below) |
| `Tip`, `PointerTip` | `viewer/ui/tip.tsx` | A short note a thing shows when the pointer rests on it, when it takes the focus, and on a tap (Sources' notes, the year's legend); and one for the pointer alone, hidden from a screen reader, where the same is said a press away, shown beside an element or at a point (the year's days, a photo in a canvas) |
| `Popover` | `viewer/ui/popover.tsx` | A button opening a panel of anything beside it (a form, switches, a list of links, the rail's settings), the page usable around it: the focus to the panel's first control or the one the page names, and back to the button as it closes; closed by its button, Escape (the topmost layer's alone), a press beside it, the focus leaving, or a control inside that acts; open as the page holds it or by itself; the button's look and the panel's the page's, the panel's own look at no weight under the page's class; the button inside the page's heading with the panel after it when asked (`around`) (friend-map's Hide, Changes, the view switcher, the icon picker). `openerOf(control)` is the button of the Popover a control sits in: what a page remembers as "what opened this" when the control it was pressed from is about to close with its panel |
| `Finder` | `viewer/ui/find.tsx` | A box to type in over a list of what the page found for it, one picked acting at once: options with a face of the page's and a plain name for a screen reader, notes in the list that are read and never picked, Escape with the list closed the page's; the list under the box's start or its end, at the gap the page gives (`align`, `gap`) (friend-map's Find a person, Join person, someone added to a call) |
| `Sortable` | `viewer/ui/sortable.tsx` (its primitive, `sortable.ts`) | A page's own elements as one tab stop, in an order the person changes: the arrows along them, a drag by mouse or touch, Space to pick one up and put it down, Option and an arrow a place at once, the words a screen reader hears; room for the page's own keys on an item and for an item edited in place (friend-map's name chips) |
| `Sheet` | `viewer/ui/sheet.tsx` | A panel at the page's side, or rising from its foot, that the page stays usable beside (the row drawer, Add, the Inspirations panel) |
| `Dialog` | `viewer/ui/dialog.tsx` | A panel over the page, which cannot be used until it closes (a conversation, the phone's list of pages); a press on the dimmed page closes it when asked to. As it closes, a `Sheet` and a `Confirm` alike, the focus goes back to what had it on the page; when that was taken off the page meanwhile, to the same item drawn again, else where the page says (`Confirm`), else a neighbour (`viewer/ui/focusBack.ts` has the order) |
| `Confirm` | `viewer/ui/confirm.tsx` | A question over the page that must be answered first, for a deed that cannot be undone (an activity deleted): the focus on Cancel, Escape its answer; the deed's button at work while it runs, what went wrong said in it, and the focus back as a `Dialog`'s, the page saying where when what had it is gone (`focusAfter`) |
| `pageKey` | `viewer/ui/pageKey.ts` | The rule for a page's own page-wide keys: a key a control used, or one pressed in a field, the rail, a menu, a list, or a layer (dialog, sheet, popup) that is not the page's own, is not the page's (the calendar's keys) |
| `useRefocus` | `viewer/ui/refocus.ts` | The focus handed on when a press takes its own control off the page or disables it (a ✕ removing its row, a "next" at the end), or to where a press hands the reading on (Show older), never dropped on nothing |
| `Links` | `viewer/ui/links.tsx` (its primitive, `links.ts`) | A group of links with one tab stop and the arrows along it, and an order the person can change when the page asks: by a drag, by Space and the arrows, or a place at once with Option and an arrow (the rail's pages, a page's tabs). When the page asks (`mark`), one mark for the current link, laid over that link's own box, which goes to the next link made current instead of one going out and another coming on (a page's tabs draw it as the line under the tab); a press and a choice are answered by the seam's feel |
| `Strip` | `viewer/ui/strip.tsx` | A row that scrolls sideways when it is longer than its box, with no scrollbar: its edges fade where more lies, a mouse gets a button there, the focus and the current one are kept clear of both ("Feel", above). Behaviour and the three things it draws; what is in the row, its keys and its roles are the row's own (a page's tabs: the strip around the links) |
| `ResizeHandle` | `viewer/ui/resize.tsx` (its rules, `resize.ts`) | The edge a pane is made wider or narrower by, in pixels (the console's rail): dragged, or with the focus on it ←→ (Shift a large step), Home and End, Enter folding a pane that folds and opening it again; a double click puts the page's own size back, Escape during a drag the size it started from. A separator with its size as its value, the APG's window splitter. The page keeps the size, told each step and once as a move ends. UI SDK's resizable is a flex row of panes sized in percent, so this one is written on the browser's pointer capture and keys alone |
| `feel`, `setFeel`, `feelSettings`, `hapticBy` | `viewer/ui/feel.ts` | What a press and a choice sound and feel like in the hand, for every control of the seam: the sounds, the haptics, and the settings a person may change ("Feel", above) |
| `Menu` | `viewer/ui/menu.tsx` | A button opening a menu of choices, each group a set of radio items or of tick items that stay open while ticked (the calendar's Calls); it opens against its button, or against an element of the page's at a gap and shift the page gives (`anchor`, `gap`, `shift`: the Calls menu under its whole split chip); its button at work on what a tick asked for (`atWork`) |
| `CommandList` | `viewer/ui/command.tsx` | A box to type in over a list of things to go to or do, narrowed by what is typed, in a dialog over the page (Jump to) |
| `ChipsPicker` | `viewer/ui/chips.tsx` | Several things chosen, each a chip, a box to type another in and a list of what matches (people, tags). Each chip carries its value (`data-value`), so a page can draw one chip its own way. What is typed and not chosen becomes a chip when the focus leaves, or is dropped where the page says a chip is a write that must be meant (`leaving="drop"`: friend-map's tags on a person) |
| `Choice` | `viewer/ui/choice.tsx` | One of a few, picked from a list |
| `NumberField` | `viewer/ui/number.tsx` | A number, with its unit after it; Escape puts back the number it had and tells the page; a part name of the page's (`part`) |
| `SuggestField` | `viewer/ui/suggest.tsx` | A text field that offers values as it is typed in, and says when the focus leaves it (a place saved on leaving) |

Three rules, held by `tools/checks/seam.ts` (run by `npm test`):

- Only the seam imports `@ui-sdk/*`. A page that needs a control the seam lacks adds it there.
- The seam imports nothing of a page's: the library, React, and its own files. So its controls stay any page's
  to use.
- The seam's stylesheets style named parts alone (the last compound of every selector is a `[data-part=…]`, or
  `:is(…)`/`:where(…)` of them; a part inside `:not(…)` or `:has(…)`, or before a combinator, does not count), so they
  never reach an element that is not theirs. One thing of a page's counts as a part: an element that says
  `[data-touch=…]`, which asks the seam for a touch area and so hands itself to `touch.css` ("Touch" above). An element a part holds is styled by a part of its own when it is the
  seam's (the `link-haptic-switch` in its `link-haptic`), and by the page's sheet when it is the page's (an icon in a
  menu, the paragraphs of a confirmation's text). They are written over the tokens, like every sheet.

Do not hand-write a widget's role (`listbox`, `option`, `combobox`, `menu` and its items, `dialog`, `toolbar`,
`tablist`, `tab`, `tabpanel`, `radiogroup`, `radio`, `slider`, `switch`, `tree`, `treeitem`, `grid`, `gridcell`,
`tooltip`) beside the seam: that is the control to add to it. `tools/checks/seam.ts` holds this too, by a ratchet
as the stylesheets' (`widget-roles.json`, the core's at the root and each first-party module's in its own folder,
with paths from there): a file outside the seam may not add one, and its ceiling comes down as it is converted. It reads every code file of the viewer's, of a module's viewer's and of a module's own page, and
every way a role is written: markup's `role=`, `setAttribute("role", …)`, an object's `role:` (props spread on an
element) and an element's `.role =`. A `role={…}` or `setAttribute("role", …)` with no literal in it is counted, as
the check cannot tell which role it gives: write a page's roles as literals. A role that says what a thing is, not how it is operated (`status`, `alert`, `img`, `group`,
`list`, `row`, `table`, `region`), is not counted.

A control the library does not ship is written in the seam too, as one primitive from the library's behaviors (its
skill, `node_modules/@ui-sdk/core/skills/ui-sdk/references/create-component.md`, says how): `links.ts` is the
rail's pages, its one tab stop and arrows the library's roving focus, its drag, keys and read-out words the
library's reorder; `links.tsx` draws it and adds what the library leaves to the page (the others sliding aside, the
slot a dragged link would land in).

A popup of the seam is drawn in the browser's top layer, in place (no portal), so it inherits the tokens and needs
no stacking order; so is a sheet and a dialog. Escape is the topmost layer's: a popup's, then a dialog's, then a
sheet's while the focus is in it. An editor open inside a sheet is no layer of its own, so the sheet asks whether
one held the key (`viewer/editing.ts`): Escape then puts the value back and the sheet stays. A field a module draws
in the drawer keeps the sheet open by preventing the key's default (the places' Set where), as no layer takes an
Escape already used. A page closes its sheet on an Escape from the list that opened it (a table's row, a calendar's
card) by a rule of its own.

A module's page takes the seam's controls from `sdk/viewer.ts`, like everything else of the core's, and never imports
`viewer/ui/` or `@ui-sdk/*` itself: the sheet, the dialog, the confirmation, the segmented control, the toolbar, the
stops, the tips, `pageKey` and `useRefocus` are exported there, and a control a module needs that is not is added to
its exports first.

A module's own page, an app of its own that the console frames (friend-map's, `modules/friend-map/page/`), takes the
seam from `sdk/page.ts` instead: every control of the seam, `pageKey` and `useRefocus`, and the skin's reader, and
nothing else of the console's, so a page that imports one control draws in the seam and the reader alone, never the
console's registry or another module's page (`sdk/sdk.test.ts` holds both, and holds such a page to `sdk/page.ts`,
`sdk/wire.ts` and `sdk/demo.ts`). Every seam stylesheet comes with it; each styles its own parts
alone. A control added to the seam is added to `sdk/page.ts`'s exports with it (the same test fails until it is).

A component is tested in a `.test.tsx` that names its environment (`// @vitest-environment jsdom`) and starts from
`viewer/ui/testing/setup.ts`. The seam's own (`viewer/ui/`) run again at night in Chrome's engine and Safari's, so each is
written to hold in both (browsers.md's "The seam's tests in real browsers").
