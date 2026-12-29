// The Inspirations page's item panel (InspirationsView.tsx opens it): one item at the right (from the bottom on a
// phone), everything known of it, his caption and tags to edit, the AI's apart with Make again, its saves, and Hide;
// and a picture as a card or the panel shows it. What an agent saw opens at full size over the page (SeenPictures).
//
// No press in it drops the focus on nothing (the seam's useRefocus): while an edit is saved its buttons cannot act but
// keep the focus (aria-disabled); a tag taken off hands the focus to the next tag's ×, a tag offered and taken to the
// next offered, Save and Put back to the words, Make again (gone while the AI works) to Hide, and the Instagram post's
// button to the post that takes its place.

import { useEffect, useRef, useState, type FormEvent } from "react";
import { Button, dateText, Dialog, Icon, Sheet, timeText, useRefocus, useSheetSide } from "life-archive/sdk/viewer.ts";
import type { InspirationDetail, InspirationFileInfo, InspirationSaved, InspirationSummary } from "../wire.ts";
import { askAiTagsAgain, fetchItem, fileUrl, saveCaption, saveHidden, saveTags } from "./api.ts";
import { instagramCode, instagramEmbed, itemName, originLabel, sourceLabel, typedTags } from "./format.ts";
import type { Notice } from "./InspirationsView.tsx";

export function Picture({ item, className }: { item: Pick<InspirationSummary, "image" | "platform" | "form">; className: string }) {
  const [broken, setBroken] = useState(false);
  const src = item.image && !broken ? ("fileId" in item.image ? fileUrl(item.image.fileId) : item.image.url) : null;
  // No picture: what the item is, in its place, for the eye alone (the source line beside it says the same; inside a
  // card's button it would be words on show outside the button's name).
  if (!src)
    return (
      <div className={`${className} insp__picture--none`} aria-hidden="true">
        {sourceLabel(item)}
      </div>
    );
  return <img className={className} src={src} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setBroken(true)} />;
}

/**
 * What an agent saw (a video's frames, a page's pictures), each a thumbnail that opens at full size over the page, in the
 * app itself: never in a new tab, which a home-screen app has no way back from (docs/console.md's "The shell"). The
 * seam's dialog, over the item's panel: Escape, its ✕ or a press beside the picture closes it, the focus back on the
 * thumbnail.
 */
function SeenPictures({ files }: { files: InspirationFileInfo[] }) {
  const [open, setOpen] = useState<number | null>(null);
  const at = files.findIndex((f) => f.id === open);
  const name = (index: number) => `What an agent saw, ${index + 1} of ${files.length}`;
  return (
    <div className="insp__seen">
      {files.map((f, index) => (
        <Button key={f.id} className="insp__seen-open" label={`Open ${name(index).replace("What", "what")}`} onPress={() => setOpen(f.id)}>
          <img src={fileUrl(f.id)} alt="" loading="lazy" />
        </Button>
      ))}
      {at >= 0 && (
        <Dialog open label={name(at)} part="insp-seen" closeOnOutsidePress onClose={() => setOpen(null)}>
          <div className="insp-seen">
            <Button className="insp-seen__close" label="Close" onPress={() => setOpen(null)}>
              <Icon name="close" />
            </Button>
            <img className="insp-seen__img" src={fileUrl(files[at]!.id)} alt={name(at)} />
          </div>
        </Dialog>
      )}
    </div>
  );
}

/**
 * An Instagram post in its item: its small kept picture (or its name, where none was found), and the post itself, live
 * from Instagram's embed page, only once he clicks it; no request goes to Instagram before.
 */
function InstagramPost({ item, code }: { item: InspirationDetail; code: string }) {
  const [live, setLive] = useState(false);
  const [height, setHeight] = useState(640);
  const refocus = useRefocus();
  const frame = useRef<HTMLIFrameElement>(null);
  useEffect(() => setLive(false), [code]);
  // The embed says how tall it is (Instagram's MEASURE message), so the frame fits it without a scroll of its own.
  useEffect(() => {
    if (!live) return;
    const measure = (event: MessageEvent) => {
      if (event.origin !== "https://www.instagram.com") return;
      let data: unknown = event.data;
      try {
        if (typeof data === "string") data = JSON.parse(data);
      } catch {
        return;
      }
      const said = data as { type?: string; details?: { height?: unknown } } | null;
      if (said?.type === "MEASURE" && typeof said.details?.height === "number" && said.details.height > 100) setHeight(Math.min(1400, Math.ceil(said.details.height)));
    };
    addEventListener("message", measure);
    return () => removeEventListener("message", measure);
  }, [live]);
  if (live) {
    return (
      <iframe
        ref={frame}
        className="insp__embed"
        src={instagramEmbed(code)}
        title={`Instagram post ${code}`}
        style={{ height }}
        sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox"
        allow="encrypted-media; fullscreen; picture-in-picture"
        referrerPolicy="no-referrer"
      />
    );
  }
  return (
    <Button
      className="insp__play"
      onPress={(event) => {
        refocus.after(() => frame.current, event.currentTarget);
        setLive(true);
      }}
      label="Show the post, live from Instagram"
    >
      <Picture item={item} className="insp__hero" />
      <span className="insp__play-label">▶ Show the post from Instagram</span>
    </Button>
  );
}

/** One item, at the right: everything known of it, his caption and tags to edit, the AI's apart, its saves, Hide. */
export function ItemPanel({ id, version, vocabulary, onClose, onDone }: { id: number; version: number; vocabulary: string[]; onClose: () => void; onDone: (notice: Notice) => void }) {
  const [item, setItem] = useState<InspirationDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  // His words as he writes them; `editing` while they differ from what is saved, so a reload keeps them.
  const [caption, setCaption] = useState("");
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const refocus = useRefocus();
  const words = useRef<HTMLTextAreaElement>(null);
  const hide = useRef<HTMLButtonElement>(null);

  useEffect(() => setEditing(false), [id]);
  useEffect(() => {
    const abort = new AbortController();
    fetchItem(id, abort.signal)
      .then((answer) => {
        setItem(answer);
        setError(null);
      })
      .catch((e: Error) => abort.signal.aborted || setError(e.message));
    return () => abort.abort();
  }, [id, version]);
  useEffect(() => {
    if (item && !editing) setCaption(item.caption);
  }, [item, editing]);
  // The panel hears Escape while the focus is in it; with the focus on the page beside it (another item clicked to see
  // it), Escape closes it all the same. Not from a field, a dialog or a popup, which take their own. Whether the key was
  // used is no guide: the sheet's library marks every Escape used while the sheet is open, the focus in it or not.
  useEffect(() => {
    const escape = (event: KeyboardEvent) => event.key === "Escape" && !(event.target as HTMLElement).closest?.("input, textarea, select, [contenteditable], [role=dialog], [popover]") && onClose();
    document.addEventListener("keydown", escape);
    return () => document.removeEventListener("keydown", escape);
  }, [onClose]);
  const side = useSheetSide();
  // While an item's AI tags are on their way, look again every few seconds.
  useEffect(() => {
    if (item?.aiState !== "pending") return;
    const later = setTimeout(() => {
      fetchItem(id).then(setItem, () => {});
    }, 4000);
    return () => clearTimeout(later);
  }, [item]);

  /** Makes an edit; whether it was made. */
  const write = async (what: string, work: () => Promise<InspirationSaved | InspirationDetail>): Promise<boolean> => {
    setBusy(true);
    try {
      const answer = await work();
      if ("changeset" in answer) {
        setItem(answer.item);
        if (answer.changeset !== null) onDone({ text: `${what}.`, changeset: answer.changeset });
      } else {
        setItem(answer);
        onDone({ text: `${what}.`, changeset: null });
      }
      setError(null);
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet open title="Inspiration" part="drawer" side={side} onClose={onClose}>
      {error && <p className="viewer__error">{error}</p>}
      {!item && !error && <p className="drawer__note">Loading…</p>}
      {item && (
        <div className="drawer__body insp__detail">
          {instagramCode(item) ? <InstagramPost item={item} code={instagramCode(item)!} /> : <Picture item={item} className="insp__hero" />}
          <h3 className="insp__title">{itemName(item)}</h3>
          <p className="insp__source">
            {sourceLabel(item)}
            {item.author ? ` · ${item.author}` : ""}
            {item.hidden ? " · hidden" : ""}
          </p>
          {item.link && (
            <a className="insp__open" href={item.link} target="_blank" rel="noreferrer noopener">
              {item.platform === "web" ? "Open the page" : `Open on ${sourceLabel({ platform: item.platform, form: "other" })}`} ↗
              <span className="insp__url">{item.link}</span>
            </a>
          )}
          {item.platform === "instagram" && (
            <p className="insp__small">
              {item.previewState === "pending"
                ? `Its picture and author are on their way: fetched slowly from Instagram${item.previewNote ? ` (last try: ${item.previewNote})` : ""}.`
                : item.previewState === "done"
                  ? item.previewNote ? `From its embed page; ${item.previewNote}.` : "Its picture and author are from its public embed page."
                  : item.previewNote
                    ? `No picture: ${item.previewNote}.`
                    : "No picture yet: npm run archive -- inspiration instagram start asks for them."}
            </p>
          )}
          {item.description && <p className="insp__description">{item.description}</p>}

          <section className="insp__section">
            <h4 className="c-label">Your words</h4>
            <textarea ref={words} className="insp__textarea" value={caption} rows={3} placeholder="How it makes you feel, why you kept it" onChange={(event) => {
              setCaption(event.target.value);
              setEditing(true);
            }} />
            {editing && caption.trim() !== item.caption && (
              <div className="insp__row">
                <Button
                  className="insp__button insp__button--go"
                  disabled={busy}
                  focusableWhenDisabled
                  onPress={(event) => {
                    if (busy) return;
                    refocus.after(() => words.current, event.currentTarget);
                    void write("Saved your words", () => saveCaption(item.id, caption)).then((made) => made && setEditing(false));
                  }}
                >
                  Save
                </Button>
                <Button
                  className="insp__button"
                  onPress={(event) => {
                    refocus.after(() => words.current, event.currentTarget);
                    setEditing(false);
                  }}
                >
                  Put back
                </Button>
              </div>
            )}
          </section>

          <section className="insp__section">
            <h4 className="c-label">Your tags</h4>
            <TagEditor tags={item.tags} vocabulary={vocabulary} busy={busy} onSave={(next, what) => write(what, () => saveTags(item.id, next))} />
          </section>

          <section className="insp__section">
            <h4 className="c-label">AI tags</h4>
            <div className="insp__chips">
              {item.aiTags.map((tag) => (
                <span key={tag} className="insp__tag insp__tag--ai">
                  {tag}
                </span>
              ))}
              {item.aiTags.length === 0 && <span className="insp__hint">None yet.</span>}
            </div>
            <p className="insp__small">
              {item.ai.state === "pending"
                ? `On their way${item.ai.error ? ` (last try: ${item.ai.error})` : ""}.`
                : item.ai.state === "failed"
                  ? `Given up on: ${item.ai.error ?? "the AI could not answer"}.`
                  : `By ${item.ai.model ?? "the AI"}${item.ai.at ? `, ${dateText(item.ai.at)}` : ""}. Kept apart from yours.`}
              {item.ai.state !== "pending" && (
                <Button
                  className="insp__link"
                  touch="rare"
                  disabled={busy}
                  focusableWhenDisabled
                  onPress={(event) => {
                    if (busy) return;
                    // Gone while the AI works on them: the focus to Hide, the panel's next control.
                    refocus.after(() => hide.current, event.currentTarget);
                    void write("Asked for the AI tags again", () => askAiTagsAgain(item.id));
                  }}
                >
                  Make again
                </Button>
              )}
            </p>
          </section>

          {(item.agentNote || item.sound || item.files.some((f) => f.role === "seen")) && (
            <section className="insp__section">
              <h4 className="c-label">What an agent saw</h4>
              {item.files.some((f) => f.role === "seen") && <SeenPictures files={item.files.filter((f) => f.role === "seen")} />}
              {item.sound && (
                <div className="insp__sound">
                  <p className="insp__sound-name">
                    <span className="insp__sound-mark" aria-hidden="true">♪</span> {item.sound.name ?? "Its sound"}
                  </p>
                  {item.sound.heard && <p>{item.sound.heard}</p>}
                  {item.sound.heard && item.sound.engine && <p className="insp__small">Heard by {item.sound.engine}.</p>}
                </div>
              )}
              {item.agentNote && (
                <>
                  <p className="insp__agent-note">{item.agentNote.description}</p>
                  <div className="insp__chips">
                    {item.agentNote.words.map((word) => (
                      <span key={word} className="insp__tag insp__tag--ai">
                        {word}
                      </span>
                    ))}
                  </div>
                  <p className="insp__small">By {item.agentNote.agent}, {dateText(item.agentNote.at)}. Its words, kept apart from yours.</p>
                </>
              )}
            </section>
          )}

          {item.probe && (
            <section className="insp__section">
              <h4 className="c-label">Probe</h4>
              <p className="insp__small">
                {item.probe.requestedAt !== null
                  ? `Your words asked for something to be done, so FirstMate was asked for a probe on ${dateText(item.probe.requestedAt)}, ${timeText(item.probe.requestedAt)}.`
                  : "A probe's result was set on it by hand."}
                {item.probe.requestedAt !== null && !item.probe.result && " No result yet."}
              </p>
              {item.probe.result && (
                <a className="insp__open" href={item.probe.result} target="_blank" rel="noreferrer noopener">
                  See the probe's result{item.probe.resultAt !== null ? ` (${dateText(item.probe.resultAt)})` : ""} ↗
                  <span className="insp__url">{item.probe.result}</span>
                </a>
              )}
            </section>
          )}

          <section className="insp__section">
            <h4 className="c-label">{item.saves.length === 1 ? "Saved once" : `Saved ${item.saves.length} times`}</h4>
            <ul className="insp__saves">
              {item.saves.map((save) => (
                <li key={save.id}>
                  <span className="insp__small">
                    {save.savedAt === null ? "When unknown" : `${dateText(save.savedAt)}, ${timeText(save.savedAt)}`} · from {originLabel(save.origin)}
                  </span>
                  {save.caption && <span className="insp__said">“{save.caption}”</span>}
                </li>
              ))}
            </ul>
          </section>

          <div className="insp__row">
            <Button ref={hide} className="insp__button" disabled={busy} focusableWhenDisabled onPress={() => busy || write(item.hidden ? "Shown again" : "Hidden", () => saveHidden(item.id, !item.hidden))}>
              {item.hidden ? "Show again" : "Hide"}
            </Button>
          </div>
        </div>
      )}
    </Sheet>
  );
}

/** His tags on an item: each with × to take it off, and a box to add more (commas between), his vocabulary offered. */
function TagEditor({ tags, vocabulary, busy, onSave }: { tags: string[]; vocabulary: string[]; busy: boolean; onSave: (tags: string[], what: string) => void }) {
  const [text, setText] = useState("");
  const refocus = useRefocus();
  const mine = useRef<HTMLDivElement>(null);
  const offers = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLInputElement>(null);
  /** The button in `within` for the tag `tag`, if it is drawn. */
  const buttonOf = (within: HTMLElement | null, tag: string | undefined) =>
    tag === undefined ? null : ([...(within?.querySelectorAll<HTMLButtonElement>("button[data-tag]") ?? [])].find((button) => button.dataset.tag === tag) ?? null);
  const add = (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    const typed = typedTags(text).filter((tag) => !tags.includes(tag));
    if (typed.length === 0) return;
    setText("");
    onSave([...tags, ...typed], `Tagged ${typed.join(", ")}`);
  };
  const offered = vocabulary.filter((tag) => !tags.includes(tag));
  const shown = offered.slice(0, 12);
  return (
    <>
      <div className="insp__chips" ref={mine}>
        {tags.map((tag, i) => (
          <span key={tag} className="insp__tag insp__tag--mine">
            {tag}
            <Button
              data-tag={tag}
              label={`Take off ${tag}`}
              disabled={busy}
              focusableWhenDisabled
              onPress={(event) => {
                if (busy) return;
                // Once it is off: the next tag's ×, else the one before, else the box to add one.
                const next = tags[i + 1] ?? tags[i - 1];
                refocus.after(() => buttonOf(mine.current, next) ?? box.current, event.currentTarget);
                onSave(tags.filter((t) => t !== tag), `Took off ${tag}`);
              }}
            >
              ×
            </Button>
          </span>
        ))}
        {tags.length === 0 && <span className="insp__hint">None yet.</span>}
      </div>
      <form className="insp__row" onSubmit={add}>
        <input ref={box} className="insp__input" list="insp-vocabulary" value={text} placeholder="Add a tag (commas between)" aria-label="Add a tag" onChange={(event) => setText(event.target.value)} />
        <datalist id="insp-vocabulary">
          {offered.map((tag) => (
            <option key={tag} value={tag} />
          ))}
        </datalist>
        <Button type="submit" className="insp__button" disabled={busy || !text.trim()} focusableWhenDisabled>
          Add
        </Button>
      </form>
      {offered.length > 0 && (
        <div className="insp__chips insp__offered" ref={offers}>
          {shown.map((tag, i) => (
            <Button
              key={tag}
              data-tag={tag}
              className="insp__tag insp__tag--offer"
              touch="rare"
              disabled={busy}
              focusableWhenDisabled
              onPress={(event) => {
                if (busy) return;
                // Once it is his: the next tag offered, else the one before, else the box.
                const next = shown[i + 1] ?? shown[i - 1];
                refocus.after(() => buttonOf(offers.current, next) ?? box.current, event.currentTarget);
                onSave([...tags, tag], `Tagged ${tag}`);
              }}
            >
              + {tag}
            </Button>
          ))}
        </div>
      )}
    </>
  );
}
