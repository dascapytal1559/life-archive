// One pass of the voice journals' transcription (the journal module's; docs/features.md's "Voice journals, transcribed overnight"),
// run by the launchd agent local.life-archive-voice-journal each day at 06:00, whenever Voice Memos' folder changes and
// when the bedtime routine asks (`npm run module -- journal`; live.ts). A pass a recording starts by landing at night
// takes that night's alone; the bedtime pass (bedtime.ts) and the 06:00 one take the day's too (arrival.ts):
//
// 1. Lists the recordings Voice Memos has synced to this Mac, and what its index says of each (start, length, title,
//    whether it is deleted).
// 2. Leaves alone each one on the ignore list (ignore.ts), each one the ledger has (done, or already in the journal by hand), each made before the ledger began
//    (its first run), each the agent's pass leaves for the bedtime pass or the 06:00 one (arrival.ts), each the captain deleted in Voice
//    Memos (in Recently Deleted, or not in its index at all), and each still arriving (changed in the last minute, its
//    audio not readable through, or shorter than Voice Memos says), which it looks at again for up to ten minutes and at the next pass. When Voice Memos' index is there but
//    cannot be read, it takes no more, since it cannot tell which the captain deleted, and tells firstmate.
// 3. For each one that has arrived, in Journals/ (the vault's): copies it, never touching the original, into
//    assets/<journal date>/voice-memos/; runs the speaker check (the diarizer over the copy) and takes it for a
//    conversation or a monologue (kind.ts); transcribes the copy with OpenSuperWhisper on Parakeet v3, then with Nemotron
//    when its model is here (in 610 s pieces, speaker-labelled from the speaker check, when it is a conversation or over
//    an hour); writes both transcripts and a journal-source-v1 record, its kind and why among it, into raw/<journal date>/, named
//    <HHMM>-voice as firstmate named them by hand; and tells firstmate, who writes the journal itself. A night's
//    recording (arrival.ts's night) taken in that same night tells firstmate twice: first its closing words, as soon as OpenSuperWhisper has
//    them and before Nemotron waits for its turn on the heavy-run lock (firstmate takes a night journal's closing good
//    night as the captain's), then the whole, once it is written.
//
// Each recording is done once, keyed by its file name in the ledger (modules/journal/ledger.json in the archive's
// folder, ledger.ts); a run that stops part way leaves no source record, and the next does it again. One run at a time
// (its lock beside it; launchd starts the agent's command once, and drops the folder's changes while it runs, so a
// pass that took or failed a recording lists the folder again before it ends, for one that arrived meanwhile). The
// transcribers are the core's (server/voiceTools.ts), reached through the SDK.

import { createHash } from "node:crypto";
import { createReadStream, existsSync } from "node:fs";
import { copyFile, mkdir, readdir, readFile, rename, rm, stat } from "node:fs/promises";
import { extname, join } from "node:path";
import { Clock, Data, Effect } from "effect";
import {
  atomicWrite,
  dayKey,
  isoAt,
  NEMOTRON_MAX_SECONDS,
  Notifier,
  speakerWords,
  takeLock,
  type Transcript,
  TranscribeFailed,
  turnsMarkdown,
  VoiceTools,
} from "life-archive/sdk/server.ts";
import { DEFAULT_KINDS, type KindCall, kindRecord, kindSaid, type KindSettings, recordingKind } from "./kind.ts";
import { due, sameNight } from "./arrival.ts";
import { readBedtime, takeBedtime } from "./bedtime.ts";
import { IgnoreListUnreadable, ignoredNames } from "./ignore.ts";
import { type Entry, readLedger, saveLedger } from "./ledger.ts";
import {
  formatLength,
  listRecordings,
  type MemoFacts,
  moment,
  type Moment,
  NoAccess,
  readiness,
  readMemoIndex,
  type Recording,
  SETTLE_MS,
  sourceIdOf,
  startFromName,
  stemOf,
  UNLISTED,
} from "./recordings.ts";

export const NOTE_HEAD = "[life-archive voice-journal, automated]";
export const LAUNCHD_LABEL = "local.life-archive-voice-journal";

/** The instruction a transcriber bake-off chose (its report is kept outside this repository), and a second, said as sentences, for when it comes back unpunctuated. */
export const INSTRUCTION = "Transcribe this audio with punctuation and capitalization. Include all spoken words and verbal fillers. Write numbers in their standard written form.";
export const SECOND_INSTRUCTION = "Transcribe this audio as sentences: end every sentence with a full stop, question mark or exclamation mark, and start it with a capital letter. " +
  "Include all spoken words and verbal fillers. Write numbers in their standard written form.";

/** How many times a recording is tried before firstmate is told it failed, and how long between tries. */
export const ATTEMPTS = 3;
export const RETRY_AFTER_MS = 15 * 60_000;
/**
 * How many times one pass asks Nemotron for a transcript while it only runs out of time (a busy Mac), before
 * OpenSuperWhisper's stands alone. Its turn on the heavy-run lock is let go between them, so a run waiting for it goes first.
 */
export const NEMOTRON_ASKS = 3;
/** How long one run waits on a recording still arriving, looking again every half minute; the next pass looks after. */
export const ARRIVING_WAIT_MS = 10 * 60_000;
const LOOK_AGAIN_MS = 30_000;

export interface RunOptions {
  /** Voice Memos' folder, or a scratch one. */
  recordings: string;
  /** The journals' folder: the vault's Journals/. */
  journals: string;
  /** Where the ledger and lock are kept: the module's folder in the archive's folder, modules/journal/. */
  state: string;
  /** Where the ignore list is kept (ignore.ts): `state`, unless said (a dry run may read the ledger from the folder before the module's, never the list). */
  ignoreFolder?: string;
  /** When a new ledger begins (its first run): now, unless said. */
  since?: number;
  dryRun?: boolean;
  /** The program that needs Full Disk Access, when the launcher started this run. */
  launcher?: string;
  log?: (line: string) => void;
  arrivingWaitMs?: number;
  /** How a recording is told to be a conversation or a monologue (settings.json's `journal.recordingKinds`); the defaults, unless said. */
  kinds?: KindSettings;
  /**
   * The agent's passes: when the night begins (settings.json's `journal.transcribeOnArrivalFrom`). From it until 06:00
   * a pass takes the recordings begun since it, and at any hour those begun before the last 06:00; the day's wait for
   * the bedtime pass, the one that finds a bedtime request in `state` (bedtime.ts) and takes every recording, or for
   * the next 06:00 (arrival.ts). A recording begun in the night and taken in that same night is noted to firstmate twice (arrivedNote). Unsaid, every
   * recording is taken whatever the hour, and noted once.
   */
  arrivalFrom?: string;
  /** A pass by hand: every recording is taken whatever the hour; `arrivalFrom` still says which are the night's. */
  byHand?: boolean;
}

export interface RunResult {
  noAccess: boolean;
  /** Voice Memos' index is there but could not be read: nothing more was taken. */
  indexUnreadable: boolean;
  /** The ignore list is there but could not be read: nothing more was taken. */
  ignoreUnreadable: boolean;
  done: string[];
  failed: string[];
  waiting: string[];
  /** Left for the bedtime pass or the 06:00 one: the day's, in a pass of the agent's that is neither (arrival.ts). */
  later: string[];
  /** The bedtime pass: it found the bedtime routine's request (bedtime.ts), and took the day's recordings too. */
  bedtime: boolean;
  /** Another run held the lock: this one did nothing. */
  busy: boolean;
}

/** Writing the journal's files failed. */
export class WriteFailed extends Data.TaggedError("WriteFailed")<{ readonly message: string }> {}

/** Whether a transcript reads as sentences: at least one full stop, question or exclamation mark to every 60 words (a short one passes). */
export function punctuated(text: string): boolean {
  const words = text.split(/\s+/).filter(Boolean).length;
  if (words < 30) return true;
  const ends = (text.match(/[.?!…]["')\]]?(\s|$)/g) ?? []).length;
  return ends * 60 >= words;
}

async function sha256(file: string): Promise<string> {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(file)) hash.update(chunk as Buffer);
  return hash.digest("hex");
}

/** Every source_id the journal's raw folders hold already (firstmate's by hand among them), with its day. */
async function journalSources(journals: string): Promise<Map<string, string>> {
  const found = new Map<string, string>();
  const raw = join(journals, "raw");
  for (const day of await readdir(raw).catch(() => [] as string[])) {
    for (const name of await readdir(join(raw, day)).catch(() => [] as string[])) {
      if (!name.endsWith(".source.json")) continue;
      try {
        const record = JSON.parse(await readFile(join(raw, day, name), "utf8")) as { source_id?: unknown };
        if (typeof record.source_id === "string") found.set(record.source_id, day);
      } catch {
        // Not a record this can read: not one of its own.
      }
    }
  }
  return found;
}

/** <HHMM>-voice, or <HHMM>-voice-2 and on when another recording of that minute has it (a false start, say). */
async function freeBase(rawDir: string, hhmm: string): Promise<string> {
  const names = await readdir(rawDir).catch(() => [] as string[]);
  for (let n = 1; ; n++) {
    const base = n === 1 ? `${hhmm}-voice` : `${hhmm}-voice-${n}`;
    if (!names.some((name) => name === `${base}.source.json` || name.startsWith(`${base}-transcript-`))) return base;
  }
}

const labelled = (pieces: NonNullable<Transcript["pieces"]>) => pieces.turns.some((turn) => turn.speaker !== null);

/** Why a recording `seconds` long was transcribed in pieces: too long for Nemotron at once, or a conversation, its speakers wanted. */
const piecesWhy = (seconds: number) =>
  seconds > NEMOTRON_MAX_SECONDS ? `It is longer than Nemotron takes at once (${NEMOTRON_MAX_SECONDS} s), so` : "It is a conversation, so, to give each turn its speaker,";
const piecesCount = (pieces: NonNullable<Transcript["pieces"]>) => `${pieces.count} piece${pieces.count === 1 ? "" : "s"} of ${pieces.seconds} s`;

/** How a recording was transcribed in pieces (too long for Nemotron at once, or a conversation), for the record's notes and firstmate's note. */
export function piecesSaid(pieces: NonNullable<Transcript["pieces"]>, seconds: number): string {
  return `${piecesWhy(seconds)} Nemotron transcribed it in ${piecesCount(pieces)}, its words timed, ` +
    (labelled(pieces) ? "with speakers from one diarizer pass over the whole recording." : `with no speakers (${pieces.speakers.replace(/^none: /, "")}).`);
}

/**
 * A transcript file, as firstmate wrote them by hand on 2026-11-02; one made in pieces, as he wrote the 11 November
 * class's: each turn led by its time from the start of the recording and its speaker.
 */
export function transcriptText(input: { moment: Moment; title: string | null; seconds: number; asset: string; tool: string; transcript: Transcript; remark?: string }): string {
  const { moment: m, transcript: { pieces } } = input;
  const title = input.title ? `"${input.title}", ` : "";
  const speakers = pieces && labelled(pieces);
  return [
    `# Voice memo, ${m.day} ${m.time} ${m.zone} (${input.tool}, verbatim${speakers ? ", speaker-labelled" : ""})`,
    "",
    `- Source: Voice Memos, ${title}${formatLength(input.seconds)}, file ${input.asset}`,
    `- Engine: ${input.transcript.engine}`,
    ...(pieces
      ? [
        input.seconds > NEMOTRON_MAX_SECONDS
          ? `- Pieces: the model takes a recording of at most ${NEMOTRON_MAX_SECONDS} s, so this one was transcribed in ${piecesCount(pieces)}, joined by their times.`
          : `- Pieces: a conversation, so it was transcribed in ${piecesCount(pieces)} with its words timed, to give each turn its speaker.`,
        `- Speakers: ${speakers ? `${pieces.speakers}. Words counted: ${speakerWords(pieces.turns)}.` : `${pieces.speakers}.`}`,
        `- Times are from the start of the recording (${m.time}).`,
      ]
      : []),
    ...(input.remark ? [`- Note: ${input.remark}`] : []),
    "",
    pieces ? turnsMarkdown(pieces.turns) : input.transcript.text,
    "",
  ].join("\n");
}

export interface SourceInput {
  recording: Recording;
  facts: MemoFacts | null | undefined;
  startedAt: number;
  seconds: number;
  moment: Moment;
  rawFile: string;
  rawSha256: string;
  relatedFiles: string[];
  audioSha256: string;
  notes: string;
  /** What kind of recording it was taken for, and why (kind.ts). */
  kind: KindCall;
}

/** The journal-source-v1 record of a recording, in the shape firstmate's 2026-11-01 entry has. */
export function sourceRecord(input: SourceInput) {
  const m = input.moment;
  const fromIndex = input.facts ? "the recording's start from Voice Memos (CloudRecordings.db ZDATE)" : "the recording's start from its file name (the phone's clock)";
  return {
    schema: "journal-source-v1",
    source_id: sourceIdOf(input.recording.name),
    provider: "apple-voice-memos",
    provider_ref: {
      file: input.recording.name,
      label: input.facts?.title ?? null,
      cloud_recording_date: input.facts?.cloudDate ?? null,
    },
    channel: "voice-memo",
    verbatim: true,
    sent_at: m.iso,
    // To the minute: when it reached this Mac is only as good as the file's time.
    received_at: isoAt(Math.floor(input.recording.birthtimeMs / 60_000) * 60_000),
    time_basis: `sent_at is ${fromIndex}; received_at is when iCloud synced it to the Mac (file time, minute precision). Length ${Math.round(input.seconds)} s.`,
    logical_ritual_date: m.journalDate,
    date_basis: `Recorded ${m.time} ${m.weekdayDate} ${m.zone}${m.dayBasis}, so it belongs to ritual day ${m.journalDate}.`,
    continuation_of: null,
    raw_file: input.rawFile,
    raw_sha256: input.rawSha256,
    related_files: input.relatedFiles,
    audio_sha256: input.audioSha256,
    ambiguous_transcriptions: [],
    // Null says nobody has looked yet; the cleaner's empty list says there were none.
    reactions: null,
    request_ids: null,
    original_filename: input.recording.name,
    notes: input.notes,
    // A conversation or a monologue, its score and the evidence of each signal: a wrong call is plain to see here.
    recording_kind: kindRecord(input.kind),
  };
}

/** The kind as the note and the record's notes say it: "Taken for a conversation (score 4.5: speakers +3, ...)". */
export const kindSentence = (call: KindCall) => `Taken for a ${kindSaid(call)}; the record's recording_kind says why.`;

export function readyNote(input: { journalDate: string; rawDir: string; files: string[]; asset: string; title: string | null; seconds: number; moment: Moment; nemotron: string; kind: KindCall }): string {
  const title = input.title ? `"${input.title}", ` : "";
  const what = input.kind.kind === "conversation" ? "voice memo (a conversation)" : "voice journal";
  return `${NOTE_HEAD} a new ${what} is ready to process for ${input.journalDate}: ${title}${formatLength(input.seconds)}, recorded ${input.moment.day} ${input.moment.time} ${input.moment.zone}. ` +
    `Raw files in ${input.rawDir}: ${input.files.join(", ")}; the audio is ${input.asset}. ${kindSentence(input.kind)} ${input.nemotron} ` +
    "The clean journal is yours to write (removal-only, per the journal rules). " +
    "With it, fill `reactions` in the .source.json: a short list of what he plainly liked, disliked or decided, each " +
    '{"quote": his exact words from the clean journal, "about": what it is about or null, "kind": "like", "dislike" or "decision"}, [] when there are none, never another speaker\'s words.';
}

/** How much of the end of OpenSuperWhisper's transcript the arrived note quotes: enough for a closing good night and the line before it. */
export const CLOSING_CHARACTERS = 400;

/** The last CLOSING_CHARACTERS or so of `text`, from a word's start ("…" before it when cut), its spaces made single. */
export function closingWords(text: string): string {
  const flat = text.replace(/\s+/g, " ").trim();
  if (flat.length <= CLOSING_CHARACTERS) return flat;
  const tail = flat.slice(-CLOSING_CHARACTERS);
  const space = tail.indexOf(" ");
  return `…${space > 0 && space < tail.length - 1 ? tail.slice(space + 1) : tail}`;
}

/**
 * The first of a night recording's two notes, sent as soon as OpenSuperWhisper's transcript is in, before Nemotron
 * waits for its turn on the heavy-run lock (an hour, on 4 December 2026): firstmate takes a night journal's closing
 * good night as the captain's, so it gets the closing words at once. Its own request id (`voice-journal-<id>-arrived`).
 */
export function arrivedNote(input: { title: string | null; seconds: number; moment: Moment; kind: KindCall; osw: string }): string {
  const title = input.title ? `"${input.title}", ` : "";
  const what = input.kind.kind === "conversation" ? "voice memo (a conversation)" : "voice journal";
  const words = closingWords(input.osw);
  return `${NOTE_HEAD} a ${what} arrived (${title}${formatLength(input.seconds)}, recorded ${input.moment.time}); the full transcript follows. ` +
    (words ? `Its closing words: '${words}'` : "OpenSuperWhisper heard no words in it.");
}

export function failedNote(name: string, error: string, attempts: number, lasting: boolean): string {
  return `${NOTE_HEAD} the voice memo ${name} could not be transcribed${lasting ? "" : ` after ${attempts} tries`}: ${error}. ` +
    "Nothing of it was written to the journal's raw folder; its log is ~/Library/Logs/LifeArchive/voice-journal.log. " +
    `Once fixed, \`npm run module -- journal retry "${name}"\` tries it again.`;
}

export function grantSteps(launcher: string): string {
  return `System Settings > Privacy & Security > Full Disk Access; click +, press Cmd-Shift-G, paste ${launcher}, choose Open, and check its switch is on. ` +
    `Then \`launchctl kickstart gui/$(id -u)/${LAUNCHD_LABEL}\` runs it again (else it runs at 06:00).`;
}

export function noAccessNote(folder: string, launcher: string | undefined): string {
  return `${NOTE_HEAD} the voice journals' transcription did nothing: macOS has not given it Full Disk Access, so it may not list ${folder}. ` +
    (launcher
      ? `Granting it is the captain's, once, to this one program (not to node): ${grantSteps(launcher)}`
      : "It ran outside its launchd agent, so the terminal it ran in needs Full Disk Access; the agent needs it for its own program (`npm run module -- journal install` names it).");
}

export function indexUnreadableNote(error: string, done: string[]): string {
  const took = done.length === 0 ? "took none" : `took no more after ${done.length === 1 ? "the one" : `the ${done.length}`} it had done (${done.join(", ")}, each noted on its own)`;
  return `${NOTE_HEAD} the voice journals' transcription stopped: it could not read Voice Memos' index (${error}), so it cannot tell which recordings the captain deleted, and ${took}. ` +
    `The next pass (06:00, or \`launchctl kickstart gui/$(id -u)/${LAUNCHD_LABEL}\`) tries again; its log is ~/Library/Logs/LifeArchive/voice-journal.log.`;
}

export function ignoreUnreadableNote(error: string, done: string[]): string {
  const took = done.length === 0 ? "took none" : `took no more after ${done.length === 1 ? "the one" : `the ${done.length}`} it had done (${done.join(", ")}, each noted on its own)`;
  return `${NOTE_HEAD} the voice journals' transcription stopped: it could not read its ignore list (${error}), so it cannot tell which recordings the captain left out, and ${took}. ` +
    `Mend or remove the file (\`npm run module -- journal ignore --list\` reads it); the next pass (06:00, or \`launchctl kickstart gui/$(id -u)/${LAUNCHD_LABEL}\`) tries again.`;
}

/**
 * The agent's command, and one by hand: a pass, then, once its lock is released, another for a bedtime request found
 * waiting (bedtime.ts) that was made after the pass began. One written as a pass ends started none of its own, as
 * launchd's `kickstart` does nothing while its job runs; the next pass reads the ledger again, so none it took is
 * taken twice. A pass that stopped before its looks (no access, an index or an ignore list it could not read) is not
 * followed by another, nor one by a second for the same request; and one that finds the lock held leaves the request to
 * the pass holding it.
 */
export const voiceJournalRun = Effect.fn("voiceJournalRun")(function* (options: RunOptions) {
  let began = yield* Clock.currentTimeMillis;
  let result = yield* onePass(options);
  let followed: string | null = null;
  for (;;) {
    if (options.dryRun || result.busy || result.noAccess || result.indexUnreadable || result.ignoreUnreadable) return result;
    const request = yield* bedtimeWaiting(options.state);
    if (request === null || request === followed || Date.parse(request) < Math.floor(began / 1000) * 1000) return result;
    followed = request;
    began = yield* Clock.currentTimeMillis;
    const next = yield* onePass(options);
    if (next.busy) return result;
    result = { ...next, done: [...result.done, ...next.done], failed: [...result.failed, ...next.failed] };
  }
});

/** When the bedtime request waiting was made, as it says, when there is one a pass would answer; else null. */
const bedtimeWaiting = (state: string) =>
  Effect.gen(function* () {
    const at = yield* Clock.currentTimeMillis;
    const request = yield* Effect.tryPromise(() => readBedtime(state, at)).pipe(Effect.catch(() => Effect.succeed(null)));
    return request?.asked === true ? request.at : null;
  });

const onePass = Effect.fn("voiceJournalPass")(function* (options: RunOptions) {
  const log = options.log ?? (() => {});
  const result: RunResult = { noAccess: false, indexUnreadable: false, ignoreUnreadable: false, done: [], failed: [], waiting: [], later: [], bedtime: false, busy: false };
  return yield* Effect.scoped(
    Effect.gen(function* () {
      const lock = options.dryRun ? "dry run" : yield* takeLock(options.state);
      if (!lock) {
        log("another run holds the lock: leaving it to that one");
        return { ...result, busy: true };
      }
      const notifier = yield* Notifier;
      const tools = yield* VoiceTools;
      const started = yield* Clock.currentTimeMillis;
      let ledger = yield* Effect.promise(() => readLedger(options.state));
      if (!ledger) {
        ledger = { version: 1, since: isoAt(options.since ?? started), recordings: {} };
        log(`a new ledger: recordings made from ${ledger.since} on are transcribed`);
        if (!options.dryRun) yield* Effect.promise(() => saveLedger(options.state, ledger!));
      }
      const since = Date.parse(ledger.since);
      const save = () => (options.dryRun ? Effect.void : Effect.promise(() => saveLedger(options.state, ledger!)));
      const waiting = () => Object.entries(ledger!.recordings).filter(([, e]) => e.state === "waiting").map(([name]) => name);
      // Unlisted at an earlier pass: deleted, its file left behind, not one whose row is still syncing.
      const unlistedBefore = new Set(Object.entries(ledger.recordings).filter(([, e]) => e.state === "waiting" && e.why === UNLISTED).map(([name]) => name));
      // The arriving wait runs from the pass's start, or from when it last took or failed a recording.
      let lookingSince = started;
      // Whether the bedtime routine's request has just been found (bedtime.ts): from then on this is the bedtime pass,
      // which takes every recording. Looked for at each look, as launchd starts no second copy for a request made while
      // this one works; one made after the last look is the next pass's (voiceJournalRun). A dry run leaves it where it is.
      const bedtimeAsked = Effect.gen(function* () {
        if (result.bedtime) return false;
        const at = yield* Clock.currentTimeMillis;
        const request = yield* Effect.tryPromise({
          try: () => (options.dryRun ? readBedtime(options.state, at) : takeBedtime(options.state, at)),
          catch: (error) => error as Error,
        }).pipe(Effect.catch((error) => Effect.succeed({ asked: false as const, why: `it could not be read (${error.message})` })));
        if (!request) return false;
        if (!request.asked) {
          log(`a bedtime request is not answered: ${request.why}`);
          return false;
        }
        result.bedtime = true;
        log(`the bedtime pass, asked for at ${request.at}: every recording still waiting is taken, the day's among them`);
        return true;
      });

      for (;;) {
        // Read at each look, so one added to the list while a pass waits is left out from the next look on.
        const ignored = yield* ignoredNames(options.ignoreFolder ?? options.state).pipe(Effect.catchTag("IgnoreListUnreadable", (error) => Effect.succeed(error)));
        if (ignored instanceof IgnoreListUnreadable) {
          log(`the ignore list: ${ignored.message}; taking nothing until it can be read`);
          if (!options.dryRun) yield* notifier.note(`voice-journal-ignore-unreadable-${dayKey(started)}`, ignoreUnreadableNote(ignored.message, result.done)).pipe(Effect.ignore);
          return { ...result, ignoreUnreadable: true, waiting: waiting() };
        }
        const recordings = yield* listRecordings(options.recordings, ignored).pipe(Effect.catchTag("NoAccess", (error) => Effect.succeed(error)));
        if (!Array.isArray(recordings)) {
          log(`no access: ${recordings.message}`);
          if (!options.dryRun) yield* notifier.note(`voice-journal-no-access-${dayKey(started)}`, noAccessNote(options.recordings, options.launcher)).pipe(Effect.ignore);
          return { ...result, noAccess: true };
        }
        const index = yield* readMemoIndex(options.recordings).pipe(Effect.catchTag("NoAccess", (error) => Effect.succeed(error)));
        if (index instanceof NoAccess) {
          log(`Voice Memos' index: ${index.message}; taking nothing until it can be read`);
          if (!options.dryRun) yield* notifier.note(`voice-journal-index-unreadable-${dayKey(started)}`, indexUnreadableNote(index.message, result.done)).pipe(Effect.ignore);
          return { ...result, indexUnreadable: true, waiting: waiting() };
        }
        // One deleted while it waited (on the phone, mid-sync) is waited on no more: gone from the folder, or in Voice
        // Memos' Recently Deleted with its file still here. Restored, it is a new one again.
        const present = new Set(recordings.filter((r) => !index?.get(r.name)?.deleted).map((r) => r.name));
        for (const [name, entry] of Object.entries(ledger.recordings)) {
          if (entry.state === "waiting" && !present.has(name)) delete ledger.recordings[name];
        }
        const inJournal = yield* Effect.promise(() => journalSources(options.journals));
        yield* bedtimeAsked;
        const now = yield* Clock.currentTimeMillis;
        let arriving = 0;
        let worked = false;
        const later: string[] = [];

        for (const recording of recordings) {
          const entry = ledger.recordings[recording.name];
          if (entry?.state === "in-journal") continue;
          if (entry?.state === "done") {
            if (!entry.noted && !options.dryRun) {
              yield* notifier.note(`voice-journal-${stemOf(recording.name)}`, `${NOTE_HEAD} a new voice journal is ready to process for ${entry.journalDate}: ${entry.files.join(", ")}.`).pipe(
                Effect.tap(() => Effect.sync(() => (entry.noted = true))),
                Effect.ignore,
              );
              yield* save();
            }
            continue;
          }
          if (entry?.state === "failed" && (entry.lasting || entry.attempts >= ATTEMPTS || now - Date.parse(entry.at) < RETRY_AFTER_MS)) continue;

          const facts = index ? (index.get(recording.name) ?? null) : undefined;
          if (facts?.deleted) continue;
          const startedAt = facts?.startedAt ?? startFromName(recording.name, recording.birthtimeMs) ?? recording.birthtimeMs;
          if (startedAt < since) continue;
          if (options.arrivalFrom !== undefined && !options.byHand && !result.bedtime && !due(startedAt, now, options.arrivalFrom)) {
            later.push(recording.name);
            continue;
          }
          const sourceId = sourceIdOf(recording.name);
          const there = inJournal.get(sourceId);
          if (there) {
            log(`${recording.name}: already in the journal (raw/${there}), done by hand`);
            ledger.recordings[recording.name] = { state: "in-journal", journalDate: there, at: isoAt(now) };
            yield* save();
            continue;
          }

          const settled = recording.size > 0 && now - recording.mtimeMs >= SETTLE_MS;
          const probed = settled ? yield* tools.probeSeconds(recording.path) : null;
          const waitingSince = entry?.state === "waiting" && entry.size === recording.size ? Date.parse(entry.since) : null;
          const ready = readiness({ size: recording.size, mtimeMs: recording.mtimeMs, now, probedSeconds: probed, facts, waitingSince });
          if (!ready.ready) {
            if (entry?.state !== "waiting" || entry.why !== ready.why || entry.size !== recording.size) log(`${recording.name}: waiting, ${ready.why}`);
            ledger.recordings[recording.name] = { state: "waiting", since: isoAt(waitingSince ?? now), size: recording.size, why: ready.why };
            yield* save();
            if (!(ready.why === UNLISTED && unlistedBefore.has(recording.name))) arriving++;
            continue;
          }

          const seconds = facts && facts.seconds > 0 ? facts.seconds : probed!;
          const m = moment(startedAt);
          if (options.dryRun) {
            log(`dry run: would transcribe ${recording.name} (${formatLength(seconds)}) into raw/${m.journalDate}/ as ${m.hhmm}-voice`);
            continue;
          }
          log(`${recording.name}: transcribing (${formatLength(seconds)}, journal ${m.journalDate})`);
          worked = true;
          const outcome = yield* transcribeOne({ options, recording, facts, startedAt, seconds, moment: m, doubt: ready.doubt }).pipe(
            Effect.map((made) => ({ ok: true as const, made })),
            Effect.catch((error: TranscribeFailed | WriteFailed) => Effect.succeed({ ok: false as const, error })),
          );
          const at = isoAt(yield* Clock.currentTimeMillis);
          if (outcome.ok) {
            const { made } = outcome;
            log(`${recording.name}: written to raw/${made.journalDate}/ (${made.files.join(", ")})`);
            const done: Entry = { state: "done", journalDate: made.journalDate, files: made.files, kind: made.kind, noted: false, at };
            ledger.recordings[recording.name] = done;
            yield* save();
            yield* notifier.note(`voice-journal-${stemOf(recording.name)}`, made.note).pipe(
              Effect.tap(() => Effect.sync(() => (done.noted = true))),
              Effect.catch((error) => Effect.sync(() => log(`the note to firstmate failed (${error.message}); the next pass sends it`))),
            );
            yield* save();
            result.done.push(recording.name);
          } else {
            const error = outcome.error;
            const lasting = error._tag === "TranscribeFailed" && error.lasting === true;
            // A wait for Nemotron's turn that ran out was no try at the recording; a lock that could not be taken is one.
            const waited = error._tag === "TranscribeFailed" && error.turn === "waited";
            const attempts = (entry?.state === "failed" ? entry.attempts : 0) + (waited ? 0 : 1);
            log(`${recording.name}: failed (${waited ? "not tried: its turn did not come" : `try ${attempts}`}): ${error.message}`);
            const failed: Entry = { state: "failed", attempts, error: error.message, lasting, noted: false, at };
            ledger.recordings[recording.name] = failed;
            if (lasting || attempts >= ATTEMPTS) {
              yield* notifier.note(`voice-journal-failed-${stemOf(recording.name)}-${attempts}`, failedNote(recording.name, error.message, attempts, lasting)).pipe(
                Effect.tap(() => Effect.sync(() => (failed.noted = true))),
                Effect.ignore,
              );
            }
            yield* save();
            result.failed.push(recording.name);
          }
        }

        result.later = later;
        // One that arrived while this pass worked started no pass of its own: launchd drops a watched folder's changes
        // while its job runs. So the folder is listed again at once; a look that takes nothing ends the pass.
        if (worked) {
          lookingSince = yield* Clock.currentTimeMillis;
          continue;
        }
        const waited = (yield* Clock.currentTimeMillis) - lookingSince;
        if (arriving === 0 || options.dryRun || waited >= (options.arrivingWaitMs ?? ARRIVING_WAIT_MS)) {
          result.waiting = waiting();
          return result;
        }
        yield* Effect.sleep(LOOK_AGAIN_MS);
      }
    }),
  );
});

/** One recording into the journal: its copy, its transcripts and its source record, and the note that says so. */
const transcribeOne = Effect.fn("transcribeOne")(function* (input: {
  options: RunOptions;
  recording: Recording;
  facts: MemoFacts | null | undefined;
  startedAt: number;
  seconds: number;
  moment: Moment;
  doubt: string | null;
}) {
  const tools = yield* VoiceTools;
  const { options, recording, moment: m } = input;
  const log = options.log ?? (() => {});
  const write = <A>(what: string, work: () => Promise<A>) =>
    Effect.tryPromise({ try: work, catch: (error) => new WriteFailed({ message: `${what}: ${(error as Error).message}` }) });

  // The copy, in the journal's assets, made under a hidden name and checked against the original before it is named.
  let assetsDir = join(options.journals, "assets", m.journalDate, "voice-memos");
  const assetName = `${stemOf(recording.name)}${extname(recording.name).toLowerCase()}`;
  let assetPath = join(assetsDir, assetName);
  let asset = `assets/${m.journalDate}/voice-memos/${assetName}`;
  const audioSha256 = yield* write("reading the recording", () => sha256(recording.path));
  yield* write("copying the recording", async () => {
    await mkdir(assetsDir, { recursive: true });
    if (existsSync(assetPath)) {
      if ((await sha256(assetPath)) === audioSha256) return;
      throw new Error(`${asset} is there already, and is another recording`);
    }
    const temporary = join(assetsDir, `.${assetName}.copying`);
    await copyFile(recording.path, temporary);
    if ((await sha256(temporary)) !== audioSha256) {
      await rm(temporary, { force: true });
      throw new Error("the copy differs from the recording (it changed while copied)");
    }
    await rename(temporary, assetPath);
  });

  // The speaker check, from the copy: the diarizer once over the whole, its stretches kept for Nemotron's turns. With
  // the title, start and length it decides the kind (kind.ts): a conversation is transcribed with its speakers.
  const speakers = yield* tools.diarize(assetPath);
  const kind = recordingKind({ title: input.facts?.title ?? null, startedAt: input.startedAt, seconds: input.seconds, speakers }, options.kinds ?? DEFAULT_KINDS);
  log(`${recording.name}: ${kindSaid(kind)}`);
  const asked = { labelled: kind.kind === "conversation", speakers };

  // The transcripts, from the copy: OpenSuperWhisper must come back; Nemotron, the second opinion, may not.
  const osw = yield* tools.osw(assetPath, input.seconds);
  // A night's recording, taken in that same night: its closing words to firstmate now, before Nemotron waits for its
  // turn on the heavy-run lock. A try made again sends it again under the same id, which Infinitary's inbox takes once.
  // One taken later (at 06:00, a retry, a pass by hand the next day) is no good night any more: it is noted once.
  if (options.arrivalFrom !== undefined && sameNight(input.startedAt, yield* Clock.currentTimeMillis, options.arrivalFrom)) {
    const notifier = yield* Notifier;
    yield* notifier.note(`voice-journal-${stemOf(recording.name)}-arrived`, arrivedNote({ title: input.facts?.title ?? null, seconds: input.seconds, moment: m, kind, osw: osw.text })).pipe(
      Effect.tap(() => Effect.sync(() => log(`${recording.name}: its closing words noted to firstmate`))),
      Effect.catch((error) => Effect.sync(() => log(`the arrived note to firstmate failed (${error.message}); the full note follows`))),
    );
  }
  let nemotron: Transcript | null = null;
  let nemotronSaid: string;
  let nemotronPunctuated = false;
  if (tools.nemotronMissing) {
    nemotronSaid = `Nemotron was skipped: ${tools.nemotronMissing}${asked.labelled ? ", so the conversation has no speakers" : ""}.`;
    log(`${recording.name}: ${nemotronSaid}`);
  } else {
    const ask = (instruction: string) =>
      tools.nemotron(assetPath, instruction, asked).pipe(
        Effect.tapError((error) => Effect.sync(() => error.timedOut && log(`${recording.name}: ${error.message}; it is asked at most ${NEMOTRON_ASKS} times`))),
        Effect.retry({ times: NEMOTRON_ASKS - 1, while: (error) => error.timedOut === true }),
        Effect.catch((error) => Effect.succeed(error)),
      );
    const first = yield* ask(INSTRUCTION);
    // Never ran, as it did not get its turn among the big local models (nor the second ask, below): the recording is tried again at a
    // later pass, rather than kept with OpenSuperWhisper's transcript alone.
    if (first instanceof TranscribeFailed && first.turn) return yield* first;
    let got: Transcript | TranscribeFailed = first;
    if (!(got instanceof TranscribeFailed) && !punctuated(got.text)) {
      log(`${recording.name}: Nemotron came back without punctuation; asking again, in other words`);
      // The same stretches: the diarizer is not run again.
      const second = yield* ask(SECOND_INSTRUCTION);
      if (second instanceof TranscribeFailed && second.turn) return yield* second;
      if (!(second instanceof TranscribeFailed) && punctuated(second.text)) got = second;
    }
    if (got instanceof TranscribeFailed) {
      nemotronSaid = `Nemotron failed (${got.message}${got.timedOut ? `, each of the ${NEMOTRON_ASKS} times it was asked` : ""}); OpenSuperWhisper's transcript stands alone.`;
      log(`${recording.name}: ${nemotronSaid}`);
    } else {
      nemotron = got;
      nemotronPunctuated = punctuated(got.text);
      nemotronSaid = !got.text
        ? "Nemotron heard no words, so OpenSuperWhisper's transcript is the base text."
        : nemotronPunctuated
        ? "Nemotron's transcript is the base text, OpenSuperWhisper's the cross-check."
        : "Nemotron came back without punctuation twice, so OpenSuperWhisper's transcript is the base text and Nemotron's only a word check.";
      if (got.pieces) {
        const said = piecesSaid(got.pieces, input.seconds);
        nemotronSaid += ` ${said}`;
        log(`${recording.name}: ${said}`);
      }
    }
  }

  // Transcribing can outlast a night coming in and moving the day's close, and a re-file that ran meanwhile saw no
  // record of this memo: it is filed by the closes as they are now.
  const filed = moment(input.startedAt);
  if (filed.journalDate !== m.journalDate) {
    const dir = join(options.journals, "assets", filed.journalDate, "voice-memos");
    yield* write("moving the recording to its day", async () => {
      await mkdir(dir, { recursive: true });
      if (!existsSync(join(dir, assetName))) await rename(assetPath, join(dir, assetName));
      else if ((await sha256(join(dir, assetName))) === audioSha256) await rm(assetPath, { force: true });
      else throw new Error(`assets/${filed.journalDate}/voice-memos/${assetName} is there already, and is another recording`);
    });
    assetsDir = dir;
    assetPath = join(dir, assetName);
    asset = `assets/${filed.journalDate}/voice-memos/${assetName}`;
  }
  const rawDir = join(options.journals, "raw", filed.journalDate);
  yield* write("making the raw folder", () => mkdir(rawDir, { recursive: true }));
  const base = yield* Effect.promise(() => freeBase(rawDir, filed.hhmm));
  const oswFile = `${base}-transcript-osw.md`;
  const nemotronFile = `${base}-transcript-nemotron.md`;
  const sourceFile = `${base}.source.json`;
  const header = { moment: filed, title: input.facts?.title ?? null, seconds: input.seconds, asset };
  const oswText = transcriptText({ ...header, tool: "OpenSuperWhisper", transcript: osw });
  yield* write(`writing ${oswFile}`, () => atomicWrite(join(rawDir, oswFile), oswText));
  const files = [oswFile];
  let nemotronText: string | null = null;
  if (nemotron) {
    nemotronText = transcriptText({
      ...header,
      tool: "Nemotron 3.5 Transcribe",
      transcript: nemotron,
      ...(nemotronPunctuated ? {} : { remark: "came back without punctuation, asked twice" }),
    });
    yield* write(`writing ${nemotronFile}`, () => atomicWrite(join(rawDir, nemotronFile), nemotronText!));
    files.push(nemotronFile);
  }
  const baseIsNemotron = nemotron !== null && nemotron.text !== "" && nemotronPunctuated;
  const rawFile = baseIsNemotron ? nemotronFile : oswFile;
  const digest = (text: string) => createHash("sha256").update(text).digest("hex");
  const notes = [
    `Transcribed automatically on this Mac by the life archive's voice-journal agent (${LAUNCHD_LABEL}): ` +
      (nemotron ? `${nemotron.engine.replace(/, on this Mac$/, "")} and ${osw.engine.replace(/, on this Mac$/, "")}. ` : `${osw.engine.replace(/, on this Mac$/, "")}. `),
    nemotronSaid,
    ` ${kindSentence(kind)}`,
    input.doubt ? ` Taken without Voice Memos' word that it had finished syncing (${input.doubt}): check its length.` : "",
    " Not yet cleaned: the edits file, cleanup_sha256, ambiguous transcriptions and reactions are firstmate's to add.",
  ].join("");
  const record = sourceRecord({
    recording,
    facts: input.facts,
    startedAt: input.startedAt,
    seconds: input.seconds,
    moment: filed,
    rawFile,
    rawSha256: digest(baseIsNemotron ? nemotronText! : oswText),
    relatedFiles: [...files.filter((file) => file !== rawFile), `../../${asset}`],
    audioSha256,
    notes,
    kind,
  });
  // The record last: a raw folder with transcripts and no record is a run that stopped, done again.
  yield* write(`writing ${sourceFile}`, () => atomicWrite(join(rawDir, sourceFile), `${JSON.stringify(record, null, 2)}\n`));
  files.push(sourceFile);
  const size = yield* Effect.promise(() => stat(assetPath).then((info) => info.size));
  log(`${recording.name}: audio copied (${(size / 1_000_000).toFixed(1)} MB) to ${asset}`);
  return {
    files,
    journalDate: filed.journalDate,
    kind: kind.kind,
    note: readyNote({ journalDate: filed.journalDate, rawDir, files, asset: join(options.journals, asset), title: input.facts?.title ?? null, seconds: input.seconds, moment: filed, nemotron: nemotronSaid, kind }),
  };
});
