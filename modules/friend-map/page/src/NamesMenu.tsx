// Name format, the name choice: how the page shows names (names.ts), kept in this
// browser, first in the open view's settings in the menu at the top left
// (ViewSettings.tsx) on every page that shows names, a couple of clicks away so
// the header stays clean for a screenshot. One choice for every page, not one
// per view. It is a toggle, as the view's other settings are: First name,
// First L., Full name and No name, and in the real app No name except… too,
// which also names everyone it names, the seam's ChipsPicker: each a chip with
// a ✕ to stop naming them (or Backspace in the empty box), and a box to pick
// someone else by name or alias from the list it opens (shownNames.ts keeps
// them, as a tag in the archive), and that their connections, everyone they
// share a group chat with, are named too. While No name except… is on, a small
// dot beside the settings' title says so (ViewSettings.tsx), in the menu alone,
// never on the page itself.

import { useRef, useState } from "react";
import { ChipsPicker, type ChipOption } from "life-archive/sdk/page.ts";
import type { PersonSummary } from "./archive.ts";
import { archiveApi } from "./archiveApi.ts";
import { demoMode } from "./demoMode.ts";
import { joinCandidates, nameStylesFor, nameStyleStore, useNameStyle, type NameStyle } from "./names.ts";
import { setShowName, usePickedPeople } from "./shownNames.ts";
import { useArchive } from "./useArchive.ts";
import { Toggle } from "./ViewSettings.tsx";
import type { ToggleSetting } from "./viewSettings.ts";

/** The choice as a toggle over the page's own store: the demo's four, or the real app's five (`demo`). */
export function namesSetting(demo: boolean): ToggleSetting<NameStyle> {
  return {
    kind: "toggle",
    label: "Name format",
    choices: nameStylesFor(demo).map((s) => ({ value: s.style, title: s.title, about: s.about })),
    store: nameStyleStore,
    wrap: true,
  };
}

/** The name choice in the view's settings, with whom No name except… names under it in the real app. */
export function NamesSetting({ demo = demoMode }: { demo?: boolean }) {
  const style = useNameStyle();
  const setting = namesSetting(demo);
  return (
    <div className="view-switcher__setting view-switcher__names" data-wrap={setting.wrap || undefined}>
      <span className="view-switcher__label">{setting.label}</span>
      <Toggle setting={setting as ToggleSetting<unknown>} />
      {style === "except" && !demo && <PickedPicker />}
    </div>
  );
}

/** Whom No name except… names, loaded from the archive: everyone picked, and everyone to pick from once a name is typed. */
function PickedPicker() {
  const picked = usePickedPeople();
  const [query, setQuery] = useState("");
  // Everyone, to pick from: a big download, so only once you start typing.
  const everyone = useArchive(() => archiveApi.people(), [], { enabled: query.trim() !== "" });
  return <NamedPicker picked={picked} everyone={everyone.data?.people} query={query} onQuery={setQuery} onName={setShowName} />;
}

/** What NamedPicker needs of a person. */
export type NamedPerson = Pick<PersonSummary, "id" | "name" | "aliases" | "tags" | "archived">;

const chipOf = (person: NamedPerson): ChipOption => ({ value: String(person.id), label: person.name });

/**
 * Whom No name except… names, as chips, and a box to pick someone else from everyone who goes by what is typed. Each
 * chip taken off or option put on is one call of `onName` (shown false or true), in the order made, each with the
 * person as the last call left them; the chips show the change at once and go back to `picked` once it is loaded
 * again, or at once when a call fails (`onName` gives nothing back).
 */
export function NamedPicker({ picked, everyone, query, onQuery, onName }: {
  /** Everyone picked; null while loading. */
  picked: readonly NamedPerson[] | null;
  /** Everyone, to pick from; left out until loaded. */
  everyone: readonly NamedPerson[] | undefined;
  /** What is typed in the box. */
  query: string;
  onQuery: (text: string) => void;
  /** Names someone (`shown`) or stops naming them: what they are now, or nothing if that failed. */
  onName: (person: NamedPerson, shown: boolean) => Promise<NamedPerson | undefined>;
}) {
  // The chips as changed here, shown until `picked` is loaded again.
  const [pending, setPending] = useState<{ from: readonly NamedPerson[] | null; chips: ChipOption[] } | null>(null);
  // Each person as the last change gave them back, so a second change starts from their tags as they are now, until
  // `picked` is loaded again, which holds them as they are.
  const latest = useRef(new Map<string, { person: NamedPerson; under: readonly NamedPerson[] | null }>());
  const loaded = useRef(picked);
  loaded.current = picked;
  const queue = useRef<Promise<void>>(Promise.resolve());
  const chips = pending && pending.from === picked ? pending.chips : (picked ?? []).map(chipOf);
  const chosen = new Set(chips.map((chip) => chip.value));
  const offered = everyone ? joinCandidates(-1, everyone.filter((p) => !chosen.has(String(p.id))), query) : [];

  const change = (next: ChipOption[]) => {
    // Everyone this change may name or stop naming, as they are now: as the last change gave them back, over as loaded.
    const since = [...latest.current.values()].filter((entry) => entry.under === picked).map((entry) => entry.person);
    const known = new Map([...(everyone ?? []), ...(picked ?? []), ...since].map((p) => [String(p.id), p]));
    const after = new Set(next.map((chip) => chip.value));
    const work: [string, boolean][] = [
      ...chips.filter((chip) => !after.has(chip.value)).map((chip): [string, boolean] => [chip.value, false]),
      ...next.filter((chip) => !chosen.has(chip.value)).map((chip): [string, boolean] => [chip.value, true]),
    ];
    // A chip says their name alone, not the option's aliases and note.
    setPending({ from: picked, chips: next.map((chip) => { const p = known.get(chip.value); return p ? chipOf(p) : chip; }) });
    queue.current = queue.current.then(async () => {
      for (const [id, shown] of work) {
        const person = known.get(id);
        if (!person) continue;
        const now = await onName(person, shown);
        if (now) latest.current.set(id, { person: now, under: loaded.current });
        else setPending(null);
      }
    });
  };

  return (
    <div className="view-switcher__picked">
      <ChipsPicker
        label="Named"
        placeholder="Type a name"
        chosen={chips}
        options={offered.map((p) => ({ value: String(p.id), label: `${[p.name, ...p.aliases].join(" / ")}${p.archived !== null ? ", archived" : ""}` }))}
        onQuery={onQuery}
        onChange={change}
      />
      {picked === null && chips.length === 0 ? (
        <span className="view-switcher__dim">Loading…</span>
      ) : chips.length === 0 ? (
        <span className="view-switcher__dim">Nobody yet: everyone is unnamed</span>
      ) : (
        <span className="view-switcher__dim">and everyone they share a group chat with</span>
      )}
      {query.trim() !== "" && !everyone && <span className="view-switcher__dim">Loading everyone…</span>}
    </div>
  );
}
