# The recorder contract, version 4

How the iPhone location recorder sends where the phone was to the life archive, and what the archive answers. Both
sides build to exactly this: the phone app (its own repository) and the archive's location-history module
(`server/recorder.ts`, `server/recorderRoute.ts`). A change to anything here is a new version, with a new address, so
a phone sending a version the archive does not take yet is answered 404 and keeps its queue, rather than having events
refused and dropped.

The recorder follows the phone with Always and Precise location: iOS's visits, its significant changes, and continuous
updates, closely while he moves and at a low accuracy while he stays put. With Motion & Fitness allowed it also reads the
motion coprocessor's activity (`CMMotionActivityManager`) and the step counter (`CMPedometer`), and with Health's
workouts allowed, the workouts Apple Health holds (`HKWorkout`), whichever app wrote them. It keeps each event in a
queue on the phone and sends the queue in small batches whenever it can; the archive keeps each event once, and the phone
deletes an event from its queue only once the archive has said it holds it.

Version 3 (13 December 2026) adds what the phone knew and version 2 left behind: a fix's speed, course and altitude;
his steps; every motion activity raised together; and the phone's diary, which says when tracking and sending start and
stop.

Version 4 (22 December 2026) adds Apple Health's workouts: each workout (`workout`) and each deletion of one from
Health (`workout-deleted`), so a ride an app such as a bike's writes to Health gives the trip it covers its mode. The
archive takes version 3 as well, at its own address, so a phone not yet updated keeps sending; a version 3 batch
carries neither kind, and one that does has it refused. Every other rule is the same in both.

## Where it sends

```
POST https://<the Mac's tailnet name>/life-archive/api/m/location-history/recorder/v4/events
Authorization: Bearer <device token>
Content-Type: application/json
```

Version 3's address is the same with `v3`. Versions 1 and 2 have none any more: a phone still sending one is answered
404 and keeps its queue.

- **Tailnet only.** The archive's server listens on its own Mac alone; the phone reaches it through Tailscale Serve's
  `/life-archive` mount, over HTTPS with the tailnet's certificate, never Tailscale Funnel. The name is the one the
  archive admits (`LIFE_ARCHIVE_ALLOWED_HOSTS`, SETUP.md's "Keep it running"); any other Host is refused with 403
  before the module sees the request.
- **No browser.** The phone sends no `Origin` (a native app's request has none). A request that carries another site's
  `Origin`, or a browser's `Sec-Fetch-Site` saying it came from elsewhere, is refused with 403.

## The device token

Each device has its own token, which the archive issues and can revoke:

```
npm run archive -- recorder issue iphone     # prints the token once; the archive keeps only its SHA-256
npm run archive -- recorder list             # each device: issued, last sent, what it delivered, live or revoked
npm run archive -- recorder revoke iphone    # the token stops working at once; what it delivered stays
```

A token is `la_rec_` and 43 more characters of URL-safe base64. The phone keeps it in its Keychain, readable after the
first unlock so a delivery in the background can use it (`kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly`), and
sends it as `Authorization: Bearer <token>` with every batch. A revoked name may be issued again, with a new token;
the old one stays dead.

## The batch

```json
{
  "version": 4,
  "installation": "5a3e0c1e-8f0b-4c56-9a51-7d3f1c2b9e40",
  "events": [
    { "id": "3d2a9c4e-1b7f-4e08-a6c5-9f0e8d7c6b51", "kind": "activity", "capturedAt": "2026-11-29T08:14:31+11:00",
      "activities": ["automotive", "stationary"], "confidence": "high" },
    { "id": "6f1c3b0e-6a43-4f7e-9d0c-2b8e1f4a7c55", "kind": "point", "capturedAt": "2026-11-29T08:20:00+11:00",
      "lat": 50.5049, "lng": 10.5085, "accuracyM": 6,
      "speedMps": 1.4, "speedAccuracyMps": 0.3, "courseDeg": 92.5, "courseAccuracyDeg": 11, "altitudeM": 214.2, "altitudeAccuracyM": 3.5 },
    { "id": "0b9f2d6a-2c1e-4a8b-b7f3-5e4d3c2b1a09", "kind": "visit", "capturedAt": "2026-11-29T08:47:12+11:00",
      "lat": 50.5201, "lng": 10.5468, "accuracyM": 35, "arrivedAt": "2026-11-29T08:47:12+11:00", "departedAt": null },
    { "id": "8e4f1a2b-7c3d-4b9e-8f0a-1c2d3e4f5a6b", "kind": "steps", "capturedAt": "2026-11-29T08:40:00+11:00",
      "endedAt": "2026-11-29T08:41:00+11:00", "steps": 108, "distanceM": 82.4, "paceSPerM": 0.71, "floorsUp": 1, "floorsDown": 0 },
    { "id": "1c7d5e2f-9a3b-4d6c-8e1f-2a3b4c5d6e70", "kind": "tracking", "capturedAt": "2026-11-29T08:47:13+11:00",
      "accuracy": "low", "cause": "visit" },
    { "id": "2d8e6f30-ab4c-4e7d-9f20-3b4c5d6e7f81", "kind": "launch", "capturedAt": "2026-11-29T07:58:02+11:00",
      "cause": "opened", "onScreen": true },
    { "id": "3e9f7041-bc5d-4f8e-a031-4c5d6e7f8092", "kind": "asleep", "capturedAt": "2026-11-29T08:21:10+11:00",
      "endedAt": "2026-11-29T08:33:45+11:00" },
    { "id": "4fa08152-cd6e-4a9f-b142-5d6e7f8091a3", "kind": "send", "capturedAt": "2026-11-29T08:34:00+11:00",
      "endedAt": "2026-11-29T08:34:01+11:00", "route": "direct", "events": 12, "status": 200, "failure": null },
    { "id": "9c2b7d1e-4f3a-4e6b-8a5c-0d1e2f3a4b5c", "kind": "workout", "capturedAt": "2026-11-29T17:52:04+11:00",
      "endedAt": "2026-11-29T18:40:31+11:00", "activityType": "cycling", "sourceName": "eBike Flow",
      "sourceBundleId": "com.example.ebike-flow", "distanceM": 12480.5, "energyKcal": 310,
      "events": [{ "type": "pause", "at": "2026-11-29T18:10:00+11:00" }, { "type": "resume", "at": "2026-11-29T18:12:30+11:00" }],
      "route": [[0, 50.5201, 10.5468, 5], [5, 50.5203, 10.5471, 4]] },
    { "id": "5b1a0c9d-8e7f-4a6b-9c5d-1e2f3a4b5c6d", "kind": "workout-deleted", "capturedAt": "2026-11-30T07:02:00+11:00",
      "workout": "7a3c9e1f-2b4d-4c6e-8f0a-1b2c3d4e5f60" }
  ]
}
```

(The places are the archive's made-up town, nobody's.)

| Field | What it is |
|---|---|
| `version` | `4`, the version the address names (`3` at version 3's). Any other is refused (400). |
| `installation` | A UUID the app makes once when it is installed and keeps in its own storage: pseudonymous, never the device's name, the owner's or an Apple ID. A reinstall makes a new one. Compared without regard to case. |
| `events` | 0 to 500 events, in the order the phone queued them. The body is at most 262144 bytes (256 KiB). An empty list is a way to check in: it stores nothing and counts as contact. |

Nothing else may be in the batch: a field the contract does not name is refused (400), so a new field is a new version.

Every event has these three, and then its kind's fields below: all of them, always, and no other. One the phone does not
know is `null` where the table allows it, never left out.

| Field | What it is |
|---|---|
| `id` | A UUID the phone makes for the event, the same on every retry. Compared without regard to case (Swift's `UUID().uuidString` is upper case); the answer gives each id back exactly as sent. One id is one event's, across all kinds. |
| `kind` | `point`, `visit`, `activity` or `steps`: where the phone was and what it did. `tracking`, `launch`, `asleep` or `send`: its diary. `workout` or `workout-deleted`: Apple Health's workouts (version 4 alone). |
| `capturedAt` | When it happened or began: ISO 8601 with its offset (`Z` or `±HH:MM`), to the second, a fraction allowed (kept to the millisecond). Refused when it is before 2007 or more than a day ahead of the archive's clock. Every other time here is written and checked the same way. |

### `point`: a location fix

| Field | What it is |
|---|---|
| `lat`, `lng` | Degrees, WGS 84: latitude −90 to 90, longitude −180 to 180, JSON numbers. |
| `accuracyM` | The fix's horizontal accuracy in metres, 0 to 100000 (`horizontalAccuracy`; the phone sends no fix whose accuracy is negative, which iOS uses for invalid). |
| `speedMps`, `speedAccuracyMps` | Metres a second, each 0 to 1000 (`speed`, `speedAccuracy`). |
| `courseDeg`, `courseAccuracyDeg` | The direction he was going, degrees clockwise from true north, and how far off it may be, each 0 to 360 (`course`, `courseAccuracy`). |
| `altitudeM`, `altitudeAccuracyM` | Metres above sea level, −1000 to 100000, and how far off it may be, 0 to 100000 (`altitude`, `verticalAccuracy`). |

Each of the last three rows is a pair: both numbers, or both `null` when iOS marks the reading invalid (a negative speed,
course or accuracy; a vertical accuracy of 0 or less), when it lies outside these bounds, or when the fix was queued by a
build that did not keep it. A bad speed, course or altitude never keeps a good place from being sent.

### `visit`: a visit iOS reported

`lat`, `lng` and `accuracyM` as a point's, and `arrivedAt` and `departedAt`: each a time, or `null` while the phone does
not know it (CoreLocation's `distantPast` arrival and `distantFuture` departure). `capturedAt` is when the phone made the event.

### `activity`: a change of the phone's motion activity

| Field | What it is |
|---|---|
| `activities` | A list of every activity iOS raised together, each once, in any order: `walking`, `running`, `cycling`, `automotive`, `stationary` and `unknown` (a car at lights is `["automotive", "stationary"]`). Empty when iOS raised none. |
| `confidence` | iOS's `CMMotionActivityConfidence`: `low`, `medium` or `high`. |

`capturedAt` is when it began (`startDate`).

### `steps`: the step counter over an interval

| Field | What it is |
|---|---|
| `endedAt` | When the interval ended, after `capturedAt`, where it began, and at most 7 days after it. |
| `steps` | A whole number, 0 to 1000000 (`numberOfSteps`). |
| `distanceM` | Metres walked or run, 0 to 1000000 (`distance`); `null` when iOS gives none. |
| `paceSPerM` | Seconds a metre while he was moving, 0 to 100000 (`averageActivePace`); `null` when iOS gives none. |
| `floorsUp`, `floorsDown` | Whole numbers, 0 to 10000 (`floorsAscended`, `floorsDescended`); `null` when iOS gives none. |

### The diary: `tracking`, `launch`, `asleep`, `send`

Why a trip is thin or a delivery late, in times, counts and reasons. It carries no coordinate, and cannot: a `cause` or a
`failure` is lower-case words joined by hyphens, with no digit, at most 40 characters. The words given here are the ones
known now; the phone may use another without a new version.

| Kind | Field | What it is |
|---|---|---|
| `tracking` | `accuracy` | Location updates from this moment: `off`, `low` (on, resting while he stays put), `medium` (about 100 m, in a vehicle) or `high` (the best there is). |
| | `cause` | Why it changed: `launch`, `motion`, `stationary`, `fix`, `left-area`, `visit`, `paused-by-ios`, `permission`, `paused-by-him`. |
| `launch` | `cause` | What started the app: `opened`, `location`, `upload`, `unknown`. |
| | `onScreen` | `true` when it started on screen, `false` in the background. |
| `asleep` | `endedAt` | The app did not run from `capturedAt` to here, while tracking should have been on. `endedAt` is after `capturedAt`. |
| `send` | `endedAt` | When the answer came or the send failed, no earlier than `capturedAt`, when it was made. |
| | `route` | `direct` (by the app itself) or `ios` (left with iOS's background upload). |
| | `events` | How many events it carried, 0 to 500. |
| | `status` | The HTTP status answered, 100 to 599; `null` with no answer. |
| | `failure` | Why no answer came: `timed-out`, `offline`, `cancelled`, `refused`, `other`; `null` when there is a `status`. Exactly one of the two is `null`. |

- `tracking` is sent when `accuracy` changes, and after each launch, so an accuracy holds until the next `tracking` or
  `launch`, and each day's time at `high` can be added up.
- A `send` is queued once it ends and goes with a later batch. It never causes one: a queue that holds nothing but `send`
  events waits for something else to send, or the phone would never stop.

### `workout`: a workout Apple Health holds

Its `id` is HealthKit's UUID for the workout (`HKWorkout.uuid`), never one the phone makes, so the same workout is the
same id from any installation. `capturedAt` is its `startDate`.

| Field | What it is |
|---|---|
| `endedAt` | Its `endDate`: after `capturedAt`, and at most 7 days after it. |
| `activityType` | `HKWorkoutActivityType`'s case name as Swift spells it: `cycling`, `walking`, `running`, `swimming`, `traditionalStrengthTraining`... A letter, then up to 59 letters and digits. |
| `sourceName`, `sourceBundleId` | The app that wrote it to Health (`sourceRevision.source`): its name, 1 to 200 characters with no control character, and its bundle id. |
| `distanceM` | Metres, 0 to 10000000 (`totalDistance`); `null` when Health holds none. |
| `energyKcal` | Kilocalories burned while active, 0 to 100000 (`totalEnergyBurned`); `null` when Health holds none. |
| `events` | Its pauses and resumes, at most 1000, each `{"type", "at"}` with `at` inside the workout, in any order: `pause` and `resume` (he paused it), `motion-paused` and `motion-resumed` (the device paused it when he stopped moving); `HKWorkoutEvent`'s `.pause`, `.resume`, `.motionPaused` and `.motionResumed`. Its other events (laps, segments, markers) are not sent. Empty when it has none. |
| `route` | Its route (`HKWorkoutRoute`'s locations), at most 4000 points, each `[seconds, lat, lng, accuracyM]`: seconds after `capturedAt` (negative before it), from an hour before the start to an hour after the end and never less than the point before; `lat`, `lng` and `accuracyM` as a point's. The phone writes degrees to 6 decimal places (about 10 cm) and seconds and metres to 1, and thins a route of more points evenly in time, so one workout always fits a batch on its own. `null` when Health holds no route. |

### `workout-deleted`: a workout deleted from Health

`workout` is the deleted workout's UUID (`HKDeletedObject.uuid`); `capturedAt` is when the phone learned of it. Its `id`
is the phone's own, as for any other event.

### The workouts

The phone reads Health's workouts with an anchored query (`HKAnchoredObjectQuery`), which gives each workout added since
the anchor and each one deleted, and keeps the anchor once the archive holds what it sent. When Health access is first
granted it sends the workouts of the 30 days before, oldest first, and from then on each one written or deleted, with
Health's background delivery so a ride another app writes is sent without the app being opened. A workout whose route
or pauses Health changes later is sent again, under the same id, whole. The archive takes a workout of any age.

### A visit sent again

iOS reports a visit when the phone arrives (departure not known) and again when it leaves (both known). The phone
sends both under **the same id**. Of the new event and the visit held, the later is the one whose `capturedAt` is later
(when both are the same, the one that knows `departedAt`; when neither or both do, the new event). The archive then:

- takes each of `arrivedAt` and `departedAt` as the later knows it, and as the earlier knows it where the later says
  `null`: a known time is never undone by an unknown one or by an earlier event's, so a retry of the arrival event that
  arrives after the departure event changes nothing;
- takes the later's `lat`, `lng`, `accuracyM` and `capturedAt`;
- refuses the new event, on its own and changing nothing, when the visit's `departedAt` would then be before its
  `arrivedAt`.

No other kind changes a held event: one whose id is already held is acknowledged and left as it was, but for an
`activity` that names every activity held and more, whose `activities` are then taken, and a `workout`, which takes
everything the new event says. A workout is held by its UUID alone, whichever installation sent it, so a reinstall
sending Health's workouts again changes nothing. Once a `workout-deleted` names a workout, the archive takes the
workout away and acknowledges it ever after without storing it, should a send from before the deletion come late. An id
held as another kind is refused for that event.

### The motion activity

iOS keeps what the motion coprocessor said for the last seven days and says it only when it changes, so the phone
sends each change once, oldest first. It reads the changes since the last one it queued (`queryActivityStarting(from:to:to:withHandler:)`
from that one's `startDate`, keeping only those that begin after it) whenever it wakes to send, so a change is never queued
twice. A change of what is raised is a change, with the same main activity or not (a car stopping at lights). Each holds
until the next: the archive reads an activity as lasting to the next one the same device sent, and the last one it holds
as lasting no time yet, since it does not know what followed. A phone without a motion coprocessor, or with Motion &
Fitness not allowed, sends none, and its trips' modes are read from what else there is.

The first version 3 build reads iOS's whole week once more. An activity's id comes from when it began, so one the archive
holds from version 2 gains the activities that version left out, and the changes it skipped are added.

### The steps

iOS keeps the step counter's history for seven days too, whether or not the app ran, so the first build sends the week
behind it and each later read goes on from where the last one ended.

- Intervals begin and end on a whole minute, and follow one another with no overlap. Each minute with steps is an
  interval of its own; minutes in a row with none are one interval with `steps` 0. So no steps is told from not known:
  time no interval covers is time the counter was not read.
- An interval is sent once, after it has ended and iOS has had a few minutes to count it, since it is never changed.

## The answer

| Status | Meaning | What the phone does |
|---|---|---|
| `200` | The batch was read and stored in one transaction. The body says which events the archive holds. | Delete each id in `stored` from the queue. |
| `400` | The batch is not this contract's (not JSON, a version other than the address's, a stray field, no installation, `events` not a list). Nothing is stored. | Keep the queue; this is a fault in the app: back off and report it on the phone. |
| `401` | No token, a token that is not one, or one revoked. Nothing is stored. The answer carries `WWW-Authenticate: Bearer`. | Stop sending and say on the phone that it needs a new token. |
| `403` | The Host is not one the archive admits, or the request came from a browser page elsewhere. | Check the address; keep the queue. |
| `404` | The archive does not take this version yet (it is older than the app). Nothing is stored. | Keep the queue and try again later. |
| `405` | Not a POST. | A fault in the app. |
| `413` | Over 500 events, or a body over 256 KiB. Nothing is stored. | Send the same events in smaller batches (half, then half again). |
| `5xx`, no answer | The archive is down or restarting, or storing failed (nothing of the batch is stored). | Keep the queue and try again later, backing off. |

Every refusal is `{"error": "<why>"}`. A `200` is:

```json
{
  "stored": ["6f1c3b0e-6a43-4f7e-9d0c-2b8e1f4a7c55"],
  "rejected": [{ "index": 1, "id": "0b9f2d6a-2c1e-4a8b-b7f3-5e4d3c2b1a09", "reason": "events[1].lat is not a latitude" }]
}
```

- `stored`: the ids the archive holds now, exactly as sent: each event stored by this batch, and each it already held
  (a repeated event is acknowledged without a second row). Each event of the batch is in `stored` or in `rejected`,
  never both.
- `rejected`: each event that is not this contract's, or that the one held under its id refuses, by its place in the batch (`index`, from 0), its id when it has
  a readable one (else `null`), and why, naming the field and never its value. One bad event refuses only itself; the
  others are stored. A rejected event is not sent again: the phone takes it off the queue and counts it, without its
  coordinates.

The archive stores each event once by its installation and its id (a workout by its UUID); the batch is one transaction, so a `200` means
every id in `stored` is on disk, and anything short of a `200` stored nothing.

## Privacy

No coordinate, activity, step count or token is written to any log, on either side: the archive names a refused event by its
place and field, never a value, and logs nothing of a batch; the phone logs counts and statuses alone. The token lives only in
the phone's Keychain and, as its SHA-256, in the archive's database. Location is open, coordinates included, but the coordinates
of someone else's home, which are personal for now (`docs/privacy.md`). A workout's route is location as a point is; the
copy the exercise module keeps of a workout is that module's, at its tier.

## What the archive does with it

The events are a source of their own in the module's database, beside Google's exports and never merged with them:
`recorder_event` for the points and visits, `recorder_activity` for the motion activity, `recorder_steps` for the steps,
`recorder_diary` for the diary, and `recorder_workout` and `recorder_workout_deleted` for Apple Health's workouts.

- **Places** are drawn as a layer of their own on the Location page (the module's README.md, "The iPhone recorder"). A
  visit whose departure is not known yet is drawn to the next event that begins after its `capturedAt` and says the phone
  left, from its installation or any other the same device name delivered (a reinstall makes a new installation): another
  visit, or a point outside the visit's place (farther from it than the larger of 100 m, `STAY_RADIUS_M`, and the visit's
  `accuracyM`, plus the point's `accuracyM`); else to now. So the phone need not send anything more while it stays put, and
  the points it does send while there end nothing. A point whose `accuracyM` is over 100 m (`ROUGH_FIX_M`, a rough fix such
  as a phone tower's) is stored as it came, hidden from the map unless the page's switch shows it (then only as a faded
  circle of its accuracy), and is no point of the day's counts or lines and never the event that ends a visit.
- **Motion activity.** Where one word is wanted, the archive takes the first raised of `cycling`, `running`, `walking`,
  `automotive` and `stationary`, else `unknown`. A trip between the visits takes its mode from a workout over it first;
  else it is in a vehicle when it went too fast to be a walk, whatever the phone called it; else it is what the phone
  called it, where the activities that move it, named with medium or high confidence, cover at least a quarter of the
  trip (its `cycling` read as a vehicle too); else its slow speed says walking, or its mode is not known (the README,
  "Its trips"). It also times his walks, which are written from it and the points (the README, "Walks and rides"). It
  never ends a visit and is no point of a day's.
- **Workouts** are handed to the exercise module, when it is on, as workouts of origin `apple-health` (the core's
  `docs/events.md`, "Workouts from Apple Health"): each on the Fitness page and the calendar, joined with a watch's copy of the same activity, which
  outranks it. Its family comes from `activityType` (`cycling` a ride, `walking` a walk, `running` a run, `swimming` a
  swim, any other `other`), and it runs from its start to its end, or to the moment it stopped moving and never moved
  again (a `pause` or `motion-paused` with no later `resume` or `motion-resumed`): so a ride left running in its app
  after he got off covers no trip after. The trip it covers takes its mode. With the exercise module off they wait in
  the module's database and are handed over once it is on; a deletion takes its workout away from the exercise module
  too.
- **Speed, course, altitude, steps and the diary** are kept and answered to agents (the README, "For agents"), and change
  nothing else yet: no trip, walk or mode is judged by them.
- **Contact.** Every request with a live token counts, an empty batch too. With nothing to send for four hours the phone
  sends one, and the archive's limit on silence is set by that: a change to either needs the other looked at.
  `npm run archive -- recorder check` says when places come over an hour late, or the phone has been silent too long (the
  README, "When it goes quiet").
