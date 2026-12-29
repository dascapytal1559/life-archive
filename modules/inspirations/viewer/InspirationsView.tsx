// The Inspirations page: the captain's saved things, by what they are about. Platforms, its first tab, is how many
// platforms they come from and how many each gives (the console draws it: `home`), each opening Recent narrowed to it.
// Recent is everything, newest first, or one platform's (and Hidden, behind a switch); an old link to Recent at the
// first tab's address (a page, an item open) goes on to Recent. By tag narrows to every tag picked, his own or, switched over, the AI's (never mixed);
// Search finds words in his caption, the title, author, description, link and both kinds of tags; Untagged is what he
// has not tagged yet. Each list is in pages of 48, its page in the address. A card shows its picture first and its link;
// it opens its item at the right (from the bottom on a phone): its picture (an Instagram post's small kept picture,
// which loads the live embed from Instagram only when clicked), its link out, his caption and his tags to edit, the
// AI's tags apart (with the model, and Make again), every save, and Hide. Tags is his
// vocabulary (rename, onto another to merge; what each covers; order; delete), and Changes the changesets of
// inspirations, each with Undo; every edit's notice offers Undo at once. Everything here is metadata (docs/features.md's
// "Inspirations"). The console (InspirationsSection.tsx) shows it under its Inspirations aspect: it
// gives the tabs' addresses there (`tabPath`) and draws its own blocks above from the counts the view fetched (`above`).
// The item panel is InspirationsItem.tsx; Tags and Changes are InspirationsTags.tsx.
//
// The keyboard: the cards are one Tab stop, the arrows moving among them by where they lie (the open item's card is
// the stop while one is open), Enter opening the item, whose panel gives the focus back to its card as it closes; a
// card's link out is the pointer's (the panel holds the same link). Which tags, his or the AI's, is one of two; the tags
// to narrow by are one Tab stop of toggles. No press drops the focus on nothing: a pager's end stays a stop that cannot
// act, the "only" chip hands the focus to the switch beside it, the notice's Undo to its ✕ and its ✕ back to where the
// edit came from.

import { useCallback, useEffect, useId, useMemo, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { Button, countText, dateText, Segmented, Stop, Stops, Toolbar, ToolbarButton, useRefocus, useStops, type StopsHandle } from "life-archive/sdk/viewer.ts";
import type { InspirationFilter, InspirationSummary, InspirationTagsAnswer, TagKind } from "../wire.ts";
import { fetchItems, fetchTags, undoChange } from "./api.ts";
import { itemName, platformLabel, shortLink, sourceLabel } from "./format.ts";
import { ItemPanel, Picture } from "./InspirationsItem.tsx";
import { InspirationsMap } from "./InspirationsMap.tsx";
import { ChangesList, TagManager } from "./InspirationsTags.tsx";
import {
  asksForRecent,
  INSPIRATIONS_TABS,
  inspirationsAddress,
  openItemOf,
  PAGE_SIZE,
  pageCount,
  pageNumbers,
  pageOf,
  tabFilter,
  type InspirationsTab,
} from "./tabs.ts";

const RECENT_TAB = INSPIRATIONS_TABS.find((t) => t.key === "recent")!;

/** A change just made, offered to undo. */
export interface Notice {
  text: string;
  changeset: number | null;
}

/** The cards drawn now, in order, and the cards beside the open item when it was last in the list (the next first). */
interface CardsDrawn {
  ids: number[];
  beside: { id: number; ids: number[] } | null;
}

/**
 * The card the focus goes to as the item `id`'s panel closes: its own (drawn anew, it may be, after an edit fetched the
 * list again), else, the item having left the list (hidden), the card that was next to it, else the one before, else
 * the first; null when no card is drawn.
 */
function cardAfterClose(id: number, drawn: CardsDrawn): number | null {
  if (drawn.ids.includes(id)) return id;
  const near = drawn.beside?.id === id ? drawn.beside.ids.find((other) => drawn.ids.includes(other)) : undefined;
  return near ?? drawn.ids[0] ?? null;
}

/** The first thing inside `root` that Tab would stop on (a set of stops' one stop among them), `skip`'s aside. */
function firstStop(root: Element | null | undefined, skip?: Element | null): HTMLElement | null {
  const stops = root?.querySelectorAll<HTMLElement>(':is(button, a[href], input, textarea, select, [tabindex]):not([tabindex="-1"]):not(:disabled)') ?? [];
  return [...stops].find((stop) => !skip?.contains(stop)) ?? null;
}

export function InspirationsView({
  tab,
  tabPath,
  above,
  home,
}: {
  tab: InspirationsTab;
  /** The address of each tab (the console's). */
  tabPath: (tab: InspirationsTab) => string;
  /** Drawn above the tab from the counts and tags, once they have come (the console's blocks). */
  above: (tags: InspirationTagsAnswer) => ReactNode;
  /** Platforms, the first tab, drawn from the counts (the console's chart). */
  home: (tags: InspirationTagsAnswer) => ReactNode;
}) {
  const top = useRef<HTMLDivElement>(null);
  // An old link to Recent, from when it was the first tab's address: on to Recent, the query kept, in the address's
  // place. The console is told on the next turn: on a first load its listener is not there yet (a child's effects run
  // before its parent's).
  const toRecent = tab.key === "" && asksForRecent(location.search);
  useEffect(() => {
    if (!toRecent) return;
    history.replaceState(null, "", tabPath(RECENT_TAB) + location.search);
    const later = setTimeout(() => dispatchEvent(new PopStateEvent("popstate")));
    return () => clearTimeout(later);
  }, [toRecent, tabPath]);
  // The query's part of the address (the filters and the item open), followed as the back button moves it.
  const [search, setSearch] = useState(() => location.search);
  useEffect(() => {
    const back = () => setSearch(location.search);
    addEventListener("popstate", back);
    return () => removeEventListener("popstate", back);
  }, []);
  useEffect(() => setSearch(location.search), [tab]);
  const filter = useMemo(() => tabFilter(tab, search), [tab, search]);
  const open = openItemOf(search);
  const page = pageOf(search);
  // A new filter starts at the list's first page; opening or closing an item keeps the page.
  const go = useCallback(
    (next: InspirationFilter, item: number | null, { replace = false, page = 1 } = {}) => {
      const address = inspirationsAddress(tabPath(tab), tab, next, item, page);
      if (address !== location.pathname + location.search) history[replace ? "replaceState" : "pushState"](null, "", address);
      setSearch(location.search);
    },
    [tab, tabPath],
  );

  // Every change made here (or seen when the page comes back into view) asks again.
  const [version, setVersion] = useState(0);
  const refresh = useCallback(() => setVersion((v) => v + 1), []);
  useEffect(() => {
    const back = () => document.hidden || refresh();
    document.addEventListener("visibilitychange", back);
    return () => document.removeEventListener("visibilitychange", back);
  }, [refresh]);

  const [tags, setTags] = useState<InspirationTagsAnswer | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const abort = new AbortController();
    fetchTags(abort.signal)
      .then((answer) => {
        setTags(answer);
        setError(null);
      })
      .catch((e: Error) => abort.signal.aborted || setError(e.message));
    return () => abort.abort();
  }, [version]);

  const [notice, setNotice] = useState<Notice | null>(null);
  // Where the edit a notice tells of came from (the control pressed, if the focus was on one): its ✕ gives the focus
  // back there.
  const noticeFrom = useRef<Element | null>(null);
  const done = useCallback(
    (next: Notice) => {
      const active = document.activeElement;
      if (active && active !== document.body) noticeFrom.current = active;
      setNotice(next);
      refresh();
    },
    [refresh],
  );
  const refocus = useRefocus();
  const hiddenSwitch = useRef<HTMLInputElement>(null);
  const noticeBox = useRef<HTMLParagraphElement>(null);
  const dismiss = useRef<HTMLButtonElement>(null);
  /** Where the focus goes once the notice is dismissed: back where its edit came from, else the first stop below it. */
  const afterNotice = () => {
    const from = noticeFrom.current;
    if (from instanceof HTMLElement && from.isConnected && !noticeBox.current?.contains(from) && !from.matches(":disabled") && from.checkVisibility?.() !== false) return from;
    return firstStop(top.current, noticeBox.current);
  };
  const undo = async (changeset: number) => {
    try {
      await undoChange(changeset);
      setNotice({ text: `Undone (#${changeset}).`, changeset: null });
      refresh();
    } catch (e) {
      setNotice({ text: (e as Error).message, changeset: null });
    }
  };

  // The panel closing gives the focus to its item's card by its key, not to the element that opened it: an edit made in
  // the panel fetches the list again, which may draw that card anew or take it away (hidden). Given before the panel
  // leaves the page, so the sheet, finding the focus already out of it, gives none back itself.
  const cards = useStops();
  const drawn = useRef<CardsDrawn>({ ids: [], beside: null });
  const closeItem = (id: number) => {
    const card = cardAfterClose(id, drawn.current);
    if (card !== null) cards.focus(String(card));
    else (hiddenSwitch.current ?? firstStop(top.current))?.focus();
    go(filter, null, { page });
  };

  if (toRecent) return null;

  let body: ReactNode;
  // Whether the tab shows a list of cards, to which a closing panel gives the focus (elsewhere, the map, the sheet gives
  // it back to what opened it).
  let listed = false;
  switch (tab.key) {
    case "":
      body = tags && home(tags);
      break;
    case "tags":
      body = tags && <TagManager tags={tags} onDone={done} />;
      break;
    case "changes":
      body = <ChangesList version={version} onUndo={undo} />;
      break;
    case "map":
      body = <InspirationsMap onOpen={(id) => go(filter, id)} />;
      break;
    default:
      listed = (tab.key !== "search" || filter.q.trim() !== "") && (tab.key !== "by-tag" || filter.tags.length > 0);
      body = (
        <>
          {tab.key === "by-tag" && tags && <TagPicker tags={tags} filter={filter} onChange={(next) => go(next, null)} />}
          {tab.key === "search" && <SearchBox filter={filter} onChange={(next) => go(next, null, { replace: true })} />}
          {listed ? (
            <ItemList
              filter={filter}
              page={page}
              version={version}
              counted={tab.key !== "recent" || filter.hidden || filter.platform !== ""}
              open={open}
              cards={cards}
              drawn={drawn.current}
              onOpen={(id) => go(filter, id, { page })}
              onPage={(next, { replace = false, keys = false } = {}) => {
                go(filter, null, { page: next, replace });
                // The page scrolls inside its frame, not the window: its top back in view. Not for a press from the keys,
                // whose focus stays on the pager and is kept in sight there (Pager), lest it be scrolled away.
                if (!replace && !keys) top.current?.scrollIntoView({ block: "start" });
              }}
            />
          ) : (
            <p className="insp__hint">{tab.key === "search" ? "Type a word: it is looked for in your words, the title, author, description, link and tags." : "Pick one tag or more: the items with all of them are listed."}</p>
          )}
        </>
      );
  }

  return (
    <div className={`insp${tab.key === "map" ? " insp--fill" : ""}`} ref={top}>
      {/* The Map's own line says what is on it, and its room is the map's: no counts above it. */}
      {tags && tab.key !== "map" && above(tags)}
      <div className="insp__top">
        {(!tags || error) && <p className="insp__meta">{error ?? "Loading…"}</p>}
        {tab.key === "recent" && filter.platform && (
          // A press takes the filter off, and the chip with it: a plain button saying so, the focus handed to the switch.
          <Button
            className="insp__tag insp__only"
            touch="rare"
            label={`${platformLabel(filter.platform)} only: every platform's again`}
            title="Every platform's again"
            onPress={(event) => {
              refocus.after(() => hiddenSwitch.current ?? firstStop(top.current), event.currentTarget);
              go({ ...filter, platform: "" }, null);
            }}
          >
            {platformLabel(filter.platform)} only <span aria-hidden="true">✕</span>
          </Button>
        )}
        {(tab.key === "recent" || tab.key === "by-tag" || tab.key === "search") && (
          <label className="insp__switch" data-touch="rare">
            <input ref={hiddenSwitch} type="checkbox" checked={filter.hidden} onChange={(event) => go({ ...filter, hidden: event.target.checked }, null)} />
            Hidden instead
          </label>
        )}
      </div>
      {notice && (
        // Only the words are said as they change; the buttons beside them are no news.
        <p className="insp__notice" ref={noticeBox}>
          <span role="status">{notice.text}</span>
          {notice.changeset !== null && (
            <Button
              className="insp__button"
              onPress={(event) => {
                refocus.after(() => dismiss.current, event.currentTarget);
                void undo(notice.changeset!);
              }}
            >
              Undo
            </Button>
          )}
          <Button
            ref={dismiss}
            className="insp__dismiss"
            label="Dismiss"
            onPress={(event) => {
              refocus.after(afterNotice, event.currentTarget);
              setNotice(null);
            }}
          >
            ✕
          </Button>
        </p>
      )}
      {body}
      {open !== null && <ItemPanel id={open} version={version} vocabulary={tags?.tags.map((t) => t.name) ?? []} onClose={() => (listed ? closeItem(open) : go(filter, null, { page }))} onDone={done} />}
    </div>
  );
}

/** Which tags By tag narrows by: his, or the AI's. */
const KINDS = [
  { key: "manual", label: "My tags" },
  { key: "ai", label: "AI tags" },
];

/** By tag's picker: his tags or the AI's, each with how many items have it; picking several narrows to items with all. */
function TagPicker({ tags, filter, onChange }: { tags: InspirationTagsAnswer; filter: InspirationFilter; onChange: (next: InspirationFilter) => void }) {
  const choices = filter.tagKind === "ai" ? tags.aiTags : tags.tags;
  const toggle = (name: string) =>
    onChange({ ...filter, tags: filter.tags.includes(name) ? filter.tags.filter((tag) => tag !== name) : [...filter.tags, name] });
  const kind = (tagKind: TagKind) => onChange({ ...filter, tagKind, tags: [] });
  return (
    <div className="insp__picker">
      <Segmented part="insp-kinds" touch="rare" label="Which tags" segments={KINDS} chosen={filter.tagKind} onChoose={(key) => kind(key as TagKind)} />
      {choices.length === 0 ? (
        <div className="insp__chips">
          <span className="insp__hint">{filter.tagKind === "ai" ? "No AI tags yet." : "No tags yet: add them on an item, or in Tags."}</span>
        </div>
      ) : (
        <Toolbar part="insp-tags" label={filter.tagKind === "ai" ? "AI tags" : "My tags"}>
          {choices.map((tag) => (
            <ToolbarButton
              key={tag.name}
              part="insp-tag"
              touch="rare"
              className={`insp__tag${filter.tagKind === "ai" ? " insp__tag--ai" : ""}`}
              pressed={filter.tags.includes(tag.name)}
              onPress={() => toggle(tag.name)}
            >
              {tag.name} <span className="insp__count">{tag.count}</span>
            </ToolbarButton>
          ))}
        </Toolbar>
      )}
    </div>
  );
}

function SearchBox({ filter, onChange }: { filter: InspirationFilter; onChange: (next: InspirationFilter) => void }) {
  const [text, setText] = useState(filter.q);
  // The address follows a moment after typing stops.
  useEffect(() => {
    if (text === filter.q) return;
    const later = setTimeout(() => onChange({ ...filter, q: text }), 250);
    return () => clearTimeout(later);
  }, [text]);
  return (
    <input
      className="insp__search"
      type="search"
      placeholder="Search your inspirations"
      aria-label="Search your inspirations"
      value={text}
      autoFocus
      onChange={(event) => setText(event.target.value)}
    />
  );
}

/** A list's items, newest first, a page of PAGE_SIZE at a time. */
function ItemList({ filter, page, version, counted, open, cards, drawn, onOpen, onPage }: {
  filter: InspirationFilter;
  page: number;
  version: number;
  counted: boolean;
  /** The item open in the panel, whose card is the grid's Tab stop. */
  open: number | null;
  /** The cards' handle, for the focus given to a card from the view. */
  cards: StopsHandle;
  /** Kept up to date here for the view: the cards drawn, and the ones beside the open item's. */
  drawn: CardsDrawn;
  onOpen: (id: number) => void;
  /** Goes to `page`: in the address's place (`replace`), or pressed from the keys (`keys`), the focus on the pager. */
  onPage: (page: number, how?: { replace?: boolean; keys?: boolean }) => void;
}) {
  const [items, setItems] = useState<InspirationSummary[] | null>(null);
  const [total, setTotal] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const key = JSON.stringify(filter);
  useEffect(() => {
    const abort = new AbortController();
    fetchItems(filter, (page - 1) * PAGE_SIZE, PAGE_SIZE, abort.signal)
      .then((answer) => {
        setItems(answer.items);
        setTotal(answer.total);
        setError(null);
      })
      .catch((e: Error) => abort.signal.aborted || setError(e.message));
    return () => abort.abort();
  }, [key, page, version]);
  useEffect(() => {
    drawn.ids = items?.map((item) => item.id) ?? [];
    const at = open === null ? -1 : drawn.ids.indexOf(open);
    if (open !== null && at >= 0) drawn.beside = { id: open, ids: [drawn.ids[at + 1], drawn.ids[at - 1]].filter((id) => id !== undefined) };
  }, [items, open, drawn]);
  useEffect(() => () => void (drawn.ids = []), [drawn]);
  const pages = pageCount(total);
  // A page past the last (items hidden since, an old link) goes to the last.
  useEffect(() => {
    if (items && items.length === 0 && total > 0 && page > pages) onPage(pages, { replace: true });
  }, [items, total, page, pages]);
  if (error) return <p className="viewer__error">{error}</p>;
  if (!items) return <p className="insp__hint">Loading…</p>;
  if (items.length === 0) return <p className="insp__hint">{total > 0 ? "Loading…" : filter.hidden ? "Nothing hidden here." : "Nothing here yet."}</p>;
  const first = (page - 1) * PAGE_SIZE + 1;
  return (
    <>
      {(counted || pages > 1) && (
        <p className="insp__meta">
          {pages > 1 ? `${countText(first)}–${countText(first + items.length - 1)} of ${countText(total)}` : `${countText(total)} ${total === 1 ? "item" : "items"}`}
        </p>
      )}
      {/* One Tab stop, the arrows by where the cards lie (the grid's columns change with the width). */}
      <Stops as="ul" className="insp__grid" aria-label="Items" arrows="layout" current={open === null ? undefined : String(open)} handle={cards}>
        {items.map((item) => (
          <li key={item.id}>
            <Card item={item} onOpen={() => onOpen(item.id)} />
          </li>
        ))}
      </Stops>
      {pages > 1 && <Pager page={page} pages={pages} drawn={items} onPage={onPage} />}
    </>
  );
}

/**
 * The list's pages: Newer and Older, and the pages by number around this one. Newer on the first page and Older on the
 * last cannot act, and stay where the focus is (aria-disabled), so a press that reaches an end keeps it. A press from
 * the keys (Enter or Space: a click with no pointer's count) leaves the page where it is scrolled, and once the new
 * page's cards are drawn brings the button that has the focus into sight, wherever they put the pager; a pointer's press
 * scrolls to the page's top (the view's).
 */
function Pager({ page, pages, drawn, onPage }: { page: number; pages: number; drawn: unknown; onPage: (page: number, how: { keys: boolean }) => void }) {
  const kept = useRef<HTMLElement | null>(null);
  const press = (event: MouseEvent<HTMLButtonElement>, to: number) => {
    const keys = event.detail === 0;
    kept.current = keys ? event.currentTarget : null;
    onPage(to, { keys });
  };
  // The new page's cards drawn (`drawn` is them): the button pressed from the keys, if it still has the focus, in sight.
  useEffect(() => {
    const button = kept.current;
    kept.current = null;
    if (button && button === document.activeElement) button.scrollIntoView({ block: "nearest" });
  }, [drawn]);
  return (
    <nav className="insp__pager" aria-label="Pages">
      <Button className="insp__button" disabled={page <= 1} focusableWhenDisabled onPress={(event) => page > 1 && press(event, page - 1)}>
        ‹ Newer
      </Button>
      <span className="insp__pages">
        {pageNumbers(page, pages).map((n, i) =>
          n === null ? (
            <span key={`gap${i}`} className="insp__gap">
              …
            </span>
          ) : (
            <Button key={n} className="insp__page" touch="rare" aria-current={n === page ? "page" : undefined} label={`Page ${n}`} onPress={(event) => press(event, n)}>
              {n}
            </Button>
          ),
        )}
      </span>
      <Button className="insp__button" disabled={page >= pages} focusableWhenDisabled onPress={(event) => page < pages && press(event, page + 1)}>
        Older ›
      </Button>
    </nav>
  );
}

/**
 * An item in the list: its picture first, what it is, his and the AI's tags; and its link, always there, beneath. The
 * card's button is one of the grid's stops. It holds the item's name and nothing more, so its name is every word it
 * shows (WCAG 2.5.3, label in name: what a speech user reads on it reaches it); the rest of the card, beside it, is its
 * description, and a press anywhere on the card is a press on it (inspirations.css stretches its pressable box over
 * the card). The link out is the pointer's: out of the Tab order, as the item's panel, a press away, holds the same
 * link, and over the button's box so a press on it opens the link.
 */
function Card({ item, onOpen }: { item: InspirationSummary; onOpen: () => void }) {
  const id = useId();
  const caption = Boolean(item.caption && item.title);
  const about = [`${id}-source`, caption && `${id}-caption`, item.tags.length > 0 && `${id}-tags`, `${id}-ai`].filter(Boolean).join(" ");
  return (
    <div className="card card--flush insp__card">
      <Picture item={item} className="insp__picture" />
      <div className="insp__card-body">
        <Stop stop={String(item.id)} className="insp__card-open" aria-describedby={about} onClick={onOpen}>
          <span className="insp__name">{itemName(item)}</span>
        </Stop>
        <span className="insp__source" id={`${id}-source`}>
          {sourceLabel(item)}
          {item.author ? ` · ${item.author}` : ""} · {dateText(item.createdAt)}
          {item.probe && <span className="insp__probe-mark">{item.probe.result ? "PROBE · RESULT" : "PROBE ASKED"}</span>}
        </span>
        {caption && (
          <span className="insp__caption" id={`${id}-caption`}>
            {item.caption.split("\n")[0]}
          </span>
        )}
        {item.tags.length > 0 && (
          <span className="insp__chips" id={`${id}-tags`}>
            {item.tags.map((tag) => (
              <span key={tag} className="insp__tag">
                {tag}
              </span>
            ))}
          </span>
        )}
        <span className="insp__chips" id={`${id}-ai`} title="AI tags">
          <span className="insp__ai-mark">AI</span>
          {item.aiTags.map((tag) => (
            <span key={tag} className="insp__tag insp__tag--ai">
              {tag}
            </span>
          ))}
          {item.aiTags.length === 0 && <span className="insp__waiting">{item.aiState === "pending" ? "on their way" : "none"}</span>}
        </span>
      </div>
      {item.link && (
        <a className="insp__card-link" data-touch="rare" href={item.link} target="_blank" rel="noreferrer noopener" title={item.link} tabIndex={-1}>
          {shortLink(item.link)} ↗
        </a>
      )}
    </div>
  );
}
