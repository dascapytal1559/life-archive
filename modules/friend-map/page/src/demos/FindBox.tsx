// Orbits' find box, in the header: type to list who on the map is called that
// (find.ts finds them as the Table's search does), closest first; pick one
// with a click, or the arrow keys and Enter, and the map picks them out as a
// click on them does (OrbitMap's `find` brings them into view). Escape closes
// the list, and with the list closed clears the box. While names are hidden
// (No name except…) it finds only those picked, and what was typed in it
// before is cleared as they hide.
//
// It is the seam's Finder (viewer/ui/find.tsx): the focus stays in the box
// throughout, a pick keeps what was typed, and the list's notes (none found,
// more than shown) are read out as they change.

import { useEffect, useMemo, useState } from "react";
import { Finder, type FinderOption } from "life-archive/sdk/page.ts";
import { Identicon } from "../Identicon.tsx";
import { useNames } from "../names.ts";
import { findOnMap } from "./find.ts";
import type { DemoPerson } from "./model.ts";
import { number } from "./view.tsx";

export function FindBox({ people, at, onPick }: { people: readonly DemoPerson[]; at: number; onPick: (person: DemoPerson) => void }) {
  const names = useNames();
  const [search, setSearch] = useState("");
  const { found, more } = useMemo(() => findOnMap(people, search, names, (p) => p.rank[at] ?? 0), [people, search, names, at]);
  // What was typed (a name, as often as not) goes once names are hidden.
  useEffect(() => {
    if (names.hidden) setSearch("");
  }, [names.hidden]);
  const typed = search.trim() !== "";

  const options = useMemo(() => found.map((person): FinderOption => {
    const label = names.label(person);
    const rank = person.rank[at] ?? 0;
    const said = rank > 0 ? `#${number(rank)}` : "no closeness yet";
    return {
      value: String(person.id),
      // What a screen reader says for them: the face's words, apart ("Hana Sample, #3").
      label: [label.primary, label.secondary, said].filter(Boolean).join(", "),
      face: (
        <>
          <Identicon seed={person.identiconSeed} hue={person.identiconHue} size={18} className="find-box__identicon" />
          <span className="find-box__name">
            {label.primary}
            {label.secondary && <span className="find-box__secondary"> {label.secondary}</span>}
          </span>
          <span className="find-box__rank">{said}</span>
        </>
      ),
    };
  }), [found, names, at]);
  const notes = typed ? [...(found.length === 0 ? ["Nobody on the map matches"] : []), ...(more > 0 ? [`${number(more)} more: type more of the name`] : [])] : [];

  return (
    <div className="find-box">
      <Finder
        label="Find a person"
        placeholder="Find a person"
        part="find-box"
        className="demos__find"
        query={search}
        onQuery={setSearch}
        options={typed ? options : []}
        notes={notes}
        // The text stays, as it did: the map picks them out, and the box can find the next.
        onPick={(id) => {
          const person = found.find((p) => String(p.id) === id);
          if (person) onPick(person);
        }}
        onEscape={() => setSearch("")}
      />
    </div>
  );
}
