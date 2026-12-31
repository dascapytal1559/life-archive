# The archive on a locked volume

By default the archive's folder is an ordinary folder, readable whenever its account is signed in. On a Mac it can sit on
an encrypted APFS volume instead, locked from every restart until its owner unlocks it from a phone. Nothing else about
the installation changes: the same account runs the same per-user launchd agents, no program runs as root, and Linux and
every installation that names no volume work as they always did.

It protects a Mac that is stolen, or restarted by someone else: what is on the disk is unreadable without the passphrase.
It does not protect an open archive from a program running as the same account.

## What happens

**While it is locked**, nothing of the archive is there: the volume's mount point under `/Volumes` does not exist, and an
ordinary account cannot make a folder in its place.

- Each launchd agent waits, writing nothing but a line in `~/Library/Logs/LifeArchive/`, and does its job when the volume
  opens. A job due every 15 minutes that is already waiting is not started twice, so what arrived meanwhile (messages,
  calls, recordings, photos) is brought in once, by its usual run.
- Every command, and every agent's call, fails with one sentence: "The archive is locked, so nothing was read or written:
  unlock it at `<the page>`." A command exits 2, a call is answered 503.
- The server's agent serves one small page at the archive's address in the server's place. It takes the passphrase, hands
  it to `diskutil` on its standard input, and keeps it nowhere: no file, log, argument or environment variable holds it.

**After a restart** the owner's phone gets one notification that opens the page, and one reminder if the archive is still
locked 30 minutes later. Between 22:00 and 07:00 it is delivered quietly, to wait for the morning. Nothing else is sent: an
archive its owner locks later, or one that waits for its first passphrase, says nothing. "The notice on the phone" below
says what carries it there.

**When it opens**, the server starts at the same address, the waiting jobs run, and a nightly NAS backup whose 06:00 passed
meanwhile runs then. What an earlier start left in the archive's own temporary folder is deleted.

## What is on the volume

Beside the archive's folder is one of the archive's own, `.life-archive/`, for what is not its data, so no backup of the
archive's folder holds it, and nothing else on the volume is ever cleared or taken for it. `LIFE_ARCHIVE_DATA` has to lead,
through any link, to another folder on the volume: one that leads off it, into `.life-archive/` or to the whole volume is
refused. So is a link, or another disk mounted, at `.life-archive/` or a folder of its own.

| On the volume | What it is |
|---|---|
| `<the archive's folder>/` | the archive, as docs/data.md describes it |
| `.life-archive/sign-ins.json` | the sign-ins the Keychain holds otherwise, readable by the account alone |
| `.life-archive/bridge.key` and `bridge.pub` | the local login bridge’s private key (0600, never copied) and public half; the sealed logins and trail stay in the archive |
| `LIFE_ARCHIVE_BROWSER_FOLDER` | the export browser’s private folder, when named; otherwise `export-browser/` in the archive |
| `.life-archive/tmp/` | temporary files (`TMPDIR` of every process of the archive's), which hold copies of recordings, photos and exports |
| `.life-archive/codex/` | Codex's home for the archive (`CODEX_HOME`, `CODEX_SQLITE_HOME`): its sign-in, its settings, and its databases, whose log keeps the text of what it was asked |
| `.life-archive/logs/` | the jobs' and the server's logs: where a document names one in `~/Library/Logs/LifeArchive/`, it is here instead |
| `.life-archive-setting-up` | there from before the first passphrase is set until the first unlock: while it is, nothing uses the volume |

Off it stay the code, the agents' launchers, each agent's own waiting log and `locked-notice.json` (what this restart was
told), in `~/Library/Logs/LifeArchive/`.

## The export browser

Run Chrome, the rounds, the balance check and the archive in the same signed-in account. The screen can stay locked.
To use a separate folder on the encrypted disk, set `LIFE_ARCHIVE_BROWSER_FOLDER=/Volumes/LifeArchive/Browser` in
`.env.local`. Choose a short, new, non-hidden folder directly under the mount point, outside the archive, not one of the
other folders backed up to the NAS. Its path plus `/agent.sock` must fit the system’s Unix socket limit. The browser
creates it, `profile/` and `downloads/` with mode 0700. A link, another disk, an overlap with the archive or permissions
that would let others in stop it. The agent’s session, the phone stop and checkout discovery all use that same folder.

Scheduled exports and gift card checks wait at the launch gate. A direct command against a locked archive exits 2 as
above. The jobs also use the SDK’s `whileArchiveOpen` (5.58.0): if the volume was locked after settings loaded, they
wait again before starting work. An open directory holds the mount busy through cleanup, so a normal lock during a
write cannot replace the disk under a job. Let work finish before locking; never force an unmount. To revert the folder
setting, stop browser work, remove the setting and restart the archive; the profile in the separate folder stays put.

## Setting one up

1. Make a volume in the disk's APFS container and read its UUID. Name it as you like, but with no apostrophe, quote or
   backslash, which is refused: the command that gives restic the backup's password could not hold one.

   ```sh
   diskutil apfs list                                    # the container, such as disk3
   diskutil apfs addVolume disk3 APFS LifeArchive        # not encrypted yet: the page sets the passphrase
   diskutil info /Volumes/LifeArchive | grep "Volume UUID"
   ```

2. In the serving checkout's `.env.local`:

   ```sh
   LIFE_ARCHIVE_VOLUME=<the UUID>
   LIFE_ARCHIVE_DATA=/Volumes/LifeArchive/life-archive
   LIFE_ARCHIVE_ALLOWED_HOSTS=your-mac.tail1234.ts.net:8443   # with the port Tailscale serves it on, unless it is 443
   LIFE_ARCHIVE_WAITING=Backup and exports                    # optional: what the page says waits
   ```

3. Install the server's agent: `npm run keep-running -- install`. It is the one command that runs before the volume opens,
   as the page is its agent's.
4. Open the archive's address on your phone. The page asks for a new passphrase of at least 15 characters. Let the phone's
   password manager make and save it, **in one this Mac cannot open**: a manager that syncs to the Mac (Apple's Passwords,
   through iCloud) would keep the key beside the lock. Without the passphrase nobody can open the archive.
5. Unlock it with that passphrase. Only then does anything get written there, so a passphrase that was saved wrong costs
   nothing.
6. To make a new archive, make its folder there now (SETUP.md's step 3) and go to step 9, connecting each service and
   signing Codex in as you need them. To move one in, copy its folder
   onto the volume **under another name**, such as `/Volumes/LifeArchive/moving-in`: the folder's own name is what starts
   the server and every waiting job. Stop everything that writes to the old folder, bring the copy up to date with it once
   more, and check the copy under the name it has:

   ```sh
   LIFE_ARCHIVE_VOLUME=<the UUID> LIFE_ARCHIVE_DATA=/Volumes/LifeArchive/moving-in npm run check-data
   ```

7. Bring in the sign-ins, and sign Codex in ("The sign-ins" and "Codex", below). A server started without them would say
   each service needs connecting again.
8. Rename the copy to the folder `LIFE_ARCHIVE_DATA` names. This is the last step of the move: the server starts within
   seconds.
9. Install every other agent again (`npm run nas-backup -- install`, and each module's): how an agent starts is written
   into it as it is installed.

To lock it by hand, stop the agents and `diskutil apfs lockVolume <the UUID>`; it refuses while a program has a file open
there. At sign-in macOS may ask for the volume's passphrase itself: cancel it, and never let it remember one in the
Keychain.

**With the screen locked** all of this works: the agents belong to the signed-in account, whose session goes on behind a
locked screen. After a restart they start once the account is signed in.

## The sign-ins

With a volume named, everything that asks the core for a secret (`server/keychain.ts`: Google Calendar's sign-ins, Polar's,
Garmin's, and any module's) and the NAS backup's password use `.life-archive/sign-ins.json` instead of the Keychain, and
`security` is never run. Each value is kept exactly as the Keychain kept it, so none need be entered again: on the Mac that has them,
pipe each one across without it being shown.

```sh
security find-generic-password -s life-archive-polar -a token -w | ssh <the Mac> 'cd <the checkout> && npm run -s sign-ins -- put life-archive-polar token'
npm run sign-ins        # which are kept, never a value
```

| What | Service | Names |
|---|---|---|
| Polar | `life-archive-polar` | `client`, `token` |
| Garmin | `life-archive-garmin-personal-api` | `personal-api-key` |
| Google Calendar | `life-archive-plans` | `client`, `accounts`, and `account:<address>` for each |
| The NAS backup | `life-archive-backup` | `life-archive` |
| An encrypted iPhone backup, and the volume it is on | `life-archive.iphone-backup`, `life-archive.iphone-backup-volume` | `password` |

## Codex

The archive's Codex (the page's question box, and what a module asks it) has a home of its own on the volume, so it uses
neither the sign-in nor the settings of `~/.codex`, which any program of the account's can read while the archive is
locked. Sign it in once, with the volume unlocked:

```sh
CODEX_HOME=/Volumes/LifeArchive/.life-archive/codex codex login    # with --device-auth on a Mac with no browser at hand
```

A setting of the owner's that the archive relies on goes in `config.toml` there. The account's own `codex` goes on using
`~/.codex`.

## The notice on the phone

A Mac's own notifications stay on its screen, so the phone's notice goes through Infinitary's inbox, where `INFINITARY_AXI`
names its command on the archive's Mac. The inbox reaches no phone by itself: a rule has to listen for the note and have
Infinitary's first mate show a card, which the owner's paired phone is sent. Two rules are needed, each for the notes of
one source, as how loudly it arrives is the card's level:

| The note's source | What the rule asks for each note |
|---|---|
| `life-archive-phone` | at once, one card at the level High, which notifies the owner and wakes nobody, with the note's sentences and its address as a link to press; nothing else |
| `life-archive-phone-quiet` | one card with the same at the level Normal, which notifies nobody and waits for the morning; nothing else |

Each note is a line saying the archive is locked and what waits, then the page's address on a line of its own. The archive
decides when one is sent and sends no other of these, so neither rule may add a reminder or hold one back.

The command answers how many rules took the note, and only when one did does the notice count as sent. An answer that does
not say is asked for again a minute later, as the same note. Where none did, or
`INFINITARY_AXI` names no command, the Mac's own screen says it once, `~/Library/Logs/LifeArchive/server.log` says that
nothing passes it on, and the way to the phone is looked for again every 10 minutes while the archive stays locked.

## Another program that keeps its data there

A program of its own, such as the chat bridges' (docs/data.md), waits the same way when its agent starts it through the
gate, with its folder on the volume:

```sh
node server/volume/when-open.ts --log /Volumes/LifeArchive/.life-archive/logs/<name>.log -- <command> [arguments]
```

Move its folder onto the volume and leave a symbolic link in its old place: while the volume is locked the link leads
nowhere, so nothing is written there by mistake.

## Where it is

`server/volume/`: `volume.ts` (which volume, and whether it is open), `when-open.ts` (the gate each agent starts through)
and `untilOpen.ts` (its wait),
`lockPage.ts` and `work.ts` (the page and what it asks of `diskutil`), `notice.ts`, `onVolume.ts` (temporary files, Codex's
home) and `signInsFile.ts`. `server/dataHome.ts`'s `archiveFolder` is where a locked archive is refused, and `server/jobs.ts`
writes the agents. The tests need no volume; to try the whole of it, use a disk image and testing data, never the real
archive:

```sh
hdiutil create -size 2g -type SPARSE -fs APFS -volname LabArchive lab && hdiutil attach -nobrowse lab.sparseimage
```
