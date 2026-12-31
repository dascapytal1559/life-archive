# Friend map's import runbook

The import session across the chat platforms, and the steps of each of friend map's connectors, headed by its id: where a fresh copy comes from, how long it takes, where it goes, the commands, how to check it worked, and the steps a computer-use agent can take for the captain.
What every import shares, and the rules for whoever runs one, are in the core's import runbook (`docs/import-runbook.md`); another module's connector has its steps in that module's (`modules/<id>/docs/import-runbook.md`).

Which platforms are used, when each was last imported and how far each reaches are read from the archive when the session starts (`import-status`, below), so they are never written into this repository.

## Starting a session

```sh
npm run archive -- import-status    # each connector the archive has imports from, and what to do next
npm run archive -- connectors       # the live connectors' state in more detail, and any connector's last error
```

`import-status` reads the archive: a connector with an import that finished well is one the captain uses.
It groups them by where a fresh copy comes from, in the order a session works through them:

| Way | What it takes | Below |
| --- | --- | --- |
| Live | Nothing to import: check the bridge rig is connected | "Live: nothing to import" |
| This Mac | A copy of the app's database, in minutes, from the terminal | "From this Mac" |
| iPhone backup | A backup of the phone over the cable into the one kept on this Mac (only what changed is sent), the passcode typed on the phone, then a copy out of it | "From an iPhone backup" |
| The platform | A request; the export arrives minutes to days later | "From the platform" |

For each it prints how far its imports reach ("covers to"), when it was last imported, and the next step, with the day to ask an export to start from where the platform lets you choose.
Below them it lists the connectors never imported, each with how to start.

The captain has not set how often to import.
These keep their own clocks, so leave none of them longer than this:

- **Phone calls**: the Mac keeps only about a year of phone calls, so a call older than that is lost unless a copy taken before then holds it. The 15-minute sync copies it whenever a call comes in; if it stops (Full Disk Access taken away, say), copy it within a few months.
- **WhatsApp live**: the phone must come online at least every 14 days, or WhatsApp unlinks the bridge (the bridge reminds the phone at 10 days and warns at 12).
- **Telegram live**: Telegram ends a session left unused for as long as the account's "automatically terminate old sessions" setting says.
- **Signal Desktop**: it receives messages only while it is linked; open it now and then so Signal does not unlink it.
- **Export links**: Meta's downloads expire after about four days; download each export when it arrives.

### The order of a session

1. **Look**: `npm run archive -- import-status`.
2. **Request the slow ones first**: every platform export that is due, in one sitting (with computer-use help, below), since they take minutes to days to arrive; another module's export (Polar's, Letterboxd's, Audible's) has its steps in that module's import runbook.
   Use the "from" day `import-status` gives where the export takes dates.
   Instagram, Facebook, Messenger's encrypted chats and Discord need nothing here: the export rounds request and import them, on this Mac (`npm run module -- friend-map mac-exports status`) or, for a platform the friend map's `exports.hosts` names `"site-host"`, on the site host (`npm run module -- friend-map site-host-exports status`).
   Signal is the captain's, on his Mac; the schedule reminds him when it is due.
3. **Copy from this Mac**: calls and Messages, which the job does every 15 minutes (`npm run module -- friend-map mac-imports`; "This Mac's sync"); by hand only when it has stopped (its log says).
4. **Take an iPhone backup** only when the captain asks for one, by hand ("A backup the captain asks for", below): for WeChat, and WhatsApp when the live bridge had a gap.
5. **Import each export as it arrives**, the same way every time (next section).
6. **End**: `npm run archive -- import-status` again, and `npm run check-data`.

### Every import, the same way

Each export is imported as the core's import runbook says (`docs/import-runbook.md`, "Every import, the same way"), with friend map's own commands in it:

```sh
npm run archive -- exports unpack ~/life-archive-data/platform-exports/<folder>/$day/    # after the mv, when it came as zips holding media
npm run archive -- import-status                 # just before the import: note the "covers to"
npm run archive -- import-status                 # after it: "covers to" has moved on to the export's newest message
```

- `npm run archive -- coverage` gives the platform's message count and any gaps, and `npm run archive -- storage` the space each export takes.
- The archive's attachments point at the newest export holding each file (`docs/data.md`, "Platform exports").
- To take an import back, as the core's runbook says: for a chat connector, friend map's archive, `data/modules/friend-map/archive.sqlite`, from `data/backups/<date>T<time>-before-import-<connector>.archive.sqlite`.

## Computer-use help

Most requests are a few screens in a browser or an app, and an agent can do them, stopping where only the captain can go on.
Each platform section has **computer-use steps**; a step marked **[captain]** needs him: signing in, a code sent to him (2FA), a password, the phone's passcode, or anything on the phone itself.

### This Mac's schedule: Instagram, Facebook, Messenger and Discord

Each platform whose host is `"mac"` (the friend map's `exports.hosts`) is requested, downloaded and imported by itself on this Mac, in its own export browser (Chrome Beta, its own profile), by a Claude Code round with only the round's bridge for tools (`docs/data.md`, "Exports on this Mac", for how it works). The rounds follow the platform sections' computer-use steps (below), written for them in `modules/friend-map/jobs/macExports/agent/PLAYBOOK.md`. Instagram and Facebook are asked for each week, from the day before `import-status`'s "covers to" to the day before today, since Meta will not save a range ending after its own today (Messages only, JSON, higher quality); Messenger's encrypted chats and Discord each 30 days. The captain's part:

- **Once.** Sign in to Instagram, Facebook and Discord in the export browser (`npm run module -- friend-map mac-exports browser` opens it; quit it after), and save Meta's password and Messenger's PIN in the vault, in his own terminal: `npm run site-host -- save-login facebook` and `npm run site-host -- save-login messenger-pin` (their rules name the `local` bridge, so they are sealed to this Mac's own key). Then `npm run module -- friend-map mac-exports install` and `setup --enable`.
- **At a stop.** A sign-in that expired, a code, a captcha, Meta's "Was this you?" or an identity check comes to him as a note naming the site and what it asks, with a link to that one page, live, which opens on his phone alone (`docs/data.md`, "A stop on your phone"). He finishes it there and the round carries on by itself; a sign-in to approve in the site's own app needs only that tap, so its note has no link. A note that names the browser's window instead (Tailscale named no phone of his) is finished in that window. Either way the window does as well. The round waits 45 minutes. One that ends unfinished, or whose page the round could not open to ask about, asks nothing more of him: a note says so, and the next daily round tries again (a worker who wants it sooner runs `npm run module -- friend-map mac-exports nudge`). When the export browser was left open by hand (a notification says so), he quits it, and the nudge starts the round again. Meta's password box and Messenger's PIN are not his: the round's bridge types them from the vault, and a box it would not type (a page the login's rule does not name) goes to firstmate alone, which widens the rule and asks him only for `save-login`.
- **Discord's package.** Nothing: the collector fetches it from Discord's email (`docs/data.md`, "Exports on this Mac"). Only when a note says it could not, or no key to his mail is named (`MAIL_AXI_KEY_FILE`), he opens the email's link in any browser on this Mac, and the next round takes `package.zip` from his downloads.

```sh
npm run module -- friend-map mac-exports status    # the schedule, an outage, the notes not taken yet, the latest rounds, today's plan, the latest events (a stop names what is needed), the imports
```

### By hand, or by firstmate's worker

**The browser: one the captain is already signed in to.**
For a request the schedule does not make, the steps run in a browser where his sessions persist, so a sign-in is a stop only the first time on each site, or when the site ends the session:

- **From the desktop**, a dedicated Chrome profile for this work, driven through `chrome-devtools-axi`. He signs in to each site once in that profile, and stays signed in from one import session to the next.
- **From the phone**, Codex (reached from the ChatGPT app) uses its Chrome extension on this Mac.

Either way, two-factor codes and identity checks are his: the worker stops and asks.

**How firstmate runs them.**
firstmate does the terminal steps itself (copies on this Mac, unpacking, imports, the checks).
For a request made in a browser, it hands that section's computer-use steps to its computer-use worker: by the installation's routing (a computer-use model through Pi, say), driving that Chrome profile through `chrome-devtools-axi`.
That worker cannot control a Mac app; native control is only in the ChatGPT desktop app's Computer Use plugin, so steps in a Mac app (Signal Desktop) go to the captain to run there, or to do himself.
Steps on the phone are always his.

The hand-off to the worker is the section's steps, the "from" day from `import-status`, and these rules:

- Request the export, and download it when it is ready; change no other setting, and delete nothing.
- Never open or read a message, a photo or the export's contents; never paste them anywhere.
- At a **[captain]** step, stop and say what he needs to do; go on when he says it is done.
- Report what was requested and when, what the platform said about the wait, and where any download was saved.

## Live: nothing to import

The captain's conversations with agents (Claude Code's and Grok Bot's) reach the archive within seconds, the archive's server watching their apps' files (their steps are in the AI usage module's import runbook, `modules/ai-usage/docs/import-runbook.md`); Telegram and WhatsApp reach it as they happen, through the **bridge rig** (`~/.local/share/friend-map-bridge-lab/`, its README for everything about it; archive.md, "Telegram, live" and "WhatsApp, live").
A session only checks they are still following along:

```sh
npm run archive -- import-status    # live: each is "nothing: it follows along by itself" when connected
npm run archive -- connectors       # the same state, and any last error
cd ~/.local/share/friend-map-bridge-lab && ./service.sh status    # the homeserver and both bridges running
```

`import-status` also gives each platform's newest message: a platform with friends who write every day and nothing for days is worth a look even when it says connected.

### `matrix-bridge`

Telegram, live.

- **Healthy**: `connectors` says `live: connected`; the newest Telegram message is recent.
- **Not connected**: `waiting` means the rig's homeserver does not answer (`./service.sh start homeserver`, or `./service.sh status` to see which part is down); `logged-out` means Telegram ended the bridge's session (the rig's README, "log in": the captain runs `./telegram-login.sh` with his number and the code Telegram sends him **[captain]**).
- **A chat missing**: chats in Telegram's Archive folder, groups of more than 12 and channels are left out by choice (archive.md, "Telegram, live").
- **Gap**: after an outage the bridge catches up by itself; history it missed is refilled as the rig's README says (`delete-all-portals`, then `sync-chats`).

### `matrix-whatsapp`

WhatsApp, live, read only.

- **Healthy**: `connectors` says `live: connected`; the newest WhatsApp message is recent.
- **Unlinked**: the phone was offline more than 14 days, or WhatsApp logged out linked devices. Link it again with the rig's `README-whatsapp.md` (`./whatsapp-login.sh`, then on the phone **[captain]**: WhatsApp > Settings > Linked devices > Link a device > "Link with phone number instead", and the code it printed). Linking brings about a year of history back.
- **Gap**: what the bridge missed while unlinked comes from an iPhone backup (`whatsapp-db`, below).
- **Calls**: the bridge brings none (no length, no outcome, only a notice when a call rings on it), so WhatsApp's calls come from the Mac app within 15 minutes (`npm run module -- friend-map whatsapp-mac-calls`, run every 15 minutes by the launchd agent `local.life-archive-whatsapp-calls`, installed with `npm run module -- friend-map whatsapp-mac-calls install`; archive.md's "The Mac app's calls, every 15 minutes") and from an iPhone backup (`whatsapp-db`, below). Check its log, `~/Library/Logs/LifeArchive/whatsapp-calls.log`: each run says it found nothing new, or what it copied and what it added.

## From this Mac

`call-history` and `imessage-db` read a copy of a database the Mac keeps up to date by itself through iCloud, taken with SQLite's `.backup` so the copy is consistent while the app writes it, and name people from a copy of the Mac's Contacts taken the same way.
`discord-desktop-log` reads Discord desktop's own log where it lies.
No computer use is needed.

### This Mac's sync

All three are synced every 15 minutes by `npm run module -- friend-map mac-imports`, the launchd agent `local.life-archive-mac-imports`, their only schedule: a run whose sources have nothing new does nothing; one that has copies the databases, backs up and imports exactly as the sections below say (the address book first; Discord's log is read where it lies), then runs `check-data`.
Discord's part is left out, saying why in the log, on a Mac with no Discord, while `discord-desktop-log` is switched off, or when its log cannot be read (firstmate hears, once a day); calls and Messages go on. firstmate hears what came in the next day, and a failure or `check-data`'s problems at once (`docs/data.md`, "This Mac's calls and Messages, every 15 minutes").
A session needs nothing here: `import-status` shows both covering to the last call or message.

**[captain], once.** Reading the three databases needs Full Disk Access, given to the job's own launcher alone (not to node, nor the terminal): System Settings > Privacy & Security > Full Disk Access; click +, press Cmd-Shift-G, paste `~/Library/Application Support/LifeArchive/life-archive-mac-imports`, choose Open, and check its switch is on.
It runs within 15 minutes (`launchctl kickstart gui/$(id -u)/local.life-archive-mac-imports` runs it now).
Until then each run reads nothing and tells firstmate what to grant; after an `npm run module -- friend-map mac-imports install` that says it built the launcher, the grant is given again (it builds one only where there is none: SETUP.md's "Scheduled jobs").

**When it goes wrong.** A failed import leaves its copy in `data/platform-exports/calls/mac/` or `imessage/mac/` (its staged attachments with it), and the job tries again an hour later: run that import by hand from its backup step below when it keeps failing. The log is `~/Library/Logs/LifeArchive/mac-imports.log`.

**By hand** (when the job has stopped), the terminal needs Full Disk Access too (the same pane) **[captain, once]**; each section below has the steps.

### The address book

The Mac's Contacts name people for `call-history`, `imessage-db` and `whatsapp-db` (`--contacts`), and fill their notes from their cards (`contact-notes`).
They replace the iPhone backup's `AddressBook.sqlitedb`: iCloud keeps them in step with the phone, so a card added on the phone names its person at the next import, with no backup.
They live in `~/Library/Application Support/AddressBook/`: the Mac's own cards in `AddressBook-v22.abcddb`, and each account's (iCloud's and any other) in `Sources/<id>/AddressBook-v22.abcddb`.
The sync copies them into the rolling folder `data/platform-exports/addressbook/mac/` at each run that imports, in place of the copy before, at the same paths (the cards' photos are left): each store copied into a hidden folder beside it first, which then takes the old copy's place, so a copy that fails leaves the copy before as it was. By hand, with the job stopped, the same:

```sh
book="$HOME/Library/Application Support/AddressBook"; parent=~/life-archive-data/platform-exports/addressbook
work="$parent/.copying-mac"; aside="$parent/.replacing-mac"; dest="$parent/mac"
rm -rf "$work" "$aside" && mkdir -p "$work" && (
  for store in AddressBook-v22.abcddb $(cd "$book" && ls Sources/*/AddressBook-v22.abcddb); do
    mkdir -p "$work/$(dirname "$store")" && sqlite3 -readonly "$book/$store" ".backup '$work/$store'" || exit 1
  done
) && { [ ! -e "$dest" ] || mv "$dest" "$aside"; } && mv "$work" "$dest" && rm -rf "$aside"
```

`--contacts` and `contact-notes` take that folder, or an iPhone's `AddressBook.sqlitedb` (the dated copies there are the iPhone's, and the Mac's from before the rolling folder, which `exports prune copies` takes once a newer copy is in it).
When several cards have a number, the one changed last names it, so an old card in an account no longer used does not win over the one on the phone.

### `call-history`

The phone's calls (phone and FaceTime), from `~/Library/Application Support/CallHistoryDB/CallHistory.storedata`, which iCloud syncs from the iPhone.
It holds about a year of phone calls, so it must be copied at least every few months (the sync copies it whenever a call comes in); the archive keeps every call ever imported.
Calls through other apps are not in the Mac's copy; the iPhone's own, in an encrypted backup, has them too, and the top-up imports it as well (`call-history-discord` and the rest, below). Both copies key most calls by the same id, and the import matches the few they give an id each (archive.md's "One call under two ids"), so a call in both is one.

```sh
mkdir -p ~/life-archive-data/platform-exports/calls/mac     # the sync's rolling folder; with the job stopped
sqlite3 -readonly "$HOME/Library/Application Support/CallHistoryDB/CallHistory.storedata" ".backup '$HOME/life-archive-data/platform-exports/calls/mac/CallHistory.storedata'"
npm run archive -- backup before-import-calls
npm run archive -- import call-history ~/life-archive-data/platform-exports/calls/mac/ --contacts ~/life-archive-data/platform-exports/addressbook/mac/
```

Check: the import's count of calls added; `import-status` covers to today or the last call. `calls already here under another id, kept once` counts those matched to a call with another id, and `calls that may be one already here, kept as two` those to look at with `npm run archive -- double-calls`.

### `imessage-db`

iMessage, SMS and RCS, from the Messages app's own database on this Mac, `~/Library/Messages/chat.db`, which holds the whole history when Messages in iCloud is on.
It keeps the same ids as the iPhone's copy, so it continues an import from a backup.
Copy the database whole, and only the attachments that came since the day `import-status` names (a day or two earlier is harmless); those already imported are in the media warehouse.

```sh
day=$(date +%F); since=2026-09-27          # since: a day before import-status's "covers to"
dest=~/life-archive-data/platform-exports/imessage/$day
mkdir -p $dest
sqlite3 -readonly ~/Library/Messages/chat.db ".backup '$dest/chat.db'"
(cd ~/Library/Messages && find Attachments -type f -newermt "$since" -print0 | tar --null -cf - -T -) | tar -xpf - -C $dest
npm run archive -- backup before-import-imessage
npm run archive -- import imessage-db $dest/ --contacts ~/life-archive-data/platform-exports/addressbook/mac/
```

Names come from the address book (`--contacts`); someone added to the contacts since that copy shows by their number until the next copy (a week at most once the job runs).
Check: the import's message count by service, and `import-status` covers to today.

### `discord-call-cache`

A one-time import of calls that Discord desktop has already cached in DMs and group DMs. Import a Discord package
first so Friend Map knows which account is yours. The cache import works offline and reads the cache in place.
It keeps call IDs, times, the caller and the people who joined. It keeps no message text or attachments.
A call you started is your call notice, a message of yours in its chat; one someone else started is kept as a call
alone, never as a message from them. A chat the cache gives no kind for (one-to-one or group) is never guessed: such a
call joins a chat the archive already has, or stays a call in no chat until an import that names the kind.
Server voice sessions and calls absent from the cache are outside its coverage.

On macOS with Discord desktop:

```sh
npm run archive -- enable discord-call-cache
npm run archive -- import discord-call-cache "$HOME/Library/Application Support/discord/Cache/Cache_Data" --dry-run
npm run archive -- import discord-call-cache "$HOME/Library/Application Support/discord/Cache/Cache_Data"
npm run check-data
```

On Linux, name the `Cache/Cache_Data` folder in Discord's own configuration directory if it uses the same Chromium
cache format. The preview counts new calls, matches to existing package notices and possible overlaps with manually
logged calls. Those overlaps stay separate for review. The Calls table's **Elapsed** column measures the time from the
notice to the call's end. The connected-time totals use only **Length**, including a connected length you give the
call yourself. Later package or cache imports find the same notice by its Discord message ID.

### `discord-desktop-log`

Each time the captain was in Discord's voice on this Mac, a server's voice channel or a chat's call, from Discord desktop's own log (`~/Library/Application Support/discord/logs/renderer_js.log`, and `renderer_js.old.log` before it): when he joined, when he left and the channel, nothing else of the log.
The log keeps a few months (Discord moves the log to `.old` as it starts, and drops the one before), so the job reads it every 15 minutes, and the first import brings in all it still holds.
It never says who else was there: a server channel's session names no one (its channel, by the title Discord's package gives it, is the Calls tab's **Channel**), and a direct chat's names the person the chat is with.
A session that is a call already here is kept once, as that call, giving it the time he was on it (a notice says when it began and ended, never how long he was connected): a call in his chat it overlaps, or a notice or the phone's copy it began near (`server/voiceSessions.ts`). One he logged a call for (a Discord call of his overlapping half of it) is shown as his logged call.
It is not a call with anyone in closeness: the log cannot say with whom.
Its times are the Mac's own clock's, read in the zone the Mac is in when it is imported.

```sh
npm run archive -- enable discord-desktop-log
npm run archive -- import discord-desktop-log "$HOME/Library/Application Support/discord/logs" --dry-run
npm run archive -- import discord-desktop-log "$HOME/Library/Application Support/discord/logs"
npm run check-data
```

Check: `Calls: N new` are the sessions that are no call already here; the tallies say how many were (and how many he logged), and how many were too short (under ten seconds) or still going, left for a later import.
On Linux, Discord keeps the same logs under `~/.config/discord/logs`; the job is this Mac's only, so import it by hand there.

## From an iPhone backup

A local backup holds the iPhone apps' own databases.
It is the only source for WeChat (the Mac app's databases are encrypted), and the most complete one for WhatsApp. WhatsApp's calls do not wait for a backup: they arrive from the Mac app every 15 minutes ("Live", above).
Encrypted ("Encrypt local backup" in Finder), it holds the phone's own call history too, every app's calls in it (Discord's server voice channels and direct calls, Messenger's, Telegram's and the rest, with how long each was), which iOS leaves out of an unencrypted one; and Health data, saved passwords and website history, which the archive does not read.
The importers read an encrypted backup with its password, which the captain keeps in his password manager and once in this Mac's login Keychain, or on a locked volume in its sign-ins file (docs/locked-volume.md; "the Keychain" below is whichever it is) (`npm run module -- friend-map iphone-backup-password save`, below); an unencrypted one needs none.
Its address book is no longer needed: the Mac's Contacts are newer ("The address book", above).
It does not hold Instagram, Telegram, Signal, Discord or Messenger messages.

### Taking the backup

Finder keeps one backup of the phone, in `~/Library/Application Support/MobileSync/Backup/<device id>/`, and each backup after the first brings it up to date in place, sending only what changed.
A backup is taken only when the captain asks for one ("A backup the captain asks for", below): plugging the phone in starts none.
**One starter.** While the iPhone's cable trigger is installed (docs/iphone.md's "On the cable"), the top-up is the only thing that starts a backup of the phone: nobody runs `idevicebackup2` by hand or clicks **Back Up Now**. The phone serves one backup at a time and refuses a second within 30 seconds, which looks like a fault of the phone. Finder takes only a phone's first backup, when the folder holds none for it.
**How long.** A whole-phone backup, measured on this Mac: 328.5 GB in 260,509 files, about 11 hours on a USB spinning disk (about 9 hours receiving at 36 GB an hour, then the phone filing 60 to 70 files a second). Later backups send only what changed and take 15 to 25 minutes. A whole-phone backup that stops part way does not carry on: the next one starts again from the first file. Auto-Lock needs no change: the phone must be unlocked when a backup starts, and locking during one does not stop it.
With "Encrypt local backup" ticked, the backup holds the phone's call history, and the importers decrypt it with the password kept in the Keychain (step 7 below); unticked, it holds no call history.
Finder's labels below are Apple's ([back up with Finder](https://support.apple.com/guide/mac-help/update-back-up-and-restore-your-device-mchla3c8ed03/mac), [Wi-Fi](https://support.apple.com/guide/mac-help/sync-content-between-your-mac-and-iphone-or-ipad-over-wi-fi-mchlada1d602/mac), [Back Up Now](https://support.apple.com/en-us/108796), [encryption](https://support.apple.com/en-us/108353), [where backups are](https://support.apple.com/en-us/108809), [the alert at each backup](https://support.apple.com/en-us/109054); checked 2026-10-21 on macOS 26).

**Once, by cable [captain].** The first backup is the whole phone (328.5 GB here, about 11 hours), so the disk it goes to needs that much free: check first, and if this Mac has not got it, set up "Keeping the backup on another disk" (below) before step 5.
Switching encryption on makes the next backup a whole one again, written over the one there: move that one off first when the disk has not room for both ("Switching encryption on", below).

1. Plug the phone into this Mac with a USB-C cable (a USB-C 3 one: USB 2 caps it at about 35 MB/s) and unlock it. If it asks, tap **Trust** and enter its passcode.
2. Open a Finder window and click the phone in the sidebar, under Locations.
3. Click **General** in the row near the top.
4. Under Backups:
   - choose **Back up all of the data on your iPhone to this Mac**;
   - tick **Encrypt local backup**, and make up the backup's password: Finder asks for it twice. Keep it in your password manager (a backup whose password is lost cannot be read, and only resetting the phone's settings lets a new one be set); leave "Remember this password in my keychain" unticked, as the next step keeps it for the archive.
5. Click **Apply**, then **Back Up Now** (ticking the box may start the backup by itself). The phone asks for its passcode: enter it.
6. Leave both alone until it finishes: when it is done, Backups shows the date and time of the last backup to this Mac.
7. In a terminal, `npm run module -- friend-map iphone-backup-password save`, and type the same password twice (nothing shows as you type). It keeps it only once it opens the backup Finder just took; a backup not yet finished cannot check it, so it keeps it unchecked and says to let it finish, or take it again, then run `check`. `... iphone-backup-password check` says again whether the saved one opens it, and whether the backup holds the call history.

**In Finder, by cable [captain]**, only on a Mac without the cable trigger (with it, the top-up is the one starter):

1. The phone plugged into this Mac and unlocked (and, when the backup lives on another disk, that disk plugged in).
2. In Finder, click the phone in the sidebar, then **General**.
3. Click **Back Up Now**. The phone asks for its passcode: enter it. That is all.
4. It is done when Backups shows today's date and time as the last backup. Later backups send only what changed since the last, so they take far less than the first.

When Finder says the backup failed or was cancelled, click **Back Up Now** again.

**Then [terminal].** `npm run module -- friend-map extract-wechat` (and `extract-calls`, and `take-from-backup`) with no folder reads the backup Finder took last (the newest of the folders in `~/Library/Application Support/MobileSync/Backup/` holding a `Manifest.db`) and refuses one that has not finished; the terminal needs Full Disk Access to read it. An encrypted one is read with the Keychain's password (`npm run module -- friend-map iphone-backup-password save` keeps it there), else with the password typed at the terminal's prompt, with nothing shown (off macOS, where there is no Keychain, or a backup this Mac keeps no password for). The password is never put in another file or an argument; off macOS a run with no terminal (the top-up's) cannot open an encrypted backup for now.
The archive keeps what each import brought, and `platform-exports/wechat/<day>/` keeps each backup's WeChat files, so the backup being brought up to date in place loses nothing.

**The top-up, over the cable [captain's passcode].** `npm run module -- friend-map iphone-topup` does the backup over the cable and the import in one, at most once a day (`jobs/iphoneTopup/round.ts` says each step). It is run by hand, when the captain asks: `settings.json`'s `iphone.onCable` does not name it, so the cable trigger starts no backup. (Named there as `["friend-map", "iphone-topup"]`, the trigger would run it at each plug-in, unlock and 00:05; docs/iphone.md's "On the cable".)
It needs libimobiledevice (`brew install libimobiledevice`: `idevice_id`, `ideviceinfo`, `idevicenotificationproxy` and `idevicebackup2`), the phone trusted by this Mac, Xcode (its `devicectl` says which phone is the owner's), and Full Disk Access for the trigger's launcher (`life-archive-iphone`), which reads the backup's folder.

- When `~/Library/Application Support/MobileSync/Backup/` is missing because the encrypted volume it links into is locked (as macOS leaves it after every restart, and after its disk is plugged in again: "Keeping the backup on another disk", below), it unlocks the volume with its password from the Keychain (`npm run module -- friend-map iphone-backup-volume-password save` keeps it there, checked against the volume), the password handed to `diskutil` on its standard input alone. When it cannot (no password saved, or `diskutil` refuses it), it starts no backup and fails at the `volume` stage, saying why, as `status` then says too.
- It does nothing, and prints nothing, when `~/Library/Application Support/MobileSync/Backup/` is missing (the disk it links to is not connected), when the phone is not on the cable within ten seconds (`--wait <seconds>`), or when the phone itself counted a backup into that folder today (its `LastiTunesBackupDate` after this Mac's midnight, matching the folder's `Status.plist`), whether this job took it or it was taken by hand. Freshness comes from the backup and the phone, never from the job's own last run, and never from `Status.plist` alone: the backup writes it "finished" before the phone's last check, so a run that drops after that leaves it looking fresh. A phone with no backup there yet is never backed up by it: its first backup, the whole phone, is taken in Finder.
- While the phone is locked it starts no try, so none is counted and no passcode is asked for with nobody there: it exits 75, and the trigger, told by the phone the moment it is unlocked, runs it again.
- Otherwise it backs the phone up over the cable, and the moment the phone asks for its passcode it tells firstmate (`iphone-topup passcode: ...`): the captain types it on the phone, then leaves the phone on the cable until the run says finished, 15 to 25 minutes. It never asks for a full backup, but the phone sends the whole of itself when the folder's last backup did not finish (switching encryption on, or a whole one stopped part way) or the phone counts none; then its started and passcode lines say the backup is the whole phone and takes hours. No clock ends a backup: only the phone's own verdict, or the phone leaving the cable, does. A try that could not reach the phone is tried again while the wait lasts; one that got further never is, since it would ask for the passcode again: not in that run, nor in any other until the next day's first (`iphone-topup/asked.json` in the archive's folder keeps when each phone's backup last got as far as its passcode; with that file moved away, the next run tries at once), and its note to firstmate is one a day. A try that failed with the phone off the cable (missing from `idevice_id -l` as it ended) gives the day's try back, so plugging it in again tries again, and its line says so.
- While the backup runs it watches the link: when the phone has been missing from `idevice_id -l` at a third or more of the looks over three minutes, and nothing came in meanwhile, it stops idevicebackup2 (which otherwise waits forever when the link dies between two files) and fails, saying the phone came off the cable. A shorter drop stops it too, once nothing has come in for half an hour after.
- When the backup finished (idevicebackup2 says so, `Status.plist` says finished, and the phone, asked afterwards, says its own last-backup date moved to this run), it opens the backup once (an encrypted one with the Keychain's password, else the one typed at the terminal when it was run from one), copies WeChat and, from an encrypted one, the phone's call history out of it, backs up the archive (`before-import-iphone`), imports WeChat, then the call history through each call import that is switched on (`call-history`, then `call-history-discord` and the rest), and runs check-data, as the `wechat-ios` and `call-history-discord` steps below do. Each copy is its own: the call history's failing, or finding that day's `calls/iphone/<date>/` there already (an `extract-calls` by hand, left as it is), never stops WeChat's import, and WeChat's failing (that day's `wechat/<date>/` there already, or no WeChat account in the backup) never stops the call history's, though the run is then failed; the last line says which. What it decrypts to read the backup is worked on in the archive's own folder (friend map's `media/.incoming/`), never the system's temporary one, and removed after; one a stopped run left is removed by the next. When it did not, it imports nothing.
- Its last line says how it went: `iphone-topup finished: ...` (exit 0) or `iphone-topup failed: ...` (exit 1), with what the backup brought, how long it took and what the imports brought, by counts (an unencrypted backup's line says it held no call history); firstmate is told it, a failure once a day for each stage it fails at (`iphone-topup/told.json`; a note that could not be sent is sent by the next run that fails there), and a run that crashes is told as a failure too, once a day. `npm run module -- friend-map iphone-topup status` says it again, and `~/Library/Logs/LifeArchive/iphone-topup.log` has every step and idevicebackup2's own lines.
- While a backup runs, `iphone-topup/running.json` says how it is going (`jobs/iphoneTopup/live.ts`): when it began, whether it is the whole phone, its stage (waiting for the phone, receiving, filing, finishing, importing), the last overall percent idevicebackup2 printed, and when idevicebackup2 last wrote a new line and when the backup's folder last changed; times and counts only, never a file's name. `status` prints it before the last run's line (or says its run's process is gone, when one was killed), and `status --json` gives both as JSON.
- `--dry-run` says what a run would do and backs up nothing.

### A backup the captain asks for

Plugging the phone in starts no backup: one is taken by hand, only when the captain asks.

1. `npm run module -- friend-map iphone-backup-password check` passes: the saved password opens the backup already in the folder. When it does not, start nothing.
2. With the phone on the cable and unlocked, `npm run module -- friend-map iphone-topup`. The captain types the passcode when the phone asks.

The first one after a stop is the whole phone, about 11 hours.

**The next one, while the phone still has the password set on 21 December 2026.** That password can be guessed, so the phone moves to a random one before the backup. The captain gives the passcode twice, once for the change and once for the backup.

The login Keychain (or a locked volume's sign-ins file) holds both, under the service `life-archive.iphone-backup`:

- account `password`: the password the phone holds now. The archive's commands read only this one, and it opens the copy of 23 December 2026.
- account `password-random-21-dec`: the random password made on 21 December 2026. Saving to one account never touches the other.

Follow these four steps in order, in place of the two above **[firstmate, captain's passcode]**:

1. Test the external drive's speed, without the phone.
2. Copy the value in `password` to a third account, `password-before-random`, and read it back. The copy of 23 December still needs it, and step 4 overwrites `password`.
3. Change the phone's backup password from the value in `password` to the value in `password-random-21-dec`, and confirm the change took.
4. Write the random value into `password`, run the backup (`iphone-topup`), then run `iphone-backup-password check` on the finished backup.

Backups made before the change open only with the older password. Keep `password-random-21-dec` until that check passes, and `password-before-random` as long as any copy made with it is kept. `iphone-backup-password forget` removes `password`, so do not run it in between.

The stored values are base64url-encoded JSON: read and write them through the archive's own store (`keychainStore` in `sdk/server.ts`), never with the `security` command. Print no value, and put none in an argument, another file, an environment variable or this repository.

### Keeping the backup on another disk

Finder writes backups only to `~/Library/Application Support/MobileSync/Backup/`; where they go is not a setting.
To keep it on another disk, that folder becomes a link to a folder there.

1. Give the external disk an encrypted APFS volume of its own, beside any other volume sharing the disk's free space (on the Time Machine disk, a second volume beside the backup one), named, say, `iPhone Backup`, with a **reserve** set when it is made: without one, Time Machine takes every free byte of the disk and the backup has nowhere to go. The password is a random one that Infinitary Secrets generates and keeps under a clear name (`iphone-backup-volume-password` here), handed to `diskutil` through stdin in one approved run and never seen, put in an argument, a file or a log; by hand, `-passprompt` types it instead, and fails with `restricted by Sandbox (-69464)` until the terminal is allowed under System Settings > Privacy & Security (Full Disk Access, or Files and Folders). The same password is also kept in this Mac's login Keychain (`npm run module -- friend-map iphone-backup-volume-password save`, given on its standard input), which is where the top-up reads it from to unlock the volume:

   ```sh
   diskutil apfs addVolume <container> "APFS" "iPhone Backup" -reserve 1000g -stdinpassphrase    # APFS (Encrypted) in Disk Utility's Add Volume
   ```

   Size the reserve for two whole backups as large as they are now, with room to grow (here 1000g, a whole backup being about 480 GB), since a whole backup may need room beside the old one until it finishes, and one can still come when backups are taken only as asked. Time Machine then trims its own oldest backups to fit what is left, so a larger reserve costs history. A backup that outgrows half the reserve needs a new volume. The reserve is never shrunk after the fact: to change it, make a new volume, which needs that much unallocated space in the container first, and make its `Backup` folder again for the link below. The old volume goes only once a checked copy of the backup is off it: move it across when the container has room for the new reserve beside the old volume, else copy it to the NAS as step 2 of "Switching encryption on" does and copy it back once the new volume is made; either way check the copy now in the new volume (`npm run module -- friend-map iphone-backup-password check "<its folder>"`), and keep the NAS copy until that passes. Deleting the old volume frees its Capacity Consumed, which is never less than its reserve, and the system may return that space slowly, over an hour or more: read `diskutil apfs list` for the container's Not Allocated before choosing how many Time Machine backups to delete, and delete no more than the new reserve needs.
2. **[terminal]** with Finder showing no backup under way, and the terminal given Full Disk Access:

   ```sh
   cd ~/Library/Application\ Support/MobileSync
   mkdir -p "/Volumes/iPhone Backup/Backup"
   mv Backup/* "/Volumes/iPhone Backup/Backup/" 2>/dev/null    # a backup already here moves with it
   rmdir Backup && ln -s "/Volumes/iPhone Backup/Backup" Backup
   ls -l ~/Library/Application\ Support/MobileSync    # Backup -> /Volumes/iPhone Backup/Backup
   ```

3. Take the first backup as above.

While the disk is not plugged in, the link leads nowhere: Finder's backup fails, and `extract-wechat` says the disk is not connected.

**An encrypted volume needs unlocking after every restart.** macOS leaves an encrypted volume locked after this Mac restarts and after its disk is plugged in again, and until it is unlocked the link leads nowhere too. The top-up unlocks it before it starts a backup, with the password `npm run module -- friend-map iphone-backup-volume-password save` keeps in the Keychain (given on its standard input, or typed twice; it keeps one only once `diskutil` says it unlocks the volume); `... iphone-backup-volume-password forget` removes it. Anything else that reads the backup (`extract-wechat` by hand, say) finds the volume locked until the top-up or someone has unlocked it.

**Time Machine.** Kept on this Mac, the backup is in the home folder, so Time Machine copies it too (about 300 GB more on its disk, and the changed files after each backup).
Behind the link it does not: Time Machine keeps the link, not the volume it leads to, and by default leaves an external disk's volumes out.
To keep it on this Mac but out of Time Machine: System Settings > General > Time Machine > Options, then **+** and choose `~/Library/Application Support/MobileSync/Backup` ([excluding files](https://support.apple.com/guide/mac-help/exclude-files-from-a-time-machine-backup-mh15622/mac)).

### Switching encryption on

Ticking "Encrypt local backup" makes the next backup a whole one again (328.5 GB in 260,509 files here, about 11 hours by cable to a USB spinning disk), written over the unencrypted one; Apple does not say whether it needs room for both meanwhile, so the safe way gives it an empty folder.
**Never pass a folder to `idevicebackup2 encryption on`.** The word straight after `encryption on` is taken as the new password, so a folder written there becomes the phone's backup password.

On a disk without room for both [firstmate, then captain]:

1. Let any top-up under way finish (`npm run module -- friend-map iphone-topup status`).
2. Copy the unencrypted backup to the NAS, beside a note saying why it is kept and when it goes (`rsync -a "<backup folder>/" nas:<folder>/`), and check the copy is whole (the same again with `-n --itemize-changes` lists nothing).
3. The captain removes the local copy (only he decides that), leaving `MobileSync/Backup/` empty. Until the first encrypted backup is in, a top-up finds no backup there and says so: expected.
4. The captain takes the first backup in Finder, "Once, by cable" above, with "Encrypt local backup" ticked, then saves its password (step 7).
5. Its imports by hand, as the top-up would have run them: `iphone-backup-password check`, then the `wechat-ios` and `call-history-discord` steps below. From then on the top-up runs them.

### Taking files out of a backup

A backup keeps each file under the SHA-1 of its name (encrypted, each with its own key, in an encrypted one), and lists them in `Manifest.db`.
`take-from-backup` copies the files of one domain whose path matches (SQL's LIKE: `%` for any run of characters) into a folder, at their own paths, decrypting them from an encrypted backup:

```sh
take() { npm run module -- friend-map take-from-backup "$@"; }    # take <domain> <relativePath, % for any> <into folder> [--backup <folder>]
```

The iPhone's own address book is in it too (`take HomeDomain 'Library/AddressBook/AddressBook.sqlitedb%' <folder>`), but the Mac's Contacts are newer and name people instead ("The address book", above).

### `wechat-ios`

WeChat, from the iPhone app's own databases, which `extract-wechat` takes out of the backup (on this Mac, or `host:folder` over ssh) into `data/platform-exports/wechat/<the backup's date>/`:

```sh
npm run module -- friend-map extract-wechat    # Finder's backup; or name a backup folder, here or host:folder
npm run archive -- backup before-import-iphone
npm run archive -- import wechat-ios ~/life-archive-data/platform-exports/wechat/<the backup's date>/
```

Check: the import's counts, including the messages it kept without their content or skipped because WeChat compressed them (archive.md, "WeChat": the `dictionary` setting reads them); `import-status` covers to the backup's day.
No computer use: the backup and the commands are the terminal's, the passcode the captain's.

### `call-history-discord`

Discord's calls as the phone's call history keeps them: every call Discord handed to iOS (its server voice channels and its direct and group calls), with when, how long it was connected, which way, voice or video, and the people on it as Discord named them.
Discord's own records keep no server voice channel's call ("`discord-call-cache`", "`discord-package`"); this and Discord desktop's log on the Mac ("`discord-desktop-log`") are the sources of those.
It reads the same `CallHistory.storedata` as `call-history`, taken out of an encrypted backup by `extract-calls` into `data/platform-exports/calls/iphone/<the backup's date>/`, for Discord's calls alone, onto the `discord` platform.
A call Discord's own records hold too (a call notice in a direct chat) is kept once: the phone's copy is matched to it by when it began (within two minutes), which way and with whom, and gives it the length the notice never had (`server/callCopies.ts`).
It is off until switched on, once the first encrypted backup has shown how Discord names the people on its calls (`--dry-run` shows what it would add, by counts):

```sh
npm run module -- friend-map extract-calls    # Finder's backup; prints its calls by app, counts only
npm run archive -- backup before-import-iphone
npm run archive -- import call-history ~/life-archive-data/platform-exports/calls/iphone/<the backup's date>/
npm run archive -- import call-history-discord ~/life-archive-data/platform-exports/calls/iphone/<the backup's date>/ --dry-run
npm run archive -- enable call-history-discord    # once its dry run looks right; the top-up then imports it
```

Check: the import's Calls line and its tallies (`calls the app's own records hold, kept once`); `call-history`'s tallies count the calls through each app it leaves to these.

#### `call-history-instagram`

Instagram's calls, as `call-history-discord` reads Discord's.

#### `call-history-messenger`

Messenger's calls, as `call-history-discord` reads Discord's; a call Messenger's export holds too is kept once.

#### `call-history-signal`

Signal's calls, as `call-history-discord` reads Discord's (only when Signal's "Show calls in Recents" is on).

#### `call-history-telegram`

Telegram's calls, as `call-history-discord` reads Discord's.

#### `call-history-wechat`

WeChat's calls, as `call-history-discord` reads Discord's (only when WeChat hands them to iOS); a call `wechat-ios` holds too is kept once.

#### `call-history-whatsapp`

WhatsApp's calls, as `call-history-discord` reads Discord's; a call `whatsapp-db` holds too is kept once.

#### `call-history-x`

X's calls, as `call-history-discord` reads Discord's.

### `whatsapp-db`

WhatsApp's own databases, for history the live bridge does not have: a gap while it was unlinked, messages from before it was linked, and every call (the bridge passes on none).
`import-status` says "nothing" for it while `matrix-whatsapp` is connected. WhatsApp's calls arrive from the Mac app; the history of them that a backup holds comes in only this way, so import each new backup's.
The iPhone's copy is the whole history; the Mac app's folder (`~/Library/Group Containers/group.net.whatsapp.WhatsApp.shared/`) holds only what it synced since it was linked, which can do for a short gap (macOS asks the captain before letting the terminal read it **[captain]**). Its calls come in by themselves every 15 minutes (`npm run module -- friend-map whatsapp-mac-calls`); never import its folder for calls without that script's settings, since its Calls tab names the wrong people on about half its calls. To see first what an import would add, give it `--dry-run`: the archive is only read.

With `take` from above:

```sh
day=<the day the backup was taken>; w=AppDomainGroup-group.net.whatsapp.WhatsApp.shared
take $w 'ChatStorage.sqlite%' ~/life-archive-data/platform-exports/whatsapp/$day
take $w 'CallHistory.sqlite%' ~/life-archive-data/platform-exports/whatsapp/$day    # the Calls tab: calls no chat records, and their lengths
take $w 'LID.sqlite%' ~/life-archive-data/platform-exports/whatsapp/$day
take $w 'Message/Media/%' ~/life-archive-data/platform-exports/whatsapp/$day
npm run archive -- backup before-import-whatsapp
npm run archive -- import whatsapp-db ~/life-archive-data/platform-exports/whatsapp/$day/ --contacts $(ls -d ~/life-archive-data/platform-exports/addressbook/*/ | tail -1)
```

Messages already in the archive from the live bridge are the same rows (both use WhatsApp's own ids), so only the gap is added.
Calls are keyed by WhatsApp's call id, so a call in an older backup too is counted once.
Check: the import's tallies count the calls only the Calls tab has, the three-way calls outside a group chat (each a call in no chat, with anyone on it the copy has no chat with counted unnamed), and those left out (one with no one on it, or no one the copy has a chat with); its Calls line counts the three-way calls new, changed and already had.
The same function takes the iPhone's Messages database, should the Mac's ever lack something: `take HomeDomain 'Library/SMS/sms.db%' <folder>` and `take MediaDomain 'Library/SMS/Attachments/%' <folder>`, then `import imessage-db <folder>`.

## From the platform

Each platform makes its own export when asked and says when it is ready; the request is a few screens, then a wait.
Download it into `~/Downloads`, then file it as in "Every import, the same way".

### `facebook-dyi`

Messenger as Facebook keeps it: every chat that is not end-to-end encrypted (and the history of those that became so), archived, filtered and message-request chats, groups and pages.
With `messenger-export` it makes the whole of Messenger.

- **Through the export rounds**: each week, by itself ("Computer-use help", above); what follows is for doing it by hand.
- **Where**: Accounts Center (accountscenter.facebook.com, or Facebook > Settings & privacy > Settings > Accounts Center) > Your information and permissions > Export your information (or Download your information) > Create export (or Download or transfer information) > the Facebook profile > Export to device. Meta now chooses what goes in on the last screen, Confirm your export: Customize information, Clear all in every section, then **Messages** only.
- **Options**: date range **custom, from the day `import-status` gives** (all time for a first import); format **JSON**; media quality **higher**; then Start export (or Create files).
- **Wait**: minutes to a couple of days (a first, whole-history one, tens of GB, takes the longest); Facebook notifies and emails, and the files are on the same page under available downloads for about four days.
- **Arrives as**: one zip or several parts, `facebook-<username>-<date>-<n>.zip`. Put every part in one folder, `data/platform-exports/messenger/<date>/`, and `exports unpack` it (it unpacks a zip stored inside a part too).
- **Import**: `npm run archive -- import facebook-dyi ~/life-archive-data/platform-exports/messenger/<date>/` (progress shows as it goes; a big one takes a couple of minutes).
- **Check**: Messenger's count in `coverage` goes up; `import-status` covers to the export's newest message.

Computer-use steps (browser):

1. Open accountscenter.facebook.com/info_and_permissions/dyi/. **[captain]** if it asks to sign in or for a code.
2. Create export (or Download or transfer information); choose the Facebook profile; Export to device.
3. On Confirm your export: Customize information, Clear all in every section, tick only Messages, save. Date range: Custom, then its Edit: type the day given into Start date as the box writes it (`Oct 9, 2026`), with nothing after it, and pick today in End date's calendar; Save, then the Date range panel's Save, after which the page's Date range names the range (checked by hand in an export browser on 2026-10-23). Format: JSON. Media quality: Higher quality. Read the page back before going on.
4. Start export. If it asks for the password again (it did each time in October 2026): in the export rounds, the round's bridge types it from the vault ("This Mac's schedule", above); by hand, **[captain]**.
5. Report the request and the time. When the email or notification says it is ready, return to the same page and download every part into `~/Downloads`. The password asked for again there is filled the same way.

### `messenger-export`

Messenger's end-to-end-encrypted chats, which Facebook's download does not hold, from Messenger's secure storage: the whole of it each time (it takes no dates), deduplicated on import.

- **Through the export rounds**: each 30 days, by itself ("Computer-use help", above), from messenger.com in the export browser; what follows is for doing it by hand. Each download is the whole history (easily a GB zipped, as much again unpacked), so monthly rather than weekly; Facebook's weekly export has every chat that is not encrypted.
- **Where**: Messenger in a desktop browser: since Meta closed messenger.com (April 2026) that is facebook.com/messages, signed in with Facebook, and the labels below were messenger.com's, to be read again there. On messenger.com it was (Chrome: one guide found Safari's download failed) > Settings, help and more (the profile picture, bottom left) > Privacy & safety > End-to-end encrypted chats > Message storage (a button) > Download message storage data (also labelled Download secure storage data); Preferences is not it. The phone app can do the same where its version has it (Settings > Privacy & safety > End-to-end encrypted chats > Message storage > Download your message storage data); the captain's phone does not.
- **Asks** **[captain]**: a sign-in to Facebook, and on a browser new to the secure storage, its PIN (or a code Meta sends) to restore it, once for that browser: the dialog "Enter your PIN to restore your chats" as soon as facebook.com/messages opens (never Don't restore messages).
- **Wait**: minutes, with the page open; then one zip, `messages.zip` (hundreds of MB), into `~/Downloads`.
- **Import**: into `data/platform-exports/messenger/<date>/` (a `-2` folder if Facebook's download has that day), `exports unpack`, then `npm run archive -- import messenger-export ~/life-archive-data/platform-exports/messenger/<date>/`. Once, before the first such import since 2026-10-15 into an archive that has older ones: `npm run archive -- repair messenger-phone-chats` (the dry run), then with `--apply` (archive.md's "Messenger's phone export"); the import is refused until it has run (it would bring every group and "Facebook user" chat in again, and photos sent together in any chat). The repair reads unsent messages' texts from the exports there, so keep them in place until it has run.
- **Check**: the import's counts (`--dry-run` first: an export already imported adds nothing); `import-status` covers to the export's newest message.

Computer-use steps (browser), as the export rounds' playbook has them. Written from Meta's labels as guides gave them in 2026, and the path to the download checked by hand in an export browser on 2026-10-22 (the download itself not yet pressed):

1. Open www.messenger.com. **[captain]** if it asks to sign in (also "Continue as"; never pressed by the worker).
2. Settings, help and more > Privacy & safety > End-to-end encrypted chats > Message storage, looking only inside the settings dialog, never at the chat list behind it.
3. Download message storage data. The PIN and, when asked for again, Meta's password: in the export rounds, the round's bridge types them from the vault (the `messenger-pin` and `facebook` logins, saved with `npm run site-host -- save-login messenger-pin` and `save-login facebook`); by hand, **[captain]**. A code is always **[captain]**'s.
4. Keep the page open until `messages.zip` has finished downloading into `~/Downloads`.

### `instagram-dyi`

Instagram's direct messages (the inbox and message requests), from its download in Accounts Center, the same format as Facebook's.

- **Through the export rounds**: each week, by itself ("Computer-use help", above); what follows is for doing it by hand.
- **Where**: Accounts Center (accountscenter.instagram.com, or Instagram > Settings > Accounts Center) > Your information and permissions > Export your information (Download your information) > Create export (Download or transfer information) > the Instagram profile > Export to device > Confirm your export: Customize information, **Messages** only.
- **Options**: date range **custom, from the day `import-status` gives** (it may default to the last year: pick All time for a first import); format **JSON**; media quality medium or higher.
- **Wait**: Meta allows itself up to 30 days; it is usually minutes to hours. Notified and emailed; downloadable on the same page for about four days.
- **Arrives as**: one zip (`instagram-<username>-<date>-<id>.zip`) into `data/platform-exports/instagram/<date>/`; `exports unpack` it.
- **Import**: `npm run archive -- import instagram-dyi ~/life-archive-data/platform-exports/instagram/<date>/`.
- **Check**: the import's counts; `import-status` covers to the export's newest message.

Computer-use steps (browser): as for `facebook-dyi`, at accountscenter.instagram.com/info_and_permissions/dyi/, choosing the Instagram profile, Messages only, the custom range from the day given, JSON. **[captain]** for a sign-in or a code; the password asked for again at Start export (October 2026) as for `facebook-dyi`: Meta's one password, which the round's bridge types from the vault (the `facebook` login, saved with `npm run site-host -- save-login facebook`); by hand, **[captain]**.

### `x-archive`

X's direct messages, one-to-one and group, from "Download an archive of your data": the whole archive each time (it takes no dates), deduplicated on import.
X's newer encrypted chats (XChat) are not readable from it; the import counts them.

- **Where**: x.com > More > Settings and privacy > Your account > Download an archive of your data (x.com/settings/download_your_data).
- **Asks**: the password, then a code sent by email or SMS **[captain]**; then Request archive.
- **Wait**: a day or more ("may take a few days"); X notifies and emails, and the Download archive button appears on the same page.
- **Arrives as**: `twitter-<date>-<hash>.zip` (tens of MB) into `data/platform-exports/x/<date>/`. It can be imported as it is; `exports unpack` it when it holds DM media.
- **Import**: `npm run archive -- import x-archive ~/life-archive-data/platform-exports/x/<date>/`.
- **Check**: the import's counts; `import-status` covers to the archive's newest message.

Computer-use steps (browser):

1. Open x.com/settings/download_your_data. **[captain]** if it asks to sign in.
2. Enter the password and the code it sends **[captain]**.
3. Request archive. Report the time.
4. When X says it is ready, return to the page and Download archive into `~/Downloads`.

### `signal-export`

Signal's chats, one-to-one and group, from Signal Desktop's own export (Signal's backup format, as JSON lines): everything Signal Desktop holds, each time.
Signal Desktop must be linked and hold the history: linked once with "Transfer message history", it keeps receiving while it is opened now and then.
Disappearing messages are not in it.

- **On the captain's Mac, by hand**: no round does it. Signal Desktop's export first asks macOS for the user's presence (Touch ID, else the login password) through the Mac's Secure Enclave, and a virtual Mac has none: in one the check fails at once (CryptoTokenKit error -7), with no dialog, and Signal cancels the export. The export rounds' collector (`npm run module -- friend-map mac-exports`, or `site-host-exports` when no platform is on this Mac) reminds him through firstmate once the archive's Signal reaches back 38 days, a week before Signal unlinks a desktop left unused for 45 days, and every 3 days after (days 38, 41, 44 and on): Signal is kept infrequent on purpose, since most of the captain's Signal messages disappear.
- **Where**: Signal Desktop > Settings > Chats > Export chat history; include attachments if it offers to.
- **Asks**: the Mac's login password **[captain]**, and a folder to save into.
- **Wait**: a minute or so; it writes `signal-export-<date>-<time>/` (`metadata.json`, `main.jsonl`, and `files/` with attachments).
- **Import**: move that folder into `data/platform-exports/signal/<date>/`, then `npm run archive -- import signal-export ~/life-archive-data/platform-exports/signal/<date>/`.
- **Check**: the import's counts; `import-status` covers to the export's newest message.
- **Unlinked, or missing history**: relink Signal Desktop with Transfer message history (Signal on the phone > Settings > Linked devices, scan the code Desktop shows) **[captain]**; the transfer brings all chats but only the last 45 days of media. Signal's rules (its "Linked Devices" help, September 2026): the phone must come online at least every 30 days, a linked device unlinks after 45 days unused, at most 5 linked devices, and a device linked without the transfer gets the history only by reinstalling and linking again.

Computer-use steps (Mac app, so the ChatGPT desktop app's Computer Use plugin, or the captain): open Signal Desktop; Settings > Chats > Export chat history; **[captain]** the Mac password; save to `~/Downloads`; report the folder's name.

### `discord-package`

The captain's own Discord messages (DMs, group DMs and server channels; never anyone else's), from Discord's data package: the whole of it each time, deduplicated on import.

- **Through the export rounds**: each 30 days, by itself ("Computer-use help", above): with `exports.hosts.discord` `"mac"`, this Mac's collector fetches the package from Discord's email too, and the captain opens the link only when a note asks him to ("This Mac's schedule", above). With `"site-host"`, he opens the emailed link himself **[captain]**, in the site host's signed-in browser's view (`ssh <host> view on`, then the link it prints), since only that host's round takes the package; what follows is for doing it by hand.
- **Where**: Discord (the app, or discord.com/app in a browser) > User Settings > Data & Privacy > Request Data (Request all of my data) > choose **Messages** only > Submit. On the phone only everything can be requested.
- **Activity, once** (the captain, 12 December 2026): the next request ticks **Activity** too (the rounds' plan says `activity: true` until one such request's package is downloaded), to see whether Discord's own record of his voice sessions (`activity/analytics/events-*.json`'s voice connection events, with their times, servers and channels) covers what Discord desktop's log on the Mac does (`discord-desktop-log`). The import reads Messages and Account alone, so Activity changes nothing it brings. When that package arrives, compare the two by counts and times only (which sessions each has, over the same weeks) and tell the captain; whether to read Activity for good is his.
- **Wait**: Discord allows itself up to 30 days; a few days is usual. It emails a link, valid for about 30 days. One request each 30 days: until then the page says when ("You can request again on ...") and Request Data is disabled.
- **Arrives as**: `package.zip` (small) into `data/platform-exports/discord/<date>/`; it can be imported as it is.
- **Import**: `npm run archive -- import discord-package ~/life-archive-data/platform-exports/discord/<date>/`.
- **Check**: the import's counts; `import-status` covers to the package's newest message.

Computer-use steps (browser):

1. Open discord.com/app. **[captain]** if it asks to sign in or for a code.
2. User Settings (the gear) > Data & Privacy > Request Data; tick only Messages (and Activity too, once: above); Submit.
3. Report the time and what Discord says about the wait.
4. When Discord's email comes, the captain opens its download link in that profile, or gives the worker the link **[captain]**; the worker saves `package.zip` into `~/Downloads`.
