// The journal module's own settings, settings.json's `journal` (docs/settings.md's "A module's own settings"; the
// README lists them): how a voice memo is told to be a conversation or a monologue (`recordingKinds`,
// jobs/voice-journal/kind.ts), when the night begins, from which until 06:00 the agent transcribes a recording as it
// arrives (`transcribeOnArrivalFrom`, jobs/voice-journal/arrival.ts), and where the captain's vault is (`vault.folder`). `vault` was a section of the core's
// from before the journal was a module; written there, it is refused, saying it goes here (server/retiredSettings.ts). Every reader reads the whole section against this one schema, which is as strict as
// the core's: a key it does not know stops the reader, naming it.

import { moduleSettings, Schema, type Settings } from "life-archive/sdk/server.ts";
import { CLOCK, DEFAULT_ARRIVAL_FROM } from "./jobs/voice-journal/arrival.ts";
import { KindSettingsSchema } from "./jobs/voice-journal/kind.ts";

/** The module's id, which is its section's key. */
const JOURNAL = "journal";

/** The vault's folder in the archive's folder when the settings name none. */
export const DEFAULT_VAULT_FOLDER = "Vault";

/** settings.json's `journal`: every key optional, each at its default when left out. */
export const JournalSettingsSchema = Schema.Struct({
  recordingKinds: Schema.optionalKey(KindSettingsSchema),
  transcribeOnArrivalFrom: Schema.optionalKey(Schema.String.check(Schema.isPattern(CLOCK))),
  vault: Schema.optionalKey(Schema.Struct({ folder: Schema.optionalKey(Schema.String) })),
});

/** The journal's section of the settings `from` (this process's, unless given). */
export const journalSettings = (from?: Settings): typeof JournalSettingsSchema.Type => moduleSettings(JOURNAL, JournalSettingsSchema, from);

/**
 * The captain's Obsidian vault's folder in the archive's folder (`journal.vault.folder` in the settings `from`, this
 * process's unless given; DEFAULT_VAULT_FOLDER when unset): what the voice journals' transcription and `journal_save`
 * write into and what the Journal page reads. The owner's notes may be kept where the vault lives (iCloud Drive, say)
 * and linked from the archive's folder: the NAS backup follows a link at its top (server/archive/nasLinks.ts).
 */
export const vaultFolder = (from?: Settings): string => journalSettings(from).vault?.folder ?? DEFAULT_VAULT_FOLDER;

/**
 * When the night begins (`journal.transcribeOnArrivalFrom` in the settings `from`, this process's unless given;
 * DEFAULT_ARRIVAL_FROM when unset), HH:MM: from it until 06:00 the agent transcribes a recording as it arrives, those
 * made earlier in the day waiting for the bedtime pass or the 06:00 one, and "06:00" leaves every recording to those
 * two (jobs/voice-journal/arrival.ts).
 */
export const arrivalFrom = (from?: Settings): string => journalSettings(from).transcribeOnArrivalFrom ?? DEFAULT_ARRIVAL_FROM;
