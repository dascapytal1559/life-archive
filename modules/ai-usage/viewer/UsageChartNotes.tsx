// The chart's notes (UsageChart.tsx), drawn as T3 Code's chart annotations are (its UsageChartAnnotations in
// UsageProviderChart.tsx): under the dates, each note a dark chip with its label (and T3's logo, when it asks for it),
// hung on a thin line from a dot on its day's place on the zero line (the bars' foot, or a mirrored chart's line), in
// as many rows as the chips need to stay clear of each other (usageNotes.ts). The chips are measured, then placed
// through CSS variables before the page is painted, and again as the plot's width changes. When the chart turns
// mirrored or back, each dot slides to the new zero line with the bars (usageMotion.ts's followZero). The switch that
// shows and hides them (T3's signpost) sits right after the chart's title whenever there are notes at all.

import { useLayoutEffect, useRef } from "react";
import { Button, Icon, type IconDrawing } from "life-archive/sdk/viewer.ts";
import { zeroLine } from "./usageBreakdowns.ts";
import { dayText } from "./usageFormat.ts";
import { followZero, motionOff } from "./usageMotion.ts";
import { layoutChips, type PlacedNote } from "./usageNotes.ts";

/** T3's signpost (Lucide's milestone), the switch's mark. */
const SIGNPOST: IconDrawing = { path: "M12 13v8M12 3v3M4 6a1 1 0 0 0-1 1v5a1 1 0 0 0 1 1h13a2 2 0 0 0 1.152-.365l3.424-2.317a1 1 0 0 0 0-1.635l-3.424-2.318A2 2 0 0 0 17 6z" };

/** The switch for the notes, pressed while they show: an option set and left, so a rare action's touch area (skins.md's "Touch"). */
export function NotesSwitch({ shown, onChange }: { shown: boolean; onChange: (shown: boolean) => void }) {
  return (
    <Button part="usage-notes" className="usage__notes-switch" label="Chart annotations" title={shown ? "Hide chart annotations" : "Show chart annotations"} pressed={shown} touch="rare" onPress={() => onChange(!shown)}>
      <Icon name={SIGNPOST} />
    </Button>
  );
}

const LINE_LENGTH = 6;
const ROW_GAP = 4;

const noteKey = ({ note }: PlacedNote) => `${note.date}:${note.label}:${note.logo ?? ""}`;

/** The notes under the chart whose plot is `plot`, `dayCount` days across, its bars mirrored or not. */
export function ChartNotes({ placed, dayCount, plot, mirrored }: { placed: readonly PlacedNote[]; dayCount: number; plot: React.RefObject<HTMLDivElement | null>; mirrored: boolean }) {
  const layerRef = useRef<HTMLDivElement | null>(null);
  const chips = useRef<Array<HTMLElement | null>>([]);
  const dots = useRef<Array<HTMLElement | null>>([]);
  const lines = useRef<Array<HTMLElement | null>>([]);
  const placedMirrored = useRef(mirrored);

  useLayoutEffect(() => {
    const layer = layerRef.current;
    if (layer === null) return;
    // The zero line moves when the chart turns mirrored or back; the dots go with the bars.
    const moved = placedMirrored.current !== mirrored;
    placedMirrored.current = mirrored;
    const from = moved && !motionOff() ? dots.current.map((dot) => (dot ? dot.getBoundingClientRect().top + dot.getBoundingClientRect().height / 2 : null)) : null;
    const position = () => {
      const chipHeight = chips.current[0]?.offsetHeight ?? 0;
      const layout = layoutChips(placed.map(({ index }, slot) => ({ index, width: chips.current[slot]?.offsetWidth ?? 0 })), dayCount, layer.clientWidth);
      const rowTop = (row: number) => LINE_LENGTH + row * (chipHeight + ROW_GAP);
      const box = plot.current?.getBoundingClientRect();
      // How far above the strip the zero line is; the lines run up to it over the dates.
      const zero = box === undefined ? 0 : box.top + (zeroLine(mirrored) / 100) * box.height - layer.getBoundingClientRect().top;
      layer.style.setProperty("--au-note-zero", `${zero}px`);
      layout.forEach(({ left, row, x }, slot) => {
        layer.style.setProperty(`--au-note-${slot}-left`, `${left}px`);
        layer.style.setProperty(`--au-note-${slot}-top`, `${rowTop(row)}px`);
        layer.style.setProperty(`--au-note-${slot}-x`, `${x}px`);
      });
      const rows = Math.max(0, ...layout.map(({ row }) => row + 1));
      layer.style.height = `${rows === 0 ? 0 : rowTop(rows) - ROW_GAP}px`;
    };
    position();
    if (from !== null) {
      placed.forEach(({ index }, slot) => {
        const dot = dots.current[slot];
        const line = lines.current[slot];
        const fromY = from[slot];
        if (dot && line && fromY != null) followZero(dot, line, fromY, index, dayCount);
      });
    }
    if (typeof ResizeObserver === "undefined") return;
    const watch = new ResizeObserver(position);
    watch.observe(layer);
    return () => watch.disconnect();
  }, [placed, dayCount, plot, mirrored]);

  return (
    <div ref={layerRef} className="usage__notes">
      {/* The lines first, so a later row's line never crosses an earlier row's chip. */}
      {placed.map((p, slot) => (
        <div key={`line:${noteKey(p)}`} aria-hidden="true">
          <i ref={(el) => void (lines.current[slot] = el)} className="usage__note-line" style={{ left: `var(--au-note-${slot}-x)`, height: `calc(var(--au-note-${slot}-top) - var(--au-note-zero))` }} />
          <i ref={(el) => void (dots.current[slot] = el)} className="usage__note-dot" style={{ left: `var(--au-note-${slot}-x)` }} />
        </div>
      ))}
      {placed.map((p, slot) => (
        <p key={noteKey(p)} ref={(el) => void (chips.current[slot] = el)} className="usage__note" style={{ left: `var(--au-note-${slot}-left)`, top: `var(--au-note-${slot}-top)` }}>
          <span className="usage__sr">{dayText(p.note.date)}: </span>
          {p.note.label}
          {p.note.logo === "t3" ? (
            <span className="usage__t3-badge" aria-label="T3">
              T3
            </span>
          ) : null}
        </p>
      ))}
    </div>
  );
}
