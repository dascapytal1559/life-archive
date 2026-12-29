// The attached links as the owner sees them (viewer.tsx's `alongside`): a list of them under an entry's fields in its
// drawer, and under a day on the Events calendar and the Journal page (the day's own links, then each entry's on it,
// named by its kind and time). Each is labelled by his words for it, else the page's title the agent gave, else the
// site's name, with the site (and the title, under his words) beside it; a press opens the page in the browser, outside
// the archive, with no referrer, so the site never learns the archive's address. Nothing is fetched to label one. A
// part with no links draws nothing, so a day or an entry without any is as it was. Read only, on a phone as on a desk:
// links are attached by agents, and taken out by them on his word.

import { useEffect, useState } from "react";
import { Figures, getUrl, Icon, timeText, type EntryKey } from "life-archive/sdk/viewer.ts";
import { dayUrl, entryUrl, type LinkFacts, type LinksAnswer } from "../wire.ts";
import "./links.css";

/** The links at `url`, read as the part is drawn and again when it changes; null until read, and none when they cannot be (the module off). */
function useLinks(url: string): LinkFacts[] | null {
  const [links, setLinks] = useState<LinkFacts[] | null>(null);
  useEffect(() => {
    const abort = new AbortController();
    setLinks(null);
    getUrl<LinksAnswer>(url, abort.signal).then(
      (answer) => setLinks(answer.links),
      () => abort.signal.aborted || setLinks([]),
    );
    return () => abort.abort();
  }, [url]);
  return links;
}

/** A link's label and what is said beside it: his words, else the page's title, else the site; then what the label left out. */
export function linkWords(link: Pick<LinkFacts, "caption" | "title" | "site">): { label: string; beside: string } {
  if (link.caption !== null) return { label: link.caption, beside: [link.title, link.site].filter((part) => part !== null).join(" · ") };
  if (link.title !== null) return { label: link.title, beside: link.site };
  return { label: link.site, beside: "" };
}

/** A kind of the calendar's rows as words: "logbook entry", "film". */
const kindWords = (kind: string): string => kind.replace(/_/g, " ");

/** What a group of a day's links is attached to: "The day", or the entry's kind and time ("Logbook entry · 10:12 pm"). */
function groupLabel(link: LinkFacts): string {
  if ("day" in link.to) return "The day";
  const now = link.to.now;
  if (!now) return "An entry no longer on the calendar";
  const words = kindWords(now.kind);
  return `${words.charAt(0).toUpperCase()}${words.slice(1)}${now.timed ? ` · ${timeText(now.at)}` : ""}`;
}

/** The key a link's group goes by: the day's, or its entry's; an entry that has gone goes apart from one on the calendar now, which may have been given its key. */
export const groupKey = (link: Pick<LinkFacts, "to">): string => ("day" in link.to ? "day" : `${link.to.now ? "now" : "gone"}\n${link.to.entry.module}\n${link.to.entry.origin}\n${link.to.entry.nativeId}`);

/** One link: its label, and the site (with the title under his words) beside it; the whole of it opens the page. */
function Link({ link }: { link: LinkFacts }) {
  const { label, beside } = linkWords(link);
  return (
    <li className="eli-link">
      {/* A page outside the archive: the browser's own (a home-screen app hands it to Safari), never one of the archive's tabs, with no referrer. */}
      <a className="eli-link__a" href={link.url} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer" title={link.url}>
        <Icon name="link" />
        <span className="eli-link__words">
          <span className="eli-link__label">{label}</span>
          {beside !== "" && <span className="eli-link__beside">{beside}</span>}
        </span>
        <Icon name="out" />
      </a>
    </li>
  );
}

/** Links in groups (one group for an entry's own), each with its heading where there are several kinds of thing. */
function Links({ links, title, grouped }: { links: readonly LinkFacts[]; title: string; grouped: boolean }) {
  const groups: Array<{ key: string; label: string; items: LinkFacts[] }> = [];
  for (const link of links) {
    const key = groupKey(link);
    const group = groups.find((g) => g.key === key) ?? (groups.push({ key, label: groupLabel(link), items: [] }), groups.at(-1)!);
    group.items.push(link);
  }
  return (
    <section className="eli" aria-label={title}>
      <h3 className="eli__title c-label">
        {title}{" "}
        <span className="eli__count">
          <Figures>{links.length}</Figures>
        </span>
      </h3>
      {groups.map((group) => (
        <div key={group.key} className="eli__group">
          {grouped && <div className="eli__label">{group.label}</div>}
          <ul className="eli__list">
            {group.items.map((link) => (
              <Link key={link.id} link={link} />
            ))}
          </ul>
        </div>
      ))}
    </section>
  );
}

/** The links attached to one entry of the calendar, under its fields in its drawer. */
export function EntryLinks({ entry }: { entry: EntryKey }) {
  const links = useLinks(entryUrl(entry));
  if (!links || links.length === 0) return null;
  return <Links links={links} title="Links" grouped={false} />;
}

/** The links of a day (its own, then its entries'), under the day on the Events calendar and the Journal page. */
export function DayLinks({ day }: { day: string }) {
  const links = useLinks(dayUrl(day));
  if (!links || links.length === 0) return null;
  const grouped = new Set(links.map(groupKey)).size > 1 || links.some((link) => "entry" in link.to);
  return <Links links={links} title="Links of the day" grouped={grouped} />;
}
