// What the map views' page (Demos.tsx) has beside the views: the side panel beside or over them, the
// "h" key for No name (the name choice itself is in the menu, NamesMenu.tsx), the notice for a change the
// archive refused, and the chip that offers to undo an archive. The page's own keys here ask the seam's pageKey
// first, so a key a control or a layer over the page takes (Escape in a popover, a letter in a list) is never the
// page's too; and a press that takes its own control away hands the focus on (useRefocus), never dropping it.

import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type FocusEvent, type ReactNode } from "react";
import { openerOf, pageKey, useRefocus } from "life-archive/sdk/page.ts";
import { callDuration } from "../calls.ts";
import { groupName } from "../groupName.ts";
import { changeChip, type Chip, type ChipHold, type ChipPerson, type ChipPhase, type ChipSubject } from "../changeChip.ts";
import { type NameChange } from "../nameChips.ts";
import { nameStyleStore, useNames } from "../names.ts";
import { Name } from "../PersonParts.tsx";
import { locale } from "../time.ts";

/** Where the side panel is: closed (null), at the People list (person null), or at one person. */
export type PanelAt = { person: number | null } | null;

/** The side panel's element (PeoplePanel.tsx's `aside`), docked or floating: what the focus is "in the panel" by. */
const PANEL = ".side-panel";

/** The element with the focus now, unless that is no element (the page's body). */
const focusedNow = (): HTMLElement | null => {
  const active = document.activeElement;
  return active instanceof HTMLElement && active !== document.body ? active : null;
};

/** Whether `element` can take the focus back: still on the page, not disabled, and drawn. */
const canHold = (element: Element | null): element is HTMLElement =>
  element instanceof HTMLElement && element.isConnected && !element.matches(":disabled")
  && (typeof element.checkVisibility !== "function" || element.checkVisibility());

/**
 * The page's main region, where the focus goes back to when what it came from is gone: the page's `main` (it takes
 * the focus by `tabIndex={-1}`), or nothing when the page has none.
 */
const mainRegion = (): HTMLElement | null => document.querySelector<HTMLElement>("main, [role=main]");

/**
 * The side panel's state: where it is (PanelAt, or what a page's own panel holds), or null when closed. A
 * docked panel is kept as last opened (`shown`) while the dock slides away after closing; call `closed` when the
 * dock's slide ends.
 *
 * Opening it (`setPanel` with a place, while it is closed) never moves the focus: a click on the map, a pick in Find,
 * it stays where it was, and the panel is a region to Tab into. What had the focus then is remembered as what opened
 * it, or, for a control in a popover (Add an aspiring friend, in the view switcher's menu, which closes as it opens
 * the panel), the popover's button, which is still there once the popover has gone (openerOf). `close` is the panel's own way out, its ✕ and Escape: when the focus is in the panel or on nothing, it goes
 * back to what opened it if that is still there (else the page's main region). `setPanel(null)` closes it from
 * elsewhere (a press on the map's empty space), handing the focus back only when it was in the panel.
 *
 * Escape (the page's: pageKey, so never one a field, a list or a layer over the page took) closes `over`
 * (something floating over the page, nearer the eye) if it is open, else the panel.
 */
export function useSidePanel<At extends object = NonNullable<PanelAt>>(docked: boolean, over: { open: boolean; close: () => void } = { open: false, close: () => {} }) {
  const [panel, setPlace] = useState<At | null>(null);
  const [leaving, setLeaving] = useState<At | null>(panel);
  useEffect(() => {
    if (panel || !docked) setLeaving(panel);
  }, [panel, docked]);

  const refocus = useRefocus();
  // Whether the panel is open as last set (read in the callbacks, which are the same for the hook's life), and what
  // had the focus when it opened.
  const open = useRef(false);
  const opener = useRef<HTMLElement | null>(null);
  const back = useCallback(() => {
    const from = opener.current;
    return canHold(from) && !from.closest(PANEL) ? from : mainRegion();
  }, []);
  const setPanel = useCallback((at: At | null) => {
    if (at !== null && !open.current) opener.current = openerOf(focusedNow());
    if (at === null && open.current && focusedNow()?.closest(PANEL)) refocus.move(back);
    open.current = at !== null;
    setPlace(at);
  }, [refocus, back]);
  const close = useCallback(() => {
    if (!open.current) return;
    const from = focusedNow();
    if (from === null || from.closest(PANEL)) refocus.move(back, from);
    open.current = false;
    setPlace(null);
  }, [refocus, back]);

  useEffect(() => {
    if (!panel && !over.open) return;
    const onKey = (event: KeyboardEvent) => {
      if (pageKey(event) !== "Escape") return;
      if (over.open) over.close();
      else close();
      event.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // over.close is the page's own setter, in effect the same every render.
  }, [panel, over.open, close]);

  return {
    panel,
    setPanel,
    close,
    shown: panel ?? (docked ? leaving : null),
    closed: () => {
      if (!panel) setLeaving(null);
    },
  };
}

/** The docked panel's column: slides in while `open`, and says when it has slid away. */
export function Dock({ open, onClosed, children }: { open: boolean; onClosed: () => void; children: ReactNode }) {
  return (
    <div
      className="demos__dock"
      onTransitionEnd={(event) => {
        if (event.target === event.currentTarget && !open) onClosed();
      }}
    >
      {children}
    </div>
  );
}

/** "h" switches No name on, or back to the choice before, while `enabled`, when the key is the page's (pageKey). */
export function useHideNamesKey(enabled: boolean): void {
  useEffect(() => {
    if (!enabled) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.repeat || pageKey(event) !== "h") return;
      nameStyleStore.toggleHidden();
      event.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [enabled]);
}

/**
 * Where the focus came into an element from, remembered as it comes in from another element outside it (a focus that
 * comes from nothing, as when it is handed on inside, leaves that as it was), so it can go back there once what took
 * it is gone: that element if it is still there, else the page's main region.
 */
function useCameFrom() {
  const from = useRef<HTMLElement | null>(null);
  return {
    onFocus: (event: FocusEvent<HTMLElement>) => {
      const before = event.relatedTarget;
      if (before instanceof HTMLElement && !event.currentTarget.contains(before)) from.current = before;
    },
    back: (): HTMLElement | null => (canHold(from.current) ? from.current : mainRegion()),
  };
}

/** A change the archive refused (an empty name, say), shown until dismissed; Dismiss hands the focus back to where it came from. */
export function ErrorNotice() {
  const [error, setError] = useState<string | null>(null);
  const refocus = useRefocus();
  const cameFrom = useCameFrom();
  useEffect(() => {
    const onError = (event: Event) => setError((event as CustomEvent<string>).detail);
    document.addEventListener("friend-map:error", onError);
    return () => document.removeEventListener("friend-map:error", onError);
  }, []);
  if (!error) return null;
  return (
    <div className="app__error" role="alert" onFocus={cameFrom.onFocus}>
      {error}
      <button
        type="button"
        onClick={(event) => {
          refocus.after(cameFrom.back, event.currentTarget);
          setError(null);
        }}
      >
        Dismiss
      </button>
    </div>
  );
}

/** A chip's two buttons, by their class: the focus on one goes to the same one in the chip that takes its place. */
const UNDO = "change-chip__undo";
const DISMISS = "change-chip__dismiss";

/**
 * The chips after changes (changeChip.ts), the newest at the bottom: what each was, with Undo, until it goes by
 * itself or is dismissed. Pointing at one, pressing it or moving into it holds its time; when one goes or comes,
 * the others slide to their new places.
 *
 * The focus is never dropped with a chip. Undo gives way to its chip's ×. When a chip with the focus goes (dismissed,
 * or by itself), the focus goes to the chip that takes its place (the next one down, else the one above), on the
 * same button if it has it, else its ×; and once the last has gone, back to where it came into the stack from.
 */
export function ChangeChip() {
  const chips = useSyncExternalStore(changeChip.subscribe, changeChip.all, changeChip.all);
  const shown = useRef(new Map<number, HTMLElement>());
  const stack = useRef<HTMLDivElement>(null);
  const refocus = useRefocus();
  const cameFrom = useCameFrom();
  /**
   * Where the focus goes from `button` (UNDO or DISMISS) of chip `changeset` once that chip has gone, read then; `order`
   * the chips' changesets while it was there.
   */
  const afterChip = (order: readonly number[], changeset: number, button: string) => () => {
    const at = order.indexOf(changeset);
    const nearest = [...order.slice(at + 1), ...order.slice(0, Math.max(at, 0)).reverse()];
    const next = nearest.map((other) => shown.current.get(other)).find((element) => element?.isConnected);
    if (!next) return cameFrom.back();
    return next.querySelector<HTMLElement>(`.${button}`) ?? next.querySelector<HTMLElement>(`.${DISMISS}`);
  };
  // A chip that went with the focus on one of its buttons (seen as it goes, while still on the page: by itself, or
  // dismissed), and the chips as they were drawn last: the focus goes on to the chip nearest it.
  const left = useRef<{ changeset: number; button: string } | null>(null);
  const order = useRef<readonly number[]>([]);
  useLayoutEffect(() => {
    const gone = left.current;
    left.current = null;
    if (gone && focusedNow() === null) afterChip(order.current, gone.changeset, gone.button)()?.focus();
    order.current = chips.map((chip) => chip.changeset);
  });
  const leaving = (changeset: number) => {
    const focused = document.activeElement;
    if (!shown.current.get(changeset)?.contains(focused)) return;
    left.current = { changeset, button: focused?.classList.contains(UNDO) ? UNDO : DISMISS };
  };
  // How far up from the stack's bottom (where it is anchored, so a resize leaves it alone) each chip was.
  const heights = useRef(new Map<number, number>());
  useLayoutEffect(() => {
    const bottom = stack.current?.getBoundingClientRect().bottom ?? 0;
    const moving = !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const now = new Map<number, number>();
    for (const [changeset, element] of shown.current) {
      const height = bottom - element.getBoundingClientRect().top;
      now.set(changeset, height);
      const was = heights.current.get(changeset);
      if (!moving || !element.animate) continue;
      if (was === undefined) element.animate([{ opacity: 0, transform: "translateY(12px)" }, { opacity: 1, transform: "none" }], { duration: 180, easing: "ease-out" });
      else if (was !== height) element.animate([{ transform: `translateY(${height - was}px)` }, { transform: "none" }], { duration: 200, easing: "ease-out" });
    }
    heights.current = now;
  }, [chips]);
  // A chip drawn again (Undo giving way to its note of how it went) lets go of the focus's hold, since what had the
  // focus in it may be gone with no blur to say so (changeChip.ts's put); a button that kept the keyboard's focus (its ×)
  // holds it again, so the chip never leaves under the person using it.
  useLayoutEffect(() => {
    const focused = focusedNow();
    if (!focused?.matches(":focus-visible")) return;
    for (const [changeset, element] of shown.current) if (element.contains(focused)) changeChip.hold(changeset, "focus", true);
  }, [chips]);
  if (chips.length === 0) return null;
  return (
    <div className="change-chips" ref={stack} onFocus={cameFrom.onFocus}>
      {chips.map((chip) => {
        const hold = (by: ChipHold, holding: boolean) => () => changeChip.hold(chip.changeset, by, holding);
        return (
          <div
            key={chip.changeset}
            className="change-chips__chip"
            ref={(element) => {
              if (element) return void shown.current.set(chip.changeset, element);
              leaving(chip.changeset);
              shown.current.delete(chip.changeset);
            }}
            onPointerEnter={hold("pointer", true)}
            onPointerLeave={hold("pointer", false)}
            onPointerCancel={hold("pointer", false)}
            // Only keyboard focus holds it: a click leaves focus behind after the pointer has gone.
            onFocus={(event) => event.target.matches(":focus-visible") && hold("focus", true)()}
            onBlur={(event) => !event.currentTarget.contains(event.relatedTarget) && hold("focus", false)()}
          >
            <ChangeChipView
              chip={chip}
              onUndo={(undo) => {
                // Undo gives way to a note of how it went: the focus goes to the chip's ×.
                refocus.after(() => shown.current.get(chip.changeset)?.querySelector<HTMLElement>(`.${DISMISS}`), undo);
                void changeChip.undo(chip.changeset);
              }}
              onDismiss={(dismiss) => {
                // Said as well as seen as the chip goes: a press does not focus a button in every browser (Safari).
                refocus.after(afterChip(chips.map((other) => other.changeset), chip.changeset, DISMISS), dismiss);
                changeChip.dismiss(chip.changeset);
              }}
            />
          </div>
        );
      })}
    </div>
  );
}

/** The chip as drawn for `chip`, apart from the store. Each press names the button pressed. */
function ChangeChipView({ chip, onUndo, onDismiss }: { chip: Chip; onUndo: (from: HTMLElement) => void; onDismiss: (from: HTMLElement) => void }) {
  const names = useNames();
  const refused = chip.phase === "refused";
  return (
    <div className={refused ? "change-chip change-chip--refused" : "change-chip"} role="status">
      <span className="change-chip__text">
        {chip.what.kind === "archived" ? <ArchivedText who={chip.what.who} phase={chip.phase} />
          : chip.what.kind === "tags" ? <TagsText tags={chip.what} phase={chip.phase} />
          : chip.what.kind === "added" ? <AddedText who={chip.what.who} phase={chip.phase} />
          : chip.what.kind === "identicon" ? <IdenticonText who={chip.what.who} done={chip.what.done} phase={chip.phase} />
          : chip.what.kind === "names" ? <NamesText who={chip.what.who} change={chip.what.change} phase={chip.phase} />
          : chip.what.kind === "location" ? <LocationText who={chip.what.who} location={chip.what.location} phase={chip.phase} />
          : chip.what.kind === "call-length" ? <CallLengthText call={chip.what} phase={chip.phase} />
          : chip.what.kind === "call-answered" ? <CallAnsweredText call={chip.what} phase={chip.phase} />
          : chip.what.kind === "group-link" ? <GroupLinkText link={chip.what} phase={chip.phase} />
          : <EventText event={chip.what} phase={chip.phase} />}
        {refused && <>: {refusal(chip.reason ?? "", names.hidden)}</>}
      </span>
      {chip.phase === "shown" && <button type="button" className={UNDO} onClick={(event) => onUndo(event.currentTarget)}>Undo</button>}
      <button type="button" className={DISMISS} aria-label="Dismiss" onClick={(event) => onDismiss(event.currentTarget)}>×</button>
    </div>
  );
}

function ArchivedText({ who, phase }: { who: ChipPerson | number; phase: ChipPhase }) {
  const names = useNames();
  // Several people at once ("Archive untouched") are counted, not named.
  const several = typeof who === "number" && who !== 1;
  const shown = typeof who === "number"
    ? <strong>{who.toLocaleString(locale())} {who === 1 ? "person" : "people"}</strong>
    : <strong><Name text={names.label(who).primary} /></strong>;
  if (phase === "shown") return <>Archived {shown}</>;
  if (phase === "undoing") return <>Bringing back {shown}…</>;
  if (phase === "undone") return <>{shown} {several ? "are" : "is"} back</>;
  return <>Can’t undo archiving {shown}</>;
}

function AddedText({ who, phase }: { who: ChipPerson; phase: ChipPhase }) {
  const names = useNames();
  const shown = <strong><Name text={names.label(who).primary} /></strong>;
  if (phase === "shown") return <>Added {shown}</>;
  if (phase === "undoing") return <>Taking away {shown}…</>;
  if (phase === "undone") return <>{shown} is gone again</>;
  return <>Can’t undo adding {shown}</>;
}

function LocationText({ who, location, phase }: { who: ChipPerson; location: string | null; phase: ChipPhase }) {
  const names = useNames();
  const shown = <strong><Name text={names.label(who).primary} /></strong>;
  if (phase === "shown") return location === null ? <>Cleared where {shown} is</> : <>{shown} is in <strong>{location}</strong></>;
  if (phase === "undoing") return <>Undoing…</>;
  if (phase === "undone") return <>Put back where {shown} is</>;
  return <>Can’t undo where {shown} is</>;
}

function GroupLinkText({ link, phase }: { link: Extract<ChipSubject, { kind: "group-link" }>; phase: ChipPhase }) {
  const names = useNames();
  const shown = <strong><Name text={names.label(link.who).primary} /></strong>;
  const group = <strong><Name text={groupName(link.group, names)} /></strong>;
  if (phase === "shown") return link.unlinked ? <>{group} no longer connects {shown}</> : <>{group} connects {shown} again</>;
  if (phase === "undoing") return <>Undoing…</>;
  const what = <>{link.unlinked ? "unlinking" : "linking"} {shown} {link.unlinked ? "from" : "through"} {group}</>;
  return phase === "undone" ? <>Undid {what}</> : <>Can’t undo {what}</>;
}

function NamesText({ who, change, phase }: { who: ChipPerson; change: NameChange; phase: ChipPhase }) {
  const names = useNames();
  const shown = <strong><Name text={names.label(who).primary} /></strong>;
  // A name other than their label, as the name choice shows it (a shape while names are hidden).
  const name = (text: string) => <strong><Name text={names.shown(text)} /></strong>;
  if (phase === "shown") {
    return change.done === "added" ? <>{shown} also goes by {name(change.name)}</>
      : change.done === "removed" ? <>Took the name {name(change.name)} from {shown}</>
      : change.done === "renamed" ? <>Renamed {name(change.from)} to {name(change.to)}</>
      : change.done === "first" ? <>Put {shown} first: their name now</>
      : <>Put {shown}’s names in a new order</>;
  }
  if (phase === "undoing") return <>Undoing…</>;
  if (phase === "undone") return <>Put back {shown}’s names</>;
  return <>Can’t undo the change to {shown}’s names</>;
}

function IdenticonText({ who, done, phase }: { who: ChipPerson; done: "colour" | "picture"; phase: ChipPhase }) {
  const names = useNames();
  const shown = <strong><Name text={names.label(who).primary} /></strong>;
  if (phase === "shown") return done === "colour" ? <>New colour for {shown}</> : <>New icon for {shown}</>;
  if (phase === "undoing") return <>Undoing…</>;
  if (phase === "undone") return <>Put back {shown}’s icon</>;
  return <>Can’t undo {shown}’s new icon</>;
}

function TagsText({ tags, phase }: { tags: Extract<ChipSubject, { kind: "tags" }>; phase: ChipPhase }) {
  const list = (names: readonly string[]) => names.map((name, i) => <Fragment key={name}>{i > 0 && ", "}<strong>{name}</strong></Fragment>);
  const tag = (names: readonly string[]) => (names.length === 1 ? "tag" : "tags");
  const created = tags.created.length > 0 && <>{tag(tags.created)} {list(tags.created)}</>;
  const deleted = tags.deleted.length > 0 && <>{tag(tags.deleted)} {list(tags.deleted)}</>;
  if (phase === "shown") {
    return <>
      {created && <>Created {created}</>}
      {created && deleted && ", "}
      {deleted && <>{created ? "deleted" : "Deleted"} {deleted}{tags.emptied && <>, as nobody has {tags.deleted.length === 1 ? "it" : "them"} now</>}</>}
    </>;
  }
  if (phase === "undoing") return <>Undoing…</>;
  const what = <>{created && <>creating {created}</>}{created && deleted && " and "}{deleted && <>deleting {deleted}</>}</>;
  return phase === "undone" ? <>Undid {what}</> : <>Can’t undo {what}</>;
}

function CallLengthText({ call, phase }: { call: Extract<ChipSubject, { kind: "call-length" }>; phase: ChipPhase }) {
  const what = <>the call on <strong>{call.day}</strong></>;
  const length = call.after.callSeconds === null ? null : <strong>{callDuration(call.after.callSeconds)}</strong>;
  if (phase === "shown") return length === null ? <>Took away the length of {what}</> : <>Set {what} to {length}</>;
  if (phase === "undoing") return <>Undoing…</>;
  return phase === "undone" ? <>Undid the length of {what}</> : <>Can’t undo the length of {what}</>;
}

function CallAnsweredText({ call, phase }: { call: Extract<ChipSubject, { kind: "call-answered" }>; phase: ChipPhase }) {
  const what = <>the call on <strong>{call.day}</strong></>;
  const answer = <strong>{call.answered === null ? "unknown" : call.answered ? "answered" : "missed"}</strong>;
  if (phase === "shown") return call.set ? <>Set {what} to {answer}</> : <>Set {what} back to {answer}, as its source says</>;
  if (phase === "undoing") return <>Undoing…</>;
  return phase === "undone" ? <>Undid whether {what} was answered</> : <>Can’t undo whether {what} was answered</>;
}

function EventText({ event, phase }: { event: Extract<ChipSubject, { kind: "event" }>; phase: ChipPhase }) {
  const { done, what } = event;
  if (phase === "shown") return <>{done === "added" ? "Added a" : done === "changed" ? "Changed the" : done === "converted" ? "Made it a" : "Deleted the"} <strong>{what}</strong></>;
  if (phase === "undoing") return <>Undoing…</>;
  const doing = done === "converted" ? <>making it a <strong>{what}</strong></>
    : <>{done === "added" ? "adding" : done === "changed" ? "changing" : "deleting"} the <strong>{what}</strong></>;
  return phase === "undone" ? <>Undid {doing}</> : <>Can’t undo {doing}</>;
}

/**
 * Why an undo was refused, in the archive's words without its "can't undo #n:" opening; with names hidden, those
 * words (which can name people) are left out.
 */
export function refusal(reason: string, hidden: boolean): string {
  if (hidden) return "it has changed since, or was undone already";
  return reason.replace(/^can't undo #\d+: /, "");
}
