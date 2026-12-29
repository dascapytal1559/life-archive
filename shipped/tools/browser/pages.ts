// What the Safari lane (check.ts) drives, on the made-up archive: the pages it walks with Tab, the flows it plays with
// the mouse and Escape, the pages whose faint text it counts, and the pages read on a phone. Each is named here once;
// the recorded file (browser-checks.json) holds what each may still get wrong, by these names.
//
// A page or a flow that is a first-party module's says whose it is, by the module's id. In a checkout that lacks that
// module (a copy of the core alone, or a deleted folder) its address answers the server's 404, and the lane would judge
// that answer under this one's name: so the lane as it runs here (laneWithout) passes over, by
// name, everything of a module that is not here, and its verdict is on the rest.

/** A page of the console or friend-map's, by its address under the server. */
export interface LanePage {
  readonly name: string;
  readonly path: string;
  /** The first-party module whose page it is, by id; none for a page of the core's own. */
  readonly module?: string;
}

/** One step of a flow: a click on what a Playwright selector finds first, or a key pressed. */
export type FlowStep = { readonly click: string } | { readonly key: string };

/** A flow: steps from a page's start, the same in both engines; where the focus ends is compared between them. */
export interface Flow {
  readonly name: string;
  readonly path: string;
  /** The first-party module whose page it is played on, by id; none for a page of the core's own. */
  readonly module?: string;
  readonly steps: readonly FlowStep[];
  /**
   * The flow opens a layer with its first click and closes it with its last step (Escape): the focus must then be back
   * on what opened it, in both engines. Left out, the flow's end is only compared between the engines.
   */
  readonly closes?: true;
  /**
   * A selector for the layer the flow opens, where it is none the probe knows by its role (a dialog, a menu, a listbox,
   * a popover): a panel of the page's own, such as friend-map's Methodology.
   */
  readonly layer?: string;
}

const CALLS = "/life-archive/events/tables?table=calls";
const CALENDAR = "/life-archive/events";
const FRIEND_MAP = "/life-archive/pages/friend-map/";

/** The pages more than one list names, each once: a module's page with whose it is. The calls and the messages are friend map's tables on the core's Events page. */
const CALLS_TABLE: LanePage = { name: "calls table", path: CALLS, module: "friend-map" };
const INSPIRATIONS: LanePage = { name: "inspirations", path: "/life-archive/inspirations", module: "inspirations" };
const HABITS: LanePage = { name: "habits", path: "/life-archive/rituals", module: "rituals" };
const HEALTH_RECORD: LanePage = { name: "medical record", path: "/life-archive/medical-record", module: "health" };
const JOURNAL: LanePage = { name: "journal", path: "/life-archive/journal", module: "journal" };
const FITNESS: LanePage = { name: "fitness", path: "/life-archive/fitness", module: "exercise" };
const AI_USAGE: LanePage = { name: "ai usage", path: "/life-archive/ai-usage", module: "ai-usage" };
const FRIEND_MAP_PAGE: LanePage = { name: "friend map page", path: FRIEND_MAP, module: "friend-map" };

/** The pages walked with Tab (and Option-Tab in Safari's engine): the report's eight, at a desk's width. */
export const WALKED: readonly LanePage[] = [
  { name: "calendar week", path: CALENDAR },
  CALLS_TABLE,
  { name: "messages table", path: "/life-archive/events/tables?table=messages", module: "friend-map" },
  { name: "sources", path: "/life-archive/events/sources" },
  INSPIRATIONS,
  HABITS,
  HEALTH_RECORD,
  FRIEND_MAP_PAGE,
];

/** The pages whose text below the standard contrast is counted (axe's color-contrast rule, in Chrome's engine alone: both engines find the same). */
export const CONTRASTED: readonly LanePage[] = [
  { name: "calendar week", path: CALENDAR },
  CALLS_TABLE,
  { name: "sources", path: "/life-archive/events/sources" },
  INSPIRATIONS,
  HABITS,
  HEALTH_RECORD,
  JOURNAL,
  FITNESS,
  AI_USAGE,
  { name: "modules", path: "/life-archive/modules" },
  FRIEND_MAP_PAGE,
];

/** A page read on a phone: the console's pages have a page list at their foot, friend-map's own page (`pageList: false`) has none. */
export interface PhonePage extends LanePage {
  readonly pageList?: false;
}

/**
 * The pages read on a phone (the console on the tailnet, friend-map's page among them), opened at an iPhone's size and
 * by touch in Safari's engine. The calendar's address opens its week there (the week's days in a row, the day picked
 * under them), and its month is read by its own address: each lays its controls out its own way under a finger.
 * Photos is not among them: its pictures are the owner's photographs on his own archive.
 */
export const PHONE: readonly PhonePage[] = [
  { name: "calendar week", path: CALENDAR },
  { name: "calendar month", path: `${CALENDAR}?view=month` },
  CALLS_TABLE,
  JOURNAL,
  { ...FRIEND_MAP_PAGE, pageList: false },
  HEALTH_RECORD,
  FITNESS,
  INSPIRATIONS,
  HABITS,
  AI_USAGE,
  { name: "location", path: "/life-archive/location", module: "location-history" },
];

/** The flows: the report's mouse-then-Escape flows, and the presses that open no layer. */
export const FLOWS: readonly Flow[] = [
  { name: "calls: + Add call, Escape", path: CALLS, module: "friend-map", steps: [{ click: 'button:has-text("+ Add call")' }, { key: "Escape" }], closes: true },
  { name: "calls: App pick list, Escape", path: CALLS, module: "friend-map", steps: [{ click: 'button[aria-label="App"]' }, { key: "Escape" }], closes: true },
  {
    name: "calls: App pick list, choose, Escape",
    path: CALLS,
    module: "friend-map",
    steps: [{ click: 'button[aria-label="App"]' }, { click: '[role="option"] >> nth=1' }, { key: "Escape" }],
    closes: true,
  },
  { name: "calls: Split by pick list, Escape", path: CALLS, module: "friend-map", steps: [{ click: 'button[aria-label^="Split by"]' }, { key: "Escape" }], closes: true },
  { name: "calls: a row's drawer, Escape", path: CALLS, module: "friend-map", steps: [{ click: 'tr[role="row"] >> nth=3' }, { key: "Escape" }], closes: true },
  { name: "calls: sort by Length", path: CALLS, module: "friend-map", steps: [{ click: 'button:has-text("Length")' }] },
  { name: "shell: Settings panel, Escape", path: CALENDAR, steps: [{ click: 'button[aria-label="Settings"]' }, { key: "Escape" }], closes: true },
  { name: "shell: Jump to, Escape", path: CALENDAR, steps: [{ click: 'button:has-text("Jump to")' }, { key: "Escape" }], closes: true },
  { name: "calendar: Next week", path: CALENDAR, steps: [{ click: 'button[aria-label="Next week"]' }] },
  { name: "calendar: Next week, then Today", path: CALENDAR, steps: [{ click: 'button[aria-label="Next week"]' }, { click: 'button:has-text("Today")' }] },
  { name: "calendar: open a day", path: CALENDAR, steps: [{ click: 'button[aria-label$="open the day"] >> nth=0' }] },
  { name: "sources: a source's note, Escape", path: "/life-archive/events/sources", steps: [{ click: "button.sources__name >> nth=0" }, { key: "Escape" }], closes: true },
  { name: "habits: Edit habits, Escape", path: HABITS.path, module: "rituals", steps: [{ click: 'button:has-text("Edit habits")' }, { key: "Escape" }], closes: true },
  { name: "friend map: view switcher, Escape", path: FRIEND_MAP, module: "friend-map", steps: [{ click: "button.view-switcher__button" }, { key: "Escape" }], closes: true },
  { name: "friend map: Changes, Escape", path: FRIEND_MAP, module: "friend-map", steps: [{ click: 'button:has-text("Changes")' }, { key: "Escape" }], closes: true },
  { name: "friend map: Methodology, Escape", path: FRIEND_MAP, module: "friend-map", steps: [{ click: 'button:has-text("Methodology")' }, { key: "Escape" }], closes: true, layer: "aside.method" },
];

/** What a run of the lane passed over, by name: the pages and the flows of the first-party modules that are not in the checkout, and which modules those are. */
export interface PassedOver {
  readonly modules: readonly string[];
  /** The pages, each once, in the order the lists first name them. */
  readonly pages: readonly string[];
  readonly flows: readonly string[];
}

/** Nothing passed over: the whole lane, as a checkout with every first-party module runs it. */
export const NOTHING_PASSED_OVER: PassedOver = { modules: [], pages: [], flows: [] };

/** The lane as one checkout runs it: its four lists, and what it passed over. */
export interface Lane {
  readonly walked: readonly LanePage[];
  readonly contrasted: readonly LanePage[];
  readonly phone: readonly PhonePage[];
  readonly flows: readonly Flow[];
  readonly passedOver: PassedOver;
}

/**
 * The lane without the pages and flows of the first-party modules `absent` from the checkout (see the top): each of
 * the four lists without what is theirs, and what was passed over, by name. With none absent it is the whole lane. A
 * module that is absent and has no page of the lane's (one with no page at all) is not named: nothing was passed over
 * for it.
 */
export function laneWithout(absent: readonly string[]): Lane {
  const here = <T extends { readonly module?: string }>(list: readonly T[]): T[] => list.filter(({ module }) => module === undefined || !absent.includes(module));
  const gone = <T extends { readonly name: string; readonly module?: string }>(list: readonly T[]): T[] => list.filter(({ module }) => module !== undefined && absent.includes(module));
  const pages = gone([...WALKED, ...CONTRASTED, ...PHONE]);
  const flows = gone(FLOWS);
  return {
    walked: here(WALKED),
    contrasted: here(CONTRASTED),
    phone: here(PHONE),
    flows: here(FLOWS),
    passedOver: {
      modules: absent.filter((id) => [...pages, ...flows].some(({ module }) => module === id)),
      pages: [...new Set(pages.map(({ name }) => name))],
      flows: flows.map(({ name }) => name),
    },
  };
}
