// The Safari lane's rules (check.ts runs them; docs/browsers.md says why), judged here over what the browsers saw, and
// the recorded file they are held to, browser-checks.json at the repository's root, a ratchet like the archive's others:
//
//   1. a flow that opens a layer opens one (a layer is open after its first step) and closes it (none is open after its
//      last), and after it closes, the focus is on what opened it, in both engines;
//   2. the two engines end each flow on the same control, but the flows the file lists as known differences, and that
//      list may only shrink;
//   3. Option-Tab in Safari's engine reaches every control Chrome's Tab reaches;
//   4. the Mac's Keyboard navigation setting is the one the file was recorded with, or the run says so and stops;
//
// and three holds beside them: the kinds of text below the standard contrast on each page counted (axe's color-contrast
// rule: each kind an element's tag and class, its colours and its size) are those the file lists for it and no other
// (the made-up archive is made and shown as on one day, lane.ts's LANE_CLOCK, so what its week holds never moves; the
// pieces, one per row, are said and not held); the pages read on a phone, at an iPhone's size by touch in Safari's
// engine, neither scroll sideways, draw past the screen's edge nor report an error; and on those pages the area that
// answers a finger for each control is as big as its tier says (docs/skins.md's "Touch": a common action's 44 px each
// way, or 28 px tall where its sheet says room up and down is scarce; a rare one's 28 px each way; and 28 px for a
// control that says no tier), but for the kinds of control the file lists for the page. A page's error at a desk's
// size is a problem too.
//
// What has gone is a problem as well, as oversized-files.json's ceilings are: the file is brought down to it with
// `npm run check-browsers -- --record`, which only ever drops a kind or a difference no longer seen (and fills in a
// page's kinds the file has none for), never adds one.
//
// A run in a checkout that lacks a first-party module passes over that module's pages and flows (pages.ts's
// laneWithout): what the file holds for them is neither a problem (they were not seen, and were not meant to be) nor
// anything --record touches. Their entries stay exactly as they are, in their places.

import { absentWords } from "../../../server/modules/installed.ts";
import { NOTHING_PASSED_OVER, type PassedOver } from "./pages.ts";
import type { FaintSeen, FlowSeen, Focus, PhoneMenuSeen, PhoneSeen, TapSeen } from "./probe.ts";

/** The recorded file, from the repository's root. */
export const RECORD_FILE = "browser-checks.json";

/** macOS's Keyboard navigation switch (System Settings, Keyboard): on, Tab in Safari also stops at buttons and links. */
export type KeyboardNavigation = "on" | "off";

export interface BrowserRecord {
  /** The setting the walks were recorded with (rule 4). */
  readonly keyboardNavigation: KeyboardNavigation;
  /** The flows whose end differs between the engines, each with why: a known Safari fault that has not been fixed yet (rule 2). */
  readonly knownDifferences: Readonly<Record<string, string>>;
  /** The kinds of text below the standard contrast each counted page may have (pages.ts's CONTRASTED), sorted. */
  readonly faintText: Readonly<Record<string, readonly string[]>>;
  /** The kinds of control whose tap area each page read on a phone may still have short of its tier (pages.ts's PHONE; tapKinds), sorted. */
  readonly tapAreas: Readonly<Record<string, readonly string[]>>;
}

/**
 * The line that says what a run passed over and why (installed.ts's absentWords for the modules that are not here);
 * null when nothing was. Said before anything is opened, so a verdict on fewer pages is never read as one on all.
 */
export function passedOverLine({ modules, pages, flows }: PassedOver): string | null {
  const words = absentWords(modules);
  if (words === null) return null;
  const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
  const what = [...(pages.length > 0 ? [`${count(pages.length, "page")} (${pages.join(", ")})`] : []), ...(flows.length > 0 ? [`${count(flows.length, "flow")} (${flows.join("; ")})`] : [])].join(" and ");
  return `Passed over ${what}: ${words}. The lane's verdict is on the rest, and ${RECORD_FILE} keeps what it holds for what was passed over.`;
}

/** A page read on a phone: its screen as it opened, the console's page list tapped open over it (none on a page without one), each control's tap area, and its errors. */
export interface LanePhone {
  readonly page: string;
  readonly seen: PhoneSeen;
  readonly menu: PhoneMenuSeen | null;
  readonly taps: readonly TapSeen[];
  readonly errors: readonly string[];
}

/**
 * How far under what its tier asks a tap area may measure and still pass, in px: the area is walked in whole pixels,
 * and an engine places a box's edge on a whole pixel where the page's sums left it between two.
 */
export const TAP_SLACK = 1;

/**
 * The kinds of control among `taps` whose tap area is short of what its tier asks, each once, sorted: what it is, its
 * tier, and which way it is short ("button.cal-face (rare): under 28 px wide"). A kind is a control's tag, class and
 * tier, never its size, so a row more or a name longer in the made-up archive makes no new kind.
 */
export function tapKinds(taps: readonly TapSeen[]): string[] {
  const kinds = new Set<string>();
  for (const { what, tier, asksWide, asksTall, wide, tall } of taps) {
    const short = [...(wide < asksWide - TAP_SLACK ? [`under ${asksWide} px wide`] : []), ...(tall < asksTall - TAP_SLACK ? [`under ${asksTall} px tall`] : [])];
    if (short.length > 0) kinds.add(`${what} (${tier}): ${short.join(" and ")}`);
  }
  return [...kinds].sort();
}

/** What one run saw. Safari's half is missing where its engine was not run (not on macOS). */
export interface LaneSeen {
  readonly walks: ReadonlyArray<{ readonly page: string; readonly chromeTab: Focus[]; readonly safariTab?: Focus[]; readonly safariOptionTab?: Focus[] }>;
  readonly flows: ReadonlyArray<{ readonly name: string; readonly closes: boolean; readonly chromium: FlowSeen; readonly webkit?: FlowSeen }>;
  readonly faintText: Readonly<Record<string, FaintSeen>>;
  readonly phone?: readonly LanePhone[];
  /** The errors each page threw or wrote at a desk's size, by page and engine ("calls table, webkit"); none listed for a page with none. */
  readonly errors: Readonly<Record<string, readonly string[]>>;
}

/** Rule 4: what is wrong with the setting found, given the recorded one, or null when they agree. */
export function settingProblem(recorded: KeyboardNavigation, found: KeyboardNavigation): string | null {
  if (recorded === found) return null;
  return (
    `This Mac's Keyboard navigation is ${found}, and ${RECORD_FILE} was recorded with it ${recorded}: Tab in Safari's engine follows it, so the walks ` +
    `would not be comparable. Run the lane where it is ${recorded} (System Settings, Keyboard, Keyboard navigation), or record the file again with it ${found} ` +
    `if that is now the setting to hold.`
  );
}

/** The value macOS keeps for the switch (`defaults read -g AppleKeyboardUIMode`; null when never set) as on or off: the switch is its bit 2. */
export function keyboardNavigationOf(mode: number | null): KeyboardNavigation {
  return mode !== null && (mode & 2) !== 0 ? "on" : "off";
}

/** The items of `wanted` that `found` lacks, each as many times as it lacks it. */
export function missingFrom(wanted: readonly Focus[], found: readonly Focus[]): Focus[] {
  const left = new Map<Focus, number>();
  for (const item of found) left.set(item, (left.get(item) ?? 0) + 1);
  const missing: Focus[] = [];
  for (const item of wanted) {
    const count = left.get(item) ?? 0;
    if (count > 0) left.set(item, count - 1);
    else missing.push(item);
  }
  return missing;
}

const named = (focus: Focus | undefined): string => (focus === undefined ? "no step" : focus === null ? "nothing (the page itself)" : focus);
const ended = (seen: FlowSeen): Focus | undefined => seen.steps.at(-1)?.focus;

/**
 * Every problem of a run against the record (the rules at the top), each a sentence; none when all is well. What the
 * record holds for a page or a flow the run passed over (`passedOver`) is no problem: it was not meant to be seen.
 */
export function laneProblems(seen: LaneSeen, record: BrowserRecord, passedOver: PassedOver = NOTHING_PASSED_OVER): string[] {
  const problems: string[] = [];
  const safari = seen.flows.some((flow) => flow.webkit !== undefined);

  for (const flow of seen.flows) {
    const known = record.knownDifferences[flow.name];
    const engines = [["Chrome's", flow.chromium], ...(flow.webkit ? [["Safari's", flow.webkit] as const] : [])] as const;
    for (const [engine, run] of engines) {
      if (run.failed !== undefined) problems.push(`"${flow.name}" could not be played in ${engine} engine: ${run.failed}. Its steps (shipped/tools/browser/pages.ts) no longer find the page's controls.`);
    }
    if (engines.some(([, run]) => run.failed !== undefined)) continue;
    // Rule 1.
    if (flow.closes) {
      for (const [engine, run] of engines) {
        if ((run.steps[0]?.layers ?? 0) === 0) problems.push(`"${flow.name}": its first step opened no layer in ${engine} engine.`);
        else if ((run.steps.at(-1)?.layers ?? 0) > 0) problems.push(`"${flow.name}": its last step left a layer open in ${engine} engine.`);
        if (run.onOpener) continue;
        if (engine === "Safari's" && known !== undefined) continue;
        problems.push(`"${flow.name}": after the layer closed, the focus in ${engine} engine is on ${named(ended(run))}, not on what opened it.`);
      }
    }
    // Rule 2.
    if (flow.webkit === undefined) continue;
    const same = ended(flow.chromium) === ended(flow.webkit);
    if (!same && known === undefined) {
      problems.push(`"${flow.name}" ends on ${named(ended(flow.chromium))} in Chrome's engine and on ${named(ended(flow.webkit))} in Safari's.`);
    }
    if (same && known !== undefined && (!flow.closes || flow.webkit.onOpener)) {
      problems.push(`"${flow.name}" no longer differs between the engines: remove it from ${RECORD_FILE}'s knownDifferences (npm run check-browsers -- --record).`);
    }
  }
  if (safari) {
    for (const name of Object.keys(record.knownDifferences)) {
      if (!seen.flows.some((flow) => flow.name === name) && !passedOver.flows.includes(name)) problems.push(`${RECORD_FILE}'s knownDifferences names "${name}", which is no flow of the lane's: remove it.`);
    }
  }

  // Rule 3, and a walk that found nothing (a page that did not load).
  for (const walk of seen.walks) {
    if (walk.chromeTab.length === 0) problems.push(`Tab stopped nowhere on ${walk.page} in Chrome's engine: did the page load?`);
    if (walk.safariOptionTab === undefined) continue;
    const missing = missingFrom(walk.chromeTab, walk.safariOptionTab);
    if (missing.length > 0) {
      problems.push(`Option-Tab in Safari's engine does not reach ${missing.length} of the ${walk.chromeTab.length} controls Chrome's Tab reaches on ${walk.page}: ${missing.map(named).join("; ")}.`);
    }
  }

  // The contrast hold.
  for (const [page, { kinds }] of Object.entries(seen.faintText)) {
    const held = record.faintText[page];
    if (held === undefined) {
      problems.push(`${RECORD_FILE} holds no kinds of faint text for ${page} (${kinds.length} today): record them (npm run check-browsers -- --record).`);
      continue;
    }
    const added = kinds.filter((kind) => !held.includes(kind));
    const gone = held.filter((kind) => !kinds.includes(kind));
    if (added.length > 0) problems.push(`${page} has text below the standard contrast of a kind ${RECORD_FILE} does not hold: give it the contrast it needs: ${added.join("; ")}.`);
    if (gone.length > 0) problems.push(`${page} no longer has text below the standard contrast of a kind ${RECORD_FILE} holds: drop it (npm run check-browsers -- --record): ${gone.join("; ")}.`);
  }
  for (const page of Object.keys(record.faintText)) {
    if (!(page in seen.faintText) && !passedOver.pages.includes(page)) problems.push(`${RECORD_FILE} holds kinds of faint text for ${page}, which the lane no longer counts: remove it.`);
  }

  // The phone.
  const layout = (where: string, phone: PhoneSeen) => {
    if (phone.overflow > 0) problems.push(`On a phone, ${where} is ${phone.overflow} px wider than the screen: it scrolls sideways.`);
    if (phone.outside.length > 0) problems.push(`On a phone, ${where} draws past the screen's edge, where nothing scrolls: ${phone.outside.join(", ")}.`);
  };
  for (const { page, seen: phone, menu, taps, errors } of seen.phone ?? []) {
    layout(page, phone);
    if (menu?.failed !== undefined) problems.push(`On a phone, the page list on ${page} could not be tapped open: ${menu.failed}.`);
    else if (menu && !menu.opened) problems.push(`On a phone, a tap on the page button on ${page} opened no list.`);
    else if (menu) layout(`${page}, with the page list open,`, menu.seen);
    for (const error of errors) problems.push(`On a phone, ${page} reported an error: ${error}`);
    // The tap areas' hold.
    const kinds = tapKinds(taps);
    const held = record.tapAreas[page];
    if (held === undefined) {
      problems.push(`${RECORD_FILE} holds no kinds of short tap area for ${page} (${kinds.length} today): record them (npm run check-browsers -- --record).`);
      continue;
    }
    const added = kinds.filter((kind) => !held.includes(kind));
    const gone = held.filter((kind) => !kinds.includes(kind));
    if (added.length > 0) problems.push(`On a phone, ${page} has a control whose tap area is short of its tier, of a kind ${RECORD_FILE} does not hold: give it its tier's area (docs/skins.md's "Touch"): ${added.join("; ")}.`);
    if (gone.length > 0) problems.push(`On a phone, ${page} no longer has a control short of its tier of a kind ${RECORD_FILE} holds: drop it (npm run check-browsers -- --record): ${gone.join("; ")}.`);
  }
  // The phone's pages are read where Safari's engine runs: elsewhere nothing of the file's tap areas was seen, or is judged.
  if (seen.phone !== undefined) {
    for (const page of Object.keys(record.tapAreas)) {
      if (!seen.phone.some((read) => read.page === page) && !passedOver.pages.includes(page)) problems.push(`${RECORD_FILE} holds kinds of short tap area for ${page}, which the lane no longer reads on a phone: remove it.`);
    }
  }
  for (const [where, errors] of Object.entries(seen.errors)) {
    for (const error of errors) problems.push(`${where} reported an error: ${error}`);
  }
  return problems;
}

/**
 * One of the record's lists of kinds by page brought down to a run: each page's kinds the run no longer saw dropped
 * (and the run's filled in for a page the record has none for), a page the run did not see dropped unless it was
 * passed over, whose kinds are kept as they are. Each page keeps its place, and one the record did not hold comes
 * after them.
 */
function loweredKinds(held: Readonly<Record<string, readonly string[]>>, seen: Readonly<Record<string, readonly string[]>>, passedOver: PassedOver): Record<string, readonly string[]> {
  const loweredOf = (page: string, kinds: readonly string[]): readonly string[] => [...(held[page]?.filter((kind) => kinds.includes(kind)) ?? kinds)].sort();
  const kept: Record<string, readonly string[]> = {};
  for (const [page, kinds] of Object.entries(held)) {
    const now = seen[page];
    if (now !== undefined) kept[page] = loweredOf(page, now);
    else if (passedOver.pages.includes(page)) kept[page] = kinds;
  }
  for (const [page, kinds] of Object.entries(seen)) kept[page] ??= loweredOf(page, kinds);
  return kept;
}

/**
 * The record brought down to a run (--record): each page's kinds of faint text and of short tap area the run no longer
 * saw dropped (and the run's filled in where the record has none), each known difference no longer seen dropped.
 * Nothing else is added: a new kind on a page the record holds kinds for stays a problem until it is fixed. What the
 * record holds for a page or a flow the run passed over (`passedOver`) is kept exactly as it is: the run saw nothing of
 * it to lower it to. A run that read no page on a phone (Safari's engine was not run) leaves the tap areas as they are.
 */
export function lowered(record: BrowserRecord, seen: LaneSeen, passedOver: PassedOver = NOTHING_PASSED_OVER): BrowserRecord {
  const faintText = loweredKinds(record.faintText, Object.fromEntries(Object.entries(seen.faintText).map(([page, { kinds }]) => [page, kinds])), passedOver);
  const tapAreas = seen.phone === undefined ? record.tapAreas : loweredKinds(record.tapAreas, Object.fromEntries(seen.phone.map(({ page, taps }) => [page, tapKinds(taps)])), passedOver);
  const knownDifferences: Record<string, string> = {};
  for (const [name, why] of Object.entries(record.knownDifferences)) {
    if (passedOver.flows.includes(name)) {
      knownDifferences[name] = why;
      continue;
    }
    const flow = seen.flows.find((each) => each.name === name);
    const stillDiffers =
      flow?.webkit === undefined ||
      flow.chromium.failed !== undefined ||
      flow.webkit.failed !== undefined ||
      ended(flow.chromium) !== ended(flow.webkit) ||
      (flow.closes && !flow.webkit.onOpener);
    if (flow !== undefined && stillDiffers) knownDifferences[name] = why;
  }
  return { keyboardNavigation: record.keyboardNavigation, knownDifferences, faintText, tapAreas };
}
