// The AI usage page's breakdown cards (UsageView.tsx; the cards' rows usageBreakdowns.ts's), as T3 Code's Usage page
// draws its own (its UsageBreakdownBox.tsx): one card open at a time, its share bar over a row for each part, its
// colour, name, figure and share; every other card folded to its bar, a press on it opening it in the open one's
// place. Each bar has its card's name over it ("Kind of work"), folded or open: T3's cards have none, and four bars of
// colours with no word on them said nothing of what each split (the design review of 9 December 2026). A row with
// children (the device card's phone and computer, a kind of work's members, the direction card's input) opens into
// them under a tree, as T3's left nav draws its crew, and the chart and the share bar then show the children in its
// place (the bar with a grey part for the members a kind of work hides). A pointer resting on a part of a share bar
// gets its name, figure and share in a note, as T3's share bars do (its UsageShareBar.tsx): for the eye alone (the
// seam's PointerTip), since the open card's rows say the same and a folded card's are a press away. The share bar is
// T3's: its parts meet edge to edge, and the bar clips them to its rounded ends. So is the motion (usageMotion.ts): the pressed bar holds still while its card grows out of
// it, its thickness ringing out from the press and sparks in its colours bursting from there, the column settling round
// it and the card that closes easing its bar back out to its folded place; a row's children unfolding down the tree,
// the rows below gliding to make room, and folding back up as they glide back.

import { useLayoutEffect, useRef, useState, type MouseEvent, type PointerEvent, type ReactNode } from "react";
import { Button, Icon, PointerTip, usePointerTip } from "life-archive/sdk/viewer.ts";
import { barBands, valueOf, type BoxBand, type BoxGroup, type BoxModel, type BreakdownKind, type Metric } from "./usageBreakdowns.ts";
import { shareText } from "./usageFormat.ts";
import { burst, fold, glide, keepStation, motionOff, openSpace, regrow, reveal, ripple, SHARE_FADE, SHUT, SHUT_AFTER_MS, unfold, type BarPlace, type TreeRow } from "./usageMotion.ts";

interface BoxesProps {
  models: readonly BoxModel[];
  metric: Metric;
  open: BreakdownKind;
  onOpen: (kind: BreakdownKind) => void;
  /** Each card's rows opened into their children. */
  opened: ReadonlyMap<BreakdownKind, ReadonlySet<string>>;
  onToggleRow: (kind: BreakdownKind, row: string) => void;
  figure: (n: number) => string;
}

/** Where a folded card was pressed, so its card opens from there. */
interface Opening {
  kind: BreakdownKind;
  id: number;
  /** Across the bar, as a share of its width. */
  clickAt: number;
  /** In the card, px from its left edge. */
  x: number;
  /** Where the folded bar stood. */
  from: BarPlace;
}

/** The column as it stood when a folded bar was pressed, until the opened card has drawn. */
interface Before {
  kind: BreakdownKind;
  closed: BreakdownKind;
  tops: ReadonlyMap<string, number>;
  barTop: number | null;
  /** The open card's bar, which eases back out to its folded place. */
  closedBar: DOMRect | null;
}

const NONE: ReadonlySet<string> = new Set();

export function UsageBoxes({ models, metric, open, onOpen, opened, onToggleRow, figure }: BoxesProps) {
  const slots = useRef(new Map<string, HTMLElement>());
  const before = useRef<Before | null>(null);
  const openings = useRef(0);
  const [opening, setOpening] = useState<Opening | null>(null);
  const barOf = (kind: string) => slots.current.get(kind)?.querySelector<HTMLElement>("[data-share-bar]") ?? null;

  const press = (kind: BreakdownKind, event: MouseEvent<HTMLButtonElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const bar = barOf(kind)?.getBoundingClientRect() ?? rect;
    const keyboard = event.detail === 0;
    const clickAt = keyboard || rect.width === 0 ? 0.5 : (event.clientX - rect.left) / rect.width;
    before.current = {
      kind,
      closed: open,
      tops: new Map([...slots.current].map(([k, element]) => [k, element.getBoundingClientRect().top])),
      barTop: barOf(kind)?.getBoundingClientRect().top ?? null,
      closedBar: barOf(open)?.getBoundingClientRect() ?? null,
    };
    setOpening({ kind, id: ++openings.current, clickAt: Math.min(1, Math.max(0, clickAt)), x: keyboard ? rect.width / 2 : event.clientX - rect.left, from: { left: bar.left, width: bar.width } });
    onOpen(kind);
  };

  // The pressed bar holds still as its card opens: the opened card, and every card whose place the closing one moved,
  // keep station there; the rest glide to their new places, and a moment in the column settles where layout puts it.
  useLayoutEffect(() => {
    const was = before.current;
    before.current = null;
    if (was === null || motionOff()) return;
    const kinds = models.map((m) => m.kind);
    const barTop = barOf(was.kind)?.getBoundingClientRect().top ?? null;
    const hold = was.barTop === null || barTop === null ? 0 : was.barTop - barTop;
    const openedAt = kinds.indexOf(was.kind);
    const closedAt = kinds.indexOf(was.closed);
    // Measured before anything moves: where the folded bar now sits in its slot, against where the card's bar sat in it.
    const closedSlot = slots.current.get(was.closed);
    const closedBar = barOf(was.closed);
    const closedTop = was.tops.get(was.closed);
    const closedDy = was.closedBar === null || closedSlot === undefined || closedBar === null || closedTop === undefined ? null : was.closedBar.top - closedTop - (closedBar.getBoundingClientRect().top - closedSlot.getBoundingClientRect().top);
    kinds.forEach((kind, index) => {
      const element = slots.current.get(kind);
      const top = was.tops.get(kind);
      if (element === undefined || top === undefined) return;
      const start = index === openedAt ? hold : top - element.getBoundingClientRect().top;
      const held = index >= openedAt || (closedAt < index && index < openedAt);
      keepStation(element, start, held ? hold : 0);
    });
    if (was.closedBar !== null && closedBar !== null && closedDy !== null) regrow(closedBar, was.closedBar, closedDy);
  });

  return (
    <div className="usage__boxes">
      {models.map((model) => (
        <div
          key={model.kind}
          className="usage__slot"
          ref={(element) => {
            if (element) slots.current.set(model.kind, element);
            else slots.current.delete(model.kind);
          }}
        >
          {model.kind === open ? (
            <OpenBox model={model} metric={metric} figure={figure} opened={opened.get(model.kind) ?? NONE} onToggleRow={(row) => onToggleRow(model.kind, row)} opening={opening?.kind === model.kind ? opening : null} />
          ) : (
            <FoldedBox model={model} metric={metric} figure={figure} opened={opened.get(model.kind) ?? NONE} onPress={(event) => press(model.kind, event)} />
          )}
        </div>
      ))}
    </div>
  );
}

/** A part under this share of the bar would be a sliver under a pixel; the rows still list it. */
const SLIVER = 0.002;

/**
 * The share bar: each part as wide as its share, edge to edge; it cross-fades when its parts change. A part the pointer
 * rests on says its name, figure and share.
 */
function ShareBar({ bands, metric, figure }: { bands: readonly BoxBand[]; metric: Metric; figure: (n: number) => string }) {
  const total = bands.reduce((n, band) => n + valueOf(band, metric), 0);
  const drawn = bands.filter((band) => total > 0 && valueOf(band, metric) > total * SLIVER);
  const signature = drawn.map((band) => `${band.key}:${band.colour}`).join("|");
  const [previous, setPrevious] = useState({ signature, drawn });
  const [ghost, setGhost] = useState<readonly BoxBand[] | null>(null);
  if (previous.signature !== signature) {
    setGhost(motionOff() ? null : previous.drawn);
    setPrevious({ signature, drawn });
  }
  const barRef = useRef<HTMLSpanElement | null>(null);
  const ghostRef = useRef<HTMLSpanElement | null>(null);
  useLayoutEffect(() => {
    if (ghost === null) return;
    for (const segment of barRef.current?.querySelectorAll(":scope > [data-segment]") ?? []) segment.animate([{ opacity: 0 }, { opacity: 1 }], SHARE_FADE);
    const fade = ghostRef.current?.animate([{ opacity: 1 }, { opacity: 0 }], { ...SHARE_FADE, fill: "forwards" });
    void fade?.finished.then(
      () => setGhost((current) => (current === ghost ? null : current)),
      () => undefined,
    );
  }, [ghost]);
  const segments = (list: readonly BoxBand[]) => list.map((band) => <span key={band.key} data-segment={band.key} style={{ flex: `${valueOf(band, metric)} 1 0`, backgroundColor: band.colour }} />);
  const tip = usePointerTip<BoxBand>();
  const point = (event: PointerEvent<HTMLSpanElement>) => {
    const segment = event.target instanceof Element ? event.target.closest<HTMLElement>("[data-segment]") : null;
    const band = segment === null || event.pointerType === "touch" ? undefined : drawn.find((b) => b.key === segment.dataset.segment);
    if (segment !== null && band !== undefined) tip.show(band, segment);
    else tip.hide();
  };
  return (
    <>
      <span ref={barRef} className="usage__share" data-share-bar="" aria-hidden="true" onPointerOver={point} onPointerLeave={() => tip.hide()}>
        {segments(drawn)}
        {ghost === null ? null : (
          <span ref={ghostRef} className="usage__share-ghost">
            {segments(ghost)}
          </span>
        )}
      </span>
      <PointerTip handle={tip} className="usage__tip" gap={8}>
        {(band) => (
          <div className="usage__tip-body">
            <p className="usage__tip-row">
              <span className="usage__tip-name">
                <i className="usage__tip-dot" style={{ background: band.colour }} />
                {band.label}
              </span>
              <span className="usage__tip-figure">
                {figure(valueOf(band, metric))}
                <span className="usage__tip-aside"> · {shareText(valueOf(band, metric), total)}</span>
              </span>
            </p>
          </div>
        )}
      </PointerTip>
    </>
  );
}

/** What a row's opening or closing has to finish once React has drawn its rows. */
type PendingTree = { kind: "open"; group: string; tops: ReadonlyMap<string, number>; height: number } | { kind: "close"; release: () => void };

function OpenBox({ model, metric, figure, opened, onToggleRow, opening }: { model: BoxModel; metric: Metric; figure: (n: number) => string; opened: ReadonlySet<string>; onToggleRow: (row: string) => void; opening: Opening | null }) {
  const cardRef = useRef<HTMLElement | null>(null);
  const rowsRef = useRef<HTMLDivElement | null>(null);
  const played = useRef(0);
  const pending = useRef<PendingTree | null>(null);
  const closing = useRef(new Set<string>());
  const total = model.groups.reduce((n, group) => n + valueOf(group, metric), 0);
  const isOpen = (group: BoxGroup) => opened.has(group.key) && group.children.length > 0;

  // Only a new opening plays; the figures changing under an open card do not.
  useLayoutEffect(() => {
    const card = cardRef.current;
    if (opening === null || opening.id === played.current || card === null) return;
    played.current = opening.id;
    if (motionOff()) return;
    const bar = card.querySelector<HTMLElement>("[data-share-bar]");
    if (bar === null) return;
    reveal(card, bar, opening.from);
    ripple(bar, opening.clickAt);
    burst(
      card,
      opening.x,
      bar.offsetTop + bar.offsetHeight / 2,
      model.groups.map((group) => group.colour),
    );
  }, [opening, model]);

  const cellsOf = (rows: HTMLElement, key: string) => [...rows.querySelectorAll<HTMLElement>("[data-row]")].filter((cell) => cell.dataset.row === key);
  const treeRows = (rows: HTMLElement, group: string): TreeRow[] =>
    [...rows.querySelectorAll<HTMLElement>("[data-tree]")].filter((gutter) => gutter.dataset.tree === group).map((gutter) => ({
      trunk: gutter.querySelector<HTMLElement>("[data-trunk]"),
      elbow: gutter.querySelector<HTMLElement>("[data-elbow]"),
      cells: cellsOf(rows, gutter.parentElement?.dataset.row ?? ""),
    }));
  const topsOf = (rows: HTMLElement) => {
    const origin = rows.getBoundingClientRect().top;
    return new Map([...rows.querySelectorAll<HTMLElement>("[data-row-start]")].map((cell) => [cell.dataset.row ?? "", cell.getBoundingClientRect().top - origin]));
  };

  const toggle = (group: BoxGroup) => {
    if (closing.current.has(group.key)) return;
    const rows = rowsRef.current;
    if (rows === null || motionOff()) return onToggleRow(group.key);
    if (!opened.has(group.key)) {
      pending.current = { kind: "open", group: group.key, tops: topsOf(rows), height: rows.offsetHeight };
      return onToggleRow(group.key);
    }
    // Closing: the branches retract and, a moment in, the rows below glide up into the space; React removes the
    // children once both have finished, where the rows already stand.
    const children = new Set(group.children.map((child) => child.key));
    const starts = [...rows.querySelectorAll<HTMLElement>("[data-row-start]")];
    const first = starts.findIndex((cell) => children.has(cell.dataset.row ?? ""));
    const after = starts.findIndex((cell, index) => index > first && !children.has(cell.dataset.row ?? ""));
    const last = (after < 0 ? starts.length : after) - 1;
    const delta = first < 0 ? 0 : starts[last]!.getBoundingClientRect().bottom - starts[first]!.getBoundingClientRect().top + Number.parseFloat(getComputedStyle(rows).rowGap);
    closing.current.add(group.key);
    const timing = { ...SHUT, delay: SHUT_AFTER_MS, fill: "forwards" as const };
    const moving = after < 0 ? [] : starts.slice(after).flatMap((cell) => cellsOf(rows, cell.dataset.row ?? ""));
    const slides = moving.map((cell) => cell.animate([{ transform: "none" }, { transform: `translateY(${-delta}px)` }], timing));
    const shrink = rows.animate([{ height: `${rows.offsetHeight}px` }, { height: `${rows.offsetHeight - delta}px` }], timing);
    void Promise.all([fold(treeRows(rows, group.key)), ...[...slides, shrink].map((a) => a.finished)]).then(
      () => {
        closing.current.delete(group.key);
        pending.current = { kind: "close", release: () => [...slides, shrink].forEach((a) => a.cancel()) };
        onToggleRow(group.key);
      },
      () => closing.current.delete(group.key),
    );
  };

  // Finishes a row's opening or closing on the rows React has just drawn.
  useLayoutEffect(() => {
    const rows = rowsRef.current;
    const step = pending.current;
    pending.current = null;
    if (rows === null || step === null) return;
    if (step.kind === "close") return step.release();
    const tops = topsOf(rows);
    const children = treeRows(rows, step.group);
    const space = openSpace(children.length);
    glide(
      [...step.tops].flatMap(([key, top]) => {
        const now = tops.get(key);
        return now === undefined ? [] : [{ cells: cellsOf(rows, key), delta: top - now }];
      }),
      space,
    );
    rows.animate([{ height: `${step.height}px` }, { height: `${rows.offsetHeight}px` }], space);
    unfold(children);
  });

  const row = (band: BoxBand, kind: "first" | "parent" | "child", lead: ReactNode, name: ReactNode) => (
    <div key={band.key} className="usage__row">
      <span data-row={band.key} data-row-start="" className={`usage__row-lead usage__row--${kind}`}>
        {lead}
      </span>
      <span data-row={band.key} className={`usage__row-name usage__row--${kind}`}>
        {name}
      </span>
      <b data-row={band.key} className={`usage__row--${kind}`}>
        {figure(valueOf(band, metric))}
      </b>
      <small data-row={band.key} className={`usage__row--${kind}`}>
        {shareText(valueOf(band, metric), total)}
      </small>
    </div>
  );

  return (
    <section ref={cardRef} className="usage__box" aria-label={model.title}>
      <p className="usage__box-name">{model.name}</p>
      <ShareBar bands={barBands(model, opened)} metric={metric} figure={figure} />
      {model.groups.length === 0 ? (
        <p className="usage__none">Nothing in this period.</p>
      ) : (
        <div ref={rowsRef} className="usage__rows">
          {model.groups.flatMap((group, index) => {
            const dot = <i className="usage__dot" style={{ background: group.colour }} />;
            const expanded = isOpen(group);
            const name =
              group.children.length > 0 ? (
                <Button part="usage-parent" className="usage__parent" aria-expanded={expanded} onPress={() => toggle(group)}>
                  <span className="usage__row-label">{group.label}</span>
                  <Icon name="next" className={expanded ? "usage__chevron usage__chevron--open" : "usage__chevron"} />
                </Button>
              ) : (
                <span className="usage__row-label">{group.label}</span>
              );
            const children = expanded ? group.children : [];
            return [
              row(group, index === 0 ? "first" : "parent", dot, name),
              ...children.map((child, at) =>
                row(
                  child,
                  "child",
                  // T3's crew tree: a trunk under the parent's dot, and a stroke a child turning into its row on a rounded corner.
                  <span className="usage__tree" data-tree={group.key}>
                    {at === children.length - 1 ? null : <span className="usage__trunk" data-trunk="" />}
                    <span className="usage__elbow" data-elbow="" />
                  </span>,
                  <>
                    <i className="usage__dot usage__dot--child" style={{ background: child.colour }} />
                    <span className="usage__row-label">{child.label}</span>
                  </>,
                ),
              ),
            ];
          })}
        </div>
      )}
      {model.note === undefined ? null : <p className="usage__box-note">{model.note}</p>}
    </section>
  );
}

function FoldedBox({ model, metric, figure, opened, onPress }: { model: BoxModel; metric: Metric; figure: (n: number) => string; opened: ReadonlySet<string>; onPress: (event: MouseEvent<HTMLButtonElement>) => void }) {
  return (
    <Button part="usage-folded" className="usage__folded" label={`Open ${model.title}`} onPress={onPress}>
      <span className="usage__box-name">{model.name}</span>
      <span className="usage__fold-bar">
        <ShareBar bands={barBands(model, opened)} metric={metric} figure={figure} />
      </span>
    </Button>
  );
}
