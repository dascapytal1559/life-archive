# Plans

The events on your Google calendars, copied into the archive as plans, never as things that happened, and checked against where you were: a plan is proposed as likely to have happened only when another source agrees, the evidence named. Your agents add an event you ask for to one of your calendars, through the archive's own sign-in to Google.

The captain, when he asked for it (4 December 2026): "just because something's on the calendar, it doesn't mean I actually go. So when there's multiple data pointing to it, you can be much more sure." A plan alone is a plan; a plan in Cremorne with his phone in Cremorne through it is likely.

**The archive's calendar shows only what his data confirms.** The captain (5 December 2026): "we should only include things in our archive calendar that we have verified", with a toggle to see his Google Calendar, off by default; and "going forward, show it as the dotted unproven event, but only from now on, let's not litter our history with it". So a plan is on the Events calendar as an ordinary event once two sources support it, dotted as *unproven* from the day `unprovenFrom` says (below) when nothing else does yet, and left out otherwise; the Plans chip's **All of Google Calendar** shows every plan (below, "On the calendar"). Every plan is in Events' Tables as *Plans*, with how it stands. Agents reach them at the archive's MCP door (`docs/agents.md`): `plans_to_confirm` checks the plans of some days, and the morning briefing's "Events to confirm" proposes the likely ones from it.

**When it ran is what his data says, not his calendar.** The captain (6 December 2026): "the Google calendar is really just a plan and the Google calendar events do not give legitimacy to the times. So we want to use our location for that." A plan is on the calendar from when it began for him to when it ended, by his word, else by when his location had him arrive and leave, the calendar's times kept as the plan's alone and said so where nothing else times it (below, "When it ran").

**His word wins.** What he says of a plan corrects it: the captain (5 December 2026), of a talk on his calendar his journal said he slept through, "I think the journal parsing also needs to help me correct events." The day reconcile reads his journal for it once it is filed, and an agent he tells keeps it with `plans_word` (below, "His word"). On the calendar itself, **I went** and **Did not go** in a plan's drawer say it.

**A calendar he shares may show an event only once something of his backs it.** The captain (21 December 2026), of a calendar shared with someone: "can we remove events in my shared calendar ... unless I confirm (meaning that I have photos or journals or location data to back it up)". `backedOnly` (below) names such a calendar: an event of it nothing backs is left out, never dotted, and comes back by itself once his journal, his photographs, his location, a hangout he logged or his own word backs it. Nothing is changed in Google, and **All of Google Calendar** still shows every one.

## How it fits together

- **The connector** (`connectors/google-calendar/`) asks Google's Calendar API with the read-only scope (`calendar.readonly`; the sign-in also allows adding events, below, which the connector never does), for every account signed in to, over the calendars that account owns (its own and the ones it made; never one shared with it). It reads each calendar whole the first time, then every 15 minutes what changed since (Google's sync token; when Google has forgotten it, the calendar is read whole again). Recurring events come as their single occurrences. Each event is asked for with a field mask (`api.ts`'s `EVENT_FIELDS`) that leaves out its description, its attachments, its conference link and who the others are: what is kept is its title, its place as written, its times, his own answer, how many others it names, and whether Gmail made it. An event that is cancelled, or is a working location, out of office or focus time, leaves the archive's calendar; so does one he declines.
- **The plans** (`server/db.ts`, `server/plans.ts`, `server/apply.ts`) are kept in `modules/plans/plans.sqlite` and become the calendar's rows (`plans_event`), the declined left out.
- **The rule** (`server/corroborate.ts`, below) is worked out as it is read, so a source imported later counts; what a run of the day reconcile or `plans_to_confirm` found is kept as the plan's check (`plan_check`, `server/kept.ts`), which its standing on the calendar is read from. A kept check that rested on a place since forgotten (the suburbs the day reconcile once taught by name) was dropped by a migration, and its plan is checked again as the server starts, or, while his photographs are still to come (the photos module on, a library loadable on this machine and none loaded yet), once they are (`plan_recheck`, `server/checks.ts`'s `recheckWhenPhotos`, asked again each minute for at most the SDK's `PHOTOS_WAIT_MS`, 30 minutes, the wait said in the server's log; when they have not come by then, the plans stay marked, checked as the server next starts). It asks the location history module (its `LocationNear` service) where he was, and the photos module (its `PhotoPlaces` service) when and where his photographs were taken, facts alone, never a picture. With either module off, its source says nothing, and a plan's `why` says so.
- **A plan's place** (`server/places.ts`, `server/checks.ts`'s `placeOf`): a place taught by name (`plans_place_teach`, by him or an agent on his word, kept in `plans.sqlite`) that the plan's location names as whole words, else its title does, the longest name winning (a street before its suburb); else the location's first part ("Market hall" of "Market hall, Sample Street, Sampletown") as the location history names a place: home, work, or a place Google named a visit; else the venue its words were looked up as near where he was (below).
- **A plan no name places is looked up by its words** (`server/spots.ts`, `server/venues.ts`, `server/lookup.ts`). The captain (6 December 2026), of an evening plan with no address that the archive could not match to his phone's stay at the venue: "it can take my wording or it can take the calendar's wording and do a ... Google Maps search, and tries to see if there is a [venue] within a certain radius of the photo location ... We're not teaching places, we're more setting up a system that can dynamically check places." So:
  1. a plan that has ended, not declined, that says something (a title, or a location that is no call: a link, Zoom, Meet, Teams), whose place no name above says, and that has a spot of his in its window (the location history's stays, with the name Google gave a place; a workout's last point; his photographs, with the place his library titles them by; one that was his time at home or at work finds no venue, below) is handed to the day reconcile with his words on it;
  2. the reconcile asks the archive's AI which words of its title, its location or his words name the one venue it was at ("Lampworks" of "Lampworks Winter Lanterns"; never a suburb or other area, but for a plan that lasts days, below; none when not sure); the AI is told no coordinate or time of where he was;
  3. those words are looked up first in the open places list kept on the Mac, through the places module's `PlacesByName` service (its README's "What words name near a spot"), within 250 m of each spot, with nothing asked of anyone; where it knows no such venue (or the places module is off, or its list not downloaded), on the map, OpenStreetMap's Nominatim (no account, no key), over the coarse area around each spot of his, and a venue is found where `venueNear`'s rules say: a place the words name that is one venue (never an area: a boundary, a suburb or town, a street, a kind of land) whose box lies within `LOOKUP_NEAR_M` (250 m) of a spot of his, the nearest; else a spot whose own name holds the words (his photographs' place, a place Google named), a check by itself. When the map knows the words as an area's name ("Cremorne", a suburb), only a venue named exactly those words counts (a park of the suburb's name), and no spot's own name does (a library titles photographs by suburb as often as by venue): the 6 December review's finding 11;
  4. a venue found places **that plan alone**, at its middle, near within a radius holding its box and the spot's reach, and the plan is checked again at once; nothing is taught. Each plan looked for is kept (`place_look`): the words, the venue found or none, and **the evidence in words** ("looked up "Lampworks" on OpenStreetMap: … (park), 40 m from where he was (his phone's visit 6:21 pm–9:44 pm)"), so it is asked once while its title and location read the same (and, when no venue was found, while his words on it and where he was are the same: words his journal or an agent keeps later, or a place a late source has him at, have it looked for again; a venue found stands whatever comes after); the day reconcile keeps that evidence as the plan's place source, and a plan none was found for says why in its `why`. A plan the map could not be asked about now (unreachable, refusing) is left to be asked again.

  **What leaves the machine** for a lookup: the venue's words alone and a coarse box around where he was (the 0.1-degree cell he was in, widened by a cell each side, about 30 km across), to the map; never a plan's title, his words, a time, a spot of his or anything else of his location history. Nominatim's usage policy is kept: one request a second at most across the server, the application's own User-Agent (naming no one), and every answer kept for 30 days (`place_search`), so the same words over the same area are asked once. A plan that lasts days may name a town anywhere, so its words are asked about first with no area at all, which says nothing of where he was. A testing archive looks up on a made-up map (`fixtures/madeUpMap.ts`), never the real one.
- **The sign-ins** (`connectors/google-calendar/signIns.ts`) are in the login Keychain (with the archive on a locked volume, in its sign-ins file instead, `docs/locked-volume.md`), service `life-archive-plans`, through the core's door (`server/keychain.ts`): each account's refresh token and the OAuth client. Nothing secret is anywhere else: no other file, log, argument or git.

## The rule

A plan is checked once it has ended, when he did not decline it, and when its place is found. One that is all day or longer than 12 hours (`MAX_PLAN_MS`) lasts days, and has a rule of its own (below). Any other's window is its time widened by 30 minutes each side (`SLACK_MS`).

- **Location agrees** when his iPhone's recorder or Google's Timeline has him within the place's radius in the window for at least 20 minutes (`MIN_NEAR_MS`), or half the plan when it is shorter, but never less than 5 minutes (`LEAST_NEAR_MS`), so a plan of no length is not taken on one moment.
- **Home and work never confirm a plan** (the captain, 7 December 2026; `server/homes.ts`): his time at home or at work, each moment the location history has him within 250 m (`NAMED_RADIUS_M`) of his home or his work, as Google marked them, and no farther from it than from the plan's place, is cut from his time near a plan's place before the rule reads it, as is a photograph he took so near either, and no spot of that time finds a plan's venue. A plan near either whose only time near its place was at home or at work stays a plan, saying so, and is never taken as missed for it; a drinks plan at a pub a street from home is not confirmed by his evening in, nor by a photograph of his dinner at home, while his evening at a friend's place a block from home, nearer it than home, confirms a plan there (the captain, 8 December 2026). Every plan confirmed before this rule was checked again once, and so was every plan a kept check left a plan or found elsewhere, once the cut narrowed to the moments nearer home or work than the plan's place (`server/db.ts`'s two recheck migrations: the `likely` checks, then the `plan` and `elsewhere` ones).
- **Photographs agree** when one of his own (not a screenshot, nor one an app saved) was taken in the window within the place's radius.
- A place's radius is 250 m (`NAMED_RADIUS_M`, `TAUGHT_RADIUS_M`) unless taught with its own: a building 250 m or less, a suburb a kilometre or more.
- **A plan that lasts days** (`server/days.ts`: a trip to "Otherville", a festival) is backed by one photograph of his taken in its place on any of its days, or one stretch of at least 20 minutes of his location there. Its place may be an area (a town, a park), as the map bounds it: the smallest of exactly that name he was in. **An area that holds his home never counts**, as he would be in it whatever his calendar said, nor does any while his home is not known; and his time within 250 m of home or work is cut as above. His phone is never said to be elsewhere for one: he may have gone for an hour no record covers. One that names no place is backed by his journal, a hangout or his word alone.

The verdict:

- `likely`: either agrees; the evidence is named, and one line says the plan and what agrees ("calendar: Coffee in Cremorne 3:30 pm–5:30 pm; phone: Cremorne 3:33 pm–5:19 pm").
- `elsewhere`: neither agrees, and his location history has him somewhere through the whole plan but never near the place in the window ("2.1 km from Cremorne at the closest"). The whole of it is covered when what both sources recorded (a stay, a trip Google recorded, the moment of each point) leaves no more than 15 minutes of it unrecorded at a time (`MOST_UNKNOWN_MS`; the captain, 9 December 2026): a phone that died, or a silence between two visits, says nothing of where he was, so records over only part of it leave it a plan.
- `plan`: anything else, saying why (not ended, declined, no place known by its words, no record over it, near it only briefly).

A plan is never logged as something that happened here: an agent proposes a likely one, and logs it (a hangout, an entry) only on his word, through the tool that logs that kind of thing, at when it ran (below).

### When it ran

A plan's times on his calendar are what he meant to do, never what happened (`server/times.ts`). When it began and when it ended for him are each, in this order:

1. **his word**: a time he gave, in his journal or to an agent (`plan_word`, below);
2. **his location**: when the rule's location evidence had him at the place, within the plan's window (its time widened by 30 minutes each side): the earliest moment his iPhone's recorder or Google's Timeline had him there, and the latest;
3. **the plan's own time**, kept as the plan's: the calendar's, unconfirmed.

Each end is taken apart (he may say when it ended and nothing of when it began), and a time that would put the end before the start is passed over for the next source down. **His photographs never time a plan**: a photograph says he was there, not when he came or went, so a plan only his photographs (or only his journal's word that he went, with no times) confirm keeps the plan's times, and says so: its card on the Events calendar reads *Times as planned* (or *Start as planned*, *End as planned* for one end), and its drawer *"1:30 pm–6:00 pm as planned: neither his word nor his location says when it ran"*. A plan he missed, an all-day plan and one nothing confirms keep the plan's times, as plans.

Every reader of when a plan happened reads it from there: the plan's row on the calendar (`at` and `atEnd`, with the plan's own `plannedAt` and `plannedEnd` and where each end came from, `startFrom` and `endFrom`), so the Events calendar's card, its drawer's *When it ran*, the Plans table's *When*, *Length*, *Times from*, *Planned* and *Planned length*, and `calendar_day`; `plans_to_confirm`'s `start`, `end`, `timesFrom` and `planned`, which an agent logs a hangout (`friend_map_hangout_add`) or an entry (`logbook_add`) from; and the plans the day reconcile reads (`DayPlans`' `start`, `end`, `timesFrom` and `planned`), which joins a photograph to a plan only while it ran.

His location times a plan no further than its window: when he was near the place from before the window began, or until after it ended, that end is the window's edge (a place a short walk from home can do that).

**Why this changed** (diagnosed on his archive, 6 December 2026): the rule measured when he was there (an expo planned 1:30–6:00 pm, his phone there 3:33–5:19 pm), but nothing took those times up. The earliest point the calendar's times were taken as what happened was the plan's row (`server/plans.ts`'s `planRow`, `at: plan.start, atEnd: plan.end`): a confirmed plan became an ordinary event at the calendar's times, and from that row the Events calendar's card and drawer, the Plans table, `calendar_day` and the day reconcile's events read them. Beside it, `plans_to_confirm` (`server/agents.ts`) and `DayPlans` (`server/dayPlans.ts`) answered the plan's own times as its `start` and `end`: what an agent logged a hangout or an entry from, once he confirmed one the morning briefing's "Events to confirm" proposed, and what the reconcile joined photographs to a plan by. Of the 65 plans then confirmed, each of the 11 his location confirmed stood at the calendar's times, some hours off (a market planned 8 am–1 pm that his location had him at from 12:30 pm), and the 43 his photographs alone confirmed stood at the calendar's times with nothing to say so.

## On the calendar

How a plan stands (`server/standing.ts`) is worked out from what supports it: his calendar itself (always), his journal's word that he went or his word to an agent, his location (the rule's evidence from the location history), his photographs (the rule's evidence from the photos module), and a hangout he logged that it was part of (below).

- **Confirmed**: two or more support it. An ordinary event, at when it ran (above, "When it ran"); its drawer says when it ran and how that is known, and which sources support it, each with its line.
- **Missed**: his word says he missed it, or, with no word of his that he went, the rule found him elsewhere. Left out, as it did not happen.
- **Unproven**: his calendar alone, on or after `unprovenFrom`. Dotted, its title muted.
- **Only a plan**: his calendar alone, before `unprovenFrom`, or on any day when its calendar is one `backedOnly` names. Left out, so his history holds only what happened.

A plan's standing and its sources are facts of its row (`standing`, `sources`), so the Plans table shows and filters them (*Stands*), beside when it ran and when it was planned. Its check, read for the standing, is what a run of the day reconcile (`modules/reconcile/`), `plans_to_confirm` or a place taught last found, so a plan checked by nothing yet stands on his calendar alone; a day is checked again by `npm run module -- reconcile plans <day> [--to <day>]` (the reconcile's README). **Evidence that comes late** is looked at by itself, however old the day: the service's `unbacked` says which days hold a plan that ended with nothing to back it, and the day reconcile checks a day of those again once photographs, location history, a hangout or the next day's journal comes for it.

**A plan folded into a hangout** (`server/parts.ts`, `plan_part`). The captain (6 December 2026), of an evening plan on his calendar and the hangout he logged for the same evening at the same park: "these two are if parsed correctly is the same event. And what seems correct is the hangout event is correct and the Google Calendar event should be folded in to that." The day reconcile finds which plans were the same outing as a hangout (its README's "Plans": their times overlap, and his phone or photographs were at the plan's place through the hangout, or the plan's title or location names someone at it) and keeps each here through `DayPlans`' keepParts, a span's plans made those and no others, so a day run again finds them afresh. A folded plan counts the hangout as a source (*Part of*), so it is confirmed; its row names the hangout by its key alone (the facts `partModule`, `partOrigin`, `partNativeId`; never its people's names, which the calendar names where it is read), the Plans table shows it by its kind and time as the calendar has it now (*Part of*) and the hangout's row on the calendar by the calendar's own id, and the Events calendar draws the plan inside the hangout's card (its title under the hangout's, with the Plans icon), the hangout's time and length standing, rather than as an entry of its own. With the hangouts' kind off, or the hangout gone, the plan is drawn on its own again. Its own times are kept as they were: only the drawing folds.

The Plans chip's menu on the calendar ticks **All of Google Calendar**: every plan, each in its own look, kept in the address (`plans=google`) as the calendar's other view settings are. Off, the calendar holds the confirmed and the unproven alone.

**Its setting**, `settings.json`'s `plans` (docs/settings.md's "A module's own settings"):

| Key | What | Default |
|---|---|---|
| `unprovenFrom` | The day (YYYY-MM-DD) from which a plan nothing confirms is shown dotted rather than left out. | The day the archive first read his calendar |
| `backedOnly` | The calendars whose events show only once something of his backs them, each `{ "calendar": "…", "upcoming": "…" }`: `calendar` its name or Google's id for it, `upcoming` what an event that has not ended does, `hide` (left out, the default) or `dotted` (shown dotted until it ends, then left out by itself unless backed). A name no calendar read has is said in the server's log. A calendar not named keeps the rule above. | None |
| `placeLookup` | Where the open places list on the Mac knows no such venue, the Nominatim a plan's venue is looked up on by its words (one of your own, say), or `false` for none: then no plan is placed by its words. | OpenStreetMap's own, `https://nominatim.openstreetmap.org` |

Every plan's row is made again as the server starts when a row's shape (`server/rows.ts`'s `ROWS_SHAPE`, raised with each change to the facts a row carries) `unprovenFrom` or `backedOnly` has changed since the rows were last made, so a change of a setting takes a restart. An event shown dotted until it ends is left out as it ends, with no restart.

For example, with `"plans": { "backedOnly": [{ "calendar": "Riley and Ada" }] }`, a "Choir concert" Ada put on the calendar she shares with him is not on the Events calendar until the photographs he took there, his journal's "we went to the concert" or his press of **I went** backs it; a "Dentist" of his own calendar is dotted as ever.

## His word

His word on a plan (`server/words.ts`, kept in `plans.sqlite`'s `plan_word`) is whether he went (yes, or no: he missed it, slept through it, it was called off), when it began or ended for him, or both, always with his own words, verbatim, where they came from and when he said them. It wins over the rule: `plans_to_confirm` says `went` or `missed` (the rule's evidence still given beside it, and his word as `his`), and the plan's card on the Events calendar and its row in the Plans table lead with it ("Missed: “…”"). The plan itself stays as Google has it; the times he gave are when it ran, before his location's (above, "When it ran"). The latest he said of a plan is his word on it; the earlier ones are kept. A word that gives only a time says he went, since a plan he missed did not run, whatever he said before it. What his journal says is dated by the recording it was made from, so an edit of the file later never makes an old sentence newer than what he told an agent since.

**A word is of the day the plan was on** (agreed 9 December 2026). When Google moves the plan to another day, his words on it are set aside, kept with the day they were of and not read: the plan is judged afresh on its new day, and they are his word again if it moves back. A plan given another time on the same day keeps that he went or missed it, and a time he gave that falls outside its new times is dropped. Words on a plan that moved before this rule stay in force, since which day they were of was not kept, but for his journal's, whose own day says it: those go once the plan's new day is read.

- **From his journal**: the archive's day reconcile (`modules/reconcile/`, its README) reads his journal once it is filed, with each day's plans (an all-day plan, or one that lasts days, with each of its days), and keeps what it says of them here through the module's service (`DayPlans`, `server/dayPlans.ts`): whether he went, the times he gave, and his sentences, kept only where they are found word for word in the journal. A day read again makes what his journal says of that day's plans those words and no others, but a journal read again that now says nothing of a plan never takes back a sentence that still stands in it. His journal's word counts from when he recorded it.
- **From what he tells an agent**: `plans_word` keeps it (`write:plans`), with when he said it, and `plans_word_remove` takes it back. His journal's words follow his journal and are not taken back there.
- **From the calendar**: **I went** and **Did not go** in the drawer of a plan that has begun (`viewer/Went.tsx`, `server/went.ts`), at a desk and on a phone, kept like any word of his and shown as what he pressed. **Undo** takes back the last press, and what he had said before stands again. A pressed word names no venue, so it has none looked for, and the day reconcile asks him nothing about it. To bring back an event that is left out, tick **All of Google Calendar**, open it and press **I went**. The demo shows the buttons without their working.

## Adding an event

The captain (6 December 2026), on what his agent should do next: "drafting emails and adding calendar events. yes, Albert should be able to do that", through the archive's own Google connection rather than an agent's own ("if we ever switch agents ... we don't want it to be like, oh, Neon doesn't have a connection to Gmail"). So an agent granted `write:plans` adds an event he asks for (`server/adding.ts`):

- **To which calendar**: one he owns, or one he may change the events of (a partner's he was given that right to), on any account signed in to, named by its name or its id; `plans_calendars` lists them. A name two calendars share is refused, asking for the id. An account whose calendars cannot be read now (its sign-in refused, Google unreachable) leaves the others to be added to; a calendar named that none read is, while one cannot be read, said to be perhaps that account's.
- **What**: its title, its times and his place and notes. A day, or a first and last day, for one all day; else a start and an end, each a time in the archive's time zone (`YYYY-MM-DDTHH:MM`, given to Google with the zone's name, so a time across a change of the clocks stays the time he said) or with its offset.
- **No one is told**: no one is invited, and Google is asked to send no update (`sendUpdates=none`).
- **What comes back**: an event on a calendar he owns is read back by the connector as a plan, like any other, within 15 minutes; it is a plan, never a thing that happened. One on a calendar he does not own is not read.
- **Kept and taken back**: each event added is kept in `event_added` (which calendar, its id, its title and times, which agent and when), and `plans_event_remove` takes back one of those and nothing else; one he deleted himself since is left as it is, and said so (one whose deletion's answer was lost on the way, and that is gone when asked again, counts as taken back). The call log keeps an event's times, never its title, place or notes, and a refusal as its kind alone.
- **Every one can be taken back, even when Google's answer is lost**: the archive chooses the event's id before sending it, and keeps it, not yet made, before it is sent. Asked again after an answer that never came, Google says the id is taken (409), so it is made once; and when no answer comes at all, the agent is told the event's number, which `plans_event_remove` takes back if it was made. Adding an event and taking it back are done one call at a time for each event, so two calls that overlap each answer what truly happened.
- **Only through the archive's own sign-ins**: nothing is asked of Google while the google-calendar connector is switched off in the archive's folder (a testing folder, a test's own), so a test or a trial never reaches his calendars; and nothing is added on an account signed in before adding was asked for, which says to sign in again (below).

## Its tools

| Tool | Access | What it does |
|---|---|---|
| `plans_to_confirm` | facts | The plans of some days (yesterday unless said, at most 31), each checked: verdict, why, place, evidence and its line, when it ran (`start`, `end`, `timesFrom`) and when it was planned (`planned`). What it finds is kept as each plan's check, so their standing on the calendar follows. |
| `plans_places` | facts | The places taught by name. |
| `plans_place_teach` | write | Teaches a place by name and coordinates, so every plan that names it is found there, and checks again those that have ended; answers the undo. |
| `plans_place_remove` | write | Forgets one, and checks again the plans that named it. |
| `plans_word` | write | Keeps his word on a plan as he told the agent: whether he went, when it ran for him, his words. |
| `plans_word_remove` | write | Takes back a word an agent kept. |
| `plans_calendars` | facts | His calendars an event can be added to, asked of Google: each one's account, id, name, whether he owns it and whether the sign-in allows adding events; and each account whose calendars could not be read now, with why, the others listed all the same. |
| `plans_event_add` | write | Adds an event to one of them, inviting no one; answers its number, its page and the undo. |
| `plans_event_remove` | write | Takes back an event `plans_event_add` added, and nothing else. |

## Setting it up

The module is off until switched on. A Mac is needed for the Keychain.

**Once: an OAuth client of your own**, in the [Google Cloud console](https://console.cloud.google.com). Signed in to any Google account (a project you have already does too, from step 2):

1. Make a project: https://console.cloud.google.com/projectcreate (any name).
2. Switch on the Calendar API in it: https://console.cloud.google.com/apis/library/calendar-json.googleapis.com, **Enable**.
3. Set up the consent screen: https://console.cloud.google.com/auth/overview, **Get started**; any app name, your address as the support and contact email, audience **External**.
4. At https://console.cloud.google.com/auth/audience, **Publish app**, and confirm. Do not submit it for verification. Left in *Testing*, Google ends every sign-in after 7 days; published and unverified, it lasts, with a warning page at each sign-in and at most 100 people, of which you are the only one.
5. Make the client: https://console.cloud.google.com/auth/clients, **Create client**, type **Desktop app**, **Create**, then **Download JSON**. Google shows a client's secret once: when the JSON of an old client is lost, add a new secret to it, or make another client.

**For each account**, in a terminal at the archive's checkout:

```sh
npm run module -- plans connect you@example.com --client ~/Downloads/client_secret_….json   # --client the first time alone
```

Google's page opens in your browser. On *Google hasn't verified this app*, choose the **Go to …** link (if the page shows none, open **Advanced** first): the app is your own. Allow it to see your calendars and to change their events (the second lets agents add events; leave its box unticked for reading alone). The sign-in is kept only if Google granted reading calendars, nothing beyond the two, and the account is the one named. An account signed in to before adding was asked for (before 6 December 2026) reads alone: `connect` it again to add events to it.

Then switch the module on, restart the server so it runs it, and switch the connector on:

```sh
npm run modules -- on plans
npm run archive -- enable google-calendar
```

`npm run module -- plans status` says what is signed in to, whether each account allows adding events, and what is kept, and `disconnect <address>` forgets a sign-in (take the access back at https://myaccount.google.com/connections). When Google ends a sign-in, the Sources tab says *reconnect needed*, and `connect` again mends it.

## Its files

- `wire.ts`, `events.ts`: its id, and the events its connector hands the core (a calendar, a plan, a plan gone, a calendar read whole: each plan of it the read did not give is gone).
- `connectors/google-calendar/`: the connector: `api.ts` (the Calendar API, its scopes and field mask, and adding and deleting an event), `event.ts` (Google's event as a plan), `read.ts` (the reading, its cursor and its waits), `signIns.ts`, `connect.ts` (the sign-in), `manifest.ts`, `main.ts`.
- `server/`: its database (`db.ts`), the plans as rows (`plans.ts`), what an import changes (`apply.ts`), places (`places.ts`), the rule (`corroborate.ts`), when a plan ran (`times.ts`), the rule at the services' edge and each check kept (`checks.ts`, `kept.ts`), how a plan stands (`standing.ts`), its rows made again when what they are made with changes (`rows.ts`), the plans no name places, where he was through them and their venues looked up (`spots.ts`), the map (`lookup.ts`) and the rule a venue is found by (`venues.ts`), the days a plan is on (`days.ts`), the days late evidence is looked at for (`unbacked.ts`), his word (`words.ts`), what he presses in a plan's drawer (`went.ts`, `http.ts`), the plans folded into a hangout (`parts.ts`), events added to his calendars (`adding.ts`), its service for the other modules (`dayPlans.ts`), its tools (`agents.ts`), its table (`table.ts`) and its privacy lines (`privacy.ts`).
- `settings.ts`: its settings, `unprovenFrom`, `backedOnly` and `placeLookup`.
- `services.ts`: its copies of the location history's (`LocationNear`, its stays among them), the photos module's (`PhotoPlaces`), the exercise module's (`WorkoutEnds`) and the places module's (`PlacesByName`) services, held to theirs by `shipped/modules/plans/services.test.ts`, and the service it offers (`DayPlans`: the plans of a span checked, and kept so; his journal's and an agent's words; the plans no name places, with their spots, and the places found for them).
- `calendarKind.ts`, `viewer.tsx`, `viewer/calendar.css`: its kind on the Events calendar: the confirmed and unproven by default, every plan ticked, a look for each standing. `viewer/Went.tsx`, `viewer/went.css`: the two buttons in a plan's drawer.
- `cli.ts`: `npm run module -- plans connect | status | disconnect`.
- `fixtures/`: made-up plans over the made-up town's days, one with his made-up word on it (`plans.ts`), the made-up town's map a testing archive looks venues up on (`madeUpMap.ts`), and a fake Google for the connector's and the added events' tests (`fakeGoogle.ts`).
- `demo.ts`: its part of a demo.

## Trying it

```sh
npx vitest run modules/plans shipped/modules/plans
npm run testing-data -- /tmp/life-archive-plans
LIFE_ARCHIVE_DATA=/tmp/life-archive-plans LIFE_ARCHIVE_URL=http://127.0.0.1:4651 npm start
```

The shipped set's test (`shipped/modules/plans/corroboration.test.ts`) runs the rule over the location history's own made-up days: the picnic and the groceries likely, the dentist elsewhere.

## What it does not do yet

- A likely plan is proposed, not logged: confirming one into a hangout or an entry is the next step.
- A plan is folded into a hangout alone: not into a call (a plan's calls are seconds long beside it, never the outing) or a workout (a run club's plan and the run he logged could be, someday).
- A plan is folded only when a run of the day reconcile finds it so: a day it has not run since 6 December 2026 holds its plans and hangouts apart until `npm run module -- reconcile plans <day> [--to <day>]` runs it.
- A dry run of the day reconcile shows his journal's word on a plan, but the times it gives the plan's event are those of its row before that word is kept.
- His word corrects whether he went and when it ran for him; a plan he says moved somewhere else, or was something else, keeps Google's title and place.
- Only calendars an account owns are read; one shared with it (a partner's, a team's) is not, even one an agent added an event to.
- An event is added, and taken back, but never changed: an agent changes one by taking it back and adding it again. No one is invited to one.
- A venue is looked up only near where he was through its plan, so a plan he was not at, with no name known, stays unplaced, and its standing says nothing of it being elsewhere.
- A dry run of the day reconcile says which words it would look a plan's venue up by, not what the map finds for them.
- A venue neither the open places list nor OpenStreetMap holds is found only by a spot's own name (his photographs' place, a place Google named).
- With the reconcile's nightly job off, a plan is checked only when a day is run by hand, `plans_to_confirm` asks, or a place it names is taught.
