// The table: every row the filters leave, though only those on screen are drawn, each the same height, and fetched a
// page at a time as they scroll into view (the server sorts and pages them; a page after one already here asks for
// the rows after its last, which the Messages tab finds at once however deep). The header stays at the top; on a phone
// the first column stays at the left as the rest scroll sideways under it. A person's name, or a link (a message's
// chat), in a row narrows the view to it. A cell of a column its table's owner lets be edited is edited in place with a
// click on a desk (CellEdit.tsx), where its row lets it (each page's locks, asked with it); anywhere else, a click (or
// Enter on the row) opens the row in the drawer (RowDrawer.tsx), which edits every field (a note too) and keeps the
// row's record. A value the captain corrected is marked "edited" here too.
//
// The keyboard: the rows are one Tab stop (the seam's GridRows: a `grid` whose rows take the focus), ↑↓ along them,
// Home and End to the first and last of the whole table, Page Up and Page Down by a screenful, Enter opening the row's
// drawer, which gives the focus back to the row as it closes. A row not drawn is scrolled into sight first (never
// under the header) and focused once drawn; the row the focus is on stays drawn however far the table scrolls, so the
// focus never falls to nothing. Cells and the chips in them are a pointer's shortcuts, out of the Tab order: every
// field is in the drawer, and narrowing is in the filter bar. A cell's editor, closed, gives the focus to its row.

import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import { fetchLocks, fetchRows } from "./api.ts";
import { CellEditor, cellEditing, editingAfter } from "./CellEdit.tsx";
import type { EditField, EditValue } from "./editWire.ts";
import { countText, dateText, lengthText, timeText } from "./format.ts";
import { Icon } from "./console/icons.tsx";
import { GridRow, GridRows, useGridRows } from "./ui/grid.tsx";
import { pointerTitle } from "./ui/pointerTitle.ts";
import type { Cell, ColumnSpec, Filters, KindSpec, LinkCell, PageCell, PeopleCell, Row, SortDirection } from "./wire.ts";
import "./tableImage.css";
import "./tablePage.css";
import { Button } from "./ui/button.tsx";

/** Every row's height, in pixels (viewer.css draws them so), the header's too. */
export const ROW = 34;
const PAGE = 100;
/** Rows drawn beyond the screen's edge either way, so a quick scroll does not show blanks. */
const OVERSCAN = 12;

/**
 * The rows drawn, in order: those from `first` up to `last` (the screen and a little either way), and `kept` (the row
 * the focus is on) wherever it is, among `total`.
 */
export function drawnRows(first: number, last: number, kept: number | null, total: number): number[] {
  const rows: number[] = [];
  for (let i = first; i < Math.min(last, total); i++) rows.push(i);
  if (kept === null || kept >= total || (kept >= first && kept < last)) return rows;
  return kept < first ? [kept, ...rows] : [...rows, kept];
}

/**
 * Where a table scrolled `top` down a view `height` tall must scroll so row `row` shows whole and clear of the sticky
 * header (one row tall, over the rows' first ROW pixels of the view).
 */
export function scrollToRow(row: number, top: number, height: number): number {
  if (row * ROW < top) return row * ROW;
  const bottom = ROW + (row + 1) * ROW;
  return bottom > top + height ? bottom - height : top;
}

/** Whether chips are drawn in the table's rows, which are one Tab stop: a chip is a pointer's shortcut there (CellView). */
const InRows = createContext(false);

interface Props {
  spec: KindSpec;
  filters: Filters;
  sort: string;
  direction: SortDirection;
  onSort: (sort: string, direction: SortDirection) => void;
  /** Narrow the view to the rows whose `filter` is `value`: a person, or a link's. */
  onNarrow: (filter: string, value: string) => void;
  /** The row open in the drawer, drawn picked out. */
  open: string | null;
  /** Open a row in the drawer. */
  onOpen: (id: string) => void;
  /** Escape with the focus on the table (not in a cell's editor or a list, which take their own): the page closes what is open beside it. */
  onEscape?: () => void;
  /** How many rows the filters leave, once known. */
  onTotal: (total: number | null) => void;
  onError: (error: Error | null) => void;
  /** Bumped after an edit: the rows on screen are read again where they are, the scroll kept. */
  version?: number;
  /** Saves row `id`'s `field` edited in its cell (resolves once saved, rejects with why not); none where the grid is only read (a phone, a table with nothing to edit). */
  onEdit?: (id: string, field: EditField, value: EditValue) => Promise<void>;
}

interface Loaded {
  /** What the rows are of: the tab, its filters and order. */
  key: string;
  total: number | null;
  rows: Map<number, Row>;
  people: Record<number, string>;
  /** Where each page that follows a page here begins (RowsAnswer.next), by the page's number. */
  starts: Map<number, string>;
  /** Which fields each row keeps as they are (LocksAnswer), by its id, for a table edited in place: a row not here is only read. */
  locks: Map<string, Record<string, string>>;
}

const empty = (key: string): Loaded => ({ key, total: null, rows: new Map(), people: {}, starts: new Map(), locks: new Map() });

export function VirtualTable({ spec, filters, sort, direction, onSort, onNarrow, open, onOpen, onEscape, onTotal, onError, version = 0, onEdit }: Props) {
  const scroller = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({ top: 0, height: 600 });
  const key = JSON.stringify([spec.kind, filters, sort, direction]);
  const [loaded, setLoaded] = useState<Loaded>(() => empty(key));
  const asked = useRef(new Set<string>());
  /** The cell open in its editor: its row and column. */
  const [editing, setEditing] = useState<{ id: string; key: string } | null>(null);
  const inPlace = onEdit !== undefined && (spec.edits ?? []).some((field) => field.input !== "note");
  const grid = useGridRows();
  /** The row the focus is on (or was last, which Tab comes back to): kept drawn wherever the table scrolls. */
  const [kept, setKept] = useState<number | null>(null);
  /** The order a header's press just asked for, said aloud: a button's name changing as it is pressed is not read out. */
  const [sorted, setSorted] = useState("");
  const sortBy = (column: ColumnSpec, next: SortDirection) => {
    setSorted(`Sorted by ${column.label}, ${ORDER[next]}`);
    onSort(column.key, next);
  };
  /** A cell's editor just closed in this row, of these rows: the focus goes back to the row, unless it went somewhere else, or the rows or the cell open changed. */
  const refocus = useRef<{ at: number; id: string; key: string } | null>(null);
  useEffect(() => {
    const closed = refocus.current;
    refocus.current = null;
    if (closed === null || editing !== null || closed.key !== key || current?.rows.get(closed.at)?.id !== closed.id) return;
    if (document.activeElement === null || document.activeElement === document.body) grid.focus(closed.at);
  });

  // New filters or a new order: the rows start again, from the top.
  useLayoutEffect(() => {
    scroller.current?.scrollTo({ top: 0 });
    setView((v) => ({ ...v, top: 0 }));
    asked.current = new Set();
    refocus.current = null;
    setEditing(null);
    setLoaded(empty(key));
  }, [key]);

  useLayoutEffect(() => {
    const element = scroller.current;
    if (!element) return;
    const observer = new ResizeObserver(() => setView({ top: element.scrollTop, height: element.clientHeight }));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const current = loaded.key === key ? loaded : null;
  const total = current?.total ?? null;
  const first = Math.max(0, Math.floor(view.top / ROW) - OVERSCAN);
  const last = Math.min(total ?? PAGE, Math.ceil((view.top + view.height) / ROW) + OVERSCAN);

  const load = useCallback(
    (page: number, after: string | null) => {
      const id = `${key}#${version}#${inPlace}#${page}`;
      if (asked.current.has(id)) return;
      asked.current.add(id);
      fetchRows(spec.kind, filters, { offset: page * PAGE, limit: PAGE, sort, direction, after })
        .then((answer) => {
          onError(null);
          setLoaded((was) => {
            if (was.key !== key) return was;
            const rows = new Map(was.rows);
            answer.rows.forEach((row, i) => rows.set(answer.offset + i, row));
            const starts = new Map(was.starts);
            if (answer.next !== null) starts.set(page + 1, answer.next);
            return { ...was, total: answer.total, rows, people: { ...was.people, ...answer.people }, starts };
          });
          // Which of the page's cells its rows keep as they are, in one ask; a page whose locks cannot be read stays only read.
          if (inPlace && answer.rows.length > 0) {
            fetchLocks(spec.kind, answer.rows.map((row) => row.id)).then(
              (said) =>
                setLoaded((was) => {
                  if (was.key !== key) return was;
                  const locks = new Map(was.locks);
                  for (const row of answer.rows) {
                    if (said.rows[row.id]) locks.set(row.id, said.rows[row.id]!);
                    else locks.delete(row.id);
                  }
                  return { ...was, locks };
                }),
              () => undefined,
            );
          }
        })
        .catch((error: Error) => {
          asked.current.delete(id);
          onError(error);
        });
    },
    // The key holds the tab, the filters and the order; the version, the edits made since.
    [key, version, inPlace],
  );

  // Each page on screen, from where the page before it ended when that is known; scrolled down a page at a time, it is.
  const starts = current?.starts;
  useEffect(() => {
    for (let page = Math.floor(first / PAGE); page <= Math.floor(Math.max(first, last - 1) / PAGE); page++) load(page, starts?.get(page) ?? null);
  }, [first, last, load, starts]);

  useEffect(() => onTotal(total), [total, onTotal]);

  const indices = total === null ? [] : drawnRows(first, last, kept, total);
  const width = spec.columns.reduce((sum, column) => sum + column.width, 0);
  /** Brings row `row` into sight, clear of the header, so it is drawn (the grid focuses it once it is). */
  const reveal = (row: number) => {
    const element = scroller.current;
    if (!element) return;
    const height = element.clientHeight || view.height;
    const top = scrollToRow(row, element.scrollTop, height);
    if (top === element.scrollTop) return;
    element.scrollTop = top;
    setView({ top, height });
  };

  return (
    <div
      className="table"
      ref={scroller}
      onScroll={(event) => setView({ top: event.currentTarget.scrollTop, height: event.currentTarget.clientHeight })}
      onKeyDown={(event) => event.key === "Escape" && !event.defaultPrevented && !(event.target as HTMLElement).closest?.(".table__cell-editor, [popover]") && onEscape?.()}
    >
      <p className="console__sr" role="status">
        {sorted}
      </p>
      <GridRows
        style={{ width }}
        aria-label={spec.label}
        count={total ?? 0}
        // Tab lands on the first row whole in sight, until a row has had the focus.
        entry={Math.max(0, Math.min((total ?? 1) - 1, Math.ceil(view.top / ROW)))}
        page={Math.max(1, Math.floor((view.height - ROW) / ROW))}
        of={key}
        reveal={reveal}
        onRow={setKept}
        handle={grid}
      >
        <colgroup>
          {spec.columns.map((column) => (
            <col key={column.key} style={{ width: column.width }} />
          ))}
        </colgroup>
        <thead>
          <tr aria-rowindex={1}>
            {spec.columns.map((column) => (
              <HeaderCell key={column.key} column={column} sort={sort} direction={direction} onSort={sortBy} />
            ))}
          </tr>
        </thead>
        <tbody>
          <InRows.Provider value={true}>
          {/* One flat list, each row keyed by its place: the row kept drawn stays the same element wherever it falls. */}
          {indices.flatMap((i, at) => {
            const row = current?.rows.get(i);
            const className = [i % 2 === 1 ? "table__odd" : "", row ? "table__row" : "", row && row.id === open ? "table__open" : ""].filter(Boolean).join(" ");
            // The rows not drawn before this one (from the last drawn, or the top) take their room.
            const gap = i - (at === 0 ? 0 : indices[at - 1] + 1);
            return [
              ...(gap > 0 ? [<Spacer key={`gap-${i}`} height={gap * ROW} columns={spec.columns.length} />] : []),
              <GridRow
                key={i}
                row={i}
                item={row?.id}
                className={className || undefined}
                aria-selected={row ? row.id === open : undefined}
                onClick={row ? () => onOpen(row.id) : undefined}
                onKeyDown={row ? (event) => event.key === "Enter" && event.target === event.currentTarget && onOpen(row.id) : undefined}
              >
                {spec.columns.map((column) => {
                  const cell = row && inPlace ? cellEditing(spec, column.key, current!.locks.get(row.id)) : null;
                  const field = row && cell && "field" in cell ? cell.field : null;
                  const open = field !== null && editing?.id === row!.id && editing.key === column.key;
                  const edit = field ? () => setEditing({ id: row!.id, key: column.key }) : undefined;
                  const className = [
                    column.numeric ? "table__numeric" : "",
                    row?.edited?.includes(column.key) ? "table__edited" : "",
                    edit ? "table__editable" : "",
                    open ? "table__editing" : "",
                  ].filter(Boolean).join(" ");
                  // A press edits a cell (a pointer's shortcut: the keyboard's way is the drawer); a locked one's title
                  // says why to a pointer, and the drawer lists the field. A pointer's alone: a screen reader reads the
                  // row's values, not every cell's hint before them (pointerTitle).
                  return (
                    <td
                      key={column.key}
                      className={className || undefined}
                      {...pointerTitle(cell && "locked" in cell ? `Not editable: ${cell.locked}` : edit ? `Edit ${column.label.toLowerCase()}` : undefined)}
                      onClick={edit && !open ? (event) => (event.stopPropagation(), edit()) : undefined}
                    >
                      {row ? <CellView column={column} cell={row.cells[column.key] ?? null} people={current!.people} onNarrow={onNarrow} /> : <span className="table__dim">…</span>}
                      {row?.edited?.includes(column.key) && <span className="edit__dot" role="img" aria-label="edited" title="Edited by you: open the row to see what its source said" />}
                      {edit && !open && <span className="table__pen" aria-hidden="true">✎</span>}
                      {open && (
                        <CellEditor
                          kind={spec.kind}
                          rowId={row!.id}
                          field={field}
                          onSave={(value) => onEdit!(row!.id, field, value)}
                          onDone={() => {
                            refocus.current = { at: i, id: row!.id, key };
                            setEditing((now) => editingAfter(now, { id: row!.id, key: column.key }));
                          }}
                        />
                      )}
                    </td>
                  );
                })}
              </GridRow>,
            ];
          })}
          </InRows.Provider>
          {total !== null && total > (indices.at(-1) ?? -1) + 1 && <Spacer height={(total - (indices.at(-1) ?? -1) - 1) * ROW} columns={spec.columns.length} />}
          {total === 0 && (
            <tr>
              <td className="table__empty" colSpan={spec.columns.length}>
                No {spec.noun[1]} here
              </td>
            </tr>
          )}
        </tbody>
      </GridRows>
    </div>
  );
}

/** The room the rows not drawn take, above or below those that are, so the scrollbar is the whole table's. */
function Spacer({ height, columns }: { height: number; columns: number }) {
  return (
    <tr className="table__spacer" aria-hidden="true">
      <td colSpan={columns} style={{ height }} />
    </tr>
  );
}

/** A sort direction in words, as a header's aria-sort says it. */
const ORDER: Record<SortDirection, "ascending" | "descending"> = { asc: "ascending", desc: "descending" };

function HeaderCell({ column, sort, direction, onSort }: { column: ColumnSpec; sort: string; direction: SortDirection; onSort: (column: ColumnSpec, direction: SortDirection) => void }) {
  const sorted = column.key === sort;
  const className = column.numeric ? "table__numeric" : undefined;
  if (!column.sortable) return <th className={className}>{column.label}</th>;
  return (
    <th className={className} aria-sort={sorted ? ORDER[direction] : undefined}>
      <Button touch="rare" onPress={() => onSort(column, sorted && direction === "desc" ? "asc" : "desc")}>
        {column.label}
        {/* The order is the header's aria-sort, and its button's name too, as VoiceOver says the button alone ("When,
            sorted descending, button"); the arrow is for the eye. */}
        {sorted && (
          <>
            <span className="console__sr">, sorted {ORDER[direction]}</span>
            <span className="table__arrow" aria-hidden="true">
              {direction === "asc" ? "↑" : "↓"}
            </span>
          </>
        )}
      </Button>
    </th>
  );
}

/**
 * Where a person's chip goes instead of narrowing (onNarrow("person", id)): their own place, said in its title. Their
 * module's page half says it (sdk/viewer.ts's `person`: friend map's, their panel in Friend Map), and the Events
 * calendar, which narrows to nobody, asks it of the module whose people a card names.
 */
export interface PersonLink {
  open: (id: number) => void;
  title: (name: string) => string;
}

/**
 * A cell, as a column of its kind is written (the drawer writes its fields so too). A time is its date and time, or
 * words for one with no time of day (a hangout's date alone). A name or a link narrows the view to it, and the click
 * goes no further, so the row does not open. `person`: where a person's chip goes instead of narrowing; null where
 * nothing narrows and no module says where its people lead (the Events calendar's card of such a module's), their
 * names then plain words.
 */
export function CellView({ column, cell, people, onNarrow, person }: { column: Pick<ColumnSpec, "kind" | "label">; cell: Cell; people: Record<number, string>; onNarrow: Props["onNarrow"]; person?: PersonLink | null }) {
  // In the table's rows (one Tab stop), a chip is a pointer's shortcut, out of the Tab order; in the drawer it is a stop of its own.
  const tabIndex = useContext(InRows) ? -1 : undefined;
  if (cell === null || cell === "" || (column.kind === "count" && cell === 0)) return <span className="table__dim">—</span>;
  switch (column.kind) {
    case "time":
      if (typeof cell === "string") return <>{cell}</>;
      return (
        <>
          {dateText(Number(cell))} <span className="table__dim table__time">{timeText(Number(cell))}</span>
        </>
      );
    case "duration":
      return <>{lengthText(Number(cell))}</>;
    case "count":
      return <>{countText(Number(cell))}</>;
    case "image":
      // The archive's own copy of a poster or a cover (its module's route): small in a row, larger in a drawer (viewer.css).
      return <img className="table__image" src={String(cell)} alt="" loading="lazy" decoding="async" />;
    case "link": {
      const link = cell as LinkCell;
      return (
        <Button className="chip chip--link" touch="rare" tabIndex={tabIndex} title={`Only ${link.label}`} onPress={(event) => (event.stopPropagation(), onNarrow(link.filter, link.value))}>
          <span className="chip__name">{link.label}</span>
        </Button>
      );
    }
    case "page": {
      const page = cell as PageCell;
      if (!/^https?:\/\//.test(page.url)) return <>{page.label}</>;
      // A page outside the archive: the browser's own (a home-screen app hands it to Safari), with no referrer.
      return (
        <a className="table__page" data-touch="common" href={page.url} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer" tabIndex={tabIndex} onClick={(event) => event.stopPropagation()}>
          {page.label}
          <Icon name="out" />
        </a>
      );
    }
    case "people": {
      if (typeof cell === "string") return <>{cell}</>;
      const { ids, others } = cell as PeopleCell;
      if (person === null) return <>{[...ids.map((id) => people[id] ?? `Person ${id}`), ...(others > 0 ? [`+${others} more`] : [])].join(", ")}</>;
      return (
        <>
          {ids.map((id) => (
            <Button
              key={id}
              className="chip chip--person"
              touch="rare"
              tabIndex={tabIndex}
              title={person ? person.title(people[id] ?? `Person ${id}`) : `Only ${people[id] ?? "them"}`}
              onPress={(event) => (event.stopPropagation(), person ? person.open(id) : onNarrow("person", String(id)))}
            >
              {people[id] ?? `Person ${id}`}
            </Button>
          ))}
          {others > 0 && <span className="table__dim">+{others} more</span>}
        </>
      );
    }
    default:
      return <>{String(cell)}</>;
  }
}
