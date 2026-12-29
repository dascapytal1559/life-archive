// What the Rankings page's sheet holds on a desk: a ranking's editor, and the form that begins someone's ranking.
//
// The editor lists every item of the board in the order added (so a row never jumps away from the pointer as its tier
// changes), each with its tier to choose (or not ranked), and once it has one, the tier beside it it was torn with and a
// few words on it; then a field that adds an item to the board. Each choice is kept as it is made (the routes answer the
// boards as they now stand, which the page draws), and the board beside the sheet follows it. The choices are written
// one after another, in the order made, each from the place as the choices before it left it, so a second choice made
// before the first is answered keeps the first (a note, then what it was torn with). A note is kept as the field is left
// or Enter is pressed; Escape in a note that was changed puts back the newest note, kept or still being written, and the
// sheet stays (useNoteHeld, the page's holdEscape, as viewer/editing.ts holds an open editor's).

import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { Button, Segmented } from "life-archive/sdk/viewer.ts";
import { ITEMS_URL, PLACE_URL, RANKINGS_URL, type BoardShown, type ItemShown, type PlaceShown, type RankingShown, type RankingsAnswer } from "../wire.ts";
import { write } from "./answer.ts";
import { rankedText } from "./Board.tsx";

/** The tier choice that takes an item out of the ranking, and the torn-with choice of none: keys no tier is given. */
const NOT_RANKED = "\u0000not-ranked";
const ONLY = "\u0000only";

/** The class of a note's field, by which useNoteHeld finds one. */
const NOTE = "rk-edit__note";

/**
 * For the sheet's holdEscape: whether the Escape being handled came down in a note's field that had been changed, which
 * the field then puts back, the sheet staying open on it. Noted as the key comes down, before the field or the sheet
 * hears it, as viewer/editing.ts notes an open editor.
 */
export function useNoteHeld(): () => boolean {
  const atKeyDown = useRef(false);
  useEffect(() => {
    const note = (event: globalThis.KeyboardEvent) => {
      const field = document.activeElement;
      atKeyDown.current = event.key === "Escape" && field instanceof HTMLInputElement && field.classList.contains(NOTE) && field.value !== field.defaultValue;
    };
    addEventListener("keydown", note, true);
    return () => removeEventListener("keydown", note, true);
  }, []);
  return () => atKeyDown.current;
}

interface EditorProps {
  board: BoardShown;
  ranking: RankingShown;
  writes: Writes;
  onAnswer: (answer: RankingsAnswer) => void;
}

/** A change to an item's place: the place it makes of the newest (null: not ranked), or that same place for no change. */
type Change = (was: PlaceShown | null) => PlaceShown | null;

/** Runs a write, its answer drawn with it, once every write made before it is done: answers are drawn in the order the writes were made. */
type Queue = (work: () => Promise<void>) => Promise<void>;

/**
 * The page's writes, kept by the page (RankingsView), not by an editor, so one closed and opened again before its writes
 * are answered goes on from them: one queue for every write, each item's place in each ranking (by `aheadKey`) as the
 * newest unanswered write leaves it, why the last place written was not kept, and `drawn`, which draws the page (and
 * the editor open on it) again as any of it changes.
 */
export interface Writes {
  queue: Queue;
  ahead: Map<string, { place: PlaceShown | null; writes: number }>;
  problem: string | null;
  drawn: () => void;
}

/** A page's writes, none made yet, drawing the page again by `drawn`. */
export function pageWrites(drawn: () => void): Writes {
  let writing: Promise<void> = Promise.resolve();
  const queue: Queue = (work) => {
    const done = writing.then(work);
    writing = done.catch(() => undefined);
    return done;
  };
  return { queue, ahead: new Map(), problem: null, drawn };
}

/** An item's place in a ranker's ranking, as Writes.ahead keys it. */
const aheadKey = (ranker: number, item: number) => `${ranker} ${item}`;

/** A ranking's editor: every item, its tier, what it was torn with and a note, each kept as it is chosen. */
export function RankingEditor({ board, ranking, writes, onAnswer }: EditorProps) {
  const places = new Map(ranking.places.map((place) => [place.item, place]));
  const { queue, ahead } = writes;
  /** An item's place as the newest write leaves it, one still unanswered included; else as kept. */
  const newest = (item: ItemShown): PlaceShown | null => {
    const key = aheadKey(ranking.ranker.id, item.id);
    return ahead.has(key) ? ahead.get(key)!.place : (places.get(item.id) ?? null);
  };
  const save = (item: ItemShown, change: Change) => {
    const was = newest(item);
    const place = change(was);
    if (place === was) return;
    const key = aheadKey(ranking.ranker.id, item.id);
    ahead.set(key, { place, writes: (ahead.get(key)?.writes ?? 0) + 1 });
    writes.drawn();
    const body = { board: board.key, ranker: ranking.ranker.id, item: item.id, tier: place?.tier ?? null, between: place?.between ?? null, note: place?.note ?? null };
    void queue(async () => {
      writes.problem = null;
      try {
        onAnswer(await write(PLACE_URL, body));
      } catch (error) {
        writes.problem = `${item.name} was not kept: ${(error as Error).message}`;
      } finally {
        const held = ahead.get(key)!;
        if (--held.writes === 0) ahead.delete(key);
        writes.drawn();
      }
    });
  };
  return (
    <div className="rk-edit">
      <p className="rk-edit__lead">Ranked {rankedText(ranking.day)}. Each choice is kept as it is made.</p>
      {writes.problem && (
        <p className="rk-edit__problem" role="alert">
          {writes.problem}
        </p>
      )}
      <ul className="rk-edit__items">
        {board.items.map((item) => (
          <ItemRow key={item.id} tiers={board.tiers} item={item} newest={newest} save={save} />
        ))}
      </ul>
      <AddItem board={board} onAnswer={onAnswer} queue={queue} />
    </div>
  );
}

interface ItemRowProps {
  tiers: readonly string[];
  item: ItemShown;
  /** Its place as the newest write leaves it (the editor's newest). */
  newest: (item: ItemShown) => PlaceShown | null;
  save: (item: ItemShown, change: Change) => void;
}

function ItemRow({ tiers, item, newest, save }: ItemRowProps) {
  // Drawn as the newest write leaves it, one still unanswered included.
  const place = newest(item);
  const tier = place?.tier ?? null;
  const at = tier === null ? -1 : tiers.indexOf(tier);
  const beside = [tiers[at - 1], at >= 0 ? tiers[at + 1] : undefined].filter((other): other is string => other !== undefined);
  const note = useRef<HTMLInputElement>(null);
  const keepNote = () => {
    const words = note.current?.value.trim() ?? "";
    save(item, (was) => (was === null || words === (was.note ?? "") ? was : { ...was, note: words === "" ? null : words }));
  };
  const noteKey = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") event.currentTarget.blur();
    // The sheet stays open on it (noteHeld, which noted the field changed as the key came down).
    if (event.key === "Escape") event.currentTarget.value = newest(item)?.note ?? "";
  };
  return (
    <li className="rk-edit__item" data-ranked={tier === null ? undefined : ""}>
      <span className="rk-edit__name">{item.name}</span>
      <Segmented
        label={`${item.name}: its tier`}
        segments={[...tiers.map((key) => ({ key, label: key })), { key: NOT_RANKED, label: "–", name: "Not ranked" }]}
        chosen={tier ?? NOT_RANKED}
        // A new tier is a new choice: what it was torn with goes with the old one; the note stays.
        onChoose={(key) => save(item, (was) => (key === NOT_RANKED ? null : { item: item.id, tier: key, between: null, note: was?.note ?? null }))}
      />
      {place !== null && (
        <div className="rk-edit__more">
          <Segmented
            label={`${item.name}: torn with`}
            segments={[{ key: ONLY, label: `Only ${place.tier}` }, ...beside.map((other) => ({ key: other, label: `or ${other}` }))]}
            chosen={place.between ?? ONLY}
            onChoose={(key) => save(item, (was) => was && { ...was, between: key === ONLY ? null : key })}
          />
          <input
            // Drawn again with the newest note, whenever it changes.
            key={place.note ?? ""}
            ref={note}
            className={NOTE}
            type="text"
            maxLength={200}
            defaultValue={place.note ?? ""}
            placeholder="A note"
            aria-label={`A note on ${item.name}`}
            onBlur={keepNote}
            onKeyDown={noteKey}
          />
        </div>
      )}
    </li>
  );
}

/** The field that adds an item to the board, at the foot of the editor. */
function AddItem({ board, onAnswer, queue }: { board: BoardShown; onAnswer: (answer: RankingsAnswer) => void; queue: Queue }) {
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const add = async (event: FormEvent) => {
    event.preventDefault();
    if (name.trim() === "" || busy) return;
    setBusy(true);
    setProblem(null);
    try {
      await queue(async () => onAnswer(await write(ITEMS_URL, { board: board.key, name })));
      setName("");
    } catch (error) {
      setProblem((error as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className="rk-edit__add" onSubmit={add}>
      <input
        className="rk-edit__field"
        type="text"
        maxLength={80}
        value={name}
        placeholder={`Add to ${board.name}`}
        aria-label={`Add an item to ${board.name}`}
        onChange={(event) => setName(event.target.value)}
      />
      <Button type="submit" className="rk-button" disabled={name.trim() === ""} focusableWhenDisabled atWork={busy}>
        Add
      </Button>
      {problem && (
        <p className="rk-edit__problem" role="alert">
          {problem}
        </p>
      )}
    </form>
  );
}

/** The form that begins someone's ranking of the board, nothing placed yet: theirs by the name given, or yours while you have none. */
export function AddRanking({ board, writes, onBegun }: { board: BoardShown; writes: Writes; onBegun: (answer: RankingsAnswer, name: string | null) => void }) {
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const yours = board.rankings.some((ranking) => ranking.ranker.name === null);
  const begin = async (who: string | null) => {
    setBusy(true);
    setProblem(null);
    try {
      await writes.queue(async () => onBegun(await write(RANKINGS_URL, { board: board.key, name: who }), who));
    } catch (error) {
      setProblem((error as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (name.trim() !== "" && !busy) void begin(name);
  };
  return (
    <div className="rk-edit">
      <p className="rk-edit__lead">Whose ranking of {board.name}? It starts with every item not ranked yet, and goes beside the others.</p>
      <form className="rk-edit__add" onSubmit={submit}>
        <input className="rk-edit__field" type="text" maxLength={80} value={name} placeholder="Their name" aria-label="Whose ranking it is" autoFocus onChange={(event) => setName(event.target.value)} />
        <Button type="submit" className="rk-button" disabled={name.trim() === ""} focusableWhenDisabled atWork={busy}>
          Add
        </Button>
      </form>
      {!yours && (
        <Button className="rk-button" onPress={() => void begin(null)}>
          Add yours
        </Button>
      )}
      {problem && (
        <p className="rk-edit__problem" role="alert">
          {problem}
        </p>
      )}
    </div>
  );
}
