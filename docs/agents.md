# Agents: the MCP door

The archive answers agents directly, as an [MCP](https://modelcontextprotocol.io) server, so any agent that speaks MCP
(Claude Code, Codex, Grok's command line, Grok Bot, one written next year) connects with one line: the archive's
address and a key of its own. It needs no path to this checkout and no copy of any instructions: its first call,
`start_here`, answers what the archive holds today, what each tool does, what its key may do and the rules, made fresh
from the modules switched on. Switch a module on, and every agent sees its tools on its next call.

The code is `server/mcp/` (the door, the keys, the guide and the core's own tools) and each module's `agents` in its
`module.ts` (see "How a module adds tools"). The core's own part holds the calendar alone: what `start_here` says of it
(`server/mcp/door.ts`'s `coreAbout`, which names what each kind that is on says it adds) is the archive's own calendar as the Events calendar shows it: what each module that is
on adds to it.

## Where it answers

The door is `/life-archive/mcp` on the archive's own server, beside the viewer, so it is reached wherever the viewer is:

- on the machine itself: `http://127.0.0.1:4650/life-archive/mcp` (the port `LIFE_ARCHIVE_URL` names);
- from another of your devices, through Tailscale Serve's mount of `/life-archive`:
  `https://<machine>.<tailnet>.ts.net/life-archive/mcp`, the name in `LIFE_ARCHIVE_ALLOWED_HOSTS` (SETUP.md's "Keep it
  running").

An archive on a locked volume answers 503 there while it is locked, saying so and where to unlock it (docs/locked-volume.md).

It speaks Streamable HTTP, statelessly, in both the 2026-07-28 protocol and the 2025 ones before it (Grok's command
line connects with the first; a client that has not moved to it yet, with the second), through the official TypeScript SDK
(`@modelcontextprotocol/server` and `@modelcontextprotocol/node`). Each request is answered by a server made for its
key, so one restart of the archive never leaves an agent with a session to lose.

## Two locks

- **The outer lock is the server's own**: it answers only on 127.0.0.1, only to a Host name it admits (localhost and
  `LIFE_ARCHIVE_ALLOWED_HOSTS`), and the tailnet decides who reaches that name. A request with a browser's `Origin` from
  another site is refused (403), so no web page can reach the door from a browser on your network.
- **The inner lock is the key**: every request carries `Authorization: Bearer <key>`, and one without a key, or with a
  key that is not one of the archive's, is refused (401). A key says which agent is calling and what it may do.

## Keys and grants

Each agent has a key of its own, made on the machine with the archive's command, printed once and kept only as its
SHA-256 in the core's database (`core.sqlite`, table `mcp_key`), never in git:

```sh
npm run archive -- mcp key add claude-code                       # reads only
npm run archive -- mcp key add g --grant write:rituals
npm run archive -- mcp key list
npm run archive -- mcp key grant codex write:logbook             # and ungrant to take it back
npm run archive -- mcp key replace g                             # a new key; the old one stops at once
npm run archive -- mcp key remove g
npm run archive -- mcp calls --agent g --last 20
```

What a key may do follows the privacy policy's tiers (`docs/privacy.md`):

| Access | What | Who |
| --- | --- | --- |
| **facts** | a read of the personal and open-to-public tiers, everything but the owner's messages with other people and the pictures of his camera roll: what is known of each photo (`photos_facts`), names, times, counts, statuses and the calendar's titles, and the owner's own words too (a report's words, a check's text, a note, a journal, an inspiration whole), read directly: no approval, no reason asked, no second model in between | every key |
| **content** | a read of the sensitive tier, the owner's messages with other people and the pictures of his camera roll: exactly the messages he approved (`friend_map_messages_content`) and exactly the photos he approved (`photos_pictures_content`) | a key granted `content`, or `content:<module>` for one module |
| **write** | a change to a store, such as a habit logged | a key granted `write`, or `write:<module>` |

A key sees only the tools it may call; `start_here` lists the rest, each with the grant it needs. Every key also sees
`call_tool`, which inspects (given `name` alone) or calls (given `name` and `arguments`) any tool of the door through
the same live grant check, input validation, trail and call log as a direct call, so a grant added while a session is
open works straight away without refreshing the client's tool list. A content tool
takes `why`, the owner's own words for what they asked the agent for, and every content call is kept in the trail of
content reads (`npm run archive -- content-log`: surface `mcp`, the reader the key's agent). A few facts tools keep
their reads in the trail too (a journal's day, an attached photo's picture, a look back over his conversations with
agents), as a record that never gates one, with `why` when the agent gives it. Every call, of any
tool, is kept in the call log (below). A change to a key counts at once, with no restart, in open sessions too (through
`call_tool` until the client refreshes its tool list).

### Telling tools apart

A guard in front of an agent (a hook that asks the owner before some calls, say) sees the name of the tool an agent
calls, with the MCP client's prefix before it (`mcp__life-archive__logbook_remove`), and the two kinds it asks about are
said by that name, for every tool, those added later among them (`server/mcp/tool.ts`'s `CONTENT_TOOL`,
`ERASING_TOOL` and `toolKindProblem`):

- **A content tool's name ends in `_content`**, and no other's does: `friend_map_messages_content` and `photos_pictures_content` are the two today.
- **A tool that takes something out of the archive ends in `_remove`**: a record, the owner's words or a file, whether
  nothing is kept of it (`logbook_remove`) or only its history (`rituals_remove`); its description says which. It is a
  write, no other tool's name ends so, no tool's ends in another word for it (`_delete`, `_forget`, `_clear`, ...), and
  none takes a removal among other requests (rituals' removals are `rituals_remove`'s, never `rituals_write`'s). A write
  that changes something in place keeps what it changed (a record of edits, a history) or answers it as its undo. A
  tool may take back what that same tool made (`location_history_counts` taking back his word that a trip was a ride takes
  out the workout that word wrote): that is its own undo, not a removal. A guard that reads MCP's own hints sees each `_remove` tool with `destructiveHint` true (`server/mcp/http.ts`).
- **A write whose effect outside the archive cannot be taken back** says so by MCP's `destructiveHint` too, though it
  takes nothing out of the archive and keeps its own name: a tool defined with `destructive: true`, which only a write
  may be (`purchases_cancel`, which cancels a purchase at Link). So `destructiveHint` is true for each `_remove` tool
  and each of these, and for no other leaf tool.
- **`call_tool` reaches any granted tool by name**, so it is annotated with `readOnlyHint: false` and `destructiveHint: true`, never as read-only. A guard or client with per-tool permission rules that distinguishes `_content`, `_remove`, or write tools by name must cover `call_tool` (either prompting on it or checking its `name` argument against the same rules).

`shipped/server/mcp/toolKinds.test.ts` holds every tool of the core and of the modules this repository ships to this,
with each write tool placed by hand as one that takes something out, one whose effect outside cannot be taken back, or
neither, and checks each one's hints as the door lists them against that, so a new one is placed by its author. A
module whose tool's name breaks the rule is refused as it starts (`server/modules/compose.ts`), a private one too, which
its author sees the first time it is started.

## Connecting an agent

Every example below uses a made-up key; use the one `mcp key add` printed, and keep it out of any file you commit.

**Claude Code**:

```sh
claude mcp add --transport http life-archive http://127.0.0.1:4650/life-archive/mcp \
  --header "Authorization: Bearer la_mcp_EXAMPLEexampleEXAMPLEexampleEXAMPLE00000"
```

**Codex**, with the key in an environment variable it reads (`~/.codex/config.toml` gets the server):

```sh
codex mcp add life-archive --url http://127.0.0.1:4650/life-archive/mcp --bearer-token-env-var LIFE_ARCHIVE_MCP_KEY
export LIFE_ARCHIVE_MCP_KEY=la_mcp_EXAMPLEexampleEXAMPLEexampleEXAMPLE00000
```

**Grok's command line**:

```sh
grok mcp add --transport http life-archive http://127.0.0.1:4650/life-archive/mcp \
  --header "Authorization: Bearer la_mcp_EXAMPLEexampleEXAMPLEexampleEXAMPLE00000"
grok mcp doctor        # handshake OK, and the tools it found
```

**Grok Bot, or any app with an MCP settings page**: a server of type HTTP (Streamable HTTP) at the address above,
with the header `Authorization: Bearer <key>`. As JSON, for an app that takes one:

```json
{ "mcpServers": { "life-archive": { "type": "http", "url": "http://127.0.0.1:4650/life-archive/mcp", "headers": { "Authorization": "Bearer la_mcp_EXAMPLEexampleEXAMPLEexampleEXAMPLE00000" } } } }
```

**Anything with a shell**, no MCP needed: the door is stateless, so one POST is one call.

```sh
curl -s http://127.0.0.1:4650/life-archive/mcp -H "Authorization: Bearer $LIFE_ARCHIVE_MCP_KEY" \
  -H 'content-type: application/json' -H 'accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"start_here","arguments":{}}}'
```

From another device, use the tailnet address in place of `http://127.0.0.1:4650`.

## The tools

| Tool | Part | Access | What it answers |
| --- | --- | --- | --- |
| `start_here` | core | facts | the guide: what the archive holds, every tool and what it needs, this key's grants, the rules (also the resource `life-archive://start-here`) |
| `calendar_day` | core | facts | one day, 06:00 to 06:00 until its night's sleep is in and then to when he fell asleep or woke (events.md's "When a day ends"), as the Events calendar shows it, of the modules that are on: each kind's own words of the day (messages and with whom, friend map's; AI usage, the AI usage module's: the tokens the AI processed, the prompts the owner sent it, never its replies, and his button clicks on Infinitary's cards; rituals) and the rows of each table on of a kind with cards (each call, hangout, agent session, workout, habit done, logbook entry, film and book: one with no time on its own date, one over several days on each of its dates), each with its `entry`, its key in the calendar (module, origin and native_id), which a tool that attaches something to an entry takes as it is; a module off, its rows and tables are not in it; the core has no table of its own |
| `call_tool` | core | open (enforces inner tool's grant) | inspects any loaded tool by `name` alone (description, live grant status, annotations and input schema) or calls it with `name` and `arguments` through the same grant check, input validation, trail and call log as a direct call, so a grant added while a session is open works straight away without refreshing the client's tool list; refuses to call itself |
| `rituals_status` | rituals | facts | a ritual day's standing (today's unless named): each habit's status and how it is known, the required checks by id, whether the ritual is complete |
| `rituals_help` | rituals | facts | ritualctl's requests with templates, and rituals' logging rules |
| `rituals_read` | rituals | facts | any read request ritualctl answers, whole (a checklist with its items' words, workouts with their details) |
| `rituals_write` | rituals | write | any write request ritualctl answers that takes nothing out (`ritual_put`, `workout_add`, `attachment_check`, `correct`, ...), with its acknowledgement's facts alone (the record's id or date, its revision, whether it replayed): the record itself is read back through `rituals_read` |
| `rituals_remove` | rituals | write | ritualctl's removals alone (`habit_event_remove`, `target_entry_remove`, `attachment_remove`, `habit_remove`), each as rituals' rules allow it: the record taken out of his rituals, kept only in its history; answered as `rituals_write` answers |
| `exercise_activities` | exercise | facts | the activities over a range of days: when, the sport, how far and long, what recorded it, minutes in zone 2, when cannabis was logged on a walk (`cannabisLoggedAt`), his note on it (the Workouts table's Note) and, for one logged in Rituals, its title and his words there (`ritualsTitle`, `ritualsWords`) |
| `exercise_pillars` | exercise | facts | a week's five pillars (Strength Training, Low Intensity Cardio, High Intensity Cardio, Mobility & Flexibility, Balance), as Fitness's Bryan Johnson tab counts them, each against its target |
| `inspirations_save` | inspirations | write | saves a link with the owner's caption verbatim, as the share sheet does (the same thing again is the same item, the new words added): the item's number, whether it is new |
| `inspirations_fetch` | inspirations | write | has the visits' host (this Mac unless set; an X post, FxTwitter) fetch what an item's link shows (the post's author and words, its pictures or a video's frames, its sound transcribed and, for music or other sounds, described with the track the post names, both on this Mac), kept apart from the owner's words: what it got, as facts (`complete`, each part `missing` with why and its cause, and `transcribed`: words, or "no words" for a sound with nothing to hear), or that it is still running when it outlasts the call's 40 s wait (call again to wait for the same fetch; one done is not repeated unless `again`) |
| `inspirations_read` | inspirations | facts | an item whole (caption, tags, the AI's tags, saves, what was fetched and how a fetch still going or failed stands, the agent's description and words), then its fetched pictures as images |
| `inspirations_read_post` | inspirations | facts | reads a social post or web page by link through the same fetch as `inspirations_fetch` (X posts through FxTwitter, other sites through the visits' host's logged-out browser) without saving anything to Inspirations: its author, words, transcript, sound and pictures or video frames as images; a link already saved and fetched in Inspirations is answered from what is kept there, unchanged; refuses non-http/https links and links to this computer or a private network; working files are removed as soon as the fetch finishes and temporary reads stay in server memory for 15 minutes; waits about 40 s at most and answers `running`/`waiting` for slow fetches (call again with the same link to wait for that same fetch) |
| `inspirations_describe` | inspirations | write | keeps the agent's description of an item and up to twelve suggested words, apart from the owner's caption and tags |
| `inspirations_feel` | inspirations | facts | a feeling search over the owner's items, the Map tab's own (the words embedded on this Mac): the nearest items, best first (10 unless asked, at most 30), each with its number, link, name, author, the owner's caption, its description, its cluster and score, and every cluster with its size; never what was fetched |
| `inspirations_download` | inspirations | write | a post's media downloaded as files for the owner when he wants the video or pictures themselves (an X, Instagram, TikTok or YouTube post, or a page with a video), every site visit on the visits' host by its yt-dlp (an X post's from the media links FxTwitter gives, on this Mac), signed in to nothing: each file's path on this Mac, its link on the archive's own address and its tailnet one for his phone, its size and a video's length; kept a week and no record of the archive's (`inspirations_save` keeps a post); or its reason when it cannot be (`deleted`, `private`, `login-wall`, `no-media`, `unsupported`, `failed`), never worked around; still `running` past the call's 40 s wait, as `inspirations_fetch` is |
| `friend_map_people` | friend-map | facts | who a name names, as the owner says it (a name, an alias, an account's name or handle; or a number, `#12`): the person, or the candidates; each with their names, tags, whether archived, their accounts (number, platform, display name, whether it carries calls, how many messages), their calls in all, and the account a call with them on the `platform` given (else their usual) goes on (`callAccount`, or null with `noCallAccount` saying why), and his `note` on them and his `drafts` to them; never a message |
| `friend_map_catch_ups` | friend-map | facts | the owner's hangouts with one `person` (by number) or anyone's over some days (`from`, `to`; with no person, the last 30 days unless given), latest first: each one's number, day, start, hours, trip, who was there and how involved, how many more unnamed, and his `note` on it; with a person, their calls too (day, start, minutes, app, answered, logged by him, his `note`); at most `limit` of each (50 unless said, 200 at most) |
| `friend_map_messages` | friend-map | facts | the facts of the messages between the owner and one `person` (by number) over some days (`from`, `to`, the archive's calendar days), oldest first: each one's number, app, chat, sender, time, type, how long its text is, its files' kinds and who reacted (each reaction's account); never a word, an emoji or a file: what an agent lists to the owner to ask him to approve a read; at most `limit` (200), with `more` |
| `friend_map_messages_content` | friend-map | content | exactly the messages the owner named or approved, by number (`messages`, at most 200), and the reactions he approved (`reactions`, each `{message, account}`, as `friend_map_messages` lists them, answered with their emoji alone), as `npm run archive -- read-messages` reads them: each message's text, sender, time, chat and files' kinds; nothing at all when any number names nothing; `why`, his approval in his words, and the trail keep every call |
| `friend_map_call_add` | friend-map | write | logs a call the owner had, as `npm run archive -- call add` does: people by number (or a name that names one person), a start (day and time in the archive's time zone) and its length or end (an end not after the start is the next day's), on a platform or accounts, always on an account of each person's (someone with none on the platform is refused by name, never logged on no account), how involved anyone was (`involvement`, 0 to 100, 100 unless said); nothing logged unless every name names one person (else it answers the candidates); answers the call's facts and the changeset that undoes it |
| `friend_map_hangout_add` | friend-map | write | logs a hangout (time in person), as `npm run archive -- catch-up add` does: people by name or number, a day (today or before), a start if said, and hours or an end (an end not after the start is the next day's), how many more were there unnamed (`others`), how involved anyone was (`involvement`), or a trip over several days (`until`, `end`, `private`); nothing logged unless every name names one person (else it answers the candidates); answers the hangout's facts and the changeset that undoes it |
| `friend_map_person_add` | friend-map | write | adds someone the owner knows offline, with no accounts yet, as `npm run archive -- person new` does (a name, optionally a location, tags and a note), so a call or hangout with someone new can be logged next; refused, naming them, when someone already has that name or alias, unless `anyway`; answers the new person's number and the changeset that undoes it |
| `friend_map_account_add` | friend-map | write | adds an account no import has brought yet to someone, by number, as `npm run archive -- person account-add` does, only on the owner's word: a platform that carries calls and the handle he gives (a phone number, an email or a username), linked by him, so a call with them there is logged on it next; refused, naming whose, for an account already here; answers the account's number and the changeset that undoes it |
| `journal_read` | journal | facts | a day of the owner's journal (`day`, his ritual day, closing at 06:00 the next morning, or where that morning's sleep closed it) as the Journal page opens it: its clean entry and when it was written, and its raw sources (each one's id, kind, start, label, length, whether the entry cites it, its transcripts by file), with `transcripts` each transcript's words too; never a recording's sound; kept in the trail of content reads with `why` when given |
| `journal_save` | journal | write | saves a journal entry the owner wrote or dictated to an agent, verbatim, as rituals' journal contract has every assistant save one: `raw/<day>/<source id>.md` in the vault's Journals/ with its `journal-source-v1` record, on his ritual day (closing at 06:00 the next morning, or where that morning's sleep closed it); the same entry again replays, other words under its id are refused; answers where it went, never the words |
| `health_records` | health | facts | lists and searches the owner's medical record as the Medical record page shows it, newest first: each lab's result (value and unit as printed, the range it was judged by and the lab's own, its status, system and lab), each scan's, the physical assessments' numbers, the measurements he took, immunisations, medicines, Medicare's services and PBS items, and the documents of the health exports; by any of some words where a word begins (in a record's names, or in a document's text, read from its PDF as the import reads it, with the matching lines and their page), by kind and by days; every record with its day and the files it was read from |
| `health_document` | health | facts | one document of the health exports whole, as its text reads, page by page (or one page), with its day, lab and how the archive read it; nothing outside the exports' documents |
| `health_measurement_add` | health | write | logs what the owner measured himself (a weight, a blood pressure's two numbers, a glucose) as results of the Medical record page's tests in their units, on a day and at a time if said, judged on the page from "Self-measured"; nothing logged unless every test names one test and every unit is its test's; answers the measurements' numbers (never a value) and `npm run module -- health measured remove <n ...>`, which takes them out |
| `health_document_file` | health | write | files a health document the owner handed the agent (a PDF or a picture, by its path on the archive's machine: a clinic's sheet, a letter, a photo of a dosing sheet), copied byte for byte into `platform-exports/health-documents/`, with its source, date, kind and notes that are no result; the same file again is the same document; never a file of a place of the sensitive tier (the archive's own folder, a Photos library, the Mac's messages, an iPhone backup or the bridge rig's data, refused in the same words whether a file is there or not), nor one whose bytes are an export PDF whose results are read into the record already; attached to a filed result or treatment when asked; answers its number and the undo |
| `health_results_add` | health | write | adds the results transcribed from a filed document, each a catalogue test's (a skin prick's wheal in mm among them) or one the catalogue lacks under its printed name, exactly as printed, with the document's reference, notes, an uncertain reading marked with why, and a doctor's stated chance immunotherapy would succeed; nothing added unless every test names one test and every unit is its test's; answers the results' numbers (never a value) and the undo |
| `health_treatment_add` | health | write | records a treatment that answers results (its system, the tests it answers, what it is, since when), with filed documents attached; the Medical record page shows its results as under treatment; answers its number and the undo |
| `sleep_nights` | sleep | facts | the nights the owner's sleep tracker (Eight Sleep) recorded, newest first, over a range of days (the last 14 unless asked), sessions he was out of bed less than two hours between as one night (a doze of ten minutes or less parted from the rest of the night by half an hour or more out of bed sets neither when he fell asleep nor when he woke), and naps (under three hours asleep) among them, marked `nap`: each one's day (the evening he went to bed), when he went to bed, fell asleep, woke and got up, its minutes asleep and in each stage, its score when the tracker gave one, heart rate, HRV (RMSSD), breathing, the room's and bed's temperature, tosses and turns and snoring (the latest nights, read from the tracker's connector, have its own one figure for heart rate and HRV, `nightlyHeartRate` and `nightlyHrvMs`, never to be averaged with the others, and no score, temperatures or tosses and turns until an export brings them) |
| `location_history_range` | location-history | facts | where the owner was over a span of up to a week (seven archive days, however long a day the clocks change on; a day, a time or an instant at each end; today unless said), each visit and trip it overlaps whole, with its true start and end, both ends and all its length (`startsBefore` and `endsAfter` say when it began before the span or lasts past it), from two sources kept apart: Google Maps' Timeline, each archive day read from the export the precedence rule picks (its visits with the place's name, Home or Work as Google marks them, its address and Google's confidence; its trips with their mode, distance and both ends; its path points), and the iPhone recorder's points (with their accuracy, and their speed, direction and height where iOS gave them) and visits (arrival and departure, and the span they cover while no departure is known), its rough fixes apart, and the trips between its visits, which the phone never records and the archive works out as it reads (each by a stable `trip-from-<visit id>` a time's `timeSource` names, its start and end, both ends, its length along the fixes (one that jumps away and back within seconds left out), its mode with where it came from: a workout over it, else in a vehicle when it went too fast to be a walk, whatever the phone called it, else what the phone called it, else its slow speed, else unknown, with what the phone called it (`phone`) and the workout over it; one still open while no visit follows); with `motion: true`, what the phone's own motion says he was doing, place or no place: intervals of walking, running, cycling, in a vehicle or `no movement named` (a stop, most of which the phone names nothing, or a ride it never named), each with the seconds of each activity it said, how sure, and its length along the fixes or, of no movement, how far apart its start and end lie, flickers of under two minutes joined, the seconds it raised several at once (`together`: a vehicle standing still), the latest change marked `open`, and what the phone recorded nothing of said to be a `gap`, the first 200 when there are more; his steps, metres and floors over the span, with how much of it the step counter covers, and its intervals with `steps: true`; with `diary: true`, the phone's own log of tracking and sending and how long location ran at each accuracy; each with its time as its source wrote it, its offset with it, and its coordinates; how far each source reaches yet; and, for each place asked about (by coordinates the agent gives, the archive having no geocoder, or by home, work or a name Google gave a visit, with a radius), when each source was near it: each run of moments within the radius with the moment before and after it, so he reached it between `before` and `first` and left it between `last` and `after`, and the moment closest to it; lists of points over 500 thinned evenly, or left out with `points: false` |
| `location_history_walks` | location-history | facts | his walks and rides that began over a span of up to a month (today's archive day and the six before unless said), oldest first: each walk the phone's motion shows, and each trip he said he rode; with its `record`, whether it is a walk or a ride, how it stands (`written`: a workout of his; `asked`: the phone says he walked and kept too few locations to say it took him anywhere, so his calendar asks; `neither`: he said it was no walk), whether by his word, its start, end, minutes, metres and points, its stops of four minutes or more, each `named` where its place is sure, with what named it (`namedBy`: `him`, his word; `before`, his word on another stop there; `places`, the one place the open list has there; null for Home, Work or no name), and each end's coordinates with its name; refused while the exercise module is off |
| `location_history_rode` | location-history | write | a ride to a place, when he says he rode there: the trip there and the trip back, each a ride of his however short, from one sentence (never asking whether he rode back, or what vehicle a trip was), or one leg when he says only that; the place by home, work, a name Google gave a visit, or coordinates, found among the places his phone stayed at that day; said while he is still there, the leg back is written as he arrives; answers each leg's record and workout, a leg a device had logged already (left as it is) and the undo; refused, with the day's trips by record and time, when his phone kept no stay there that day or more than one |
| `location_history_counts` | location-history | write | his word on up to 20 walks and trips by `record`, only on his word: `walk` or `ride` writes each as that workout, `neither` takes a walk off his calendar for good, `unsaid` takes his word back; all or none; answers each one's word before and after, the workout written and the undo |
| `location_history_stop_places` | location-history | facts | the places one stop of a walk could have been at, for him to choose from: up to a dozen of the open places list kept on this Mac, each with its name, what it is and how many metres off, a market or mall it may be in first, then the nearest; none when his phone kept no place for the stop |
| `location_history_stop_name` | location-history | write | his word on where one stop of a walk was, only on his word: `place` with its name, `nowhere` (no place with a name) or `unsaid` (his word taken back); every other stop at the same spot takes the name too; it fills no entry's Where; answers the stop as it is now and the undo |
| `logbook_add` | logbook | write | logs a one-off thing no other tool keeps (an appointment, a flight, a day out alone, a note on a day), or with `kind` `coffee` a coffee he had (the calendar's Coffee, with a cup), or with `kind` `meal` a meal (the calendar's Meals, with a plate, fork and knife) when he tells of a meal, logged at once (the night's day reconcile joins its photos to it; below): what it was in a few words (a label, on the calendar as a title is), a day, a time if said, an end or a last day, and his note (content, never on the calendar or answered); answers the entry's number; or with `kind` `medical_reporting` a report of symptoms, never on the calendar: his whole words verbatim as its note, and `episodes`, each time he told of in the order he told them (its `symptoms`; `when`, copied exactly from the note, refused otherwise; its `day` and `time` only where he gave them) |
| `logbook_edit` | logbook | write | changes a logbook entry in place, keeping its number: only what is given (`kind`, `what`, `day`, `time`, `end`, `until`, `note`, `episodes`; an empty string clears one but `kind`), an entry moved with no end given keeping its length; the calendar follows at once; answers its facts, which fields changed (never the note's words) and the edit's number |
| `logbook_undo` | logbook | write | puts back what an edit changed of an entry as it was before it, by the edit's number, leaving what later edits changed; refused while a later edit changed the same (undo that one first), or, for one that would take an entry to or from a medical report, changed anything of it; the undo is an edit itself, so it can be undone in turn |
| `logbook_remove` | logbook | write | erases a logbook entry for good, by its number, as the Events page's Delete does: from the logbook, the calendar and the record of edits, its words and edits with it (only a trace that it was is kept); answers its number, day and time, never what it was: the undo of `logbook_add` |
| `logbook_read` | logbook | facts | an entry by its number, or a day's entries (the archive's day, 06:00 to 06:00: begun on it, the small hours after its evening among them, or running over it), whole: their notes with them; or his medical reports, which a day's read leaves out: `kind` `medical_reporting`, the last told first, with `from` and `to` those told on those days or with an episode he put on one, with `query` those holding any of its words where a word begins (label, note, symptoms), each with when it was told, its words and its episodes |
| `media_log` | media | write | logs a film watched (title, year, day, rating, rewatch, liked) or a book read or listened to (title, author, format print, ebook or audio, an audiobook's ASIN, the days begun and finished, rating), looked up (TMDB or Wikidata; Open Library; Audible's catalog for an audiobook's narrator and length) and kept with its poster or cover, on the calendar at once; one no source knows is logged by its title; the note is kept, and `media_list` answers it |
| `media_remove` | media | write | takes one of the owner's own film or book entries out for good, by its number: the undo of `media_log`; or a film entry that came from Jellyfin, which its next sync then leaves out; a Letterboxd or Audible copy stays |
| `media_lookup` | media | facts | looks a film or a book (and its audiobook editions) up without logging: years, directors or authors, lengths, ids, a film's Letterboxd page, an audiobook's narrators and ASIN |
| `media_list` | media | facts | the viewings and readings over a range of days, with the sources that keep a copy, whether Letterboxd has a film yet, and his `note` on each |
| `entry_photos_attach` | entry-photos | write | attaches photos the owner sent to a day of his (his journal's, 06:00 to 06:00) or to one entry of the calendar (the `entry` calendar_day gives each row: a run, a habit done, a logbook entry, a hangout), each by its path on the archive's machine or inline (base64, with its name), with the owner's words for it (`caption`, verbatim) and the name he sent it under (`name`, over the path's own), kept byte for byte at full quality in `modules/entry-photos/photos/<day>/` of the archive's folder with its name, caption, type, size, when it was taken (`taken_at`: its EXIF's time, or, for a file with none, his Photos library's record of the one photo of its name of its very size, or, when that name carries a camera's counter or a timestamp, taken in the week before; `taken_from` says which) and when it was attached; never from a place of the sensitive tier (the archive's own folder, a Photos library, the Mac's messages, an iPhone backup or the bridge rig's data, refused in the same words whether a file is there or not); at most 192 MB a call together; all or nothing; the same photo on the same day or entry again is the same one; answers each photo's number and facts, never a picture |
| `entry_photos_caption` | entry-photos | write | sets or changes the caption of photos already attached, by number (the owner's words, verbatim; never empty), all or nothing; answers the captions they had as its undo |
| `entry_photos_caption_remove` | entry-photos | write | takes the caption of photos already attached away, by number, all or nothing; answers the captions they had as its undo |
| `entry_photos_list` | entry-photos | facts | the photos of a day (its own, then each entry's on it now) or of one entry: each photo's number, name, caption, type, size, when taken (and whether its file or Photos' record said so) and attached, by whom, and what it is attached to; the pictures with `entry_photos_read` |
| `entry_photos_read` | entry-photos | facts | the pictures of attached photos by number (`photos`, 1 to 10), each as a smaller version made for the answer (`size`: `small`, at most 640 px on its longer side, the default, or `large`, 1600 px; a JPEG), as images beside each photo's facts, only of photos he sent the agent asking (each attached by it; one only other agents attached is refused, and nothing is shown); kept in the trail of content reads |
| `entry_photos_remove` | entry-photos | write | takes photos out for good by number, their files with them: the undo of `entry_photos_attach` |
| `entry_links_attach` | entry-links | write | attaches web links to a day of his (his journal's, 06:00 to 06:00) or to one entry of the calendar (the `entry` calendar_day gives each row: a logbook entry, a film, a hangout), each its `url` (http or https, never one carrying a name and password), the owner's words for it (`caption`, verbatim) and the page's own title when the agent already knows it (`title`; the archive fetches no page); at most 20 a call, all or nothing; the same address on the same day or entry again is the same link, taking the words given; where a link he asks to keep goes, never an entry's note; answers each link's number and facts |
| `entry_links_list` | entry-links | facts | the links of a day (its own, then each entry's on it now) or of one entry: each link's number, address, site, caption, title, when and by whom it was attached, and what it is attached to |
| `entry_links_remove` | entry-links | write | takes links out for good by number: the undo of `entry_links_attach` |
| `places_find` | places | facts | what his words for a place find, his place book first, then the open places list kept on his Mac (Overture's; nothing is asked of anyone): `one`, exactly one named so; `several`, more than one of that name, never picked between (he says which, or words after a comma, a street or suburb, tell them apart); `none`; and `like`, places whose names hold his words, to ask him about and never set by themselves |
| `places_set` | places | write | sets where one entry of the calendar happened (its Where; `entry` as calendar_day gives it, never a day's summary), only on his word (`said_by` him) or the entry's own record (`said_by` record, a calendar event's location), never from where he was and never a guess: a place of his book, one of the open list (copied into his book) or a `new` one he names, its pin only from his own words or records; his `words` verbatim, and Google's id for the place (or a Google Maps address holding it) so it opens exactly in Google Maps; nothing else of Google's is kept |
| `places_remove` | places | write | takes an entry's Where off: the undo of `places_set`; its place stays in his book |
| `places_list` | places | facts | where the entries of a day, or one entry, happened: each entry's key, its place (name, area, address, pin, kind, Google's id, its Google Maps link), who said so, his words, when and by whom it was set |
| `places_book` | places | facts | his place book: every place, with how many entries happened there |
| `plans_to_confirm` | plans | facts | the plans on the owner's Google calendars that began over some archive days (yesterday unless said, at most 31), oldest first, each checked against his location history and his photographs (the plans module's README, "The rule"): `likely` when either has him at the plan's place in its window (30 minutes either side; near it 20 minutes, or half a shorter plan; or one of his photographs taken there), the evidence named; `elsewhere` when his location history has him somewhere through the whole plan (no more than 15 minutes of it unrecorded at a time) and never near it in the window; else `plan`, saying why (not ended, declined, all day, no place known by its words, no record, near only briefly); and over all of these, his own word (`went` when he said he went, `missed` when he said he did not, from his journal or what he told an agent, `plans_word`); each with its title, location as written, `start` and `end` (when it ran: the times he gave, else when his location had him arrive at and leave its place within its window, else the plan's own; `timesFrom` says which for each end, `word`, `location` or `plan`, or `start` for an end none of them gives at or after its start, the end not known and the plan a moment at its start, his photographs never timing one), `planned` (the calendar's times, the plan alone), calendar, his answer, how many others it names, the place it was found at and how, `his`, his word on it (whether he went, the times he gave, his words, where and when he said them), and `line`, the plan and what agrees in one line; never a description or who the others are, which are never kept; what it finds is kept as each plan's check, which its standing on the Events calendar (confirmed, unproven, missed) is read from |
| `plans_places` | plans | facts | the places taught by name that a plan's location or title is found by (a plan no taught name places is looked up by its words near where he was, by the day reconcile): each one's label, coordinates, radius, and when and by whom it was taught |
| `plans_place_teach` | plans | write | teaches a place by its name as plans write it and its coordinates (a radius of 250 m unless given), so every plan whose location, else title, names it as whole words is found there; a label taught before is taught again; answers what was taught and the undo |
| `plans_place_remove` | plans | write | forgets a place taught by name, for good: the undo of `plans_place_teach` |
| `plans_word` | plans | write | keeps what the owner told the agent of a plan, by its number: whether he went (yes, or no: he missed it, it was called off), when it began or ended for him (HH:MM on the plan's day), his words verbatim and when he said them; his word wins over what his location and photographs say (plans_to_confirm's `went` and `missed`, and his word on the plan's card), and the times he gave are when it ran, before his location's; the latest he said is his word, his journal's (read by the module once filed) counting by when he recorded it, not when the file was last written; answers the word's number and the undo |
| `plans_word_remove` | plans | write | takes back a word an agent kept, by its number, the one before it his word again: the undo of `plans_word` (his journal's words follow his journal) |
| `plans_calendars` | plans | facts | the owner's Google calendars an event can be added to, asked of Google: each one's account, id, name, whether it is the primary, whether he owns it (only one he owns is read back as plans) and whether the archive's sign-in adds events to it; and each account whose calendars could not be read now, with why |
| `plans_event_add` | plans | write | adds an event to one of them (`calendar`, by its name or id) through the archive's own sign-in, inviting no one and telling no one: `title`, `start` and `end` (a first and last day for one all day; else times, in his time zone unless an offset is given), his `place` and `notes`; a plan like any other on his calendar, never a thing that happened; answers its number, its times, its page and the undo; refused while the google-calendar connector is off here, or for an account signed in to read alone (naming the `connect` that allows it) |
| `plans_event_remove` | plans | write | deletes an event `plans_event_add` added, by its number, and nothing else, telling no one: the undo of `plans_event_add`; one he deleted himself since is left as it is, and said so |
| `photos_facts` | photos | facts | what is known of each photo of his camera roll (his Photos library) taken over some days (`from`, `to`, the archive's calendar days), without looking at it, oldest first: its id in Photos, when it was taken and the camera's own clock, where (coordinates and the library's name for the place), photo, video or Live Photo, its size, the camera, the app that saved it, whether a favourite, whether in his Hidden album (when his settings load those); which events it joined is `reconcile_day`'s; at most `limit` (500 unless said, 2000 at most), with `more`; facts alone, the request he approves photos from (`photos_pictures_content` shows those he approved) |
| `photos_pictures_content` | photos | content | exactly the photos of his camera roll the owner named or approved, by `ids` (their ids in Photos, as `photos_facts` lists them; at most 40), with his words as `why`: the small pictures the archive holds in memory (at most 288 px, a video's poster frame), each an MCP image after its facts, in their order, no file written; nothing at all when any id is one of his Hidden album or one the archive did not load (the refusal says which and why) |
| `reconcile_day` | reconcile | facts | how the day reconcile went over some archive days (yesterday unless said, at most 14), oldest first: for each whether it ran, when, which journals it read, whether it saw his photos, what was missing when no model was there to look at them, why it did not finish, whether the day is done, its counts, and the conflicts that wait for his answer (what he said, what the data says, the two answers, the photos' ids, which `photos_pictures_content` shows once he approves them); and the details of his holding list no event was found for, of those days and any before, each a question to him (`held`); what the morning briefing's not-reconciled line and its questions come from |
| `reconcile_settle` | reconcile | write | his answer to a conflict `reconcile_day` gave, as he gave it, with his words verbatim: a meal's `one` (the photos are of the meal he described) or `two` (a meal of their own), a plan's `went` or `missed` (kept as his word on the plan); made at once, a conflict answered already refused; the call log keeps the conflict and the answer, never his words |
| `reconcile_hold` | reconcile | write | keeps a detail he told of his day on his holding list, in his words exactly, with when he told it, the event it is about when he named one, its day and its time by the time rule, until the day reconcile gives it to the event it is about or makes the event of it; answers the item and its number; made once by its `request_id`, however often asked; the call log keeps the day, never his words |
| `reconcile_held` | reconcile | facts | what is on his holding list, whatever its day: each detail's number, his words, what it is about, its day and time, when he told it and when a run last looked for its event; with `day`, also what left the list for the events of that day, each with its event |
| `reconcile_held_change` | reconcile | write | his change to a detail on the list (its words, what it is about, its day or time), which the next run looks at again; or, with `entry` alone, his word on which event it is about, which holds it at once (one placed wrongly is moved so, and an event that had been made of it goes while nobody has changed it); answers it as it is and as it was |
| `reconcile_held_remove` | reconcile | write | takes a detail off the list, or off the event that holds it, for good: its words are erased, and the event that was made of it goes while nobody has changed it |
| `inventory_add` | inventory | write | files what the owner told of his things in one message: items (what each is, its brand and model when said, its domain, a short free word such as kitchen or car, whether he owns it, wants it or once had it, whose alone it is when he says (`owner`: someone else's name, or `me`), and his words of it, verbatim) and taste notes (how he buys, verbatim), each kept with when he told it; an item already kept (same what, brand and model, not gone) is refused by its number, and one listed twice in the message by their places in it, unless `anyway`; all or nothing; answers each one's number |
| `inventory_update` | inventory | write | corrects an inventory item in place, keeping its number (marking it `gone` among it, setting or clearing its `owner`, or setting its place in a setup: `setup`, `into`, `via`, `at`), and adds his further words beside the earlier ones (never rewriting them); each change kept with the item as it was; answers what changed and the call that puts it back |
| `inventory_setup` | inventory | write | sets one of his setups from one message, all or nothing: its name (`desk`), every thing in it (items already filed), in the order he names them, each with the item it plugs into there, by what cable or link, and where it stands on the desk (from his words, or left for him to drag there on the Inventory page), and his words of the setup verbatim, and how it is drawn on the Setups tab (`view`, `arranged` or `list`; `order`, its place on the tab; `size`, 0.25 to 1; the answer says `drawn`, before and after, and `reordered` when only the order changed); a thing not listed leaves it; each change kept as a correction; answers the setup and the calls that put back each setup it touched |
| `inventory_remove` | inventory | write | erases an inventory item (its words, corrections and picture with it) or one saying, for good, by number, only on the owner's word: the undo of `inventory_add` |
| `inventory_list` | inventory | facts | the inventory's items, of one domain or all, of one status or all, each with its words and its place in a setup; and the domains kept |
| `inventory_profile` | inventory | facts | everything to read before recommending him something: his items grouped by domain and by owned, wanted and gone, what someone else owns apart from them (`others`), with brands, models and his words; his setups, what plugs into what by what, where each thing stands and how each setup is drawn (`view`, `order`, `size`); and his taste notes whole |
| `inventory_picture` | inventory | write | gives an inventory item its picture, in place of any it had: from `url` (the image's own address, best the maker's official product photo), downloaded once, or from his email (`mail`, the message's number, and `image`, as the mail service's `mail_images` lists them); a JPEG, PNG, WebP, GIF or AVIF, checked by its own bytes, kept in the archive as it came with where it came from; answers the undo |
| `inventory_picture_remove` | inventory | write | takes an inventory item's picture away, its file with it unless another item shows it: the undo of `inventory_picture` |
| `ai_usage_transcripts_search` | ai-usage | facts | looks back over what was said in the owner's conversations with agents (the word index, events.md's "Looking back over what was said"): the turns (his prompts, the agents' replies; never a tool's output, nor an exchange in which his chats were read, by the trail of content reads, with the next exchange, or by what its replies called, with the next reply) whose words match a topic's, any-of and by their stems, best first, each with its number, when it was said, its session and folder, and the turn it answers or that answers it, a prompt and its reply both matching one hit; the words of his calls with Infinitary's first mate among them, each naming the call and who said it; the asker's own conversations (`ai-usage.ownConversations`) unless `all`, never a turn from the asking moment on (`before`, else its own latest prompt of the last 15 minutes); each search kept in the trail of content reads with its `why` when given |
| `ai_usage_transcripts_read` | ai-usage | facts | a turn whole by its number, with the turns either side of it in its conversation (`around`, 2 unless said), each with its role and when it was said; kept in the trail of content reads with its `why` when given |
| `purchases_list` | purchases | facts | his rules for what an agent may buy (a ceiling a purchase, its currency, a count a day and how many are left today, whether bookings with later charges are allowed), whether the archive is connected to his Link wallet, and the latest purchases, each with its shop, items, total, Link's status and, once placed, its order |
| `purchases_status` | purchases | facts | one purchase as Link holds it now (waiting for his approval with the page to approve it on, approved, denied, expired, cancelled, failed), and what Link asks of him first if anything |
| `purchases_propose` | purchases | write | asks Link for one purchase of the exact total a checkout shows, with its items and what Link's approval screen tells him; refused, in the purchases' trail and an alert to him, when it breaks his rules; answers its number and the page he approves it on. An order his gift card balance pays whole is proposed and held to his rules at its full value, with `giftCard`. Nothing is paid until he approves it on Link, which no tool does |
| `purchases_pay` | purchases | write | types an approved purchase's one-time card into the checkout tab of the export browser, where the agent filled it in and which its session must hold, only on the origin it was approved for and its payment provider's frame (site-host.md's "The card fill"), at most three times; answers the boxes it filled and the card's last four digits, never the card. For an order its gift card balance pays whole, it types nothing: once he approved it, it closes Link's unused card and clears the order to be placed |
| `purchases_cancel` | purchases | write | cancels at Link a purchase whose card was not yet typed, its card with it |
| `purchases_file` | purchases | write | files the order a paid purchase became (its number, delivery, return-by day, and what was logged with it), on his calendar |

**Photos.** An agent attaches the photos the owner sends it with `entry_photos_attach` (the attached photos module,
`modules/entry-photos/`, its README): to a day (`day`) or to an entry of the calendar (`entry`, as `calendar_day` gives
it for the row), each by its path when the agent runs on the archive's machine, holding the file he sent, or its bytes
inline (base64) from anywhere else; the door takes a call of up to 64 MiB (`MOST_CALL_BYTES`, `server/mcp/http.ts`),
past the MCP SDK's own 4 MiB, so a few photos fit in one; photos by path weigh at most 192 MB a call together, and
never come from a place of the sensitive tier (the SDK's `agentGivenPath`, which health's filing asks too). They are the
photos he sent an agent, and their pictures are personal (his word of 4 December 2026, `docs/privacy.md`): every key lists their facts, and an agent sees again with `entry_photos_read` only those he sent it (each it attached itself; a photo only other agents attached is refused, and nothing is shown). Each comes
back with when it was taken (`taken_at`) and where that came from (`taken_from`): its file's EXIF, or, for a file a chat
app stripped of it, his Photos library's record of the photo of its name; so an agent asked to time something by its
photo attaches the photo and uses that time.

**Links.** A link the owner asks an agent to keep with something he did (the video he watched, the article he read:
"attach the youtube video link") is attached with `entry_links_attach` (the attached links module,
`modules/entry-links/`, its README), to the entry once it is logged (`entry`, as `calendar_day` gives it) or to a day,
with his words for it and the page's title when the agent already knows it; never pasted into the entry's note. He sees
each in the entry's drawer and under the day, labelled by his words, else the title, else the site; the archive never
fetches the page. Links are kept by the same keys as the attached photos.

**Where.** Where something on his calendar happened is its Where (the places module, `modules/places/`, its README):
empty until he says. An agent sets one with `places_set` only when he names the place, or when the entry's own record
states it (a calendar event's location), never from where his phone or Timeline had him; his words are looked up first
with `places_find`, and several places of one name are his to choose between. `calendar_day` says each row's `where`
once it has one, and he sees it in the entry's drawer with its "Open in Google Maps" link.

The photos of his own library are the photos module's (`modules/photos/`, its README), and which events they show is
the day reconcile's (`modules/reconcile/`, its README): once his journal for a day is filed (and at 06:00 as a
backstop), it joins the day's photos, by reference, to his meals, workouts, plans, hangouts and calls, logs a lunch
or a dinner of photos alone, no other kind (titled with a "?": "Lunch: noodle soup?"), times every meal by its first
photo, confirms a walk his phone recorded when his journal tells of it, keeps his journal's word on his plans, and
gives each detail of his holding list to the event it is about;
`reconcile_day` answers how each day went and what waits for his answer, and `reconcile_settle` keeps his answer
(a key granted `write:reconcile`). What is known of each photo without looking at it (when, where, which camera,
whether a favourite) is `photos_facts`'s, over any days. His camera roll's pictures are sensitive (his word of 7
December 2026): an agent sees one only once he approves that exact photo, through `photos_pictures_content` (a key
granted `content:photos`), small, by id, with his words, each call kept in the trail; the pictures of his Hidden album
and Recently Deleted are refused even then. An agent logs no meal of his on its
own, but one he tells it of it logs at once, his words winning over what the archive made of it from his photos (his
word of 5 December 2026, of a dinner titled "Dinner: ceviche?" that he had told Albert was red emperor: "I do want
things like this corrected"). It edits the day's entry of that meal when there is one (`logbook_edit`'s `what`,
"Dinner: red emperor", his words its note and `why`), else logs it (`logbook_add`, `kind` `meal`, his words its note)
at its time by the time rule (no time said: the time he told it, as time told), and the night's reconcile joins that
meal's photos to it and moves it to its first photo's time (his word of 6 December 2026: "It can kind of just create a
dinner at that time and then later the reconcile process will correct the dinner time if there is a photo that gives a
better time"). It never looks at his photos to time a meal, and never attaches a photo to one: the reconcile looks at
them on his Mac alone, with its own models (SigLIP2 and Gemma), and no cloud model sees them.
A detail of his day that no other tool takes goes on his holding list at once, in his words, with no question asked
(`reconcile_hold`; the captain, 12 December 2026: "a holding list that I can tell him to, I can tell him, like, events,
details about events throughout the day"): the evening's reconcile joins it to its event, or makes the event of it, and
takes it off the list; `reconcile_day` asks him of any it could not place.
The same holds for his plans: what he says of one (he went, he missed it, when it ran for him) is his word on it
(`plans_word`, below), and his journal's word is read by the plans module itself once it is filed.

**Inventory.** What the owner owns, wants or once had, and how he buys, go in the Inventory (`modules/inventory/`, its
README) with `inventory_add`, his words verbatim; an agent asked to recommend him something reads `inventory_profile`
first and matches what he already has and his taste notes. A thing that is one person's alone names its `owner` (his
partner's car); someone else's is never his, and the profile answers it apart (`others`). One they own together names
none. How the things he owns work together (his desk: the laptop on
its dock, the screen and speakers on the dock) goes in with `inventory_setup`, each thing filed first, what it plugs into
and by what from his words (ask him once for a cable he did not name), and where it stands when he says; the Inventory
page's Setups tab draws it, and he drags a thing to where it stands there. The Inventory only keeps what he told: no tool
recommends or looks a product up. Each thing's picture, which its tile on the Inventory page shows, is given with `inventory_picture`:
the maker's own product photo by the image's address, or a photo from his email (the mail service's
`mail_images` shows a message's images to choose from); the archive keeps its own copy, its colours untouched.

**Mail.** The archive keeps none of the owner's email. A mail service of its own does, mail-axi, which is not part of
this repository: agents reach it by its command, `mail-axi`, or at its own MCP door (`mail_search`, `mail_read` and the
rest), each with a key of its own that is none of the archive's. What he writes and gets is his to read there under the
same policy (docs/privacy.md). The archive asks that service for three things, with keys that only read
(`server/mailAxi.ts`): the image `inventory_picture` is given by its message's number, the export Eight Sleep mails
him (modules/sleep/docs/eight-sleep-routine.md), and Discord's email of the link to its data package (docs/data.md's
"Exports on this Mac").

**Location.** Where the owner was (`modules/location-history/`, its README) is open, coordinates included, but for a street address Google names and the coordinates of someone else's home, which are personal: both are facts, so every key reads them with `location_history_range`. To say when he left one place and reached another ("I just rode from one suburb to another: log it"), an agent asks about both places in one call, by coordinates it knows for them, and logs what the stretches say; where a recorder trip is the movement asked about, its time names that trip's record in its `timeSource` (the captain, through Albert, 3 December 2026, of two rides whose times were read off the edges of visits: "These should be logged as rides, not visiting"). Google's exports are taken by hand, so the latest days are the recorder's alone (`reach`). The places and trips come first; when they are missing or too coarse ("When did i start my walk, how long was i stopped at the bar?", the captain through Albert, 13 December 2026, of an evening with no trip), the agent asks again with `motion: true`, reads the walk's start from its first walking interval and a stop as the whole interval between two walking ones, and says a gap is a gap. His walks write themselves from his phone, and a trip too fast to be a walk is a vehicle until he says he rode (docs/events.md's "Walks and rides from his phone"). So when he says "I rode to the market today", the agent calls `location_history_rode` with the place and asks him nothing more: the one sentence covers the way there and the way back (the captain, 13 December 2026). A walk he says was none, or one his calendar asks of, is `location_history_counts`. Where he stopped on one is `location_history_stop_name`, the places to offer him from `location_history_stop_places`. The three that write need `write:location-history` (`npm run archive -- mcp key grant albert write:location-history` gives it to Albert), and are how he says it from the phone, where the drawers are read-only. One written is a workout of his like any other, in `exercise_activities` and `calendar_day`. The call log keeps the call's span and how many places it asked about, never a coordinate or a place's label, and a refusal names a place by its name and the day of its last visit alone.

**Plans.** The events on the owner's Google calendars (`modules/plans/`, its README) are plans, never things that happened: by his word of 4 December 2026, "just because something's on the calendar, it doesn't mean I actually go". `plans_to_confirm` checks each against his location history and his photographs; the morning briefing's "Events to confirm" proposes the `likely` ones from it, saying each one's `line` ("calendar: Coffee in Cremorne 3:30 pm–5:30 pm; phone: Cremorne 3:33 pm–5:19 pm"), and an agent logs one (a hangout with `friend_map_hangout_add`, anything else with `logbook_add`) only on his word, at its `start` and `end`: when it ran, never the calendar's times (his word of 6 December 2026: "the Google calendar events do not give legitimacy to the times. So we want to use our location for that"), so the coffee is logged 3:33–5:19 pm; where `timesFrom` says `plan` for an end (his photographs or his journal alone confirmed it), that end is only the calendar's, and where it says `start`, the end is not known at all (he gave a start after every other end), and either way the agent asks him when it ran rather than log it. A plan whose place is not found says so: an agent that knows the place's coordinates teaches it with `plans_place_teach` (a friend's home only on his word), which needs `write:plans`. With the same grant an agent adds an event he asks for to one of his calendars (`plans_event_add`; `plans_calendars` lists them), through the archive's own sign-in to Google, inviting no one, and takes back one it added (`plans_event_remove`): it comes back as a plan, like any event on his calendar (the plans module's README, "Adding an event").

A tool may answer pictures beside its JSON (`WithImages`, `server/mcp/tool.ts`): the agent reads the JSON, then sees
each image as an MCP image part. `inspirations_read` and `inspirations_read_post` show a post's fetched pictures so; Albert
(`~/Projects/albert`, docs/features.md's "From Albert") is these tools' agent.

A call must answer within its client's limit: Claude Code gives up on an MCP call whose answer has not begun after 60 s
("The operation timed out."), though the archive goes on with it. A tool whose work can take longer runs it apart
from the call, waits for it under that limit, and otherwise answers how it stands, as `inspirations_fetch`,
`inspirations_read_post` and `inspirations_download` do.

Rituals' reads and writes go through ritualctl itself (`bin/ritualctl`), with the store's root named, so its
rules, idempotency, revisions, backups and audit stay rituals' own. Minutes in a heart-rate zone are counts of
minutes, not heart rates, so they are counted here, as on Fitness's Bryan Johnson tab; a heart rate, a route and the
owner's own words about a workout are his own writing, held back, which no tool answers yet.

**Identify first, then write.** An agent logging a call finds each person first (`friend_map_people`, or the CLI's
`person find`, with the call's platform), takes their number and checks the account the call goes on (`callAccount`),
and only then logs by number. When a name finds no one, finds several, or someone has no account on the call's app, it
asks the owner ("I can't find Ada: add them?", "Ada has no Discord account: add one?", or whether it was someone
else) rather than guess; adding someone (`friend_map_person_add`) or their account (`friend_map_account_add`) is a
separate step taken only on his word, and the call is logged after it. The writes refuse anything
else, so a logged call is always on the exact person and their account there (friend map's `about`, in `start_here`,
says so). `npm run check-data` is the backstop: it names any logged call on no account with someone who has an
account on its app.

Friend map's call logging is the CLI's own: `friend_map_call_add` finds each name as `friend_map_people` does (as the
CLI's `people --query` matches, against names, aliases and accounts' names and handles, never notes or locations; an
exact match names a person only when it is the one on the map, or with the platform named the one with an account
there), picks each person's account as `call add` does (`modules/friend-map/server/callLogging.ts`, shared with the
CLI: with a `platform` given, their account there, else their usual one; someone with none there, a friend the owner
met on Discord with no Discord account in the archive yet, say, is refused by name and nothing is logged), and logs it
with People's `addCall`, the path the page and the Events tables take too, as one changeset
(`npm run archive -- changes undo <n>`, or Undo in friend map's Changes). The changeset is recorded as the CLI's
(the change log knows the app and the CLI alone), described with the agent's name and the owner's words it passed as
`why`. Its hangout logging is the CLI's too: `friend_map_hangout_add` finds names the same way and logs with People's
`addCatchUp`, as `catch-up add` does, one changeset; an end becomes hours (`callLogging.ts`'s `callMinutes`, shared
with calls), and a trip takes `until`, `end` and `private` as the CLI's `--until`, `--end` and `--private`. Someone
new is added as `person new` adds them (`friend_map_person_add`, People's `add`, one changeset), refused when someone
already has that name or alias unless `anyway`, so the agent logs the call or hangout with them next by number. Both
logging tools take `involvement`, a list of `{ person, involvement }` (`person` as given in `people`, or a number; 0 to
100, everyone not named at 100), when the owner says someone was less than wholly there ("Ada was 10"): that person
counts that part of it in closeness and in their time together, and the call or hangout keeps its whole length
(modules/friend-map/docs/people.md's "Involvement"); the answer gives each one's involvement. All
four take the one grant, `write:friend-map`: grants are by access and module, and a narrower one (calls alone,
hangouts alone) would be a grant model of its own. A call's, hangout's or person's note is the owner's words, which
neither the answer nor the call log holds.

## Logging anything

The owner's wish is that an agent can log any sort of event through the door, and come to whoever builds the archive
only when it truly cannot. So every kind of record a person can report by hand has a write, each through its module's
own code path, and what no module keeps goes in the logbook:

| What he reports | Tool | Grant | Undo |
| --- | --- | --- | --- |
| a call | `friend_map_call_add` | `write:friend-map` | its changeset (`changes undo`, or Undo in friend map's Changes) |
| a hangout, or a trip with people | `friend_map_hangout_add` | `write:friend-map` | its changeset |
| someone new he met | `friend_map_person_add` | `write:friend-map` | its changeset |
| an account of someone's that no import has brought | `friend_map_account_add` | `write:friend-map` | its changeset |
| a habit done, a workout, a day's note or check-in, a reminder, a weekly target's entry, a temporary checklist item | `rituals_write` (ritualctl's `ritual_put`, `workout_add`, `reminder_add`, `target_log`, `attachment_add`, ...) | `write:rituals` | ritualctl's `correct` through `rituals_write`, and its removals through `rituals_remove` (`habit_event_remove`, `target_entry_remove`, `attachment_remove`) |
| a journal entry he wrote or dictated | `journal_save` | `write:journal` | none: a raw source is never edited (the contract); his to delete in the vault |
| a measurement (weight, blood pressure, glucose) | `health_measurement_add` | `write:health` | `npm run module -- health measured remove <n>` |
| a health document he hands over, its results, a treatment he is having | `health_document_file`, `health_results_add`, `health_treatment_add` | `write:health` | `npm run module -- health filed remove <n>` |
| a link that inspired him, with his words | `inspirations_save` | `write:inspirations` | none at the door yet |
| a film he watched, a book he read or listened to | `media_log` | `write:media` | `media_remove` |
| a coffee he had | `logbook_add` with `kind` `coffee` | `write:logbook` | `logbook_remove`; an edit's `logbook_undo` |
| a meal he tells of (breakfast, lunch, dinner, a snack) | at once: `logbook_edit` the day's entry of that meal when there is one (its `what`, "Dinner: red emperor", his words its note), else `logbook_add` with `kind` `meal`, its `what` the meal and his dish, at its time by the time rule (none said: the time he told it); the night's day reconcile joins its photos, moves it to the first photo's time, and logs the lunches and dinners of photos alone | `write:logbook` | `logbook_remove`; an edit's `logbook_undo` |
| a symptom, or how his body felt (a headache, a sore knee) | at once: `logbook_add` with `kind` `medical_reporting`, one entry for one report, his whole words verbatim as its note, each time he told of in `episodes`, no diagnosis, cause or advice; never on the calendar, never `reconcile_hold`; any session reads it back with `logbook_read` by the kind, its days and its symptoms | `write:logbook` | `logbook_remove`; an edit's `logbook_undo` |
| that he went to a plan on his calendar, or did not, or when it ran for him | `plans_word`, the plan by its number from `plans_to_confirm`, his words verbatim | `write:plans` | `plans_word_remove` |
| anything else: an appointment, a flight, a day out alone, a note on a day | `logbook_add` (and `logbook_edit` to change one) | `write:logbook` | `logbook_remove`; an edit's `logbook_undo` |
| a detail of his day that goes with none of these, or of an event he does not place (how the appointment went, what someone said) | at once: `reconcile_hold`, his words exactly, one call to each detail; the day reconcile gives it to its event or makes the event of it | `write:reconcile` | `reconcile_held_remove` |
| photos of a day, or of anything on his calendar (a meal on the journal's day, a run, a hangout) | `entry_photos_attach`, after the thing itself is logged | `write:entry-photos` | `entry_photos_remove` |
| a link to keep with a day or anything on his calendar (the video he watched, the page he read) | `entry_links_attach`, after the thing itself is logged, never in its note | `write:entry-links` | `entry_links_remove` |
| where something on his calendar happened, once he names the place ("we ate at Lantern Noodle Bar") | `places_find`, then `places_set` on the entry, after the thing itself is logged | `write:places` | `places_remove` |
| a thing he owns, wants or once had (his car, his pans), or how he likes to buy | `inventory_add` (and `inventory_update` to correct one or mark it gone) | `write:inventory` | `inventory_remove`; an update's answer gives the call that puts it back |
| how his things work together (his desk: what plugs into what, by what, and where each stands) | `inventory_setup`, after each thing is filed | `write:inventory` | its answer gives the calls that put back each setup it touched |
| something he asks his agent to buy, once he approved it on Link, and the order it became | `purchases_propose`, `purchases_pay`, `purchases_file` | `write:purchases` | `purchases_cancel` before it is paid; once placed, the order is cancelled with the shop |

What is only ever imported is not written here: messages (each platform's export or live bridge), the agents'
sessions, prompts and replies, workouts recorded by a device (Polar), the platforms' lab reports and scans (a document he hands over is filed, above), the voice journals and
Grok Bot's calls, and folder histories. A private module (one its owner keeps under `modules/` that this repository
does not ship) adds its own tools the same way, in its own `module.ts`.

What could follow, each from its module: friend map's counts per person over a range (facts) and its timeline and
search (content: the sensitive tier, as the CLI's are); the journal's days with an entry and their lengths (facts);
health's results by test and date, judged against their ranges, and a document's text (facts); the
logbook's entries over a range, but his medical reports, which have one (facts).

## What it keeps

Every tool call is kept in `core.sqlite`'s `mcp_call` table: when (`at`, ms), which `agent`, which `tool` of which
`module`, its `access`, whether it went well (`ok`, and its `error`: the one the agent was told for a facts tool, a
content or write tool's by its kind alone, such as `ToolRefused`, never its words, and so too a facts tool's that gives a
summary of its own, when the arguments were not valid), how long it took (`duration_ms`),
and its arguments (`arguments_json`: the tool's own summary of what the call was about where it gives one, such as
`{"op": "ritual_put", "date": "2026-11-07"}`, never the words it carried, or only the names
of the fields given when they were not valid, `{"invalid": ["near"]}`; else a facts tool's whole, and a content or write
tool's with every text as its length). A content tool's call (the sensitive tier) is kept in the trail of content reads
whether it answered or was refused, and while the trail is not open no content tool answers at all.
It is open: the transcript warehouse reads it to tag an agent's calls by agent and time.

## How a module adds tools

A module declares its tools in `module.ts`, beside its routes, pages and tabs, and the core changes nowhere:

```ts
import { defineModule, defineTool, Effect, Schema } from "life-archive/sdk/server.ts";

export default defineModule({
  id: "garden",
  agents: ({ folder }) => ({
    about: "What was planted where, and when it was watered.",
    tools: [
      defineTool({
        name: "garden_beds",                       // snake_case, the module's id first
        title: "The beds",
        description: "Every bed, what grows in it and when it was last watered.",
        access: "facts",                           // facts, content or write
        input: { bed: Schema.optionalKey(Schema.String) },
        run: ({ bed }) => Effect.succeed({ bed: bed ?? null }),
      }),
    ],
  }),
});
```

- `agents` is given what the module's routes are given (its folder, its database, the archive's calendar), and a
  tool's `run` is an Effect program run with the same services as the routes; it fails with `ToolRefused` (or a route's
  error) for what the agent should be told.
- A tool whose name is not snake_case or does not begin with its module's id breaks its module as it starts, and one
  whose name the life archive or an earlier module holds refuses its module at its claims: the module is listed as
  broken, saying which tool and why, and none of its tools is offered (docs/modules.md's "When a module fails as it
  starts" and "Claims").
- A content or write tool gives `scope`, what a call is about in facts alone, for the call log and the trail.
- A content tool's name ends in `_content`, and a tool that takes something out of the archive is a write whose name
  ends in `_remove`; no other tool's name ends in either, or in another word for erasing ("Telling tools apart" above).
- A write tool that logs a moment takes its time by the archive's one rule (start_here's "Times on anything you log",
  `server/mcp/entryTime.ts`): its `time` field made by the SDK's `statedTime`, the shared `entryTimeFields` (`untimed`,
  `told`) beside it, and `placeEntry` to place it (the time he said, one before the day closes the small hours ending the day it
  is logged for, and while that night is not in, one from 06:00 to noon already past, stated for the day before the
  arrival's, too, as he is still up; none said, his message's arrival, as time told; untimed when his words put it earlier), and `endingAt`
  for one with a length (a call, a hangout): one at the arrival's time ended then, so it began that long before (the
  captain, 20 November 2026: "the end"). When he asks for a time to be read from his own recorded data (his location
  history, a device's record), `timeSource` beside `time` names where it was read, the record by the id its tool gives
  it (a recorder trip's `trip-from-<visit id>` from `location_history_range`), and `placeEntry` marks it so. Its
  store keeps `time_basis` (`user_stated`, `message_received` or `data_recorded`, with `time_source` for the last) and
  when it was told, and its calendar row says them (`timeBasis`, `timeSource`, `toldAt`). Its description says nothing
  of times of its own. A store keeps a moment as its date and clock time (`placeEntry`'s `day`), but every tool takes
  and answers a day as the archive's (06:00 to 06:00, each close then settled by its night: events.md's "When a day
  ends"): a read by day reads that day's, the small hours after its evening
  among them, and a day answered beside a time is the day that time is in (the SDK's `calendarDayAt`, and
  `calendarDateOf` back; `placedOnDay` says so in the call log), so what an agent reads it can give back as it is. A
  field named `date` (health's records and measurements) is a calendar date, and says so, and a moment written whole
  (`2026-11-20 00:15`) is that moment.
- A module switched off offers nothing. `start_here` lists each module switched off that has a registry entry under
  "What could be added", with that entry (what it tracks, when to suggest it, what it needs: `MODULES.md`,
  docs/modules.md's "The registry"), and names any other module switched off. One installed that could not be loaded is said apart, under
  "What could not be loaded", with why, and that an agent in the archive's checkout can look into it (`npm run modules --
  check <id>`). An agent in the archive's checkout switches one on with `npm run modules -- on <id>`, after showing the
  person its README. The door suggests a module and never switches one on: that runs new
  code, so it is done by an agent working in the archive's checkout, with the owner. When the server was started
  without modules (docs/modules.md's "A start without modules"), `start_here` says so first, under "Started without
  modules": since when and why, every module switched on as installed and not loaded, one switched off under "Switched off here" (never under "What could be added" or "What
  could not be loaded"), and how to bring them back.
