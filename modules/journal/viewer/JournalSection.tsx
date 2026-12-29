// The Journal page (the journal module's page half; docs/console.md's "Journal"): A · Notebook's Days, read-only, as
// the captain chose it (firstmate's la-journal-page-explore report, 9 November 2026). On a desk, three panes: the days
// by month (their names and sizes alone, and once a day is opened its first heading), the day drawn from its
// Journals/<day>.md (Markdown.tsx), and its side pane (SidePane.tsx: outline, sources with their recordings and
// transcripts, the cleaner's edits). On a phone, the list, then the day with its sources under it and a player docked
// at its foot. Obsidian edits a day: "Open in Obsidian" (on a phone "Edit in Obsidian") opens it there.
//
// A day is read only when it is opened (each read kept in the trail of content reads by the module's route): on a
// desk, opening the page opens its latest day, as a notebook opens on its last page; on a phone nothing is read until
// a day is tapped. The day open is in the address (?day=YYYY-MM-DD), so a reload, the back button or a link opens it.
// Under the day's words, what the other modules draw beside a day (the SDK's DayAlongside: the photos attached to it).
//
// The keyboard: the days are one Tab stop (the seam's Stops), on the day open, ↑↓ along them; a change of day that takes
// the focused control away (the day's own, or on a phone the list) hands the focus to the day opened, or back to the
// day left in the list (the seam's useRefocus).
//
// On a desk the days and the side pane each fold out of the way from a button at either end of the day's bar, and the
// day takes the width (panes.ts keeps which on this device). Folding is instant: going about is calm.

import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode, type RefObject } from "react";
import { Button, DayAlongside, Icon, type IconDrawing, LOCALE, Stop, Stops, timeText, Tip, useRefocus, type View } from "life-archive/sdk/viewer.ts";
import { dayKey } from "life-archive/sdk/wire.ts";
import { DAY_NAME, dayPath, daysPath, obsidianUrl, type JournalDay, type JournalDayRow, type JournalDays, type JournalSource } from "../wire.ts";
import { noteAsset, rawFileOf } from "./links.ts";
import { MarkdownBlock, MarkdownBlocks, type MarkdownLinks } from "./Markdown.tsx";
import { parseMarkdown, plainText, sectionsOf, tally } from "./markdown.ts";
import { clock, usePlayer, type Player } from "./player.ts";
import { getJson, PlayButton, playableOf, Seek, SidePane, sourceName, useReads, type OutlineEntry } from "./SidePane.tsx";
import { useFolded, type Folded, type Pane } from "./panes.ts";
import "./journal.css";

/** The Journal aspect's key in the registry. */
export const JOURNAL_ASPECT = "journal";

export function journalViews(): View[] {
  return [
    {
      key: "journal-days",
      label: "Days",
      aspects: [JOURNAL_ASPECT],
      section: "days",
      blurb: "Every day's journal from the vault, read as Obsidian shows it, with its recordings and transcripts beside it.",
      fill: true,
      component: () => <JournalDaysView />,
    },
  ];
}

const PHONE = "(max-width: 899px)";
const LIST_ID = "jn-list";
const SIDE_ID = "jn-side";

const glyph = (body: ReactNode): IconDrawing => ({ viewBox: "0 0 24 24", body });
/** A window with a pane at its left (the days) or its right (the side pane). */
const PANE_LEFT = glyph(<path d="M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM9.5 4v16" />);
const PANE_RIGHT = glyph(<path d="M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM14.5 4v16" />);

const noon = (day: string) => new Date(`${day}T12:00:00Z`);
const weekday = (day: string, width: "long" | "short" = "long") => noon(day).toLocaleDateString(LOCALE, { weekday: width, timeZone: "UTC" });
const monthOf = (day: string) => noon(day).toLocaleDateString(LOCALE, { month: "long", year: "numeric", timeZone: "UTC" });
const shortDay = (day: string) => noon(day).toLocaleDateString(LOCALE, { day: "numeric", month: "short", timeZone: "UTC" });
/** A day as its page's title, in words: "Monday 7 December 2026". */
export const dayTitle = (day: string) => noon(day).toLocaleDateString(LOCALE, { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
/**
 * Whether a file's title only names its day by its file's name, alone or after one word ("Journal 2026-12-07",
 * "Monday 2026-12-07", "2026-12-07"): the page then says the day in words (dayTitle). A title with more to say is
 * his, and stays.
 */
export const namesOnlyDay = (title: string, day: string) => new RegExp(`^(?:\\p{L}+\\s+)?${day}$`, "u").test(title.trim());

const dayInAddress = (): string | null => {
  const day = new URLSearchParams(location.search).get("day");
  return day && DAY_NAME.test(day) ? day : null;
};

function addressOf(day: string | null): string {
  const query = new URLSearchParams(location.search);
  if (day) query.set("day", day);
  else query.delete("day");
  const search = query.toString();
  return `${location.pathname}${search ? `?${search}` : ""}`;
}

/** Whether the window is a phone's, following it as it changes. */
function usePhone(): boolean {
  const [phone, setPhone] = useState(() => matchMedia(PHONE).matches);
  useEffect(() => {
    const media = matchMedia(PHONE);
    const follow = () => setPhone(media.matches);
    follow();
    media.addEventListener("change", follow);
    return () => media.removeEventListener("change", follow);
  }, []);
  return phone;
}

/** The day `day`'s link in the list, while it is drawn. */
const dayLink = (root: HTMLElement | null, day: string): HTMLElement | null => root?.querySelector<HTMLElement>(`.jn-day[data-day="${day}"]`) ?? null;

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function sizeText(bytes: number): string {
  return bytes < 1024 ? `${bytes} B` : `${(bytes / 1024).toFixed(bytes < 10_240 ? 1 : 0)} KB`;
}

/** A day row's line under its title: what its sources' names and its file's size say. */
function rowMeta(row: JournalDayRow): string {
  const parts = [
    row.memos > 0 ? plural(row.memos, "memo") : null,
    row.calls > 0 ? plural(row.calls, "call") : null,
    row.others > 0 ? plural(row.others, "other source") : null,
    row.bytes !== null ? sizeText(row.bytes) : "not written yet",
  ];
  return parts.filter(Boolean).join(" · ");
}


function JournalDaysView() {
  const [days, setDays] = useState<JournalDays | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(dayInAddress);
  const [filter, setFilter] = useState("");
  const [titles, setTitles] = useState<Record<string, string>>({});
  const [folded, fold] = useFolded();
  // A phone keeps its own layout (the list, or the day with its side pane under it): no pane folds there.
  const desk = !usePhone();
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const abort = new AbortController();
    getJson<JournalDays>(daysPath(), abort.signal)
      .then((answer) => {
        setDays(answer);
        // On a desk the page opens on its latest day, as a notebook does; a phone starts at the list.
        if (!dayInAddress() && answer.days[0] && !matchMedia(PHONE).matches) {
          history.replaceState(history.state, "", addressOf(answer.days[0].day));
          setOpen(answer.days[0].day);
        }
      })
      .catch((error: Error) => abort.signal.aborted || setProblem(error.message));
    return () => abort.abort();
  }, []);

  // What a change of day takes off the page (the day's own controls; on a phone the list, once a day is open) hands the
  // focus on: to the day opened, or back to the day left, in the list.
  const refocus = useRefocus();
  const openNow = useRef(open);
  openNow.current = open;
  /** Before the day open becomes `to`: a focus on the page (on `from`, the control pressed, else wherever it is) that the change takes away goes to the day opened, or to the day left in the list. */
  const handOn = useCallback(
    (to: string | null, from: Element | null) => {
      // Only a focus on the page is handed on: one elsewhere (the browser's own Back) is left alone.
      const at = from ?? document.activeElement;
      if (!at || !root.current?.contains(at)) return;
      const left = openNow.current;
      const list = (): HTMLElement | null | undefined =>
        // The day left; filtered out, the first day shown; none shown, the filter.
        (left ? dayLink(root.current, left) : null) ?? root.current?.querySelector<HTMLElement>(".jn-day") ?? root.current?.querySelector<HTMLElement>(".jn-list input");
      refocus.after(() => (to ? root.current?.querySelector<HTMLElement>(".jn-doc") : list()), at);
    },
    [refocus],
  );

  useEffect(() => {
    const moved = () => {
      const to = dayInAddress();
      handOn(to, null);
      setOpen(to);
    };
    addEventListener("popstate", moved);
    return () => removeEventListener("popstate", moved);
  }, [handOn]);

  /** Opens `day` (or the list, on a phone) at a new address; `from` is the control pressed (event.currentTarget), whose focus is handed on if the change takes it away. */
  const go = useCallback(
    (day: string | null, from: Element | null = null) => {
      handOn(day, from);
      history.pushState(history.state, "", addressOf(day));
      setOpen(day);
    },
    [handOn],
  );

  const shown = useMemo(() => {
    const words = filter.trim().toLowerCase();
    if (!days || !words) return days?.days ?? [];
    return days.days.filter((row) => [row.day, weekday(row.day), monthOf(row.day), titles[row.day] ?? ""].some((text) => text.toLowerCase().includes(words)));
  }, [days, filter, titles]);

  const titled = useCallback((day: string, title: string) => setTitles((was) => (was[day] === title ? was : { ...was, [day]: title })), []);

  if (problem) return <p className="jn-message">The journals are not available: {problem}</p>;
  if (!days) return <p className="jn-message">Reading the vault's days…</p>;
  if (days.days.length === 0) return <p className="jn-message">There are no journals in the vault's Journals/ yet.</p>;

  const groups: { month: string; rows: JournalDayRow[] }[] = [];
  for (const row of shown) {
    const month = monthOf(row.day);
    if (groups.at(-1)?.month !== month) groups.push({ month, rows: [] });
    groups.at(-1)!.rows.push(row);
  }
  const oldest = days.days.at(-1)!.day;

  return (
    // A pane folds only beside a day: with none open, the list is all there is to pick one from.
    <div ref={root} className={`jn${open ? " jn--open" : ""}${desk && open && folded.days ? " jn--fold-days" : ""}${desk && open && folded.side ? " jn--fold-side" : ""}`}>
      <aside id={LIST_ID} className="jn-list" aria-label="Days">
        <h1 className="jn-list__title">Journal</h1>
        <div className="jn-list__find">
          <label className="jn-field">
            <Icon name="search" />
            <input type="search" placeholder="Filter days" value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Filter days by date, weekday or month" />
          </label>
          <div className="jn-list__count">
            <span>{plural(days.days.length, "day")}</span>
            <span>since {noon(oldest).toLocaleDateString(LOCALE, { month: "short", year: "numeric", timeZone: "UTC" })}</span>
          </div>
        </div>
        {/* One Tab stop for every day, on the day open (else the first shown), ↑↓ along them, Home and End to the ends. */}
        <Stops className="jn-days" arrows="column" current={open ?? undefined}>
          {groups.length === 0 && <p className="jn-message">No day matches.</p>}
          {groups.map(({ month, rows }) => (
            <div key={month}>
              <div className="jn-month">{month}</div>
              {rows.map((row) => (
                <Stop
                  as="a"
                  key={row.day}
                  stop={row.day}
                  data-day={row.day}
                  href={addressOf(row.day)}
                  className={`jn-day${row.day === open ? " is-current" : ""}`}
                  aria-current={row.day === open ? "page" : undefined}
                  onClick={(event: MouseEvent<HTMLElement>) => {
                    if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
                    event.preventDefault();
                    go(row.day, event.currentTarget);
                  }}
                >
                  <span className="jn-day__date"><b>{Number(row.day.slice(8))}</b><i>{weekday(row.day, "short")}</i></span>
                  <span className="jn-day__body">
                    <span className="jn-day__title">{titles[row.day] ?? weekday(row.day)}</span>
                    <span className="jn-day__meta">{rowMeta(row)}</span>
                  </span>
                </Stop>
              ))}
            </div>
          ))}
        </Stops>
      </aside>
      {open ? <DayView key={open} day={open} vault={days.vault} known={days.days} go={go} titled={titled} root={root} folded={desk ? folded : null} fold={fold} /> : <section className="jn-doc jn-doc--empty"><p className="jn-message">Pick a day.</p></section>}
    </div>
  );
}

/** A desk's button folding a pane out of the way, and bringing it back; none on a phone (`folded` null). */
function FoldButton({ pane, folded, fold }: { pane: Pane; folded: Folded | null; fold: (pane: Pane) => void }) {
  if (!folded) return null;
  const days = pane === "days";
  const shown = !folded[pane];
  const what = days ? "the days" : "the outline, sources and edits";
  return (
    <Button
      className={`jn-fold jn-fold--${pane}`}
      label={days ? "Days list" : "Outline pane"}
      aria-expanded={shown}
      aria-controls={days ? LIST_ID : SIDE_ID}
      title={`${shown ? "Hide" : "Show"} ${what}`}
      onPress={() => fold(pane)}
    >
      <Icon name={days ? PANE_LEFT : PANE_RIGHT} />
    </Button>
  );
}

function DayView({ day, vault, known, go, titled, root, folded, fold }: {
  day: string; vault: string; known: readonly JournalDayRow[]; go: (day: string | null, from?: Element | null) => void;
  titled: (day: string, title: string) => void; root: RefObject<HTMLDivElement | null>; folded: Folded | null; fold: (pane: Pane, to?: boolean) => void;
}) {
  // The day is read once as it opens (each open one read in the trail).
  const answer: JournalDay | Error | null = useReads<JournalDay>([dayPath(day)])[dayPath(day)] ?? null;
  const [openTranscript, setOpenTranscript] = useState<string | null>(null);
  const player = usePlayer();

  // A body, not an arrow's value: a browser's scrollTo may answer a promise, which React would take for a cleanup.
  useEffect(() => {
    root.current?.scrollTo(0, 0);
  }, [day, root]);

  const blocks = useMemo(() => (answer && !(answer instanceof Error) && answer.markdown !== null ? parseMarkdown(answer.markdown) : []), [answer]);
  const sections = useMemo(() => sectionsOf(blocks), [blocks]);

  useEffect(() => {
    const first = sections.find((s) => s.heading)?.heading;
    if (first) titled(day, plainText(first.children));
  }, [sections, day, titled]);

  /**
   * Takes the reader to the element `id` (a heading from the outline, a source's card from a link in the text): scrolled
   * to, and the focus there too, so the keyboard and a screen reader go on from it. A heading or a card is no control,
   * so it takes the focus from code alone (tabindex -1).
   */
  const reach = useCallback((id: string) => {
    const target = document.getElementById(id);
    if (!target) return;
    target.scrollIntoView({ behavior: "smooth", block: "start" });
    if (!target.hasAttribute("tabindex")) target.tabIndex = -1;
    target.focus({ preventScroll: true });
  }, []);

  const links: MarkdownLinks = useMemo(() => {
    const has = new Set(known.map((row) => row.day));
    const dayOf = (target: string) => {
      const name = target.replace(/\.md$/, "").replace(/^Journals\//, "");
      return DAY_NAME.test(name) && has.has(name) ? name : null;
    };
    const transcriptOf = (target: string) => {
      const file = rawFileOf(target, day);
      return answer && !(answer instanceof Error) && file ? answer.sources.find((s) => s.transcripts.some((t) => t.file === file)) : undefined;
    };
    const isRawFolder = (target: string) => new RegExp(`^(?:\\./)?raw/${day}/?$`).test(target);
    return {
      image: noteAsset,
      opens: (target) => dayOf(target) !== null || isRawFolder(target) || transcriptOf(target) !== undefined,
      href(target) {
        const other = dayOf(target);
        if (other) return addressOf(other);
        const source = transcriptOf(target);
        return `${addressOf(day)}#${source ? `jn-src-${source.id}` : "jn-sources"}`;
      },
      open(target) {
        const other = dayOf(target);
        if (other) return go(other), true;
        const source = transcriptOf(target);
        if (!source && !isRawFolder(target)) return false;
        if (source) setOpenTranscript(source.id);
        if (folded?.side) fold("side", false);
        requestAnimationFrame(() => reach(source ? `jn-src-${source.id}` : "jn-sources"));
        return true;
      },
    };
  }, [known, day, answer, go, reach, folded, fold]);

  const back = (
    <Button className="jn-back" onPress={(event) => go(null, event.currentTarget)}>
      <Icon name="prev" />
      Days
    </Button>
  );
  const obsidian = (
    <a className="jn-btn" href={obsidianUrl(vault, day)}>
      <Icon name="out" />
      <span className="jn-desk-only">Open in Obsidian</span>
      <span className="jn-phone-only">Edit in Obsidian</span>
    </a>
  );

  // The day's section is the same element from opening to read (drawn first in both, as its bar and its Back are in
  // it), so a focus handed to it, or on its Back, stays as the day arrives.
  const label = dayTitle(day);
  // The day's file by its name; its folder, and its sources' beside it, are in the side pane's "In the vault".
  const path = <span className="jn-path">{day}.md</span>;
  if (answer === null || answer instanceof Error) {
    return (
      <section className="jn-doc" aria-label={label} tabIndex={-1}>
        <div className="jn-bar"><FoldButton pane="days" folded={folded} fold={fold} />{back}{path}</div>
        <p className="jn-message">{answer ? `This day is not available: ${answer.message}` : "Opening the day…"}</p>
      </section>
    );
  }

  const sourceById = new Map<string, JournalSource>(answer.sources.map((s) => [s.id, s]));
  const citedBy = (ids: readonly string[]) => ids.map((id) => sourceById.get(id)).filter((s): s is JournalSource => s !== undefined);
  const outline: OutlineEntry[] = sections.flatMap((section) =>
    section.heading ? [{ id: `jn-${section.heading.id}`, level: section.heading.level, text: plainText(section.heading.children), at: citedBy(section.sources)[0]?.at ?? null }] : [],
  );
  const sectionOf = (source: JournalSource) => {
    const section = sections.find((s) => s.heading && s.sources.includes(source.id));
    return section?.heading ? plainText(section.heading.children) : null;
  };
  const { words } = tally(blocks.filter((b) => !(b.type === "heading" && b.level === 1)));
  const audioSeconds = answer.sources.reduce((n, s) => n + (s.audio && s.seconds ? s.seconds : 0), 0);
  // What the page says of the day nowhere else, on one line under its title: the hours it covers (its opening and
  // close as the server's answer gives them, so a day its next morning's sleep closed late says so), its words and its
  // minutes of audio. Its sections, its sources and the cleaner's guesses are beside it, counted or listed in the side
  // pane (Outline, Sources, The cleaner's edits), so they are not said again here.
  const facts = [
    `${weekday(answer.opens.slice(0, 10))} ${answer.opens.slice(11, 16)} → ${weekday(answer.closes.slice(0, 10))} ${answer.closes.slice(11, 16)}`,
    answer.markdown !== null ? plural(words, "word") : null,
    audioSeconds > 0 ? `${Math.max(1, Math.round(audioSeconds / 60))} min of audio` : null,
  ].filter(Boolean);
  const factsLine = <div className="jn-facts">{facts.map((fact) => <span key={fact}>{fact}</span>)}</div>;
  // The title leads the page, the facts under it; a day whose text opens with no title keeps them at its head. A
  // title that is only the file's name for the day is said in words, as the page with no text yet says it.
  const opening = sections[0]?.heading === null ? sections[0].blocks[0] : undefined;
  const opensWithTitle = opening?.type === "heading" && opening.level === 1;
  const rawTitle = opening?.type === "heading" && opening.level === 1 && namesOnlyDay(plainText(opening.children), day);

  return (
    <>
      <section className="jn-doc" aria-label={label} tabIndex={-1}>
        <div className="jn-bar">
          <FoldButton pane="days" folded={folded} fold={fold} />
          {back}
          {path}
          <span className="jn-bar__gap" />
          {answer.modifiedAt && (
            // What may have changed it is said nowhere else: a note the keyboard and a tap reach too.
            <Tip className="jn-changed" side="bottom" note="When the file last changed: in Obsidian, on the phone through iCloud, or by the morning's clean">
              <i />Changed {shortDay(dayKey(Date.parse(answer.modifiedAt)))}, {timeText(Date.parse(answer.modifiedAt))}
            </Tip>
          )}
          {obsidian}
          <FoldButton pane="side" folded={folded} fold={fold} />
        </div>
        <article className="jn-page">
          {answer.markdown === null ? (
            <>
              <h1>{dayTitle(day)}</h1>
              {factsLine}
              <p className="jn-message">No journal is written for this day yet; its sources are beside it, in raw/{day}/.</p>
            </>
          ) : (
            <div className="jn-md">
              {!opensWithTitle && factsLine}
              {sections.map((section, i) => (
                <div key={i} className="jn-section">
                  {section.heading && <SectionHead section={section} sources={citedBy(section.sources)} all={answer.sources} day={day} player={player} links={links} />}
                  {i === 0 && opensWithTitle ? (
                    <>
                      {rawTitle ? <h1>{dayTitle(day)}</h1> : <MarkdownBlocks blocks={section.blocks.slice(0, 1)} links={links} />}
                      {factsLine}
                      <MarkdownBlocks blocks={section.blocks.slice(1)} links={links} />
                    </>
                  ) : (
                    <MarkdownBlocks blocks={section.blocks} links={links} />
                  )}
                </div>
              ))}
            </div>
          )}
          <DayAlongside day={day} on="journal" />
        </article>
      </section>
      {/* One side pane: the desk's third column, and on a phone the day's foot, under its text. */}
      <SidePane id={SIDE_ID} day={answer} outline={outline} sectionOf={sectionOf} player={player} openTranscript={openTranscript} setOpenTranscript={setOpenTranscript} links={links} onOutline={reach} />
      {player.now && <MiniPlayer player={player} />}
    </>
  );
}

/** A section's heading, with a play button for the recording it was cleaned from, when it cites one with audio. */
function SectionHead({ section, sources, all, day, player, links }: {
  section: ReturnType<typeof sectionsOf>[number]; sources: readonly JournalSource[]; all: readonly JournalSource[]; day: string; player: Player; links: MarkdownLinks;
}) {
  const playable = sources.map((s) => playableOf(day, s, all)).find((p) => p !== null);
  return (
    <div className="jn-section__head">
      <MarkdownBlock block={section.heading!} links={links} />
      {playable && (
        <span className="jn-section__play" title={`Play ${sourceName(sources.find((s) => s.id === playable.key)!, all)}`}>
          <PlayButton item={playable} player={player} small />
        </span>
      )}
    </div>
  );
}

/** The phone's player, docked at the foot of the day while a recording is loaded. */
function MiniPlayer({ player }: { player: Player }) {
  const now = player.now!;
  return (
    <div className="jn-mini jn-phone-only">
      <PlayButton item={now} player={player} small />
      <div className="jn-mini__body">
        <div className="jn-mini__top">
          <b>{now.label}</b>
          <span className="jn-src__time">{clock(player.time)}{player.duration !== null ? ` / ${clock(player.duration)}` : ""}</span>
        </div>
        <Seek player={player} label={now.label} />
      </div>
    </div>
  );
}
