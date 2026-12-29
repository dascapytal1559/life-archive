# The iPhone, over its cable

A job that must do something only the owner's iPhone can does it on the phone itself, while the phone is on this Mac's cable and unlocked: the app opened by its bundle id, each control found by its accessibility label and tapped, and each step checked by words the next screen shows. Nothing happens on the Mac's screen, pointer or keyboard, so the owner can keep using the Mac. The driver is the core's (`server/iphone/`). No job drives an app with it now: the one that did, the sleep module's, asked Eight Sleep for an export by tapping its app, which Eight Sleep's terms do not allow a program to do (`modules/sleep/docs/eight-sleep-routine.md`). Read an app's terms before writing one.

It runs on macOS only, with Xcode installed: the phone is driven through Apple's XCTest.

## How it works

- **agent-device does the hands.** [agent-device](https://github.com/callstack/agent-device) (Callstack's, MIT, pinned in `package.json`) builds a small XCTest runner once, signs it with the owner's Apple developer team, installs it on the phone, and drives the phone's own apps through it: open an app by its bundle id, read its accessibility tree, tap a control by its label, scroll, wait for words, go home (`server/iphone/agentDevice.ts`: one command a call, `--json`, every call of a run in one session of its own). The App Store apps themselves are never touched or re-signed.
- **devicectl, usbmuxd and the phone say when.** Xcode's `devicectl` says which iPhone is paired; the phone itself says over the cable whether it is locked (`ideviceinfo -k PasswordProtected`, libimobiledevice's; on the network, or without libimobiledevice, `devicectl` does); usbmuxd (`server/iphone/usbmux.ts`), the daemon every program that talks to a phone over its cable goes through, idevicebackup2 among them, says whether it is attached now, by cable or on the network (`server/iphone/device.ts`). Each answers in under a fifth of a second, asking nothing of the owner. A run starts only when the phone is connected and unlocked. devicectl's own `tunnelState` is no sign of the cable: CoreDevice's tunnel comes up only when something asks the phone and goes when idle, so a phone on the cable for hours reads `disconnected` till then. It is the sign of a phone on Wi-Fi that usbmuxd does not list (usbmuxd lists one on the network only while its "Show this iPhone when on Wi-Fi" is on): a phone whose tunnel is up counts as connected, on the network, so a run that may go on the network still starts for it.
- **A control is its label.** A tap is agent-device's `press role=button label="<label>"` (another role when the step says one): the control the app itself names so, wherever it is on the screen. A control an app exposes to no accessibility label cannot be tapped this way.
- **Every step is checked.** An app opened waits up to 30 s for words its first screen shows; a tap waits up to 20 s for words the next screen shows, or for a dialog's control to go. A step that does not see it stops the run. Nothing is tried again.

## On the cable

When the phone is plugged into this Mac, each module command `settings.json`'s `iphone.onCable` names runs, in order (`server/iphone/onCable.ts`):

```json
{ "iphone": { "onCable": [["friend-map", "iphone-topup"]] } }
```

Each is the words after `npm run module --`, and decides for itself whether anything is due: the phone's backup, once a day. Nothing runs while the phone is off the cable, or only on the network. Two launchd agents do it:

- **`local.life-archive-iphone-plugged`** sees the plug-in. macOS starts its program (`life-archive-iphone-plugged`, from `server/iphone/plugged.c`) when an iPhone's USB device appears, and as the agent is loaded, at login too, when the phone is there already; it starts the other agent and exits. It reads nothing and needs no permission. It is no job's launcher, since macOS hands the event only to the program it starts itself.
- **`local.life-archive-iphone`** is the run (its launcher `life-archive-iphone`). It waits up to ten seconds for usbmuxd to list the phone, which can come just after the USB event, then runs the commands.

**A locked phone.** A command that is due but finds the phone locked exits 75 (`PHONE_LOCKED_EXIT`, which `sdk/server.ts` hands on). The run then waits for the phone's own signal that it was locked or unlocked (`com.apple.mobile.keybagd.lock_status`, through libimobiledevice's `idevicenotificationproxy`; `server/iphone/lock.ts`), reads the state after each, and runs every command again once the phone is unlocked. It reads the state every 15 minutes besides, in case a signal is missed, and ends when the phone is unplugged.

**A phone left on the cable.** Nothing plugs it in when a new day begins, so a command names the time of day it is to be looked at: asked with `--looks`, it prints it as `HH:MM` and does nothing else. The backup's is 00:05. `install` asks each command and has launchd start the run at those times too, so install again after changing `iphone.onCable`.

**The backup's one starter.** While these agents are installed, friend map's top-up is the only thing that starts a backup of the phone: nobody runs `idevicebackup2` by hand, and Finder takes only a phone's first backup, when the folder of backups holds none for it. The phone serves one backup at a time and refuses a second within 30 seconds. Only the phone's own verdict, or the phone leaving the cable, ends a backup; no clock does. A whole-phone backup (328.5 GB in 260,509 files here) takes about 11 hours on a USB spinning disk, and later ones 15 to 25 minutes; one that stops part way starts again from the first file. The phone must be unlocked when a backup starts; Auto-Lock needs no change, since locking during one does not stop it. When the folder of backups is on an encrypted volume, macOS leaves that volume locked after every restart and replug of its disk, and the top-up unlocks it first (the import runbook's "From an iPhone backup"). `npm run module -- friend-map iphone-topup status` says how a backup going now is.

**One run at a time.** macOS drops a start asked for while the run is going, so the run hears for itself a phone plugged in again, and knows when one of those times passed while its commands ran; either way it runs the commands once more. Its log is `~/Library/Logs/LifeArchive/iphone.log`.

```sh
npm run iphone -- install [--dry-run]   # writes and loads both agents, each with its program
npm run iphone -- uninstall
```

Installing again stops a run that is going, a backup of the phone among them: install when none is.

Its launcher needs Full Disk Access (System Settings, Privacy & Security), for friend map's backup of the phone, which reads `~/Library/Application Support/MobileSync/Backup/`.

## Using it from a job

The core keeps it in `server/iphone/`. `sdk/server.ts` hands a module none of it yet, but for `phoneUnlocked` and `PHONE_LOCKED_EXIT`: a job that needs it adds these names to `sdk/server.ts` and imports them from there. It reads so:

```ts
import { agentDeviceLayer, openPhoneApp, phoneState, scrollPhone, tapOnPhone, withPhone } from "life-archive/sdk/server.ts";

const run = withPhone({ allowedApps: ["com.example.app"], log }, (phone) =>
  Effect.gen(function* () {
    yield* openPhoneApp(phone, "com.example.app", "Open menu");               // waits for "Open menu"
    yield* tapOnPhone(phone, "open the menu", "Open menu", { shows: "Help" });  // taps it, waits for "Help"
    yield* tapOnPhone(phone, "confirm", "Yes", { gone: "Cancel" });             // taps Yes, waits for the dialog to go
  }),
).pipe(Effect.provide(agentDeviceLayer({ session: "life-archive-<job>", udid })));
```

- `withPhone(options, work)` reads the phone's state; when it is not connected or is locked it stops at once (`unavailable`), doing nothing. Otherwise it runs the work, then sends the phone home and stops the runner (`close --shutdown`), however the work ends, a signal too.
- `openPhoneApp(phone, bundleId, expect)` opens the app afresh (`--relaunch`) and waits for `expect`. It refuses any app not in the run's `allowedApps`, and always refuses messaging, mail, photos, banking and payments, and the phone's settings, calls and contacts, whatever the run allows (`NEVER_OPENED`, `server/iphone/phone.ts`, by bundle id; the allow-list is what holds, this list a second guard).
- `tapOnPhone(phone, step, label, expect, { role })` and `scrollPhone(phone, step, "bottom")` act only in an app of the run's `allowedApps`, in front: before each, agent-device's runner is asked which app its session is of and whether it is in the foreground (`appstate`), and anything else stops the step (`failed`), since the owner may have gone to another app.
- A job finds the phone's id with `phoneState` (its `udid`), only when it is about to use the phone; one that has the id already asks `phoneUnlocked` whether it is unlocked.

## Doing it by hand

`npm run iphone -- <word>` runs one step at a time, for whoever writes or mends a job's flow:

```sh
npm run iphone -- check                                            # which iPhone, connected, locked, the runner's signing
npm run iphone -- open com.example.app --expect "Open menu"        # opens the app afresh
npm run iphone -- look --app com.example.app                       # the labels on its screen now
npm run iphone -- tap "Open menu" --app com.example.app --expect "Help and support"
npm run iphone -- scroll bottom --app com.example.app
npm run iphone -- home                                             # home, and the runner stopped
```

`look`, `tap` and `scroll` are refused unless the app `--app` names, opened by `open`, is the app in front, and refused for every app of `NEVER_OPENED`: were the owner to go to a chat meanwhile, nothing of it is printed or touched. `look` prints what is on that app's screen: use it only on a screen you mean to read, and never paste what it prints into a log, a commit or a prompt. App bundle ids are listed by `xcrun devicectl device info apps --device <udid> --include-all-apps`.

## What it needs

- **Once, on the phone**: plugged into this Mac by cable and **Trust This Computer** tapped; **Developer Mode** on (Settings, Privacy & Security, Developer Mode; the phone restarts).
- **Once, on the Mac**: Xcode; developer tools allowed to debug (`sudo DevToolsSecurity -enable`, the owner's own step); and in `.env.local` the Apple developer team that signs the runner and a bundle id of the owner's for it: `IPHONE_TEAM_ID` (the team's ten characters: the `OU` of the owner's Apple Development certificate, which `security find-certificate -c "Apple Development" -p | openssl x509 -noout -subject` shows) and `IPHONE_RUNNER_BUNDLE_ID` (`<reverse-domain>.agentdevice.runner`). Xcode signs it with the team's wildcard development profile, made by itself the first time. `IPHONE_UDID` names the phone when more than one is paired. The runner's first build takes a minute or two; it is kept in agent-device's `~/.agent-device/`.
- **For the cable trigger**: libimobiledevice (`brew install libimobiledevice`), by which it hears a locked phone unlocked; without it, it asks `devicectl` every 15 minutes.
- **For the unlock listener**: `stdbuf`, through which it runs `idevicenotificationproxy` so each signal arrives at once; macOS ships it in `/usr/bin`, Linux in coreutils. Without it the job falls back to the 15-minute safety read.
- **Each run**: the phone on the cable and unlocked. It may be in the owner's hand: a run takes the phone's screen for about 20 seconds.
- **Of the job itself**: no macOS permission. agent-device keeps its state in `~/Library/Application Support/LifeArchive/agent-device/`.

## When a step stops

Every stop is a `PhoneStopped` naming its step, of one of two kinds, and the phone is sent home after it:

- `unavailable`: the phone is not on the cable, or is locked, or locked or came off the cable part way. Nothing is wrong with the flow: run by the cable trigger, the job exits 75 and is run again once the phone is unlocked, or plugged in again.
- `failed`: an unexpected screen (the words it waited for did not come), a control missing (no control so labelled), an app it may not open, an app in front that the run was not given, or agent-device refusing a command. Someone must look: the job stops and tells whoever looks after the archive which step.

A stop names the labels it looked for, and agent-device's code and reason, never its words or what else the screen said.

## Privacy

Nothing is read off the screen but the labels a step asks for, and nothing is kept. XCTest writes what it types into its own logs (agent-device's warning), so a job types no secret through it. The phone is sensitive wherever it shows his messages or photos, which is why a run never opens those apps, and reads, taps and scrolls nothing unless an app it was given is in front; what an allowed app shows is that app's own tier.
