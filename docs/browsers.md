# Real browsers: the Safari lane

Two checks open real browsers, both the night's: the lane, which plays the archive's pages, and the shared controls'
own tests, played again in both engines ("The seam's tests in real browsers", below).

By day the archive's component tests run on a simulated page (jsdom), and every check it had before 20 November 2026 ran in
Chrome alone. Safari is where the owner's iPhone reads the archive (every iPhone browser and home-screen web app is
Safari's engine underneath), and Safari's engine does a few things Chrome's does not: Tab stops only at text boxes,
lists and what a page marks as a Tab stop (buttons and links need Option-Tab, or Safari's own setting), and a pressed
button is given no focus. The lane is what holds the archive to Safari's engine as well as Chrome's.

```sh
npm run check-browsers               # the lane: about 4 minutes; exit 0 when it holds, 1 with a line for each problem, 2 when it could not run
npm run check-browsers -- --record   # the same, bringing browser-checks.json down to what this run saw (it adds a kind only to a page the file holds none for)
```

`npm run test:all` runs it after every test and the seam's tests in real browsers, and the night's review runs that; `npm test` does not, as it takes minutes and two browsers. Like any heavy run, it takes its turn on the machine-wide heavy-run lock by itself (running.md's "Tests").

**In a checkout that lacks a first-party module** (a copy of the core alone, or one whose folder was deleted), the lane
passes over that module's pages and flows, by name, and never opens them: each page and flow of a module's says whose it
is (`shipped/tools/browser/pages.ts`), since an absent module's address answers the server's 404, which the lane would
otherwise judge under the absent page's name. One line says, before anything is opened, which were passed over and why;
the verdict is on the rest; and `--record` leaves what `browser-checks.json` holds for them exactly as it is, in its place.
Its rules' own logic and the probe's page-list check are tested in `npm test` (`shipped/tools/browser/rules.test.ts`, `probe.test.ts`).

## What it does

`shipped/tools/browser/check.ts` makes the testing data's crowd in a temporary folder, runs the archive's server over it on a
spare port (`tools/madeUpServer.ts`, as the demo's recording does: a bare environment, no `.env.local`, only the
modules git tracks, never the archive's own folder), and drives Playwright's headless Chrome and its WebKit, Safari's
engine, through the pages and flows of `shipped/tools/browser/pages.ts` (`lane.ts`, `probe.ts`). Playwright is used as a plain
library: one package, `playwright-core`, pinned exactly, since each of its versions downloads its own browsers. They are
downloaded once, into Playwright's own cache (`~/Library/Caches/ms-playwright`, about 300 MB):

```sh
npx playwright-core install chromium-headless-shell webkit
```

At a desk's size (1440 by 900), in both engines side by side:

- **The walks**: Tab from the top of each of eight pages (the calendar's week, the Calls and Messages tables, Sources,
  Inspirations, Habits, Medical record and friend-map's page) until it comes round, and in Safari's engine Option-Tab too.
- **The flows**: sixteen flows: twelve that open a layer with the mouse and close it with Escape (two pick lists, App
  and Split by, the App one with a choice made in it too, a row's drawer, + Add call, Jump to, the settings panel, a
  source's note, Edit habits, friend-map's view switcher, Changes and Methodology) and four presses that open none (a
  sort header, Next week, Next week then Today, open a day), noting after each step where the focus is, whether its
  ring shows and how many layers are drawn (a dialog, a menu, a listbox or a popover, or a panel of the page's own
  that the flow names, as Methodology's is).
- **The faint text**: axe-core's color-contrast rule on eleven pages, in Chrome's engine alone (both engines find the
  same).

At an iPhone's size, by touch, in Safari's engine: the pages read on a phone (the calendar's week, with its day picked
under the week's days, and its month, the Calls table, Journal, friend-map's page, Medical record, Fitness, Inspirations, Habits, AI
usage and Location; not Photos), each checked for a page wider than the screen, anything drawn past the screen's edge
where no box of its own scrolls, and an error thrown or written to the console; and on a console page the page button
at the foot tapped, the list it opens checked the same way. A page's error at a desk's size is a problem too.

- **The tap areas**: on each of those pages, opened again, every control a finger presses (a button, a link, a field,
  a label of a field; not one inside another, one that cannot act, or a link in a sentence) is brought into sight and
  the area that answers for it walked a pixel at a time, with its tier as the page's own sheets say it
  (skins.md's "Touch").

## What it holds

`browser-checks.json`, at the repository's root, is a ratchet like `oversized-files.json` (`shipped/tools/browser/rules.ts`):

1. **After a layer closes, the focus is on what opened it**, in both engines; and a flow said to close a layer opens
   one with its first step and leaves none open after its last.
2. **The two engines end each flow on the same control**, but the flows its `knownDifferences` lists, each with why.
   That list may only shrink: a difference no longer seen is a problem until it is removed.
3. **Option-Tab in Safari's engine reaches every control Chrome's Tab reaches** on each walked page. Safari's plain Tab
   is left as Safari has it (the owner's call, 20 November 2026), so it is counted and said, never held.
4. **The Mac's Keyboard navigation setting** (System Settings, Keyboard; `defaults read -g AppleKeyboardUIMode`) is the
   one the file was recorded with (`keyboardNavigation`). With it on, Tab in Safari's engine stops at buttons too, so a
   run on a Mac set otherwise says so and stops, before opening anything.

And the contrast hold: the **kinds** of text below the standard contrast on each counted page (`faintText`, a list
for each page; a kind is an element's tag and first class, its colour, its background and its size) are those the file
lists and no other, so a kind fixed and a new one come in the same night are both seen. The owner chose to hold today's
level and change nothing of the look (20 November 2026). The kinds are held rather than the pieces, which follow how
many rows a page holds; the run prints both.

And the tap areas' hold: on each page read on a phone, the area that answers a finger for a control is as big as its
tier says (skins.md's "Touch"): 44 px each way for a common action, 28 px tall where its sheet says a reach up or down
(room that way is scarce), 28 px each way for a rare one, and 28 px for a control that says no tier. A pixel under is
let be (an engine places a box's edge on a whole pixel). The **kinds** of control still short (`tapAreas`, a list
for each page; a kind is a control's tag and first class or part, its tier and which way it is short, such as
`button.cal-face (rare): under 28 px wide`) are those the file lists and no other, held as the faint text's kinds are.
The lane's pages are a part of the console's: a page it does not read is held by nothing but the review.

What the pages hold never follows the day the lane runs on: the made-up archive is made, served and shown as on
20 November 2026, noon in the testing settings' zone (`lane.ts`'s `LANE_CLOCK`). The testing data's generator and the
server run with their clock started there (`tools/pinnedClock.ts`, through `NODE_OPTIONS`, so what they start is set
too), and each browser's pages with Playwright's clock started there, in the same zone; each clock runs on from there.

A kind no longer seen, of faint text or of short tap area, or a known difference that is gone, fails the run until
the file is brought down to it with `--record`. `--record` fills in the kinds a run saw only for a page the file holds
no kinds for yet (a new page); nothing else adds a kind, and nothing adds a difference, but an edit by hand, which a
review then sees.

## The seam's tests in real browsers

```sh
npm run test:browsers                                  # the seam's tests in Chrome's engine and Safari's: under a minute
npm run test:browsers -- viewer/ui/tip.test.tsx        # one file of them
npm run test:browsers -- --project webkit -t "a press" # one engine, the tests of that name
```

The tests of the shared controls (`viewer/ui/`) run by day on jsdom, which lays nothing out, plays no motion, moves no
focus on a press and sends the keys a script makes up. `npm run test:all` plays the same files again in both engines
(`shipped/tools/browser/seam.config.ts`, vitest's browser mode over Playwright), with the seam's own stylesheets on the page,
the console skin, and keys and a pointer the browser itself sends. A control broken only in a real browser fails there.

A test is written once, for both. Three files stand between it and a real browser: `seamInput.ts` takes the place of
`@testing-library/user-event` and sends its calls as real input (in Safari's engine its Tab is Option-Tab, which reaches
every control as Chrome's does; the plain Tab is the lane's, above), `seamSetup.ts` sets the page up, and
`viewer/ui/testing/setup.ts` stands in for what jsdom lacks on jsdom alone. What a test must then not lean on:

- **A plain `<button>` as what opens a layer.** Safari gives a pressed one no focus, so there is none to give back: use
  the seam's `Button`, as a page does.
- **Boxes it says itself.** Leave room for what it opens, and ask where things are; where jsdom must be told, tell it
  under `SIMULATED_PAGE` (`testing/setup.ts`).
- **Motion that is over at once.** Slides run here: `holdSlides`, `endSlide` and `noMotion` (`testing/slides.ts`).
- **A wait of so many milliseconds.** A busy browser draws its frames late: `settle` (`testing/settle.ts`) counts the
  library's timers and frames, and `waitFor` waits for what it puts off longer (a hover's delay).
- **Home and End in a text box**, which move no caret on a Mac.
- **Node.** A stylesheet's text comes from `testing/sheet.ts`, not the disk.

Two things run on jsdom and Node alone: `dialog.server.test.tsx`, which draws where there is no page, and the test in
`touch.test.tsx` that each file brings its stylesheet as it is imported, which stands in for a module as Node loads it.

`playwright` is pinned to the version `playwright-core` is, so both checks use the same downloaded browsers: move the
two together.

## On Linux

Safari's half runs on macOS alone: the Keyboard navigation setting it depends on is a Mac's. Elsewhere the lane runs
Chrome's engine alone (rule 1 in Chrome, the contrast hold, the errors) and says so; the phone's pages, and so the tap
areas, are not read there. The seam's tests run in Chrome's engine alone there too.

## When it fails

Each problem is a sentence naming the page or flow. A flow "could not be played" when its steps (`pages.ts`) no longer
find the page's controls: a page changed, and the flow's selectors follow it. A focus lost in Safari's engine is
usually a control Safari does not focus on a click: the seam's Button and its Tip take the focus on a click for this
reason (`viewer/ui/pressFocus.ts`), so a page's button belongs on the seam's.
