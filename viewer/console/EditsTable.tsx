// Events' Tables' Edits (EventsSection.tsx lists it first among the archive's own): the one record of every edit made to
// every table (server/edits/: in a cell, in a drawer opened from a table or the Calendar, or on the CLI), the newest
// first, as the record says each: when, the table, the field, what it was and became (a note's words never), where from,
// and whether it stands. Each that stands has its Undo (at a desk: a phone only reads), through the owner that made it, as the drawer's does, but
// one its owner can never put back (a row erased for good) says why instead; one undone says by what, Friend Map's Changes among them (an owner with a change log of its own is read from it, so the two never
// disagree). Narrowed to one table (the seam's pick list), and paged by "Show older"; each opens its row, in its table,
// its drawer open, but one of a row erased for good, which is no more, names its table alone. The focus is never left on nothing: an Undo done, its button gone, gives it to its edit's link (or
// the edit's row); "Show older" gives it to the first of the older edits.

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { fetchRecord, postUndo } from "../api.ts";
import { useEditInPlace } from "../CellEdit.tsx";
import { editChangeText, type EditRecord } from "../editWire.ts";
import { dateText, timeText } from "../format.ts";
import { PickList } from "../ui/pick.tsx";
import type { KindSpec } from "../wire.ts";
import { Button } from "../ui/button.tsx";

/** The query's name for Edits in Tables (`?table=edits`), beside the tables' kinds, which never take it. */
export const EDITS_TABLE = "edits";

/** The query's key narrowing Edits to one table's (`&of=calls`). */
export const EDITS_OF = "of";

/** How many edits a page of Edits shows. */
const PAGE = 100;

/** Where an edit was made, in words: in the archive's pages, or on the CLI and by whom. */
export function fromText(edit: Pick<EditRecord, "surface" | "who">): string {
  return edit.surface === "cli" ? `CLI${edit.who ? ` · ${edit.who}` : ""}` : "Here";
}

interface Props {
  kinds: readonly KindSpec[];
  /** The table narrowed to, by kind; null for every table's. */
  of: string | null;
  /** Narrows to table `kind` (null: every table's), as a new address. */
  onOf: (kind: string | null) => void;
  /** Opens row `rowId` of table `spec` in its table, its drawer open. */
  onRow: (spec: KindSpec, rowId: string) => void;
  /** What sits above it: the trail back to the list, given how many are shown. */
  head: (count: string) => ReactNode;
}

export function EditsTable({ kinds, of, onOf, onRow, head }: Props) {
  const [edits, setEdits] = useState<EditRecord[] | null>(null);
  const [more, setMore] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  /** What the last Undo did, or why it did not. */
  const [said, setSaid] = useState<{ text: string; failed?: boolean } | null>(null);
  const editable = kinds.filter((spec) => (spec.edits?.length ?? 0) > 0);
  /** A desk's screen: each edit that stands has its Undo. A phone's only reads. */
  const desk = useEditInPlace();

  /** The table narrowed to now, so an answer asked for another is dropped. */
  const showing = useRef(of);
  showing.current = of;

  /** The newest `count` edits again, a page at a time (after an Undo too, as it changes what stands, keeping the older pages shown). */
  const load = useCallback(
    async (count: number, signal?: AbortSignal) => {
      const asked = of;
      try {
        const got: EditRecord[] = [];
        let page: EditRecord[];
        do {
          page = (await fetchRecord({ kind: asked ?? undefined, limit: PAGE, before: got.at(-1)?.id }, signal)).edits;
          got.push(...page);
        } while (page.length === PAGE && got.length < count);
        if (showing.current !== asked) return;
        setEdits(got);
        setMore(page.length === PAGE);
        setFailed(null);
      } catch (error) {
        if (!signal?.aborted && showing.current === asked) setFailed((error as Error).message);
      }
    },
    [of],
  );
  useEffect(() => {
    const abort = new AbortController();
    setEdits(null);
    void load(PAGE, abort.signal);
    return () => abort.abort();
  }, [load]);

  /** Where the focus goes once the edits are drawn again: an edit's row, by what was pressed (its Undo, or Show older). */
  const refocus = useRef<{ edit: number; from: HTMLElement | null } | null>(null);
  const table = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const wanted = refocus.current;
    if (wanted === null) return;
    const row = table.current?.querySelector<HTMLElement>(`tr[data-edit="${wanted.edit}"]`);
    if (!row) return;
    refocus.current = null;
    const active = document.activeElement;
    // Only while the focus is still on what was pressed, or on nothing (it was taken off the page).
    if (active !== null && active !== document.body && active !== wanted.from) return;
    (row.querySelector<HTMLElement>(".chip--link") ?? row).focus();
  }, [edits]);

  const older = (event: { currentTarget: HTMLElement }) => {
    const last = edits?.at(-1);
    if (!last) return;
    const asked = of;
    const from = event.currentTarget;
    fetchRecord({ kind: asked ?? undefined, limit: PAGE, before: last.id }).then(
      (answer) => {
        if (showing.current !== asked) return;
        // The first of the older edits takes the focus: where reading goes on.
        if (answer.edits.length > 0) refocus.current = { edit: answer.edits[0].id, from };
        setEdits((was) => [...(was ?? []), ...answer.edits]);
        setMore(answer.edits.length === PAGE);
      },
      (error: Error) => showing.current === asked && setFailed(error.message),
    );
  };
  const undo = (edit: EditRecord, from: HTMLElement) =>
    postUndo(edit.id).then(
      (done) => {
        setSaid({ text: `Undid #${edit.id}${done.edit !== null ? ` as #${done.edit}` : ""}: ${edit.label}` });
        // Its Undo gives way to "Undone": the focus goes to the edit's link, in the same row.
        refocus.current = { edit: edit.id, from };
        return load((edits?.length ?? 0) + 1);
      },
      (error: Error) => setSaid({ text: `#${edit.id} not undone: ${error.message}`, failed: true }),
    );

  const label = (kind: string) => kinds.find((spec) => spec.kind === kind)?.label ?? kind;
  const count = edits === null ? "" : `${edits.length}${more ? "+" : ""} ${edits.length === 1 ? "edit" : "edits"}`;
  return (
    <div className="rows edits console__column">
      {head(count)}
      <div className="edits__bar">
        {/* The words beside it are its label, and its name ("Every table, Table"), as the eye reads them. */}
        <div className="edits__of">
          <span aria-hidden="true">Table</span>
          <PickList
            label="Table"
            hideLabel
            summary={of ? label(of) : "Every table"}
            options={editable.map((spec) => ({ value: spec.kind, label: spec.label }))}
            any="Every table"
            multiple={false}
            again="keeps"
            chosen={of ? [of] : []}
            onChoose={([kind]) => onOf(kind ?? null)}
          />
        </div>
        {said && (
          <p className={`drawer__saved edits__said${said.failed ? " drawer__saved--failed" : ""}`} role="status">
            {said.failed ? said.text : <>✓ {said.text}</>}
          </p>
        )}
      </div>
      {failed && (
        <p className="viewer__error" role="alert">
          {failed}
        </p>
      )}
      <div className="table edits__table" ref={table}>
        <table>
          <thead>
            <tr>
              <th className="edits__when">When</th>
              <th className="edits__of-table">Table</th>
              <th className="edits__change">Change</th>
              <th className="edits__from">From</th>
              <th className="table__numeric edits__number">#</th>
              <th className="edits__state">
                <span className="console__sr">Undo</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {edits === null && !failed && (
              <tr>
                <td className="table__empty" colSpan={6}>
                  Loading…
                </td>
              </tr>
            )}
            {edits?.length === 0 && (
              <tr>
                <td className="table__empty" colSpan={6}>
                  No edits {of ? `to the ${label(of)} table` : "to any table"} yet
                </td>
              </tr>
            )}
            {edits?.map((edit, i) => {
              const spec = kinds.find((k) => k.kind === edit.kind);
              return (
                // Focusable from code alone: where the focus goes when its edit has no link.
                <tr key={edit.id} className={i % 2 === 1 ? "table__odd" : undefined} data-edit={edit.id} tabIndex={-1}>
                  <td className="edits__when">
                    {dateText(edit.at)} <span className="table__dim table__time">{timeText(edit.at)}</span>
                  </td>
                  <td>
                    {spec && edit.rowId !== null && !edit.erased ? (
                      <Button className="chip chip--link" touch="rare" title={`Open this ${spec.noun[0]} in the ${spec.label} table`} onPress={() => onRow(spec, edit.rowId!)}>
                        <span className="chip__name">{spec.label}</span>
                      </Button>
                    ) : (
                      label(edit.kind)
                    )}
                  </td>
                  <td className={`edits__change${edit.undone !== null ? " edits__change--undone" : ""}`} title={editChangeText(edit)}>
                    {editChangeText(edit)}
                  </td>
                  <td className="table__dim">{fromText(edit)}</td>
                  <td className="table__numeric table__dim">{edit.id}</td>
                  <td className="edits__state">
                    {edit.final !== null ? (
                      <span className="table__dim" title={`No undo: ${edit.final}`}>
                        {edit.final}
                      </span>
                    ) : edit.undone !== null ? (
                      <span className="table__dim" title={`Undone ${edit.undone}`}>
                        Undone {edit.undone.replace(/ \(its #\d+\)$/, "")}
                      </span>
                    ) : (
                      desk && (
                        <Button className="drawer__undo" onPress={(event) => void undo(edit, event.currentTarget)}>
                          Undo
                        </Button>
                      )
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {more && (
          <Button className="edits__older" onPress={older}>
            Show older
          </Button>
        )}
      </div>
    </div>
  );
}
