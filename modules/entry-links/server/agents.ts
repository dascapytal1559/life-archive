// The attached links' tools at the archive's MCP door (module.ts's `agents`; the core's server/mcp/; docs/agents.md):
//
//   entry_links_attach  write  attaches web links to a day of his (its journal's) or to an entry of the calendar (a
//                              logbook entry, a film, a hangout, a workout...: the `entry` calendar_day gives each row),
//                              each with his words for it (its caption) and the page's own title when the agent knows it;
//                              answers each link's number and facts
//   entry_links_list    facts  the links of a day (its own and its entries') or of one entry
//   entry_links_remove  write  takes links out for good, by number: the undo of an attach made in error
//
// A link is what he asked to keep with something logged ("attach the youtube video link"): it belongs here, shown with
// the entry, not pasted into the entry's note. The archive never fetches a page for it: its label is his words, else the
// page's title as the agent knew it, else the site's name read from the address.

import { calendarDayOf, Clock, defineTool, Effect, isDay, isoAt, Schema, ToolRefused, UnavailableError, type ModuleAgents, type ModuleLive, type ModuleStore } from "life-archive/sdk/server.ts";
import type { EntryKey } from "life-archive/sdk/wire.ts";
import type { LinkFacts, LinkTarget } from "../wire.ts";
import { linksOf, MOST_CAPTION_CHARACTERS, MOST_LINKS, MOST_TITLE_CHARACTERS } from "./given.ts";
import { LinkStore } from "./store.ts";

const Entry = Schema.Struct({
  module: Schema.String.check(Schema.isMinLength(1)),
  origin: Schema.String.check(Schema.isMinLength(1)),
  native_id: Schema.String.check(Schema.isMinLength(1)),
}).annotate({ description: "An entry of the calendar by its key, exactly as calendar_day gives it for the row (its `entry`: module, origin and native_id)." });

const Link = Schema.Struct({
  url: Schema.String.annotate({ description: "The web address, whole, as he sent it or as you found it (\"https://www.youtube.com/watch?v=…\"): an http or https page's, one address with no whitespace in it, never one carrying a name and password or naming a sign-in key (a password, token, signature, session id or the like) in its path, query or fragment: drop that part first." }),
  caption: Schema.optionalKey(Schema.String.annotate({ description: `His words for this link ("the moons talk"), exactly as he gave them, never your own: kept as they are, shown as the link's label; at most ${MOST_CAPTION_CHARACTERS} characters. Leave it out when he said nothing of this one (on a link already attached, left out keeps its caption); give it empty (\"\") to take its caption off.` })),
  title: Schema.optionalKey(Schema.String.annotate({ description: `The page's own title, when you already know it (from the page he shared, its preview in your chat, or a page you read for him): shown when he gave no words of his own; at most ${MOST_TITLE_CHARACTERS} characters. Never guess one; the archive never fetches the page. Left out, a link already attached keeps its title; empty (\"\") takes it off.` })),
});

/** A link as the tools answer it. */
const told = (link: LinkFacts) => ({
  link: link.id,
  url: link.url,
  site: link.site,
  caption: link.caption,
  title: link.title,
  attached_at: isoAt(link.attachedAt),
  attached_by: link.attachedBy,
  to: "day" in link.to
    ? { day: link.to.day }
    : { entry: { module: link.to.entry.module, origin: link.to.entry.origin, native_id: link.to.entry.nativeId }, ...(link.to.now ? { kind: link.to.now.kind, day: link.to.now.day } : { gone: "the calendar no longer holds this entry" }) },
});

const keyOf = (entry: { module: string; origin: string; native_id: string }): EntryKey => ({ module: entry.module, origin: entry.origin, nativeId: entry.native_id });

/** The target asked for: a day or an entry, one of the two. */
function targetOf(input: { day?: string | undefined; entry?: { module: string; origin: string; native_id: string } | undefined }, nothing: string): Effect.Effect<LinkTarget, ToolRefused> {
  if ((input.day === undefined) === (input.entry === undefined)) return Effect.fail(new ToolRefused({ message: `${nothing}: give a day or an entry, one of the two` }));
  if (input.day !== undefined && !isDay(input.day)) return Effect.fail(new ToolRefused({ message: `${nothing}: day is a date, YYYY-MM-DD, not ${JSON.stringify(input.day)}` }));
  return Effect.succeed(input.day !== undefined ? { day: input.day } : { entry: keyOf(input.entry!) });
}

/** The tools, over the module's database and the calendar the core lends it. */
export function entryLinksAgents({ db, calendar }: ModuleStore & ModuleLive): ModuleAgents {
  const store = new LinkStore(db, calendar);
  /** A read or write that fails (the archive not open) as the archive's 503. */
  const reading = <T>(work: () => T): Effect.Effect<T, UnavailableError> => Effect.try({ try: work, catch: (error) => new UnavailableError(`the archive is not available: ${(error as Error).message}`) });
  return {
    about:
      "Web links attached to the owner's days and to the entries of his calendar: the video he watched, the article he read, a place's page, with his words for each. When he asks for a link to be kept with something he did (\"attach the youtube video link\"), log the thing first, then attach the link to its entry (calendar_day gives each row's `entry`) or to its day with entry_links_attach: never paste a link into an entry's note or title. He sees each in the entry's drawer and under the day on the Journal and Events pages, labelled by his words, else the page's title you gave, else the site's name; entry_links_list shows them to you.",
    tools: [
      defineTool({
        name: "entry_links_attach",
        title: "Attach links",
        description:
          `Attaches web links to a day of his (\`day\`: his journal's day, 06:00 to 06:00, an evening's after midnight belonging to the day before) or to one entry of his calendar (\`entry\`: the key calendar_day gives each row, a logbook entry, a film, a hangout, a workout, a habit done...), one of the two. This is where a link he asks to keep with something goes (\"attach the youtube video link\"), never the entry's note or title: log the thing first (logbook_add, media_log, journal_save, rituals_write...), then attach its link here. Each link is its \`url\` (http or https, whole), his \`caption\` for it when he gave words of his own (verbatim, never yours), and the page's \`title\` when you already know it (never guessed: the archive fetches no page). He sees each in the entry's drawer and under the day on the Journal and Events pages, labelled by his words, else the title, else the site's name, and opens the page from there. At most ${MOST_LINKS} a call; nothing is attached unless every link can be. The same address on the same day or entry again is the same link (\`replayed\`): a caption or title given with it replaces the one it has, one given empty (\"\") takes it off, and one left out stays. Answers each link's number and facts; entry_links_list shows them again. The undo is entry_links_remove.`,
        access: "write",
        input: {
          day: Schema.optionalKey(Schema.String.annotate({ description: "The day the links belong to, YYYY-MM-DD (his journal's day, 06:00 to 06:00). Give this or entry." })),
          entry: Schema.optionalKey(Entry),
          links: Schema.Array(Link).check(Schema.isMinLength(1)).annotate({ description: "The links, in order: each its url, with his caption and the page's title when known." }),
        },
        scope: ({ day, entry, links }) => ({ op: "entry_links_attach", ...(day === undefined ? {} : { day }), ...(entry === undefined ? {} : { module: entry.module }), links: links.length }),
        run: (input, call) =>
          Effect.gen(function* () {
            const nothing = "nothing attached";
            const target = yield* targetOf(input, nothing);
            const given = linksOf(input.links);
            if ("refused" in given) return yield* new ToolRefused({ message: `${nothing}: ${given.refused}` });
            const now = yield* Clock.currentTimeMillis;
            let day: string;
            if ("day" in target) {
              if (target.day > calendarDayOf(now)) return yield* new ToolRefused({ message: `${nothing}: ${target.day} has not begun yet` });
              day = target.day;
            } else {
              const found = yield* reading(() => store.entry(target.entry));
              if (found === null) return yield* new ToolRefused({ message: `${nothing}: the calendar holds no entry under that key; take it as calendar_day gives it for the row (its \`entry\`)` });
              if (found.row.shape !== "moment") return yield* new ToolRefused({ message: `${nothing}: that is a day's summary, not an entry; attach links of the day with \`day\`` });
              day = found.now.day;
            }
            const attached = yield* reading(() => store.attach(target, day, given.links, call.agent, now));
            return {
              attached: attached.map(({ link, replayed }) => ({ ...told(link), replayed })),
              undo: `entry_links_remove with links ${JSON.stringify(attached.map(({ link }) => link.id))}`,
              next: "He sees them in the entry's drawer and under the day on the Journal and Events pages; entry_links_list shows them to you again.",
            };
          }),
      }),
      defineTool({
        name: "entry_links_list",
        title: "The links of a day or an entry",
        description:
          "The links attached to a day (`day`: those attached to the day itself, then those of each entry on it now, and of an entry no longer on the calendar that was on it when they were attached) or to one entry of the calendar (`entry`, as calendar_day gives it), one of the two, in the order attached: each link's number, address, site, caption (his words for it; null when he gave none), the page's title (null when none was given), when and by whom it was attached, and what it is attached to.",
        access: "facts",
        input: {
          day: Schema.optionalKey(Schema.String.annotate({ description: "A day, YYYY-MM-DD. Give this or entry." })),
          entry: Schema.optionalKey(Entry),
        },
        run: (input) =>
          Effect.gen(function* () {
            const target = yield* targetOf(input, "nothing listed");
            const links = yield* reading(() => ("day" in target ? store.ofDay(target.day) : store.of(target)));
            return { links: links.map(told) };
          }),
      }),
      defineTool({
        name: "entry_links_remove",
        title: "Remove attached links",
        description:
          "Takes links out for good, by their numbers (as entry_links_attach or entry_links_list answered them): the undo of an attach made in error (the wrong link, or the wrong day or entry), only on the owner's word. To change a link's caption or title, attach the same address again with the new words; to take one off, give it empty (\"\"). Nothing is removed unless every number names a link. Answers what each was.",
        access: "write",
        input: { links: Schema.Array(Schema.Number).check(Schema.isMinLength(1)).annotate({ description: "The links' numbers." }) },
        scope: ({ links }) => ({ op: "entry_links_remove", links: links.join(",") }),
        run: ({ links }) =>
          Effect.gen(function* () {
            const found = yield* reading(() => store.byIds(links));
            const missing = links.filter((id) => !found.has(id));
            if (missing.length > 0) return yield* new ToolRefused({ message: `nothing removed: no link numbered ${[...new Set(missing)].join(", ")}` });
            const removed = yield* reading(() => store.remove(links));
            return { removed: removed.map(told) };
          }),
      }),
    ],
  };
}
