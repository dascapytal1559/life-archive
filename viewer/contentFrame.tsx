// The frame of what is drawn behind a table's row, opened from the row's drawer only when the captain asks for it
// (rowContent.ts says which table's rows open which): any module's drawing (friend map's chat, the AI usage module's
// session), and a row's plain text (RowDetail's `read`, TextContent here). The core draws no table's content of its
// own; a module that draws in the frame takes it through sdk/viewer.ts: ContentDialog, the
// dialog over the page with its title, subtitle, "Reading…", error and a way to more at either end; and
// useContentPages, the pages read one at a time, the first once a press. Older and newer pages load as he scrolls to
// either end, each kept in the trail of content reads by the route that answers it. Nothing of it is kept in the
// address, so a page opened again reads nothing until asked. Its look is viewer.css's (the conversation's parts:
// conversation__header, __body, __more, __day, __text), drawn by the core's page whichever module draws in it.

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { fetchText } from "./api.ts";
import { Dialog } from "./ui/dialog.tsx";
import type { ContentText } from "./wire.ts";
import { Button } from "./ui/button.tsx";
import { useRefocus } from "./ui/refocus.ts";

/**
 * A row's content of its module's own, read as plain text when the captain asks (RowDetail's `read`: a logbook entry's
 * note): one read of its route, which keeps it in the trail of content reads.
 */
export function TextContent({ url, onClose }: { url: string; onClose: () => void }) {
  const [text, setText] = useState<ContentText | null>(null);
  const { busy, error } = useContentPages(async (signal) => setText(await fetchText(url, signal)));
  return (
    <ContentDialog title={text?.title ?? "Reading"} subtitle={text?.subtitle ?? ""} busy={busy} error={error} earlier={null} later={null} firstKey={null} onClose={onClose}>
      {text && <p className="conversation__text">{text.text}</p>}
    </ContentDialog>
  );
}

/** Which page is being read: the first (as it opens), one before what is shown, or one after it; null, none. */
export type ContentBusy = "first" | "earlier" | "later" | null;

/** What useContentPages gives: handed on as ContentDialog's `busy` and `error`, and `more` for its `earlier` and `later`. */
export interface ContentPages {
  busy: ContentBusy;
  /** Why the last page asked for did not come (its error's message), until another is asked for; null, none. */
  error: string | null;
  /**
   * Reads another page: `work` fetches it with `signal` and puts it in the drawing's own state. A page asked for while
   * one is being read takes its place, and the one before is aborted and never answered.
   */
  more: (which: "earlier" | "later", work: (signal: AbortSignal) => Promise<void>) => void;
}

/**
 * The pages of what a row's content draws, read one at a time, as the chat and the session read theirs: `first`
 * fetches the first page with its signal and keeps it in the drawing's own state, and is run once as the drawing mounts
 * (once even as React's StrictMode mounts it twice, so one press of the drawer's button is one read in the trail of
 * content reads); `more` asks for another. The newest request alone is answered and its error said; one the drawing
 * closed before its page came is ignored. `first` is read as it mounts only: a drawing for another row is another mount
 * (rowContent.ts's `open` gives one per press).
 */
export function useContentPages(first: (signal: AbortSignal) => Promise<void>): ContentPages {
  const [busy, setBusy] = useState<ContentBusy>("first");
  const [error, setError] = useState<string | null>(null);
  const latest = useRef<AbortController | null>(null);
  const started = useRef(false);
  const open = useRef(true);
  const run = (which: Exclude<ContentBusy, null>, work: (signal: AbortSignal) => Promise<void>) => {
    latest.current?.abort();
    const controller = (latest.current = new AbortController());
    const current = () => open.current && !controller.signal.aborted;
    setBusy(which);
    setError(null);
    work(controller.signal)
      .then(() => current() && setBusy(null))
      .catch((e: Error) => {
        if (!current()) return;
        setError(e.message);
        setBusy(null);
      });
  };
  useEffect(() => {
    open.current = true;
    if (!started.current) {
      started.current = true;
      run("first", first);
    }
    return () => void (open.current = false);
  }, []);
  return { busy, error, more: run };
}

/** A way to more at one end of a ContentDialog's list: its words ("Earlier messages"), and what reads it (a `more` of useContentPages). */
export interface ContentMore {
  label: string;
  load: () => void;
}

/** What ContentDialog is given. */
export interface ContentDialogProps {
  /** Its heading, and the dialog's name for a screen reader: what is read ("Garden planner"), or a word for it while the first page comes ("Chat"). */
  title: string;
  /** A line under the title ("Signal · group chat"); "" for none. */
  subtitle: string;
  /** useContentPages's: "Reading…" in place of the list while the first page comes, and the end being read as "Reading…". */
  busy: ContentBusy;
  /**
   * useContentPages's: said under the way to more that asked for the page, and scrolled into view when that way is in
   * view; over the list for a first page, which no way to more asked for.
   */
  error: string | null;
  /** The way to the pages before what is shown, and after it; null where there are no more that way. */
  earlier: ContentMore | null;
  later: ContentMore | null;
  /**
   * The first item's key (null while there is none), which changes as an earlier page comes in above. Once the first
   * page is in, the item marked `data-focus` among `children` (the row the drawer was opened at) is scrolled to the
   * middle, once; and the list stays where it was as each earlier page comes in above it.
   */
  firstKey: string | number | null;
  /** Its ✕ and Escape: back to the row's drawer. */
  onClose: () => void;
  /** The items, in order: what the drawing draws, in its own parts or the frame's (viewer.css's conversation__day, a day's line between them). */
  children: ReactNode;
}

/**
 * The frame of what is drawn behind a row, friend map's chat and any module's (rowContent.ts): a dialog over the page
 * (the seam's, at a reading width on a wide screen, the whole screen on a phone), with its header (title, subtitle,
 * ✕), and the scrolling list with a way to more at either end, read as it scrolls into view (or pressed), never as the
 * list first shows, so one press reads one page, and why a page did not come said under the one that asked for it. The
 * focus goes to its ✕ as it opens and back to what opened it as it closes, and stays on a way to more while its page
 * is read and after; the last page that way takes the button with it, and the focus goes to the item it stood beside.
 */
export function ContentDialog(props: ContentDialogProps) {
  const { title, subtitle, busy, error, earlier, later, firstKey, onClose, children } = props;
  const body = useRef<HTMLDivElement>(null);
  /** The list's height before an older page came in above, to keep what was shown in place. */
  const anchor = useRef<number | null>(null);
  const placed = useRef(false);
  /** Which page was asked for last: the one `error` is about, `busy` being null again by the time it is said. */
  const asked = useRef<ContentBusy>("first");
  if (busy !== null) asked.current = busy;
  const failedEarlier = earlier && asked.current === "earlier" ? error : null;
  const failedLater = later && asked.current === "later" ? error : null;
  /** The way to more whose page did not come, with why under it. */
  const failedEnd = useRef<HTMLDivElement>(null);
  const refocus = useRefocus();
  // Read just before the page goes in, not when it was asked for: the reader can scroll while it loads, and WebKit
  // can move the list during layout when the page replaces a focused button or its error.
  const top = body.current?.scrollTop ?? 0;

  useLayoutEffect(() => {
    const list = body.current;
    if (!list) return;
    if (!placed.current && busy === null && firstKey !== null) {
      placed.current = true;
      list.querySelector("[data-focus]")?.scrollIntoView({ block: "center" });
    }
    // One in view stays under the pointer, moved only as far as its reason needs to show. One read ahead of the
    // scrolling is out of view, so what is being read stays put instead (the anchor, below).
    if (failedEnd.current && overlaps(failedEnd.current, list)) {
      failedEnd.current.scrollIntoView({ block: "nearest" });
      anchor.current = null;
    }
    if (anchor.current !== null && busy !== "earlier") {
      list.scrollTop = top + list.scrollHeight - anchor.current;
      anchor.current = null;
    } else if (asked.current === "later" && busy === null && error === null && list.scrollTop !== top) {
      list.scrollTop = top;
    }
  }, [busy, error, firstKey]);

  /** The last page that way takes `button` off the list: the focus, if on it, then goes to `beside`, which Tab still passes by. */
  const keepPlace = (button: HTMLElement, beside: Element | null | undefined) => {
    if (document.activeElement !== button || !(beside instanceof HTMLElement)) return;
    refocus.after(() => {
      if (beside.tabIndex < 0) beside.tabIndex = -1;
      return beside;
    }, button);
  };
  const loadEarlier = (button: HTMLElement) => {
    if (!earlier || busy !== null) return;
    anchor.current = body.current?.scrollHeight ?? null;
    // Never a day's line: the first one goes when the page before it ends on the same day.
    keepPlace(button, body.current?.querySelector(".conversation__end ~ :not(.conversation__day)"));
    earlier.load();
  };
  const loadLater = (button: HTMLElement) => {
    if (!later || busy !== null) return;
    keepPlace(button, button.closest(".conversation__end")?.previousElementSibling);
    later.load();
  };

  // Over the page, which waits under it (the seam's dialog): the focus on its ✕ as it opens, kept inside, and back on
  // what opened it as it closes; Escape goes back to the row, as the ✕ does.
  return (
    <Dialog open label={title} part="conversation" onClose={onClose}>
      <header className="conversation__header">
        <div className="conversation__heading">
          <h2>{title}</h2>
          {subtitle && <span className="conversation__subtitle">{subtitle}</span>}
        </div>
        <Button className="conversation__close" label="Back to the row" onPress={onClose}>
          ✕
        </Button>
      </header>
      <div className="conversation__body" ref={body}>
        {error && !failedEarlier && !failedLater && <p className="viewer__error" role="alert">{error}</p>}
        {busy === "first" && <p className="drawer__note">Reading…</p>}
        {earlier && busy !== "first" && <MoreButton more={earlier} busy={busy === "earlier"} error={failedEarlier} failedEnd={failedEnd} load={loadEarlier} root={body} />}
        {children}
        {later && busy !== "first" && <MoreButton more={later} busy={busy === "later"} error={failedLater} failedEnd={failedEnd} load={loadLater} root={body} />}
      </div>
    </Dialog>
  );
}

/** Whether any of `part` shows in `list`'s own view. */
function overlaps(part: HTMLElement, list: HTMLElement): boolean {
  const [a, b] = [part.getBoundingClientRect(), list.getBoundingClientRect()];
  return a.bottom > b.top && a.top < b.bottom;
}

/**
 * A way to more at one end of the list, and under it why its page did not come (`error`, `failedEnd` then being the
 * two together): pressed, or scrolled into view. Not when it is in view as the list first shows, so opening a
 * conversation reads one page, and no more until the captain scrolls or presses.
 */
function MoreButton({ more, busy, error, failedEnd, load, root }: { more: ContentMore; busy: boolean; error: string | null; failedEnd: RefObject<HTMLDivElement | null>; load: (button: HTMLElement) => void; root: RefObject<HTMLDivElement | null> }) {
  const button = useRef<HTMLButtonElement>(null);
  /** The reason said last, its place held unseen while the page is read again, so a press never makes the list jump. */
  const said = useRef<string | null>(null);
  if (!busy) said.current = error;
  const latest = useRef(load);
  latest.current = load;
  useEffect(() => {
    let first = true;
    const seen = new IntersectionObserver((entries) => {
      const shown = entries.some((e) => e.isIntersecting);
      if (!first && shown && button.current) latest.current(button.current);
      first = false;
    }, { root: root.current, rootMargin: "200px 0px" });
    if (button.current) seen.observe(button.current);
    return () => seen.disconnect();
  }, [root]);
  return (
    <div ref={error ? failedEnd : undefined} className="conversation__end">
      <Button ref={button} className="conversation__more" disabled={busy} focusableWhenDisabled onPress={(event) => load(event.currentTarget)}>
        {busy ? "Reading…" : more.label}
      </Button>
      {said.current && <p className="conversation__failed" role="alert">{said.current}</p>}
    </div>
  );
}
