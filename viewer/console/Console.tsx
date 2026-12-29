// The console (/life-archive): the life archive's front end, a frame every view hangs on (P3,
// "Console", of the October 2026 worlds round): a rail at the left, and the surface, the whole height of the screen
// beside it with nothing above it, drawn with the console's blocks (blocks.tsx). The rail holds the aspects, its pages,
// one level and nothing under them, in two groups: the pages of his life, and under a thin line at its foot the core's
// pages about the archive itself (Modules), fixed there; then Jump to and the settings gear (Settings.tsx: the look, the sound,
// the events' look, and in the static demo its modules' switches).
// The Modules entry carries a dot when a module needs him (modulesAttention.ts: red for something broken, amber for a
// restart waiting), read on whatever page he is; on a phone the dot is on the bar's page button too. A page with several views has its own
// tabs at the top of its surface, one a view. A
// phone is laid out from the bottom up: a bar along the foot with the life archive's mark at the left (home) and, at
// the right, the current page's name, which opens the rail as a list of every page rising over the surface (a dialog:
// the page behind waits, and the focus stays in the list until it closes); above the
// bar the page's tabs in one row that scrolls sideways; and the surface above them. Premium white by day,
// true black at night (theme.ts, and the skin's tokens, ../skin/console.tokens.css). The views are the registry's (registry.ts): adding one is one entry
// there. The place shown is the address (address.ts), so a reload, the back button or a link opens the same view; the
// console's own address, and any it does not know, open its home: Events' Calendar, wherever the rail's order puts it (registry.ts's HOME). Keyboard: the
// rail's pages are one Tab stop (the page shown), ↑↓ move along them, both groups as one list (from the last of his pages
// on to Modules, and round), Home and End to their ends (the foot's group is a Tab stop of its own too, for now); a page's tabs are
// another (its view shown), along them ←→; Enter opens; Jump to and the settings gear are each a Tab stop after the
// pages; and ⌘K (Ctrl+K) opens Jump to (Jump.tsx), a list of every place and every table the archive keeps, narrowed by
// typing. Both are the seam's links (../ui/links.tsx). On a desk the pages of his life can be dragged into an order of the
// captain's own, picked up with Space and carried with the arrows, or moved a place with Option+↑↓; the order is
// kept on this device (order.ts) and the phone's list and Jump to follow it. On a phone the order is only shown. The
// archive's own pages never move and are never in that order.
// On a desk the rail's edge makes it wider or narrower (RailSize.tsx): dragged, or with the focus on it ←→, Home and End,
// Enter folding it to its icons alone and opening it again, a double click putting back its own width; this device
// keeps the width. With its icons alone each page's name shows beside its icon as the pointer rests on it.

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type MouseEvent, type ReactNode, type RefObject } from "react";
import { Icon } from "./icons.tsx";
import { MARK, markPaths } from "./markDrawing.ts";
import { Jump, jumpEntries, type JumpEntry } from "./Jump.tsx";
import { ORDER_KEY, orderAspects, orderToStore, storedKeys } from "./order.ts";
import { sendRailOrder } from "./railCopy.ts";
import { IN_DEMO, WORKSPACE } from "../workspace.ts";
import { demoSwitches, switchModules } from "../demo/switches.ts";
import { openAddress, stepsOf } from "./address.ts";
import { possessive } from "./claims.ts";
import { kindsOnce } from "../api.ts";
import { pageSettings } from "../pageSettings.ts";
import type { KindSpec } from "../wire.ts";
import { editsAddress, tableAddress, TABLES_AT } from "./EventsSection.tsx";
import { aspectsOn, homeOf, pathOf, placeOf, railGroups, viewsOf, viewsOn, type Aspect, type View } from "./registry.ts";
import { MODULES_ASPECT } from "./modulesPaths.ts";
import { attentionName, useModulesAttention } from "./modulesAttention.ts";
import type { ModulesAttention } from "../modulesWire.ts";
import { Dialog } from "../ui/dialog.tsx";
import { Links, type LinkEntry } from "../ui/links.tsx";
import { Strip } from "../ui/strip.tsx";
import { ViewBoundary } from "./ViewFailed.tsx";
import { Settings } from "./Settings.tsx";
import { useRailTips, useRailWidth } from "./RailSize.tsx";
import { useEventLook } from "./eventLook.ts";
import { LookContext, readThemeChoice, resolveTheme, THEME_KEY, type Theme, type ThemeChoice } from "./theme.ts";
import { css, useColours } from "../skin/read.ts";
// The skin's tokens (docs/skins.md): every sheet inside the console draws with them.
import "../skin/console.tokens.css";
import "./console.css";
// The blocks every page draws with (blocks.tsx), after the shell's reset they stand over.
import "./blocks.css";
// The frame (where a page's content sits, the tabs' place over it, the twelve columns), after the shell it places.
import "./frame.css";
// The rail's two groups and the dot, after the shell's rail rules they follow, before the phone's.
import "./rail.css";
// Jump to's sheet (its place over the seam's command list), after the console's so its rules win over the shell's resets.
import "./jump.css";
import "./phone.css";
import { Button } from "../ui/button.tsx";

/** A click that should open in place: a plain left click, no modifier (those open a new tab, as a link does). */
const plain = (event: MouseEvent) => !(event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0);

/** The skin the console wears: the name its tokens are set under (viewer/skin/console.tokens.css, docs/skins.md). */
const SKIN = "console";

/** The aspects and views this archive has, as the server told the page before this loaded (viewer/main.tsx). */
const SHOWN = aspectsOn(pageSettings());
const VIEWS = viewsOn(pageSettings());
/** The rail's two groups: his life's pages, in his order (in a demo built on this Mac with its owner's workspace, his
 * rail's order is this build's own: workspace.ts), and the archive's own at its foot, always as the registry has them. */
const { life: LIFE, archive: ARCHIVE } = railGroups(SHOWN);
const RAIL = orderAspects(WORKSPACE.rail ?? [], LIFE);
/** The Modules entry, which carries the dot. */
const MODULES = ARCHIVE.find((aspect) => aspect.key === MODULES_ASPECT);

export function Console() {
  const [pathname, setPathname] = useState(() => location.pathname);
  const [aspects, arrange] = useRailOrder(RAIL);
  const named = useMemo(() => placeOf(pathname, SHOWN, VIEWS), [pathname]);
  // Whether a module needs him, wherever he is: the dot on the Modules entry, and on a phone on the page button.
  const attention = useModulesAttention();
  const marks = useMemo(() => ({ [MODULES_ASPECT]: attention }), [attention]);
  const place = named ?? homeOf(aspects, VIEWS);
  const scroll = useRef<HTMLElement>(null);

  // An address naming no page the console shows is written again as its home's; one naming a view by a section its page
  // does not have, or a page's first view by its section (…/fitness/activities), as the place's own (…/fitness), so a
  // view keeping its state in the address (a day, a week) finds the address it writes.
  useEffect(() => {
    const [aspectKey, section] = stepsOf(pathname);
    const path =
      named && (section || aspectKey !== named.aspect.key) ? pathOf(named, VIEWS) : named ? pathname : pathOf({ aspect: place.aspect, view: viewsOf(place.aspect.key, VIEWS)[0] }, VIEWS);
    if (path === pathname) return;
    history.replaceState(history.state, "", path + location.search + location.hash);
    setPathname(path);
  }, [pathname, named, place]);

  useEffect(() => {
    const back = () => setPathname(location.pathname);
    addEventListener("popstate", back);
    return () => removeEventListener("popstate", back);
  }, []);

  // The phone's list of pages: the rail in the seam's dialog (../ui/dialog.tsx), rising from the bar's page button. The
  // page behind cannot be used while it is open; the focus goes to the current page and stays in the list, and goes
  // back to the button as it closes: by any place opened, by Esc, or by a tap beside it.
  const [listing, setListing] = useState(false);
  /** Opens a place in the console, its own address with nothing after it: a new address, the surface back at its top. */
  const go = useCallback((path: string) => {
    openAddress(path);
    scroll.current?.scrollTo(0, 0);
    setListing(false);
  }, []);
  useEffect(() => {
    scroll.current?.scrollTo(0, 0);
    setListing(false);
  }, [pathname]);

  /** A link's click, opening it in place. */
  const open = (path: string) => (event: MouseEvent) => {
    if (!plain(event)) return;
    event.preventDefault();
    go(path);
  };

  // The look: the device's, or the one chosen in the settings, or the one the address forces.
  const [choice, setChoice] = useState<ThemeChoice>(() => readThemeChoice(stored(), location.search));
  const prefersDark = useMedia("(prefers-color-scheme: dark)");
  const theme = resolveTheme(choice, prefersDark);
  const choose = (next: ThemeChoice) => {
    setChoice(next);
    keep(THEME_KEY, next === "auto" ? null : next);
  };
  const root = useRef<HTMLDivElement>(null);
  useThemeColor(root, theme);
  // The rail's width on a desk, which its edge moves (RailSize.tsx), and the notes naming its icons when they are alone.
  const rail = useRailWidth(root, "console-rail");

  // Jump to: ⌘K or Ctrl+K anywhere in the console (not inside the embedded page, which has its own keys).
  const [jumping, setJumping] = useState(false);
  // How the calendar lays out its events (eventLook.ts), carried to its sheets by the root below.
  const events = useEventLook();
  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setJumping((was) => !was);
      }
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, []);
  // The phone's layout is console.css's under 900 px; the same query here, so the two never disagree.
  const phone = useMedia("(max-width: 899px)");
  const desk = !phone;
  // The list of pages is the phone's alone: a window widened to a desk's closes it.
  useEffect(() => {
    if (desk) setListing(false);
  }, [desk]);
  /** Jump to's button: from the phone's list of pages, once the list has closed and given the focus back to its
   * button, so that Jump to gives it back to the same place. */
  const jump = () => {
    if (!listing) return setJumping(true);
    setListing(false);
    requestAnimationFrame(() => requestAnimationFrame(() => setJumping(true)));
  };

  // The tables the archive keeps, for Jump to: asked once for the whole page (the Events page's Tables and Calendar
  // ask the same), and none when the server has none to give.
  const [tables, setTables] = useState<readonly KindSpec[]>([]);
  useEffect(() => {
    kindsOnce().then(setTables, () => undefined);
  }, []);
  const entries = useMemo<JumpEntry[]>(
    () =>
      jumpEntries(
        jumpPages([...aspects, ...ARCHIVE], VIEWS),
        [...(tables.some((spec) => spec.edits?.length) ? [{ label: "Edits", path: editsAddress() }] : []), ...tables.map((spec) => ({ label: spec.label, path: tableAddress(spec) }))],
        TABLES_AT,
      ),
    [aspects, tables],
  );

  const icons = desk && rail.icons;
  const tips = useRailTips(icons, useMemo(() => [...aspects, ...ARCHIVE], [aspects]));
  const homePath = pathOf(homeOf(aspects, VIEWS), VIEWS);
  // The rail's pages, both groups, and its foot: at the left on a desk, in the list of pages on a phone.
  const pages = <RailPages aspects={aspects} archive={ARCHIVE} marks={marks} views={VIEWS} current={place.aspect.key} desk={desk} icons={icons} onGo={go} onOrder={arrange} />;
  const foot = (
    <div className="console__rail-foot">
      <Button className="console__jump" onPress={jump} aria-keyshortcuts="Meta+K Control+K" data-label="Jump to">
        <Icon name="search" />
        <span>Jump to</span>
        <kbd>⌘K</kbd>
      </Button>
      <Settings choice={choice} onChoose={choose} events={events} {...(IN_DEMO ? { modules: { switches: demoSwitches(), onSwitch: switchModules } } : {})} />
    </div>
  );
  return (
    <div ref={root} className="console" data-skin={SKIN} data-theme={theme} data-rail={icons ? "icons" : undefined} style={{ ...rail.style, "--event-gap": `${events.gap}px` } as CSSProperties}>
      {desk && (
        <div className="console__side">
          <nav className="console__rail" id="console-rail" aria-label="Aspects" {...tips.handlers}>
            <div className="console__brand">
              <ArchiveMark />
              <span>Life archive</span>
            </div>
            {pages}
            {foot}
          </nav>
          {rail.edge}
          {tips.note}
        </div>
      )}

      <main ref={scroll} className={`console__scroll${place.view.fill ? " console__scroll--fill" : ""}`}>
        <LookContext value={theme}>
          {desk && <Tabs aspect={place.aspect} view={place.view} views={VIEWS} onGo={go} />}
          <div className={`console__content${place.view.fill ? " console__content--fill" : ""}`}>
            <div className={`console__view${place.view.fill ? " console__view--fill" : ""}`}>
              <ViewBoundary at={`${place.aspect.key}/${place.view.key}`} what={place.view.label}>
                <Drawn view={place.view} aspect={place.aspect} />
              </ViewBoundary>
            </div>
          </div>
        </LookContext>
      </main>

      {phone && (
        <>
          <Tabs aspect={place.aspect} view={place.view} views={VIEWS} onGo={go} />
          <div className="console__bar">
            <a className="console__bar-brand" href={homePath} aria-label="Life archive, home" onClick={open(homePath)}>
              <ArchiveMark />
              <span>Life archive</span>
            </a>
            <PageList aspect={place.aspect} mark={MODULES && { attention, label: MODULES.label }} open={listing} onOpen={setListing}>
              {pages}
              {foot}
            </PageList>
          </div>
        </>
      )}

      {jumping && <Jump entries={entries} onGo={(path) => (setJumping(false), go(path))} onClose={() => setJumping(false)} />}
    </div>
  );
}

/** Draws a view, inside its ViewBoundary, so a view that throws as it is drawn fails its own place alone. */
function Drawn({ view, aspect }: { view: View; aspect: Aspect }) {
  return view.component({ aspect });
}

/**
 * The rail's order (`base`, the registry's own as this archive has it): the captain's, kept on this device (order.ts)
 * and followed when another tab of it changes it, with how to change it (`arrange`, every key in the new order), which
 * keeps it and sends it to the archive's copy (railCopy.ts).
 */
export function useRailOrder(base: readonly Aspect[]): [aspects: Aspect[], arrange: (keys: readonly string[]) => void] {
  const [aspects, setAspects] = useState(() => orderAspects(storedKeys(stored(ORDER_KEY)), base));
  useEffect(() => {
    const follow = (event: StorageEvent) => event.key === ORDER_KEY && setAspects(orderAspects(storedKeys(event.newValue), base));
    addEventListener("storage", follow);
    return () => removeEventListener("storage", follow);
  }, [base]);
  // The archive's copy of the order: this device's, when it keeps one of its own.
  useEffect(() => {
    if (stored(ORDER_KEY) !== null) sendRailOrder(aspects.map((aspect) => aspect.key));
    // Once, as the console opens; a change is sent as it is made (arrange).
  }, []);
  const arrange = useCallback(
    (keys: readonly string[]) => {
      const next = orderAspects(keys, base);
      setAspects(next);
      const kept = orderToStore(next, base);
      keep(ORDER_KEY, kept);
      sendRailOrder(kept === null ? null : next.map((aspect) => aspect.key));
    },
    [base],
  );
  return [aspects, arrange];
}

/** A dot on an entry: its tone, and the entry's name that a screen reader says with it (`label`: "Modules"). */
export interface Mark {
  attention: ModulesAttention;
  label: string;
}

/** The dot itself, in the tone of `attention` (none for none), unseen by a screen reader: the words beside it say it. */
function Dot({ attention, corner = false }: { attention: ModulesAttention; corner?: boolean }) {
  if (attention === "none") return null;
  return <i className={`console__dot console__dot--${attention}${corner ? " console__dot--corner" : ""}`} aria-hidden="true" />;
}

/** The life archive's mark (markDrawing.ts), at the head of the rail and at the left of the phone's bar: the frame in the text's colour, its middle open, so whatever it stands on shows through it. */
function ArchiveMark() {
  const { outer, inner } = markPaths();
  return (
    <svg className="console__mark" viewBox={`0 0 ${MARK.size} ${MARK.size}`} aria-hidden="true">
      <path d={outer + inner} fillRule="evenodd" fill="currentColor" />
    </svg>
  );
}

/**
 * The phone's page button, at the bar's right (the page shown, `aspect`), and the list of pages it opens: the rail
 * (`children`: its pages and its foot) in the seam's dialog, so the page behind waits, the focus goes to the page shown
 * and stays in the list, and Esc or a tap beside it closes it, the focus back on the button. The Modules entry's dot
 * (`mark`) sits on the button's corner too, wherever he is, and its name says it.
 */
export function PageList({ aspect, mark, open, onOpen, children }: { aspect: Aspect; mark?: Mark; open: boolean; onOpen: (open: boolean) => void; children: ReactNode }) {
  const marked = mark && mark.attention !== "none" ? `. ${attentionName(mark.label, mark.attention)}` : "";
  return (
    <>
      <Button className="console__page" aria-haspopup="dialog" aria-expanded={open} label={`Page: ${aspect.label}. Every page${marked}`} onPress={() => onOpen(!open)}>
        <Icon name={aspect.icon} />
        <span>{aspect.label}</span>
        {mark && <Dot attention={mark.attention} corner />}
        <Icon name="chevron" className="console__page-chevron" />
      </Button>
      <Dialog open={open} label="Pages" part="pages" closeOnOutsidePress onClose={() => onOpen(false)}>
        <nav className="console__rail" id="console-rail" aria-label="Aspects">
          {children}
        </nav>
      </Dialog>
    </>
  );
}

/**
 * The rail's pages, in two groups: his life's (`aspects`, the `rail-pages` links) and under them the archive's own
 * (`archive`, the `rail-archive` links: Modules), each a link to its first view, the one shown (`current`) marked, an
 * entry with a mark (`marks`, by key) carrying its dot and saying it in its name. On a desk his life's can be put in
 * another order (`onOrder`, with every key): dragged, picked up with Space, or moved a place with Option+↑↓, a grip
 * showing on the one hovered; the archive's never move, and on a phone nothing does. The arrows go through both groups
 * as one list (acrossGroups). With the rail at its icons alone (`icons`) a page's tooltip gives way to its note.
 */
export function RailPages({ aspects, archive = [], marks = {}, views, current, desk, icons = false, onGo, onOrder }: {
  aspects: readonly Aspect[];
  archive?: readonly Aspect[];
  marks?: Readonly<Record<string, ModulesAttention>>;
  views: readonly View[];
  current: string;
  desk: boolean;
  /** The rail shows its icons alone: each page's name and what it holds are its note (RailSize.tsx), not its tooltip. */
  icons?: boolean;
  onGo: (path: string) => void;
  onOrder: (keys: readonly string[]) => void;
}) {
  const pathFor = (aspect: Aspect) => pathOf({ aspect, view: viewsOf(aspect.key, views)[0] }, views);
  const entry = (aspect: Aspect, grip: boolean): LinkEntry => {
    const attention = marks[aspect.key] ?? "none";
    return {
      key: aspect.key,
      label: aspect.label,
      href: pathFor(aspect),
      current: aspect.key === current,
      title: icons ? undefined : aspect.blurb,
      content: (
        <>
          <Icon name={aspect.icon} />
          {/* With a dot its whole name is said once, in words alone ("Modules, something needs attention"). */}
          <span className="console__item-name" aria-hidden={attention === "none" ? undefined : true}>
            {aspect.label}
          </span>
          {attention !== "none" && <span className="console__sr">{attentionName(aspect.label, attention)}</span>}
          <Dot attention={attention} />
          {grip && <Icon name="grip" className="console__grip" />}
        </>
      ),
    };
  };
  const open = (key: string) => {
    const aspect = [...aspects, ...archive].find((one) => one.key === key);
    if (aspect) onGo(pathFor(aspect));
  };
  return (
    <div className="console__rail-groups" onKeyDownCapture={acrossGroups}>
      <Links part="rail-pages" orientation="vertical" links={aspects.map((aspect) => entry(aspect, desk))} onOpen={open} onOrder={desk ? onOrder : undefined} />
      {archive.length > 0 && <Links part="rail-archive" orientation="vertical" links={archive.map((aspect) => entry(aspect, false))} onOpen={open} />}
    </div>
  );
}

/** The rail's links, both groups, in the order drawn. */
const RAIL_LINKS = [
  ':scope > [data-part="rail-pages"] > [data-part="link"][data-key]',
  ':scope > [data-part="rail-archive"] > [data-part="link"][data-key]',
].join(", ");

/** The keys that move along the rail, and where to. */
const RAIL_KEYS: Readonly<Partial<Record<string, 1 | -1 | "first" | "last">>> = { ArrowDown: 1, ArrowUp: -1, Home: "first", End: "last" };

/**
 * The rail's two groups as one list to the keyboard: ↑ and ↓ (round at the ends), Home and End. The seam's links move
 * along one group of links alone, so where a key would leave one group for the other this hands the focus over before
 * they see it, and within a group leaves it to them. Nothing while a link is picked up (its arrows carry it) or with a
 * modifier held (Option with an arrow moves a page).
 */
function acrossGroups(event: KeyboardEvent<HTMLElement>) {
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  const step: 1 | -1 | "first" | "last" | undefined = RAIL_KEYS[event.key];
  if (step === undefined) return;
  const links = [...event.currentTarget.querySelectorAll<HTMLElement>(RAIL_LINKS)];
  const from = links.indexOf(event.target as HTMLElement);
  if (from < 0 || links.some((link) => link.hasAttribute("data-grabbed"))) return;
  const to = step === "first" ? 0 : step === "last" ? links.length - 1 : (from + step + links.length) % links.length;
  if (links[to].parentElement === links[from].parentElement) return;
  event.preventDefault();
  event.stopPropagation();
  links[to].focus();
}

/** Every page as Jump to lists it (Jump.tsx's jumpEntries), in the rail's order: each aspect at its first view, with its views. */
export function jumpPages(aspects: readonly Aspect[], views: readonly View[]) {
  return aspects.map((aspect) => ({
    label: aspect.label,
    path: pathOf({ aspect, view: viewsOf(aspect.key, views)[0] }, views),
    views: viewsOf(aspect.key, views).map((view) => ({ label: view.label, path: pathOf({ aspect, view }, views) })),
  }));
}

/** A page's own tabs, one a view, in a strip of their own across the top of its surface, above the content's padding,
 * so every page and every tab has the same bar (on a phone, in a row of their own above the bottom bar, fixed while
 * the surface scrolls); none for a page of one view. One Tab stop, ←→ along them; an aspect's links to pages kept
 * elsewhere follow its views, each opening in a new tab. The row is the seam's strip (../ui/strip.tsx): where it is
 * too narrow for them all (a phone's) it scrolls sideways, its edges fading where more lie, a mouse given a button
 * there, the current one brought to its middle and the focus kept clear of both; one mark shows the current tab and
 * moves to the next one chosen (the links' `mark`). */
export function Tabs({ aspect, view, views, onGo }: { aspect: Aspect; view: View; views: readonly View[]; onGo: (path: string) => void }) {
  const under = viewsOf(aspect.key, views);
  const outs = aspect.links?.() ?? [];
  if (under.length + outs.length < 2) return null;
  const pathFor = (v: View) => pathOf({ aspect, view: v }, views);
  const links: LinkEntry[] = [
    ...under.map((v) => ({ key: v.key, label: v.label, href: pathFor(v), current: v === view, title: v.blurb, content: v.label })),
    ...outs.map((link) => ({
      key: `out:${link.label}`,
      label: link.label,
      href: link.href(),
      title: link.blurb,
      out: true,
      content: (
        <>
          {link.label}
          <Icon name="out" />
          <span className="console__sr"> (opens in a new tab)</span>
        </>
      ),
    })),
  ];
  const open = (key: string) => {
    const v = under.find((one) => one.key === key);
    if (v) onGo(pathFor(v));
  };
  return (
    // A page's own row: another page's tabs are another row (a new mark, placed at once, not one sliding in from the last page's).
    <nav className="console__tabs" aria-label={`${possessive(aspect.label)} views`}>
      <Strip key={aspect.key} reveal={`${aspect.key}/${view.key}`}>
        <Links part="tabs" orientation="horizontal" links={links} onOpen={open} mark />
      </Strip>
    </nav>
  );
}

/** The token the browser's colour round the page is: the page's own ground. */
const PAGE_GROUND = ["--c-page"] as const;

/**
 * The browser's own colour around the page (the iPhone's bars) is the console's page, read from the skin's tokens at
 * its root (`root`), following the look and the skin; the page's colour scheme follows the look; and both go back to
 * the viewer's as the console closes.
 */
export function useThemeColor(root: RefObject<HTMLElement | null>, theme: Theme) {
  const page = useColours(root, PAGE_GROUND)?.["--c-page"];
  useEffect(() => {
    if (!page) return;
    // The page names a colour for each of the device's looks, for the moment before the console loads (index.html):
    // every one of them says the console's once it has, whichever the device's look is.
    const colours = [...document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')];
    const scheme = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
    const was = { colours: colours.map((meta) => meta.content), scheme: scheme?.content };
    for (const meta of colours) meta.content = css(page);
    if (scheme) scheme.content = theme;
    return () => {
      colours.forEach((meta, at) => (meta.content = was.colours[at]));
      if (scheme && was.scheme) scheme.content = was.scheme;
    };
  }, [page, theme]);
}

/** Whether the window matches `query`, following it as it changes. */
function useMedia(query: string) {
  const [matches, setMatches] = useState(() => matchMedia(query).matches);
  useEffect(() => {
    const media = matchMedia(query);
    const follow = () => setMatches(media.matches);
    follow();
    media.addEventListener("change", follow);
    return () => media.removeEventListener("change", follow);
  }, [query]);
  return matches;
}

function stored(key = THEME_KEY): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** Keeps `value` under `key` on this device, or forgets it (null). */
function keep(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // Not kept; the page still changes.
  }
}
