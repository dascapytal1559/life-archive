// The AI usage page's breakdowns and the chart's maths (UsageView.tsx, UsageBoxes.tsx, UsageChart.tsx), plain so they
// are tested on their own: T3 Code's own (its packages/client-runtime/src/usageBreakdowns.ts and usageChart.ts and its
// UsageProviderChart.tsx), since the captain wants the two pages to break usage down alike (3 December 2026: "can we
// move our labelling inline with t3?").
//
// The cards are T3's, in its order, with its names and colours: by provider; then by app (T3 Code, Infinitary and
// elsewhere), which T3 has no card for; by kind of work, the groups the captain
// named in T3 and Other (usage in none), shared groups already spread over the others (server/work.ts), each in its
// own colour or the palette's for its place in his order, each opening into the members its settings show (projects and
// folders: one of his colour, else its group's shade for its place among them, from the largest), the ones it hides
// adding up to a grey part of its bar with no row of its own; by device, phone and computer each opening into what was
// typed there (Direct) and what an agent sent (Orchestrated); by the computer it ran on, which T3 has no card for
// either; by process (Journal, Routines, Incidents, Direct); and by
// direction, what goes in opening into its kinds of tokens, and what comes out. Speed is not
// here: T3 prices speeds without saying so per record. Direction is Tokens alone: T3 splits its cost by its price
// list's categories, which the archive does not keep. Every card is a day at a time, so the chart's bars follow
// whichever is open, and its opened parents' children; kind of work, device, process and direction draw a mirrored
// chart where T3 does (the smaller of two kinds of work or devices under the line, the processes under Direct, what
// comes out under what goes in).

import { OTHER_WORK, UNKNOWN_COMPUTER, USAGE_DEVICE_BANDS, type UsageAnswer, type UsageDay, type UsageTokens } from "../wire.ts";
import { dollarsText, providerColour, providerName, providerRank, TOKEN_KINDS, tokensOf, tokensText } from "./usageFormat.ts";

export type Metric = "tokens" | "cost";
export type BreakdownKind = "provider" | "app" | "work" | "device" | "computer" | "process" | "type";

/** T3's order of the cards (its BREAKDOWN_ORDER, less speed, which the archive cannot draw), with the archive's own two among them: app and computer. */
export const BREAKDOWN_ORDER: readonly BreakdownKind[] = ["provider", "app", "work", "device", "computer", "process", "type"];

/** One row of a card: a part, its figures over the range. */
export interface BoxBand {
  readonly key: string;
  readonly label: string;
  readonly colour: string;
  readonly tokens: number;
  readonly costUsd: number;
}

/** A row with the children it opens into (none: it opens into nothing). */
export interface BoxGroup extends BoxBand {
  readonly children: readonly BoxBand[];
  /** What the children it hides add up to (a kind of work's hidden members): in no row, but in its bar when opened. */
  readonly remainder?: { readonly tokens: number; readonly costUsd: number };
}

/** A card: its rows, largest first, and any row's or child's figure on a day. */
export interface BoxModel {
  readonly kind: BreakdownKind;
  /** What the page writes over its bar ("Kind of work"). */
  readonly name: string;
  /** Its name with the measure ("Tokens by kind of work"): what a screen reader hears. */
  readonly title: string;
  readonly groups: readonly BoxGroup[];
  readonly valueAt: (day: string, key: string) => number;
  /** Whether a part of a day is the archive's own count (drawn lighter): providers only. */
  readonly lighter?: (day: string, key: string) => boolean;
  /** A line under the open card's rows. */
  readonly note?: string;
}

const NAMES: Record<BreakdownKind, string> = { provider: "Provider", app: "App", work: "Kind of work", device: "Device", computer: "Ran on", process: "Process", type: "Direction" };

/** A card's kind, its name and its title on a measure. */
const named = (kind: BreakdownKind, metric: Metric) => ({ kind, name: NAMES[kind], title: `${metric === "cost" ? "Cost" : "Tokens"} by ${kind === "computer" ? "the computer it ran on" : NAMES[kind].toLowerCase()}` });

/** The device card's rows: phone and computer, each with its children in T3's order. */
const DEVICES = [
  {
    key: "phone",
    label: "Phone",
    colour: "var(--au-phone)",
    children: [
      { key: "phoneOrchestrated", label: "Orchestrated", colour: "var(--au-phone-orchestrated)" },
      { key: "phoneDirect", label: "Direct", colour: "var(--au-phone-direct)" },
    ],
  },
  {
    key: "computer",
    label: "Computer",
    colour: "var(--au-computer)",
    children: [
      { key: "computerDirect", label: "Direct", colour: "var(--au-computer-direct)" },
      { key: "computerOrchestrated", label: "Orchestrated", colour: "var(--au-computer-orchestrated)" },
    ],
  },
] as const;

const APPS = [
  { key: "t3", label: "T3 Code", colour: "var(--au-app-t3)" },
  { key: "infinitary", label: "Infinitary", colour: "var(--au-app-infinitary)" },
  { key: "elsewhere", label: "Elsewhere", colour: "var(--au-work-other)" },
] as const;

const PROCESSES = [
  { key: "journal", label: "Journal", colour: "var(--au-journal)" },
  { key: "routines", label: "Routines", colour: "var(--au-routines)" },
  { key: "incident", label: "Incidents", colour: "var(--au-incident)" },
  { key: "other", label: "Direct", colour: "var(--au-direct)" },
] as const;

/** The computers' colours, each by its place among their names (usage.tokens.css), so a period with other shares keeps them. */
const COMPUTER_PALETTE = 4;

/** T3's palette for kinds of work, a colour each for the first six places in his order, then again (usage.tokens.css). */
const WORK_PALETTE = 6;
const OTHER_WORK_ROW = { label: "Other", colour: "var(--au-work-other)" };
/** What an opened kind of work's hidden members are called, in the note on their part of its bar. */
export const HIDDEN_MEMBERS = "Hidden members";

/** A kind of work's colour: his own for it, as T3 draws it (a touch lighter at night), else the palette's for its place. */
export const workColour = (place: number, own: string | null): string =>
  own === null ? `var(--au-work-${(place % WORK_PALETTE) + 1})` : `oklch(from ${own} min(0.9, calc(l + var(--au-lift))) c h)`;

/** T3's three member shades of a group's own colour: a darker, stronger one a little cooler, a lighter one a little warmer, a pale one. */
const OWN_SHADES = [
  { turn: -13, lighter: -0.08, strength: 1.15 },
  { turn: 13, lighter: 0.08, strength: 1 },
  { turn: 0, lighter: 0.15, strength: 0.65 },
] as const;

/**
 * A member's colour, as T3 draws it: his own for it, else its group's shade for its `index` among the members shown
 * (from the largest; past the third they come round again): the palette's for the group's place, or one worked out
 * from the group's own colour.
 */
export function memberColour(place: number, groupOwn: string | null, index: number, own: string | null): string {
  if (own !== null) return workColour(place, own);
  const shade = index % OWN_SHADES.length;
  if (groupOwn === null) return `var(--au-work-${(place % WORK_PALETTE) + 1}-m${shade + 1})`;
  const { turn, lighter, strength } = OWN_SHADES[shade]!;
  return `oklch(from ${groupOwn} min(0.9, calc(clamp(0.2, calc(l ${lighter < 0 ? "-" : "+"} ${Math.abs(lighter)}), 0.9) + var(--au-lift))) calc(c * ${strength}) calc(h ${turn < 0 ? "-" : "+"} ${Math.abs(turn)}))`;
}

/** Where a member's figures are kept in a card: its group, then its key (keys are T3's, so a group's own). */
const memberKey = (group: string, member: string) => `${group}\u0000${member}`;

/** What goes in, opening into its kinds of tokens. */
const INPUT = { key: "in", label: "Input", colour: "var(--au-type-input)" };
const INPUT_KINDS = TOKEN_KINDS.filter((k) => k.key !== "output");

export const valueOf = (band: { tokens: number; costUsd: number }, metric: Metric): number => (metric === "cost" ? band.costUsd : band.tokens);

/** Largest first, rows and each row's children alike; ties keep their order. */
function largestFirst(groups: readonly BoxGroup[], metric: Metric): BoxGroup[] {
  const ranked = <B extends BoxBand>(bands: readonly B[]) => [...bands].sort((a, b) => valueOf(b, metric) - valueOf(a, metric));
  return ranked(groups).map((group) => ({ ...group, children: ranked(group.children) }));
}

const something = (band: { tokens: number; costUsd: number }) => band.tokens > 0 || band.costUsd > 0;
const sumOf = (bands: readonly { tokens: number; costUsd: number }[]) => ({ tokens: bands.reduce((n, b) => n + b.tokens, 0), costUsd: bands.reduce((n, b) => n + b.costUsd, 0) });

/** The cards a metric shows, in T3's order: direction is Tokens alone (see the top). */
export function breakdowns(answer: UsageAnswer, metric: Metric): BoxModel[] {
  const dayOf = new Map(answer.days.map((d) => [d.day, d]));
  const day = (key: string): UsageDay | undefined => dayOf.get(key);
  const amount = (a: { tokens: number; costUsd: number } | undefined) => (a ? valueOf(a, metric) : 0);
  const boxes: BoxModel[] = [providerBox(answer, metric, day), appBox(answer, metric, day, amount), workBox(answer, metric, day, amount), deviceBox(answer, metric, day, amount)];
  if (answer.computers.some((name) => name !== UNKNOWN_COMPUTER)) boxes.push(computerBox(answer, metric, day, amount));
  boxes.push(processBox(answer, metric, day, amount));
  if (metric === "tokens") boxes.push(typeBox(answer, day));
  return boxes;
}

function providerBox(answer: UsageAnswer, metric: Metric, day: (key: string) => UsageDay | undefined): BoxModel {
  const providers = [...answer.providers].sort((a, b) => providerRank(a.provider) - providerRank(b.provider));
  const groups = providers.map((p) => ({ key: p.provider, label: providerName(p.provider), colour: providerColour(p.provider), tokens: tokensOf(p.tokens), costUsd: p.costUsd ?? 0, children: [] }));
  const cell = (d: string, key: string) => day(d)?.providers.find((p) => p.provider === key);
  return {
    ...named("provider", metric),
    groups: largestFirst(groups.filter(something), metric),
    valueAt: (d, key) => {
      const p = cell(d, key);
      return p ? valueOf({ tokens: tokensOf(p.tokens), costUsd: p.costUsd ?? 0 }, metric) : 0;
    },
    lighter: (d, key) => cell(d, key)?.source === "archive",
    ...(metric === "cost" && answer.estimated !== null ? { note: `Includes ${dollarsText(answer.estimated.costUsd)} for Gemini in Infinitary, estimated at T3 Code's list price` } : {}),
  };
}

function appBox(answer: UsageAnswer, metric: Metric, day: (key: string) => UsageDay | undefined, amount: (a: { tokens: number; costUsd: number } | undefined) => number): BoxModel {
  const groups = APPS.map((app) => ({ ...app, ...sumOf(answer.days.map((d) => d.apps[app.key] ?? { tokens: 0, costUsd: 0 })), children: [] })).filter(something);
  return {
    ...named("app", metric),
    groups: largestFirst(groups, metric),
    valueAt: (d, key) => amount(day(d)?.apps[key as (typeof APPS)[number]["key"]]),
  };
}

/** What T3 says under its kind of work card: what the shared kinds had, and the ones it was split over. */
function spreadNote(spread: UsageAnswer["spread"], metric: Metric, over: readonly string[]): string | undefined {
  if (spread === null || valueOf(spread, metric) <= 0 || over.length === 0) return undefined;
  const amount = metric === "cost" ? dollarsText(spread.costUsd) : tokensText(spread.tokens);
  const from = spread.from.map((name) => (name === OTHER_WORK ? OTHER_WORK_ROW.label : name)).join(", ");
  return `Includes ${amount} from ${from}, split by each day's ${over.join(" : ")}`;
}

function workBox(answer: UsageAnswer, metric: Metric, day: (key: string) => UsageDay | undefined, amount: (a: { tokens: number; costUsd: number } | undefined) => number): BoxModel {
  const none = { tokens: 0, costUsd: 0 };
  const memberAt = new Map<string, { group: string; member: string }>();
  const groups: BoxGroup[] = answer.workGroups.map((g, place) => {
    // Its members over the range, the shown ones largest first (their shades go by that place), the hidden ones summed.
    const members = g.members
      .map((m) => ({ ...m, ...sumOf(answer.days.map((d) => d.members[g.name]?.[m.key] ?? none)) }))
      .filter(something);
    const shown = members.filter((m) => !m.hidden).sort((a, b) => valueOf(b, metric) - valueOf(a, metric));
    const hidden = members.filter((m) => m.hidden);
    const children = shown.map((m, index) => {
      const key = memberKey(g.name, m.key);
      memberAt.set(key, { group: g.name, member: m.key });
      return { key, label: m.name, colour: memberColour(place, g.colour, index, m.colour), tokens: m.tokens, costUsd: m.costUsd };
    });
    return {
      key: g.name,
      label: g.name,
      colour: workColour(place, g.colour),
      ...sumOf(answer.days.map((d) => d.work[g.name] ?? none)),
      children,
      ...(children.length > 0 && hidden.length > 0 ? { remainder: sumOf(hidden) } : {}),
    };
  });
  groups.push({ key: OTHER_WORK, ...OTHER_WORK_ROW, ...sumOf(answer.days.map((d) => d.work[OTHER_WORK] ?? none)), children: [] });
  const rows = largestFirst(groups.filter(something), metric);
  return {
    ...named("work", metric),
    groups: rows,
    note: spreadNote(answer.spread, metric, rows.filter((row) => row.key !== OTHER_WORK).map((row) => row.label)),
    valueAt: (d, key) => {
      const member = memberAt.get(key);
      return amount(member ? day(d)?.members[member.group]?.[member.member] : day(d)?.work[key]);
    },
  };
}

function deviceBox(answer: UsageAnswer, metric: Metric, day: (key: string) => UsageDay | undefined, amount: (a: { tokens: number; costUsd: number } | undefined) => number): BoxModel {
  const total = (band: string) => sumOf(answer.days.map((d) => d.devices[band as (typeof USAGE_DEVICE_BANDS)[number]] ?? { tokens: 0, costUsd: 0 }));
  const groups = DEVICES.map((group): BoxGroup => {
    const children = group.children.map((child) => ({ ...child, ...total(child.key) }));
    return { key: group.key, label: group.label, colour: group.colour, ...sumOf(children), children: children.filter(something) };
  }).filter(something);
  const childrenOf = new Map<string, readonly string[]>(DEVICES.map((g) => [g.key, g.children.map((c) => c.key)]));
  const at = (d: string, band: string) => amount(day(d)?.devices[band as (typeof USAGE_DEVICE_BANDS)[number]]);
  return {
    ...named("device", metric),
    groups: largestFirst(groups, metric),
    valueAt: (d, key) => (childrenOf.get(key) ?? [key]).reduce((n, band) => n + at(d, band), 0),
  };
}

function computerBox(answer: UsageAnswer, metric: Metric, day: (key: string) => UsageDay | undefined, amount: (a: { tokens: number; costUsd: number } | undefined) => number): BoxModel {
  const places = answer.computers.filter((name) => name !== UNKNOWN_COMPUTER).sort();
  const groups = answer.computers.map((name) => ({
    key: name,
    ...(name === UNKNOWN_COMPUTER ? { label: "Not recorded", colour: OTHER_WORK_ROW.colour } : { label: name, colour: `var(--au-machine-${(places.indexOf(name) % COMPUTER_PALETTE) + 1})` }),
    ...sumOf(answer.days.map((d) => d.computers[name] ?? { tokens: 0, costUsd: 0 })),
    children: [],
  })).filter(something);
  return { ...named("computer", metric), groups: largestFirst(groups, metric), valueAt: (d, key) => amount(day(d)?.computers[key]) };
}

function processBox(answer: UsageAnswer, metric: Metric, day: (key: string) => UsageDay | undefined, amount: (a: { tokens: number; costUsd: number } | undefined) => number): BoxModel {
  const groups = PROCESSES.map((p) => ({ ...p, ...sumOf(answer.days.map((d) => d.processes[p.key] ?? { tokens: 0, costUsd: 0 })), children: [] })).filter(something);
  return {
    ...named("process", metric),
    groups: largestFirst(groups, metric),
    valueAt: (d, key) => amount(day(d)?.processes[key as (typeof PROCESSES)[number]["key"]]),
  };
}

function typeBox(answer: UsageAnswer, day: (key: string) => UsageDay | undefined): BoxModel {
  const kind = (d: UsageDay | undefined, key: keyof UsageTokens) => (d?.providers ?? []).reduce((n, p) => n + p.tokens[key], 0);
  const total = (key: keyof UsageTokens) => answer.days.reduce((n, d) => n + kind(d, key), 0);
  const children = INPUT_KINDS.map((k) => ({ key: k.key, label: k.label, colour: k.colour, tokens: total(k.key), costUsd: 0 })).filter(something);
  const output = TOKEN_KINDS.find((k) => k.key === "output")!;
  const groups: BoxGroup[] = [
    { ...INPUT, ...sumOf(children), children },
    { key: output.key, label: output.label, colour: output.colour, tokens: total("output"), costUsd: 0, children: [] },
  ].filter(something);
  const inputKeys = INPUT_KINDS.map((k) => k.key);
  return {
    ...named("type", "tokens"),
    groups: largestFirst(groups, "tokens"),
    valueAt: (d, key) => (key === INPUT.key ? inputKeys.reduce((n, k) => n + kind(day(d), k), 0) : kind(day(d), key as keyof UsageTokens)),
  };
}

/** A part the chart's bars are stacked by; `below` the centre line of a mirrored chart. */
export interface ChartSeries {
  readonly key: string;
  readonly label: string;
  readonly colour: string;
  readonly below: boolean;
}

/**
 * The rows a mirrored chart draws below its centre line, or none for a stacked one: kind of work and device mirror when
 * they split in two, the larger part above; process keeps Direct above and the processes below; direction keeps what
 * goes in above and what comes out below.
 */
function lowerGroups(model: BoxModel): readonly BoxGroup[] {
  if (model.kind === "device" || model.kind === "work") return model.groups.length === 2 ? [model.groups[1]!] : [];
  const below = model.kind === "process" ? model.groups.filter((g) => g.key !== "other") : model.kind === "type" ? model.groups.filter((g) => g.key === "output") : [];
  return below.length > 0 && below.length < model.groups.length ? below : [];
}

/** What the chart draws for a card, its rows as the card lists them, each opened parent's children in its place. */
export function chartSeries(model: BoxModel, opened: ReadonlySet<string>): ChartSeries[] {
  const below = new Set(lowerGroups(model).flatMap((g) => [g.key, ...g.children.map((c) => c.key)]));
  return model.groups
    .flatMap((group) => (opened.has(group.key) && group.children.length > 0 ? group.children : [group]))
    .map((band) => ({ key: band.key, label: band.label, colour: band.colour, below: below.has(band.key) }));
}

/**
 * The share bar's parts for a card: its rows, each opened parent's children in its place, then what the children it
 * hides add up to, in Other's grey, so the bar still adds up to the parent (T3's openedBarBands); it has no row, and
 * its name is for the note a pointer resting on it gets.
 */
export function barBands(model: BoxModel, opened: ReadonlySet<string>): BoxBand[] {
  return model.groups.flatMap((group) => {
    if (!opened.has(group.key) || group.children.length === 0) return [group];
    return group.remainder === undefined ? group.children : [...group.children, { key: `remainder:${group.key}`, label: HIDDEN_MEMBERS, colour: OTHER_WORK_ROW.colour, ...group.remainder }];
  });
}

// The chart's maths, T3's (its usageChart.ts and UsageProviderChart.tsx): a plot `VIEW_HEIGHT` high with `PLOT_TOP`
// clear above the highest bar, four steps of scale (two each side of a mirrored chart's line) of 1, 2 or 5 times a
// power of ten, the bars a fifth of their day apart, and at most five dates under them, counted back from the last.

const VIEW_WIDTH = 960;
const VIEW_HEIGHT = 260;
const PLOT_TOP = 8;
const MAX_BAR_WIDTH = 64;
const TICK_COUNT = 4;
const MAX_AXIS_LABELS = 5;
const MIRROR_HALF = (VIEW_HEIGHT - PLOT_TOP) / 2;
const MIRROR_MIDDLE = PLOT_TOP + MIRROR_HALF;

/** One day's parts, in the series' order, and their sum. */
export interface DayColumn {
  readonly values: readonly number[];
  readonly total: number;
}

export function columnsOf(days: readonly string[], series: readonly ChartSeries[], valueAt: (day: string, key: string) => number): DayColumn[] {
  return days.map((day) => {
    const values = series.map((s) => valueAt(day, s.key));
    return { values, total: values.reduce((n, v) => n + v, 0) };
  });
}

/** A column's parts above and below a mirrored chart's line. */
function sides(column: DayColumn, series: readonly ChartSeries[]) {
  let up = 0;
  let down = 0;
  column.values.forEach((value, slot) => {
    if (series[slot]?.below) down += value;
    else up += value;
  });
  return { up, down };
}

/** The steps of scale up to the highest bar (each side's, mirrored), none finer than `minStep`; just 0 for nothing. */
export function chartScale(columns: readonly DayColumn[], series: readonly ChartSeries[], minStep: number): { max: number; ticks: number[]; mirrored: boolean } {
  const mirrored = series.some((s) => s.below);
  const peak = columns.reduce((most, column) => {
    if (!mirrored) return Math.max(most, column.total);
    const { up, down } = sides(column, series);
    return Math.max(most, up, down);
  }, 0);
  if (!(peak > 0)) return { max: 0, ticks: [0], mirrored };
  const count = mirrored ? TICK_COUNT / 2 : TICK_COUNT;
  const rough = peak / count;
  const magnitude = 10 ** Math.floor(Math.log10(rough));
  const normalized = rough / magnitude;
  const step = Math.max((normalized > 5 ? 10 : normalized > 2 ? 5 : normalized > 1 ? 2 : 1) * magnitude, minStep);
  const max = Math.ceil(peak / step) * step;
  const ticks: number[] = [];
  for (let value = 0; value <= max + step * 1e-6; value += step) ticks.push(Number(value.toPrecision(12)));
  return { max, ticks, mirrored };
}

/** The series' slots in stacking order, top part first: the largest over the range on top, one order for every bar. */
export function stackOrder(columns: readonly DayColumn[], count: number): number[] {
  const totals = Array.from({ length: count }, (_, slot) => columns.reduce((n, column) => n + (column.values[slot] ?? 0), 0));
  return totals.map((_, slot) => slot).sort((a, b) => totals[b]! - totals[a]! || a - b);
}

/** Where the bars stand, percent down the plot: their foot, or a mirrored chart's line. */
export const zeroLine = (mirrored: boolean): number => (mirrored ? (MIRROR_MIDDLE / VIEW_HEIGHT) * 100 : 100);

/** A value's height down the plot, percent from its top; in a mirrored chart, above or below the line. */
export function valueToY(value: number, max: number, mirror?: "up" | "down"): number {
  let y: number;
  if (mirror !== undefined) {
    const offset = max === 0 ? 0 : (value / max) * MIRROR_HALF;
    y = mirror === "up" ? MIRROR_MIDDLE - offset : MIRROR_MIDDLE + offset;
  } else y = max === 0 ? VIEW_HEIGHT : VIEW_HEIGHT - (value / max) * (VIEW_HEIGHT - PLOT_TOP);
  return (y / VIEW_HEIGHT) * 100;
}

/** How wide a bar is, percent of its day: a fifth of the day between bars (none for very many), at most 64 px of 960. */
export function barWidth(count: number): number {
  const step = VIEW_WIDTH / Math.max(1, count);
  const gap = step < 4 ? 0 : Math.max(1, step * 0.2);
  return (Math.min(step - gap, MAX_BAR_WIDTH) / step) * 100;
}

/** Which days the axis dates: evenly spaced, at most five, counted back from the last so it always is. */
export function axisLabelIndices(count: number): number[] {
  if (count === 0) return [];
  const stride = Math.max(1, Math.ceil((count - 1) / (MAX_AXIS_LABELS - 1)));
  const indices: number[] = [];
  for (let index = count - 1; index >= 0; index -= stride) indices.unshift(index);
  return indices;
}

/** A bar as the page draws it: its top and its foot, percent down the plot and up from its foot, one gradient of its parts, and a mirrored bar's line, percent down it. */
export interface ChartBar {
  readonly top: number;
  readonly bottom: number;
  readonly background: string;
  readonly centre?: number;
}

/** A part's colour in a bar: the archive's own count lighter. */
const paint = (colour: string, light: boolean) => (light ? `color-mix(in oklab, ${colour} 40%, transparent)` : colour);

/**
 * The bars, one element a day painted with hard colour stops so its parts meet with no seam: stacked, the largest part
 * on top; mirrored, the upper parts rising from the line and the lower hanging from it, each side's largest outermost.
 */
export function buildBars(days: readonly string[], columns: readonly DayColumn[], series: readonly ChartSeries[], max: number, lighter?: (day: string, key: string) => boolean): ChartBar[] {
  const order = stackOrder(columns, series.length);
  const colourAt = (i: number, slot: number) => paint(series[slot]!.colour, lighter?.(days[i]!, series[slot]!.key) ?? false);
  if (series.some((s) => s.below)) {
    const upper = order.filter((slot) => !series[slot]!.below);
    const lower = order.filter((slot) => series[slot]!.below).reverse();
    return columns.map((column, i) => {
      const { up, down } = sides(column, series);
      const top = valueToY(up, max, "up");
      const foot = valueToY(down, max, "down");
      const height = foot - top;
      if (height <= 0) return { top, bottom: 100 - foot, background: "transparent" };
      const stops: string[] = [];
      let at = top;
      for (const slot of [...upper, ...lower]) {
        const value = column.values[slot] ?? 0;
        if (value <= 0) continue;
        const from = ((at - top) / height) * 100;
        at += (value / max) * ((MIRROR_HALF / VIEW_HEIGHT) * 100);
        stops.push(`${colourAt(i, slot)} ${from.toFixed(3)}% ${(((at - top) / height) * 100).toFixed(3)}%`);
      }
      return { top, bottom: 100 - foot, background: `linear-gradient(to bottom, ${stops.join(", ")})`, centre: (((MIRROR_MIDDLE / VIEW_HEIGHT) * 100 - top) / height) * 100 };
    });
  }
  return columns.map((column, i) => {
    const stops: string[] = [];
    let at = 0;
    for (const slot of [...order].reverse()) {
      const value = column.values[slot] ?? 0;
      if (value <= 0 || column.total <= 0) continue;
      const from = (at / column.total) * 100;
      at += value;
      stops.push(`${colourAt(i, slot)} ${from.toFixed(3)}% ${((at / column.total) * 100).toFixed(3)}%`);
    }
    return { top: valueToY(column.total, max), bottom: 0, background: stops.length === 0 ? "transparent" : `linear-gradient(to top, ${stops.join(", ")})` };
  });
}

/** Where each step of the scale stands, percent down the plot: a mirrored chart's above and below its line, by their size. */
export function tickRows(scale: { max: number; ticks: readonly number[]; mirrored: boolean }): Array<{ key: string; tick: number; y: number }> {
  if (!scale.mirrored) return scale.ticks.map((tick) => ({ key: String(tick), tick, y: valueToY(tick, scale.max) }));
  return scale.ticks.flatMap((tick) =>
    tick === 0
      ? [{ key: "0", tick, y: (MIRROR_MIDDLE / VIEW_HEIGHT) * 100 }]
      : [
          { key: `up-${tick}`, tick, y: valueToY(tick, scale.max, "up") },
          { key: `down-${tick}`, tick, y: valueToY(tick, scale.max, "down") },
        ],
  );
}
