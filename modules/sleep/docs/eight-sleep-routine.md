# The Eight Sleep routine

Eight Sleep's data export, filed when it comes: whenever the owner taps **Download data** in the Eight Sleep app, Eight Sleep emails an export, and the routine finds the email in his mail, saves the export as it came, imports it, and tells firstmate. There is nothing to record and nothing else to do by hand.

It asks Eight Sleep for nothing. Last night's sleep comes by itself through Eight Sleep's connector (the `eight-sleep` connector, `import-runbook.md`); the export is for what that does not give: the heart rate and HRV through the night (the connector gives one figure of each), the temperatures, the tossing and turning, and any night older than the connector was first read from. An export's copy of a night takes the place of the connector's (`server/nights.ts`), so one now and then is enough, and none is ever late.

**What Eight Sleep's terms say** (Australia's, updated 20 November 2026, read 20 December 2026). Section 10.5 bars using "automated means to access or collect data from the Services without our prior written consent", and 14.2 lets Eight Sleep suspend an account. So no program taps the app or calls the app's private API: until December 2026 this routine asked for the export each week by tapping the app over the Mac's cable, which that section does not allow, and the owner retired it. Downloading one's own data for personal use is allowed (8.2(g)), and that is his tap. The connector is the route Eight Sleep itself offers an assistant: its page says one may use its tools on the owner's behalf for as long as it is connected. The page says nothing of reading on a schedule; the owner chose to with that known. Section 8.2(h) bars training an AI model on the data.

The routine is the sleep module's job (`jobs/eight-sleep/`), run by a launchd agent of its own every 15 minutes.

## Asking for an export **[captain]**

In the Eight Sleep app on the phone: **Open menu** (the person icon, top right), **Help and support**, **Data privacy**, **Download data**, **Yes**. The email comes within 7 days, usually in one. Ask in the daytime: an export built while he is in bed holds that night cut off, and the import holds it back.

If the app has no Download data any more, the request goes to Eight Sleep's privacy address (its privacy policy gives it) from the account's own address, asking for a copy of the account's data in a machine-readable form.

## The flow

1. **Watch.** Every 15 minutes it searches his mail, `from:@eightsleep.com after:<day> has:attachment`, through mail-axi, the mail service that keeps a copy of it (`mail-axi search ... --json`, by the SDK's `mailAxi`), whose sync keeps each inbox within 15 minutes of Gmail. A new export is an email from Eight Sleep's own domain (checked again on the sender's address itself, as the search finds the words in a sender's name too) with `eight_sleep_data.zip` attached, later than the last one the routine filed and than the day of the last one imported by hand (30 days back when there is neither). Of several, the newest is filed, as it holds every night the others do.
2. **File.** The email and the folder are kept in `state.json` (`filing`) before anything is done, and the attachment, as the mail service hands it over (`mail-axi attachment`), is saved as it came into `platform-exports/eight-sleep/<the email's day>/` (a second export of one day into `message-<its number>/` in it). The mail service's log keeps each search and read, under the name of the routine's own key.
3. **Import**, as the import runbook says: `npm run archive -- backup before-import-eight-sleep-export`, `import eight-sleep-export <folder> --dry-run`, the import, then `npm run check-data`.
4. **Tell and archive.** firstmate is told the folder, every line of the import's counts and check-data's word. The mail service reads mail and saves drafts, and never moves a message, so the note asks firstmate to archive the email if it is still in the inbox.

## Installing it

First the mail: the mail-axi service running, with the inbox Eight Sleep writes to signed in, its command in `~/.local/bin`, and a key of the routine's own, which only reads, in a file only its owner can open. `.env.local` names that file:

```sh
EIGHT_SLEEP_MAIL_KEY_FILE=~/.config/mail-axi/eight-sleep
```

Then, from the checkout whose archive keeps the nights (the captain's copy):

```sh
npm run module -- sleep eight-sleep install        # local.life-archive-eight-sleep, every 15 minutes, with its launcher
```

Its agent is `~/Library/LaunchAgents/local.life-archive-eight-sleep.plist`, its launcher `~/Library/Application Support/LifeArchive/life-archive-eight-sleep` (`node modules/sleep/cli.ts eight-sleep run`), its log `~/Library/Logs/LifeArchive/eight-sleep.log`. It needs no permission of its own.

An installation from when it also tapped the app has `["sleep", "eight-sleep", "request"]` in settings.json's `iphone.onCable`: take it out and run `npm run iphone -- install` again, as that command is gone. A `sleep.eightSleep` in settings.json is no longer read.

## By hand

```sh
npm run module -- sleep eight-sleep status          # a filing under way, a stop, what was filed
npm run module -- sleep eight-sleep run --dry-run   # what a run would do now
npm run module -- sleep eight-sleep resume          # clear a stop, once its cause is seen to
```

An export may be filed and imported by hand too (`import-runbook.md`'s `eight-sleep-export`), in the folder of the email's day: the routine then passes over the emails of that day and before.

## When it stops

- **A filing that fails** (the export not saved, the backup, the import or its rehearsal failing): the routine records the step (`state.json`'s `halt`), raises a notification on the Mac, and tells firstmate once which step and why. Nothing more is filed until someone looks and runs `resume`; it then goes on from the same email, each step done again (the same bytes saved and the same nights imported change nothing).
- **A search that fails**, or a mail service that does not answer when the export is asked for (it is being updated, say), changes nothing and stops nothing: every run tries again, and firstmate is told once when it has failed for six hours.
- **The connector gone quiet**: when the `eight-sleep` connector has read nothing for three days, firstmate is told once, whether or not the routine is stopped. `npm run archive -- connectors` says why.
- **A crash** (an error no step expects) stops nothing: firstmate is told, once a day.

A note to firstmate that could not be sent is logged with its words; those of a search failing and of the connector gone quiet are sent again by the next run.
