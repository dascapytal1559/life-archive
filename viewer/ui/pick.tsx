// The seam's pick list (docs/skins.md): a button saying what is chosen, opening a list to pick one or several from, on
// UI SDK's Select. Its props are this project's own (plain options and a callback), so another library can stand
// behind it and no page changes. The first option stands for no choice ("All"); a long list is drawn a window at a time.
//
// A screen reader hears the button as a native one: what it shows as its value, then its name, the label alone ("App
// All, App, combo box"), never the label twice, its caret (caret.tsx) or what follows the button (its face, below).

import { Select, SelectContent, SelectEmpty, SelectInput, SelectItem, SelectItemIndicator, SelectList, SelectTrigger, type ListItem } from "@ui-sdk/react/select";
import { ToolbarButton } from "@ui-sdk/react/toolbar";
import { useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { caret } from "./caret.tsx";
import { useInToolbar } from "./toolbar.tsx";
import "./pick.css";
import { touchOf, type Touch } from "./touch.ts";

export interface PickOption {
  readonly value: string;
  readonly label: string;
  /** Shown after the label, apart from it: a count. */
  readonly detail?: string;
}

interface Props {
  /** What is being picked: names the button and the list ("App"), whose value is what the button shows. */
  label: string;
  /** What the button says is chosen ("All", a name, "2 chosen"). */
  summary: string;
  /** The options, or null while they are being read (the list says "Loading…"). */
  options: readonly PickOption[] | null;
  /** The first option, standing for no choice ("All", "Anyone"): chosen while nothing else is; picking it clears the choice and closes the list. */
  any: string;
  /** Several at once (each ticked, the list staying open), or one (the list closing on a pick; the one chosen, picked again, as `again` says). */
  multiple: boolean;
  /**
   * In a list of one, what picking the one chosen again does: "clears" the choice (the default: a filter, turned off as
   * it was turned on), or "keeps" it (a setting with an `any` of its own, "Auto", as a native select does).
   */
  again?: "clears" | "keeps";
  /** The chosen options' values. */
  chosen: readonly string[];
  onChoose: (chosen: string[]) => void;
  /** A search field over the options, by this placeholder; none without it. */
  search?: string;
  /** What the list says when the search finds nothing ("None by that name"). */
  none?: string;
  /**
   * The button shows the summary alone, which says what is picked by itself ("Split: People", "By week"), or beside a
   * label of the page's own ("Table"): the label still names the button and the list, unseen.
   */
  hideLabel?: boolean;
  /** `"rare"` for an option set and left, whose button's touch area is the small one (touch.ts's Touch); a common one says nothing. */
  touch?: Touch;
}

/** The value of the option standing for no choice, which no option's own is (the library makes ids of values, so no NUL). */
const ANY = "␀any";

/** Above this many options (the "any" one with them), the list draws only the rows in view and a few either side. */
export const WINDOWED = 100;
/** How many rows past the view either way a windowed list draws, so a scroll or an arrow key finds them there. */
const OVERSCAN = 8;
/** A row's height and the list's, in pixels, until they can be measured (pick.css draws a row 28 px or more, the list 320 px at most). */
const ROW = 29;
const VIEW = 320;

/** Lower case, accents off: how the search matches a label. */
const folded = (text: string): string => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** The search's rule: an option whose label holds what is typed; the "any" option only while nothing is, so Enter takes a match. */
const matches = (item: ListItem<string>, query: string): boolean => {
  const needle = folded(query.trim());
  return item.value === ANY ? needle === "" : folded(item.label).includes(needle);
};

/** Where a list scrolled `top` down a view `height` tall must scroll to show row `index` whole. */
const scrollFor = (index: number, top: number, height: number, row: number): number =>
  index * row < top ? index * row : (index + 1) * row > top + height ? (index + 1) * row - height : top;

/**
 * Whether a list closed by a press on an option (a click or a tap on it, or Enter or Space on the one highlighted),
 * not by Alt+ArrowUp, which accepts what is chosen as it closes, and closes too when nothing is highlighted.
 */
function pressedOne(event: Event | undefined): boolean {
  if (event !== undefined && "key" in event) return event.key === "Enter" || event.key === " ";
  return event?.target instanceof Element && event.target.closest('[data-part="pick-option"]') !== null;
}

/** A pick list: a button saying what is chosen, opening a list to pick one, or several, from. */
export function PickList({ label, summary, options, any, multiple, again = "clears", chosen, onChoose, search, none, hideLabel = false, touch }: Props): ReactNode {
  const [open, setOpen] = useState(false);
  // The options are drawn while the list is on the page, opening, open or leaving, and never while it is closed:
  // UI SDK keeps a closed list's content mounted, hidden, once its button has had the focus.
  const [drawn, setDrawn] = useState(false);
  const toolbar = useInToolbar();
  const labelId = useId();
  const items = useMemo(() => [{ value: ANY, label: any }, ...(options ?? []).map(({ value, label }) => ({ value, label }))], [options, any]);
  const details = useMemo(() => new Map((options ?? []).map((option) => [option.value, option.detail])), [options]);

  const scroller = useRef<HTMLDivElement>(null);
  const [top, setTop] = useState(0);
  const [row, setRow] = useState(ROW);
  /** How many options the list shows now (the search narrows them): a window of them past WINDOWED. */
  const showing = useRef(0);
  const windowed = () => showing.current > WINDOWED;
  const viewHeight = () => scroller.current?.clientHeight || VIEW;
  // A windowed list's rows are as tall as the skin draws them.
  useLayoutEffect(() => {
    const height = scroller.current?.querySelector('[data-part="pick-option"]')?.getBoundingClientRect().height;
    if (windowed() && height && Math.abs(height - row) > 0.5) setRow(height);
  });

  const show = (next: boolean) => {
    setOpen(next);
    if (!next) return;
    setDrawn(true);
    setTop(0);
  };

  const nothing = chosen.length === 0;
  const pickMany = (next: string[]) => {
    // Picking "any", or picking it off, clears the choice and closes the list.
    if (next.includes(ANY) !== nothing) {
      if (!nothing) onChoose([]);
      show(false);
    } else onChoose(next.filter((value) => value !== ANY));
  };
  /** A pick of one that changed the value, this time the list was open: a press that closes it without one was on the one chosen. */
  const picked = useRef(false);
  const pickOne = (next: string | null) => {
    picked.current = true;
    if (next === null || next === ANY) {
      if (!nothing) onChoose([]);
    } else onChoose([next]);
  };

  const option = (item: ListItem<string>, index: number) => {
    const detail = details.get(item.value);
    return (
      <SelectItem key={item.value} value={item.value} label={item.label} index={index} data-part="pick-option" data-any={item.value === ANY ? "" : undefined}>
        {multiple && item.value !== ANY && <SelectItemIndicator data-part="pick-check" keepMounted />}
        <span data-part="pick-name">{item.label}</span>
        {detail !== undefined && <span data-part="pick-detail">{detail}</span>}
      </SelectItem>
    );
  };
  const rows = (shown: ListItem<string>[]) => {
    showing.current = drawn ? shown.length : 0;
    if (!drawn) return null;
    if (shown.length <= WINDOWED) return shown.map(option);
    const height = viewHeight();
    const from = Math.min(top, Math.max(0, shown.length * row - height));
    const start = Math.max(0, Math.floor(from / row) - OVERSCAN);
    const end = Math.min(shown.length, Math.ceil((from + height) / row) + OVERSCAN);
    return (
      <>
        <div aria-hidden="true" style={{ height: start * row }} />
        {shown.slice(start, end).map((item, offset) => option(item, start + offset))}
        <div aria-hidden="true" style={{ height: (shown.length - end) * row }} />
      </>
    );
  };

  const trigger = {
    "data-part": "pick-trigger",
    ...touchOf(touch),
    "data-on": nothing ? undefined : "",
    // Its name is the label alone: a screen reader reads what the button shows as its value, before its name.
    "aria-label": label,
    onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
      if (open) return;
      // Typing on the closed button picks nothing (UI SDK would pick the option it spells, as a native select does,
      // and so change the choice unseen); the list, open, finds by typing. A preventDefault skips the library's handler.
      if (event.key.length === 1 && event.key !== " " && !event.ctrlKey && !event.metaKey && !event.altKey) event.preventDefault();
      // In a toolbar, Home and End go to its ends, as everywhere else in it (UI SDK would open the list with them).
      else if (toolbar && (event.key === "Home" || event.key === "End")) {
        event.preventDefault();
        toolbar.toEnd(event.currentTarget, event.key === "Home" ? "first" : "last");
      }
    },
  };
  // What it says is one run of text in one plain box, not the button's flex items: VoiceOver read a combobox whose words
  // were in several of them a letter or two past its end, into whatever came after it: the library's hidden form field
  // ("App Phone ph"), the next one's "Answered" ("App All A"); with the label alone not drawn, "ll".
  const face = (
    <>
      <span data-part="pick-face">
        {/* Hidden, it still names the list (aria-labelledby reads a hidden element's words). */}
        <span id={labelId} data-part="pick-label" hidden={hideLabel || undefined}>
          {label}
        </span>
        {hideLabel ? null : " "}
        <span data-part="pick-summary">{summary}</span>
      </span>
      {caret("pick-caret")}
    </>
  );
  const body = (
    <>
      {toolbar ? (
        <ToolbarButton {...trigger} render={<SelectTrigger />}>
          {face}
        </ToolbarButton>
      ) : (
        <SelectTrigger {...trigger}>{face}</SelectTrigger>
      )}
      <SelectContent data-part="pick-list" side="bottom" align="start" sideOffset={6} collisionPadding={16}>
        {search !== undefined && <SelectInput data-part="pick-search" type="search" aria-label={search} placeholder={search} />}
        {/* Named by the button's label alone ("App"), not all it says ("App: All"). */}
        <SelectList data-part="pick-options" aria-labelledby={labelId} ref={scroller} onScroll={(event) => windowed() && setTop(event.currentTarget.scrollTop)}>
          {(state) => rows(state.items as ListItem<string>[])}
        </SelectList>
        {options === null && <div data-part="pick-note">Loading…</div>}
        {options !== null && options.length === 0 && <div data-part="pick-note">None</div>}
        {search !== undefined && options !== null && options.length > 0 && <SelectEmpty data-part="pick-note">{none}</SelectEmpty>}
      </SelectContent>
    </>
  );
  const shared = {
    items,
    open,
    onOpenChange: show,
    onOpenChangeComplete: (next: boolean) => next || setDrawn(false),
    // Another list's trigger takes the first press, as the old bar's did: a press outside only closes this one.
    modal: false as const,
    filter: matches,
    onHighlight: (_: string | null, { index }: { index: number }) => {
      if (!windowed() || index < 0) return;
      const next = scrollFor(index, top, viewHeight(), row);
      if (scroller.current) scroller.current.scrollTop = next;
      setTop(next);
    },
  };
  return multiple ? (
    <Select {...shared} multiple value={nothing ? [ANY] : [...chosen]} onValueChange={pickMany}>
      {body}
    </Select>
  ) : (
    <Select
      {...shared}
      value={chosen[0] ?? ANY}
      onValueChange={pickOne}
      onOpenChange={(next, details) => {
        if (next) picked.current = false;
        else if (again === "clears" && details.reason === "item-press" && !picked.current && !nothing && pressedOne(details.event)) onChoose([]);
        show(next);
      }}
    >
      {body}
    </Select>
  );
}
