# Attached links

Web links attached to the owner's days and to anything on their calendar: the video they watched, the article they
read, a place's page. The owner asks an agent to keep a link with something they did ("attach the youtube video link"),
and the agent attaches it through the archive's MCP door, with the owner's own words for it. The owner sees each in the
entry's drawer on the Events calendar, and under the day on the Journal page and on the Events calendar's day; a press
opens the page.

It is unfinished, so off in a new archive (`"modules": {"entry-links": true}` in `settings.json` switches it on, or
`"pages": "all"`).

## Attaching links (agents)

An agent whose key is granted `write:entry-links` (`npm run archive -- mcp key grant <agent> write:entry-links`) calls
`entry_links_attach` with:

- **what they are attached to**, one of two: `day`, a day of the owner's (his journal's day, 06:00 to 06:00), or `entry`,
  one entry of the calendar by its key, exactly as `calendar_day` gives it for each row (`{ "module": "logbook",
  "origin": "logbook", "native_id": "entry/7" }`);
- **the links**, each its `url` (an http or https page's, whole), its `caption`, the owner's own words for it, kept
  verbatim (only the whitespace around them taken off, at most 2000 characters), and its `title`, the page's own title
  when the agent already knows it (from the page he shared or its preview in the chat; at most 500 characters). The
  archive never fetches a page, for a title or anything else.

```json
{ "entry": { "module": "logbook", "origin": "logbook", "native_id": "entry/7" }, "links": [
  { "url": "https://www.example.com/watch?v=made-up-moon-talk", "title": "A made-up talk on icy moons" }
] }
```

Something not logged yet is logged first (`logbook_add`, `media_log`, `journal_save`, `rituals_write`...), then its
link attached to its entry or its day: a link the owner asks to keep goes here, never pasted into an entry's note or
title. The same address attached again to the same day or entry is the same link (`replayed`), which is how a link's
words are changed: a caption or title given with it replaces the one it has, one given empty (`""`) takes it off, and
one left out stays. The answer is each link's number and facts;
`entry_links_list` lists a day's or an entry's; `entry_links_remove` takes links out for good, on the owner's word (the
undo of an attach made in error).

What it refuses, attaching nothing: an address that is not a web page's (`javascript:`, `data:`, `file:`, `mailto:`), one
with whitespace or a control character inside it (two addresses run together), one carrying a name and password of its
own, one naming a sign-in key for a value (`name=value`) in a path segment's parameters, its query or its fragment, a bare anchor such as `#session` kept (`?pwd=`, `?passcode=`, `?sid=`, `?session=`, `?otp=`, `?ticket=`, `#access_token=`, `;jsessionid=`, a signed address's `X-Amz-Signature`;
any name, or bracketed part of one, ending in token, secret, password, passwd, signature, key, sessionid or sessid (`PHPSESSID`), and the names in `server/given.ts`'s `SIGN_IN_KEYS` (pwd, pw, pass, passcode, auth, authorization, authcode, jwt, sig, sid, session, otp, credential, credentials, ticket, hmac and X-Amz-Credential), however cased or joined with `-` or `_`), one over 2048 characters, words holding a control character, the same address twice in a call, more than 20 in a
call, an entry the calendar does not hold, a day's summary in place of an entry, and a day still to come.

## How the owner sees them

Each link is a row, labelled by his words, else the page's title the agent gave, else the site's name read from the
address (`youtube.com`), with the site (and the title, under his words) beside it. A press opens the page in the
browser, outside the archive (on a home-screen app, Safari), with no referrer, so the site never learns the archive's
address. A day's links are grouped by what they are attached to: the day itself, then each entry on it, named by its
kind and time.

## Where they are kept

`modules/entry-links/entry-links.sqlite` of the archive's folder: each link's address, caption, title, when and by
whom it was attached, and what it is attached to. A link attached to an entry is kept by the entry's key in the
calendar, as the attached photos are (`modules/entry-photos/`), which stays the row's however the calendar is built
again; where the entry is now (its day) is read from the calendar each time (the SDK's `calendarPlace`), so an entry
moved to another day takes its links with it, and the links of an entry no longer on the calendar stay on the day it
was on when they were attached, so they can still be found and removed. The module pushes nothing into the calendar.

An entry erased for good takes its links with it (`module.ts`'s `rowsErased`, `server/store.ts`'s `entriesErased`), as it
does its photos: each goes, his caption among it, overwritten and the WAL checkpointed, so a later entry given the key
starts with none. An entry erased while the module is off or broken is not told to it, so its links stay under its key.
A link marked with when its entry was erased (`entry_erased_at`), as erases kept it for some hours on 22 December 2026 in place of the delete,
goes by that key no longer.

## Privacy

Open but its caption (`server/privacy.ts`, written into `docs/privacy.md`): a link he asks to keep with something he did
is part of the index of what happened, as his films and books are; his words for it are his own writing, held back
from anything public, as the logbook's notes are. The call log keeps a write by its op, never an address, a
caption or a title.

## Its files

- `module.ts`: what it declares to the core.
- `wire.ts`: its routes and the shapes both halves share.
- `server/given.ts`: a link as an agent hands it over, and what is refused.
- `server/store.ts`: its database: attach, list, remove, delete an erased entry's; where an entry is now.
- `server/agents.ts`: its three tools at the door.
- `server/http.ts`: its routes for the archive's pages.
- `server/privacy.ts`: its lines of the privacy policy.
- `server/demoRecord.ts`, `demo.ts`: its part of the static demo.
- `fixtures/links.ts`: made-up links (example.com and example.org pages) for the testing data and the tests.
- `viewer.tsx`, `viewer/AttachedLinks.tsx`, `viewer/links.css`: its page half, drawn beside an entry and a day
  (`sdk/viewer.ts`'s `alongside`).
