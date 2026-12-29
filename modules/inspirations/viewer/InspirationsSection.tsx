// Inspirations in the console: the Inspirations page's view (InspirationsView.tsx), wrapped, with the console's blocks
// above it, in the module's own stylesheet (inspirations.css). Each of its own tabs (tabs.ts: Platforms, Recent, By tag, Search,
// Map, Untagged, Tags, Changes) is one view under the Inspirations aspect, Platforms the aspect's address itself (the
// console's chart, InspirationsPlatforms.tsx, each bar opening Recent narrowed to it); what a tab is narrowed to,
// its list's page and the item open stay in the address's query, as on the old page, under the console's address
// (InspirationsView's `tabPath`). Above every tab but the Map, whose room is the map's, the counts the view fetched
// once: the items, the untagged, the hidden, his tags and the AI's. The view is the old page's code, the one in the
// console that writes (its own items and tags, each edit a changeset with Undo).

import { NO_INSPIRATION_FILTER, type InspirationTagsAnswer } from "../wire.ts";
import { InspirationsView } from "./InspirationsView.tsx";
import { INSPIRATIONS_TABS, inspirationsAddress, type InspirationsTab } from "./tabs.ts";
import { consolePath, Kpi, Kpis, LOCALE, type View } from "life-archive/sdk/viewer.ts";
import { InspirationsPlatforms } from "./InspirationsPlatforms.tsx";
import "./inspirations.css";

/** The Inspirations aspect's key in the registry. */
export const INSPIRATIONS_ASPECT = "inspirations";

const BLURBS: Record<InspirationsTab["key"], string> = {
  "": "How many platforms your inspirations come from, and how many each gives.",
  recent: "Everything kept, newest first, or one platform's; the hidden behind a switch.",
  "by-tag": "Narrowed to every tag picked, yours or the AI's.",
  search: "Words found in your caption, the title, author, description, link and tags.",
  map: "Every item placed by what its words mean, in clusters the AI named; search by a feeling.",
  untagged: "What you have not tagged yet.",
  tags: "Your vocabulary: rename, merge, order, describe, delete.",
  changes: "Every change to inspirations, each with Undo.",
};

/** The address of an Inspirations tab in the console: Platforms is the aspect's own. */
export const inspirationsPath = (tab: InspirationsTab): string => consolePath(INSPIRATIONS_ASPECT, tab.key || undefined);

const RECENT_TAB = INSPIRATIONS_TABS.find((tab) => tab.key === "recent")!;

/** The address of Recent narrowed to `platform`. */
export const platformPath = (platform: string): string => inspirationsAddress(inspirationsPath(RECENT_TAB), RECENT_TAB, { ...NO_INSPIRATION_FILTER, platform }, null);

/** The Inspirations views: one for each of its own tabs, in their order. */
export function inspirationsViews(): View[] {
  return INSPIRATIONS_TABS.map((tab) => ({
    key: `inspirations-${tab.key || "platforms"}`,
    label: tab.label,
    aspects: [INSPIRATIONS_ASPECT],
    section: tab.key || "platforms",
    blurb: BLURBS[tab.key],
    // The Map fills the console's area edge to edge, as friend map does; every other tab keeps the console's column.
    fill: tab.key === "map",
    component: () => (
      <InspirationsView
        tab={tab}
        tabPath={inspirationsPath}
        above={(tags) => <InspirationsBlocks tags={tags} />}
        home={(tags) => <InspirationsPlatforms tags={tags} recentPath={platformPath} />}
      />
    ),
  }));
}

/** The counts above an Inspirations tab as one line: what a phone shows in place of the five blocks. */
export function countsLine(tags: InspirationTagsAnswer): string {
  const count = (n: number) => n.toLocaleString(LOCALE);
  const of = (n: number, one: string, many: string) => `${count(n)} ${n === 1 ? one : many}`;
  return [
    of(tags.total, "inspiration", "inspirations"),
    `${count(tags.total - tags.untagged)} tagged`,
    `${count(tags.untagged)} untagged`,
    `${count(tags.hidden)} hidden`,
    of(tags.tags.length, "tag of yours", "tags of yours"),
  ].join(" · ");
}

/**
 * The console's blocks above an Inspirations tab: what is kept, and the tags. On a phone the five blocks are one line
 * of the same counts (inspirations.css shows the one or the other), so the collection itself starts in the first screen.
 */
export function InspirationsBlocks({ tags }: { tags: InspirationTagsAnswer }) {
  const tagged = tags.total - tags.untagged;
  return (
    <>
      <div className="insp__kpis">
        <Kpis label="Inspirations">
          <Kpi label="Inspirations" value={tags.total.toLocaleString(LOCALE)} note="hidden ones aside" />
          <Kpi label="Tagged" value={tagged.toLocaleString(LOCALE)} note={tags.total > 0 ? `${Math.round((tagged / tags.total) * 100)}% have your tags` : "nothing kept yet"} />
          <Kpi label="Untagged" value={tags.untagged.toLocaleString(LOCALE)} note="none of your tags yet" />
          <Kpi label="Hidden" value={tags.hidden.toLocaleString(LOCALE)} note="behind the switch" />
          <Kpi label="Your tags" value={tags.tags.length.toLocaleString(LOCALE)} note={`${tags.aiTags.length.toLocaleString(LOCALE)} the AI's in use`} />
        </Kpis>
      </div>
      <p className="insp__counts">{countsLine(tags)}</p>
    </>
  );
}
