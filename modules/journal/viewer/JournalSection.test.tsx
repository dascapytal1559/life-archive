// @vitest-environment jsdom
// The Journal page's controls (JournalSection.tsx, SidePane.tsx, Markdown.tsx), on a made-up vault (below) with the
// module's routes and the audio stood in for: the days as one Tab stop (the arrows, Home and End along them, the Tab
// stop on the day open, through Back and Forward too), the focus handed on as a day opens and on a phone's Back, links
// in the text as real links, the outline and a transcript's link taking the reading with them, the notes ("Changed …",
// a guess's mark), a source's transcript switch and engines, its seek, and axe.

// What jsdom lacks for the seam's controls, and React's StrictMode, as the page is drawn: the SDK's start of a test.
import "life-archive/sdk/testingDom.ts";
import { join } from "node:path";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { dayPath, daysPath, rawPath, type JournalDay, type JournalDays, type JournalRawFile } from "../wire.ts";
import journal from "../viewer.tsx";
import { dayTitle, JOURNAL_ASPECT, journalViews, namesOnlyDay } from "./JournalSection.tsx";
import { PANES_KEY } from "./panes.ts";


// The audio stood in for: it plays at once, says it is 4:12 long, and keeps where it is set.
const SECONDS = 252;
HTMLMediaElement.prototype.play = function (this: HTMLMediaElement) {
  queueMicrotask(() => this.dispatchEvent(new Event("loadedmetadata")));
  return Promise.resolve();
};
HTMLMediaElement.prototype.pause = function () {};
HTMLMediaElement.prototype.load = function () {};
Object.defineProperty(HTMLMediaElement.prototype, "duration", { configurable: true, get: () => SECONDS });
const at = new WeakMap<HTMLMediaElement, number>();
Object.defineProperty(HTMLMediaElement.prototype, "currentTime", {
  configurable: true,
  get(this: HTMLMediaElement) {
    return at.get(this) ?? 0;
  },
  set(this: HTMLMediaElement, seconds: number) {
    at.set(this, seconds);
  },
});

const PATH = "/console/journal";
const DAYS: JournalDays = {
  vault: "notes",
  days: ["2026-11-08", "2026-11-07", "2026-11-06", "2026-10-31"].map((day) => ({ day, bytes: 2048, memos: 1, calls: 0, others: 0, edits: false })),
};
const MARKDOWN = [
  "# Sunday 2026-11-08",
  "",
  "## A slow run along the creek",
  "",
  "Went out early, past the [Larder?] bridge. As on [[2026-11-07|the day before]]; the words are in [the memo](raw/2026-11-08/memo-1.txt).",
  "",
  "<!-- sources: memo-1 -->",
  "",
  "## Lunch at home",
  "",
  "Ate too much.",
].join("\n");
/** A day's close a test set, by day: where that next morning's sleep closed it. */
let closed: Record<string, string> = {};
const day = (name: string): JournalDay => ({
  day: name,
  vault: "notes",
  markdown: name === "2026-11-08" ? MARKDOWN : `# ${name}\n\n## A quiet day\n\nNothing much.`,
  modifiedAt: `${name}T21:00:00Z`,
  // Unless a test says a sleep closed it, each day runs from 06:00 to 06:00 the next morning.
  opens: `${name}T06:00:00+11:00`,
  closes: closed[name] ?? `${new Date(Date.parse(`${name}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10)}T06:00:00+11:00`,
  sources: [
    {
      id: "memo-1",
      kind: "memo",
      at: `${name}T08:42:00+11:00`,
      label: null,
      seconds: SECONDS,
      transcripts: [
        { engine: "Whisper", file: "memo-1.txt" },
        { engine: "Nemotron", file: "memo-1.nemotron.txt" },
      ],
      audio: "voice-memos/memo-1.m4a",
      edits: null,
      cited: true,
    },
  ],
  edits: [],
  recordings: [],
});

/** The module's routes, by address. */
function answer(url: string): unknown {
  if (url === daysPath()) return DAYS;
  const named = DAYS.days.find((row) => url === dayPath(row.day));
  if (named) return day(named.day);
  for (const file of ["memo-1.txt", "memo-1.nemotron.txt"]) {
    for (const row of DAYS.days) if (url === rawPath(row.day, file)) return { day: row.day, file, text: `- engine: ${file}\n\nThe words of ${file}.` } satisfies JournalRawFile;
  }
  throw new Error(`no route ${url}`);
}

/**
 * journal.css as a desk or a phone draws it, for what the page sees as shown (checkVisibility): jsdom applies its rules
 * but none under @media, so the rules under a width query the device's width meets are added as a sheet of their own.
 */
const SHEET = readFileSync(join(import.meta.dirname, "journal.css"), "utf8");
const meets = (query: string, width: number) =>
  query.split(/\s+and\s+/).every((part) => {
    const bound = /^\((min|max)-width:\s*(\d+)px\)$/.exec(part.trim());
    return bound !== null && (bound[1] === "min" ? width >= Number(bound[2]) : width <= Number(bound[2]));
  });
function deviceRules(width: number): string {
  const parsed = document.createElement("style");
  parsed.textContent = SHEET;
  document.head.append(parsed);
  const rules = [...parsed.sheet!.cssRules].flatMap((rule) => (rule instanceof CSSMediaRule && meets(rule.conditionText, width) ? [...rule.cssRules].map((inner) => inner.cssText) : []));
  parsed.remove();
  return rules.join("\n");
}
const DESK_RULES = deviceRules(1280);
const PHONE_RULES = deviceRules(390);

let phone = false;
/** While set, a day's answer waits for it: the day is seen opening before it is read. */
let held: Promise<void> | null = null;
const fetched = vi.fn();
beforeEach(() => {
  phone = false;
  closed = {};
  held = null;
  localStorage.clear();
  history.replaceState(null, "", PATH);
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: phone && query === "(max-width: 899px)", media: query, addEventListener() {}, removeEventListener() {} }));
  Element.prototype.checkVisibility = function (this: Element) {
    const sheets = [SHEET, phone ? PHONE_RULES : DESK_RULES].map((text) => Object.assign(document.createElement("style"), { textContent: text }));
    document.head.append(...sheets);
    try {
      for (let at: Element | null = this; at; at = at.parentElement) if (getComputedStyle(at).display === "none") return false;
      return true;
    } finally {
      sheets.forEach((sheet) => sheet.remove());
    }
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      fetched(url);
      if (held && DAYS.days.some((row) => url === dayPath(row.day))) await held;
      return new Response(JSON.stringify(answer(url)), { status: 200, headers: { "content-type": "application/json" } });
    }),
  );
});
afterEach(() => (cleanup(), vi.unstubAllGlobals(), fetched.mockReset()));

async function page() {
  const View = journalViews()[0].component;
  const aspect = journal.aspects.find((one) => one.key === JOURNAL_ASPECT)!;
  render(
    <main>
      <View aspect={aspect} />
    </main>,
  );
  await screen.findByRole("searchbox");
  return userEvent.setup();
}

/** The day open's text, once read. */
async function opened(name = "2026-11-08") {
  const shown = await screen.findByRole("region", { name: dayTitle(name) });
  // The region is there, under the same name, while the day is still being read.
  await waitFor(() => expect(within(shown).queryByText("Opening the day…")).toBeNull());
  return shown;
}
/** Two frames: the page settles, the focus handed on. */
const settled = () => act(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
const focused = () => document.activeElement;
const days = () => [...document.querySelectorAll<HTMLElement>(".jn-day")];
const dayLink = (name: string) => document.querySelector<HTMLElement>(`.jn-day[data-day="${name}"]`)!;
const stopsOf = () => days().filter((link) => link.tabIndex === 0);
/** The memo's play button on its card (the section's heading has one too); a source with no label of its own is a voice memo. */
const playMemo = () => within(document.getElementById("jn-src-memo-1")!).getByRole("button", { name: /^Play voice memo$/i });

async function noViolations() {
  const result = await axe.run(document.body, { rules: { "color-contrast": { enabled: false } } });
  expect(result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
}

test("the days are one Tab stop, on the day open; ↑↓ along them, Home and End to the ends; Tab leaves them", async () => {
  const user = await page();
  await opened();
  expect(days().map((link) => link.dataset.day)).toEqual(DAYS.days.map((row) => row.day));
  expect(stopsOf()).toEqual([dayLink("2026-11-08")]);
  expect(dayLink("2026-11-08").getAttribute("aria-current")).toBe("page");
  // They stay links, to their days' addresses.
  expect(dayLink("2026-11-07").tagName).toBe("A");
  expect(dayLink("2026-11-07").getAttribute("href")).toBe(`${PATH}?day=2026-11-07`);
  screen.getByRole("searchbox").focus();
  await user.tab();
  expect(focused()).toBe(dayLink("2026-11-08"));
  await user.keyboard("{ArrowDown}");
  expect(focused()).toBe(dayLink("2026-11-07"));
  // Across a month's heading.
  await user.keyboard("{ArrowDown}{ArrowDown}");
  expect(focused()).toBe(dayLink("2026-10-31"));
  // Held at the end.
  await user.keyboard("{ArrowDown}");
  expect(focused()).toBe(dayLink("2026-10-31"));
  await user.keyboard("{Home}");
  expect(focused()).toBe(dayLink("2026-11-08"));
  await user.keyboard("{End}");
  expect(focused()).toBe(dayLink("2026-10-31"));
  await user.keyboard("{ArrowUp}");
  expect(focused()).toBe(dayLink("2026-11-06"));
  expect(stopsOf()).toEqual([dayLink("2026-11-06")]);
  // Tab leaves the list; back in, the Tab stop is the day open again.
  await user.tab();
  expect(days()).not.toContain(focused());
  expect(stopsOf()).toEqual([dayLink("2026-11-08")]);
  await user.tab({ shift: true });
  expect(focused()).toBe(dayLink("2026-11-08"));
});

test("Enter opens the day focused: the address, aria-current and the Tab stop follow it, and the focus stays on it on a desk", async () => {
  const user = await page();
  await opened();
  dayLink("2026-11-08").focus();
  await user.keyboard("{ArrowDown}{Enter}");
  expect(new URLSearchParams(location.search).get("day")).toBe("2026-11-07");
  await opened("2026-11-07");
  await settled();
  expect(dayLink("2026-11-07").getAttribute("aria-current")).toBe("page");
  expect(dayLink("2026-11-08").hasAttribute("aria-current")).toBe(false);
  expect(focused()).toBe(dayLink("2026-11-07"));
  expect(stopsOf()).toEqual([dayLink("2026-11-07")]);
});

test("a modified click on a day is the browser's: no day opened in place", async () => {
  await page();
  await opened();
  expect(fireEvent.click(dayLink("2026-11-06"), { metaKey: true })).toBe(true);
  expect(new URLSearchParams(location.search).get("day")).toBe("2026-11-08");
});

test("through the browser's Back and Forward, the Tab stop follows the day open", async () => {
  await page();
  await opened();
  act(() => {
    history.pushState(null, "", `${PATH}?day=2026-10-31`);
    dispatchEvent(new PopStateEvent("popstate"));
  });
  await opened("2026-10-31");
  expect(stopsOf()).toEqual([dayLink("2026-10-31")]);
  expect(dayLink("2026-10-31").getAttribute("aria-current")).toBe("page");
  // The focus was nowhere on the page: it is left where it was.
  expect(focused()).toBe(document.body);
});

test("Back in the browser from a day's own control hands the focus to the day it opens", async () => {
  await page();
  await opened();
  screen.getByRole("button", { name: "Transcript" }).focus();
  act(() => {
    history.pushState(null, "", `${PATH}?day=2026-11-06`);
    dispatchEvent(new PopStateEvent("popstate"));
  });
  const shown = await opened("2026-11-06");
  await settled();
  expect(focused()).toBe(shown);
});

test("on a phone, the list goes once a day is open: the focus goes to the day, and its Back to that day in the list", async () => {
  phone = true;
  const user = await page();
  // A phone opens on the list, no day read.
  expect(screen.queryByRole("region", { name: /2026/ })).toBeNull();
  expect(fetched).not.toHaveBeenCalledWith(dayPath("2026-11-08"));
  screen.getByRole("searchbox").focus();
  await user.tab();
  expect(focused()).toBe(dayLink("2026-11-08"));
  let release = () => {};
  held = new Promise<void>((done) => (release = done));
  await user.keyboard("{ArrowDown}{Enter}");
  await settled();
  const shown = screen.getByRole("region", { name: /7 November 2026$/ });
  expect(within(shown).getByText("Opening the day…")).toBeTruthy();
  expect(focused()).toBe(shown);
  expect(shown.tabIndex).toBe(-1);
  // Still the same element, the focus on it, once the day has been read.
  await act(async () => release());
  await screen.findByRole("heading", { name: "A quiet day" });
  expect(screen.getByRole("region", { name: /7 November 2026$/ })).toBe(shown);
  expect(focused()).toBe(shown);
  await user.tab();
  expect(focused()).toBe(screen.getByRole("button", { name: "Days" }));
  await user.keyboard("{Enter}");
  await settled();
  expect(new URLSearchParams(location.search).get("day")).toBeNull();
  expect(focused()).toBe(dayLink("2026-11-07"));
});

test("a link to another day in the text is a real link: a plain press opens the day there, the focus going to it; a modified one is the browser's", async () => {
  const user = await page();
  await opened();
  const link = await screen.findByRole("link", { name: "the day before" });
  expect(link.getAttribute("href")).toBe(`${PATH}?day=2026-11-07`);
  expect(fireEvent.click(link, { ctrlKey: true })).toBe(true);
  expect(new URLSearchParams(location.search).get("day")).toBe("2026-11-08");
  link.focus();
  await user.keyboard("{Enter}");
  const shown = await opened("2026-11-07");
  await settled();
  expect(new URLSearchParams(location.search).get("day")).toBe("2026-11-07");
  expect(focused()).toBe(shown);
});

test("a link to a transcript opens it beside the day, the reading taken to its source", async () => {
  const user = await page();
  await opened();
  const link = await screen.findByRole("link", { name: "the memo" });
  expect(link.getAttribute("href")).toBe(`${PATH}?day=2026-11-08#jn-src-memo-1`);
  await user.click(link);
  await settled();
  const card = document.getElementById("jn-src-memo-1")!;
  expect(focused()).toBe(card);
  expect(card.tabIndex).toBe(-1);
  expect(within(card).getByRole("button", { name: "Hide transcript" }).getAttribute("aria-expanded")).toBe("true");
});

test("on a desk with the side pane folded, a link to a transcript brings the pane back and takes the reading there", async () => {
  const user = await page();
  await opened();
  const side = screen.getByRole("button", { name: "Outline pane" });
  await user.click(side);
  const card = document.getElementById("jn-src-memo-1")!;
  expect(card.checkVisibility()).toBe(false);

  await user.click(await screen.findByRole("link", { name: "the memo" }));
  await settled();
  expect(side.getAttribute("aria-expanded")).toBe("true");
  expect(card.checkVisibility()).toBe(true);
  expect(focused()).toBe(card);
  expect(within(card).getByRole("button", { name: "Hide transcript" }).getAttribute("aria-expanded")).toBe("true");
  expect(JSON.parse(localStorage.getItem(PANES_KEY)!)).toEqual({ days: false, side: false });
});

test("the outline takes the reading to its heading, not the scroll alone", async () => {
  const user = await page();
  await opened();
  const outline = screen.getByRole("navigation", { name: "Outline" });
  await user.click(within(outline).getByRole("link", { name: /Lunch at home/ }));
  const heading = screen.getByRole("heading", { name: "Lunch at home", level: 2 });
  expect(focused()).toBe(heading);
  expect(heading.tabIndex).toBe(-1);
});

test("the day's title leads its page, its facts one line under it: its hours, words and audio, and nothing the side pane counts", async () => {
  await page();
  const shown = await opened();
  const facts = shown.querySelector(".jn-facts")!;
  // The file's title is only its name for the day ("# Sunday 2026-11-08"): the page says the day in words.
  expect(facts.previousElementSibling).toBe(within(shown).getByRole("heading", { level: 1, name: dayTitle("2026-11-08") }));
  expect(dayTitle("2026-11-08")).toMatch(/^Sunday,? 8 November 2026$/);
  expect([...facts.children].map((fact) => fact.textContent)).toEqual(["Sunday 06:00 → Monday 06:00", "30 words", "4 min of audio"]);
  // Its sections and sources are counted beside it, at the side pane's Outline and Sources.
  expect(within(shown).queryByText(/\d+ sections?$/)).toBeNull();
  expect(within(shown).queryByText(/\d+ sources?$/)).toBeNull();
});

// The captain, 24 December 2026: "it's not a static 6 a.m. but it's a tentative 6 a.m. until a sleep tells us
// otherwise". A day whose next morning's sleep closed at 07:28 says so, not 06:00.
test("a day its next morning's sleep closed says that close in its hours", async () => {
  closed["2026-11-08"] = "2026-11-09T07:28:00+11:00";
  await page();
  const shown = await opened();
  expect(shown.querySelector(".jn-facts")!.firstElementChild!.textContent).toBe("Sunday 06:00 → Monday 07:28");
});

test("when the file changed is a note the keyboard and a tap reach; a guess's mark says what it is", async () => {
  const user = await page();
  await opened();
  const changed = screen.getByRole("button", { name: /^Changed/ });
  expect(changed.classList.contains("jn-changed")).toBe(true);
  expect(changed.hasAttribute("title")).toBe(false);
  const note = document.getElementById(changed.getAttribute("aria-describedby")!)!;
  expect(note.getAttribute("role")).toBe("tooltip");
  expect(note.textContent).toMatch(/^When the file last changed/);
  await user.click(changed);
  await settled();
  expect(note.hasAttribute("data-open")).toBe(true);
  expect(screen.getByRole("img", { name: "(a guess to check)" }).textContent).toBe("?");
});

test("a source's transcript: its switch is named by the words it shows, says it is open and what it opens; its engines are one radio group", async () => {
  const user = await page();
  await opened();
  const toggle = screen.getByRole("button", { name: "Transcript" });
  expect(toggle.getAttribute("aria-expanded")).toBe("false");
  expect(toggle.hasAttribute("aria-controls")).toBe(false);
  await user.click(toggle);
  // Its name is the words on show (WCAG 2.5.3, label in name): what a speech user says reaches it.
  expect(screen.getByRole("button", { name: "Hide transcript" })).toBe(toggle);
  expect(toggle.hasAttribute("aria-label")).toBe(false);
  expect((await axe.run(toggle, { runOnly: ["label-content-name-mismatch"] })).violations).toEqual([]);
  expect(toggle.textContent).toBe("Hide transcript");
  expect(toggle.getAttribute("aria-expanded")).toBe("true");
  const text = document.getElementById(toggle.getAttribute("aria-controls")!)!;
  await within(text).findByText("The words of memo-1.txt.");
  const engines = within(text).getByRole("radiogroup", { name: "Which transcript" });
  expect(engines.getAttribute("data-part")).toBe("jn-seg");
  const radio = (name: string) => within(engines).getByRole("radio", { name });
  expect(radio("Whisper").getAttribute("aria-checked")).toBe("true");
  expect([radio("Whisper").tabIndex, radio("Nemotron").tabIndex]).toEqual([0, -1]);
  radio("Whisper").focus();
  await user.keyboard("{ArrowRight}");
  expect(focused()).toBe(radio("Nemotron"));
  expect(radio("Nemotron").getAttribute("aria-checked")).toBe("true");
  await within(text).findByText("The words of memo-1.nemotron.txt.");
  await user.click(toggle);
  expect(toggle.getAttribute("aria-expanded")).toBe("false");
  expect(toggle.textContent).toBe("Transcript");
});

test("a recording's seek says where it is as a clock; the arrows move five seconds, the Page keys thirty, held at the ends", async () => {
  const user = await page();
  await opened();
  expect(screen.queryByRole("slider")).toBeNull();
  await user.click(playMemo());
  // The card's seek, and the phone's mini player's.
  const seeks = await screen.findAllByRole("slider", { name: "Where in Voice memo" });
  expect(seeks).toHaveLength(2);
  const [seek] = seeks;
  await waitFor(() => expect(seek.getAttribute("aria-valuetext")).toBe("0:00 of 4:12"));
  expect((seek as HTMLInputElement).disabled).toBe(false);
  seek.focus();
  await user.keyboard("{ArrowRight}");
  expect(seek.getAttribute("aria-valuetext")).toBe("0:05 of 4:12");
  await user.keyboard("{ArrowUp}{PageUp}");
  expect(seek.getAttribute("aria-valuetext")).toBe("0:40 of 4:12");
  await user.keyboard("{ArrowLeft}{ArrowDown}");
  expect(seek.getAttribute("aria-valuetext")).toBe("0:30 of 4:12");
  await user.keyboard("{PageDown}{ArrowLeft}");
  expect(seek.getAttribute("aria-valuetext")).toBe("0:00 of 4:12");
  // Held at the start: the next step on is five seconds in, not back to nothing.
  await user.keyboard("{ArrowRight}");
  expect(seek.getAttribute("aria-valuetext")).toBe("0:05 of 4:12");
  await user.keyboard("{ArrowLeft}");
  expect(seek.getAttribute("aria-valuetext")).toBe("0:00 of 4:12");
  // The mini player's says the same.
  expect(seeks[1].getAttribute("aria-valuetext")).toBe("0:00 of 4:12");
  for (let i = 0; i < 10; i++) await user.keyboard("{PageUp}");
  expect(seek.getAttribute("aria-valuetext")).toBe("4:12 of 4:12");
  // Held at the end too: a step back is five seconds from the end.
  await user.keyboard("{ArrowLeft}");
  expect(seek.getAttribute("aria-valuetext")).toBe("4:07 of 4:12");
});

test("on a desk the days and the side pane each fold from the day's bar, say so, and stay as left on a reload", async () => {
  const user = await page();
  await opened();
  const shell = document.querySelector(".jn")!;
  const daysButton = screen.getByRole("button", { name: "Days list" });
  const sideButton = screen.getByRole("button", { name: "Outline pane" });
  expect(daysButton.getAttribute("aria-controls")).toBe(document.querySelector(".jn-list")!.id);
  expect(sideButton.getAttribute("aria-controls")).toBe(document.querySelector(".jn-side")!.id);
  expect([daysButton, sideButton].map((b) => b.getAttribute("aria-expanded"))).toEqual(["true", "true"]);

  await user.click(daysButton);
  expect(daysButton.getAttribute("aria-expanded")).toBe("false");
  expect(daysButton.title).toBe("Show the days");
  expect(shell.classList.contains("jn--fold-days")).toBe(true);
  expect(shell.classList.contains("jn--fold-side")).toBe(false);

  // The keyboard reaches the other: Enter on it folds the side pane too, on its own.
  sideButton.focus();
  await user.keyboard("{Enter}");
  expect(sideButton.getAttribute("aria-expanded")).toBe("false");
  expect(shell.classList.contains("jn--fold-side")).toBe(true);
  expect(JSON.parse(localStorage.getItem(PANES_KEY)!)).toEqual({ days: true, side: true });

  cleanup();
  await page();
  await opened();
  expect(document.querySelector(".jn")!.className).toContain("jn--fold-days jn--fold-side");
  await user.click(screen.getByRole("button", { name: "Days list" }));
  expect(JSON.parse(localStorage.getItem(PANES_KEY)!)).toEqual({ days: false, side: true });
  await noViolations();
});

test("a phone keeps its own layout: no fold buttons, and panes folded at a desk are not folded there", async () => {
  localStorage.setItem(PANES_KEY, JSON.stringify({ days: true, side: true }));
  phone = true;
  const user = await page();
  await user.click(dayLink("2026-11-08"));
  await opened();
  expect(document.querySelector(".jn")!.className).toBe("jn jn--open");
  expect(screen.queryByRole("button", { name: /^(Days list|Outline pane)$/ })).toBeNull();
});

test("axe finds nothing wrong: the page, and with a transcript open and a recording playing", async () => {
  const user = await page();
  await opened();
  await noViolations();
  await user.click(screen.getByRole("button", { name: "Transcript" }));
  await screen.findByText("The words of memo-1.txt.");
  await user.click(playMemo());
  await screen.findAllByRole("slider");
  await noViolations();
});

test("a title that only names its day by its file's name is said in words; a title with more to say is his, and stays", () => {
  expect(["Journal 2026-12-07", "2026-12-07", "Monday 2026-12-07", "  journal 2026-12-07 "].map((title) => namesOnlyDay(title, "2026-12-07"))).toEqual([true, true, true, true]);
  expect(["A slow run, then lunch", "Journal 2026-12-06", "2026-12-07, the long one", "My journal 2026-12-07"].map((title) => namesOnlyDay(title, "2026-12-07"))).toEqual([false, false, false, false]);
});
