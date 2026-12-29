// An entry's Where as the owner sees it (viewer.tsx's `alongside`), under its fields in its drawer: the place's name, its
// suburb and street address, who said so (he did, or the entry's own record) with his words, and "Open in Google Maps",
// which opens the exact place when Google's id for it is known and a search for its name and suburb otherwise, in the
// browser, outside the archive, with no referrer. At a desk he sets it: he types the place, picks it from what his
// words find (his place book first, then the open places list kept on his Mac; several of one name are all listed,
// with their suburbs and streets, and none is picked for him), or keeps his words as a new place; and he clears it. On
// a phone, and in the demo, it is read only, and an entry with no Where draws nothing there.

import { useEffect, useRef, useState } from "react";
import { Button, getUrl, Icon, IN_DEMO, useNarrow, useRefocus, type EntryKey } from "life-archive/sdk/viewer.ts";
import { entryUrl, findUrl, PLACES_API, saidPlace, type Candidate, type FindAnswer, type PlacePick, type WhereAnswer, type WhereFacts } from "../wire.ts";
import "./where.css";

/** How long typing rests before his words are looked up, ms. */
const TYPING_REST_MS = 200;

/** Sends `body` to the route `step`, answering what the entry's Where is now, or why not. */
async function post(step: string, body: unknown): Promise<WhereAnswer> {
  const res = await fetch(`${PLACES_API}/${step}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const answer = (await res.json()) as WhereAnswer & { error?: string };
  if (!res.ok) throw new Error(answer.error ?? `the archive answered ${res.status}`);
  return answer;
}

/** A place's suburb and street, as they are said under its name: "Sampletown · Sample Street". */
const placeLine = (area: string | null, address: string | null): string => [area, address].filter((part) => part !== null && part !== "").join(" · ");

/** Who said where it was, in words. */
const saidText = (where: WhereFacts): string => (where.saidBy === "him" ? "You said so" : "Its own record says so");

/** The place an entry happened at, as it is shown. */
function Place({ where }: { where: WhereFacts }) {
  const line = placeLine(where.place.area, where.place.address);
  return (
    <div className="plw-place">
      <div className="plw-place__name">{where.place.name}</div>
      {line !== "" && <div className="plw-place__line">{line}</div>}
      <div className="plw-place__said">
        {saidText(where)}
        {where.words !== null && <q className="plw-place__words">{where.words}</q>}
      </div>
      {/* A page outside the archive: the browser's own (a home-screen app hands it to Safari), never one of the archive's tabs, with no referrer. */}
      <a className="plw-place__maps" href={where.place.maps} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">
        <Icon name="out" />
        Open in Google Maps
      </a>
    </div>
  );
}

/** A place his words found, in a line: its name, then its suburb, street and kind. */
function candidateWords(candidate: Candidate): { name: string; line: string; pick: PlacePick } {
  if (candidate.from === "book") {
    return { name: candidate.place.name, line: [placeLine(candidate.place.area, candidate.place.address), "in your places"].filter((part) => part !== "").join(" · "), pick: { book: candidate.place.id } };
  }
  const place = candidate.overture;
  const line = [placeLine(place.locality, place.address), place.category?.replace(/_/g, " ") ?? null, place.closed ? "closed" : null].filter((part) => part !== null && part !== "").join(" · ");
  return { name: place.name, line, pick: { overture: place.id } };
}

/** The place picker: his words, what they find, and each found place to press. */
function Finder({ onPick, onCancel }: { onPick: (pick: PlacePick, from: Element) => void; onCancel: (from: Element) => void }) {
  const [words, setWords] = useState("");
  const [found, setFound] = useState<FindAnswer | null>(null);
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => field.current?.focus(), []);
  useEffect(() => {
    const asked = words.trim();
    if (asked === "") return setFound(null);
    const abort = new AbortController();
    const rest = setTimeout(() => {
      getUrl<FindAnswer>(findUrl(asked), abort.signal).then(setFound, () => abort.signal.aborted || setFound(null));
    }, TYPING_REST_MS);
    return () => {
      clearTimeout(rest);
      abort.abort();
    };
  }, [words]);
  const listed = found === null ? [] : [...found.named, ...found.like];
  const said = saidPlace(words);
  return (
    <div className="plw-find">
      <input
        ref={field}
        className="plw-find__field"
        type="search"
        aria-label="The place"
        placeholder="Where was it?"
        value={words}
        onChange={(event) => setWords(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== "Escape") return;
          event.preventDefault();
          onCancel(event.currentTarget);
        }}
      />
      {found?.outcome === "several" && <div className="plw-find__note">Several places have that name: pick the one you were at.</div>}
      {found !== null && found.overture === null && <div className="plw-find__note">No open places list is kept on this Mac yet, so only your own places are found.</div>}
      {listed.length > 0 && (
        <ul className="plw-find__list">
          {listed.map((candidate) => {
            const { name, line, pick } = candidateWords(candidate);
            return (
              <li key={"book" in pick ? `book-${pick.book}` : "overture" in pick ? `overture-${pick.overture}` : name}>
                <Button part="plw-find-pick" onPress={(event) => onPick(pick, event.currentTarget)}>
                  <span className="plw-find__name">{name}</span>
                  {line !== "" && <span className="plw-find__line">{line}</span>}
                </Button>
              </li>
            );
          })}
        </ul>
      )}
      <div className="plw__actions">
        {found !== null && said.name !== "" && found.outcome !== "one" && (
          <Button part="plw-find-new" onPress={(event) => onPick(said, event.currentTarget)}>
            Keep “{said.name}” as a new place{said.area !== null && ` in ${said.area}`}
          </Button>
        )}
        <Button part="plw-cancel" onPress={(event) => onCancel(event.currentTarget)}>
          Cancel
        </Button>
      </div>
    </div>
  );
}

/** Where the entry `entry` happened, under its fields in its drawer. */
export function EntryWhere({ entry }: { entry: EntryKey }) {
  const [where, setWhere] = useState<WhereFacts | null | undefined>(undefined);
  const [editing, setEditing] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const narrow = useNarrow();
  const refocus = useRefocus();
  const setButton = useRef<HTMLButtonElement>(null);
  const url = entryUrl(entry);
  useEffect(() => {
    const abort = new AbortController();
    getUrl<WhereAnswer>(url, abort.signal).then(
      (answer) => setWhere(answer.where),
      // The module off, or the archive away: nothing is drawn.
      () => abort.signal.aborted || setWhere(null),
    );
    return () => abort.abort();
  }, [url]);
  const canEdit = !narrow && !IN_DEMO;
  if (where === undefined || (where === null && !canEdit)) return null;
  const handOn = (from: Element) => refocus.after(() => setButton.current, from);
  const sent = (sending: Promise<WhereAnswer>, from: Element) => {
    handOn(from);
    return sending.then(
      (answer) => {
        setWhere(answer.where);
        setEditing(false);
        setProblem(null);
      },
      (error: Error) => setProblem(`Not saved: ${error.message}`),
    );
  };
  return (
    <section className="plw" aria-label="Where">
      <h3 className="plw__title c-label">Where</h3>
      {where !== null && <Place where={where} />}
      {canEdit && editing && (
        <Finder
          onPick={(place, from) => sent(post("entry", { entry, place }), from)}
          onCancel={(from) => {
            handOn(from);
            setEditing(false);
          }}
        />
      )}
      {canEdit && !editing && (
        <div className="plw__actions">
          <Button part="plw-set" ref={setButton} onPress={() => setEditing(true)}>
            {where === null ? "Set where" : "Change"}
          </Button>
          {where !== null && (
            <Button part="plw-clear" onPress={(event) => sent(post("entry/clear", { entry }), event.currentTarget)}>
              Clear
            </Button>
          )}
        </div>
      )}
      {problem !== null && (
        <div className="plw__problem">
          {problem}
        </div>
      )}
    </section>
  );
}
