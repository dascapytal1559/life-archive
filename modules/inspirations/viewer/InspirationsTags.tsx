// The Inspirations page's Tags and Changes tabs (InspirationsView.tsx draws them): his vocabulary, each tag renamed
// (onto another, the two merge), described, moved or deleted, and a new one; and the changesets of inspirations, each
// with Undo.
//
// The tags are one table, a row a tag: its name, what it covers, how many items carry it, its two moves and Delete…,
// each on the same track down the table (tags.css), the new tag's two fields over the two they fill. An edit not yet
// kept opens a line under its row with what it offers (Rename to…, Merge into…, Save what it covers). On a phone a row
// stacks: its name, count and moves, then what it covers, then Delete….
//
// No press drops the focus on nothing: ↑ and ↓ keep it as the row moves, and stay stops at the ends that cannot act
// (aria-disabled); a rename or a merge hands it to the name of the tag it became, Save what it covers to what it covers;
// Delete… asks first (the seam's Confirm, Keep it its way out), and a tag deleted hands the focus to the next tag's
// name (else the one before, else New tag); an Undo, replaced by "undone by", hands it to its change.

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ChangesetInfo } from "life-archive/sdk/wire.ts";
import { Button, Confirm, dateText, timeText, useRefocus } from "life-archive/sdk/viewer.ts";
import type { InspirationTagsAnswer } from "../wire.ts";
import { addTag, changeTag, deleteTag, fetchChanges } from "./api.ts";
import { typedTags } from "./format.ts";
import type { Notice } from "./InspirationsView.tsx";
import "./tags.css";

type TagInfo = InspirationTagsAnswer["tags"][number];

/** How many items, in words ("1 item", "3 items"). */
const itemsText = (count: number) => `${count} ${count === 1 ? "item" : "items"}`;

/** His vocabulary: each tag renamed (onto another, the two merge), described, moved or deleted; and a new one. */
export function TagManager({ tags, onDone }: { tags: InspirationTagsAnswer; onDone: (notice: Notice) => void }) {
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [about, setAbout] = useState("");
  const act = async (what: string, work: () => Promise<{ changeset: number | null }>): Promise<boolean> => {
    try {
      const { changeset } = await work();
      setError(null);
      onDone({ text: `${what}.`, changeset });
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    }
  };

  const list = useRef<HTMLOListElement>(null);
  const newTag = useRef<HTMLInputElement>(null);
  const refocus = useRefocus();
  /** A tag's field in its row, as drawn now: its name (the first) or what it covers (the second). */
  const fieldOf = (tag: string | undefined, field: "name" | "about") => {
    const row = [...(list.current?.children ?? [])].find((li) => (li as HTMLElement).dataset.tag === tag);
    return row?.querySelectorAll<HTMLInputElement>("input")[field === "name" ? 0 : 1] ?? null;
  };

  // A tag asked about deleting (the question open while `asking`), and the tag whose name takes the focus once it is gone.
  const [asked, setAsked] = useState<{ tag: TagInfo; next: string | undefined } | null>(null);
  const [asking, setAsking] = useState(false);
  const deleted = useRef<{ tag: string; next: string | undefined } | null>(null);
  const afterDelete = () => fieldOf(asked?.next, "name") ?? newTag.current;
  // The deleted tag's row gone with the focus on it (on its Delete…, given back as the question closed): the focus to
  // the next tag's name. The question still open when the row goes, its own focus back finds the same (afterDelete).
  useLayoutEffect(() => {
    const was = deleted.current;
    if (!was || tags.tags.some((tag) => tag.name === was.tag)) return;
    deleted.current = null;
    const active = document.activeElement;
    if (active === null || active === document.body) (fieldOf(was.next, "name") ?? newTag.current)?.focus();
  }, [tags]);

  return (
    <div className="insp__manager">
      {error && <p className="viewer__error">{error}</p>}
      <form
        className="insp__new-tag"
        onSubmit={(event) => {
          event.preventDefault();
          if (!name.trim()) return;
          void act(`Added ${name.trim()}`, () => addTag(name, about)).then((added) => {
            if (!added) return;
            setName("");
            setAbout("");
          });
        }}
      >
        <input ref={newTag} className="insp__input insp__tag-name" value={name} placeholder="New tag" aria-label="New tag" onChange={(event) => setName(event.target.value)} />
        <input className="insp__input insp__tag-about" value={about} placeholder="What it covers (optional)" aria-label="What it covers" onChange={(event) => setAbout(event.target.value)} />
        <Button type="submit" className="insp__button insp__tag-add" touch="rare" disabled={!name.trim()} focusableWhenDisabled>
          Add
        </Button>
      </form>
      {tags.tags.length === 0 && <p className="insp__hint">No tags yet.</p>}
      <ol className="card card--flush insp__tag-list" ref={list}>
        {tags.tags.map((tag, i) => (
          <TagRow
            key={tag.name}
            tag={tag}
            first={i === 0}
            last={i === tags.tags.length - 1}
            position={i}
            others={tags.tags.map((t) => t.name)}
            onAct={act}
            onGone={(from, to, field) => refocus.after(() => fieldOf(to, field), from)}
            onDelete={() => {
              setAsked({ tag, next: tags.tags[i + 1]?.name ?? tags.tags[i - 1]?.name });
              setAsking(true);
            }}
          />
        ))}
      </ol>
      {asked && (
        <Confirm
          open={asking}
          title={`Delete ${asked.tag.name}?`}
          text={`It comes off ${itemsText(asked.tag.count)}, and out of your tags. Changes can undo it.`}
          confirm={`Delete from ${itemsText(asked.tag.count)}`}
          cancel="Keep it"
          working="Deleting…"
          onConfirm={async () => {
            const { changeset } = await deleteTag(asked.tag.name);
            deleted.current = { tag: asked.tag.name, next: asked.next };
            setError(null);
            onDone({ text: `Deleted ${asked.tag.name}.`, changeset });
          }}
          onClose={() => setAsking(false)}
          focusAfter={afterDelete}
        />
      )}
      {tags.aiTags.length > 0 && (
        <>
          <h4 className="insp__subhead c-label">AI tags in use</h4>
          <div className="insp__chips">
            {tags.aiTags.map((tag) => (
              <span key={tag.name} className="insp__tag insp__tag--ai">
                {tag.name} <span className="insp__count">{tag.count}</span>
              </span>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function TagRow({ tag, first, last, position, others, onAct, onGone, onDelete }: {
  tag: TagInfo;
  first: boolean;
  last: boolean;
  position: number;
  others: string[];
  onAct: (what: string, work: () => Promise<{ changeset: number | null }>) => Promise<boolean>;
  /** Said before an edit that may take `from` off the page or drop its focus: the focus back on it, or once it is gone, on the tag `to`'s field. */
  onGone: (from: Element, to: string, field: "name" | "about") => void;
  /** Delete… pressed: ask whether to. */
  onDelete: () => void;
}) {
  const [name, setName] = useState(tag.name);
  const [about, setAbout] = useState(tag.description);
  useEffect(() => setName(tag.name), [tag.name]);
  useEffect(() => setAbout(tag.description), [tag.description]);
  const renamed = typedTags(name)[0] ?? "";
  const merging = renamed !== tag.name && others.includes(renamed);
  // A move draws the rows again in their new order, and the browser takes the focus off the row it moves: it goes back
  // to the arrow pressed (a stop still at an end, where it cannot act now).
  const move = (by: -1 | 1, from: Element) => {
    onGone(from, tag.name, "name");
    void onAct(`Moved ${tag.name}`, () => changeTag(tag.name, { position: position + by }));
  };
  const pending = (renamed !== "" && renamed !== tag.name) || about.trim() !== tag.description;
  return (
    <li className="insp__tag-row" data-tag={tag.name}>
      <input className="insp__input insp__tag-name" value={name} aria-label={`Name of ${tag.name}`} onChange={(event) => setName(event.target.value)} />
      <input className="insp__input insp__tag-about" value={about} placeholder="What it covers" aria-label={`What ${tag.name} covers`} onChange={(event) => setAbout(event.target.value)} />
      <span className="insp__count insp__tag-items">{itemsText(tag.count)}</span>
      <span className="insp__moves">
        <Button className="insp__button" touch="rare" label={`Move ${tag.name} up`} disabled={first} focusableWhenDisabled onPress={(event) => first || move(-1, event.currentTarget)}>
          ↑
        </Button>
        <Button className="insp__button" touch="rare" label={`Move ${tag.name} down`} disabled={last} focusableWhenDisabled onPress={(event) => last || move(1, event.currentTarget)}>
          ↓
        </Button>
      </span>
      <Button className="insp__link insp__link--delete insp__tag-delete" touch="rare" onPress={onDelete}>
        Delete…
      </Button>
      {/* What an edit not yet kept offers, on a line of its own under the row, for as long as there is one. */}
      {pending && (
        <div className="insp__row insp__tag-pending">
          {renamed && renamed !== tag.name && (
            <Button
              className="insp__button insp__button--go"
              touch="rare"
              onPress={(event) => {
                // The row goes as the tag becomes another (merged, or under its new name): the focus to that one's name.
                onGone(event.currentTarget, renamed, "name");
                void onAct(merging ? `Merged ${tag.name} into ${renamed}` : `Renamed ${tag.name} to ${renamed}`, () => changeTag(tag.name, { name }));
              }}
            >
              {merging ? `Merge into ${renamed}` : `Rename to ${renamed}`}
            </Button>
          )}
          {about.trim() !== tag.description && (
            <Button
              className="insp__button insp__button--go"
              touch="rare"
              onPress={(event) => {
                onGone(event.currentTarget, tag.name, "about");
                void onAct(`Described ${tag.name}`, () => changeTag(tag.name, { description: about }));
              }}
            >
              Save what it covers
            </Button>
          )}
        </div>
      )}
    </li>
  );
}

/** The changesets of inspirations, newest first, each with what it did and Undo. */
export function ChangesList({ version, onUndo }: { version: number; onUndo: (changeset: number) => Promise<void> }) {
  const [changes, setChanges] = useState<ChangesetInfo[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const refocus = useRefocus();
  const list = useRef<HTMLUListElement>(null);
  useEffect(() => {
    const abort = new AbortController();
    fetchChanges(abort.signal)
      .then((answer) => {
        setChanges(answer);
        setError(null);
      })
      .catch((e: Error) => abort.signal.aborted || setError(e.message));
    return () => abort.abort();
  }, [version]);
  if (error) return <p className="viewer__error">{error}</p>;
  if (!changes) return <p className="insp__hint">Loading…</p>;
  if (changes.length === 0) return <p className="insp__hint">No changes to inspirations yet (the change log keeps them 90 days).</p>;
  return (
    <ul className="insp__changes" ref={list}>
      {changes.map((change) => (
        // Focusable from code alone: an Undo replaced by "undone by" hands the focus to its change.
        <li key={change.id} className="card insp__change" data-change={change.id} tabIndex={-1}>
          <div className="insp__row">
            <strong>#{change.id}</strong>
            <span className="insp__small">
              {dateText(change.at)}, {timeText(change.at)} · {change.surface === "app" ? "this page" : "the CLI"}
              {change.description ? ` · “${change.description}”` : ""}
            </span>
            {change.undoneBy !== null ? (
              <span className="insp__small">undone by #{change.undoneBy}</span>
            ) : (
              <Button
                className="insp__button"
                onPress={(event) => {
                  refocus.after(() => list.current?.querySelector<HTMLElement>(`li[data-change="${change.id}"]`), event.currentTarget);
                  void onUndo(change.id);
                }}
              >
                {change.undoes !== null ? "Redo" : "Undo"}
              </Button>
            )}
          </div>
          <ul className="insp__lines">
            {change.other.map((line, i) => (
              <li key={i}>{line}</li>
            ))}
          </ul>
        </li>
      ))}
    </ul>
  );
}
