// The attached links' lines of the privacy policy (sdk/server.ts's ModulePrivacy; the core's policy is
// server/privacy/policy.ts, and docs/privacy.md is them all). A link the owner asks his agent to keep with something
// he did (a video he watched, an article he read) is open to public, as the rest of the index of what happened is: his
// films and books are, and so are the facts of what it is attached to. His words for it (its caption) are his own
// writing, held back from anything public, as the logbook's and media's notes are.

import type { ModulePrivacy } from "life-archive/sdk/server.ts";

export const ENTRY_LINKS_PRIVACY: ModulePrivacy = {
  heldBack: [
    "the attached links' captions (`modules/entry-links/entry-links.sqlite`'s `link.caption`): the owner's own words for a link, as he gave them",
  ],
  open: [
    "the attached links' records (`modules/entry-links/entry-links.sqlite`) but their captions: each link's number, its web address, the page's own title as the agent that attached it knew it, when it was attached and by which agent, and what it is attached to: a day, or an entry of the calendar by its key there (module, origin and the source's own id), and when that entry was erased",
  ],
  guards: [
    "the links are answered to the archive's own pages (`GET /life-archive/api/m/entry-links/day` and `/entry`) and to every key at the agents' door (`entry_links_list`); a write's call is kept in the call log by its op, day or module and how many links (a removal's by their numbers), never an address, a caption or a title; an address naming a sign-in key in its path, query or fragment is refused, never kept; the archive's server never fetches a linked page, and the page opens one with no referrer, so the site linked never learns the archive's address",
  ],
};
