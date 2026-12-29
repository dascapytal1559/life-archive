// friend map's commands about the chats themselves (`npm run archive -- coverage`, `import-status`, `exports`, `media`,
// `repair`, `storage`, `timeline`, `search`, `read-messages`, `changes`; commands.ts runs them): what each platform's imports cover, the
// exports and their media, the repairs, what the folder holds, the content commands, which keep every read in the
// core's trail, and the change log.

import { existsSync } from "node:fs";
import { readdir } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, join, resolve } from "node:path";
import { archiveUrl, changesCommand, type ChangesetInfo, type ConnectorStatus, dayKey, Effect, isDay, KEEP_DAYS, LOCALE, nasLine, openNasRestic, readerFromEnvironment, readLeftExports, readNasStatus, type ReadScope, relativeDay, runPromise, TIME_ZONE, timeOfDay, when, zonePlace } from "life-archive/sdk/server.ts";
import { fromNas, insideHidden, leaveExports, leftAndAway } from "../exportsLeave.ts";
import { ARCHIVE_REASONS, type ArchiveReason, type CatchUp, isSqlQuery, type PersonGroup, type PersonSummary, type TimelineMessage, type Trip } from "../../contract.ts";
import { callDuration, callLabel, callPlatformName, callTotals, defaultCallAccount, parseCallLength } from "../../calls.ts";
import { catchUpDayCount, catchUpTitle, othersLabel, PRIVATE_FROM, PRIVATE_TO, timeLabel } from "../../catchUps.ts";
import type { PersonCall } from "../../contractCalls.ts";
import { type AddressBookNotes } from "../addressBookNotes.ts";
import { callsOf, everyonesCalls, loggedCall } from "../calls.ts";
import { applyEdit, describeEdit, parseEditAction, planEdit, type Selection } from "../edits.ts";
import { IMPORT_WAYS, importStatus, type ImportStatusReport } from "../importStatus.ts";
import { applyPhoneChats, planPhoneChats, unsentTexts, type PhoneChat, type PhoneChatPlan } from "../messengerPhoneChats.ts";
import { unpackExport } from "../platformExports.ts";
import { applyPrune, planPrune, type PrunePlan, WHOLE_COPIES } from "../prune.ts";
import { redactHits, redactPage, redactText } from "../redact.ts";
import { sqlQuery } from "../sqlQuery.ts";
import { storageReport, type StorageReport } from "../storage.ts";
import { draftsFromOpeners, locationColumn, locationFold, loggedCallsToAccounts, namesFirstAliasLeads } from "../db.ts";
import { contactNotesLines } from "../friendMap.ts";
import { everyRow } from "../calendarPush.ts";
import { type ApprovedMessage, missingFrom, parseApprovedRequest, readApproved } from "../approvedReads.ts";
import { backupBefore, change, cli, id, into, show } from "./context.ts";
import { isPlatform } from "../../events.ts";

/** The commands about the chats themselves: what each platform's imports cover, the exports and media, repairs, storage, the content commands (timeline and search) and the change log. Whether `command` is one of them. */
export async function chatCommands(command: string, args: readonly string[]): Promise<boolean | void> {
    const { structure, people, content } = cli.archive;
    const host = cli.archive.live.host;
  switch (command) {
    case "coverage": {
      const report = structure.coverage();
      if (report.platforms.length === 0) console.log("Nothing imported yet.");
      for (const p of report.platforms) {
        console.log(`${p.platform}: ${p.messageCount} messages, ${p.firstMessageAt ? dayKey(p.firstMessageAt) : "-"} to ${p.lastMessageAt ? dayKey(p.lastMessageAt) : "-"}`);
        console.log(`  silent for ${p.silentDays ?? "-"} days (${zonePlace()}); last import ${p.lastImport ? `${dayKey(p.lastImport.at)} (${p.lastImport.label})` : "never"}`);
        for (const span of p.spans) console.log(`  covered ${dayKey(span.from)} to ${dayKey(span.to)} by ${span.kind}`);
        for (const gap of p.gaps) console.log(`  gap ${dayKey(gap.from)} to ${dayKey(gap.to)}`);
        console.log(`  per month: ${p.months.map((m) => `${m.month} ${m.count}`).join(", ")}`);
      }
      return;
    }
    case "import-status": {
      const running = await serverConnectors();
      const connectors = (await host.statuses()).map((c) => ({
        ...c,
        obtain: host.manifests().find((m) => m.id === c.id)?.obtain ?? null,
        live: running ? (running.find((r) => r.id === c.id)?.live ?? null) : undefined,
      }));
      const report = importStatus(cli.archive.db, connectors);
      if (cli.values.json) console.log(JSON.stringify(report, null, 2));
      else printImportStatus(report);
      return;
    }
    case "exports":
      return exportsCommand(args[0], args.slice(1));
    case "repair": {
      if (args[0] !== "messenger-phone-chats") throw new Error("repair takes messenger-phone-chats: repair messenger-phone-chats [--apply]");
      const away = leftAndAway(cli.dataDir, await readLeftExports(cli.dataDir));
      if (away.length > 0) throw new Error(`the repair reads unsent texts from Messenger's phone exports, and ${away.join(", ")} ${away.length === 1 ? "has" : "have"} left for the NAS: bring ${away.length === 1 ? "it" : "them"} back first (npm run archive -- exports from-nas <platform>/<date>)`);
      const texts = await unsentTexts(cli.dataDir);
      const plan = planPhoneChats(cli.archive.db, texts);
      printPhoneChatPlan(plan);
      if (plan.repairs.length === 0) return;
      if (!cli.values.apply) {
        console.log("Nothing changed (a dry run); --apply makes it, after a checked backup.");
        return;
      }
      const backup = await backupBefore("repair messenger-phone-chats");
      console.log(`Backed up to ${backup}, integrity ok.`);
      const result = applyPhoneChats(cli.archive.db, () => cli.archive.people.runRules(), texts);
      // Chats merged and messages moved: every row of friend map's in the calendar again.
      cli.archive.live.calendar.replace(everyRow(cli.archive.db));
      console.log(
        `Repaired ${result.plan.repairs.length} ${result.plan.repairs.length === 1 ? "chat" : "chats"}: ${result.chatsDeleted} copies deleted, ` +
          `${result.messagesDeleted} of their messages merged and ${result.messagesMoved} moved, ${result.messagesRekeyed} of the first chats' messages ` +
          `given new ids, ${result.doublesMerged} held twice in one chat merged, ${result.accountsDeleted} accounts merged away and ${result.peopleDeleted} people with no account left deleted by the rules.`,
      );
      return;
    }
    case "storage": {
      printStorage(await storageReport(cli.archive.db, cli.dataDir));
      console.log(nasLine(await readNasStatus(cli.dataDir), Date.now()));
      return;
    }
    case "read-messages": {
      // Exactly what the captain approved (approvedReads.ts): the ids, the reactions named, his words; nothing else.
      const other = Object.entries(cli.values).filter(([key, value]) => value !== undefined && !APPROVED_READ_OPTIONS.has(key)).map(([key]) => `--${key}`);
      if (other.length > 0) throw new Error(`read-messages reads exactly what it names, so it takes no ${other.join(", ")}`);
      if (!cli.values.why?.trim()) throw new Error("read-messages takes --why: the captain's approval of this read, in his words");
      const request = parseApprovedRequest(args, cli.values.reaction ?? []);
      const missing = missingFrom(cli.archive.db, request);
      if (missing.length > 0) throw new Error(`nothing read: ${missing.join(", ")} ${missing.length === 1 ? "is" : "are"} not in the archive`);
      contentRead("read-messages", {
        messages: request.messages.join(",") || undefined,
        reactions: request.reactions.map((r) => `${r.message}:${r.account}`).join(",") || undefined,
      });
      const read = readApproved(cli.archive.db, request);
      if (cli.values.json) console.log(JSON.stringify(read, null, 2));
      else {
        for (const message of read.messages) console.log(approvedLine(message));
        for (const r of read.reactions) console.log(`reaction on #${r.message} by ${r.actor ?? `account ${r.account}`}: ${r.emoji}`);
      }
      return;
    }
    case "timeline": {
      const person = id(args[0], "person");
      const read = content.timeline(person, { limit: cli.values.limit ? Number(cli.values.limit) : 50 });
      if (!read) throw new Error(`no person ${args[0]}`);
      contentRead("timeline", { person });
      const page = cli.values.redacted ? redactPage(read) : read;
      if (cli.values.json) console.log(JSON.stringify(page, null, 2));
      else for (const message of [...page.messages].reverse()) console.log(messageLine(message));
      return;
    }
    case "search": {
      const scope = { words: args.join(" "), person: cli.values.person ? Number(cli.values.person) : undefined };
      const found = content.search(scope.words, { personId: scope.person });
      contentRead("search", scope);
      const hits = cli.values.redacted ? redactHits(found) : found;
      if (cli.values.json) console.log(JSON.stringify(hits, null, 2));
      else {
        for (const hit of hits) console.log(`${messageLine(hit).split(": ")[0]}: ${hit.snippet}`);
        console.log(`${hits.length} matches.`);
      }
      return;
    }
    case "changes":
      return changesCommand(args[0], args.slice(1), {
        changes: cli.archive.changes, command: "changes", dataDir: cli.dataDir, values: cli.values, backupBefore, made: (made) => (cli.made = made),
      });
    default:
      return false;
  }
}

export async function exportsCommand(sub: string | undefined, rest: string[]): Promise<void> {
  // What prune, leave and from-nas end with says no path inside an export, whatever failed (insideHidden).
  if (sub === "prune" || sub === "leave" || sub === "from-nas") {
    try {
      return await exportsSubcommand(sub, rest);
    } catch (error) {
      throw new Error(insideHidden((error as Error).message));
    }
  }
  return exportsSubcommand(sub, rest);
}

async function exportsSubcommand(sub: string | undefined, rest: string[]): Promise<void> {
  switch (sub) {
    case "unpack": {
      if (!rest[0]) throw new Error("name the export's folder, e.g. exports unpack ~/life-archive-data/platform-exports/messenger/2026-09-28/");
      const counts = await unpackExport(resolve(rest[0]), (done, total, name) => name && process.stderr.write(`  ${done + 1} of ${total}: ${name}\n`));
      console.log(
        `Unpacked ${counts.zips} zips: ${counts.written} files written (${gigabytes(counts.writtenBytes)}), ${counts.present} already there` +
          `${counts.differ ? `, ${counts.differ} already there with another size (the first part's kept)` : ""}. The zips are kept.`,
      );
      return;
    }
    case "prune":
      return pruneCommand(rest[0], rest.slice(1));
    case "leave": {
      const apply = cli.values.apply ?? false;
      const left = await runPromise(Effect.gen(function* () {
        const restic = yield* openNasRestic;
        return yield* leaveExports(cli.archive.db, cli.dataDir, restic, { names: rest, apply, log: (line) => console.log(line) });
      }));
      console.log(apply ? `${left} left the Mac.` : "Nothing removed (a dry run); --apply lets those that pass leave, each checked again as it goes.");
      return;
    }
    case "left": {
      const left = await readLeftExports(cli.dataDir);
      for (const e of left) console.log(`${e.folder}: ${e.files.length} files, ${gigabytes(e.files.reduce((sum, f) => sum + f.size, 0))}, left ${e.leftAt.slice(0, 10)}, in snapshot ${e.snapshot.slice(0, 8)}${existsSync(join(cli.dataDir, e.folder)) ? " (brought back: on this Mac too)" : ""}`);
      console.log(`${left.length} ${left.length === 1 ? "export has" : "exports have"} left.`);
      return;
    }
    case "from-nas": {
      if (!rest[0]) throw new Error("name the export: exports from-nas <platform>/<date>");
      await fromNas(cli.dataDir, rest[0], (line) => console.log(line));
      return;
    }
    default:
      throw new Error("exports takes unpack, prune, leave, left or from-nas");
  }
}

/** `exports prune [copies] [<platform> ...] [--apply]`: the list first, then, with --apply, each removed. */
async function pruneCommand(what: string | undefined, platforms: string[]): Promise<void> {
  if (what !== undefined && what !== "copies") throw new Error("exports prune takes copies: exports prune [copies [<platform> ...]] [--apply]");
  const known = WHOLE_COPIES.map((kind) => kind.platform);
  const unknown = platforms.filter((p) => !(known as readonly string[]).includes(p));
  if (unknown.length > 0) throw new Error(`exports prune copies takes ${known.join(", ")}, not ${unknown.join(", ")}`);
  const nas = await runPromise(Effect.cached(openNasRestic));
  const plan = await planPrune(cli.archive.db, cli.dataDir, nas, { copies: platforms.length > 0 ? platforms : undefined });
  printPrunePlan(plan);
  if (plan.copies.length === 0) return;
  if (!cli.values.apply) {
    console.log("Nothing removed (a dry run); --apply removes them, each checked again just before it goes.");
    return;
  }
  const result = await applyPrune(cli.archive.db, cli.dataDir, nas, plan);
  for (const left of result.left) console.log(`Left ${left.path}: ${left.why}.`);
  console.log(`Removed ${result.removedCopies} copies, ${gigabytes(result.bytes)}; logged to data/${result.log}.`);
}

export function printPrunePlan(plan: PrunePlan): void {
  for (const copy of plan.copies) console.log(`Copy to remove: ${copy.folder}, ${copy.what} (${copy.files} files, ${gigabytes(copy.bytes)}); a newer copy is in ${copy.newer}`);
  for (const kept of plan.keptCopies) console.log(`Copy kept: ${kept.folder}, ${kept.why}`);
  const bytes = plan.copies.reduce((sum, p) => sum + p.bytes, 0);
  console.log(`${plan.copies.length} copies to remove, ${gigabytes(bytes)} in all.`);
}
export function printPhoneChatPlan(plan: PhoneChatPlan): void {
  const chat = (c: PhoneChat) => `chat #${c.conversation} (${c.type}) "${c.title ?? ""}"`;
  for (const r of plan.repairs) {
    const title = r.kept.newTitle !== r.kept.title ? `, titled "${r.kept.newTitle ?? ""}"` : "";
    const doubled = r.doubled > 0 ? `; ${r.doubled} it holds twice (photos sent together, brought in again by a later export), which go` : "";
    console.log(
      `${chat(r.kept)}, ${r.kept.messages} messages${r.kept.dropped ? ", dropped" : ""}: ${r.rekeysChat ? "takes its new key" : "keeps its key"}${title}, ` +
        `${r.rekeyed} of its messages new ids${doubled}`,
    );
    for (const c of r.copies) {
      const dropped = c.dropped ? " (dropped; the drop is not carried)" : "";
      console.log(`  merges ${chat(c)}${dropped}, ${c.messages} messages: ${c.same} the first chat's own, which go, and ${c.moved} new to it, which move; then deletes it`);
    }
    for (const a of r.accounts) {
      const person = a.person === null ? "" : a.personGoes ? `; its person ${a.person} goes with it` : `; its person ${a.person} stays (you edited them, or they have other accounts)`;
      console.log(`  merges account #${a.account} "${a.label}" into the first chat's, #${a.into}, and deletes it${a.carriesLink ? ", which takes your link" : ""}${person}`);
    }
    if (r.removals + r.unlinks > 0) console.log(`  carries ${r.removals} taken out of the group and ${r.unlinks} unlinked from it`);
    if (r.differing > 0) console.log(`  ${r.differing} messages both have differ: the first chat's are kept, and the next import of the newest export brings them up to date`);
  }
  for (const u of plan.unrecognised) console.log(`Left as it is: chat #${u.conversation} "${u.title ?? ""}": ${u.why}`);
  const copies = plan.repairs.reduce((n, r) => n + r.copies.length, 0);
  const merged = plan.repairs.reduce((n, r) => n + r.copies.reduce((m, c) => m + c.same, 0), 0);
  const moved = plan.repairs.reduce((n, r) => n + r.copies.reduce((m, c) => m + c.moved, 0), 0);
  const accounts = plan.repairs.reduce((n, r) => n + r.accounts.length, 0);
  const rekeyed = plan.repairs.filter((r) => r.rekeysChat).length;
  const doubled = plan.repairs.reduce((n, r) => n + r.doubled, 0);
  console.log(
    plan.repairs.length === 0
      ? `Nothing to repair: ${plan.settled} phone-export chats are under their keys already${plan.unrecognised.length ? `, and ${plan.unrecognised.length} are left as they are` : ""}.`
      : `In all: ${rekeyed} chats take their new keys and ${plan.repairs.length - rekeyed} keep theirs; ${copies} copies are merged into them and deleted ` +
        `(${merged} of their messages go, ${moved} move); ${doubled} messages held twice in one chat go; ${accounts} deleted-account accounts are merged away; ` +
        `${plan.settled} chats are under their keys already; ` +
        `${plan.unrecognised.length} are left as they are.`,
  );
}
export function printStorage(report: StorageReport): void {
  console.log(`data/: ${gigabytes(report.totalBytes)} in all`);
  for (const t of report.top) if (t.bytes > 0) console.log(`  ${t.name.padEnd(28)} ${gigabytes(t.bytes)}`);
  console.log(`archive.sqlite: ${gigabytes(report.archiveBytes)}, of which messages ${gigabytes(report.messageTablesBytes)} (shared out below by the size of each platform's messages)`);
  const { warehouse } = report;
  console.log(`The media warehouse: ${warehouse.files} files, ${gigabytes(warehouse.bytes)}${warehouse.unpointedFiles ? `; ${warehouse.unpointedFiles} of them (${gigabytes(warehouse.unpointedBytes)}) pointed at by nothing, kept (removing them is the captain's call)` : ""}`);
  if (report.left.length > 0) {
    console.log(`Exports that have left for the NAS (${report.left.length}):`);
    for (const e of report.left) console.log(`  ${e.folder}: ${e.files} files, ${gigabytes(e.bytes)}, left ${e.leftAt.slice(0, 10)}, in snapshot ${e.snapshot}`);
  }
  for (const p of report.platforms) {
    const exports = p.exports.reduce((sum, e) => sum + e.bytes, 0);
    console.log(`${p.platform}: messages ${gigabytes(p.messageBytes)} (${p.messages}); exports on this Mac ${gigabytes(exports)}; media in the warehouse ${gigabytes(p.mediaBytes)} (${p.mediaFiles} files)`);
    for (const e of p.exports) console.log(`  ${e.folder}: ${gigabytes(e.bytes)}${e.zipBytes ? ` (zips ${gigabytes(e.zipBytes)}, unpacked ${gigabytes(e.bytes - e.zipBytes)})` : ""}`);
  }
}
export function printImportStatus(report: ImportStatusReport): void {
  const now = report.generatedAt;
  console.log(`Import status on ${dayKey(now)} (${zonePlace()}). Each connector's steps: its module's import runbook (modules/<its module>/docs/import-runbook.md), under its name.`);
  if (report.used.length === 0) console.log("\nNothing imported yet.");
  for (const { way, heading } of IMPORT_WAYS) {
    const rows = report.used.filter((row) => row.way === way);
    if (rows.length === 0) continue;
    console.log(`\n${heading}:`);
    for (const row of rows) {
      const reach = row.way === "live"
        ? `newest ${row.platform} message ${row.newestAt === null ? "none" : `${dayKey(row.newestAt)} (${relativeDay(row.newestAt, now)})`}; last good sync ${dayOf(row.lastImportAt, now)}`
        : `covers to ${dayOf(row.coversTo, now)}; last imported ${dayOf(row.lastImportAt, now)}`;
      console.log(`  ${row.platform} (${row.connector}${row.enabled ? "" : ", switched off"}): ${reach}`);
      if (row.lastError) console.log(`    last error: ${row.lastError}`);
      console.log(`    next: ${row.next}`);
    }
  }
  if (report.unused.length > 0) {
    console.log("\nNever imported (how to start):");
    for (const row of report.unused) console.log(`  ${row.platform} (${row.connector}): ${row.next}`);
  }
}
/** "2026-10-04 (5 days ago)", or "never". */
export function dayOf(ms: number | null, now: number): string {
  return ms === null ? "never" : `${dayKey(ms)} (${relativeDay(ms, now)})`;
}
export function gigabytes(bytes: number): string {
  return bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${(bytes / 1e6).toFixed(1)} MB`;
}
export function messageLine(message: TimelineMessage): string {
  const when = new Date(message.sentAt).toLocaleString(LOCALE, { timeZone: TIME_ZONE });
  const who = message.fromSelf ? "me" : (message.sender ?? "system");
  const where = message.conversation.type === "group" ? ` in ${message.conversation.title ?? "a group"}` : "";
  const body = message.unsent ? "(unsent)" : [message.text, ...message.attachments.map((a) => `[${a.type}${a.missing ? ", missing" : ""}]`)].filter(Boolean).join(" ");
  return `${when} ${message.platform} ${who}${where}: ${body}`;
}
/** The only options read-messages takes (the core's --data aside, which says which archive). */
const APPROVED_READ_OPTIONS = new Set(["why", "json", "reaction", "data"]);

/** An approved message as a line: its id, then as messageLine has it. */
function approvedLine(message: ApprovedMessage): string {
  const when = new Date(message.sentAt).toLocaleString(LOCALE, { timeZone: TIME_ZONE });
  const who = message.fromSelf ? "me" : (message.sender ?? "system");
  const where = message.conversation.type === "group" ? ` in ${message.conversation.title ?? "a group"}` : "";
  const body = message.unsent ? "(unsent)" : [message.text, ...message.attachments.map((type) => `[${type}]`)].filter(Boolean).join(" ");
  return `#${message.id} ${when} ${message.platform} ${who}${where}: ${body}`;
}

/** Keeps a content read in the trail, before it is printed; the testing data's are no read of content. */
export function contentRead(what: string, scope: ReadScope): void {
  if (cli.values.testing) return;
  cli.archive.live.contentLog.record({ surface: "cli", reader: readerFromEnvironment(), what, scope: { ...scope, redacted: cli.values.redacted }, why: cli.values.why ?? null });
}
/** The connectors as the running server reports them, if it answers. */
async function serverConnectors(): Promise<ConnectorStatus[] | null> {
  try {
    const response = await fetch(`${archiveUrl().replace(/\/+$/, "")}/api/archive/connectors`, { signal: AbortSignal.timeout(1500) });
    return response.ok ? ((await response.json()) as ConnectorStatus[]) : null;
  } catch {
    return null;
  }
}
