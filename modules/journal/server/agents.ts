// The journal's tools at the archive's MCP door (module.ts's `agents`; the core's server/mcp/; docs/agents.md):
//
//   journal_read  facts  a day's journal as the Journal page opens it (journals.ts's readDay): the clean entry, and
//                        each raw source of the day with its facts and, asked for, the words of its transcripts (its
//                        readRaw). His journals are his own writing, open to public and held back from anything public:
//                        any key reads them directly (the privacy policy, server/privacy/policy.ts), each read kept in
//                        the trail of content reads with the agent and its `why` when given, as a record, never a gate
//
//   journal_save  write  saves a journal entry the owner wrote or dictated to an agent, verbatim, as rituals' journal
//                        contract has every assistant save one (modules/rituals/HANDOFF.md's "Journal contract"): his
//                        words as `raw/<day>/<source id>.md` in the vault's Journals/, beside its `journal-source-v1`
//                        record, `<source id>.source.json`; the day his ritual day (src/day.ts: closing at 06:00 the
//                        next morning, or where that morning's sleep closed it), the source id the provider's own
//                        message id or `<agent>-<UTC receipt>`. Answers where it went,
//                        never the words
//
// The vault is the owner's, and only an agent with shell access could write into it before; through the door an
// agent needs only `write:journal`. The files are written with the SDK's writeOnce (mode 0600, folders 0700): once,
// never replaced, so the same entry again replays (its words the same) and a different one under the same id is
// refused. The raw file is never edited after it is saved, as the contract says, so there is
// no undo here: a source saved in error is the owner's to delete from his vault. The day's clean entry (`<day>.md`) is
// not this tool's: it is written from the day's raw sources by the agent that writes the clean journal, as for the
// voice journals, and the Journal page shows whether a section cites each source yet.

import { mkdir, readFile, stat } from "node:fs/promises";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { dayKey, defineTool, Effect, isDay, isoAt, Schema, timeOfDay, ToolRefused, UnavailableError, writeOnce, type ModuleAgents, type ModuleContext, type ModuleLive } from "life-archive/sdk/server.ts";
import { vaultFolder } from "../settings.ts";
import { dayBasis, journalDayAt } from "../src/day.ts";
import { DAY_NAME, isPlainName } from "../wire.ts";
import { JournalPathError, openJournals, readDay, readRaw } from "./journals.ts";

/** An instant with its offset, as the journal contract keeps every time: 2026-11-11T21:52:00+11:00. */
const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;

const Instant = (what: string) => Schema.String.check(Schema.isPattern(INSTANT)).annotate({ description: `${what}, an instant with its offset (2026-11-11T21:52:00+11:00): never the time this call is made.` });

/** The contract's channels a typed or spoken entry comes by: a voice call or an import is a job's, not an agent's. */
const CHANNELS = ["text", "dictation", "paste"] as const;

/** An instant's UTC as the contract names a source with no id of its own: 20261111T105200Z. */
const utcStamp = (ms: number): string => new Date(ms).toISOString().replace(/\.\d+Z$/, "Z").replace(/[-:]/g, "");

const sha256 = (text: string): string => createHash("sha256").update(text, "utf8").digest("hex");

/** Runs a file operation, its failure the archive's 503 (the vault not readable, iCloud's file not downloaded). */
const files = <A>(work: () => Promise<A>): Effect.Effect<A, UnavailableError> =>
  Effect.tryPromise({ try: work, catch: (error) => new UnavailableError(`the journal could not be written: ${(error as Error).message}`) });

const exists = (path: string) => files(() => stat(path).then(() => true, () => false));

/** A read of the vault, a refused or missing day said to the agent, the vault not readable the archive's 503. */
const reading = <A>(work: () => Promise<A>): Effect.Effect<A, ToolRefused | UnavailableError> =>
  Effect.tryPromise({
    try: work,
    catch: (error) => (error instanceof JournalPathError ? new ToolRefused({ message: error.message }) : new UnavailableError(`the journal could not be read: ${(error as Error).message}`)),
  });

/** The journal's tools, over the archive's folder `folder` (its vault, `journal.vault.folder` in the settings), keeping each read in `contentLog`. */
export function journalAgents({ folder, contentLog }: ModuleContext & Pick<ModuleLive, "contentLog">): ModuleAgents {
  return {
    about:
      "The owner's journal, in his Obsidian vault: each day's clean entry, written from that day's raw sources (his voice memos, his calls with Grok Bot, and what he writes or dictates to an agent), kept verbatim. Read a day with journal_read; save an entry he gives you with journal_save.",
    tools: [
      defineTool({
        name: "journal_read",
        title: "Read a day's journal",
        description:
          "A day of the owner's journal (`day`, YYYY-MM-DD, his ritual day, closing at 06:00 the next morning, or where that morning's sleep closed it), as the Journal page opens it: its clean entry (`journal`, Markdown, null while none is written yet) and when it was last written, and each raw source of the day (a voice memo, a call with Grok Bot, an entry he wrote or dictated to an agent): its id, kind, when it began, its label, how long it is, whether the entry cites it, and its transcripts by file; with `transcripts`, each transcript's words too (the first of a source's is the one its part of the entry was cleaned from). His own writing: read it to answer him, and keep it out of anything public. `why`, his words for what he asked, is optional and kept with the read in the archive's trail of reads.",
        access: "facts",
        input: {
          day: Schema.String.check(Schema.isPattern(DAY_NAME)).annotate({ description: "The day, YYYY-MM-DD." }),
          transcripts: Schema.optionalKey(Schema.Boolean.annotate({ description: "Answer each source's transcripts' words too (they can be long: an hour's memo is some tens of thousands of characters)." })),
          why: Schema.optionalKey(Schema.String.annotate({ description: "What the owner asked, in his words, if you like: kept with the read." })),
        },
        scope: ({ day, transcripts }) => ({ op: "journal_read", day, transcripts: transcripts === true }),
        run: ({ day, transcripts, why }, call) =>
          Effect.gen(function* () {
            if (!isDay(day)) return yield* new ToolRefused({ message: `nothing read: ${day} is no day of the calendar` });
            const vault = vaultFolder();
            const journals = yield* reading(() => openJournals(folder, vault));
            if (journals === null) return yield* new ToolRefused({ message: `nothing read: the vault has no Journals folder (${vault}/Journals in the archive's folder)` });
            // A day with neither a journal nor a raw source is an answer, not a refusal: there is nothing of it.
            const read = yield* reading(() => readDay(journals, day).catch((error: unknown) => {
              if (error instanceof JournalPathError && error.missing) return null;
              throw error;
            }));
            if (read === null) return { day, journal: null, writtenAt: null, sources: [], recordings: [], none: `there is no journal and no raw source for ${day}` };
            const words = new Map<string, string>();
            if (transcripts === true) {
              for (const file of read.sources.flatMap((source) => source.transcripts.map((t) => t.file))) {
                if (!words.has(file)) words.set(file, (yield* reading(() => readRaw(journals, day, file))).text);
              }
            }
            contentLog.record({ surface: "mcp", reader: call.agent, what: "journal-day", scope: { day, ...(transcripts === true ? { transcripts: words.size } : {}) }, why: why ?? null });
            return {
              day,
              journal: read.markdown,
              writtenAt: read.modifiedAt,
              sources: read.sources.map((source) => ({
                source: source.id,
                kind: source.kind,
                at: source.at,
                label: source.label,
                seconds: source.seconds,
                cited: source.cited,
                transcripts: source.transcripts.map((t) => ({ engine: t.engine, file: t.file, ...(words.has(t.file) ? { text: words.get(t.file)! } : {}) })),
                recording: source.audio !== null,
              })),
              recordings: read.recordings,
            };
          }),
      }),
      defineTool({
        name: "journal_save",
        title: "Save a journal entry",
        description:
          "Saves a journal entry the owner wrote or dictated to you, verbatim, as rituals' journal contract has every assistant save one: his exact words (never a summary or a paraphrase) as a raw source of his ritual day (closing at 06:00 the next morning, or where that morning's sleep closed it: an entry after midnight, or later before he went to sleep, belongs to the evening before) in his vault's Journals/, with its journal-source-v1 record. Give when you received it (`received_at`) and, if known, when he sent it (`sent_at`), with `time_basis` saying where each came from; his message's own id as `message_id` when your app shows one. Saving the same entry again changes nothing; a different one under the same id is refused. The day's clean entry is written from its raw sources by the journal's own agent, not here. The journal habit, if the owner keeps one, is ticked separately (rituals_write's ritual_put); pass its request ids as `request_ids`. Photos he sends with it are no words of it: attach them to the same day with entry_photos_attach (`day`), each the file he sent; so too a link he sends with it to keep, with entry_links_attach (`day`), unless it is in the words he wrote. Answers where it was saved, never the words.",
        access: "write",
        input: {
          text: Schema.String.check(Schema.isMinLength(1)).annotate({ description: "The owner's words exactly as he wrote or dictated them." }),
          received_at: Instant("When you received it"),
          sent_at: Schema.optionalKey(Instant("When he sent or spoke it, if your app says")),
          time_basis: Schema.String.check(Schema.isMinLength(1)).annotate({ description: "Where each time came from and how precise it is (\"sent_at from the app's message record; received_at is my receipt\")." }),
          channel: Schema.optionalKey(Schema.Literals(CHANNELS).annotate({ description: "How it came: text (typed, the default), dictation, or paste (a transcript he pasted)." })),
          message_id: Schema.optionalKey(Schema.String.annotate({ description: "His message's own id in your app, when it shows one: the source's id (letters, digits, '.', '_' and '-')." })),
          day: Schema.optionalKey(Schema.String.check(Schema.isPattern(DAY_NAME)).annotate({ description: "His ritual day it belongs to, YYYY-MM-DD, when he said which; else worked out from sent_at (or received_at)." })),
          date_basis: Schema.optionalKey(Schema.String.annotate({ description: "Why it belongs to that day, when he said so (\"he said it was about last night\")." })),
          continuation_of: Schema.optionalKey(Schema.String.annotate({ description: "The source id of an earlier entry this continues." })),
          request_ids: Schema.optionalKey(Schema.Array(Schema.String).annotate({ description: "The ritualctl request ids this entry produced (its journal habit's tick)." })),
        },
        scope: ({ text, channel, day }) => ({ op: "journal_save", ...(day === undefined ? {} : { day }), channel: channel ?? "text", characters: text.length }),
        run: (input, call) =>
          Effect.gen(function* () {
            for (const [name, text] of [["received_at", input.received_at], ["sent_at", input.sent_at]] as const) {
              if (text !== undefined && (Number.isNaN(Date.parse(text)) || !isDay(text.slice(0, 10)) || Number(text.slice(11, 13)) > 23)) {
                return yield* new ToolRefused({ message: `nothing saved: ${name} is no real instant, ${JSON.stringify(text)}` });
              }
            }
            if (input.day !== undefined && !isDay(input.day)) return yield* new ToolRefused({ message: `nothing saved: ${input.day} is no day of the calendar` });
            const vault = vaultFolder();
            const journals = yield* files(() => openJournals(folder, vault));
            if (journals === null) return yield* new ToolRefused({ message: `nothing saved: the vault has no Journals folder (${vault}/Journals in the archive's folder)` });
            // The key's agent name is already the contract's provider slug (lower case, digits, hyphens: keys.ts).
            const provider = call.agent;
            const received = Date.parse(input.received_at);
            const sent = input.sent_at === undefined ? null : Date.parse(input.sent_at);
            const moment = sent ?? received;
            const [localDay, localTime] = [dayKey(moment), timeOfDay(moment)];
            const day = input.day ?? journalDayAt(moment);
            const sourceId = input.message_id ?? `${provider}-${utcStamp(received)}`;
            if (!isPlainName(sourceId) || !/^[A-Za-z0-9._-]+$/.test(sourceId)) return yield* new ToolRefused({ message: `nothing saved: a source's id is letters, digits, '.', '_' and '-', not ${JSON.stringify(sourceId)}` });
            const dateBasis = input.date_basis ??
              (input.day !== undefined
                ? `The day as given by ${provider}.`
                : `${sent === null ? "Received" : "Sent"} ${localTime} on ${localDay}${dayBasis(moment)}, so it belongs to ritual day ${day}.`);
            const rawFile = `${sourceId}.md`;
            const record = {
              schema: "journal-source-v1",
              source_id: sourceId,
              provider,
              provider_ref: input.message_id === undefined ? {} : { message_id: input.message_id },
              channel: input.channel ?? "text",
              verbatim: true,
              sent_at: sent === null ? null : isoAt(sent),
              received_at: isoAt(received),
              time_basis: input.time_basis,
              logical_ritual_date: day,
              date_basis: dateBasis,
              continuation_of: input.continuation_of ?? null,
              raw_file: rawFile,
              raw_sha256: sha256(input.text),
              related_files: [],
              cleanup_sha256: null,
              ambiguous_transcriptions: null,
              reactions: null,
              request_ids: input.request_ids ?? null,
            };
            const dayFolder = join(journals.root, "raw", day);
            yield* files(() => mkdir(dayFolder, { recursive: true, mode: 0o700 }));
            const rawPath = join(dayFolder, rawFile);
            const wrote = yield* files(() => writeOnce(rawPath, input.text, { mode: 0o600 }));
            if (!wrote && (yield* files(() => readFile(rawPath, "utf8"))) !== input.text) {
              return yield* new ToolRefused({ message: `nothing saved: raw/${day}/${rawFile} already holds other words, and a raw source is never replaced; give this entry its own message_id` });
            }
            const recordFile = `${sourceId}.source.json`;
            const recorded = (yield* exists(join(dayFolder, recordFile))) ? false : yield* files(() => writeOnce(join(dayFolder, recordFile), `${JSON.stringify(record, null, 2)}\n`, { mode: 0o600 }));
            return {
              saved: { day, source: sourceId, files: [`raw/${day}/${rawFile}`, `raw/${day}/${recordFile}`], replayed: !wrote && !recorded },
              undo: null,
              next: "The day's clean entry is written from its raw sources by the journal's own agent; the Journal page lists this source with the day, and shows whether a section cites it yet.",
            };
          }),
      }),
    ],
  };
}
