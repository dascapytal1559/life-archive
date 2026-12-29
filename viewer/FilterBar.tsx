// The filter bar under the header: a search box for a tab that has one (People, by name), a pick list for each of the
// tab's filters, opening its values with how many rows have each under the other filters (the facets), the time range
// the chart set, and Clear. Every change goes to one filter object, which the table, the chart and the facets all follow.
// The bar is one tab stop, the arrow keys moving along it; its controls are the seam's (viewer/ui/), and this file holds
// the page's rules alone.

import { useEffect, useMemo, useRef, useState } from "react";
import { countText, dateText } from "./format.ts";
import { PickList, type PickOption } from "./ui/pick.tsx";
import { Toolbar, ToolbarButton, ToolbarField, useToolbar } from "./ui/toolbar.tsx";
import { isFiltered } from "./viewState.ts";
import { NO_FILTERS, type FacetValue, type Filters, type FilterSpec, type KindSpec } from "./wire.ts";
import "./filters.css";

interface Props {
  spec: KindSpec;
  filters: Filters;
  facets: Record<string, FacetValue[]> | null;
  onChange: (filters: Filters) => void;
}

export function FilterBar({ spec, filters, facets, onChange }: Props) {
  const bar = useToolbar();
  const range = filters.from !== null || filters.to !== null;

  // The counts are read again after every change (facets null till they come): each list keeps its last ones, so the
  // option that has the focus is not taken from under it. Kept for this table alone.
  const kept = useRef<{ kind: string; facets: Record<string, FacetValue[]> } | null>(null);
  if (facets) kept.current = { kind: spec.kind, facets };
  const shown = facets ?? (kept.current?.kind === spec.kind ? kept.current.facets : null);

  // Clear all and the range's ✕ remove themselves: once the filters they cleared are drawn, the focus goes back to the bar.
  const refocus = useRef(false);
  useEffect(() => {
    if (!refocus.current) return;
    refocus.current = false;
    bar.focus();
  }, [filters, bar]);
  const clearing = (next: Filters) => () => {
    refocus.current = true;
    onChange(next);
  };

  return (
    <Toolbar label="Filters" part="filters" handle={bar}>
      {spec.search && <SearchBox key={spec.kind} placeholder={spec.search} search={filters.search} onSearch={(search) => onChange({ ...filters, search })} />}
      {spec.filters.map((filter) => (
        <FilterMenu key={filter.key} filter={filter} filters={filters} values={shown?.[filter.key] ?? null} onChange={onChange} />
      ))}
      {range && (
        <span data-part="range-chip">
          {rangeText(filters.from, filters.to)}
          <ToolbarButton part="range-clear" label="Clear the time range" onPress={clearing({ ...filters, from: null, to: null })}>
            ✕
          </ToolbarButton>
        </span>
      )}
      {isFiltered(filters) && (
        <ToolbarButton part="filters-clear" onPress={clearing(NO_FILTERS)}>
          Clear all
        </ToolbarButton>
      )}
    </Toolbar>
  );
}

/** How long typing waits before it searches. */
export const TYPING = 250;

/** The search box: what is typed searches once typing pauses (or on Enter), and follows the filters when they clear it. */
function SearchBox({ placeholder, search, onSearch }: { placeholder: string; search: string | null; onSearch: (search: string | null) => void }) {
  const [text, setText] = useState(search ?? "");
  useEffect(() => setText(search ?? ""), [search]);
  useEffect(() => {
    const wanted = text.trim() || null;
    if (wanted === search) return;
    const timer = setTimeout(() => onSearch(wanted), TYPING);
    return () => clearTimeout(timer);
    // Only what is typed starts a search.
  }, [text]);
  return (
    <ToolbarField
      part="filters-search"
      name="search"
      label={placeholder}
      placeholder={placeholder}
      value={text}
      filled={text !== ""}
      onInput={setText}
      onEnter={() => onSearch(text.trim() || null)}
    />
  );
}

/** "3 Mar 2026 – 9 Mar 2026": the range's first day to its last (its end is the start of the day after). */
function rangeText(from: number | null, to: number | null): string {
  if (from === null) return `until ${dateText(to! - 1)}`;
  if (to === null) return `from ${dateText(from)}`;
  const first = dateText(from);
  const last = dateText(to - 1);
  return first === last ? first : `${first} – ${last}`;
}

interface MenuProps {
  filter: FilterSpec;
  filters: Filters;
  values: FacetValue[] | null;
  onChange: (filters: Filters) => void;
}

function FilterMenu({ filter, filters, values, onChange }: MenuProps) {
  const person = filter.kind === "person";
  const chosen = person ? (filters.person === null ? [] : [String(filters.person)]) : (filters.choices[filter.key] ?? []);
  const names = chosen.map((value) => values?.find((v) => v.value === value)?.label ?? (person ? `Person ${value}` : value));
  const any = person ? "Anyone" : "All";
  const summary = chosen.length === 0 ? any : chosen.length === 1 ? names[0] : `${chosen.length} chosen`;
  const options = useMemo<PickOption[] | null>(() => values && values.map((v) => ({ value: v.value, label: v.label, detail: countText(v.count) })), [values]);

  const choose = (next: string[]) => {
    if (person) return onChange({ ...filters, person: next.length === 0 ? null : Number(next[0]) });
    const choices = { ...filters.choices };
    if (next.length > 0) choices[filter.key] = next;
    else delete choices[filter.key];
    onChange({ ...filters, choices });
  };

  return (
    <PickList
      label={filter.label}
      summary={summary}
      options={options}
      any={any}
      multiple={!person}
      chosen={chosen}
      onChoose={choose}
      search={filter.find}
      none="None by that name"
    />
  );
}
