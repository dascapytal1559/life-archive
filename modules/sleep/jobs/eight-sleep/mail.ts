// The Eight Sleep export's arrival, watched in the owner's mail (asked of the mail service with the routine's own key,
// through the SDK's mailAxi: its sync keeps every inbox within 15 minutes of Gmail), and filed: the message from Eight
// Sleep's domain with the export attached, newer than the exports the archive has; the attachment saved as it came into
// platform-exports/eight-sleep/<the email's day>/; then imported as the sleep module's runbook says (a backup, a dry run,
// the import), and check-data run.

import { existsSync } from "node:fs";
import { mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { Data } from "effect";
import { ArchiveCommands, dayKey, Effect, type Mail, type MailFailed, type MailFound, writeOnce } from "life-archive/sdk/server.ts";

/** Who sends the export (the domain of its sender's address: any address of Eight Sleep's domain: it came from its privacy address), and its file's name (modules/sleep/docs/import-runbook.md). */
export const EXPORT_SENDER = "@eightsleep.com";
export const EXPORT_FILE = "eight_sleep_data.zip";
export const CONNECTOR = "eight-sleep-export";
/** The platform's folder under platform-exports/ (the connector's `platform`). */
export const PLATFORM_FOLDER = join("platform-exports", "eight-sleep");
/** The backup the runbook takes before the import. */
export const BACKUP_LABEL = `before-import-${CONNECTOR}`;
/** The setting that names the file the routine's own key to the mail is in, so the mail service's log says it was the routine. */
export const MAIL_KEY_SETTING = "EIGHT_SLEEP_MAIL_KEY_FILE";

/** What the routine reads of a message a search finds. */
export type Arrived = Pick<MailFound, "id" | "at" | "from" | "attachments">;

/** Whether `from` (Arrived's) is an address of Eight Sleep's domain: the address itself, whatever its name says. */
export const fromEightSleep = (from: string): boolean => (/<([^<>]*)>$/.exec(from)?.[1] ?? from).trim().toLowerCase().endsWith(EXPORT_SENDER);

/** The search for an export sent on or after the day of `since`: its `from:` finds the words in a name too, so fromEightSleep says which are Eight Sleep's. */
export const exportSearch = (since: number) => `from:${EXPORT_SENDER} after:${dayKey(since)} has:attachment`;

/** The newest of `messages` that is an export (it holds every night an older one does), from Eight Sleep's domain, sent after `since` and none of those `filed` already (by their numbers), or null. */
export function exportIn(messages: readonly Arrived[], since: number, filed: readonly number[] = []): Arrived | null {
  return [...messages].filter((m) => Date.parse(m.at) > since && !filed.includes(m.id) && fromEightSleep(m.from) && (m.attachments ?? []).includes(EXPORT_FILE)).sort((a, b) => Date.parse(b.at) - Date.parse(a.at))[0] ?? null;
}

/** The export's email, if one not `filed` already has come after `since`. */
export const findExport = (mail: Mail, since: number, filed: readonly number[]): Effect.Effect<Arrived | null, MailFailed> =>
  mail.search(exportSearch(since)).pipe(Effect.map((found) => exportIn(found, since, filed)));

/** The folder the export of the email `arrived` is filed in: its local day, as the runbook files it, or, where an export of that day is filed already, one of its own in it. */
export function exportFolder(dataDir: string, arrived: Pick<Arrived, "id" | "at">): string {
  const day = join(dataDir, PLATFORM_FOLDER, dayKey(Date.parse(arrived.at)));
  return existsSync(join(day, EXPORT_FILE)) ? join(day, `message-${arrived.id}`) : day;
}

/** What filing an export did, step by step, each named for a failure's note. */
export interface FiledExport {
  folder: string;
  /** The import's own lines of counts. */
  imported: string;
  checkData: { ok: boolean; problems: number };
}

/** The step of filing that asks the mail for the export and keeps it. */
export const SAVE_STEP = "save the export";

/** A step of filing that failed, named. */
export class FilingFailed extends Data.TaggedError("FilingFailed")<{ readonly step: string; readonly message: string }> {}

/** The export of message `id` saved in `folder` as it came. The same bytes there already are it, saved by a filing cut short; any others are left as they are. */
const saveExport = (mail: Mail, folder: string, id: number): Effect.Effect<void, FilingFailed | MailFailed> =>
  Effect.gen(function* () {
    const { content } = yield* mail.attachment(id, EXPORT_FILE);
    const file = join(folder, EXPORT_FILE);
    const same = yield* Effect.tryPromise({
      try: async () => {
        await mkdir(folder, { recursive: true, mode: 0o700 });
        return (await writeOnce(file, content, { mode: 0o600 })) || (await readFile(file)).equals(content);
      },
      catch: (error) => new FilingFailed({ step: SAVE_STEP, message: (error as Error).message }),
    });
    if (!same) return yield* new FilingFailed({ step: SAVE_STEP, message: `${file} is there already, and is not the export of message #${id}` });
  });

/** Saves the export of message `id` in `folder`, takes the backup, rehearses and runs the import, and runs check-data. Each step may be done again: the same bytes there already, or the same nights imported already, change nothing. */
export const fileExport = (mail: Mail, folder: string, id: number): Effect.Effect<FiledExport, FilingFailed | MailFailed, ArchiveCommands> =>
  Effect.gen(function* () {
    const archive = yield* ArchiveCommands;
    const step = (name: string) => (error: { message: string }) => new FilingFailed({ step: name, message: error.message });
    yield* saveExport(mail, folder, id);
    yield* archive.archive(["backup", BACKUP_LABEL]).pipe(Effect.mapError(step("back up before the import")));
    yield* archive.archive(["import", CONNECTOR, folder, "--dry-run"]).pipe(Effect.mapError(step("rehearse the import")));
    const imported = yield* archive.archive(["import", CONNECTOR, folder]).pipe(Effect.mapError(step("import")));
    const checkData = yield* archive.checkData.pipe(Effect.mapError(step("check-data")));
    return { folder, imported: imported.trim(), checkData };
  });
